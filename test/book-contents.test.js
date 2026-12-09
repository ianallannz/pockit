import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractH2Headings, contentsKey, isH2Heading } from '../src/_lib/book-contents.js';

describe('extractH2Headings', () => {
  it('extracts ## headings in order with offsets', () => {
    const source = '# Book\n\n## First\n\nSome text.\n\n## Second ##\n';
    assert.deepEqual(extractH2Headings(source), [
      { text: 'First', start: 8, length: 8 },
      { text: 'Second', start: 30, length: 12 },
    ]);
  });

  it('ignores # and ### headings', () => {
    const source = '# Title\n\n### Deep\n\n## Real\n';
    assert.deepEqual(extractH2Headings(source).map(h => h.text), ['Real']);
  });

  it('ignores ## without a following space', () => {
    assert.deepEqual(extractH2Headings('##Title\n'), []);
  });

  it('keeps # characters inside the heading text', () => {
    assert.deepEqual(extractH2Headings('## C# rocks\n').map(h => h.text), ['C# rocks']);
  });

  it('ignores ## inside fenced code blocks', () => {
    const source = '## Real\n\n```\n## Not a heading\n```\n\n## Also real\n';
    assert.deepEqual(extractH2Headings(source).map(h => h.text), ['Real', 'Also real']);
  });

  it('returns empty text for a bare ##', () => {
    assert.deepEqual(extractH2Headings('##\n'), [{ text: '', start: 0, length: 2 }]);
  });

  it('returns nothing for empty input', () => {
    assert.deepEqual(extractH2Headings(''), []);
    assert.deepEqual(extractH2Headings(null), []);
  });
});

describe('contentsKey', () => {
  const headings = extractH2Headings('# Title\n\n## First\n\n## Second\n');

  it('is stable for the same book and headings', () => {
    assert.equal(contentsKey(1, headings), contentsKey(1, extractH2Headings('# Title\n\n## First\n\n## Second\n')));
  });

  it('changes when a heading offset shifts (typed above it)', () => {
    const shifted = extractH2Headings('# Title\n\nExtra.\n\n## First\n\n## Second\n');
    assert.notEqual(contentsKey(1, headings), contentsKey(1, shifted));
  });

  it('changes when heading text changes or the book differs', () => {
    const renamed = extractH2Headings('# Title\n\n## First!\n\n## Second\n');
    assert.notEqual(contentsKey(1, headings), contentsKey(1, renamed));
    assert.notEqual(contentsKey(1, headings), contentsKey(2, headings));
  });
});

describe('isH2Heading', () => {
  it('matches ## lines and rejects everything else', () => {
    assert.ok(isH2Heading('## First'));
    assert.ok(isH2Heading('##'));
    assert.ok(isH2Heading('## Last ##'));
    assert.ok(isH2Heading('   ## Indented'));
    assert.ok(!isH2Heading('# Title'));
    assert.ok(!isH2Heading('### Deep'));
    assert.ok(!isH2Heading('##Title'));
    assert.ok(!isH2Heading('> ## Quoted'));
    assert.ok(!isH2Heading('Some text'));
  });

  it('is line-local: context exclusion belongs to extractH2Headings', () => {
    const source = '## First\n\n```\n## Code\n```\n\n> ## Quoted\n\n## Last ##\n';
    assert.deepEqual(extractH2Headings(source).map(h => h.text), ['First', 'Last']);
    // isH2Heading also matches the fenced ## (no context); the quoted one
    // fails the line shape. Callers combine both: block kind + isH2Heading.
    assert.deepEqual(source.split('\n').filter(isH2Heading), ['## First', '## Code', '## Last ##']);
  });
});
