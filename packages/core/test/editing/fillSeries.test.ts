import { describe, expect, it } from 'vitest';
import { EditCommands } from '../../src/editing/editCommands.ts';
import { EditHistory } from '../../src/editing/editHistory.ts';
import { FillCommand } from '../../src/editing/fillCommand.ts';
import { DateConversion } from '../../src/formulas/evaluation/dateConversion.ts';
import { CellRange } from '../../src/model/cellRange.ts';
import { Workbook } from '../../src/model/workbook.ts';
import { NumberFormatter } from '../../src/styling/numberFormatter.ts';
import { CellValue } from '../../src/values/cellValue.ts';

const EN = 'en-US';
const R = (a1: string): CellRange => CellRange.parse(a1);

/** Types `inputs` down column A from A1 (or along row 1 with `across`), fills to `to` as the fill handle does, and returns what the cells show. */
function fill(inputs: readonly string[], to: string, options: { across?: boolean; from?: string } = {}) {
  const workbook = Workbook.createNew();
  const history = new EditHistory(workbook);
  const sheet = workbook.activeSheet;
  const start = CellRange.parse(options.from ?? 'A1');
  inputs.forEach((text, i) => {
    const row = start.top + (options.across ? 0 : i);
    const column = start.left + (options.across ? i : 0);
    history.execute(EditCommands.setInput(sheet.name, row, column, text, EN, workbook));
  });
  const source = options.across
    ? CellRange.fromBounds(start.top, start.left, start.top, start.left + inputs.length - 1)
    : CellRange.fromBounds(start.top, start.left, start.top + inputs.length - 1, start.left);
  history.execute(new FillCommand(sheet.name, source, R(to), { locale: EN }));
  const shown = (row: number, column: number) => {
    const cell = sheet.find(row, column);
    if (!cell) return '';
    return NumberFormatter.format(cell.value, workbook.styles.get(cell.styleId).numberFormat.code, EN);
  };
  return {
    sheet,
    workbook,
    history,
    shown,
    column: (rows: number) => Array.from({ length: rows }, (_, r) => shown(r, 0)),
  };
}

describe('the fill handle continues a series (PRD §8.15)', () => {
  it.each([
    [
      ['1', '2'],
      ['1', '2', '3', '4', '5'],
    ],
    [
      ['10', '20'],
      ['10', '20', '30', '40', '50'],
    ],
    [
      ['5', '3'],
      ['5', '3', '1', '-1', '-3'],
    ],
    [
      ['0.1', '0.2'],
      ['0.1', '0.2', '0.3', '0.4', '0.5'],
    ],
    [
      ['1', '2', '4'],
      ['1', '2', '4', '5.3333333333', '6.8333333333'],
    ],
  ])('numbers %j run on as %j', (inputs, expected) => {
    expect(fill(inputs, 'A1:A5').column(5)).toEqual(expected);
  });

  it('copies a single number, as Excel does', () => {
    expect(fill(['7'], 'A1:A3').column(3)).toEqual(['7', '7', '7']);
  });

  it.each([
    [['6/1/2026'], ['6/1/2026', '6/2/2026', '6/3/2026', '6/4/2026']],
    [
      ['6/1/2026', '6/8/2026'],
      ['6/1/2026', '6/8/2026', '6/15/2026', '6/22/2026'],
    ],
    [
      ['1/15/2026', '2/15/2026'],
      ['1/15/2026', '2/15/2026', '3/15/2026', '4/15/2026'],
    ],
    [
      ['1/31/2026', '2/28/2026'],
      ['1/31/2026', '2/28/2026', '3/31/2026', '4/30/2026'],
    ],
    [
      ['1/31/2026', '3/31/2026'],
      ['1/31/2026', '3/31/2026', '5/31/2026', '7/31/2026'],
    ],
    [
      ['12/1/2025', '1/1/2026'],
      ['12/1/2025', '1/1/2026', '2/1/2026', '3/1/2026'],
    ],
    [['9:00'], ['9:00', '10:00', '11:00', '12:00']],
    [
      ['9:00', '9:30'],
      ['9:00', '9:30', '10:00', '10:30'],
    ],
  ])('dates and times %j run on as %j', (inputs, expected) => {
    expect(fill(inputs, 'A1:A4').column(4)).toEqual(expected);
  });

  it('counts on a month date that clamps, from its first day, not from the clamped one', () => {
    const { sheet } = fill(['1/31/2026', '2/28/2026'], 'A1:A3');
    expect(CellValue.asNumber(sheet.getValue(2, 0))).toBe(DateConversion.dateToSerial(2026, 3, 31));
  });

  it.each([
    [['Item 1'], ['Item 1', 'Item 2', 'Item 3', 'Item 4']],
    [['Row 007'], ['Row 007', 'Row 008', 'Row 009', 'Row 010']],
    [
      ['Step 2', 'Step 4'],
      ['Step 2', 'Step 4', 'Step 6', 'Step 8'],
    ],
    [['Jan'], ['Jan', 'Feb', 'Mar', 'Apr']],
    [['November'], ['November', 'December', 'January', 'February']],
    [
      ['MON', 'WED'],
      ['MON', 'WED', 'FRI', 'SUN'],
    ],
    [['friday'], ['friday', 'saturday', 'sunday', 'monday']],
    [['Q3'], ['Q3', 'Q4', 'Q1', 'Q2']],
  ])('text %j runs on as %j', (inputs, expected) => {
    expect(fill(inputs, 'A1:A4').column(4)).toEqual(expected);
  });

  it.each([
    [['apple'], ['apple', 'apple', 'apple']],
    [
      ['Item 1', 'Thing 2'],
      ['Item 1', 'Thing 2', 'Item 1'],
    ],
    [
      ['1', 'x'],
      ['1', 'x', '1'],
    ],
    [['TRUE'], ['TRUE', 'TRUE', 'TRUE']],
  ])('anything else is copied: %j', (inputs, expected) => {
    expect(fill(inputs, 'A1:A3').column(3)).toEqual(expected);
  });

  it('copies a formula with its references shifted', () => {
    const { sheet } = fill(['=B1*2'], 'A1:A3');
    expect(sheet.find(2, 0)?.formula).toBe('B3*2');
  });

  it('runs a series backwards when the fill goes up, never below zero in numbered text', () => {
    const { shown } = fill(['3', '4'], 'A1:A5', { from: 'A4' });
    expect([0, 1, 2].map((r) => shown(r, 0))).toEqual(['0', '1', '2']);
    const text = fill(['Item 1'], 'A1:A3', { from: 'A3' });
    expect([0, 1].map((r) => text.shown(r, 0))).toEqual(['Item 1', 'Item 0']);
  });

  it('runs each row on its own when the fill goes across', () => {
    const { shown } = fill(['Mon', 'Tue'], 'A1:E1', { across: true });
    expect([0, 1, 2, 3, 4].map((c) => shown(0, c))).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  });

  it('runs each column of a wider source on its own, keeping its style', () => {
    const workbook = Workbook.createNew();
    const history = new EditHistory(workbook);
    const sheet = workbook.activeSheet;
    for (const [r, a, b] of [
      [0, '1', 'Jan'],
      [1, '2', 'Feb'],
    ] as const) {
      history.execute(EditCommands.setInput(sheet.name, r, 0, a, EN, workbook));
      history.execute(EditCommands.setInput(sheet.name, r, 1, b, EN, workbook));
    }
    history.execute(new FillCommand(sheet.name, R('A1:B2'), R('A1:B4'), { locale: EN }));
    expect(CellValue.asNumber(sheet.getValue(3, 0))).toBe(4);
    expect(sheet.getValue(3, 1)).toEqual(CellValue.text('Apr'));
  });

  it('copies when the fill grows both down and across, and without the series option', () => {
    expect(fill(['1', '2'], 'A1:B4').column(4)).toEqual(['1', '2', '1', '2']);
    const workbook = Workbook.createNew();
    const history = new EditHistory(workbook);
    const sheet = workbook.activeSheet;
    history.execute(EditCommands.setInput(sheet.name, 0, 0, 'Jan', EN, workbook));
    history.execute(new FillCommand(sheet.name, R('A1'), R('A1:A3')));
    expect(sheet.getValue(2, 0)).toEqual(CellValue.text('Jan'));
  });

  it('is one undo step that puts the cells back', () => {
    const { sheet, history } = fill(['1', '2'], 'A1:A5');
    history.undo();
    expect(sheet.find(2, 0)).toBeUndefined();
    expect(CellValue.asNumber(sheet.getValue(1, 0))).toBe(2);
  });
});
