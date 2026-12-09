import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderInline, renderMarkdown } from '../src/course-builder/js/render-card.js';

describe('renderInline backslash escapes', () => {
  it('renders escaped punctuation literally', () => {
    assert.equal(renderInline('2\\. Hi'), '2. Hi');
    assert.equal(renderInline('\\*star\\*'), '*star*');
  });

  it('leaves emphasis working alongside escapes', () => {
    assert.equal(renderInline('**a** and \\*b\\*'), '<strong>a</strong> and *b*');
  });

  it('keeps backslashes before non-punctuation', () => {
    assert.equal(renderInline('a\\nb'), 'a\\nb');
  });
});

describe('renderInline superscript', () => {
  it('renders ^text^ as superscript', () => {
    assert.equal(renderInline('x^2^'), 'x<sup>2</sup>');
  });

  it('nests with emphasis and escapes', () => {
    assert.equal(renderInline('**a^b^c**'), '<strong>a<sup>b</sup>c</strong>');
    assert.equal(renderInline('\\^not sup\\^'), '^not sup^');
  });

  it('leaves lone carets alone', () => {
    assert.equal(renderInline('a^b'), 'a^b');
  });
});

describe('renderMarkdown lists vs escaped openers', () => {
  it('keeps real numbered lists working', () => {
    assert.equal(renderMarkdown('1. item'), '<ol><li>item</li></ol>');
  });

  it('treats an escaped opener as a plain paragraph', () => {
    assert.equal(renderMarkdown('2\\. His teaching.'), '<p>2. His teaching.</p>');
  });
});
