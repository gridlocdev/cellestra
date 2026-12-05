import { describe, expect, it } from 'vitest';
import { chartFrameBeside, ChartEditCommands, newChartSize } from '../../src/editing/chartEditCommands.ts';
import { EditHistory } from '../../src/editing/editHistory.ts';
import { TextBoxEditCommands } from '../../src/editing/textBoxEditCommands.ts';
import { objectRect } from '../../src/model/objectGeometry.ts';
import { CellRange } from '../../src/model/cellRange.ts';
import { Workbook } from '../../src/model/workbook.ts';
import { CellValue } from '../../src/values/cellValue.ts';

function book(cells: Record<string, string | number>) {
  const workbook = Workbook.createNew();
  const sheet = workbook.activeSheet;
  for (const [ref, v] of Object.entries(cells)) {
    const r = CellRange.tryParse(ref)!;
    sheet.setValue(r.top, r.left, typeof v === 'number' ? CellValue.number(v) : CellValue.text(v));
  }
  return { workbook, sheet };
}

const block = (ref: string): CellRange => CellRange.tryParse(ref)!;

describe('chartFrameBeside', () => {
  const data = { A1: 'Region', B1: 'Q1', A2: 'North', B2: 10, A3: 'South', B3: 20 };

  it('puts a chart one column right of the block, level with its top row', () => {
    const { sheet } = book(data);
    expect(chartFrameBeside(sheet, block('A1:B3'))).toMatchObject({
      row: 0,
      column: 3,
      x: 0,
      y: 0,
      width: 480,
    });
  });

  it('goes below the block when cells lie to the right, and back right when both are taken', () => {
    const { sheet } = book({ ...data, H2: 'note' });
    expect(chartFrameBeside(sheet, block('A1:B3'))).toMatchObject({ row: 4, column: 0 });
    const both = book({ ...data, H2: 'note', B9: 'below' }).sheet;
    expect(chartFrameBeside(both, block('A1:B3'))).toMatchObject({ row: 0, column: 3 });
  });
});

describe('placing a new object clear of the objects already there', () => {
  const data = { A1: 'Region', B1: 'Q1', A2: 'North', B2: 10, A3: 'South', B3: 20 };
  const overlaps = (a: { left: number; top: number; width: number; height: number }, b: typeof a) =>
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height;

  it('puts a second chart of the same data beside the first, not on top of it', () => {
    const { workbook, sheet } = book(data);
    ChartEditCommands.insert(workbook, 'Sheet1', block('A1')).command.apply(workbook);
    ChartEditCommands.insert(workbook, 'Sheet1', block('A1')).command.apply(workbook);
    const [first, second] = sheet.objects.map((o) => objectRect(sheet, o.frame));
    expect(overlaps(first!, second!)).toBe(false);
    expect(second!.left).toBeGreaterThan(first!.left + first!.width);
  });

  it('puts a text box at the active cell when that is clear, and beside the data when it isn’t', () => {
    const { workbook, sheet } = book(data);
    const empty = TextBoxEditCommands.insert(workbook, 'Sheet1', { cell: { row: 10, column: 6 } });
    empty.command.apply(workbook);
    expect(sheet.objects[0]!.frame).toMatchObject({ row: 10, column: 6, x: 0, y: 0 });
    const onData = TextBoxEditCommands.insert(workbook, 'Sheet1', { cell: { row: 0, column: 0 } });
    onData.command.apply(workbook);
    expect(sheet.objects[1]!.frame).toMatchObject({ row: 0, column: 3 });
  });

  it('steps a text box past a chart at the active cell', () => {
    const { workbook, sheet } = book(data);
    ChartEditCommands.insert(workbook, 'Sheet1', block('A1')).command.apply(workbook);
    const chart = sheet.objects[0]!;
    TextBoxEditCommands.insert(workbook, 'Sheet1', {
      cell: { row: chart.frame.row, column: chart.frame.column },
    }).command.apply(workbook);
    const [a, b] = sheet.objects.map((o) => objectRect(sheet, o.frame));
    expect(overlaps(a!, b!)).toBe(false);
  });
});

describe('ChartEditCommands.insert', () => {
  it('charts the current region around one cell, beside it, as one undo step', () => {
    const { workbook, sheet } = book({ A1: 'Region', B1: 'Q1', A2: 'North', B2: 10, A3: 'South', B3: 20 });
    const history = new EditHistory(workbook);
    const { command, name } = ChartEditCommands.insert(workbook, 'Sheet1', block('A2'));
    history.execute(command);
    expect(name).toBe('Chart 1');
    const chart = sheet.objects[0]!;
    expect(chart.kind === 'chart' && chart.chart.series[0]!.valuesReference).toBe('Sheet1.B2:B3');
    expect(chart.frame).toMatchObject({ row: 0, column: 3 });
    history.undo();
    expect(sheet.objects).toEqual([]);
  });
});

describe('newChartSize', () => {
  it('is 480 × 288 with room, narrower at 5:3 to fit, and never below 120 × 80', () => {
    expect(newChartSize(Infinity)).toEqual({ width: 480, height: 288 });
    expect(newChartSize(600)).toEqual({ width: 480, height: 288 });
    expect(newChartSize(300)).toEqual({ width: 300, height: 180 });
    expect(newChartSize(50)).toEqual({ width: 120, height: 80 });
  });
});
