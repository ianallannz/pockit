// ── HTML → Markdown ────────────────────────────────────────────
// Book-builder import step: an .html file or a pasted block of HTML (the
// book text) becomes the book's markdown source. Shared browser + Node,
// the same dual-environment shape as card-format.js next to it — the
// browser resolves the bare 'turndown' / 'turndown-plugin-gfm' specifiers
// below through its page import map (point both at
// /_lib/vendor/turndown.mjs, which re-exports everything), Node resolves
// them from node_modules.
//
// Needs a DOM at call time: browsers have one natively; under Node the
// caller must provide jsdom globals first (document, DOMParser, Node,
// NodeFilter, XMLSerializer, Element, HTMLElement) — see
// test/html-to-markdown.test.js, which does exactly that. Turndown parses
// without executing anything, so pasted HTML (scripts included) is safe
// by construction; script/style/etc. are dropped by the remove rules
// below regardless.
import TurndownService from 'turndown';
import { tables, taskListItems } from 'turndown-plugin-gfm';

let service = null;

function getService() {
  if (!service) {
    service = new TurndownService({
      headingStyle: 'atx',
      codeBlockStyle: 'fenced',
      bulletListMarker: '-',
      emDelimiter: '*',
      strongDelimiter: '**',
      linkStyle: 'inlined',
    });
    service.use([tables, taskListItems]);
    // The plugin's own strikethrough rule emits single tildes (subscript in
    // several dialects) — standard double-tilde GFM instead.
    service.addRule('strikethrough', {
      filter: ['del', 's', 'strike'],
      replacement: content => `~~${content}~~`,
    });
    // Site chrome, forms and non-text media never belong in a book body —
    // dropped with their content (remove), not unwrapped (blankReplacement
    // would keep e.g. a nav's link text inline mid-sentence). figure is
    // deliberately NOT here: its img/figcaption carry real content.
    service.remove([
      'nav', 'header', 'footer', 'aside',
      'script', 'style', 'noscript', 'template',
      'form', 'button', 'input', 'select', 'textarea', 'label', 'fieldset',
      'iframe', 'object', 'embed', 'video', 'audio', 'canvas', 'svg',
    ]);
  }
  return service;
}

// Bump whenever this module's conversion behaviour changes — the import
// call sites log it, so a console line proves which converter revision a
// browser tab actually ran (stale-module diagnosis).
export const HTML_CONVERTER_REV = 2;

// A full document's <body>, parsed out up front when the source looks
// like one — or null for fragments (and when no DOM is available). String
// input makes Turndown wrap the source in an <x-turndown> element and
// re-parse it as a document, which mis-handles a source that already IS a
// document (doctype/head/body tags confuse the wrapper: observed in the
// wild as conversion silently returning the input near-unchanged). An
// element goes straight to conversion with no re-parse, and dropping <head>
// here also keeps <title>/metadata text out of the book. Exported for
// console diagnosis (see the import call sites' rev logging).
export function bodyElement(source) {
  if (!/<\s*(?:html|head|body)[\s>]/i.test(source)) return null;
  try {
    const body = new DOMParser().parseFromString(source, 'text/html').body;
    return body && body.childNodes.length ? body : null;
  } catch {
    return null;
  }
}

// HTML string -> markdown string (single trailing newline; '' in, '' out).
// Heavy blank-line runs (Word-export cruft) collapse to one blank line.
export function convertHtmlToMarkdown(html) {
  const source = String(html || '');
  if (!source.trim()) return '';
  return getService().turndown(bodyElement(source) ?? source).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
