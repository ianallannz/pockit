// ── Book math (KaTeX) ────────────────────────────────────────────
// `$...$` inline and `$$...$$` display math, rendered by KaTeX — the
// browser resolves the bare 'katex' specifier below through its page
// import map (pointing at /_lib/vendor/katex.mjs, an esbuild bundle of the
// npm package), Node resolves it from node_modules. Fonts/CSS are the
// page's job (book-builder links css/katex.css); this module only makes
// the HTML.
//
// Mark/restore shape, same as footnote refs: markMath() swaps formulae
// for NUL sentinels (inert to escaping and emphasis) and restoreMath()
// paints the rendered spans after. The two must bracket one synchronous
// render flow — pending spans reset on every mark call. Unparseable TeX
// falls back to its literal source rather than breaking the render.
// Pure, DOM-free, shared browser + Node like the other _lib modules.
import katex from 'katex';

let pendingMath = [];

// Rendered spans, keyed by mode + source — a book re-renders wholesale on
// every blur and every settings tick, and KaTeX is far too heavy to rerun
// per formula each time (its MathML DOM then gets cloned per page on top).
// Identical formulae share one render; book text is small, so the map
// stays small. Fallbacks (literal source) cache the same way.
const mathCache = new Map();

function renderMathSpan(tex, display, fallback) {
  // TeX arriving via markdown (converters, pasted sources) doubles every
  // backslash, so commands arrive as `\\frac`: collapse a double
  // backslash before a letter back to one up front. A genuine `\\`
  // line break is never followed by a letter without a separator, and a
  // fully-escaped break (`\\\\`) still reduces correctly, so this is
  // safe for real breaks in both modes.
  const normalized = tex.replace(/\\\\(?=[A-Za-z])/g, '\\');
  const key = `${display ? 'D' : 'I'}:${normalized}`;
  if (!mathCache.has(key)) {
    try {
      // output 'html': the MathML subtree roughly doubles per-formula DOM
      // (then cloned per page), which proved too heavy — one flag to flip
      // back if screen-reader math is ever needed over speed.
      mathCache.set(key, katex.renderToString(normalized, { displayMode: display, output: 'html', throwOnError: true, strict: false }));
    } catch {
      mathCache.set(key, fallback);
    }
  }
  return mathCache.get(key);
}

export function markMath(text) {
  pendingMath = [];
  // Fast path: books without a single dollar never touch KaTeX (or the
  // cache) — the render pipeline costs them two string scans, nothing more.
  if (!String(text ?? '').includes('$')) return String(text ?? '');
  const push = (match, tex, display) => {
    pendingMath.push(renderMathSpan(tex, display, match));
    return `\x00math${pendingMath.length - 1}\x00`;
  };
  return String(text ?? '')
    .replace(/\$\$([\s\S]+?)\$\$/g, (match, tex) => push(match, tex, true))
    .replace(/\$(?!\s)([^\s$](?:[^$]*[^\s$])?)\$/g, (match, tex) => push(match, tex, false));
}

export function restoreMath(html) {
  return String(html ?? '').replace(/\x00math(\d+)\x00/g, (_, i) => pendingMath[Number(i)] ?? '');
}
