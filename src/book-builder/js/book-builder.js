// ── Pockit Book Builder ──────────────────────────────────────────
// One markdown document per book: upload an .html file once at creation,
// edit blocks directly on paginated pages, persisted to this browser or
// a chosen local folder. Shell styling (sidebar, buttons, inputs) is
// course-builder's own stylesheet, linked directly — book content styles
// live in css/book-style.css next to this file.
import { splitMarkdown } from '../../../_lib/book-blocks.js';
import { parseGfmTable, isMathOnlyCell } from '../../../_lib/book-tables.js';
import { spineWidthMm, sheetThicknessMm } from '../../../_lib/book-spine.js';
import { extractH2Headings, contentsKey, isH2Heading } from '../../../_lib/book-contents.js';
import { markMath, restoreMath } from '../../../_lib/book-math.js';
import { ean13Barcode } from '../../../_lib/ean13.js';
import { COPYRIGHT_DEFAULT, resolveCopyrightInfo } from '../../../_lib/book-copyright.js';
import { convertHtmlToMarkdown, HTML_CONVERTER_REV } from '../../../_lib/html-to-markdown.js';
import { convertTexToMarkdown } from '../../../_lib/tex-to-markdown.js';
import { renderMarkdown, renderInline, escapeHtml, ACCEPTED_IMAGES } from '../../../course-builder/js/render-card.js';
import { positionPopover } from '../../../course-builder/js/popover.js';
import {
  outerPadMm, innerPadMm, contentInsetsMm, contentWidthMm, contentHeightMm,
  BOOK_PAGE_GAP_MM, MM_PX, pageSide, spreadPages, saddleImposition,
  contentsPageCounts,
} from '../../../_lib/book-layout.js';
import { defaults } from './book-params.js';
import * as localAdapter from './storage/local-adapter.js';
import { createBookVaultAdapter } from './storage/vault-adapter.js';
import * as bookHandleStore from './storage/handle-store.js';

// ── Persistence ──────────────────────────────────────────────
// Routed through whichever adapter is active (see storage/adapter.js)
// rather than talking to localStorage directly — the rest of the file
// never needs to know which backend is live.
//
// Debounced, same shape as course-builder's own save(): save() is called
// on nearly every keystroke, cheap enough for a localStorage.setItem to
// shrug off but not something a real file-backed adapter should take per
// tick. A trailing debounce alone could starve a long unbroken typing
// burst of ever flushing, so a max-wait timer forces a periodic flush
// too; visibility/unload flush best-effort on top of both.
let activeAdapter = localAdapter;
// 'local' | 'vault' — plain adapter objects carry no type tag of their
// own, so this is tracked alongside activeAdapter explicitly.
let activeAdapterKind = 'local';
const SAVE_DEBOUNCE_MS = 500;
const SAVE_MAX_WAIT_MS = 2000;

// Which backend to reconnect to at boot. Kept separate from the vault
// folder handle itself (which lives in IndexedDB — see storage/
// handle-store.js): plain localStorage is fine for a two-word choice.
const STORAGE_KIND_KEY = 'pockit-book-storage-kind';

// File System Access API is Chromium-only (Chrome/Edge/Opera; not Firefox
// or Safari) — feature-detected once. Without it the folder button is
// disabled with an explanatory note rather than hidden, so the option
// isn't just invisible where users would look for it most.
const vaultSupported = 'showDirectoryPicker' in window;

// Set at boot when a vault was chosen in an earlier session but its
// folder couldn't be re-entered (permission lapsed, folder moved): the
// library falls back to this browser, and the storage status says so until
// the user picks the folder again.
let vaultNeedsReconnect = false;

let pendingState = null;
let saveDebounceTimer = null;
let saveMaxWaitTimer = null;

// Chained rather than fired-and-forgotten bare: a file-backed adapter's
// writes are real (possibly slow) I/O, so if the max-wait timer fires
// again before a previous save finishes, this keeps the two calls
// sequential instead of racing two overlapping writes. localStorage
// doesn't need this, but there's only one save path either adapter goes
// through.
let saveInFlight = Promise.resolve();

// ── Books ──────────────────────────────────────────────────────
// Same multi-item shape as course-builder's own courses (see
// course-builder.js): one array of books plus an active id, with the
// active book's fields adopted into module-level aliases so the rest of
// this file keeps reading plain `title`/`markdown`/`params` without
// knowing books exist. `params` is the book's own object by reference
// (mutated in place, like course params); `title`/`markdown` are
// primitives, so every writer below also writes them back onto the book.
let books = [];
let activeBookId = null;
let nextBookId = 1;

let title = '';
let author = '';
let isbn = '';
let markdown = '';
let params = { ...defaults };

// Publisher details shared across books — edited in the profile panel,
// resolved into each book's copyright leaf alongside its per-book fields.
let profile = { editorName: '', city: '', country: '', typeface: '', copyrightInfo: null };

function normalizeProfile(saved) {
  const base = saved && typeof saved === 'object' ? saved : {};
  return {
    editorName: base.editorName || '',
    city: base.city || '',
    country: base.country || '',
    typeface: base.typeface || '',
    // Null (never set) resolves to the default at render; '' (cleared)
    // stays blank.
    copyrightInfo: base.copyrightInfo ?? null,
  };
}

function activeBook() {
  return books.find(book => book.id === activeBookId) ?? null;
}

function adoptBook(book) {
  if (!book) {
    title = '';
    author = '';
    isbn = '';
    markdown = '';
    params = { ...defaults };
    return;
  }
  title = book.title;
  author = book.author;
  isbn = book.isbn;
  // A vault-lazy book's text may not be read yet (null) — the source works
  // on '' until ensureBookText() below brings the real text in.
  markdown = book.markdown ?? '';
  params = book.params;
}

function newBook(bookTitle = '', bookAuthor = '') {
  return {
    id: nextBookId++,
    title: bookTitle,
    author: bookAuthor,
    isbn: '',
    markdown: '',
    params: { ...defaults },
    updatedAt: new Date().toISOString(),
  };
}

function bookLabel(book) {
  return book.title.trim() || 'Untitled book';
}

function renderBookList() {
  const select = document.getElementById('bookSelect');
  select.replaceChildren();
  books.forEach(book => {
    const option = document.createElement('option');
    option.value = book.id;
    option.textContent = bookLabel(book);
    option.selected = book.id === activeBookId;
    select.appendChild(option);
  });
}

// ── Contents ─────────────────────────────────────────────
// H2 (`##`) nav under the book selector: one row per level-2 heading in
// document order, same row language as course-builder's lesson list
// (.lesson-row/.lesson-mark/.lesson-row-title/.lesson-row-count from the
// shared stylesheet, read-only like view.js — no remove buttons). The count
// slot carries the heading's page, measured by paginate(). Refreshed on
// render, which covers blur as well as load/switch/import — never per
// keystroke.
//
// The row rebuild is skipped when the entries are unchanged (same book,
// same texts at the same offsets): clicking a row blurs the source, and
// that blur renders — rebuilding the list there would detach the very row
// mid-click, swallowing the click so every navigation took two tries. Only
// a real contents change rebuilds; typing above a heading shifts its offset,
// so offsets are part of the key, not just texts. Page numbers refresh in
// place afterwards (text updates detach nothing), so they stay current
// without threatening clicks.
let lastContentsKey = null;

function renderContents() {
  const group = document.getElementById('contents-group');
  const list = document.getElementById('contents-list');
  const empty = document.getElementById('contents-empty');
  const book = activeBook();
  // The settings panel swaps places with this list (see the toggle handler
  // below): a render while settings are open must not unhide it.
  group.hidden = !book || !document.getElementById('settings-group').hidden;
  if (!book) {
    list.replaceChildren();
    empty.hidden = true;
    lastContentsKey = null;
    return;
  }
  const headings = extractH2Headings(markdown);
  empty.hidden = headings.length > 0;
  const key = contentsKey(book.id, headings);
  if (key !== lastContentsKey) {
    lastContentsKey = key;
    list.replaceChildren();
    headings.forEach((heading, index) => {
      const row = document.createElement('div');
      row.className = 'lesson-row';
      const mark = document.createElement('span');
      mark.className = 'lesson-mark';
      const title = document.createElement('span');
      title.className = 'lesson-row-title';
      title.textContent = heading.text || 'Untitled section';
      const page = document.createElement('span');
      page.className = 'lesson-row-count';
      row.append(mark, title, page);
      row.addEventListener('click', () => {
        // A chapter pick from the cover returns to the book first — closing
        // restores the workspace synchronously, so both jumps below land on
        // the live layout.
        if (coverOpen) closeCoverView();
        scrollSourceToHeading(heading.start, heading.length);
        scrollPreviewToHeading(index);
      });
      list.appendChild(row);
    });
  }
  headings.forEach((_, index) => {
    const page = list.children[index]?.querySelector('.lesson-row-count');
    if (page) page.textContent = headingPages[index] ?? '';
  });
}

// Clicking a contents entry selects that heading's line in the markdown
// source and centres it: the selection alone only guarantees visibility,
// so scrollTop is measured from a hidden mirror of the preceding text —
// exact under wrapping, unlike a line-count estimate.
function scrollSourceToHeading(start, length) {
  const source = document.getElementById('bookSource');
  source.focus();
  source.setSelectionRange(start, start + length);
  if (!source.clientWidth) return;
  const cs = getComputedStyle(source);
  const padLeft = parseFloat(cs.paddingLeft) || 0;
  const padRight = parseFloat(cs.paddingRight) || 0;
  const padTop = parseFloat(cs.paddingTop) || 0;
  const mirror = document.createElement('div');
  mirror.style.cssText = `position:absolute;visibility:hidden;top:0;left:0;`
    + `width:${Math.max(0, source.clientWidth - padLeft - padRight)}px;`
    + `font:${cs.font};line-height:${cs.lineHeight};white-space:pre-wrap;`
    + `padding:0;border:0;`;
  mirror.textContent = source.value.slice(0, start);
  document.body.appendChild(mirror);
  const top = mirror.scrollHeight;
  mirror.remove();
  source.scrollTop = Math.max(0, top + padTop - source.clientHeight / 2);
}

// A contents click also brings the heading's page into view: its block
// (tagged data-h2 in renderBlocks, same index as the contents list) maps
// to a global page via flowBlockPage(); the target spread's window may not
// be built yet (lazy virtualization), so it is built first; missing
// elements (stale index, no pages) simply do nothing.
function scrollPreviewToHeading(index) {
  const flow = document.getElementById('book-flow');
  const target = flow.querySelector(`.book-block[data-h2="${index}"]`);
  if (!target) return;
  const pageNum = flowBlockPage(target);
  const cell = document.getElementById('book-spreads').querySelector(`[data-page="${pageNum}"]`);
  if (!cell) return;
  const spread = cell.closest('.book-spread');
  if (spread) buildSpreadWindows(spread, spread._bookPages || [pageNum]);
  cell.scrollIntoView({ block: 'nearest', inline: 'center' });
}

// A newly active book opens at its start: both the source and the preview
// reset to the top, never inheriting the previous book's scroll position.
function resetScroll() {
  const source = document.getElementById('bookSource');
  source.scrollTop = 0;
  source.scrollLeft = 0;
  const workspace = document.getElementById('workspace');
  workspace.scrollTop = 0;
  workspace.scrollLeft = 0;
}

// A new book always starts blank: an empty editable markdown area, ready
// to type in or upload an HTML file into from the sidebar — never a copy
// of anything, and the upload stays available afterwards regardless.
function addBook(bookTitle, bookAuthor = '') {
  const book = newBook(bookTitle, bookAuthor);
  books.push(book);
  activeBookId = book.id;
  adoptBook(book);
  save();
  writeParams();
  render();
  resetScroll();
}

function switchBook(id) {
  if (id === activeBookId) return Promise.resolve();
  activeBookId = id;
  adoptBook(activeBook());
  save();
  writeParams();
  render();
  resetScroll();
  // Vault laziness: the newly active book's text may still be on disk —
  // re-render once it arrives (no-op when already loaded).
  return ensureBookText(activeBook());
}

// Same shape as course-builder's removeCourse(): the book goes, and the
// active id falls forward to whatever remains (none left means no active
// book, back to the "No book yet" empty state).
function removeBook(id) {
  books = books.filter(book => book.id !== id);
  if (!books.some(book => book.id === activeBookId)) activeBookId = books[0]?.id ?? null;
  adoptBook(activeBook());
  save();
  writeParams();
  render();
  resetScroll();
}

function snapshot() {
  return { books, activeBookId, nextBookId, profile: { ...profile } };
}

function flushSave() {
  clearTimeout(saveDebounceTimer);
  clearTimeout(saveMaxWaitTimer);
  saveDebounceTimer = null;
  saveMaxWaitTimer = null;
  if (pendingState === null) return saveInFlight;
  const state = pendingState;
  // Captured now, not read inside the .then() below — switching backends
  // flushes first and then reassigns activeAdapter before this callback
  // actually runs, so reading the live variable there would misdirect one
  // backend's last edits onto the other.
  const adapter = activeAdapter;
  pendingState = null;
  saveInFlight = saveInFlight
    .then(() => adapter.save(state))
    .catch(error => {
      setStatus('Could not save (storage full, blocked, or folder unavailable).', true);
      console.error('[book-builder] save failed', error);
    });
  return saveInFlight;
}

// Drops a debounced-but-unflushed save without writing it anywhere. Used
// before adopting state that predates it (e.g. opening another backend's
// library): its timer would otherwise push stale content back over the
// fresh data.
function discardPendingSave() {
  clearTimeout(saveDebounceTimer);
  clearTimeout(saveMaxWaitTimer);
  saveDebounceTimer = null;
  saveMaxWaitTimer = null;
  pendingState = null;
}

function save() {
  const book = activeBook();
  if (book) book.updatedAt = new Date().toISOString();
  pendingState = snapshot();
  clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(flushSave, SAVE_DEBOUNCE_MS);
  if (!saveMaxWaitTimer) saveMaxWaitTimer = setTimeout(flushSave, SAVE_MAX_WAIT_MS);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushSave();
});
window.addEventListener('beforeunload', flushSave);

// Takes backend state into memory: params merge over current defaults so
// settings added in later versions resolve, markdown left exactly as the
// backend gave it (a string, or null for vault-lazy text).
function adoptState(state) {
  books = (state.books || []).map(book => ({
    ...book,
    title: book.title || '',
    author: book.author || '',
    isbn: book.isbn || '',
    params: { ...defaults, ...(book.params || {}) },
  }));
  profile = normalizeProfile(state.profile);
  // The template used to live on each book: carry forward the first
  // customized text found, so no edited wording is silently lost.
  if (profile.copyrightInfo == null) {
    profile.copyrightInfo = (state.books || [])
      .map(book => book.copyrightInfo)
      .find(text => text && text !== COPYRIGHT_DEFAULT)
      ?? COPYRIGHT_DEFAULT;
  }
  activeBookId = state.activeBookId ?? books[0]?.id ?? null;
  nextBookId = state.nextBookId || (Math.max(0, ...books.map(book => book.id || 0)) + 1);
  adoptBook(activeBook());
}

// Vault laziness: a book whose markdown is still null gets its text read
// from the backend on first activation, then stays in memory — switching
// back needs no re-read. Keystrokes typed into the blank source while the
// read is in flight win over the arriving disk text. Failures leave the
// blank source up with a status note rather than breaking the switch.
async function ensureBookText(book) {
  if (!book || book.markdown !== null) return;
  if (typeof activeAdapter.loadText === 'function') {
    try {
      const text = await activeAdapter.loadText(book.id);
      // Still untouched — adopt the disk text. (If the user typed
      // meanwhile, book.markdown is already their string; keep it.)
      if (book.markdown === null) book.markdown = text;
    } catch (error) {
      console.error('[book-builder] could not read book text', error);
      setStatus('Could not read that book’s text from its folder.', true);
      book.markdown = '';
    }
  } else {
    book.markdown = '';
  }
  if (book.id === activeBookId) {
    adoptBook(book);
    render();
  }
}

// ── Storage backends ───────────────────────────────────────────
// The one place activeAdapter/activeAdapterKind ever change: flush the old
// backend first (memory is the source of truth either way), then point at
// the new one, adopt its library when one was passed in, and persist the
// result there. Everything the UI does — connect, change folder, go back
// to the browser, boot reconnect — funnels through here.
async function useBackend(kind, adapter, incomingState) {
  await flushSave();
  discardPendingSave();
  activeAdapter = adapter;
  activeAdapterKind = kind;
  vaultNeedsReconnect = false;
  try {
    if (kind === 'vault') localStorage.setItem(STORAGE_KIND_KEY, 'vault');
    else {
      localStorage.setItem(STORAGE_KIND_KEY, 'local');
      await bookHandleStore.clearHandle();
    }
  } catch (error) {
    console.warn('[book-builder] could not remember storage choice', error);
  }
  if (incomingState) adoptState(incomingState);
  await ensureBookText(activeBook());
  save();
  await flushSave();
  writeParams();
  render();
}

// "Save to folder…" / "Change folder…": the picker is the gesture, so
// this runs straight off the button. A folder that already holds books
// opens them (confirming first when there are local books that adopting
// would set aside — they stay saved in this browser regardless); an empty
// folder receives the current library instead, so nothing ever lands in a
// folder silently and no existing folder content is ever overwritten.
async function connectVault() {
  if (!vaultSupported) return;
  let handle;
  try {
    handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  } catch {
    return; // dismissed
  }
  const adapter = createBookVaultAdapter(handle);
  let incoming = null;
  try {
    incoming = await adapter.load();
  } catch (error) {
    console.error('[book-builder] could not read folder', error);
    setStatus('Could not read that folder. Nothing was changed.', true);
    return;
  }
  if (incoming && incoming.books.length > 0 && books.length > 0) {
    const name = adapter.describe().label;
    const count = incoming.books.length;
    openConfirmDialog(
      `"${name}" already holds ${count} book${count === 1 ? '' : 's'}. Open ${count === 1 ? 'it' : 'them'} here? Your current books stay saved in this browser.`,
      async () => {
        await bookHandleStore.saveHandle(handle);
        await useBackend('vault', adapter, incoming);
      },
      document.getElementById('bookStorageFolderBtn')
    );
    return;
  }
  try {
    await bookHandleStore.saveHandle(handle);
  } catch (error) {
    console.error('[book-builder] could not remember folder', error);
    setStatus('Could not remember that folder — it will not reconnect after reload.', true);
  }
  // Empty (or new) folder: the current in-memory library moves in as-is.
  await useBackend('vault', adapter, null);
}

// "Keep in this browser": the current library is written back to
// localStorage as-is. Confirms first only when this browser already holds
// *other* books that switching would replace.
async function disconnectToLocal() {
  let localState = null;
  try {
    localState = await localAdapter.load();
  } catch {
    localState = null;
  }
  const memoryIds = new Set(books.map(book => book.id));
  const replacesOthers = localState && localState.books.some(book => !memoryIds.has(book.id));
  if (replacesOthers) {
    const count = localState.books.length;
    openConfirmDialog(
      `This browser already holds ${count} other book${count === 1 ? '' : 's'}. Replace ${count === 1 ? 'it' : 'them'} with the current ${books.length} book${books.length === 1 ? '' : 's'}?`,
      async () => { await useBackend('local', localAdapter, null); },
      document.getElementById('bookStorageLocalBtn')
    );
    return;
  }
  await useBackend('local', localAdapter, null);
}

// Boot: re-enter the previously chosen backend. A vault whose folder
// can't be re-entered (permission lapsed, folder moved) falls back to
// this browser with a reconnect nudge in the storage status — never a
// blank trap, never silent.
async function connectStoredBackend() {
  let kind = 'local';
  try {
    kind = localStorage.getItem(STORAGE_KIND_KEY) || 'local';
  } catch {
    kind = 'local';
  }
  if (kind === 'vault' && vaultSupported) {
    try {
      const handle = await bookHandleStore.loadHandle();
      if (handle) {
        const adapter = createBookVaultAdapter(handle);
        const state = await adapter.load();
        activeAdapter = adapter;
        activeAdapterKind = 'vault';
        if (state) adoptState(state);
        else {
          books = [];
          activeBookId = null;
          nextBookId = 1;
          adoptBook(null);
        }
        return;
      }
    } catch (error) {
      console.warn('[book-builder] vault reconnect failed, falling back to browser', error);
    }
    vaultNeedsReconnect = true;
  }
  activeAdapter = localAdapter;
  activeAdapterKind = 'local';
  const state = await activeAdapter.load().catch(() => null);
  if (state) adoptState(state);
}

function updateStorageUI() {
  const status = document.getElementById('bookStorageStatus');
  const folderBtn = document.getElementById('bookStorageFolderBtn');
  const localBtn = document.getElementById('bookStorageLocalBtn');
  if (!vaultSupported) {
    folderBtn.disabled = true;
    folderBtn.title = 'Folder storage needs Chrome or Edge (File System Access API).';
    folderBtn.textContent = 'Save to folder…';
    localBtn.hidden = true;
    status.textContent = 'Saved in this browser.';
    return;
  }
  if (activeAdapterKind === 'vault') {
    status.textContent = `Saved to: ${activeAdapter.describe().label}`;
    folderBtn.textContent = 'Change folder…';
    localBtn.hidden = false;
  } else {
    status.textContent = vaultNeedsReconnect
      ? 'Saved in this browser. Folder needs reconnect — use “Save to folder…”.'
      : 'Saved in this browser.';
    folderBtn.textContent = 'Save to folder…';
    localBtn.hidden = true;
  }
}

function setStatus(message, isError = false) {
  const el = document.getElementById('bookImportStatus');
  el.textContent = message;
  el.classList.toggle('is-error', isError);
}

// ── Page settings ──────────────────────────────────────────────
// Same read/write pairing as course-builder's sidebar: read on every
// input (save + re-render), write back after loading from storage.
const PARAM_FIELDS = [
  'pageWidth', 'pageHeight', 'gridSize', 'dots', 'dotSize', 'dotColor',
  'tableLines',
  'pageOutline', 'pageOutlineColor',
  'header', 'headerHeight', 'headerLine',
  'footer', 'footerText', 'footerHeight', 'footerLine',
  'paperWeight', 'contentsPage',
  // Print-panel settings, not Book Settings — same per-book params object,
  // so they persist and switch with the book all the same.
  'printTarget', 'printFormat', 'bleedEnabled', 'creepMm',
];

function readParams() {
  for (const key of PARAM_FIELDS) {
    const el = document.getElementById(key);
    if (!el) continue;
    if (el.type === 'checkbox') params[key] = el.checked;
    else if (el.type === 'number' || el.type === 'range') params[key] = parseFloat(el.value) || defaults[key];
    else if (el.type === 'color') params[key] = el.value;
    // Numeric selects (paperWeight) parse; string ones (printFormat) keep
    // the raw value — parseFloat would turn every string choice into NaN
    // and pin it to the default.
    else if (el.tagName === 'SELECT') {
      params[key] = typeof defaults[key] === 'number' ? (parseFloat(el.value) || defaults[key]) : el.value;
    }
    else params[key] = el.value;
  }
  updateParamDisplays();
}

function writeParams() {
  for (const key of PARAM_FIELDS) {
    const el = document.getElementById(key);
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = params[key];
    else el.value = params[key];
  }
  updateParamDisplays();
}

// Slider readouts next to their labels — same shape as course-builder's
// gridSizeDisplay/cardWidthDisplay spans, refreshed on both read and write
// so loads and drags always agree.
function updateParamDisplays() {
  for (const key of ['pageWidth', 'pageHeight', 'gridSize']) {
    const display = document.getElementById(`${key}Display`);
    if (display) display.textContent = params[key];
  }
}

// ── Blocks ─────────────────────────────────────────────────────
// Read-only rendered output: the source textarea above is the one editor,
// so previews never swap, never take focus, and a preview rebuild mid-type
// is impossible — typing focus lives outside this DOM entirely.
// Page breaks carry no on-screen marker — the break itself comes from
// break-after: column in the CSS below (which carries straight through
// to paged-media printing later). They render no markdown output either.
// ATX heading (`#`–`######`) to an <hN>: level from the leading run,
// optional closing run stripped, inline emphasis honoured. The shared
// renderMarkdown() stays heading-free on purpose (card text keeps its
// literal-`#` behaviour), so headings render here at the book level.
// ── Footnotes ────────────────────────────────────────────────
// `[^label]` references resolve to superscript numbers, numbered by first
// definition order; `[^label]:` definition blocks are collected out of the
// flow in renderBlocks() and rendered once as an endnotes section.
// Marking swaps refs for NUL sentinels before escaping/emphasis (which
// both ignore them) and restores the <sup> after — a Map, since labels
// like "constructor" must never collide with prototypes. Refs without a
// definition stay literal; code blocks are never marked.
let footnoteNumbers = new Map();

function markFootnoteRefs(text) {
  return String(text).replace(/\[\^([^\]]+)\]/g, (match, label) => (
    footnoteNumbers.has(label) ? `\x00fn${footnoteNumbers.get(label)}\x00` : match
  ));
}

function restoreFootnoteRefs(html) {
  return String(html).replace(/\x00fn(\d+)\x00/g, '<sup class="book-footnote-ref">$1</sup>');
}

function renderHeading(text) {
  const match = String(text).trim().match(/^(#{1,6})\s*([\s\S]*?)\s*$/);
  const level = match ? match[1].length : 1;
  const inner = (match ? match[2] : String(text).trim()).replace(/\s+#+\s*$/, '');
  return { level, html: `<h${level}>${restoreMath(restoreFootnoteRefs(renderInline(escapeHtml(markFootnoteRefs(markMath(inner))))))}</h${level}>`, empty: !inner };
}

// `>` quote lines to a <blockquote>: leading markers stripped, inline
// emphasis honoured, blank `>` lines splitting paragraphs — same book-level
// treatment as renderHeading(), since the shared renderMarkdown() stays
// quote-free on purpose (card text keeps its literal-`>` behaviour).
function renderQuote(text) {
  const paras = [];
  let current = [];
  const flush = () => {
    const joined = current.join(' ').trim();
    if (joined) paras.push(joined);
    current = [];
  };
  for (const line of String(text).split('\n')) {
    if (/^\s*>?\s*$/.test(line)) flush();
    else current.push(line.replace(/^\s*> ?/, ''));
  }
  flush();
  const html = paras.map(p => `<p>${restoreMath(restoreFootnoteRefs(renderInline(escapeHtml(markFootnoteRefs(markMath(p))))))}</p>`).join('');
  return { html: `<blockquote>${html}</blockquote>`, empty: !paras.length };
}

// GFM pipe tables to a <table>: header row, delimiter-driven alignment,
// body rows — same book-level treatment as renderHeading()/renderQuote(),
// since the shared renderMarkdown() stays table-free on purpose (card
// text keeps its literal-`|` behaviour). Cells take inline emphasis,
// escapes and footnote refs like everything else.
function renderTable(text) {
  const parsed = parseGfmTable(text);
  if (!parsed) return { html: '', empty: true };
  const cell = (content, tag, align) => {
    const styled = align && align !== 'left' ? ` style="text-align: ${align}"` : '';
    const math = isMathOnlyCell(content) ? ' class="math"' : '';
    return `<${tag}${styled}${math}>${restoreMath(restoreFootnoteRefs(renderInline(escapeHtml(markFootnoteRefs(markMath(content))))))}</${tag}>`;
  };
  const head = parsed.header.length
    ? `<thead><tr>${parsed.header.map((content, i) => cell(content, 'th', parsed.align[i])).join('')}</tr></thead>`
    : '';
  const body = `<tbody>${parsed.rows.map(row => `<tr>${row.map((content, i) => cell(content, 'td', parsed.align[i])).join('')}</tr>`).join('')}</tbody>`;
  // Border visibility is per-book (params.tableLines) — transparent rather
  // than none, so toggling never shifts the layout.
  const borderless = params.tableLines === false ? ' class="no-lines"' : '';
  const isEmpty = !parsed.header.length && !parsed.rows.length;
  return { html: isEmpty ? '' : `<table${borderless}>${head}${body}</table>`, empty: isEmpty };
}

function buildBlock(block) {
  const wrap = document.createElement('article');
  wrap.className = 'book-block';
  wrap.dataset.kind = block.kind;

  const preview = document.createElement('div');
  if (block.kind === 'pagebreak') {
    preview.className = 'book-preview is-empty';
  } else if (block.kind === 'heading') {
    const heading = renderHeading(block.text);
    preview.className = 'book-preview' + (heading.empty ? ' is-empty' : '');
    preview.innerHTML = heading.html;
  } else if (block.kind === 'quote') {
    const quote = renderQuote(block.text);
    preview.className = 'book-preview' + (quote.empty ? ' is-empty' : '');
    preview.innerHTML = quote.html;
  } else if (block.kind === 'footnote') {
    // Definitions render in place, where written — typically grouped at a
    // passage or chapter end — as small notes, not collected elsewhere.
    const def = block.text.match(/^\s*\[\^([^\]]+)\]:\s*([\s\S]*)$/);
    const n = def ? footnoteNumbers.get(def[1]) : null;
    const body = def ? def[2] : '';
    preview.className = 'book-preview' + (body.trim() ? '' : ' is-empty');
    preview.innerHTML = def
      ? `<p class="book-note">${n != null ? `<sup class="book-footnote-ref">${n}</sup> ` : ''}${restoreMath(restoreFootnoteRefs(renderInline(escapeHtml(markFootnoteRefs(markMath(body))))))}</p>`
      : '';
  } else if (block.kind === 'table') {
    const table = renderTable(block.text);
    preview.className = 'book-preview' + (table.empty ? ' is-empty' : '');
    preview.innerHTML = table.html;
  } else {
    preview.className = 'book-preview' + (block.text ? '' : ' is-empty');
    // Footnote refs resolve everywhere but code (whose fences and samples
    // must stay literal) — marking swaps them for sentinels up front (see
    // markFootnoteRefs) and restoring paints the <sup> after.
    const text = block.kind === 'code' ? block.text : markFootnoteRefs(markMath(block.text));
    preview.innerHTML = block.text ? restoreMath(restoreFootnoteRefs(renderMarkdown(text))) : '';
  }
  wrap.appendChild(preview);
  return wrap;
}

// ── Paginated view ─────────────────────────────────────────────
// Facing pages. The markdown is laid out ONCE in the hidden master flow
// (#book-flow in #book-stage) with a uniform touching-pages gap, so text
// fragments across pages exactly like a word processor — a single
// multicolumn box cannot alternate gaps, so each spread instead shows a
// window into a clone of the master, translated to its own columns.
// Frames (background, dot grid, header/footer, page number) are static
// chrome, rebuilt by paginate() without touching content — typing never
// loses focus to a frame rebuild.
function dotTile() {
  const radius = params.dotSize / 2;
  const grid = params.gridSize;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${grid}" height="${grid}" viewBox="0 0 ${grid} ${grid}"><circle cx="${grid / 2}" cy="${grid / 2}" r="${radius}" fill="${params.dotColor}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// Front matter before content: the title single plus the copyright leaf
// always; with the contents-page setting, contents leaves follow — one
// spread normally, growing by whole spreads (see contentsPageCounts())
// when many chapters overflow, so content still opens on a right-hand
// page whatever the contents length. Content column n then sits on global
// page n + frontMatterPages(). The leaf count is settled by paginate()
// before any frame, window or page number reads it.
// The header stays off the front matter and the opening content page even
// when enabled — chapter-open convention.
let contentsLeafPages = 2;

function frontMatterPages() {
  return 2 + (params.contentsPage ? contentsLeafPages : 0);
}

// Bare paper like a spread filler (outline only, no dots/header/footer —
// front matter traditionally carries no running heads), plus its own
// static content. Not part of the markdown flow, so never a window.
function buildFrontFrame(pageNum) {
  const frame = document.createElement('div');
  frame.className = 'book-frame';
  if (params.pageOutline) {
    frame.style.border = `${params.pageOutlineWeight}mm solid ${params.pageOutlineColor}`;
  }
  if (pageNum === 1) {
    // Title page: the cover designer's Pockit square recreated top-right
    // (grey here, not green), same card-proportioned 10-grid height — with
    // the title sitting in a square of that same height to its left. Both
    // stand off the top/right edges by one grid unit.
    const unit = params.gridSize;
    const markHeight = 10 * unit;
    const markWidth = markHeight * (params.pageWidth / params.pageHeight);
    const mark = document.createElement('div');
    mark.className = 'book-title-mark';
    mark.style.top = `${unit}mm`;
    mark.style.right = `${unit}mm`;
    mark.style.width = `${markWidth}mm`;
    mark.style.height = `${markHeight}mm`;
    frame.appendChild(mark);
    const square = document.createElement('div');
    square.className = 'book-title-square';
    square.style.top = `${unit}mm`;
    square.style.right = `${unit * 2 + markWidth}mm`;
    square.style.width = `${markHeight}mm`;
    square.style.height = `${markHeight}mm`;
    square.textContent = title.trim() || 'Untitled book';
    frame.appendChild(square);
  } else if (pageNum === 2) {
    const el = document.createElement('div');
    el.className = 'book-frontmatter-copy';
    // Outside margin two grids, inside (gutter) margin three — set inline,
    // grid size is dynamic.
    el.style.paddingLeft = `${2 * params.gridSize}mm`;
    el.style.paddingRight = `${3 * params.gridSize}mm`;
    // Brackets live on in the shared template — only the rendered page
    // substitutes values (title/author/isbn per book, the rest from the
    // profile panel, year automatic).
    el.textContent = resolveCopyrightInfo(profile.copyrightInfo || COPYRIGHT_DEFAULT, {
      title,
      author,
      editor: profile.editorName,
      year: String(new Date().getFullYear()),
      city: profile.city,
      isbn,
      typeface: profile.typeface,
      country: profile.country,
    });
    frame.appendChild(el);
  }
  return frame;
}

// Global page per H2 index, in contents order — set by paginate() once the
// flow is laid out; the nav rows and the contents leaf both read it (stale
// [] while typing, refreshed on blur like the preview itself).
let headingPages = [];

// Which global page a laid-out flow block opens on: its column from the
// flow's own left padding at the uniform column pitch paginate() lays out
// (a ratio, so browser zoom cancels out), offset by the front matter.
function flowBlockPage(el) {
  const flow = document.getElementById('book-flow');
  const pitchPx = (contentWidthMm(params) + outerPadMm(params) + innerPadMm(params)) * MM_PX;
  const padPx = outerPadMm(params) * MM_PX;
  const flowLeft = flow.getBoundingClientRect().left;
  const col = Math.round((el.getBoundingClientRect().left - flowLeft - padPx) / pitchPx);
  return col + 1 + frontMatterPages();
}

function measureHeadingPages() {
  const flow = document.getElementById('book-flow');
  return extractH2Headings(markdown).map((_, index) => {
    const el = flow.querySelector(`.book-block[data-h2="${index}"]`);
    return el ? flowBlockPage(el) : null;
  });
}

// The contents leaves (pages 3+ when enabled): the identified H2s with the
// page numbers measured above. Bare paper like the other front matter.
// Long lists continue onto further leaves (see contentsSlices): slice 0
// carries the "Contents" heading, continuations start straight into rows.
function buildContentsRow(titleText, pageText) {
  const row = document.createElement('div');
  row.className = 'book-contents-row';
  const name = document.createElement('span');
  name.className = 'book-contents-title';
  name.textContent = titleText;
  const leader = document.createElement('span');
  leader.className = 'book-contents-leader';
  leader.setAttribute('aria-hidden', 'true');
  const page = document.createElement('span');
  page.className = 'book-contents-page';
  page.textContent = pageText;
  row.append(name, leader, page);
  return row;
}

// Entry indices per contents leaf, in page order from page 3 — always an
// even count (see contentsPageCounts()), so a spill onto a third leaf keeps
// its blank fourth. A leaf past the entries stays blank paper, except leaf
// 0 which shows the empty message when there are no headings at all. Set
// by paginate().
let contentsSlices = [];

// How many entries fit one contents leaf's box — measured in a hidden
// probe with the same styles, so wrapping and fonts count. The opening
// leaf carries the "Contents" heading (withHeading), continuations start
// straight into rows.
function measureContentsCapacity(headings, withHeading) {
  if (!headings.length) return 0;
  const probe = document.createElement('div');
  probe.className = 'book-contents';
  // Same text metrics as the real leaves, which inherit theirs from
  // #book-pages (the source of truth — keep the two in sync): the probe
  // hangs off document.body, whose line-height is `normal`, so without the
  // explicit 1.3 every row measures ~15% taller than printed and the split
  // underestimates — wasting a whole spread on long contents.
  probe.style.cssText = `position:absolute;visibility:hidden;top:0;left:0;right:auto;bottom:auto;width:${params.pageWidth}mm;padding-left:${3 * params.gridSize}mm;font-size:2.8mm;line-height:1.3;font-family:'Source Serif 4',Georgia,serif;`;
  const heading = document.createElement('h2');
  heading.textContent = 'Contents';
  if (withHeading) probe.appendChild(heading);
  const rows = headings.map((entry, index) => buildContentsRow(
    entry.text || 'Untitled section', headingPages[index] ?? ''
  ));
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const availPx = params.pageHeight * MM_PX - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const fits = n => {
    probe.replaceChildren(...(withHeading ? [heading] : []), ...rows.slice(0, n));
    return probe.scrollHeight <= availPx + 1;
  };
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  probe.remove();
  return lo;
}

function buildContentsFrame(sliceIndex) {
  const frame = document.createElement('div');
  frame.className = 'book-frame';
  if (params.pageOutline) {
    frame.style.border = `${params.pageOutlineWeight}mm solid ${params.pageOutlineColor}`;
  }
  const box = document.createElement('div');
  box.className = 'book-contents';
  // Left margin of three grid units — set inline (grid size is dynamic).
  box.style.paddingLeft = `${3 * params.gridSize}mm`;
  if (sliceIndex === 0) {
    const heading = document.createElement('h2');
    heading.textContent = 'Contents';
    box.appendChild(heading);
  }
  const headings = extractH2Headings(markdown);
  const slice = contentsSlices[sliceIndex] || [];
  if (sliceIndex === 0 && !headings.length) {
    const empty = document.createElement('div');
    empty.className = 'book-contents-empty';
    empty.textContent = 'No headings yet — add ## headings to list them here.';
    box.appendChild(empty);
  }
  for (const index of slice) {
    box.appendChild(buildContentsRow(
      headings[index]?.text || 'Untitled section', headingPages[index] ?? ''
    ));
  }
  frame.appendChild(box);
  return frame;
}

// Frame per global page: title/copyright leaves, then (when enabled) the
// contents leaves in order from page 3, then content windows. A contents
// leaf past the entries stays blank paper — except leaf 0, which shows
// the empty message when there are no headings (see buildContentsFrame).
function frameForPage(pageNum) {
  if (pageNum == null) return buildFrame(null);
  if (pageNum <= 2) return buildFrontFrame(pageNum);
  if (params.contentsPage) {
    const leaf = pageNum - 3;
    if (leaf >= 0 && leaf < contentsSlices.length) {
      if (leaf === 0) return buildContentsFrame(0);
      return contentsSlices[leaf].length ? buildContentsFrame(leaf) : buildFrame(null);
    }
  }
  return buildFrame(pageNum);
}

function buildFrame(pageNum) {
  const frame = document.createElement('div');
  frame.className = 'book-frame';

  // Blank paper (spread filler, closing single): outline only — no dots,
  // header, footer or folio. Size comes from the .book-page cell, which
  // fills the frame via inset: 0.
  if (pageNum == null) {
    if (params.pageOutline) {
      frame.style.border = `${params.pageOutlineWeight}mm solid ${params.pageOutlineColor}`;
    }
    return frame;
  }

  const showHeader = params.header && pageNum > frontMatterPages() + 1;
  const headerH = showHeader ? params.headerHeight : 0;
  const footerH = params.footer ? params.footerHeight : 0;
  // All page furniture aligns to the one text block: narrow outer margin,
  // double inner margin toward the gutter.
  const insets = contentInsetsMm(pageNum, params);

  if (params.pageOutline) {
    frame.style.border = `${params.pageOutlineWeight}mm solid ${params.pageOutlineColor}`;
  }

  if (params.dots) {
    const dots = document.createElement('div');
    dots.className = 'book-frame-dots';
    dots.style.cssText = `top: ${headerH}mm; bottom: ${footerH}mm;`
      + ` left: ${insets.left}mm; right: ${insets.right}mm;`
      + ` background-image: ${dotTile()}; background-size: ${params.gridSize}mm ${params.gridSize}mm;`;
    frame.appendChild(dots);
  }

  if (showHeader) {
    const head = document.createElement('div');
    head.className = 'book-frame-head';
    head.style.height = `${headerH}mm`;
    // The book title, centred on the page both ways: symmetric narrow
    // padding (not the text-block insets) so the optical centre is the
    // page centre, wrapping titles centre too.
    head.style.padding = `0 ${outerPadMm(params)}mm`;
    head.style.justifyContent = 'center';
    head.style.textAlign = 'center';
    head.style.fontFamily = "'Sora', 'Inter', system-ui, sans-serif";
    head.style.fontSize = '2.4mm';
    if (params.headerLine) head.style.borderBottom = `0.2mm solid ${params.headerLineColor}`;
    head.style.color = params.headerTextColor;
    head.textContent = title;
    frame.appendChild(head);
  }

  if (params.footer) {
    const foot = document.createElement('div');
    foot.className = 'book-frame-foot';
    foot.style.height = `${footerH}mm`;
    foot.style.padding = `0 ${insets.right}mm 0 ${insets.left}mm`;
    if (params.footerLine) foot.style.borderTop = `0.2mm solid ${params.footerLineColor}`;
    foot.style.color = params.footerTextColor;
    const label = document.createElement('span');
    label.textContent = params.footerText;
    const number = document.createElement('span');
    number.className = 'book-page-number';
    number.textContent = String(pageNum);
    // Outside-edge folio, like the note-builder: left-hand pages read
    // number-first, right-hand pages (including page 1) number-last, so
    // the folio always sits on the spread's outer edge.
    if (pageSide(pageNum) === 'left') foot.append(number, label);
    else foot.append(label, number);
    frame.appendChild(foot);
  }

  return frame;
}

function renderBlocks() {
  const source = document.getElementById('bookSource');
  if (document.activeElement !== source) source.value = markdown;
  layoutSourcePane();

  const flow = document.getElementById('book-flow');
  const empty = document.getElementById('book-empty');
  const split = document.getElementById('book-split');
  flow.replaceChildren();

    const book = activeBook();
  const blocks = book ? splitMarkdown(markdown) : [];
  const hasContent = blocks.length > 0;
  // Footnote numbers, assigned by first definition order — refs resolve
  // through footnoteNumbers (see markFootnoteRefs); definitions themselves
  // render in place where written (see buildBlock).
  footnoteNumbers = new Map();
  for (const block of blocks) {
    if (block.kind !== 'footnote') continue;
    const def = block.text.match(/^\s*\[\^([^\]]+)\]/);
    if (def && !footnoteNumbers.has(def[1])) footnoteNumbers.set(def[1], footnoteNumbers.size + 1);
  }  // The source pane belongs to the book, not its content: a new blank book
  // opens with an empty editable area, not the upload prompt. The empty
  // message shows only while there is nothing to paginate — no book at all,
  // or a book with no markdown yet — with copy to match each case.
  document.getElementById('book-source-pane').hidden = !book;
  empty.hidden = !book ? false : hasContent;
  split.hidden = !hasContent;
  if (!hasContent) {
    document.getElementById('bookEmptyTitle').textContent = !book ? 'No book yet' : bookLabel(book);
    document.getElementById('bookEmptyText').textContent = !book
      ? 'Click + in the sidebar to create your first book.'
      : 'Start typing markdown in the source pane — or upload an HTML or TeX file from the sidebar to convert it.';
  }
  for (let i = 0, h2Count = 0; i < blocks.length; i++) {
    const el = buildBlock(blocks[i]);
    // Chapter-open convention: the book's first paragraph, and any
    // paragraph following a heading or rule, stays flush.
    if (i === 0 || blocks[i - 1].kind === 'heading' || blocks[i - 1].kind === 'hr') {
      el.querySelector('p')?.classList.add('is-open');
    }
    // Contents anchor: H2 blocks carry their document-order index, the same
    // order extractH2Headings() lists — block kind already excludes fenced
    // code and quotes, isH2Heading() excludes #/###, so the two agree.
    if (blocks[i].kind === 'heading' && isH2Heading(blocks[i].text)) {
      el.dataset.h2 = String(h2Count++);
    }
    flow.appendChild(el);
  }
}

// No debounced live preview: rebuilding + repaginating a large book on
// every keystroke is what made typing feel sluggish. The source input
// handler below saves each keystroke but leaves the pages alone; the blur
// handler next to it rebuilds them once editing finishes (focus leaves
// the source).

// Page count from measured content height: the flow is cloned into a
// single-column measuring box (same width, fonts and classes, out of flow
// and invisible), and its scrollHeight divided by one column's height
// gives the page count. Both terms are unscaled layout px, so this holds
// under any browser zoom.
function measurePageCount(flow, colWMm, colHMm) {
  const measure = flow.cloneNode(true);
  measure.removeAttribute('id');
  measure.style.cssText = `position:absolute;visibility:hidden;top:0;left:0;`
    + `width:${colWMm}mm;height:auto;column-count:1;column-width:auto;padding:0;`;
  flow.parentElement.appendChild(measure);
  const totalPx = measure.scrollHeight;
  measure.remove();
  if (!(totalPx > 0)) return 1;
  return Math.max(1, Math.ceil(totalPx / (colHMm * MM_PX)));
}

// ── Window virtualization ──────────────────────────────────────
// Frames (paper, dots, header/footer) are cheap divs, so every page gets
// one up front — but a window carries a full clone of the master flow, so
// building all N eagerly is what made long books heavy (content × page
// count nodes, all laid out). Instead each spread is observed, and its
// pages' windows are built once when the spread nears the viewport —
// scrolled-past spreads keep theirs, so back-scroll stays instant, and a
// re-pagination resets the set along with the spreads themselves. No
// IntersectionObserver (older browsers, DOM-only test harnesses) falls
// back to building every window immediately — the old behavior, still
// correct, just heavier.
let pageWindowObserver = null;
const builtWindowPages = new Set();
let windowGeom = null;
// Spreads run horizontally: preload left/right generously so fast
// scrolling meets built pages, not blank paper.
const WINDOW_PRELOAD = '0px 2500px 0px 2500px';

function buildWindowInto(cell, pageNum, { force = false } = {}) {
  if (!windowGeom) return;
  // Front matter carries static content, never a flow window.
  if (pageNum <= frontMatterPages()) return;
  // A forced build is for the publish composer below: it needs its own
  // clone even when the on-screen page already has one (or never will —
  // virtualized away), and must not claim the page in builtWindowPages, or
  // the on-screen observer would skip building the real one later.
  if (!force) {
    if (builtWindowPages.has(pageNum)) return;
    builtWindowPages.add(pageNum);
  }
  const { flow, pitchMm, outer } = windowGeom;
  const win = document.createElement('div');
  win.className = 'book-window';
  // The clone duplicates the master for display; the markdown source
  // stays the accessible/editable copy.
  win.setAttribute('aria-hidden', 'true');
  const clone = flow.cloneNode(true);
  clone.removeAttribute('id');
  clone.className = 'book-flow';
  clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
  const insetLeft = contentInsetsMm(pageNum, params).left;
  // Content column n sits on global page n + frontMatterPages().
  clone.style.left = `${insetLeft - outer - (pageNum - frontMatterPages() - 1) * pitchMm}mm`;
  win.appendChild(clone);
  cell.appendChild(win);
}

function buildSpreadWindows(spread, pages) {
  if (!spread.isConnected) return;
  for (const pageNum of pages) {
    if (pageNum == null || builtWindowPages.has(pageNum)) continue;
    const cell = spread.querySelector(`[data-page="${pageNum}"]`);
    if (cell && !cell.querySelector('.book-window')) buildWindowInto(cell, pageNum);
  }
}

function observeSpreads(spreadEls) {
  if (!('IntersectionObserver' in window)) {
    for (const { spread, pages } of spreadEls) buildSpreadWindows(spread, pages);
    return;
  }
  pageWindowObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      buildSpreadWindows(entry.target, entry.target._bookPages || []);
    }
  }, { root: null, rootMargin: WINDOW_PRELOAD, threshold: 0 });
  for (const { spread, pages } of spreadEls) {
    spread._bookPages = pages;
    pageWindowObserver.observe(spread);
  }
}

// Spreads and windows only — content is never rebuilt here, so this is
// safe to call on blur (via the editor handler below), on resize, and
// once web fonts land (which shifts the flow and the count with it).
function paginate() {
  const split = document.getElementById('book-split');
  const flow = document.getElementById('book-flow');
  const spreadsEl = document.getElementById('book-spreads');
  // Nothing to paginate (no book, or a blank one): drop any previous pages
  // outright rather than leaving the old book's clones sitting in the DOM —
  // hidden or not, a large book's worth of clones is memory worth releasing.
  if (!split || split.hidden) {
    pageWindowObserver?.disconnect();
    pageWindowObserver = null;
    builtWindowPages.clear();
    windowGeom = null;
    spreadsEl?.replaceChildren();
    // Nothing paginated, nothing to report — clear the readout lines and
    // any measured page numbers rather than leaving previous figures up.
    headingPages = [];
    contentsSlices = [];
    document.getElementById('bookLayoutInfo').textContent = '';
    document.getElementById('bookLayoutInfo').title = '';
    document.getElementById('bookSpineInfo').textContent = '';
    document.getElementById('bookSpineInfo').title = '';
    return;
  }

  const outer = outerPadMm(params);
  const colW = contentWidthMm(params);
  const colH = contentHeightMm(params);
  // Master column gap is positional bookkeeping only: each page aligns
  // its own column via its window offset below, so any uniform gap lays
  // out identically (breaks depend on width/height, never gap).
  const gapMasterMm = outer + innerPadMm(params);
  flow.style.columnWidth = `${colW}mm`;
  flow.style.columnGap = `${gapMasterMm}mm`;
  flow.style.height = `${colH}mm`;
  flow.style.paddingTop = `${params.header ? params.headerHeight : 0}mm`;
  flow.style.setProperty('--book-indent', `${params.gridSize}mm`);
  flow.style.setProperty('--book-grid', `${params.gridSize}mm`);
  // Column 1 must start inside page 1's content box, not at the master's
  // own left edge — without this every column sits too far left, jammed
  // against the frame border. (Per-page windows correct for their own
  // left inset from this same origin.)
  flow.style.paddingLeft = `${outer}mm`;

  // Explicit count AND explicit width (neither container-derived): the
  // master is sized to exactly N full columns, so every fill behaviour
  // converges — sequential fills them in order, balanced has exactly N
  // full columns to share, and column widths come out at columnWidth
  // either way. Only the count is measured.
  const applyCount = n => {
    flow.style.columnCount = String(n);
    flow.style.width = `${n * colW + (n - 1) * gapMasterMm}mm`;
  };
  let count = measurePageCount(flow, colW, colH);
  applyCount(count);
  // Widen until nothing overflows. The single-column estimate is blind to
  // per-column waste — forced breaks and atomic-block jumps can cost
  // dozens of columns on a real book — so this loop converges instead of
  // trusting it. One +1 step measures the true column pitch in layout px
  // (zoom-clean, unlike the mm constant); a deliberate undershoot jumps
  // the long tail; verified +1 steps then land the exact fit, so the
  // count can never overshoot into phantom pages.
  for (let round = 0; round < 100; round++) {
    const client = flow.clientWidth;
    if (flow.scrollWidth <= client + 1) break;
    count += 1;
    applyCount(count);
    // Pitch from the very step just taken — exact in laid-out px.
    const pitch = flow.clientWidth - client;
    if (!(pitch > 0)) continue;
    if (flow.scrollWidth <= flow.clientWidth + 1) break;
    const jump = Math.max(0, Math.ceil((flow.scrollWidth - flow.clientWidth) / pitch) - 2);
    count += jump;
    applyCount(count);
  }

  // Facing pages over the counted content columns: page 1 single, the
  // rest paired (see spreadPages). Each content page shows a window into
  // a clone of the master, translated so its column lands exactly over
  // its own text block — left and right pages need different offsets for
  // their asymmetric margins, which is why windows are per page rather
  // than per spread. Blanks are trailing only, so content columns map
  // onto content pages with a fixed offset (column n over page
  // n + frontMatterPages()) and no other adjustment.
  // Frames go up for every page now; windows follow lazily via
  // observeSpreads() — see the virtualization note above. Spreads run over
  // content columns plus front matter, padded with trailing blanks to a
  // multiple of 4 (see spreadPages): title single, then copyright and
  // contents leaves, then content — so content always opens on a
  // right-hand page. The spread list is built once the contents leaf
  // count below has settled, since that count is front matter too.
  // A new pagination invalidates every window: drop the observer state
  // with the old spreads (disconnect stops detached targets reporting).
  pageWindowObserver?.disconnect();
  pageWindowObserver = null;
  builtWindowPages.clear();
  spreadsEl.replaceChildren();
  // Single source of truth for the inter-spread gutter (the CSS gap is
  // the pre-JS fallback for the same value).
  spreadsEl.style.gap = `${BOOK_PAGE_GAP_MM}mm`;
  // Geometry one pagination's windows are built from — captured here (not
  // read off the DOM per page) so the observer callback needs only the
  // spread element it fires for.
  windowGeom = { flow, pitchMm: colW + gapMasterMm, outer };
  // Page numbers need the final flow geometry — measured here so the
  // contents leaves below and the nav rows read the same figures. The
  // split follows, since rows carry their page numbers — and growing the
  // front matter for a long contents shifts those numbers, so the two
  // converge: re-measure under the new offset until the leaf count holds
  // still. Page numbers only ever grow with the offset, so this settles
  // fast; the round cap is belt and braces.
  {
    let leaves = params.contentsPage ? 2 : 0;
    for (let round = 0; round < 4; round++) {
      contentsLeafPages = leaves;
      headingPages = measureHeadingPages();
      if (!params.contentsPage) {
        contentsSlices = [];
        break;
      }
      const headings = extractH2Headings(markdown);
      const counts = contentsPageCounts(
        headings.length,
        measureContentsCapacity(headings, true),
        measureContentsCapacity(headings, false)
      );
      const all = headings.map((_, index) => index);
      let at = 0;
      contentsSlices = counts.map(take => {
        const slice = all.slice(at, at + take);
        at += take;
        return slice;
      });
      if (counts.length === leaves) break;
      leaves = counts.length;
    }
  }
  // The leaf count the frames below actually walk — kept identical to the
  // slices whatever the loop above settled on, so no page falls off either.
  if (params.contentsPage) contentsLeafPages = contentsSlices.length;
  const spreads = spreadPages(count + frontMatterPages());
  const spreadEls = [];
  for (const pages of spreads) {
    const spread = document.createElement('div');
    spread.className = 'book-spread';
    for (const pageNum of pages) {
      const cell = document.createElement('div');
      cell.className = 'book-page';
      cell.style.width = `${params.pageWidth}mm`;
      cell.style.height = `${params.pageHeight}mm`;
      if (pageNum != null) cell.dataset.page = String(pageNum);
      cell.appendChild(frameForPage(pageNum));
      spread.appendChild(cell);
    }
    spreadsEl.appendChild(spread);
    spreadEls.push({ spread, pages });
  }
  observeSpreads(spreadEls);

  // Live layout readout under the book selector. The applied-geometry and
  // scroll figures stay available for debugging on hover (title) rather
  // than in the visible text.
  const info = document.getElementById('bookLayoutInfo');
  if (info) {
    const computed = getComputedStyle(flow);
    const kinds = {};
    for (const block of splitMarkdown(markdown)) kinds[block.kind] = (kinds[block.kind] || 0) + 1;
    const tally = Object.entries(kinds).map(([kind, n]) => `${kind}:${n}`).join(' ');
    const blockCount = splitMarkdown(markdown).length;
    // Physical pages, padding blanks included — what the printer counts.
    const totalPages = spreads.flat().length;
    info.textContent = `${totalPages} Page${totalPages === 1 ? '' : 's'} · ${spreads.length} Spread${spreads.length === 1 ? '' : 's'} · ${blockCount} Block${blockCount === 1 ? '' : 's'}`;
    info.title = `(${tally})`
      + ` · applied ${computed.columnWidth}/${computed.columnGap}/${computed.height}/count ${computed.columnCount}`
      + ` · scroll ${Math.round(flow.scrollWidth)}px/${Math.round(flow.clientWidth)}px`;
    // Spine estimate from the selected stock and the physical page count
    // (content plus front matter) — the figure the cover spine width is
    // drawn from. Breakdown on hover.
    const spineMm = spineWidthMm(totalPages, params.paperWeight);
    const spineEl = document.getElementById('bookSpineInfo');
    spineEl.textContent = `${Number.isInteger(spineMm) ? spineMm : spineMm.toFixed(1)}mm Spine (Recommended)`;
    spineEl.title = `${totalPages / 2} sheets × ${sheetThicknessMm(params.paperWeight)}mm + 0.5mm glue (${params.paperWeight}gsm)`;
  }
}

// ── Publish (perfect binding + saddle stitch) ───────────────────
// Print-to-PDF composer, same pattern as course-builder's buildPrintPages():
// the Publish button (and window's beforeprint, covering Ctrl+P/File>Print)
// rebuilds #publish-root just before printing, then the browser's own
// print-to-PDF produces the file (css/publish.css hides the editing UI and
// lays out each sheet; publishPageCss() below sets the @page sheet to the
// same size, since trim varies per book).
// Perfect binding: one sheet per paginated page at exact trim size — front
// matter, content and padding blanks alike ("what the printer counts").
// Saddle stitch: one sheet per spread at double trim width, in imposition
// order (see saddleImposition() — same scheme as note-builder's own
// renderPrint()), so the PDF folds straight into a booklet. Neither mode
// prints the on-screen page outline (publish.css strips it). Cover target:
// one sheet at the flat cover size, same geometry renderCoverView() lays
// out on screen. Perfect binding: back + spine + front. Saddle stitch: one
// folded sheet with no spine panel — exactly one interior spread wide, so
// it wraps the booklet with no overhang.
// How far the printer asked each publish sheet to grow on all four sides
// when "Bleed (3mm)" is checked — perfect binding grows each page by this,
// saddle stitch grows each imposed spread by this (see buildPublishPages()).
const BLEED_MM = 3;
function currentBleedMm() {
  return params.bleedEnabled ? BLEED_MM : 0;
}

function coverSheetSizeMm() {
  const bleed = currentBleedMm();
  const flatW = params.printTarget === 'cover' && params.printFormat === 'saddle'
    ? params.pageWidth * 2
    : params.pageWidth * 2 + params.spineWidth;
  return {
    w: flatW + 2 * bleed,
    h: params.pageHeight + 2 * bleed,
  };
}

function publishPageCss() {
  let el = document.getElementById('publish-page-css');
  if (!el) {
    el = document.createElement('style');
    el.id = 'publish-page-css';
    document.head.appendChild(el);
  }
  const bleed = currentBleedMm();
  let sheetW;
  if (params.printTarget === 'cover') sheetW = coverSheetSizeMm().w;
  else if (params.printFormat === 'saddle') sheetW = params.pageWidth * 2 + 2 * bleed;
  else sheetW = params.pageWidth + 2 * bleed;
  el.textContent = `@page { size: ${sheetW}mm ${params.pageHeight + 2 * bleed}mm; margin: 0; }`;
}

// Gutter/bleed are real geometry defaulting to 0 until the bindery
// requirements land: bleed grows each sheet on all four sides (the trim box
// sits offset by it), gutter shifts the trim box away from the spine.
// Drops any previously composed sheets — gated publish paths (cover target,
// no book) and afterprint all funnel through here so a stale PDF can never
// outlive the selection that built it.
function clearPublishPages() {
  document.getElementById('publish-root')?.replaceChildren();
}

// One trim box inside a publish sheet: fresh frame plus a forced content
// window of its own (the on-screen windows are virtualized, so cloning them
// would copy whatever happens to be built). Positioned by the caller.
function buildPublishCell(pageNum) {
  const box = document.createElement('div');
  box.className = 'publish-box';
  box.style.width = `${params.pageWidth}mm`;
  box.style.height = `${params.pageHeight}mm`;
  const cell = document.createElement('div');
  cell.className = 'book-page';
  cell.style.width = `${params.pageWidth}mm`;
  cell.style.height = `${params.pageHeight}mm`;
  if (pageNum != null) cell.dataset.page = String(pageNum);
  cell.appendChild(frameForPage(pageNum));
  if (pageNum != null && pageNum > frontMatterPages()) buildWindowInto(cell, pageNum, { force: true });
  box.appendChild(cell);
  return box;
}

function buildPublishPages() {
  const root = document.getElementById('publish-root');
  if (!root) return;
  root.replaceChildren();
  if (!activeBook() || !markdown || !windowGeom) return;
  publishPageCss();
  const bleed = currentBleedMm();
  const gutter = params.gutterMm ?? 0;
  // The live spread cells are the page list in order (data-page, or blank
  // filler with none) — see the forced-window note on buildPublishCell().
  const ordered = [...document.querySelectorAll('#book-spreads .book-page')]
    .map(src => (src.dataset.page != null ? Number(src.dataset.page) : null));
  if (params.printFormat === 'saddle') {
    // Spreads in imposition order: slot pairs are 1-based positions into
    // the reading-order list above (null blanks included), so folding the
    // printed stack nests every sheet — same scheme as note-builder. Each
    // physical sheet contributes two consecutive pairs (front spread, back
    // spread), outermost sheet first — see saddleImposition().
    const pairs = saddleImposition(ordered.length);
    const numSheets = pairs.length / 2;
    pairs.forEach(([leftSlot, rightSlot], pairIndex) => {
      const sheetIndex = Math.floor(pairIndex / 2);
      // Creep compensation: the nested stack "pushes out" more the deeper
      // a sheet sits, so its content shifts away from the spine by a
      // growing share of the total — none at the outermost sheet, all of
      // it at the center. A single-sheet booklet has nothing to nest
      // against, so it never gets a shift.
      const creep = numSheets > 1 ? (params.creepMm || 0) * sheetIndex / (numSheets - 1) : 0;
      const leftNum = ordered[leftSlot - 1] ?? null;
      const rightNum = ordered[rightSlot - 1] ?? null;
      const sheet = document.createElement('div');
      sheet.className = 'publish-spread';
      sheet.style.width = `${params.pageWidth * 2 + 2 * bleed}mm`;
      sheet.style.height = `${params.pageHeight + 2 * bleed}mm`;
      const leftBox = buildPublishCell(leftNum);
      let leftDx = bleed - creep;
      if (gutter && leftNum != null) leftDx += pageSide(leftNum) === 'right' ? gutter : -gutter;
      leftBox.style.left = `${leftDx}mm`;
      leftBox.style.top = `${bleed}mm`;
      const rightBox = buildPublishCell(rightNum);
      let rightDx = bleed + params.pageWidth + creep;
      if (gutter && rightNum != null) rightDx += pageSide(rightNum) === 'right' ? gutter : -gutter;
      rightBox.style.left = `${rightDx}mm`;
      rightBox.style.top = `${bleed}mm`;
      sheet.append(leftBox, rightBox);
      root.appendChild(sheet);
    });
    return;
  }
  for (const pageNum of ordered) {
    const sheet = document.createElement('div');
    sheet.className = 'publish-page';
    sheet.style.width = `${params.pageWidth + 2 * bleed}mm`;
    sheet.style.height = `${params.pageHeight + 2 * bleed}mm`;
    const box = buildPublishCell(pageNum);
    let dx = bleed;
    if (gutter && pageNum != null) dx += pageSide(pageNum) === 'right' ? gutter : -gutter;
    box.style.left = `${dx}mm`;
    box.style.top = `${bleed}mm`;
    sheet.appendChild(box);
    root.appendChild(sheet);
  }
}

// Cover printing is one sheet at the flat cover size — perfect: back,
// spine, front in one piece; saddle: back + front only, no spine panel
// (no title/author/logo strip). No fold lines, no outer outline in either
// mode (publish.css strips both). Same clone idiom as course-builder's
// buildPrintCoverPage(): reuse the live #cover-spread structure (inline
// sizes/fills from renderCoverView()) and let the print stylesheet hide
// the screen-only chrome, rather than a second parallel builder. Needs
// renderCoverView() to have run — the Publish button awaits it first;
// beforeprint can't await, so it builds from whatever is live.
function buildPublishCoverPage() {
  const root = document.getElementById('publish-root');
  if (!root) return;
  root.replaceChildren();
  if (!activeBook()) return;
  publishPageCss();
  const bleed = currentBleedMm();
  const isSaddle = params.printFormat === 'saddle';
  const { w, h } = coverSheetSizeMm();
  const sheet = document.createElement('div');
  sheet.className = 'publish-cover-page' + (isSaddle ? ' is-saddle' : '');
  sheet.style.width = `${w}mm`;
  sheet.style.height = `${h}mm`;
  const spread = document.getElementById('cover-spread').cloneNode(true);
  if (isSaddle) {
    // No spine panel: its title/author/logo strip goes with it. The back
    // keeps its artwork region as designed; the front's background is
    // shifted back by the removed spine width so a whole-cover image runs
    // continuously across the fold instead of losing a spine-wide strip
    // in the middle. Zoom is untouched — only the fold gap closes.
    spread.querySelector('#cover-spine')?.remove();
    if (params.coverMode === 'whole' && params.coverWholeFillType === 'image' && params.coverWholeImage) {
      const front = spread.querySelector('#cover-front');
      if (front && front.style.backgroundImage && front.style.backgroundImage !== 'none') {
        const [x, ...rest] = front.style.backgroundPosition.split(' ');
        const xMm = parseFloat(x);
        if (Number.isFinite(xMm)) {
          front.style.backgroundPosition = `${xMm + params.spineWidth}mm${rest.length ? ` ${rest.join(' ')}` : ''}`;
        }
      }
    }
  }
  // ── Bleed fill ──────────────────────────────────────────────
  // The real panels stay exactly where they are — trim size, same
  // background math as on screen, same child positioning (title, pub box,
  // spine logo, etc. all stay put). Bleed is a purely decorative layer
  // *behind* the spread: one strip per visible panel, each reusing that
  // panel's own current background, grown by `bleed` on whichever edges are
  // the sheet's real outer edges (top/bottom for every panel, left for back
  // only, right for front only — the back/spine and spine/front boundaries
  // are fold lines, not cut edges, so they never grow). Image fills get
  // their background-position pushed by the same amount the strip's own
  // origin moved, so the same underlying image keeps reading as continuous
  // into the margin instead of restarting.
  if (bleed > 0) {
    const backW = params.pageWidth;
    const frontW = params.pageWidth;
    const spineW = isSaddle ? 0 : params.spineWidth;
    const liveBack = spread.querySelector('#cover-back');
    const liveSpine = spread.querySelector('#cover-spine');
    const liveFront = spread.querySelector('#cover-front');
    const panelSpecs = [
      { el: liveBack, x0: 0, panelW: backW, growLeft: true, growRight: false },
      ...(liveSpine ? [{ el: liveSpine, x0: backW, panelW: spineW, growLeft: false, growRight: false }] : []),
      { el: liveFront, x0: backW + spineW, panelW: frontW, growLeft: false, growRight: true },
    ];
    for (const { el, x0, panelW, growLeft, growRight } of panelSpecs) {
      if (!el) continue;
      const fill = document.createElement('div');
      fill.style.position = 'absolute';
      fill.style.left = `${bleed + x0 - (growLeft ? bleed : 0)}mm`;
      fill.style.top = '0mm';
      fill.style.width = `${panelW + (growLeft ? bleed : 0) + (growRight ? bleed : 0)}mm`;
      fill.style.height = `${h}mm`;
      fill.style.backgroundColor = el.style.backgroundColor;
      fill.style.boxShadow = el.style.boxShadow;
      if (el.style.backgroundImage && el.style.backgroundImage !== 'none') {
        fill.style.backgroundImage = el.style.backgroundImage;
        fill.style.backgroundSize = el.style.backgroundSize;
        const [oldX, oldY] = el.style.backgroundPosition.split(' ').map(v => parseFloat(v) || 0);
        fill.style.backgroundPosition = `${oldX + (growLeft ? bleed : 0)}mm ${oldY + bleed}mm`;
      }
      sheet.appendChild(fill);
    }
  }
  // --cover-inner-pad lives on #cover-view, which isn't cloned — carry it
  // onto the clone so the front info / back pubbox padding survives.
  const coverView = document.getElementById('cover-view');
  if (coverView) {
    const pad = getComputedStyle(coverView).getPropertyValue('--cover-inner-pad');
    if (pad) spread.style.setProperty('--cover-inner-pad', pad);
  }
  spread.style.position = 'absolute';
  spread.style.left = `${bleed}mm`;
  spread.style.top = `${bleed}mm`;
  // Live edit state never prints: a mid-edit textarea or an empty box's
  // "Add text…" placeholder.
  const editor = spread.querySelector('.cover-text-editor');
  const preview = spread.querySelector('.cover-text-preview');
  if (editor) editor.hidden = true;
  if (preview) {
    preview.hidden = false;
    if (preview.classList.contains('is-empty')) preview.textContent = '';
  }
  spread.querySelectorAll('.is-draggable, .is-dragging').forEach(el => {
    el.classList.remove('is-draggable', 'is-dragging');
  });
  sheet.appendChild(spread);
  root.appendChild(sheet);
}

// ── Book cover ─────────────────────────────────────────────
// Flat, unfolded layout — back cover, spine, front cover — sized off the
// same params.pageWidth/pageHeight the pages themselves use, exactly (books
// need none of course-builder's 1mm wrap allowance). The spine is its own
// setting (params.spineWidth), independent of page size.
function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

function clamp(value, min, max) { return Math.min(Math.max(value, min), max); }

// Natural pixel size of a cover image, keyed by its resolved src — read
// once per image rather than on every render, since renderCoverView()
// re-runs on each drag tick.
const coverImageNaturalSize = new Map();
function loadNaturalSize(src) {
  if (!coverImageNaturalSize.has(src)) {
    coverImageNaturalSize.set(src, new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = src;
    }));
  }
  return coverImageNaturalSize.get(src);
}

// How large an image needs to be drawn, and by how much it then overhangs
// a boxWmm×boxHmm box, to cover that box without distorting its aspect
// ratio ("whole cover" mode needs the same fit computed once against the
// combined back+spine+front box, then applied identically to all three
// panels, so it is done by hand here rather than left to CSS).
function coverFitGeometry(naturalW, naturalH, boxWmm, boxHmm) {
  const imgAspect = naturalW / naturalH;
  const boxAspect = boxWmm / boxHmm;
  const renderedWmm = imgAspect >= boxAspect ? boxHmm * imgAspect : boxWmm;
  const renderedHmm = imgAspect >= boxAspect ? boxHmm : boxWmm / imgAspect;
  return {
    renderedWmm,
    renderedHmm,
    overflowXmm: renderedWmm - boxWmm,
    overflowYmm: renderedHmm - boxHmm,
  };
}

// Caches the geometry of the most recent fit computed for each target —
// setupCoverDrag() reads it back to convert a drag distance into an
// offset% change without redoing the image load mid-drag.
const coverImageNaturalGeometry = {};

function hexToRgb(hex) {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

// #rrggbb + a 0-100 transparency into the rgba() a solid cover fill is
// actually painted with.
function hexToRgba(hex, alphaPercent) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${(alphaPercent ?? 100) / 100})`;
}

// Same alpha blend, but as {r,g,b} — used to work out what color is
// actually showing through a stack of cover fills, for picking the spine
// text's own black/white below.
function compositeOver(base, color, alphaPercent) {
  const a = (alphaPercent ?? 100) / 100;
  return {
    r: color.r * a + base.r * (1 - a),
    g: color.g * a + base.g * (1 - a),
    b: color.b * a + base.b * (1 - a),
  };
}

// An image's average color, keyed by resolved src and cached like
// loadNaturalSize() — drawn at 1×1 so the browser's own image scaling does
// the averaging. Null (rather than throwing) on any failure, so a broken
// sample just falls back to whatever's already on screen.
const coverImageAverageColor = new Map();
function loadAverageColor(src) {
  if (!coverImageAverageColor.has(src)) {
    coverImageAverageColor.set(src, new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 1;
          canvas.height = 1;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, 1, 1);
          const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
          resolve({ r, g, b });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    }));
  }
  return coverImageAverageColor.get(src);
}

function pickTextColor({ r, g, b }) {
  const brightness = (r * 299 + g * 587 + b * 114) / 1000;
  return brightness > 140 ? '#000' : '#fff';
}

// One image or color, applied to a single panel. `target` names which of
// the four independent fills (whole/back/spine/front) this panel is
// currently showing. For "whole cover" mode, all three panels are called
// with the same target and box (the combined spread), each with its own
// panelLeftMm — one continuously scaled image with no seam; per-side fills
// pass a target of their own and panelLeftMm 0.
async function applyCoverFill(target, panelEl, fillType, color, colorAlpha, imageRef, boxWmm, boxHmm, panelLeftMm = 0) {
  const label = panelEl.querySelector('.cover-panel-label');
  if (fillType === 'image' && imageRef) {
    const src = await resolveImageSrc(imageRef);
    const natural = await loadNaturalSize(src);
    if (!natural) return;
    // Fit against a vertically bleed-grown target, not the bare trim
    // height: a landscape image in a taller-than-wide cover locks to the
    // box's height with zero slack (only width overflows, which is what
    // you drag left/right) — publishing then grows the sheet into the
    // bleed margin top and bottom with nothing real left to reveal there,
    // and the browser's default background tiling wraps the opposite
    // edge of the image into that gap instead of leaving it blank. This
    // reserves `bleed` mm of genuine image above and below the trim
    // window instead, so there's always real content to bleed into (0
    // when bleed is off, so this is a no-op then). Width is untouched —
    // the existing horizontal overflow/drag already covers bleed there.
    const bleed = currentBleedMm();
    const geometry = coverFitGeometry(natural.w, natural.h, boxWmm, boxHmm + 2 * bleed);
    coverImageNaturalGeometry[target] = geometry;
    const offsetX = params[`cover${capitalize(target)}ImageOffsetX`];
    const offsetY = params[`cover${capitalize(target)}ImageOffsetY`];
    const posXmm = -(geometry.overflowXmm * offsetX / 100) - panelLeftMm;
    const posYmm = -(geometry.overflowYmm * offsetY / 100) - bleed;
    panelEl.style.backgroundColor = '';
    panelEl.style.backgroundImage = `url("${src}")`;
    panelEl.style.backgroundRepeat = 'no-repeat';
    panelEl.style.backgroundSize = `${geometry.renderedWmm}mm ${geometry.renderedHmm}mm`;
    panelEl.style.backgroundPosition = `${posXmm}mm ${posYmm}mm`;
    panelEl.classList.toggle('is-draggable', geometry.overflowXmm > 0.01 || geometry.overflowYmm > 0.01);
    if (label) label.hidden = true;
  } else {
    panelEl.style.backgroundImage = 'none';
    panelEl.style.backgroundColor = hexToRgba(color || '#ffffff', colorAlpha);
    panelEl.classList.remove('is-draggable');
    if (label) label.hidden = false;
  }
}

async function renderCoverView() {
  const book = activeBook();
  if (!book) return;
  // Exact page size — unlike course-builder, books need no 1mm wrap
  // allowance around the cover.
  const backW = params.pageWidth;
  const frontW = params.pageWidth;
  const spineW = params.spineWidth;
  const height = params.pageHeight;

  document.getElementById('cover-spread').style.height = `${height}mm`;
  document.getElementById('cover-back').style.width = `${backW}mm`;
  document.getElementById('cover-front').style.width = `${frontW}mm`;
  document.getElementById('cover-spine').style.width = `${spineW}mm`;

  // Every padding used across the cover is grid-based, so it tracks the
  // book's own grid — outer spacing a full grid unit, padding inside the
  // white boxes half that (--cover-inner-pad, read by their CSS).
  const coverPad = params.gridSize;
  document.getElementById('cover-view').style.setProperty('--cover-inner-pad', `${coverPad / 2}mm`);

  // Front cover's brand mark — top-right, same width:height proportion as
  // this book's own pages, 10 grid units tall — and, to its left, a white
  // info panel holding the book title, at the same top and height. Applies
  // in both modes, so this isn't inside the whole/per-side branch below.
  const frontMark = document.getElementById('cover-front-mark');
  const frontInfo = document.getElementById('cover-front-info');
  if (frontMark) {
    const markPadding = coverPad;
    const markHeight = 10 * params.gridSize;
    const markWidth = markHeight * (params.pageWidth / params.pageHeight);
    frontMark.style.top = `${markPadding}mm`;
    frontMark.style.right = `${markPadding}mm`;
    frontMark.style.width = `${markWidth}mm`;
    frontMark.style.height = `${markHeight}mm`;

    if (frontInfo) {
      const infoWidth = frontW - markPadding * 3 - markWidth;
      frontInfo.style.top = `${markPadding}mm`;
      frontInfo.style.left = `${markPadding}mm`;
      frontInfo.style.width = `${infoWidth}mm`;
      frontInfo.style.height = `${markHeight}mm`;
      // Books have no course code: the code slot stays hidden, the big
      // title slot takes the book title, and the byline below it takes the
      // author — hidden outright when no author is set, so an empty field
      // leaves no gap.
      document.getElementById('cover-front-code').hidden = true;
      document.getElementById('cover-front-title').textContent = title;
      const personEl = document.getElementById('cover-front-person');
      personEl.hidden = !author;
      document.getElementById('cover-front-person-name').textContent = author;
      document.getElementById('cover-front-person-role').textContent = '';
    }
  }

  // Back cover's text box — same left/right padding as the front's
  // mark/info above, height in whole grid units, anchored to whichever edge
  // params.coverBackTextAlign names. Applies in both modes.
  // Publisher block along the bottom edge — same width as the text box,
  // 5 grids tall, both grid-based.
  // Always present; the bottom-aligned text box stacks above it.
  const pubGrids = 5;
  const pubH = pubGrids * params.gridSize;
  const pubBox = document.getElementById('cover-back-pubbox');
  if (pubBox) {
    const textPadding = coverPad;
    pubBox.style.left = `${textPadding}mm`;
    pubBox.style.width = `${backW - textPadding * 2}mm`;
    pubBox.style.height = `${pubH}mm`;
    pubBox.style.bottom = `${textPadding}mm`;
    // Per-book ISBN and profile country resolve here, like the leaves —
    // and the ISBN doubles as the barcode: a valid 12/13-digit number
    // draws an EAN-13, anything else leaves the slot empty.
    document.getElementById('cover-back-pubisbn').textContent = `ISBN: ${isbn}`;
    document.getElementById('cover-back-pubcountry').textContent = profile.country;
    document.getElementById('cover-back-barcode').innerHTML = ean13Barcode(isbn);
  }
  const backText = document.getElementById('cover-back-text');
  document.getElementById('coverBackTextEnabled').checked = params.coverBackTextEnabled;
  if (backText) {
    backText.hidden = !params.coverBackTextEnabled;
    const textPadding = coverPad;
    const alignBottom = params.coverBackTextAlign === 'bottom';
    backText.style.top = alignBottom ? '' : `${textPadding}mm`;
    backText.style.bottom = alignBottom ? `${textPadding + pubH + textPadding}mm` : '';
    backText.style.left = `${textPadding}mm`;
    backText.style.width = `${backW - textPadding * 2}mm`;
    backText.style.height = `${params.coverBackTextHeightGrids * params.gridSize}mm`;

    const resizeHandle = document.getElementById('cover-back-resize');
    resizeHandle.style.top = alignBottom ? '-3px' : '';
    resizeHandle.style.bottom = alignBottom ? '' : '-3px';

    const alignBtn = document.getElementById('cover-back-text-align');
    alignBtn.title = alignBottom ? 'Align to top' : 'Align to bottom';
    alignBtn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${COVER_TEXT_ALIGN_ICONS[params.coverBackTextAlign]}</svg>`;

    const backPreview = document.getElementById('cover-back-preview');
    if (params.coverBackText) {
      backPreview.classList.remove('is-empty');
      backPreview.innerHTML = restoreMath(restoreFootnoteRefs(renderMarkdown(markFootnoteRefs(markMath(params.coverBackText)))));
    } else {
      backPreview.classList.add('is-empty');
      backPreview.textContent = 'Add text…';
    }
  }

  // The per-side control row spans the same overall width as #cover-spread
  // below, split into three equal columns rather than matching each
  // panel's own width — a panel-matched spine column is normally far too
  // narrow for real controls.
  const perSide = document.getElementById('cover-fill-perside');
  if (perSide) perSide.style.width = `${backW + spineW + frontW}mm`;

  document.querySelectorAll('#coverMode button').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.value === params.coverMode);
  });
  // Not part of the sidebar PARAM_FIELDS wiring (it lives in the workspace
  // next to what it sizes), so it is synced here rather than in
  // writeParams() — per-book values stay visible across book switches.
  document.getElementById('spineWidth').value = params.spineWidth;
  document.getElementById('cover-fill-whole').hidden = params.coverMode !== 'whole';
  document.getElementById('cover-fill-perside').hidden = params.coverMode !== 'perSide';

  for (const target of ['whole', 'back', 'front']) {
    const row = document.querySelector(`.cover-fill-row[data-target="${target}"]`);
    if (!row) continue;
    const fillType = params[`cover${capitalize(target)}FillType`];
    row.querySelectorAll('.cover-fill-type-toggle button').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.type === fillType);
    });
    row.querySelector('.cover-fill-color').hidden = fillType !== 'color';
    row.querySelector('.cover-fill-color').value = params[`cover${capitalize(target)}Color`];
    row.querySelector('.cover-fill-alpha').hidden = fillType !== 'color';
    row.querySelector('.cover-fill-alpha').value = params[`cover${capitalize(target)}ColorAlpha`];
    row.querySelector('.cover-fill-image-btn').hidden = fillType !== 'image';
  }

  // Colour-only rows — no type toggle to update, just the swatch/slider.
  for (const target of ['spine', 'wholeSpine']) {
    const row = document.querySelector(`.cover-fill-row[data-target="${target}"]`);
    if (!row) continue;
    row.querySelector('.cover-fill-color').value = params[`cover${capitalize(target)}Color`];
    row.querySelector('.cover-fill-alpha').value = params[`cover${capitalize(target)}ColorAlpha`];
  }

  const backEl = document.getElementById('cover-back');
  const spineEl = document.getElementById('cover-spine');
  const frontEl = document.getElementById('cover-front');

  if (params.coverMode === 'whole') {
    // Same box (the full spread) and each panel's own left-edge offset into
    // it — one background sprite across several boxes, so the image reads
    // as continuous once the gapless panels sit side by side.
    const boxW = backW + spineW + frontW;
    await Promise.all([
      applyCoverFill('whole', backEl, params.coverWholeFillType, params.coverWholeColor, params.coverWholeColorAlpha, params.coverWholeImage, boxW, height, 0),
      applyCoverFill('whole', spineEl, params.coverWholeFillType, params.coverWholeColor, params.coverWholeColorAlpha, params.coverWholeImage, boxW, height, backW),
      applyCoverFill('whole', frontEl, params.coverWholeFillType, params.coverWholeColor, params.coverWholeColorAlpha, params.coverWholeImage, boxW, height, backW + spineW),
    ]);
    // The spine's own optional tint sits *over* whatever's already there —
    // an inset box-shadow the full size of the panel paints on top without
    // needing an extra element.
    spineEl.style.boxShadow = `inset 0 0 0 999px ${hexToRgba(params.coverWholeSpineColor, params.coverWholeSpineColorAlpha)}`;
  } else {
    spineEl.style.boxShadow = 'none';
    await Promise.all([
      applyCoverFill('back', backEl, params.coverBackFillType, params.coverBackColor, params.coverBackColorAlpha, params.coverBackImage, backW, height),
      applyCoverFill('spine', spineEl, 'color', params.coverSpineColor, params.coverSpineColorAlpha, null, spineW, height),
      applyCoverFill('front', frontEl, params.coverFrontFillType, params.coverFrontColor, params.coverFrontColorAlpha, params.coverFrontImage, frontW, height),
    ]);
  }

  // Author and title running down the spine — "·"-joined one-liners like
  // the course cover's code/title. The separator hides with an empty
  // author so it never dangles. Its top margin lines up with where the
  // title text starts inside the front info panel (outer + inner padding).
  document.getElementById('cover-spine-code').textContent = author;
  document.getElementById('cover-spine-sep').hidden = !author;
  document.getElementById('cover-spine-title').textContent = title;
  document.getElementById('cover-spine-info').style.marginTop = `${coverPad * 1.5}mm`;
  document.querySelector('#cover-spine .cover-panel-label').hidden = true;
  // Pockit logo at the spine's bottom edge: full logo at 8mm and above,
  // mark-only below (too narrow to read the lockup). Same offset as the
  // info's own top margin. Sizing lives in CSS (intrinsic, capped) so the
  // aspect always survives; sub-5mm spines get tighter side insets.
  const spineLogo = document.getElementById('cover-spine-logo');
  spineLogo.src = spineW >= 8 ? 'images/pockit-logo.png' : 'images/pockit-logo-shape.png';
  spineLogo.classList.toggle('is-narrow', spineW < 5);
  spineLogo.style.bottom = `${coverPad * 1.5}mm`;

  // The publisher block always occupies the panel bottom now, so the
  // "Back" placeholder would only ever render underneath something —
  // hidden unconditionally.
  document.querySelector('#cover-back .cover-panel-label').hidden = true;

  // Black or white, whichever reads against what the spine is actually
  // showing — composited the same way it's actually painted.
  let spineBase = { r: 255, g: 255, b: 255 };
  if (params.coverMode === 'whole') {
    if (params.coverWholeFillType === 'image' && params.coverWholeImage) {
      const avg = await loadAverageColor(await resolveImageSrc(params.coverWholeImage));
      if (avg) spineBase = avg;
    } else {
      spineBase = compositeOver(spineBase, hexToRgb(params.coverWholeColor), params.coverWholeColorAlpha);
    }
    spineBase = compositeOver(spineBase, hexToRgb(params.coverWholeSpineColor), params.coverWholeSpineColorAlpha);
  } else {
    spineBase = compositeOver(spineBase, hexToRgb(params.coverSpineColor), params.coverSpineColorAlpha);
  }
  document.getElementById('cover-spine-info').style.color = pickTextColor(spineBase);
}

function setCoverMode(mode) {
  if (!activeBook()) return;
  params.coverMode = mode;
  save();
  renderCoverView();
}

function setCoverFillType(target, type) {
  if (!activeBook()) return;
  params[`cover${capitalize(target)}FillType`] = type;
  save();
  renderCoverView();
}

// Which fill target and box a drag on this physical panel affects — in
// "whole cover" mode every panel drags the one shared 'whole' fit against
// the combined spread box; in "per side" mode each panel drags only its
// own fit against its own box.
function coverDragGeometry(panelKind) {
  const backW = params.pageWidth;
  const frontW = params.pageWidth;
  const spineW = params.spineWidth;
  const height = params.pageHeight;
  if (params.coverMode === 'whole') {
    return { target: 'whole', boxWmm: backW + spineW + frontW, boxHmm: height, refEl: document.getElementById('cover-spread') };
  }
  const boxWmm = panelKind === 'back' ? backW : panelKind === 'spine' ? spineW : frontW;
  return { target: panelKind, boxWmm, boxHmm: height, refEl: document.getElementById(`cover-${panelKind}`) };
}

// Click-drag repositioning for a cover image scaled to "cover" its box —
// dragging the image itself is the more direct gesture than any slider.
// Reads the fit geometry applyCoverFill() cached on its last render.
function setupCoverDrag(panelKind) {
  const panelEl = document.getElementById(`cover-${panelKind}`);
  panelEl.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const { target, boxWmm, boxHmm, refEl } = coverDragGeometry(panelKind);
    if (params[`cover${capitalize(target)}FillType`] !== 'image') return;
    const geometry = coverImageNaturalGeometry[target];
    if (!geometry || (geometry.overflowXmm <= 0.01 && geometry.overflowYmm <= 0.01)) return;

    event.preventDefault();
    const rect = refEl.getBoundingClientRect();
    const pxPerMmX = rect.width / boxWmm;
    const pxPerMmY = rect.height / boxHmm;
    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const startOffsetX = params[`cover${capitalize(target)}ImageOffsetX`];
    const startOffsetY = params[`cover${capitalize(target)}ImageOffsetY`];
    panelEl.classList.add('is-dragging');

    const onMove = moveEvent => {
      const dxMm = (moveEvent.clientX - startClientX) / pxPerMmX;
      const dyMm = (moveEvent.clientY - startClientY) / pxPerMmY;
      // Dragging the image itself right reveals more of its left edge —
      // i.e. decreases the offset% — the inverse of dragging a crop window
      // over a fixed image.
      const dOffsetX = geometry.overflowXmm > 0 ? -(dxMm / geometry.overflowXmm) * 100 : 0;
      const dOffsetY = geometry.overflowYmm > 0 ? -(dyMm / geometry.overflowYmm) * 100 : 0;
      params[`cover${capitalize(target)}ImageOffsetX`] = clamp(startOffsetX + dOffsetX, 0, 100);
      params[`cover${capitalize(target)}ImageOffsetY`] = clamp(startOffsetY + dOffsetY, 0, 100);
      renderCoverView();
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      panelEl.classList.remove('is-dragging');
      save();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
}

// Palette + picture-frame icons for the fill-type toggle — icon-only keeps
// the toggle narrow (see the CSS).
const COVER_FILL_ICONS = {
  color: '<path d="M12 3a9 9 0 100 18c1.4 0 2-.85 2-1.9 0-.5-.2-.9-.4-1.3-.2-.4-.4-.8-.4-1.3 0-.9.7-1.5 1.6-1.5H16.5A3.5 3.5 0 0020 11.5C20 6.8 16.4 3 12 3z"/>'
    + '<circle cx="7.5" cy="11" r="1.3" fill="currentColor" stroke="none"/>'
    + '<circle cx="9" cy="7.5" r="1.3" fill="currentColor" stroke="none"/>'
    + '<circle cx="13" cy="6.7" r="1.3" fill="currentColor" stroke="none"/>'
    + '<circle cx="16" cy="8.7" r="1.3" fill="currentColor" stroke="none"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/>'
    + '<circle cx="8.5" cy="9.5" r="1.5"/>'
    + '<path d="M21 16l-5.5-5.5a1.5 1.5 0 00-2.1 0L4 19"/>',
};

// Box outline with a filled band at whichever edge — shows the back cover
// text box's *current* anchor side on #cover-back-text-align.
const COVER_TEXT_ALIGN_ICONS = {
  top: '<rect x="4" y="9" width="16" height="11" rx="1"/>'
    + '<rect x="4" y="4" width="16" height="3" rx="1" fill="currentColor" stroke="none"/>',
  bottom: '<rect x="4" y="4" width="16" height="11" rx="1"/>'
    + '<rect x="4" y="17" width="16" height="3" rx="1" fill="currentColor" stroke="none"/>',
};

// Transparency slider shared by every colour swatch — plain
// <input type="color"> has no alpha channel, so this is the only way to
// set one; hexToRgba() reads it back.
function buildCoverAlphaInput(target) {
  const alphaInput = document.createElement('input');
  alphaInput.type = 'range';
  alphaInput.className = 'cover-fill-alpha';
  alphaInput.min = 0;
  alphaInput.max = 100;
  alphaInput.title = 'Transparency';
  alphaInput.addEventListener('input', () => {
    if (!activeBook()) return;
    params[`cover${capitalize(target)}ColorAlpha`] = Number(alphaInput.value);
    save();
    renderCoverView();
  });
  return alphaInput;
}

// One row's worth of controls — a type toggle plus whichever of the color
// input/image button that type needs — built once per target and left in
// the DOM from then on; renderCoverView() only ever updates their
// values/visibility, never rebuilds them.
function buildCoverFillRow(target, label) {
  const row = document.createElement('div');
  row.className = 'cover-fill-row';
  row.dataset.target = target;

  const labelEl = document.createElement('span');
  labelEl.className = 'cover-fill-label';
  labelEl.textContent = label;
  row.appendChild(labelEl);

  const controls = document.createElement('div');
  controls.className = 'cover-fill-controls';
  row.appendChild(controls);

  const typeToggle = document.createElement('div');
  typeToggle.className = 'segmented cover-fill-type-toggle';
  for (const type of ['color', 'image']) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.title = type === 'color' ? 'Colour' : 'Image';
    btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${COVER_FILL_ICONS[type]}</svg>`;
    btn.dataset.type = type;
    btn.addEventListener('click', () => setCoverFillType(target, type));
    typeToggle.appendChild(btn);
  }
  controls.appendChild(typeToggle);

  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  colorInput.className = 'cover-fill-color';
  colorInput.addEventListener('input', () => {
    if (!activeBook()) return;
    params[`cover${capitalize(target)}Color`] = colorInput.value;
    save();
    renderCoverView();
  });
  controls.appendChild(colorInput);
  controls.appendChild(buildCoverAlphaInput(target));

  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = ACCEPTED_IMAGES;
  picker.hidden = true;

  const imageBtn = document.createElement('button');
  imageBtn.type = 'button';
  imageBtn.className = 'cover-fill-image-btn';
  imageBtn.textContent = 'Choose Image…';
  imageBtn.addEventListener('click', () => picker.click());
  controls.appendChild(imageBtn);

  const note = document.createElement('span');
  note.className = 'cover-fill-note';
  controls.appendChild(note);

  controls.appendChild(picker);
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    if (!file) return;
    note.textContent = 'Uploading…';
    try {
      const { src } = await uploadImage(file);
      params[`cover${capitalize(target)}Image`] = src;
      note.textContent = '';
      save();
      renderCoverView();
    } catch (error) {
      // Most likely cause: opened from file://, so there's no dev server.
      let message = error instanceof TypeError ? 'No dev server — run npm start.' : error.message;
      if (error.message && (error.message.includes('Upload failed') || error.message.includes('405') || error.message.includes('404'))) {
        message += ' Switch storage to a folder (profile panel, top right) to keep images with the book.';
      }
      note.textContent = message;
    }
  });

  return row;
}

// Colour-only row — just a swatch and transparency slider, no type toggle
// or image option. Used for the spine in both modes: too narrow for an
// independently-fit image in per-side mode, and in whole-cover mode it's a
// tint over the shared image/color rather than a fill of its own.
function buildCoverColorRow(target, label) {
  const row = document.createElement('div');
  row.className = 'cover-fill-row';
  row.dataset.target = target;

  const labelEl = document.createElement('span');
  labelEl.className = 'cover-fill-label';
  labelEl.textContent = label;
  row.appendChild(labelEl);

  const controls = document.createElement('div');
  controls.className = 'cover-fill-controls';
  row.appendChild(controls);

  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  colorInput.className = 'cover-fill-color';
  colorInput.addEventListener('input', () => {
    if (!activeBook()) return;
    params[`cover${capitalize(target)}Color`] = colorInput.value;
    save();
    renderCoverView();
  });
  controls.appendChild(colorInput);
  controls.appendChild(buildCoverAlphaInput(target));

  return row;
}

// Run once at startup — the rows themselves are permanent; only their state
// changes after this.
function initCoverFillRows() {
  const whole = document.getElementById('cover-fill-whole');
  whole.appendChild(buildCoverFillRow('whole', 'Cover'));
  whole.appendChild(buildCoverColorRow('wholeSpine', 'Spine'));

  const perSide = document.getElementById('cover-fill-perside');
  perSide.appendChild(buildCoverFillRow('back', 'Back'));
  perSide.appendChild(buildCoverColorRow('spine', 'Spine'));
  perSide.appendChild(buildCoverFillRow('front', 'Front'));
}

// Back cover's text box — a rendered preview that swaps for a plain
// textarea on click/focus, and back again on blur — backed by
// params.coverBackText. Wired up once; renderCoverView() only updates its
// geometry and the preview's rendered content from then on.
function initCoverBackText() {
  const box = document.getElementById('cover-back-text');
  const preview = document.getElementById('cover-back-preview');
  const editor = document.getElementById('cover-back-editor');
  const alignBtn = document.getElementById('cover-back-text-align');
  const resizeHandle = document.getElementById('cover-back-resize');

  // setupCoverDrag()'s pointerdown listener lives on #cover-back itself —
  // stop the bubble here so editing text, resizing, or flipping alignment
  // never also starts that drag.
  box.addEventListener('pointerdown', event => event.stopPropagation());

  const enterEditing = () => {
    editor.value = params.coverBackText || '';
    preview.hidden = true;
    editor.hidden = false;
    editor.focus();
    editor.setSelectionRange(editor.value.length, editor.value.length);
  };

  preview.addEventListener('click', enterEditing);
  preview.addEventListener('focus', enterEditing);

  editor.addEventListener('blur', () => {
    if (!activeBook()) return;
    params.coverBackText = editor.value;
    editor.hidden = true;
    preview.hidden = false;
    save();
    renderCoverView();
  });

  alignBtn.addEventListener('click', () => {
    if (!activeBook()) return;
    params.coverBackTextAlign = params.coverBackTextAlign === 'bottom' ? 'top' : 'bottom';
    save();
    renderCoverView();
  });

  resizeHandle.addEventListener('pointerdown', event => {
    event.preventDefault();
    const coverHeightMm = params.pageHeight;
    // Measured rather than assumed, so it survives browser zoom.
    const pxPerMm = document.getElementById('cover-back').getBoundingClientRect().height / coverHeightMm;
    const startY = event.clientY;
    const startGrids = params.coverBackTextHeightGrids;
    const align = params.coverBackTextAlign;
    const minGrids = 1;
    // Reserve the publisher block plus padding around it, so a dragged box
    // can never swallow it: top pad + gap + pub height + bottom pad.
    const maxGrids = Math.max(minGrids, Math.floor((coverHeightMm - 8 * params.gridSize) / params.gridSize));
    let grids = startGrids;

    const onMove = moveEvent => {
      const dyMm = (moveEvent.clientY - startY) / pxPerMm;
      // Top-aligned: the top edge is pinned, so dragging down grows it.
      // Bottom-aligned: the bottom edge is pinned, so dragging up grows it.
      const deltaMm = align === 'bottom' ? -dyMm : dyMm;
      grids = clamp(startGrids + Math.round(deltaMm / params.gridSize), minGrids, maxGrids);
      box.style.height = `${grids * params.gridSize}mm`;
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      params.coverBackTextHeightGrids = grids;
      save();
      renderCoverView();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
}

// Cover images store a reference, never a URL — vault-mode references
// (attachments/<hash>.<ext>) resolve through the active adapter's own
// attachments capability; anything else (a dev-server /images/books/…
// path) is used as-is.
async function resolveImageSrc(reference) {
  if (!reference) return '';
  if (activeAdapter.attachments && reference.startsWith('attachments/')) {
    return activeAdapter.attachments.resolve(activeBook().id, reference);
  }
  return reference;
}

async function uploadImage(file) {
  if (!file) throw new Error('No file.');

  if (activeAdapter.attachments) {
    return activeAdapter.attachments.save(activeBook().id, file);
  }

  const response = await fetch(
    `/api/upload-image?book=${encodeURIComponent(title || 'book')}`,
    { method: 'POST', headers: { 'content-type': file.type }, body: file }
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Upload failed (${response.status}).`);
  return data;
}

// The pages workspace gives way to the cover while it is open —
// showCoverWorkspace() hides it (and the fixed source pane, plus the
// workspace offset that belongs to that pane); render() below restores it
// on close, so open/close round-trips through the same state.
let coverOpen = false;

function showCoverWorkspace() {
  document.getElementById('book-split').hidden = true;
  document.getElementById('book-empty').hidden = true;
  document.getElementById('book-source-pane').hidden = true;
  document.getElementById('workspace').style.marginLeft = '';
  document.getElementById('cover-view').hidden = false;
}

function openCoverView() {
  if (!activeBook()) {
    setStatus('Create a book first with + in the sidebar.', true);
    return;
  }
  coverOpen = true;
  document.getElementById('book-cover-btn').classList.add('is-active');
  showCoverWorkspace();
  renderCoverView();
}

function closeCoverView() {
  coverOpen = false;
  document.getElementById('cover-view').hidden = true;
  document.getElementById('book-cover-btn').classList.remove('is-active');
  render();
}

function render() {
  if (document.activeElement !== document.getElementById('bookTitle')) {
    document.getElementById('bookTitle').value = title;
  }
  if (document.activeElement !== document.getElementById('bookAuthor')) {
    document.getElementById('bookAuthor').value = author;
  }
  if (document.activeElement !== document.getElementById('bookIsbn')) {
    document.getElementById('bookIsbn').value = isbn;
  }
  for (const [id, field] of [['profileEditorName', 'editorName'], ['profileCity', 'city'], ['profileCountry', 'country'], ['profileTypeface', 'typeface']]) {
    if (document.activeElement !== document.getElementById(id)) {
      document.getElementById(id).value = profile[field];
    }
  }
  if (document.activeElement !== document.getElementById('profileCopyrightInfo')) {
    document.getElementById('profileCopyrightInfo').value = profile.copyrightInfo ?? COPYRIGHT_DEFAULT;
  }
  // Same live dimensions line as course-builder's sidebar header.
  document.querySelector('#sidebar-header p').textContent =
    `${params.pageWidth}mm × ${params.pageHeight}mm · ${params.gridSize}mm grid`;
  renderBookList();
  updateStorageUI();
  renderBlocks();
  paginate();
  // After pagination: heading page numbers are freshly measured, so the
  // nav picks them up in this same pass.
  renderContents();
  // The cover replaces the pages workspace while open — re-hide it and
  // re-render the cover (the book behind it may just have changed) rather
  // than leaving both up.
  if (coverOpen) {
    if (!activeBook()) closeCoverView();
    else {
      showCoverWorkspace();
      renderCoverView();
    }
  }
}

function slugify(value) {
  return value.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-_]/g, '') || 'book';
}

function download() {
  if (!activeBook() || !markdown) {
    setStatus(activeBook()
      ? 'Nothing to download yet — upload an HTML or TeX file or type some markdown first.'
      : 'Create a book first with + in the sidebar.', true);
    return;
  }
  const blob = new Blob([markdown], { type: 'text/markdown' });
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = `${slugify(title)}.md`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
  setStatus(`Downloaded ${anchor.download}.`);
}

function importFile(file) {
  if (!file) return;
  const book = activeBook();
  if (!book) {
    setStatus('Create a book first with + in the sidebar, then upload into it.', true);
    return;
  }
  if (!looksImportable(file)) {
    setStatus('That doesn’t look like an importable file — pick a .html or .tex file.', true);
    return;
  }
  // One-off conversion at creation: an existing book is only ever replaced
  // on explicit confirm, never merged — there is no re-import path.
  if (markdown && !window.confirm('Replace the current book with this file? This cannot be undone.')) {
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    const raw = String(reader.result || '');
    let converted = '';
    try {
      converted = await convertImportFile(file, raw);
    } catch (error) {
      console.error('[book-builder] conversion failed', error);
      setStatus(`Could not convert that file (${error.message}). Nothing was changed.`, true);
      return;
    }
    console.info('[book-builder] sidebar import', { file: file.name, rev: HTML_CONVERTER_REV, rawLen: raw.length, outLen: converted.length, outHead: converted.slice(0, 80) });
    if (!converted) {
      setStatus('No convertible text found in that file. Nothing was changed.', true);
      return;
    }
    // Resolved here, not from the outer `book`: the read is async, so the
    // active book may have changed while it was in flight — the import
    // lands on whichever book is active when it completes.
    const target = activeBook();
    if (!target) {
      setStatus('The book was closed before the import finished. Nothing was changed.', true);
      return;
    }
    target.markdown = converted;
    // Import never touches the title — it stays exactly as the user set it.
    adoptBook(target);
    save();
    render();
    setStatus(`Imported ${file.name}.`);
  };
  reader.onerror = () => setStatus('Could not read that file. Nothing was changed.', true);
  reader.readAsText(file);
}

// Source pane sizing: fixed pane tracks the page width, workspace offsets
// past it. Narrow viewports drop back to a stacked static pane (see the
// media query) by clearing both inline styles.
function layoutSourcePane() {
  const pane = document.getElementById('book-source-pane');
  const workspace = document.getElementById('workspace');
  if (window.innerWidth <= 760) {
    pane.style.width = '';
    workspace.style.marginLeft = '';
    return;
  }
  pane.style.width = `${params.pageWidth}mm`;
  workspace.style.marginLeft = `${params.pageWidth}mm`;
}

// ── Add-book dialog ──────────────────────────────────────────
// Same anchored-popover shape as course-builder's own add-course dialog
// (see openAddCourseDialog/closeAddCourseDialog there): always opens
// blank, since a new book starts empty by definition — there is nothing
// to prefill from. Only an explicit OK creates the book.
function openAddBookDialog(anchor) {
  document.getElementById('newBookTitle').value = '';
  document.getElementById('newBookAuthor').value = '';
  clearPendingImport();
  document.getElementById('add-book-dialog-backdrop').hidden = false;
  const dialog = document.getElementById('add-book-dialog');
  dialog.hidden = false;
  positionPopover(dialog, anchor);
  document.getElementById('newBookTitle').focus();
}

function closeAddBookDialog(confirmed) {
  document.getElementById('add-book-dialog-backdrop').hidden = true;
  document.getElementById('add-book-dialog').hidden = true;
  if (!confirmed) {
    clearPendingImport();
    return;
  }
  addBook(document.getElementById('newBookTitle').value.trim(), document.getElementById('newBookAuthor').value.trim());
  // A file picked in the dialog converts into the new book — then
  // the editor view takes over regardless of what was showing before.
  if (pendingImportMarkdown) {
    const book = activeBook();
    if (book) {
      markdown = pendingImportMarkdown;
      book.markdown = markdown;
      save();
    }
    clearPendingImport();
  }
  if (coverOpen) closeCoverView();
  else render();
}

// A file picked in the New Book dialog: converted up front so OK
// can land it straight into the new book. The title stays exactly as
// typed — never derived from the filename.
let pendingImportMarkdown = null;

function clearPendingImport() {
  pendingImportMarkdown = null;
  document.getElementById('addBookFilePicker').value = '';
  document.getElementById('addBookImportStatus').textContent = '';
}

// Import accepts HTML and TeX alike — Turndown and @mdgate/latex do the
// converting (see _lib/html-to-markdown.js and _lib/tex-to-markdown.js);
// the TeX branch is async, so both callers below await it.
// TeX detection by extension plus exact MIME types only — never a
// substring match: 'text/html'.includes('tex') is true, which once routed
// every HTML import into the LaTeX converter (silent near-verbatim
// passthrough, no error). Unknown/octet-stream types fall back to the
// extension, which is what .tex uploads carry anyway.
function isTexFile(file) {
  if (/\.tex$/i.test(file.name || '')) return true;
  const type = String(file.type || '').toLowerCase().split(';')[0].trim();
  return type === 'application/x-tex' || type === 'text/x-tex';
}

function looksImportable(file) {
  return /\.html?$/i.test(file.name) || isTexFile(file)
    || (file.type && file.type.includes('html'));
}

function convertImportFile(file, text) {
  return isTexFile(file) ? convertTexToMarkdown(text) : convertHtmlToMarkdown(text);
}

function stageDialogImport(file) {
  const status = document.getElementById('addBookImportStatus');
  if (!file) return;
  if (!looksImportable(file)) {
    status.textContent = 'That doesn’t look like an importable file — pick a .html or .tex file.';
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    const raw = String(reader.result || '');
    let converted = '';
    try {
      converted = await convertImportFile(file, raw);
    } catch (error) {
      console.error('[book-builder] conversion failed', error);
      status.textContent = `Could not convert that file (${error.message}).`;
      return;
    }
    console.info('[book-builder] dialog import', { file: file.name, rev: HTML_CONVERTER_REV, rawLen: raw.length, outLen: converted.length, outHead: converted.slice(0, 80) });
    if (!converted) {
      status.textContent = 'No convertible text found in that file.';
      return;
    }
    pendingImportMarkdown = converted;
    status.textContent = `Ready to import ${file.name}.`;
  };
  reader.onerror = () => { status.textContent = 'Could not read that file.'; };
  reader.readAsText(file);
}

// ── Confirm dialog ─────────────────────────────────────────────
// Same pair as course-builder's openConfirmDialog/closeConfirmDialog:
// one pending action at a time, anchored to its trigger. Backdrop and
// Cancel both back out without running anything — only an explicit
// Delete commits.
let confirmAction = null;

function openConfirmDialog(message, onConfirm, anchor) {
  const dialog = document.getElementById('confirm-dialog');
  document.getElementById('confirm-dialog-message').textContent = message;
  confirmAction = onConfirm;
  document.getElementById('confirm-dialog-backdrop').hidden = false;
  dialog.hidden = false;
  positionPopover(dialog, anchor);
  document.getElementById('confirmOk').focus();
}

function closeConfirmDialog(confirmed) {
  document.getElementById('confirm-dialog-backdrop').hidden = true;
  document.getElementById('confirm-dialog').hidden = true;
  const action = confirmAction;
  confirmAction = null;
  if (confirmed) action?.();
}

// ── Wiring ──
document.getElementById('bookTitle').addEventListener('input', event => {
  const book = activeBook();
  if (!book) return;
  title = event.target.value;
  book.title = title;
  // Saved per keystroke, rendered on blur (below): the header shows the
  // book title, so rendering here would rebuild + repaginate the whole
  // book on every keystroke — the same cost the source input avoids.
  save();
});
document.getElementById('bookTitle').addEventListener('blur', () => {
  if (!activeBook()) return;
  // Picks up the rename in the dropdown (via renderBookList) and the
  // page headers in one pass.
  render();
});
document.getElementById('bookAuthor').addEventListener('input', event => {
  const book = activeBook();
  if (!book) return;
  author = event.target.value;
  book.author = author;
  save();
});
document.getElementById('bookAuthor').addEventListener('blur', () => {
  if (!activeBook()) return;
  render();
});
document.getElementById('bookIsbn').addEventListener('input', event => {
  const book = activeBook();
  if (!book) return;
  isbn = event.target.value;
  book.isbn = isbn;
  save();
});
document.getElementById('bookIsbn').addEventListener('blur', () => {
  if (!activeBook()) return;
  render();
});
for (const [id, field] of [['profileEditorName', 'editorName'], ['profileCity', 'city'], ['profileCountry', 'country'], ['profileTypeface', 'typeface']]) {
  document.getElementById(id).addEventListener('input', event => {
    profile[field] = event.target.value;
    save();
  });
}
document.getElementById('profileCopyrightInfo').addEventListener('input', event => {
  profile.copyrightInfo = event.target.value;
  // Saved per keystroke, rendered on blur/panel-close like the sources.
  save();
});
document.getElementById('profileCopyrightInfo').addEventListener('blur', () => {
  render();
});
document.getElementById('bookSource').addEventListener('input', event => {
  const book = activeBook();
  if (!book) return;
  markdown = event.target.value;
  book.markdown = markdown;
  // Saved per keystroke so nothing is ever lost, but the preview — and the
  // contents list — wait for blur, like the pages.
  save();
});
document.getElementById('bookSource').addEventListener('blur', () => {
  if (!activeBook()) return;
  render();
});
for (const key of PARAM_FIELDS) {
  const el = document.getElementById(key);
  if (!el) continue;
  const handler = () => {
    if (!activeBook()) return;
    readParams();
    save();
    render();
  };
  el.addEventListener('input', handler);
  el.addEventListener('change', handler);
}
document.getElementById('newBookBtn').addEventListener('click', () => {
  document.getElementById('bookFilePicker').click();
});
document.getElementById('bookFilePicker').addEventListener('change', event => {
  importFile(event.target.files[0]);
  event.target.value = '';
});
document.getElementById('downloadBtn').addEventListener('click', download);
document.getElementById('add-book-btn').addEventListener('click', event => {
  openAddBookDialog(event.currentTarget);
});
document.getElementById('addBookCancel').addEventListener('click', () => closeAddBookDialog(false));
document.getElementById('addBookOk').addEventListener('click', () => closeAddBookDialog(true));
document.getElementById('add-book-dialog-backdrop').addEventListener('click', () => closeAddBookDialog(false));
document.getElementById('addBookImportBtn').addEventListener('click', () => {
  document.getElementById('addBookFilePicker').click();
});
document.getElementById('addBookFilePicker').addEventListener('change', event => {
  stageDialogImport(event.target.files[0]);
  event.target.value = '';
});
document.getElementById('newBookTitle').addEventListener('keydown', event => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  closeAddBookDialog(true);
});
document.getElementById('bookSelect').addEventListener('change', event => {
  void switchBook(Number(event.target.value));
});
// Settings swaps places with the contents list rather than just expanding
// alongside it — same pattern as course-builder's settings/lesson swap:
// opening it hides #contents-group and takes over the space right under
// the book selector; closing it reverses that.
document.getElementById('book-settings-toggle').addEventListener('click', () => {
  const settings = document.getElementById('settings-group');
  if (settings.hidden) {
    settings.hidden = false;
    document.getElementById('contents-group').hidden = true;
    document.getElementById('book-settings-toggle').classList.add('is-active');
    return;
  }
  settings.hidden = true;
  document.getElementById('book-settings-toggle').classList.remove('is-active');
  renderContents();
});
// ── Publish ──────────────────────────────────────────────
// Same pinned-to-bottom #print-panel-group / #print-actions / #print-panel
// shape as course-builder's (see openPrintPanel()/closePrintPanel() there):
// the toggle lifts the options panel up above the Publish row with an
// animated reveal (the .is-open / .is-active classes live in the shared
// stylesheet). The options themselves are book-specific (Publish target
// first, then Format) and persist per book via PARAM_FIELDS. Publishing is
// print-to-PDF at exact trim size — Book target via buildPublishPages()
// above (perfect: single pages; saddle: imposed spreads), Cover target via
// buildPublishCoverPage() (perfect: back+spine+front; saddle: back+front,
// no spine).
let printPanelOpen = false;

function openPrintPanel() {
  printPanelOpen = true;
  document.getElementById('print-panel').classList.add('is-open');
  document.getElementById('print-panel-toggle').classList.add('is-active');
}

function closePrintPanel() {
  printPanelOpen = false;
  document.getElementById('print-panel').classList.remove('is-open');
  document.getElementById('print-panel-toggle').classList.remove('is-active');
}
document.getElementById('print-btn').addEventListener('click', async () => {
  if (!activeBook()) {
    clearPublishPages();
    setStatus('Create a book first with + in the sidebar.', true);
    return;
  }
  if (params.printTarget === 'cover') {
    // Bring the live spread up to date (fills, sizes, back-cover text)
    // before cloning it — a no-op when already current.
    await renderCoverView();
    buildPublishCoverPage();
    window.print();
    return;
  }
  if (!markdown || !windowGeom) {
    clearPublishPages();
    setStatus('Nothing to publish yet — write some markdown first.', true);
    return;
  }
  buildPublishPages();
  window.print();
});
document.getElementById('print-panel-toggle').addEventListener('click', () => {
  if (printPanelOpen) closePrintPanel(); else openPrintPanel();
});

// Ctrl+P/File>Print takes the same path as the button (button-only gating
// above doesn't apply — no status line is read mid-print — so anything the
// button would refuse simply prints the live UI as before).
window.addEventListener('beforeprint', () => {
  if (!activeBook()) {
    clearPublishPages();
    return;
  }
  if (params.printTarget === 'cover') {
    buildPublishCoverPage();
    return;
  }
  if (!markdown || !windowGeom) {
    clearPublishPages();
    return;
  }
  buildPublishPages();
});
window.addEventListener('afterprint', () => {
  // Release the duplicated book DOM once the run is done; the next run
  // rebuilds it from the live pagination above.
  clearPublishPages();
});
document.getElementById('bookStorageFolderBtn').addEventListener('click', () => {
  void connectVault();
});
document.getElementById('bookStorageLocalBtn').addEventListener('click', () => {
  void disconnectToLocal();
});
document.getElementById('delete-book-btn').addEventListener('click', event => {
  const book = activeBook();
  if (!book) return;
  openConfirmDialog(
    `Delete "${bookLabel(book)}"? This removes the book and all its content.`,
    () => removeBook(book.id),
    event.currentTarget
  );
});
// Cover rows/controls are permanent (see initCoverFillRows); the spine
// control lives in the workspace next to what it sizes, outside the
// sidebar PARAM_FIELDS wiring, so it needs its own handler.
initCoverFillRows();
initCoverBackText();
document.getElementById('coverMode').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button) setCoverMode(button.dataset.value);
});
document.getElementById('coverBackTextEnabled').addEventListener('change', event => {
  if (!activeBook()) return;
  params.coverBackTextEnabled = event.target.checked;
  save();
  renderCoverView();
});
document.getElementById('spineWidth').addEventListener('input', () => {
  if (!activeBook()) return;
  params.spineWidth = parseFloat(document.getElementById('spineWidth').value) || defaults.spineWidth;
  renderCoverView();
  save();
});
setupCoverDrag('back');
setupCoverDrag('spine');
setupCoverDrag('front');
document.getElementById('book-cover-btn').addEventListener('click', () => {
  if (document.getElementById('cover-view').hidden) openCoverView(); else closeCoverView();
});
document.getElementById('confirm-dialog-backdrop').addEventListener('click', () => closeConfirmDialog(false));
document.getElementById('confirmCancel').addEventListener('click', () => closeConfirmDialog(false));
document.getElementById('confirmOk').addEventListener('click', () => closeConfirmDialog(true));

// ── Profile panel ──────────────────────────────────────────
// Same floating popover off #profile-btn (top-right) as course-builder's
// own profile panel — same transparent-backdrop shape as the dialogs
// above, just non-modal in spirit. Holds the storage controls; future
// profile sections can join it without touching the sidebar.
function openProfilePanel() {
  document.getElementById('profile-panel-backdrop').hidden = false;
  const panel = document.getElementById('profile-panel');
  panel.hidden = false;
  positionPopover(panel, document.getElementById('profile-btn'));
}

function closeProfilePanel() {
  document.getElementById('profile-panel-backdrop').hidden = true;
  document.getElementById('profile-panel').hidden = true;
  // Publisher details feed the copyright leaf (and cover), so re-render
  // once the panel closes rather than per keystroke.
  render();
}
document.getElementById('profile-btn').addEventListener('click', () => {
  if (document.getElementById('profile-panel').hidden) openProfilePanel(); else closeProfilePanel();
});
document.getElementById('profile-panel-backdrop').addEventListener('click', closeProfilePanel);

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    layoutSourcePane();
    paginate();
  }, 150);
});

// ── Init ──
// Async: backend loads are file I/O on some backends, so the first paint
// waits for backend choice + reconnect + the active book's text rather
// than racing them.
async function init() {
  await connectStoredBackend();
  await ensureBookText(activeBook());
  writeParams();
  render();
  document.fonts.ready.then(() => paginate());
}
void init();
