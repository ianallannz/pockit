// ── Book contents ──────────────────────────────────────────────
// The left-nav Contents list: every level-2 (`##`) ATX heading in the
// markdown, in document order. Pure, DOM-free, shared browser + Node like
// book-blocks.js.
//
// Each entry carries its character offset and line length so the caller
// can select/scroll the source to it. Fenced code blocks are skipped —
// a `##` inside a code sample is content, not structure. Deeper levels
// (`###`…) and `#` titles are not contents entries by design.

const FENCE_RE = /^\s*(`{3,}|~{3,})/;
// Exactly level 2: `##` needs a space (or end of line) after it, so neither
// `###` nor `##Title` qualify — same bar as book-blocks.js's HEADING_RE.
const H2_RE = /^\s{0,3}##(?:\s+(.*?))?\s*#*\s*$/;

// Single-line test shared with the paginated view: renderBlocks() tags the
// same lines extractH2Headings() lists, so contents indices line up with
// preview blocks by construction.
export function isH2Heading(line) {
  return H2_RE.test(line);
}

export function extractH2Headings(source) {
  const lines = String(source || '').replace(/\r\n/g, '\n').split('\n');
  const headings = [];
  let offset = 0;
  let inFence = false;
  let fenceChar = '';

  for (const line of lines) {
    const fence = line.match(FENCE_RE);
    if (fence) {
      if (!inFence) {
        inFence = true;
        fenceChar = fence[1][0];
      } else if (fence[1][0] === fenceChar) {
        inFence = false;
      }
    } else if (!inFence) {
      const match = line.match(H2_RE);
      if (match) headings.push({ text: match[1] ?? '', start: offset, length: line.length });
    }
    offset += line.length + 1;
  }
  return headings;
}

// Key identifying a contents render: same book plus same heading texts at
// the same offsets means the live rows (and any in-flight clicks on them)
// stay valid, so the caller can skip rebuilding. Typing above a heading
// shifts its offset, which is why offsets are part of the key and not just
// texts — a text-only key would keep rows pointing at stale positions.
export function contentsKey(bookId, headings) {
  return `${bookId}\n${headings.map(h => `${h.text}@${h.start}`).join('\n')}`;
}
