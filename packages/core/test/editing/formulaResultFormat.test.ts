import { describe, expect, it } from 'vitest';
import { EditCommands, formulaResultFormat, NumberFormats, Workbook } from '../../src/index.ts';

/** A sheet as typed: a quantity, a price, a discount and two dates in row 2 (B2:F2). */
function book(): Workbook {
  const wb = Workbook.createNew();
  const typed: [number, string][] = [
    [1, '12'],
    [2, '$1249.50'],
    [3, '5%'],
    [4, '2026-01-05'],
    [5, '2026-02-02'],
  ];
  for (const [column, text] of typed) EditCommands.setInput('Sheet1', 1, column, text, 'en-US', wb).apply(wb);
  return wb;
}

const code = (wb: Workbook, formula: string): string | null =>
  formulaResultFormat(wb, 'Sheet1', formula, 'en-US')?.code ?? null;

describe('formulaResultFormat (PRD §8.3)', () => {
  const wb = book();

  it('gives a reference its cell format, when it is money, a percent or a date', () => {
    expect(code(wb, 'C2')).toBe('$#,##0.00');
    expect(code(wb, 'D2')).toBe('0%');
    expect(code(wb, 'E2')).toBe('yyyy-mm-dd');
    expect(code(wb, 'B2')).toBeNull();
    expect(code(wb, 'Sheet1.C2:C9')).toBe('$#,##0.00');
  });

  it('keeps money through arithmetic: a price times a quantity less a discount', () => {
    expect(code(wb, 'B2*C2*(1-D2)')).toBe('$#,##0.00');
    expect(code(wb, 'C2/B2')).toBe('$#,##0.00');
    expect(code(wb, '-C2')).toBe('$#,##0.00');
    expect(code(wb, 'C2+10')).toBe('$#,##0.00');
  });

  it('gives no format to a ratio, a count, a comparison or text', () => {
    expect(code(wb, 'C2/C2')).toBeNull();
    expect(code(wb, 'D2*B2')).toBeNull();
    expect(code(wb, 'COUNT(C2:C9)')).toBeNull();
    expect(code(wb, 'C2>5')).toBeNull();
    expect(code(wb, 'C2&"x"')).toBeNull();
    expect(code(wb, '1+2')).toBeNull();
  });

  it('keeps a date when days are added, and gives days for a date minus a date', () => {
    expect(code(wb, 'E2+7')).toBe('yyyy-mm-dd');
    expect(code(wb, 'F2-E2')).toBeNull();
    expect(code(wb, 'TODAY()')).toBe(code(wb, 'DATE(2026,1,1)'));
    expect(NumberFormats.kind(formulaResultFormat(wb, 'Sheet1', 'NOW()', 'en-US')!)).toBe('dateTime');
    expect(code(wb, 'TIME(9,30,0)')).toBe('h:mm');
  });

  it('carries a format through functions that return one of their values', () => {
    expect(code(wb, 'SUM(C2:C9)')).toBe('$#,##0.00');
    expect(code(wb, 'ROUND(AVERAGE(C2:C9),0)')).toBe('$#,##0.00');
    expect(code(wb, 'IF(B2>1,C2,0)')).toBe('$#,##0.00');
    expect(code(wb, 'SUMIF(B2:B9,">1",C2:C9)')).toBe('$#,##0.00');
    expect(code(wb, 'XLOOKUP(12,B2:B9,C2:C9)')).toBe('$#,##0.00');
    expect(code(wb, 'VLOOKUP(12,B2:F9,2,FALSE)')).toBe('$#,##0.00');
    expect(code(wb, 'VLOOKUP(12,B2:F9,1,FALSE)')).toBeNull();
    expect(code(wb, 'MAX(E2:F2)')).toBe('yyyy-mm-dd');
  });

  it('gives none for a formula it cannot read', () => {
    expect(code(wb, 'SUM(')).toBeNull();
  });
});

describe('entering a formula (PRD §8.3)', () => {
  it('stamps the result format on a General cell and leaves a formatted cell alone', () => {
    const wb = book();
    EditCommands.setInput('Sheet1', 1, 6, '=B2*C2', 'en-US', wb).apply(wb);
    const sheet = wb.worksheets[0]!;
    expect(wb.styles.get(sheet.effectiveStyleId(1, 6)).numberFormat.code).toBe('$#,##0.00');
    EditCommands.setInput('Sheet1', 1, 7, '50%', 'en-US', wb).apply(wb);
    EditCommands.setInput('Sheet1', 1, 7, '=B2*C2', 'en-US', wb).apply(wb);
    expect(wb.styles.get(sheet.effectiveStyleId(1, 7)).numberFormat.code).toBe('0%');
  });
});
