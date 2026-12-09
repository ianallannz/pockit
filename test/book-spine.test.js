import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sheetThicknessMm, spineWidthMm } from '../src/_lib/book-spine.js';

describe('sheetThicknessMm', () => {
  it('uses published uncoated figures for the offered weights', () => {
    assert.equal(sheetThicknessMm(70), 0.088);
    assert.equal(sheetThicknessMm(80), 0.098);
    assert.equal(sheetThicknessMm(100), 0.118);
    assert.equal(sheetThicknessMm(110), 0.129);
    assert.equal(sheetThicknessMm(120), 0.14);
  });

  it('falls back to gsm × bulk ÷ 1000 off-table', () => {
    assert.equal(sheetThicknessMm(90), 90 * 1.25 / 1000);
  });
});

describe('spineWidthMm', () => {
  it('multiplies sheets by caliper, adds glue, rounding up to 0.5mm', () => {
    // 190 pages on 80gsm: 95 × 0.098 + 0.5 = 9.81 → 10.
    assert.equal(spineWidthMm(190, 80), 10);
    // 200 pages on 100gsm: 100 × 0.118 + 0.5 = 12.3 → 12.5.
    assert.equal(spineWidthMm(200, 100), 12.5);
    // 49 pages on 80gsm: 24.5 × 0.098 + 0.5 = 2.901 → 3.
    assert.equal(spineWidthMm(49, 80), 3);
  });

  it('returns 0 for no pages', () => {
    assert.equal(spineWidthMm(0, 80), 0);
  });
});
