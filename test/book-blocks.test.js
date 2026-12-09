import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { splitMarkdown, joinBlocks } from '../src/_lib/book-blocks.js';

describe('splitMarkdown', () => {
  it('splits headings, paragraphs and rules', () => {
    assert.deepEqual(splitMarkdown('# Title\n\nSome text.\n\n---\n'), [
      { kind: 'heading', text: '# Title' },
      { kind: 'paragraph', text: 'Some text.' },
      { kind: 'hr', text: '---' },
    ]);
  });

  it('keeps wrapped prose lines in one paragraph (lazy continuation)', () => {
    assert.deepEqual(splitMarkdown('First line\nsecond line.\n'), [
      { kind: 'paragraph', text: 'First line\nsecond line.' },
    ]);
  });

  it('keeps nested lists whole', () => {
    assert.deepEqual(splitMarkdown('- one\n  - nested\n- two\n'), [
      { kind: 'list', text: '- one\n  - nested\n- two' },
    ]);
  });

  it('keeps numbered lists and quote runs whole', () => {
    assert.deepEqual(splitMarkdown('1. a\n2. b\n\n> quoted\n> more\n'), [
      { kind: 'list', text: '1. a\n2. b' },
      { kind: 'quote', text: '> quoted\n> more' },
    ]);
  });

  it('keeps fenced code and pipe tables whole', () => {
    const src = '```\nconst x = 1;\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n';
    assert.deepEqual(splitMarkdown(src), [
      { kind: 'code', text: '```\nconst x = 1;\n```' },
      { kind: 'table', text: '| A | B |\n| --- | --- |\n| 1 | 2 |' },
    ]);
  });

  it('reads delimiter-less pipe lines as prose, not a table', () => {
    assert.deepEqual(splitMarkdown('a | b\n'), [
      { kind: 'paragraph', text: 'a | b' },
    ]);
  });

  it('returns no blocks for empty input', () => {
    assert.deepEqual(splitMarkdown(''), []);
    assert.deepEqual(splitMarkdown('  \n '), []);
  });
});

describe('page breaks', () => {
  it('recognises comment and command spellings as one-line blocks', () => {
    for (const marker of ['<!-- pagebreak -->', '<!--page-break-->', '<!--  PAGEBREAK  -->', '\\pagebreak', '\\newpage']) {
      assert.deepEqual(splitMarkdown(`a\n\n${marker}\n\nb\n`), [
        { kind: 'paragraph', text: 'a' },
        { kind: 'pagebreak', text: marker.trim() },
        { kind: 'paragraph', text: 'b' },
      ]);
    }
  });

  it('round-trips page breaks byte-identical', () => {
    const src = 'a\n\n<!-- pagebreak -->\n\nb\n';
    assert.equal(joinBlocks(splitMarkdown(src)), src);
  });

  it('splits footnote definitions into their own blocks', () => {
    assert.deepEqual(splitMarkdown('Para.\n[^1]: Note.\n'), [
      { kind: 'paragraph', text: 'Para.' },
      { kind: 'footnote', text: '[^1]: Note.' },
    ]);
  });
});

describe('joinBlocks', () => {
  it('round-trips canonical sources byte-identical', () => {
    const sources = [
      '# Title\n\nSome text.\n',
      '- one\n  - nested\n- two\n',
      '| A | B |\n| --- | --- |\n| 1 | 2 |\n',
      '```\nconst x = 1;\n```\n',
      '> quoted\n> more\n',
      'Para.\n\n[^1]: Note.\n',
    ];
    for (const src of sources) {
      assert.equal(joinBlocks(splitMarkdown(src)), src);
    }
  });

  it('collapses blank-line runs and returns empty for no blocks', () => {
    assert.equal(joinBlocks(splitMarkdown('# T\n\n\n\nbody\n')), '# T\n\nbody\n');
    assert.equal(joinBlocks([]), '');
  });
});
