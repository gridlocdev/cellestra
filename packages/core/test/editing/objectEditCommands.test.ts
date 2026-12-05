import { createChart, createSeries } from '@cellestra/charts';
import { describe, expect, it } from 'vitest';
import { EditRefusedError } from '../../src/editing/editCommand.ts';
import { EditHistory } from '../../src/editing/editHistory.ts';
import { ObjectEditCommands } from '../../src/editing/objectEditCommands.ts';
import { RenameSheetCommand } from '../../src/editing/renameSheetCommand.ts';
import { StructuralEditCommand } from '../../src/editing/structuralEditCommand.ts';
import type { ObjectFrame, SheetObject } from '../../src/model/sheetObject.ts';
import { Workbook } from '../../src/model/workbook.ts';
import { XmlElement, xmlName } from '../../src/xml/index.ts';

const frame = (init: Partial<ObjectFrame> = {}): ObjectFrame => ({
  row: 1,
  column: 3,
  x: 4,
  y: 2,
  width: 200,
  height: 120,
  ...init,
});

const chart = (name: string, init: Partial<ObjectFrame> = {}): SheetObject => ({
  kind: 'chart',
  name,
  frame: frame(init),
  chart: createChart({
    categoriesReference: 'Sheet1.A2:A4',
    series: [createSeries({ valuesReference: 'Sheet1.B2:B4', nameReference: 'Sheet1.B1' })],
  }),
  source: null,
});

const picture = (name: string, init: Partial<ObjectFrame> = {}): SheetObject => ({
  kind: 'kept',
  name,
  frame: frame(init),
  kept: 'picture',
  xml: new XmlElement(xmlName('frame')),
});

function book(...objects: SheetObject[]) {
  const workbook = Workbook.createNew();
  const sheet = workbook.activeSheet;
  sheet.objects = objects;
  return { workbook, sheet, history: new EditHistory(workbook) };
}

const names = (objects: readonly SheetObject[]): string[] => objects.map((o) => o.name);

describe('ObjectEditCommands', () => {
  it('adds in front, keeps the frame within the rules, and undo takes it away', () => {
    const { sheet, history } = book(picture('Logo'));
    history.execute(ObjectEditCommands.add('Sheet1', chart('Chart 1', { width: -5 })));
    expect(names(sheet.objects)).toEqual(['Logo', 'Chart 1']);
    expect(sheet.objects[1]!.frame.width).toBe(1);
    history.undo();
    expect(names(sheet.objects)).toEqual(['Logo']);
  });

  it('refuses a name already on the sheet, in any case, and an empty name', () => {
    const { workbook } = book(picture('Logo'));
    expect(() => ObjectEditCommands.add('Sheet1', chart('LOGO')).apply(workbook)).toThrow(EditRefusedError);
    expect(() => ObjectEditCommands.add('Sheet1', chart('  ')).apply(workbook)).toThrow(EditRefusedError);
  });

  it('removes the named objects; an unknown name is refused and changes nothing', () => {
    const { workbook, sheet, history } = book(picture('A'), picture('B'), picture('C'));
    const before = sheet.objects;
    expect(() => ObjectEditCommands.remove('Sheet1', ['A', 'Z']).apply(workbook)).toThrow(EditRefusedError);
    expect(sheet.objects).toBe(before);
    history.execute(ObjectEditCommands.remove('Sheet1', ['a', 'C']));
    expect(names(sheet.objects)).toEqual(['B']);
    history.undo();
    expect(sheet.objects).toBe(before);
  });

  it('moves and resizes only the named objects', () => {
    const { sheet, history } = book(picture('A'), picture('B'));
    const b = sheet.objects[1];
    history.execute(ObjectEditCommands.setFrames('Sheet1', new Map([['A', frame({ row: 9, x: -3 })]])));
    expect(sheet.objects[0]!.frame).toEqual(frame({ row: 9, x: 0 }));
    expect(sheet.objects[1]).toBe(b);
  });

  it('orders objects front to back, a run of named objects moving together', () => {
    const start = ['A', 'B', 'C', 'D', 'E'].map((n) => picture(n));
    const order = (named: string[], to: 'front' | 'forward' | 'backward' | 'back'): string[] => {
      const { workbook, sheet } = book(...start);
      ObjectEditCommands.reorder('Sheet1', named, to).apply(workbook);
      return names(sheet.objects);
    };
    expect(order(['B', 'D'], 'front')).toEqual(['A', 'C', 'E', 'B', 'D']);
    expect(order(['B', 'D'], 'back')).toEqual(['B', 'D', 'A', 'C', 'E']);
    expect(order(['B', 'C'], 'forward')).toEqual(['A', 'D', 'B', 'C', 'E']);
    expect(order(['C', 'D'], 'backward')).toEqual(['A', 'C', 'D', 'B', 'E']);
    expect(order(['E'], 'forward')).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(order(['A'], 'backward')).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('duplicates with fresh names, moved right and down, in front', () => {
    const { workbook, sheet, history } = book(chart('Chart 1'), picture('Logo'));
    const { command, names: copies } = ObjectEditCommands.duplicate(workbook, 'Sheet1', ['Chart 1', 'Logo']);
    history.execute(command);
    expect(copies).toEqual(['Chart 2', 'Picture 1']);
    expect(names(sheet.objects)).toEqual(['Chart 1', 'Logo', 'Chart 2', 'Picture 1']);
    expect(sheet.objects[2]!.frame).toEqual(frame({ x: 20, y: 18 }));
    const copy = sheet.objects[2]!;
    expect(copy.kind === 'chart' && copy.chart.objectName).toBe('');
    history.undo();
    expect(names(sheet.objects)).toEqual(['Chart 1', 'Logo']);
  });

  it('renames, keeping names unique; a change of case alone is allowed', () => {
    const { workbook, sheet } = book(picture('A'), picture('B'));
    expect(() => ObjectEditCommands.rename('Sheet1', 'A', 'b').apply(workbook)).toThrow(EditRefusedError);
    ObjectEditCommands.rename('Sheet1', 'A', ' a ').apply(workbook);
    expect(names(sheet.objects)).toEqual(['a', 'B']);
  });

  it('replaces a floating chart and refuses a kept object', () => {
    const { workbook, sheet, history } = book(chart('Chart 1'), picture('Logo'));
    const next = createChart({ title: 'Sales' });
    history.execute(ObjectEditCommands.setChart('Sheet1', 'Chart 1', next));
    expect(sheet.objects[0]!.kind === 'chart' && sheet.objects[0]!.chart).toBe(next);
    expect(() => ObjectEditCommands.setChart('Sheet1', 'Logo', next).apply(workbook)).toThrow(
      EditRefusedError,
    );
  });
});

describe('objects across row and column edits', () => {
  it('an insert above moves the anchor down; the offset and size stay', () => {
    const { workbook, sheet } = book(picture('P', { row: 5 }));
    new StructuralEditCommand('Sheet1', 'row', 'insert', 2, 3).apply(workbook);
    expect(sheet.objects[0]!.frame).toEqual(frame({ row: 8 }));
  });

  it('an object above or left of the edit is the same object', () => {
    const { workbook, sheet } = book(picture('P', { row: 1, column: 1 }));
    const before = sheet.objects[0];
    new StructuralEditCommand('Sheet1', 'row', 'insert', 4, 1).apply(workbook);
    new StructuralEditCommand('Sheet1', 'column', 'delete', 3, 2).apply(workbook);
    expect(sheet.objects[0]).toBe(before);
  });

  it('deleting the anchor line moves the object to the first line after it, at its top', () => {
    const { workbook, sheet } = book(picture('P', { column: 3, x: 30 }));
    new StructuralEditCommand('Sheet1', 'column', 'delete', 2, 3).apply(workbook);
    expect(sheet.objects[0]!.frame).toMatchObject({ column: 2, x: 0, row: 1, y: 2 });
  });

  it('undo puts every object back as it was, chart references included', () => {
    const { sheet, history } = book(chart('Chart 1', { row: 6 }), picture('P', { row: 2 }));
    const before = sheet.objects;
    history.execute(new StructuralEditCommand('Sheet1', 'row', 'delete', 1, 2));
    expect(sheet.objects.map((o) => o.frame.row)).toEqual([4, 1]);
    const moved = sheet.objects[0]!;
    expect(moved.kind === 'chart' && moved.chart.series[0]!.valuesReference).toBe('Sheet1.B2');
    history.undo();
    expect(sheet.objects).toEqual(before);
  });

  it('a floating chart follows a renamed sheet; an untouched chart is the same object', () => {
    const { workbook, sheet } = book(chart('Chart 1'));
    const other = workbook.addSheet('Other');
    const untouched = createChart({ series: [createSeries({ valuesReference: 'Other.A1:A3' })] });
    other.objects = [{ kind: 'chart', name: 'Elsewhere', frame: frame(), chart: untouched, source: null }];
    new RenameSheetCommand('Sheet1', 'Data').apply(workbook);
    const moved = sheet.objects[0]!;
    expect(moved.kind === 'chart' && moved.chart.categoriesReference).toBe('Data.A2:A4');
    const kept = other.objects[0]!;
    expect(kept.kind === 'chart' && kept.chart).toBe(untouched);
  });
});
