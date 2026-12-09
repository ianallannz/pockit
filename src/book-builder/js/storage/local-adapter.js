// ── Book localStorage adapter ──────────────────────────────────
// The original (and, outside Chromium, only) book storage backend — a
// single JSON blob under one key. Implements the storage/adapter.js shape:
// see that file for what load()/save()/describe() are contracted to do.
//
// Everything lives in the one blob, so text is always loaded here —
// markdown is never null coming out of load(), and there is no loadText:
// laziness is a vault-adapter capability, not something this backend needs
// to pretend at.
//
// Also owns the single-book schema this replaced ({ title, markdown,
// params } with no books array) — that migration is inherent to *this*
// format's history, not something a fresh vault-file backend would ever
// need to reproduce.
import { defaults } from '../book-params.js';

const STORAGE_KEY = 'pockit-book-builder';

export function describe() {
  return { label: 'in this browser' };
}

export async function save(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export async function load() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;

  try {
    const saved = JSON.parse(raw);
    let books;
    let activeBookId;

    if (saved.books) {
      // Merge over defaults so params added in later versions resolve.
      books = (saved.books || []).map(book => ({
        ...book,
        title: book.title || '',
        author: book.author || '',
        isbn: book.isbn || '',
        markdown: book.markdown ?? '',
        params: { ...defaults, ...(book.params || {}) },
      }));
      activeBookId = saved.activeBookId ?? books[0]?.id ?? null;
    } else {
      // Migrate the single-book schema this replaced: one book holding
      // what were the top-level title/markdown/params.
      const book = {
        id: 1,
        title: saved.title || '',
        author: saved.author || '',
        isbn: saved.isbn || '',
        markdown: saved.markdown || '',
        params: { ...defaults, ...(saved.params || {}) },
        updatedAt: saved.updatedAt || new Date().toISOString(),
      };
      books = [book];
      activeBookId = book.id;
    }

    const nextBookId = saved.nextBookId || (Math.max(0, ...books.map(book => book.id || 0)) + 1);

    return { books, activeBookId, nextBookId, profile: saved.profile || {} };
  } catch {
    console.warn('[book-builder] Could not read saved state, starting fresh.');
    return null;
  }
}
