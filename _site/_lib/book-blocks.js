// ── Book blocks ────────────────────────────────────────────────
// Book-builder's editing model: the canonical state stays one markdown
// string; the view derives blocks from it — heading / paragraph / list
// (kept whole, never split) / table / code / quote / footnote / hr /
// pagebreak — each rendered and click-to-edit as a unit, edits writing
// back through joinBlocks().
// Pure, DOM-free, shared browser + Node like card-format.js.
//
// Splitting is line-based with continuation rules, not blank-line naive:
// fenced code, pipe-line runs, list items and quote lines group with their
// own kind; anything else lazy-continues the current paragraph/list/quote
// (standard markdown lazy continuation), so wrapped prose and multi-line
// constructs survive split -> join byte-identical. Blank-line runs
// collapse (documented normalization); everything else round-trips.
//
// Blocks carry no stable ids in v1 (index keys) — full re-renders may drop
// typing focus, so editors commit surgically and reserve render() for
// structural changes. No DOM here either way.

const FENCE_RE = /^\s*(`{3,}|~{3,})/;
const HEADING_RE = /^\s{0,3}#{1,6}(?:\s|$)/;
// A footnote definition owns its line, like a heading — single-line only
// (a wrapped definition's tail lines read as plain paragraphs); checked
// before tables/lists/quotes so `[^1]: a | b` never becomes a table row.
const FOOTNOTE_DEF_RE = /^\s*\[\^[^\]]+\]:/;
const HR_RE = /^\s{0,3}(?:(?:-[\t ]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
// Explicit page break: an HTML comment (invisible in output) or a
// LaTeX-style command, alone on its line. Checked before the hr rule so
// `***`-style lines keep their old meaning.
const PAGEBREAK_RE = /^\s*(?:<!--\s*page-?break\s*-->|\\(?:pagebreak|newpage))\s*$/i;
const LIST_ITEM_RE = /^\s*(?:[-*+]|\d+[.)])\s+/;
const QUOTE_RE = /^\s*>/;
const DELIMITER_CELL_RE = /^:?-+:?$/;

function isTableLine(line) {
  return line.includes('|');
}

function isDelimiterLine(line) {
  const cells = line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
  return cells.length > 0 && cells.every(c => DELIMITER_CELL_RE.test(c));
}

// kind is assigned at flush: a pipe-line run with a delimiter line anywhere
// in it is a table, otherwise plain paragraph lines (a table without a
// delimiter renders as prose anyway, so the model matches the renderer).
function flushTableRun(lines) {
  const kind = lines.some(isDelimiterLine) ? 'table' : 'paragraph';
  return { kind, text: lines.join('\n') };
}

export function splitMarkdown(source) {
  const lines = String(source || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let current = null; // { kind, lines: [] }
  let fenceChar = null;

  const flush = () => {
    if (!current) return;
    if (current.kind === 'table-run') blocks.push(flushTableRun(current.lines));
    else blocks.push({ kind: current.kind, text: current.lines.join('\n') });
    current = null;
    fenceChar = null;
  };
  const start = (kind, line) => {
    flush();
    current = { kind, lines: [line] };
  };

  for (const rawLine of lines) {
    const line = rawLine;
    if (!line.trim()) {
      flush();
      continue;
    }

    if (fenceChar) {
      current.lines.push(line);
      const close = line.trimStart();
      if (close.startsWith(fenceChar[0]) && close.replace(/[^`~]/g, '').length >= fenceChar.length) {
        flush();
      }
      continue;
    }

    const fence = line.match(FENCE_RE);
    if (fence) {
      start('code', line);
      fenceChar = fence[1][0].repeat(fence[1].length);
      continue;
    }

    if (FOOTNOTE_DEF_RE.test(line)) {
      start('footnote', line);
      flush();
      continue;
    }

    if (isTableLine(line)) {
      if (current && current.kind === 'table-run') current.lines.push(line);
      else start('table-run', line);
      continue;
    }

    if (LIST_ITEM_RE.test(line)) {
      if (current && current.kind === 'list') current.lines.push(line);
      else start('list', line);
      continue;
    }

    if (QUOTE_RE.test(line)) {
      if (current && current.kind === 'quote') current.lines.push(line);
      else start('quote', line);
      continue;
    }

    if (HEADING_RE.test(line)) {
      start('heading', line);
      flush();
      continue;
    }

    if (PAGEBREAK_RE.test(line)) {
      start('pagebreak', line);
      flush();
      continue;
    }

    if (HR_RE.test(line)) {
      start('hr', line);
      flush();
      continue;
    }

    // Lazy continuation: wrapped prose (and list/quote tails) belong to the
    // open block; anything else starts a fresh paragraph.
    if (current && (current.kind === 'paragraph' || current.kind === 'list' || current.kind === 'quote')) {
      current.lines.push(line);
    } else {
      start('paragraph', line);
    }
  }
  flush();
  return blocks;
}

export function joinBlocks(blocks) {
  if (!blocks || !blocks.length) return '';
  return blocks.map(block => block.text).join('\n\n').trim() + '\n';
}
