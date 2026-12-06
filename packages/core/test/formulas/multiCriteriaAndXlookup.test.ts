import { describe, expect, it } from 'vitest';
import type { Worksheet } from '../../src/model/worksheet.ts';
import { CellError } from '../../src/values/cellError.ts';
import { CellValue } from '../../src/values/cellValue.ts';
import { errorToken, evaluate, num, text } from './formulaHarness.ts';

/**
 * A1:D6, a small sales table:
 *   Region  Rep    Units  Code
 *   East    Ana    10     A-1
 *   West    Ben    20     B-2
 *   East    Cy     30     C-3
 *   West    Ana    TRUE   D-4
 *   East    Ben    "n/a"  E-5
 */
function sales(sheet: Worksheet): void {
  const rows: (string | number | boolean)[][] = [
    ['Region', 'Rep', 'Units', 'Code'],
    ['East', 'Ana', 10, 'A-1'],
    ['West', 'Ben', 20, 'B-2'],
    ['East', 'Cy', 30, 'C-3'],
    ['West', 'Ana', true, 'D-4'],
    ['East', 'Ben', 'n/a', 'E-5'],
  ];
  rows.forEach((row, r) =>
    row.forEach((v, c) =>
      sheet.setValue(
        r,
        c,
        typeof v === 'number'
          ? CellValue.number(v)
          : typeof v === 'boolean'
            ? CellValue.boolean(v)
            : CellValue.text(v),
      ),
    ),
  );
}

describe('SUMIFS, COUNTIFS and AVERAGEIFS (PRD §8.2)', () => {
  it.each([
    ['SUMIFS(C2:C6, A2:A6, "East")', 40],
    ['SUMIFS(C2:C6, A2:A6, "East", B2:B6, "Ana")', 10],
    ['SUMIFS(C2:C6, A2:A6, "West")', 21], // TRUE adds 1, as in SUMIF
    ['SUMIFS(C2:C6, C2:C6, ">15")', 50],
    ['SUMIFS(C2:C6, A2:A6, "North")', 0],
    ['SUMIFS(C:C, A:A, "East")', 40], // whole columns
    ['COUNTIFS(A2:A6, "East")', 3],
    ['COUNTIFS(A2:A6, "East", B2:B6, "B*")', 1],
    ['COUNTIFS(A2:A10, "")', 4], // the empty rows below the table
    ['COUNTIFS(A2:A6, "<>East", B2:B6, "Ana")', 1],
    ['AVERAGEIFS(C2:C6, A2:A6, "East")', 20], // the text is not averaged
  ])('%s = %d', (formula, expected) => {
    expect(num(formula, sales)).toBe(expected);
  });

  it.each([
    ['SUMIFS(C2:C6, A2:A5, "East")', '#VALUE!'], // sizes differ
    ['SUMIFS(C2:C6, A2:A6)', '#VALUE!'], // a criteria range with no criterion
    ['COUNTIFS(A2:A6, "East", B2:B6)', '#VALUE!'],
    ['AVERAGEIFS(C2:C6, A2:A6, "North")', '#DIV/0!'],
    ['SUMIFS(C2:C6, A2:A6, 1/0)', '#DIV/0!'],
  ])('%s is %s', (formula, code) => {
    expect(errorToken(formula, sales)).toBe(code);
  });

  it('gives an error among the matching cells to add as the result', () => {
    expect(
      errorToken('SUMIFS(C2:C3, A2:A3, "East")', (s) => {
        sales(s);
        s.setValue(1, 2, CellValue.error(CellError.divideByZero('test')));
      }),
    ).toBe('#DIV/0!');
  });
});

describe('XLOOKUP (PRD §8.2)', () => {
  it.each([
    ['XLOOKUP("Cy", B2:B6, D2:D6)', 'C-3'],
    ['XLOOKUP("cy", B2:B6, D2:D6)', 'C-3'], // text ignores case
    ['XLOOKUP("Ana", B2:B6, D2:D6)', 'A-1'], // the first
    ['XLOOKUP("Ana", B2:B6, D2:D6, , 0, -1)', 'D-4'], // the last, searching up
    ['XLOOKUP("Zed", B2:B6, D2:D6, "none")', 'none'],
    ['XLOOKUP("B?n", B2:B6, D2:D6, "none")', 'none'], // no wildcards in mode 0
    ['XLOOKUP("B?n", B2:B6, D2:D6, "none", 2)', 'B-2'],
    ['XLOOKUP(25, C2:C4, D2:D4, , -1)', 'B-2'], // next smaller, unsorted is fine
    ['XLOOKUP(25, C2:C4, D2:D4, , 1)', 'C-3'], // next larger
    ['XLOOKUP("Units", A1:D1, A3:D3)', '20'],
  ])('%s = %s', (formula, expected) => {
    const value = evaluate(formula, sales);
    expect(value.kind === 'number' ? String(value.value) : text(formula, sales)).toBe(expected);
  });

  it('returns the whole matching row, so SUM can add it', () => {
    expect(
      num('SUM(XLOOKUP("y", A1:A2, B1:D2))', (s) => {
        s.setValue(0, 0, CellValue.text('x'));
        s.setValue(1, 0, CellValue.text('y'));
        [4, 5, 6].forEach((v, c) => s.setValue(1, c + 1, CellValue.number(v)));
      }),
    ).toBe(15);
  });

  it('searches a whole column', () => {
    expect(text('XLOOKUP("Ben", B:B, D:D)', sales)).toBe('B-2');
  });

  it.each([
    ['XLOOKUP("Zed", B2:B6, D2:D6)', '#N/A'],
    ['XLOOKUP(99, C2:C4, D2:D4, , -2)', '#VALUE!'], // no such match mode
    ['XLOOKUP("Ana", B2:B6, D2:D6, , 0, 3)', '#VALUE!'],
    ['XLOOKUP("Ana", B2:B6, D2:D5)', '#VALUE!'], // lengths differ
    ['XLOOKUP("Ana", A2:B6, D2:D6)', '#VALUE!'], // not one row or column
    ['XLOOKUP(1/0, B2:B6, D2:D6)', '#DIV/0!'],
  ])('%s is %s', (formula, code) => {
    expect(errorToken(formula, sales)).toBe(code);
  });
});
