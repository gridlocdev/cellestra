import { findObject, TextBoxEditCommands, textBoxOf, type TextBoxObject } from '@cellestra/core';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { AppController as Controller } from '../src/app/controller.ts';

/** The height the fake page measures a text box's text at. */
let measured = 0;

/** Just enough of an element for `measureTextBox` to draw into and measure. */
function fakeElement(): Record<string, unknown> {
  return {
    className: '',
    style: { cssText: '', setProperty: () => {} },
    dataset: {},
    get offsetHeight() {
      return measured;
    },
    get ownerDocument() {
      return document;
    },
    append: () => {},
    remove: () => {},
    replaceChildren: () => {},
  };
}

// The controller expects a browser; give it just enough of one.
beforeAll(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('document', {
    documentElement: { dataset: {} },
    body: { append: () => {} },
    addEventListener: () => {},
    removeEventListener: () => {},
    querySelector: () => null,
    createElement: fakeElement,
    createTextNode: () => ({}),
  });
});

async function setUp() {
  const { AppController } = await import('../src/app/controller.ts');
  const { buildCommands } = await import('../src/app/commands.ts');
  const app: Controller = new AppController();
  return { app, catalog: buildCommands(app) };
}

const textBox = (app: Controller, name: string) => findObject(app.sheet.objects, name) as TextBoxObject;

/** A text box called Note holding `text`, selected. */
function addNote(app: Controller, text: string): void {
  const { command } = TextBoxEditCommands.insert(app.session.workbook.peek(), app.sheetName, {
    name: 'Note',
    box: textBoxOf(text),
  });
  app.run(command, []);
  app.objects.select(['Note']);
}

describe('text boxes in the app', () => {
  it('Insert ▸ Text Box from the keyboard puts the default box at the active cell and edits it', async () => {
    const { app, catalog } = await setUp();
    app.selection.select(2, 3);
    catalog.run('insert.textBox');
    const box = textBox(app, 'Text Box 1');
    expect(box.frame).toMatchObject({ row: 2, column: 3, width: 192, height: 96 });
    expect(app.textBoxes.editing.value?.name).toBe('Text Box 1');
    expect(app.objects.selected.value).toEqual(['Text Box 1']);
    // Esc keeps it selected; an edit that changed nothing records nothing, so one undo removes the box.
    app.textBoxes.end('escape');
    expect(app.textBoxes.editing.value).toBeNull();
    expect(app.objects.selected.value).toEqual(['Text Box 1']);
    app.session.undo();
    expect(app.sheet.objects).toEqual([]);
    expect(app.session.canUndo.value).toBe(false);
  });

  it('while editing, the text commands act inside the box, Undo undoes there, and the edit is one step', async () => {
    const { app, catalog } = await setUp();
    addNote(app, '');
    catalog.run('object.editText');
    const editor = app.textBoxes.editor!;
    expect(catalog.isEnabled(catalog.get('format.bold')!)).toBe(true);
    catalog.run('format.bold');
    expect(app.textBoxes.editing.value).not.toBeNull();
    expect(editor.box.paragraphs[0]!.runs[0]!.format.bold).toBe(true);
    expect(app.activeStyle.font.bold).toBe(true);
    catalog.run('format.bullets');
    expect(editor.box.paragraphs[0]!.bullet).toBe(true);
    catalog.run('edit.undo');
    expect(editor.box.paragraphs[0]!.bullet).toBe(false);
    // Nothing reaches the sheet until the edit ends.
    expect(textBox(app, 'Note').box.paragraphs[0]!.runs[0]!.format.bold).toBeUndefined();
    app.textBoxes.end('away');
    expect(textBox(app, 'Note').box.paragraphs[0]!.runs[0]!.format.bold).toBe(true);
    expect(app.session.lastAction.value).toBe('Edited text');
    app.session.undo();
    expect(textBox(app, 'Note').box.paragraphs[0]!.runs[0]!.format.bold).toBeUndefined();
    expect(app.sheet.objects).toHaveLength(1);
  });

  it('a command that isn’t about the text ends the edit first', async () => {
    const { app } = await setUp();
    addNote(app, 'Hi');
    app.textBoxes.edit('Note', { kind: 'end' });
    app.textBoxes.beforeCommand('format.italic');
    expect(app.textBoxes.editing.value).not.toBeNull();
    app.textBoxes.beforeCommand('file.save');
    expect(app.textBoxes.editing.value).toBeNull();
    expect(app.objects.selected.value).toEqual(['Note']);
  });

  it('formatting a selected box changes all its text and grows it to fit, in one undo step', async () => {
    const { app, catalog } = await setUp();
    addNote(app, 'Hello\nworld');
    measured = 200;
    catalog.run('format.bold');
    catalog.run('format.alignCenter');
    const note = textBox(app, 'Note');
    expect(note.box.paragraphs.every((p) => p.runs.every((r) => r.format.bold))).toBe(true);
    expect(note.box.paragraphs.map((p) => p.align)).toEqual(['center', 'center']);
    expect(note.frame.height).toBe(218);
    app.session.undo();
    expect(textBox(app, 'Note').box.paragraphs.map((p) => p.align)).toEqual(['left', 'left']);
    app.session.undo();
    expect(textBox(app, 'Note').box.paragraphs[0]!.runs[0]!.format.bold).toBeUndefined();
    expect(textBox(app, 'Note').frame.height).toBe(96);
    measured = 0;
  });

  it('the Name Box leaves a selected box for the cells, even going to the cell it was selected from', async () => {
    // Found by random use (random-ui.spec.ts, FUZZ_SEED=1 and 13): the box stayed selected, or was selected again
    // on the way back to that cell, and the Name Box and the formula bar showed the box instead of the cell.
    const { app } = await setUp();
    addNote(app, 'x');
    expect(app.objects.selected.value).toEqual(['Note']);
    expect(app.goTo('A1')).toBe(true);
    expect(app.objects.selected.value).toEqual([]);
    app.objects.select(['Note']);
    expect(app.goTo('B2')).toBe(true);
    expect(app.goTo('A1')).toBe(true);
    expect(app.objects.selected.value).toEqual([]);
  });

  it('cells moved away by anything end the pick, so coming back to them selects no object', async () => {
    const { app } = await setUp();
    addNote(app, 'x');
    const from = app.selection.active.peek();
    // A command moves the cell cursor without going through the grid or the Name Box.
    app.selection.select(from.row + 3, from.column + 1);
    expect(app.objects.selected.value).toEqual([]);
    app.selection.select(from.row, from.column);
    expect(app.objects.selected.value).toEqual([]);
  });

  it('the Text Box commands wait for a text box', async () => {
    const { app, catalog } = await setUp();
    const enabled = (id: string) => catalog.isEnabled(catalog.get(id)!);
    expect(enabled('object.formatTextBox')).toBe(false);
    expect(enabled('format.bullets')).toBe(false);
    addNote(app, 'x');
    expect(enabled('object.formatTextBox')).toBe(true);
    expect(enabled('object.editText')).toBe(true);
    expect(enabled('format.bullets')).toBe(true);
    // A setting that only means something for cells stays off.
    expect(enabled('format.merge')).toBe(false);
  });
});
