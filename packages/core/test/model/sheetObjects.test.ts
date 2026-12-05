import { createChart } from '@cellestra/charts';
import { describe, expect, it } from 'vitest';
import { XmlElement, xmlName } from '../../src/xml/index.ts';
import { frameAt, lineAtPosition, linePosition, objectRect } from '../../src/model/objectGeometry.ts';
import {
  copyObject,
  findObject,
  nextObjectName,
  normalizeFrame,
  objectsProblem,
  type ObjectFrame,
  type SheetObject,
} from '../../src/model/sheetObject.ts';
import { SheetDimensions } from '../../src/model/sheetDimensions.ts';
import { textBoxOf, type TextBox } from '../../src/model/textBox.ts';
import { Workbook } from '../../src/model/workbook.ts';

const frame = (init: Partial<ObjectFrame> = {}): ObjectFrame => ({
  row: 0,
  column: 0,
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  ...init,
});

const chart = (name: string, init: Partial<ObjectFrame> = {}): SheetObject => ({
  kind: 'chart',
  name,
  frame: frame(init),
  chart: createChart({ title: name, objectName: 'Object 1' }),
  source: new XmlElement(xmlName('frame')),
});

const kept = (name: string): SheetObject => ({
  kind: 'kept',
  name,
  frame: frame(),
  kept: 'picture',
  xml: new XmlElement(xmlName('frame')),
});

describe('object names', () => {
  it('numbers from 1 and skips names taken in any case', () => {
    expect(nextObjectName([], 'Chart')).toBe('Chart 1');
    expect(nextObjectName([chart('chart 1'), chart('Chart 3')], 'Chart')).toBe('Chart 2');
  });

  it('finds an object whatever the case', () => {
    const objects = [chart('Sales'), kept('Logo')];
    expect(findObject(objects, 'LOGO')).toBe(objects[1]);
    expect(findObject(objects, 'Other')).toBeUndefined();
  });
});

describe('normalizeFrame', () => {
  it('keeps the anchor on the sheet, offsets at least 0 and sizes at least 1', () => {
    expect(normalizeFrame({ row: -3, column: 1e9, x: -5, y: NaN, width: 0, height: Infinity })).toEqual({
      row: 0,
      column: SheetDimensions.maxColumns - 1,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    });
  });

  it('leaves a frame that keeps the rules as it is', () => {
    const f = frame({ row: 4, column: 2, x: 3.5, y: 7 });
    expect(normalizeFrame(f)).toEqual(f);
  });
});

describe('copyObject', () => {
  it('gives a copied chart its own embedded object, written fresh', () => {
    const source = chart('Sales');
    const copy = copyObject(source, 'Chart 2', frame({ x: 16 }));
    expect(copy).toMatchObject({ kind: 'chart', name: 'Chart 2', frame: { x: 16 }, source: null });
    if (copy.kind !== 'chart' || source.kind !== 'chart') throw new Error('not a chart');
    expect(copy.chart.objectName).toBe('');
    expect(copy.chart).not.toBe(source.chart);
    expect(source.chart.objectName).toBe('Object 1');
  });

  it('a copied kept object shares the element it was read from', () => {
    const source = kept('Logo');
    const copy = copyObject(source, 'Picture 1');
    expect(copy.kind === 'kept' && source.kind === 'kept' && copy.xml === source.xml).toBe(true);
  });
});

describe('objectsProblem', () => {
  it('finds a duplicate name, an empty name and a frame outside the rules', () => {
    expect(objectsProblem([chart('A'), kept('B')])).toBeNull();
    expect(objectsProblem([chart('A'), kept('a')])).toMatch(/two objects/);
    expect(objectsProblem([chart(' ')])).toMatch(/no name/);
    expect(objectsProblem([chart('A', { width: 0 })])).toMatch(/frame/);
  });

  it('finds a text box that breaks the text model’s rules', () => {
    const box = (b: TextBox): SheetObject => ({
      kind: 'textBox',
      name: 'Text Box 1',
      frame: frame(),
      box: b,
      source: null,
      read: null,
    });
    expect(objectsProblem([box(textBoxOf('hi'))])).toBeNull();
    expect(objectsProblem([box({ ...textBoxOf('hi'), paragraphs: [] })])).toMatch(
      /Text Box 1: .*no paragraphs/,
    );
    const p = {
      runs: [
        { text: 'a', format: { bold: true } },
        { text: 'b', format: { bold: true } },
      ],
      align: 'left',
      bullet: false,
    } as const;
    expect(objectsProblem([box({ ...textBoxOf(''), paragraphs: [p] })])).toMatch(/alike/);
  });
});

describe('object geometry', () => {
  function sheet() {
    const s = Workbook.createNew().activeSheet;
    s.getOrCreateRow(2).height = 40; // default 20
    s.getOrCreateRow(4).manuallyHidden = true;
    s.getOrCreateColumn(1).width = 100; // default 64
    return s;
  }

  it('measures a line start past bigger and hidden lines', () => {
    const s = sheet();
    expect(linePosition(s, 'row', 0)).toBe(0);
    expect(linePosition(s, 'row', 3)).toBe(20 + 20 + 40);
    expect(linePosition(s, 'row', 6)).toBe(20 + 20 + 40 + 20 + 0 + 20);
    expect(linePosition(s, 'column', 3)).toBe(64 + 100 + 64);
  });

  it('finds the line under a position, never a hidden one', () => {
    const s = sheet();
    expect(lineAtPosition(s, 'row', 45)).toEqual({ index: 2, offset: 5 });
    expect(lineAtPosition(s, 'row', 80)).toEqual({ index: 3, offset: 0 });
    // Row 4 is hidden: the px after row 3 belong to row 5.
    expect(lineAtPosition(s, 'row', 100)).toEqual({ index: 5, offset: 0 });
    expect(lineAtPosition(s, 'row', -10)).toEqual({ index: 0, offset: 0 });
    expect(lineAtPosition(s, 'column', 64 + 99)).toEqual({ index: 1, offset: 99 });
  });

  it('past the last line gives the last line with the rest as its offset', () => {
    const s = Workbook.createNew().activeSheet;
    const end = SheetDimensions.maxColumns * 64;
    expect(lineAtPosition(s, 'column', end + 10)).toEqual({
      index: SheetDimensions.maxColumns - 1,
      offset: 74,
    });
  });

  it('frameAt and objectRect undo each other', () => {
    const s = sheet();
    const rect = { left: 64 + 30, top: 20 + 20 + 15, width: 120, height: 60 };
    const f = frameAt(s, rect);
    expect(f).toEqual({ row: 2, column: 1, x: 30, y: 15, width: 120, height: 60 });
    expect(objectRect(s, f)).toEqual(rect);
  });
});
