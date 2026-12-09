// ── TeX → Markdown ───────────────────────────────────────────────
// Book-builder import step for LaTeX files, mirroring html-to-markdown.js:
// the browser resolves the bare '@mdgate/latex' specifier below through
// its page import map (pointing at /_lib/vendor/mdgate-latex.mjs, an
// esbuild bundle of the npm package), Node resolves it from
// node_modules. Shared browser + Node, same dual-environment shape as
// card-format.js next to it.
import { toMarkdown } from '@mdgate/latex';

export async function convertTexToMarkdown(source) {
  if (!String(source ?? '').trim()) return '';
  const bytes = new TextEncoder().encode(String(source));
  return toMarkdown(bytes, { path: 'book.tex' });
}
