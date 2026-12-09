import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  outerPadMm,
  innerPadMm,
  contentInsetsMm,
  contentWidthMm,
  contentHeightMm,
  BOOK_PAGE_GAP_MM,
  MM_PX,
  pageSide,
  spreadPages,
  contentsPageCounts,
} from '../src/_lib/book-layout.js';

const params = {
  pageWidth: 80, pageHeight: 160, gridSize: 4,
  header: true, headerHeight: 12, footer: true, footerHeight: 8,
};

describe('book-layout', () => {
  it('derives content boxes from params', () => {
    assert.equal(outerPadMm(params), 8);
    assert.equal(innerPadMm(params), 12);
    assert.equal(contentWidthMm(params), 60);
    assert.equal(contentHeightMm(params), 140);
  });

  it('mirrors text-block insets at the gutter', () => {
    assert.deepEqual(contentInsetsMm(1, params), { left: 12, right: 8 });
    assert.deepEqual(contentInsetsMm(2, params), { left: 8, right: 12 });
    assert.deepEqual(contentInsetsMm(3, params), { left: 12, right: 8 });
  });

  it('ignores disabled header/footer heights', () => {
    assert.equal(contentHeightMm({ ...params, header: false, footer: false }), 160);
  });

  it('keeps the mm-to-px reference constant exact', () => {
    assert.equal(MM_PX, 96 / 25.4);
    assert.equal(BOOK_PAGE_GAP_MM, 12);
  });

  it('puts odd pages on the right, even on the left', () => {
    assert.equal(pageSide(1), 'right');
    assert.equal(pageSide(2), 'left');
    assert.equal(pageSide(3), 'right');
  });

  it('groups pages into facing spreads with blanks trailing', () => {
    assert.deepEqual(spreadPages(1), [[1], [null, null], [null]]);
    assert.deepEqual(spreadPages(2), [[1], [2, null], [null]]);
    assert.deepEqual(spreadPages(3), [[1], [2, 3], [null]]);
    assert.deepEqual(spreadPages(4), [[1], [2, 3], [4, null], [null, null], [null]]);
    assert.deepEqual(spreadPages(5), [[1], [2, 3], [4, 5], [null, null], [null]]);
  });

  it('pads every book to a multiple of 4 physical pages', () => {
    for (let count = 1; count <= 12; count++) {
      const slots = spreadPages(count).flat().length;
      assert.equal(slots % 4, 0, `count ${count} → ${slots} slots`);
    }
  });

  it('keeps contents to one spread until entries overflow it', () => {
    assert.deepEqual(contentsPageCounts(0, 10, 15), [0, 0]);
    assert.deepEqual(contentsPageCounts(5, 10, 15), [5, 0]);
    assert.deepEqual(contentsPageCounts(10, 10, 15), [10, 0]);
    assert.deepEqual(contentsPageCounts(11, 10, 15), [10, 1]);
    assert.deepEqual(contentsPageCounts(25, 10, 15), [10, 15]);
  });

  it('grows contents by whole spreads, closing blank when short', () => {
    assert.deepEqual(contentsPageCounts(26, 10, 15), [10, 15, 1, 0]);
    assert.deepEqual(contentsPageCounts(40, 10, 15), [10, 15, 15, 0]);
    assert.deepEqual(contentsPageCounts(41, 10, 15), [10, 15, 15, 1]);
    assert.deepEqual(contentsPageCounts(56, 10, 15), [10, 15, 15, 15, 1, 0]);
  });

  it('never drops entries and never returns an odd leaf count', () => {
    for (let total = 0; total <= 60; total++) {
      const counts = contentsPageCounts(total, 10, 15);
      assert.equal(counts.length % 2, 0, `total ${total} → even leaves`);
      assert.ok(counts.length >= 2, `total ${total} → at least one spread`);
      assert.equal(counts.reduce((a, b) => a + b, 0), total, `total ${total} → nothing lost`);
    }
    // Degenerate capacities still terminate with everything placed.
    assert.deepEqual(contentsPageCounts(3, 0, 0), [1, 1, 1, 0]);
  });
});
