import { createChart } from '@cellestra/charts';
import { describe, expect, it } from 'vitest';
import { EditRefusedError } from '../../src/editing/editCommand.ts';
import { EditHistory } from '../../src/editing/editHistory.ts';
import { ObjectEditCommands } from '../../src/editing/objectEditCommands.ts';
import { TextBoxEditCommands } from '../../src/editing/textBoxEditCommands.ts';
import type { TextBoxObject } from '../../src/model/sheetObject.ts';
import { normalizeTextBox, textBoxOf } from '../../src/model/textBox.ts';
import { Workbook } from '../../src/model/workbook.ts';

const boxOn = (workbook: Workbook, name: string): TextBoxObject => {
  const object = workbook.activeSheet.objects.find((o) => o.name === name);
  if (object?.kind !== 'textBox') throw new Error(`no text box ${name}`);
  return object;
};

describe('TextBoxEditCommands.insert', () => {
  it('makes an empty default box at A1, named Text Box 1, as one undo step', () => {
    const workbook = Workbook.createNew();
    const sheet = workbook.activeSheet.name;
    const history = new EditHistory(workbook);
    const { command, name } = TextBoxEditCommands.insert(workbook, sheet);
    expect(command.label).toBe('Insert Text Box');
    history.execute(command);
    expect(name).toBe('Text Box 1');
    const box = boxOn(workbook, name);
    expect(box.frame).toEqual({ row: 0, column: 0, x: 0, y: 0, width: 192, height: 96 });
    expect(box.box).toEqual(textBoxOf(''));
    expect(box.source).toBeNull();
    expect(box.read).toBeNull();
    history.undo();
    expect(workbook.activeSheet.objects).toEqual([]);
  });

  it('places the box at a given cell, or a given frame, with a given box and name', () => {
    const workbook = Workbook.createNew();
    const sheet = workbook.activeSheet.name;
    TextBoxEditCommands.insert(workbook, sheet, { cell: { row: 3, column: 2 } }).command.apply(workbook);
    expect(boxOn(workbook, 'Text Box 1').frame).toMatchObject({ row: 3, column: 2, x: 0, y: 0 });
    const frame = { row: 1, column: 1, x: 5, y: 6, width: 300, height: 40 };
    const { command, name } = TextBoxEditCommands.insert(workbook, sheet, {
      frame,
      box: textBoxOf('Hello\nworld'),
      name: 'Greeting',
    });
    command.apply(workbook);
    expect(name).toBe('Greeting');
    expect(boxOn(workbook, 'Greeting').frame).toEqual(frame);
    expect(boxOn(workbook, 'Greeting').box.paragraphs).toHaveLength(2);
    // The next default name skips the one taken.
    expect(TextBoxEditCommands.insert(workbook, sheet).name).toBe('Text Box 2');
  });
});

describe('TextBoxEditCommands.set', () => {
  function withBox() {
    const workbook = Workbook.createNew();
    const sheet = workbook.activeSheet.name;
    const history = new EditHistory(workbook);
    history.execute(TextBoxEditCommands.insert(workbook, sheet, { box: textBoxOf('before') }).command);
    return { workbook, sheet, history };
  }

  it('replaces the box, and undo and redo swap it back and forth', () => {
    const { workbook, sheet, history } = withBox();
    const before = boxOn(workbook, 'Text Box 1');
    const next = normalizeTextBox({ ...textBoxOf('after'), fill: 'none', verticalAlign: 'middle' });
    const command = TextBoxEditCommands.set(sheet, 'text box 1', next);
    expect(command.label).toBe('Edit Text');
    history.execute(command);
    const after = boxOn(workbook, 'Text Box 1');
    expect(after.box).toBe(next);
    expect(after.frame).toBe(before.frame);
    history.undo();
    expect(boxOn(workbook, 'Text Box 1')).toBe(before);
    history.redo();
    expect(boxOn(workbook, 'Text Box 1').box).toBe(next);
  });

  it('changes nothing when given the box it already holds', () => {
    const { workbook, sheet } = withBox();
    const objects = workbook.activeSheet.objects;
    const command = ObjectEditCommands.setTextBox(sheet, 'Text Box 1', boxOn(workbook, 'Text Box 1').box);
    command.apply(workbook);
    expect(workbook.activeSheet.objects).toBe(objects);
    command.undo(workbook);
    expect(workbook.activeSheet.objects).toBe(objects);
  });

  it('refuses a missing object, an object that is not a text box, and a broken box', () => {
    const { workbook, sheet } = withBox();
    ObjectEditCommands.add(sheet, {
      kind: 'chart',
      name: 'Chart 1',
      frame: { row: 0, column: 0, x: 0, y: 0, width: 10, height: 10 },
      chart: createChart(),
      source: null,
    }).apply(workbook);
    const objects = workbook.activeSheet.objects;
    const box = textBoxOf('x');
    expect(() => TextBoxEditCommands.set(sheet, 'Nope', box).apply(workbook)).toThrow(EditRefusedError);
    expect(() => TextBoxEditCommands.set(sheet, 'Chart 1', box).apply(workbook)).toThrow(/not a text box/);
    expect(() =>
      TextBoxEditCommands.set(sheet, 'Text Box 1', { ...box, paragraphs: [] }).apply(workbook),
    ).toThrow(/no paragraphs/);
    expect(workbook.activeSheet.objects).toBe(objects);
  });
});
