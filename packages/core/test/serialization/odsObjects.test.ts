import { readFileSync } from 'node:fs';
import { createChart, createSeries } from '@cellestra/charts';
import { describe, expect, it } from 'vitest';
import { ObjectEditCommands } from '../../src/editing/objectEditCommands.ts';
import { objectRect } from '../../src/model/objectGeometry.ts';
import { cmToPx } from '../../src/serialization/ods/odsContentShared.ts';
import type { SheetObject } from '../../src/model/sheetObject.ts';
import { Workbook } from '../../src/model/workbook.ts';
import { readOdsWithPackage, writeOds } from '../../src/serialization/index.ts';
import { entryNames, odsWith, readEntry, roundTrip } from './helpers.ts';

/** A file LibreOffice saved with a chart, a text frame, a picture and a page-anchored shape (scripts/make-libreoffice-objects.py). */
const fixture = new Uint8Array(readFileSync(new URL('./fixtures/libreoffice-objects.ods', import.meta.url)));
const inch = (n: number): number => cmToPx(n * 2.54);

/** The saved `draw:frame` of the chart called Sales chart. */
const chartFrame = (content: string): string =>
  /<draw:frame [^>]*draw:name="Sales chart".*?<\/draw:frame>/.exec(content)?.[0] ?? '';

const summary = (o: SheetObject) => ({
  name: o.name,
  kind: o.kind === 'chart' ? 'chart' : o.kept,
  row: o.frame.row,
  column: o.frame.column,
});

describe('objects LibreOffice saved', () => {
  it('reads each frame as an object anchored to its cell, back to front', () => {
    const { workbook } = readOdsWithPackage(fixture);
    const sheet = workbook.findSheet('Data')!;
    expect(sheet.objects.map(summary)).toEqual([
      { name: 'Box', kind: 'shape', row: 1, column: 6 },
      { name: 'Sales chart', kind: 'chart', row: 1, column: 3 },
      { name: 'Note', kind: 'text box', row: 6, column: 1 },
      { name: 'Logo', kind: 'picture', row: 7, column: 2 },
    ]);
    // The box was anchored to the page: it stays at the same place on the sheet.
    const box = objectRect(sheet, sheet.objects[0]!.frame);
    expect(box.left).toBeCloseTo(inch(5.0972), 3);
    expect(box.top).toBeCloseTo(inch(0.3937), 3);
    const chart = sheet.objects[1]!;
    expect(chart.frame.width).toBeCloseTo(inch(3.1496), 3);
    expect(chart.kind === 'chart' && chart.chart.series.map((s) => s.valuesReference)).toEqual([
      'Data.B2:Data.B4',
    ]);
    expect(workbook.worksheets.map((s) => s.name)).toEqual(['Data']);
  });

  it('a resave keeps every object in its cell, and the chart and picture parts untouched', () => {
    const { workbook, package: pkg } = readOdsWithPackage(fixture);
    const saved = writeOds(workbook, pkg);
    const content = readEntry(saved, 'content.xml');
    expect(content).not.toContain('<table:shapes');
    for (const name of ['Box', 'Sales chart', 'Note', 'Logo'])
      expect(content).toMatch(
        new RegExp(`<table:table-cell[^>]*>(<[^t][^>]*>)*<draw:[a-z-]+ [^>]*draw:name="${name}"`),
      );
    // No end cell: LibreOffice would resize the object to reach it.
    expect(content).not.toContain('table:end-cell-address');
    expect(readEntry(saved, 'Object 1/content.xml')).toBe(readEntry(fixture, 'Object 1/content.xml'));
    expect(entryNames(saved)).toEqual(
      expect.arrayContaining([
        'ObjectReplacements/Object 1',
        'Pictures/1000000100000001000000014959D688.png',
      ]),
    );
    // The untouched chart keeps its replacement picture.
    expect(chartFrame(content)).toContain('xlink:href="./ObjectReplacements/Object 1"');
    expect(chartFrame(content)).toContain('draw:notify-on-update-of-ranges');

    const again = readOdsWithPackage(saved).workbook.findSheet('Data')!;
    const before = workbook.findSheet('Data')!;
    expect(again.objects.map(summary)).toEqual(before.objects.map(summary));
    again.objects.forEach((o, i) => {
      const f = before.objects[i]!.frame;
      for (const key of ['x', 'y', 'width', 'height'] as const) expect(o.frame[key]).toBeCloseTo(f[key], 1);
    });
  });

  it('an edited chart is written again and loses its stale replacement picture', () => {
    const { workbook, package: pkg } = readOdsWithPackage(fixture);
    const sheet = workbook.findSheet('Data')!;
    const read = sheet.objects[1]!;
    if (read.kind !== 'chart') throw new Error('not a chart');
    ObjectEditCommands.setChart('Data', read.name, { ...read.chart, title: 'Sales by region' }).apply(
      workbook,
    );
    const saved = writeOds(workbook, pkg);
    expect(readEntry(saved, 'Object 1/content.xml')).toContain('Sales by region');
    expect(chartFrame(readEntry(saved, 'content.xml'))).not.toMatch(/<draw:image |notify-on-update/);
  });
});

describe('objects in hand-built files', () => {
  it('a frame with no size stays where it was, not an object', () => {
    const source = odsWith(
      '<table:table table:name="A"><table:table-row><table:table-cell><draw:frame draw:name="X"><draw:text-box/></draw:frame></table:table-cell></table:table-row></table:table>',
    );
    const { workbook, package: pkg } = readOdsWithPackage(source);
    expect(workbook.activeSheet.objects).toEqual([]);
    expect(readEntry(writeOds(workbook, pkg), 'content.xml')).toContain('draw:name="X"');
  });

  it('a frame LibreOffice resized with its cells loses its end cell and keeps its size', () => {
    const source = odsWith(
      '<table:table table:name="A"><table:table-row><table:table-cell><draw:frame draw:name="N" svg:width="2cm" svg:height="1cm" table:end-cell-address="A.C3" table:end-x="0.1cm" table:end-y="0.1cm"><draw:text-box/></draw:frame></table:table-cell></table:table-row></table:table>',
    );
    const { workbook, package: pkg } = readOdsWithPackage(source);
    const content = readEntry(writeOds(workbook, pkg), 'content.xml');
    expect(content).toMatch(/<draw:frame [^>]*svg:width="2cm" svg:height="1cm"/);
    expect(content).not.toMatch(/table:end-(cell-address|x|y)/);
  });

  it('names an object that has none, or one already taken', () => {
    const frame = (name: string) =>
      `<draw:frame ${name} svg:width="2cm" svg:height="1cm"><draw:text-box><text:p>t</text:p></draw:text-box></draw:frame>`;
    const source = odsWith(
      `<table:table table:name="A"><table:table-row><table:table-cell>${frame('draw:name="Note"')}${frame('draw:name="note"')}${frame('')}</table:table-cell></table:table-row></table:table>`,
    );
    const { workbook } = readOdsWithPackage(source);
    expect(workbook.activeSheet.objects.map((o) => o.name)).toEqual(['Note', 'Text Box 1', 'Text Box 2']);
  });

  it('a new floating chart gets its own embedded object and round-trips', () => {
    const workbook = Workbook.createNew();
    const sheet = workbook.activeSheet;
    const chart = createChart({
      title: 'Sales',
      series: [createSeries({ valuesReference: 'Sheet1.B1:B3' })],
    });
    sheet.objects = [
      {
        kind: 'chart',
        name: 'Chart 1',
        frame: { row: 2, column: 4, x: 10, y: 5, width: 300, height: 200 },
        chart,
        source: null,
      },
    ];
    const bytes = writeOds(workbook);
    expect(entryNames(bytes)).toContain('Object 1/content.xml');
    const back = roundTrip(workbook).activeSheet.objects;
    expect(back.map(summary)).toEqual([{ name: 'Chart 1', kind: 'chart', row: 2, column: 4 }]);
    expect(back[0]!.frame.width).toBeCloseTo(300, 1);
    expect(back[0]!.kind === 'chart' && back[0]!.chart.title).toBe('Sales');
  });
});
