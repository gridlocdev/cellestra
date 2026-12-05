import { cloneChart, createChart, createSeries } from '@cellestra/charts';
import { describe, expect, it } from 'vitest';
import { EditHistory } from '../../src/editing/editHistory.ts';
import { ObjectEditCommands } from '../../src/editing/objectEditCommands.ts';
import { Workbook } from '../../src/model/workbook.ts';
import { readOds, readOdsWithPackage, writeOds } from '../../src/serialization/index.ts';
import { CellValue } from '../../src/values/cellValue.ts';
import { addChart, chartOn, TEST_CHART_FRAME } from '../support/charts.ts';
import { entryNames, readEntry, roundTripWithPackage } from './helpers.ts';

/** The embedded chart objects' directories in a saved file (`Object 1`, …). */
const objectDirectories = (bytes: Uint8Array): string[] =>
  entryNames(bytes)
    .filter((n) => n.startsWith('Object') && n.endsWith('/content.xml'))
    .map((n) => n.slice(0, n.indexOf('/')));

function buildWithChart(): Workbook {
  const workbook = Workbook.createNew();
  const data = workbook.activeSheet; // Sheet1
  data.setValue(0, 0, CellValue.text('Region'));
  data.setValue(0, 1, CellValue.text('Q1'));
  data.setValue(0, 2, CellValue.text('Q2'));
  for (let r = 1; r <= 3; r++) {
    data.setValue(r, 0, CellValue.text(`R${r}`));
    data.setValue(r, 1, CellValue.number(r * 10));
    data.setValue(r, 2, CellValue.number(r * 5));
  }

  const chart = createChart({
    title: 'Quarterly',
    type: 'bar', // horizontal bars → chart:bar with chart:vertical
    stacking: 'percent',
    categoriesReference: 'Sheet1.A2:A4',
    showLegend: true,
    xAxisTitle: 'Region',
    yAxisTitle: 'Sales',
  });
  chart.series.push(createSeries({ nameReference: 'Sheet1.B1', valuesReference: 'Sheet1.B2:B4' }));
  chart.series.push(createSeries({ name: 'Second', valuesReference: 'Sheet1.C2:C4', type: 'line' }));
  addChart(workbook, chart);
  return workbook;
}

describe('ChartSerialization', () => {
  it('a floating chart round trips its definition and frame', () => {
    const { workbook: reopened } = roundTripWithPackage(buildWithChart());

    const chartSheet = reopened.findSheet('Chart1');
    expect(chartSheet).toBeDefined();
    expect(chartSheet!.objects).toHaveLength(1);
    expect(chartSheet!.objects[0]).toMatchObject({ kind: 'chart', name: 'Chart 1', frame: TEST_CHART_FRAME });

    const chart = chartOn(chartSheet)!;
    expect(chart.title).toBe('Quarterly');
    expect(chart.type).toBe('bar');
    expect(chart.stacking).toBe('percent');
    expect(chart.categoriesReference).toBe('Sheet1.A2:A4');
    expect(chart.xAxisTitle).toBe('Region');
    expect(chart.yAxisTitle).toBe('Sales');
    expect(chart.showLegend).toBe(true);

    expect(chart.series).toHaveLength(2);
    expect(chart.series[0]!.nameReference).toBe('Sheet1.B1');
    expect(chart.series[0]!.valuesReference).toBe('Sheet1.B2:B4');
    expect(chart.series[0]!.type).toBeNull(); // same as chart type → no override
    expect(chart.series[1]!.name).toBe('Second');
    expect(chart.series[1]!.type).toBe('line'); // combo: per-series override preserved
  });

  it('chart object is a valid ods part with chart class and frame', () => {
    const bytes = writeOds(buildWithChart());

    // The embedded chart object directory exists and declares the chart class.
    const objectEntry = entryNames(bytes).find((n) => n.startsWith('Object') && n.endsWith('content.xml'));
    expect(objectEntry).toBeDefined();
    const chartXml = readEntry(bytes, objectEntry!);
    expect(chartXml).toContain('chart:class="chart:bar"');
    expect(chartXml).toContain('chart:vertical="true"'); // Bar orientation
    expect(chartXml).toContain('chart:percentage="true"'); // 100% stacked
    expect(chartXml).toContain('chart:class="chart:line"'); // combo series

    // The spreadsheet content.xml anchors the chart with a draw frame referencing the object.
    const content = readEntry(bytes, 'content.xml');
    expect(content).toContain('draw:frame');
    expect(content).toContain('draw:object');

    // The manifest declares the object with the chart media type.
    expect(readEntry(bytes, 'META-INF/manifest.xml')).toContain('application/vnd.oasis.opendocument.chart');
  });

  it('a duplicated sheet saves its chart to an object of its own', () => {
    const { workbook, package: pkg } = roundTripWithPackage(buildWithChart());
    const copy = workbook.duplicateSheet(workbook.findSheet('Chart1')!);
    chartOn(copy)!.title = 'Copy';

    const bytes = writeOds(workbook, pkg);
    const reopened = readOds(bytes);
    const original = chartOn(reopened.findSheet('Chart1'))!;
    const copied = chartOn(reopened.findSheet(copy.name))!;
    expect(original.title).toBe('Quarterly');
    expect(copied.title).toBe('Copy');
    expect(copied.objectName).not.toBe(original.objectName);
    expect(objectDirectories(bytes)).toHaveLength(2);
  });

  it('two charts that claim the same object directory are saved to separate ones', () => {
    const workbook = buildWithChart();
    const sheet = workbook.findSheet('Chart1')!;
    chartOn(sheet)!.objectName = 'Object 1';
    addChart(workbook, createChart({ title: 'Other', objectName: 'Object 1' }), {
      sheet,
      name: 'Chart 2',
      frame: { ...TEST_CHART_FRAME, row: 20 },
    });

    const bytes = writeOds(workbook);
    const reopened = readOds(bytes).findSheet('Chart1');
    expect([chartOn(reopened)!.title, chartOn(reopened, 'Chart 2')!.title]).toEqual(['Quarterly', 'Other']);
    expect(objectDirectories(bytes)).toHaveLength(2);
  });

  it('undoing a saved chart edit saves the chart as it was again', () => {
    // Found by random use (randomObjects.test.ts, FUZZ_SEED=9): the save skipped a chart it had written once,
    // though its object in the file now held the edit.
    const { workbook, package: pkg } = roundTripWithPackage(buildWithChart());
    const sheet = workbook.findSheet('Chart1')!;
    const history = new EditHistory(workbook);
    const edited = cloneChart(chartOn(sheet)!);
    edited.type = 'pie';
    edited.title = 'Edited';
    history.execute(ObjectEditCommands.setChart('Chart1', 'Chart 1', edited));
    writeOds(workbook, pkg);
    history.undo();
    const reopened = readOdsWithPackage(writeOds(workbook, pkg)).workbook.findSheet('Chart1');
    expect([chartOn(reopened)!.type, chartOn(reopened)!.title]).toEqual(['bar', 'Quarterly']);
  });

  it('a data sheet without a chart has no objects', () => {
    const { workbook: reopened } = roundTripWithPackage(buildWithChart());
    expect(reopened.findSheet('Sheet1')!.objects).toEqual([]);
  });
});
