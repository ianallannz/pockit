import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { markMath, restoreMath } from '../src/_lib/book-math.js';

const roundTrip = text => restoreMath(markMath(text));

describe('book math', () => {
  it('renders inline math through KaTeX', () => {
    const html = roundTrip('Let $x$ be less.');
    assert.ok(html.includes('katex'), html);
    assert.ok(!html.includes('$x$'), html);
    assert.ok(!html.includes('katex-mathml'), html);
  });

  it('renders display math in display mode', () => {
    const html = roundTrip('$$E=mc^2$$');
    assert.ok(html.includes('katex-display'), html);
  });

  it('falls back to literal source for unparseable TeX', () => {
    assert.equal(roundTrip('$\\broken{$'), '$\\broken{$');
  });

  it('leaves escaped dollars and lone dollars alone', () => {
    assert.equal(roundTrip('cost \\$5'), 'cost \\$5');
    assert.equal(roundTrip('a $5 and nothing'), 'a $5 and nothing');
  });

  it('keeps sentinels inert to emphasis-like content', () => {
    const html = roundTrip('See $a*b$ now.');
    assert.ok(html.includes('katex'), html);
    assert.ok(!html.includes('<em>'), html);
  });

  it('caches identical formulae (mode-sensitive)', () => {
    assert.equal(roundTrip('$x$'), roundTrip('$x$'));
    assert.notEqual(roundTrip('$x$'), roundTrip('$$x$$'));
  });

  it('collapses markdown-doubled backslashes before letters', () => {
    const leading = roundTrip('$\\\\frac{1}{8}x$');
    assert.ok(leading.includes('mfrac'), leading);
    assert.ok(!leading.includes('$'), leading);
    const mid = roundTrip('$x + \\\\frac{1}{8}x$');
    assert.ok(mid.includes('mfrac'), mid);
  });

  it('leaves genuine line breaks alone', () => {
    const html = roundTrip('$$a \\\\ b$$');
    assert.ok(html.includes('katex'), html);
    assert.ok(!html.includes('$$'), html);
  });

  it('passes dollar-free text through untouched', () => {
    assert.equal(roundTrip('Plain chapter text, no maths.'), 'Plain chapter text, no maths.');
    assert.equal(restoreMath('already <b>html</b>'), 'already <b>html</b>');
  });
});
