// ── Book page layout math ──────────────────────────────────────
// Pure helpers behind the paginated view (see book-builder.js): content
// boxes in mm, page counts from measured pixels, facing-page spread
// grouping. DOM-free and unit-tested like the other _lib modules —
// measuring (scrollWidth) stays with the caller; the arithmetic lives
// here.
//
// The content is laid out ONCE in a hidden master multicolumn flow, so
// text fragments across pages exactly like a word processor. Each
// on-screen page then shows a window into a clone of that master,
// translated to its own column — per-page windows are what allow facing
// pages to touch inside a spread while spreads stand BOOK_PAGE_GAP_MM
// apart AND left/right pages to carry different inner/outer margins, two
// gap alternations a single multicolumn box cannot express. Page count
// derives from the master's own scrollWidth in the same px the browser
// laid out (CSS mm is exactly 96/25.4 px, uniformly under zoom), never
// from a second measurement that could disagree with it.

// Text-block margins, both derived from the grid so one control scales
// the page: a two-unit outer margin (away from the spine), a three-unit
// inner margin (toward the spread gutter, leaving room for the binding).
export function outerPadMm(params) {
  return params.gridSize * 2;
}

export function innerPadMm(params) {
  return params.gridSize * 3;
}

export function contentWidthMm(params) {
  return params.pageWidth - outerPadMm(params) - innerPadMm(params);
}

export function contentHeightMm(params) {
  const headerH = params.header ? params.headerHeight : 0;
  const footerH = params.footer ? params.footerHeight : 0;
  return params.pageHeight - headerH - footerH;
}

// Gap between page frames on screen — workspace chrome, not print geometry.
// Between spreads only: pages inside one spread touch (see spreadPages).
export const BOOK_PAGE_GAP_MM = 12;

// Outside-edge folio side: odd pages (including page 1) are right-hand,
// even pages left-hand — the page number sits on the spread's outer edge.
export function pageSide(pageNum) {
  return pageNum % 2 === 1 ? 'right' : 'left';
}

// Text-block insets for a 1-based page number: left-hand pages put the
// wide margin at the gutter (right), right-hand pages (including page 1)
// at the gutter (left). Drives content columns, dot grid and
// header/footer alike, so all page furniture aligns to one text block.
export function contentInsetsMm(pageNum, params) {
  const outer = outerPadMm(params);
  const inner = innerPadMm(params);
  return pageSide(pageNum) === 'left'
    ? { left: outer, right: inner }
    : { left: inner, right: outer };
}

// Facing-page grouping for a book of `count` content pages. Page 1 is a
// single; the rest form pairs; a trailing lone page is paired with a
// blank (null). The book then pads with blank leaves to a multiple of 4
// physical pages (print signatures) — blank pairs first, closing with a
// blank single when odd. Blanks carry no content columns — they are
// trailing only, so content columns always map onto the leading pages.
//   spreadPages(1) → [[1], [null, null], [null]]
//   spreadPages(3) → [[1], [2, 3], [null]]
//   spreadPages(4) → [[1], [2, 3], [4, null], [null, null], [null]]
export function spreadPages(count) {
  if (!(count >= 1)) return [[null]];
  const spreads = [[1]];
  let slots = 1;
  let next = 2;
  while (next + 1 <= count) {
    spreads.push([next, next + 1]);
    slots += 2;
    next += 2;
  }
  if (next <= count) {
    spreads.push([next, null]);
    slots += 2;
  }
  let need = (4 - (slots % 4)) % 4;
  while (need >= 2) {
    spreads.push([null, null]);
    need -= 2;
  }
  if (need > 0) spreads.push([null]);
  return spreads;
}

// Contents leaves over `total` entries: the opening leaf takes up to
// capFirst (its "Contents" heading included), each continuation leaf up to
// capRest. Grows by whole spreads — the count is always even and at least
// 2 — so content still opens on a right-hand page, with the closing
// spread's second half blank when entries run out mid-spread. Returns
// per-leaf entry counts, e.g. contentsPageCounts(26, 10, 15) → [10, 15, 1,
// 0]: spilling onto a third leaf keeps its even fourth leaf even blank.
// Capacities clamp to at least 1, so this always terminates.
//   contentsPageCounts(0, 10, 15) → [0, 0]
//   contentsPageCounts(11, 10, 15) → [10, 1]
export function contentsPageCounts(total, capFirst, capRest) {
  const first = Math.max(1, capFirst);
  const rest = Math.max(1, capRest);
  const left = Math.max(0, total);
  let leaves = left <= first ? 1 : 1 + Math.ceil((left - first) / rest);
  leaves = Math.max(2, leaves + (leaves % 2));
  const counts = [];
  let remaining = left;
  for (let i = 0; i < leaves; i++) {
    const take = Math.min(remaining, i === 0 ? first : rest);
    counts.push(take);
    remaining -= take;
  }
  return counts;
}

// Saddle-stitch imposition order over `total` physical pages (a multiple
// of 4 — spreadPages() always pads to one). Same scheme as note-builder's
// own renderPrint(): sheet i (1-indexed) prints front [T+2−2i, 2i−1] and
// back [2i, T+1−2i], so folding the stack nests every sheet correctly.
// Slots are 1-based page positions; callers map them onto their own page
// list (which carries null blanks). Returns pairs in print order — one
// pair per spread sheet.
//   saddleImposition(4) → [[4, 1], [2, 3]]
//   saddleImposition(8) → [[8, 1], [2, 7], [6, 3], [4, 5]]
export function saddleImposition(total) {
  if (!(total >= 4) || total % 4 !== 0) return [];
  const pairs = [];
  for (let i = 1; i <= total / 4; i++) {
    pairs.push([total + 2 - 2 * i, 2 * i - 1]);
    pairs.push([2 * i, total + 1 - 2 * i]);
  }
  return pairs;
}

export const MM_PX = 96 / 25.4;

// NOTE: an earlier revision counted pages from scrollWidth arithmetic
// against this constant — wrong under browser zoom, where measured px and
// the constant live in different spaces (the drift grew with distance).
// Counting now comes from measured column tops in paginate(); this
// constant survives only as the dimensional reference for diagnostics.
