// ── GFM table parsing ────────────────────────────────────────────
// Splits a pipe-table block into alignment, header and rows for the book
// renderer (see buildBlock()). Pure, DOM-free, shared browser + Node like
// the other _lib modules. Outer pipes are optional; cells split on
// unescaped pipes; short rows pad empty and long rows truncate (GFM); the
// delimiter row's colons set per-column alignment.
const DELIMITER_CELL_RE = /^:?-+:?$/;

function splitCells(line) {
  // Negative lookbehind keeps `\|` inside the cell (renderInline unescapes
  // it later); a leading/trailing pipe makes empty edge cells, dropped.
  const cells = String(line).split(/(?<!\\)\|/).map(cell => cell.trim());
  if (cells.length && cells[0] === '') cells.shift();
  if (cells.length && cells[cells.length - 1] === '') cells.pop();
  return cells;
}

function isDelimiterLine(line) {
  const cells = splitCells(line);
  return cells.length > 0 && cells.every(cell => DELIMITER_CELL_RE.test(cell));
}

function alignmentOf(cell) {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  return 'left';
}

// True when a cell holds maths with at most operators/punctuation around
// it ($…$ / $$…$$ groups, e.g. `$4x + x$` or `$4x$ + $x$`, common in
// converted TeX tables) — such cells get white-space: nowrap so they never
// break mid-row. Anything with words outside the maths still wraps.
export function isMathOnlyCell(text) {
  const source = String(text ?? '');
  if (!source.includes('$')) return false;
  const stripped = source
    .replace(/\$\$[\s\S]+?\$\$/g, '')
    .replace(/\$[^$]+\$/g, '');
  return /^[^\p{L}]*$/u.test(stripped);
}
// { align, header, rows } or null when no delimiter row is present. A
// leading delimiter (TeX tabulars have no header concept) means a
// headerless table — header comes back empty and renders no thead.
export function parseGfmTable(text) {
  const lines = String(text || '').split('\n').map(line => line.trimEnd()).filter(line => line.trim() !== '');
  const delimiterIndex = lines.findIndex(isDelimiterLine);
  if (delimiterIndex < 0) return null;
  const align = splitCells(lines[delimiterIndex]).map(alignmentOf);
  const width = align.length;
  const fit = cells => {
    const row = cells.slice(0, width);
    while (row.length < width) row.push('');
    return row;
  };
  // A header of nothing but empty cells (typical TeX output) carries no
  // information — treat it as headerless rather than painting a blank strip.
  const rawHeader = delimiterIndex === 0 ? [] : fit(splitCells(lines[delimiterIndex - 1]));
  return {
    align,
    header: rawHeader.every(cell => cell === '') ? [] : rawHeader,
    rows: lines.slice(delimiterIndex + 1).map(line => fit(splitCells(line))),
  };
}
