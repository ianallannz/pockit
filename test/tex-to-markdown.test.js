import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const { convertTexToMarkdown } = await import('../src/_lib/tex-to-markdown.js');

describe('convertTexToMarkdown', () => {
  it('converts sections, emphasis and lists', async () => {
    const md = await convertTexToMarkdown('\\section{Foo}\n\nBar with \\textbf{bold} and \\textit{italic}.\n\n\\begin{itemize}\n\\item one\n\\item two\n\\end{itemize}\n');
    assert.ok(md.includes('# Foo'), md);
    assert.ok(md.includes('**bold**'), md);
    assert.ok(md.includes('*italic*') || md.includes('_italic_'), md);
    assert.ok(md.includes('one') && md.includes('two'), md);
  });

  it('drops the preamble and keeps math intact', async () => {
    const md = await convertTexToMarkdown('\\documentclass{article}\n\\begin{document}\nHi $E=mc^2$.\n\\end{document}\n');
    assert.ok(!md.includes('documentclass'), md);
    assert.ok(md.includes('$E=mc^2$'), md);
  });

  it('returns empty for empty input', async () => {
    assert.equal(await convertTexToMarkdown(''), '');
    assert.equal(await convertTexToMarkdown('   '), '');
    assert.equal(await convertTexToMarkdown(null), '');
  });
});
