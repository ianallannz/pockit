import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ean13CheckDigit, ean13Modules, ean13Svg, ean13Barcode } from '../src/_lib/ean13.js';

describe('ean13CheckDigit', () => {
  it('computes the ISBN-13 check digit', () => {
    assert.equal(ean13CheckDigit('978030640615'), '7');
    assert.equal(ean13CheckDigit('400638133393'), '1');
  });
});

describe('ean13Modules', () => {
  it('encodes a known ISBN-13 to 95 modules', () => {
    const encoded = ean13Modules('9780306406157');
    assert.equal(encoded.digits, '9780306406157');
    assert.equal(encoded.modules.length, 95);
    // Guards: start, middle, end.
    assert.equal(encoded.modules.slice(0, 3), '101');
    assert.equal(encoded.modules.slice(45, 50), '01010');
    assert.equal(encoded.modules.slice(92), '101');
    // Leading 9 → LLLLLL parity: first left char is L[7].
    assert.equal(encoded.modules.slice(3, 10), '0111011');
  });

  it('computes the check digit for 12-digit input', () => {
    assert.equal(ean13Modules('978030640615').digits, '9780306406157');
  });

  it('tolerates hyphens and spaces', () => {
    assert.equal(ean13Modules('978-0-306-40615-7').digits, '9780306406157');
  });

  it('rejects bad checks, lengths and characters', () => {
    assert.equal(ean13Modules('9780306406158'), null);
    assert.equal(ean13Modules('97803064061'), null);
    assert.equal(ean13Modules('978030640615X'), null);
    assert.equal(ean13Modules(''), null);
    assert.equal(ean13Modules(null), null);
  });
});

describe('ean13Svg', () => {
  it('renders quiet zones, bars and all 13 digits', () => {
    const svg = ean13Svg('9780306406157');
    assert.ok(svg.startsWith('<svg viewBox="0 0 113 90"'));
    // Bottom-anchored crop: uniform scale, overflow off the top.
    assert.ok(svg.includes('preserveAspectRatio="xMidYMax slice"'));
    // Bars start after the 9-module quiet zone.
    assert.ok(svg.includes('<rect x="9" y="0" width="1" height="84"/>'));
    assert.equal((svg.match(/<text /g) || []).length, 13);
    for (const d of '9780306406157') assert.ok(svg.includes(`>${d}</text>`));
  });

  it('returns empty for invalid input', () => {
    assert.equal(ean13Svg('nope'), '');
    assert.equal(ean13Barcode('9780306406158'), '');
  });
});
