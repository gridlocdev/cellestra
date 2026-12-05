import { createChart, createSeries } from '@cellestra/charts';
import { describe, expect, it } from 'vitest';
import { ChartEditCommands, seedChartFromRange } from '../../src/editing/chartEditCommands.ts';
import { EditHistory } from '../../src/editing/editHistory.ts';
import { CellRange } from '../../src/model/cellRange.ts';
import { Workbook } from '../../src/model/workbook.ts';
import { CellValue } from '../../src/values/cellValue.ts';
import { addChart, chartOn } from '../support/charts.ts';

const R = (a1: string): CellRange => CellRange.parse(a1);

/** Sheet1: A1:C4 = Month | Sales | Cost, Jan..Mar. */
function data(): Workbook {
  const wb = Workbook.createNew();
  const s = wb.activeSheet;
  ['Month', 'Sales', 'Cost'].forEach((h, c) => s.setValue(0, c, CellValue.text(h)));
  ['Jan', 'Feb', 'Mar'].forEach((m, r) => {
    s.setValue(r + 1, 0, CellValue.text(m));
    s.setValue(r + 1, 1, CellValue.number(10 * (r + 1)));
    s.setValue(r + 1, 2, CellValue.number(r + 1));
  });
  return wb;
}

describe('ChartEditCommands.setChart', () => {
  it('swaps the chart in and undo restores the previous one', () => {
    const wb = data();
    const before = createChart({ title: 'Before' });
    const sheet = addChart(wb, before);
    const after = createChart({ title: 'After', type: 'line' });
    const cmd = ChartEditCommands.setChart(sheet.name, 'Chart 1', after);

    const result = cmd.apply(wb);
    expect(result.structural).toBe(false);
    expect(result.changedCells).toEqual([]);
    expect(chartOn(sheet)).toBe(after);

    cmd.undo(wb);
    expect(chartOn(sheet)).toBe(before);
    cmd.apply(wb); // redo
    expect(chartOn(sheet)).toBe(after);
  });

  it('works through the edit history', () => {
    const wb = data();
    const sheet = addChart(wb, createChart({ title: 'A' }));
    const history = new EditHistory(wb);
    history.execute(ChartEditCommands.setChart(sheet.name, 'Chart 1', createChart({ title: 'B' })));
    expect(chartOn(sheet)?.title).toBe('B');
    history.undo();
    expect(chartOn(sheet)?.title).toBe('A');
  });
});

describe('ChartEditCommands.chartFromRange', () => {
  it('a header row names each value column; the first column labels the categories', () => {
    const chart = ChartEditCommands.chartFromRange(data(), 'Sheet1', R('A1:C4'));
    expect(chart.type).toBe('column');
    expect(chart.title).toBe('Chart');
    expect(chart.categoriesReference).toBe('Sheet1.A2:A4');
    expect(chart.series).toEqual([
      createSeries({ valuesReference: 'Sheet1.B2:B4', nameReference: 'Sheet1.B1' }),
      createSeries({ valuesReference: 'Sheet1.C2:C4', nameReference: 'Sheet1.C1' }),
    ]);
  });

  it('the whole sheet selected charts only the used cells', () => {
    const whole = ChartEditCommands.chartFromRange(data(), 'Sheet1', R('A1:XFD1048576'));
    const used = ChartEditCommands.chartFromRange(data(), 'Sheet1', R('A1:C4'));
    expect(whole.series).toEqual(used.series);
    expect(whole.categoriesReference).toBe(used.categoriesReference);
  });

  it('without a text header every selected row is data', () => {
    const chart = ChartEditCommands.chartFromRange(data(), 'Sheet1', R('B2:C4'));
    expect(chart.categoriesReference).toBe('Sheet1.B2:B4');
    expect(chart.series).toEqual([createSeries({ valuesReference: 'Sheet1.C2:C4' })]);
  });

  it('a single column becomes one unnamed series with no categories', () => {
    const chart = ChartEditCommands.chartFromRange(data(), 'Sheet1', R('B2:B4'));
    expect(chart.categoriesReference).toBeNull();
    expect(chart.series).toEqual([createSeries({ valuesReference: 'Sheet1.B2:B4' })]);
  });

  it('fewer than two rows gives an empty chart', () => {
    const chart = ChartEditCommands.chartFromRange(data(), 'Sheet1', R('A1:C1'));
    expect(chart.series).toEqual([]);
    expect(chart.categoriesReference).toBeNull();
  });

  it('a selection in a table binds the chart to it: text column as categories, number columns as series', () => {
    const wb = data();
    wb.activeSheet.addTable({ name: 'Sales', range: R('A1:C4'), hasHeader: true });
    wb.activeSheet.addTable({ name: 'Other', range: R('F1:G3'), hasHeader: true });
    const chart = ChartEditCommands.chartFromRange(wb, 'Sheet1', R('B3'));
    expect(chart.source).toEqual({
      table: 'Sales',
      categoryColumn: 'Month',
      series: [
        { column: 'Sales', type: null, sizeColumn: null },
        { column: 'Cost', type: null, sizeColumn: null },
      ],
    });
    expect(chart.categoriesReference).toBe('Sheet1.A2:A4');
    expect(chart.series.map((s) => [s.valuesReference, s.nameReference])).toEqual([
      ['Sheet1.B2:B4', 'Sheet1.B1'],
      ['Sheet1.C2:C4', 'Sheet1.C1'],
    ]);
  });

  it("the sheet's single table wins over a selection outside it", () => {
    const wb = data();
    wb.activeSheet.addTable({ name: 'T', range: R('A1:C4'), hasHeader: true });
    expect(ChartEditCommands.chartFromRange(wb, 'Sheet1', R('D9')).source?.table).toBe('T');
  });

  it('a table with no numeric column falls back to the selection', () => {
    const wb = data();
    wb.activeSheet.addTable({ name: 'T', range: R('A1:A4'), hasHeader: true });
    const chart = ChartEditCommands.chartFromRange(wb, 'Sheet1', R('B2:B4'));
    expect(chart.source).toBeNull();
    expect(chart.categoriesReference).toBeNull();
    expect(chart.series).toEqual([createSeries({ valuesReference: 'Sheet1.B2:B4' })]);
  });

  it('a missing sheet gives an empty chart; a sheet holding a chart still charts its cells', () => {
    const wb = data();
    addChart(wb, createChart(), { sheet: 'Sheet1' });
    expect(ChartEditCommands.chartFromRange(wb, 'Sheet1', R('A1:C4')).series).toHaveLength(2);
    expect(ChartEditCommands.chartFromRange(wb, 'Nope', R('A1:C4')).series).toEqual([]);
  });
});

describe('seedChartFromRange', () => {
  it('uses the first column as the X values of a scatter chart, and quotes the sheet name', () => {
    const wb = data();
    wb.activeSheet.name = 'Q 1';
    const chart = createChart({ type: 'scatter', series: [] });
    seedChartFromRange(chart, wb.activeSheet, R('A1:C4'));
    expect(chart.categoriesReference).toBeNull();
    expect(chart.series.map((s) => [s.xValuesReference, s.valuesReference, s.nameReference])).toEqual([
      ["'Q 1'.A2:A4", "'Q 1'.B2:B4", "'Q 1'.B1"],
      ["'Q 1'.A2:A4", "'Q 1'.C2:C4", "'Q 1'.C1"],
    ]);
  });
});
