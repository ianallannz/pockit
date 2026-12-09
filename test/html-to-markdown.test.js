import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

// Turndown needs a DOM at call time (browsers have one natively) — provide
// jsdom globals once for this suite, the documented Node setup.
before(() => {
  const dom = new JSDOM('', {});
  for (const key of ['document', 'DOMParser', 'Node', 'NodeFilter', 'XMLSerializer', 'Element', 'HTMLElement']) {
    globalThis[key] = dom.window[key];
  }
});

const { convertHtmlToMarkdown } = await import('../src/_lib/html-to-markdown.js');

describe('convertHtmlToMarkdown', () => {
  it('converts headings, paragraphs and inline emphasis', () => {
    assert.equal(
      convertHtmlToMarkdown('<h1>Title</h1><p>Hello <strong>bold</strong> and <em>italic</em>.</p>'),
      '# Title\n\nHello **bold** and *italic*.\n'
    );
  });

  it('converts links and images', () => {
    assert.equal(
      convertHtmlToMarkdown('<p>See <a href="https://example.com/x">this</a>.</p><img src="pic.png" alt="A pic">'),
      'See [this](https://example.com/x).\n\n![A pic](pic.png)\n'
    );
  });

  it('converts nested lists', () => {
    assert.equal(
      convertHtmlToMarkdown('<ul><li>one<ul><li>nested</li></ul></li><li>two</li></ul>'),
      '-   one\n    -   nested\n-   two\n'
    );
  });

  it('converts GFM tables and strikethrough', () => {
    assert.equal(
      convertHtmlToMarkdown('<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td><del>2</del></td></tr></tbody></table>'),
      '| A | B |\n| --- | --- |\n| 1 | ~~2~~ |\n'
    );
  });

  it('converts blockquotes and fenced code', () => {
    assert.equal(
      convertHtmlToMarkdown('<blockquote><p>Wise words.</p></blockquote><pre><code>const x = 1;</code></pre>'),
      '> Wise words.\n\n```\nconst x = 1;\n```\n'
    );
  });

  it('drops site chrome, scripts and forms but keeps their absence silent', () => {
    assert.equal(
      convertHtmlToMarkdown('<nav><a href="/">Home</a></nav><article><p>Real text.</p></article><script>alert(1)</script><form><input></form>'),
      'Real text.\n'
    );
  });

  it('drops inline styles and classes without losing text', () => {
    assert.equal(
      convertHtmlToMarkdown('<p class="MsoNormal" style="margin:0">Word <span style="color:red">cruft</span>.</p>'),
      'Word cruft.\n'
    );
  });

  it('decodes entities', () => {
    assert.equal(convertHtmlToMarkdown('<p>Fish &amp; chips &mdash; yum.</p>'), 'Fish & chips — yum.\n');
  });

  it('returns empty for empty input', () => {
    assert.equal(convertHtmlToMarkdown(''), '');
    assert.equal(convertHtmlToMarkdown('   '), '');
    assert.equal(convertHtmlToMarkdown(null), '');
  });

  it('converts full documents via their body, dropping doctype/head/title', () => {
    const out = convertHtmlToMarkdown(
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Book Title</title><style>p { color: red; }</style></head>'
      + '<body><h1>Hi</h1><p>Hello <strong>bold</strong>.</p></body></html>'
    );
    assert.ok(!out.includes('<!DOCTYPE'), 'no doctype leaks');
    assert.ok(!out.includes('<html'), 'no html tag leaks');
    assert.ok(!out.includes('Book Title'), 'no head title text leaks');
    assert.ok(!out.includes('color: red'), 'no style content leaks');
    assert.equal(out, '# Hi\n\nHello **bold**.\n');
  });
});
