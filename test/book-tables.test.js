import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseGfmTable, isMathOnlyCell } from '../src/_lib/book-tables.js';

describe('parseGfmTable', () => {
  it('parses header, alignment and rows', () => {
    assert.deepEqual(
      parseGfmTable('| A | B |\n| :-- | --: |\n| 1 | 2 |\n| 3 | 4 |'),
      {
        align: ['left', 'right'],
        header: ['A', 'B'],
        rows: [['1', '2'], ['3', '4']],
      }
    );
  });

  it('reads center alignment and works without outer pipes', () => {
    assert.deepEqual(
      parseGfmTable('A | B\n--- | :-:\n1 | 2'),
      { align: ['left', 'center'], header: ['A', 'B'], rows: [['1', '2']] }
    );
  });

  it('pads short rows and truncates long ones', () => {
    assert.deepEqual(
      parseGfmTable('| A | B |\n| --- | --- |\n| 1 |\n| 2 | 3 | 4 |').rows,
      [['1', ''], ['2', '3']]
    );
  });

  it('keeps escaped pipes inside cells', () => {
    // `a \| b` stays one cell; the backslash itself is unescaped downstream.
    const parsed = parseGfmTable('| a \\| b | C |\n| --- | --- |\n| 1 | 2 |');
    assert.deepEqual(parsed.header, ['a \\| b', 'C']);
  });

  it('returns null without a delimiter row', () => {
    assert.equal(parseGfmTable('| A | B |\n| 1 | 2 |'), null);
    assert.equal(parseGfmTable(''), null);
  });

  it('supports headerless tables (leading delimiter, TeX style)', () => {
    assert.deepEqual(
      parseGfmTable('| --- | --- | --- |\n| Let | $x$ | less |\n| then | $4x$ | greater |'),
      {
        align: ['left', 'left', 'left'],
        header: [],
        rows: [['Let', '$x$', 'less'], ['then', '$4x$', 'greater']],
      }
    );
  });

  it('drops an all-empty header row (typical TeX output)', () => {
    const parsed = parseGfmTable('|  |  |  |\n| --- | --- | --- |\n| Let | $x$ | less |');
    assert.deepEqual(parsed.header, []);
    assert.deepEqual(parsed.rows, [['Let', '$x$', 'less']]);
  });
});

describe('isMathOnlyCell', () => {
  it('spots pure and composite maths cells', () => {
    assert.equal(isMathOnlyCell('$4x + x$'), true);
    assert.equal(isMathOnlyCell('$4x$ + $x$'), true);
    assert.equal(isMathOnlyCell('  $$E=mc^2$$  '), true);
  });

  it('rejects mixed and plain cells', () => {
    assert.equal(isMathOnlyCell('Let $x$ go'), false);
    assert.equal(isMathOnlyCell('plain'), false);
    assert.equal(isMathOnlyCell(''), false);
  });
});
