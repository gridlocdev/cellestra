/**
 * Random runs over objects on a sheet (PRD §8.18, §8.21, §8.22): charts and text boxes inserted, typed into,
 * formatted, moved, resized, layered, duplicated, renamed and removed, mixed with typing into cells, row and
 * column inserts and deletes, undo and redo. After each step the objects keep their rules and the saved file
 * reads back with the same objects; at the end, undoing every step gives back the start. `just soak` runs
 * many more seeds.
 */
import { ChartTypes, cloneChart, type ChartType } from '@cellestra/charts';
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  CellRange,
  ChartEditCommands,
  EditCommands,
  EditHistory,
  EditRefusedError,
  ObjectEditCommands,
  objectsProblem,
  readOdsWithPackage,
  RecalculationEngine,
  StructuralEditCommand,
  TextBoxEditCommands,
  TextBoxEdits,
  textBoxOf,
  wholeBox,
  Workbook,
  writeOds,
  type EditCommand,
  type OdsPackage,
  type OdsReadResult,
  type ObjectFrame,
  type ObjectOrder,
  type RunToggle,
  type SheetObject,
  type TextBox,
  type TextPosition,
  type TextRange,
  type Worksheet,
} from '../src/index.ts';
import { RANDOM_TIMEOUT, runRandomOps, type Op, type Random } from './support/randomOps.ts';

const LOCALE = 'en-US';
const LIBREOFFICE = new Uint8Array(
  readFileSync(new URL('./serialization/fixtures/libreoffice-objects.ods', import.meta.url)),
);
const ROWS = 10;
const COLUMNS = 6;
const ORDERS: readonly ObjectOrder[] = ['front', 'forward', 'backward', 'back'];
const TOGGLES: readonly RunToggle[] = ['bold', 'italic', 'underline', 'strikethrough'];
/** Fonts, sizes and colours a user or a file might give, some outside the rules. */
const FONTS = ['Arial', 'Liberation Serif', 'DejaVu Sans Mono', ' Comic  Sans ', 'Noto Sans CJK JP'];
const SIZES = [6, 8.5, 11, 13.3, 72, 400, 1000, 2];
const COLORS = ['#ff0000', '#00AA00', '#3355ff', 'red'];
const PAINTS = ['theme', 'none', '#ffeeaa', '#000000'] as const;
const CHART_TYPES: readonly ChartType[] = ChartTypes.all;

interface State {
  workbook: Workbook;
  /** The file's package, kept between saves the way the app keeps it: its styles.xml and other parts. */
  pkg: OdsPackage | null;
  history: EditHistory;
  engine: RecalculationEngine;
  /** The objects at the start, or at the last reload: where undoing every step goes back to. */
  start: string;
  steps: number;
}

/** What has to survive a save: each object's kind, name, frame (rounded), chart type and text box content. */
function describeObject(o: SheetObject): unknown {
  // The anchor; the offset and size are compared apart, within the file's rounding.
  const frame = [o.frame.row, o.frame.column];
  if (o.kind === 'chart') {
    // A blank title shows as none (chartScene), and the file keeps none.
    const title = o.chart.title.trim() === '' ? '' : o.chart.title;
    return { kind: o.kind, name: o.name, frame, type: o.chart.type, title };
  }
  if (o.kind === 'kept') return { kind: o.kind, name: o.name, frame, kept: o.kept };
  const { box } = o;
  return {
    kind: o.kind,
    name: o.name,
    frame,
    fill: box.fill,
    border: box.border,
    verticalAlign: box.verticalAlign,
    paragraphs: box.paragraphs.map((p) => ({ align: p.align, bullet: p.bullet, runs: p.runs })),
  };
}

function objectsOf(workbook: Workbook): unknown {
  return workbook.worksheets.map((ws) => ({ sheet: ws.name, objects: ws.objects.map(describeObject) }));
}

/** The parts of a saved file that hold objects and their styles, without the zip's dates. */
function savedXml(bytes: Uint8Array): string {
  const parts = unzipSync(bytes, { filter: (f) => f.name === 'content.xml' || f.name === 'styles.xml' });
  return (
    Object.keys(parts)
      .sort()
      // An empty element is the same either way it is written.
      .map((name) => {
        const xml = strFromU8(parts[name]!).replace(/<([\w:-]+)><\/\1>/g, '<$1/>');
        return `${name}\n${xml.replaceAll('><', '>\n<')}`;
      })
      .join('\n')
  );
}

/** Each object's offset and size in px. */
function framesOf(workbook: Workbook): number[] {
  return workbook.worksheets.flatMap((ws) =>
    ws.objects.flatMap((o) => [o.frame.x, o.frame.y, o.frame.width, o.frame.height]),
  );
}

/** The objects exactly, frames and all: what undo has to give back. */
const snapshot = (workbook: Workbook): string => JSON.stringify([objectsOf(workbook), framesOf(workbook)]);

/** Whether `read` has the objects of `workbook`, offsets and sizes within the 0.001 cm a file keeps (0.04 px). */
function expectSameObjects(read: Workbook, workbook: Workbook): void {
  expect(objectsOf(read), 'the saved file reads back with the same objects').toEqual(objectsOf(workbook));
  const want = framesOf(workbook);
  const got = framesOf(read);
  for (const [i, value] of want.entries())
    expect(
      Math.abs(got[i]! - value),
      `offset or size ${i % 4} of object ${Math.floor(i / 4)} reads back`,
    ).toBeLessThan(0.05);
}

function adopt(s: State, workbook: Workbook, pkg: OdsPackage | null): void {
  s.workbook = workbook;
  s.pkg = pkg;
  s.engine = new RecalculationEngine(workbook);
  s.engine.rebuildGraph();
  s.engine.recalculateAll();
  s.history = new EditHistory(workbook);
  s.start = snapshot(workbook);
  s.steps = 0;
}

function run(s: State, command: EditCommand): string {
  try {
    s.engine.apply(s.history.execute(command));
  } catch (e) {
    if (e instanceof EditRefusedError) return `refused: ${e.message}`;
    throw e;
  }
  s.steps = Math.min(s.steps + 1, EditHistory.maxDepth);
  return command.label;
}

/** Run a command a factory may refuse to build (Duplicate of a missing object). */
function build(s: State, make: () => EditCommand): string {
  try {
    return run(s, make());
  } catch (e) {
    if (e instanceof EditRefusedError) return `refused: ${e.message}`;
    throw e;
  }
}

const sheet = (s: State, r: Random): Worksheet => r.pick(s.workbook.worksheets);
const withObjects = (s: State): Worksheet[] => s.workbook.worksheets.filter((w) => w.objects.length > 0);
function withTextBoxes(s: State): Worksheet[] {
  return s.workbook.worksheets.filter((w) => w.objects.some((o) => o.kind === 'textBox'));
}

function range(r: Random): CellRange {
  const top = r.int(ROWS);
  const left = r.int(COLUMNS);
  return CellRange.fromBounds(top, left, top + r.int(4), left + r.int(3));
}

function objectFrame(r: Random): ObjectFrame {
  return {
    row: r.int(ROWS),
    column: r.int(COLUMNS),
    x: r.chance(0.1) ? -r.int(50) : r.chance(0.3) ? r.int(80) + r.int(1000) / 1000 : r.int(80),
    y: r.int(30),
    width: r.chance(0.05) ? 0 : 1 + r.int(500),
    height: r.chance(0.05) ? Number.NaN : 1 + r.int(300),
  };
}

/** Some of a sheet's object names, now and then in another case or one that isn't there. */
function objectNames(ws: Worksheet, r: Random): string[] {
  const names = ws.objects
    .filter(() => r.chance(0.5))
    .map((o) => (r.chance(0.2) ? o.name.toUpperCase() : o.name));
  if (names.length === 0 || r.chance(0.05)) names.push(r.chance(0.3) ? 'Missing' : r.pick(ws.objects).name);
  return names;
}

/** A caret position. Like the editor's caret, never between the halves of a character (an emoji, 𝄞). */
function position(box: TextBox, r: Random): TextPosition {
  const paragraph = r.int(box.paragraphs.length);
  const text = box.paragraphs[paragraph]!.runs.map((run) => run.text).join('');
  let offset = r.int(text.length + 1);
  if (/[\udc00-\udfff]/.test(text[offset] ?? '') && /[\ud800-\udbff]/.test(text[offset - 1] ?? '')) offset--;
  return { paragraph, offset };
}

/** A range in the box: the whole box (a selected box, not being edited), a caret or a selection. */
function textRange(box: TextBox, r: Random): TextRange {
  if (r.chance(0.25)) return wholeBox(box);
  const a = position(box, r);
  const b = r.chance(0.4) ? a : position(box, r);
  const before = a.paragraph < b.paragraph || (a.paragraph === b.paragraph && a.offset <= b.offset);
  return before ? { start: a, end: b } : { start: b, end: a };
}

/** One edit a person makes to a box: typing, Enter, Shift+Enter, deleting, pasting, formatting. */
function editBox(box: TextBox, r: Random): [TextBox, string] {
  const at = textRange(box, r);
  switch (r.int(12)) {
    case 0:
    case 1:
    case 2: {
      const text = r.text(8);
      return [TextBoxEdits.insertText(box, at, text).box, `type ${JSON.stringify(text)}`];
    }
    case 3:
      return [TextBoxEdits.splitParagraph(box, at).box, 'Enter'];
    case 4:
      return [TextBoxEdits.insertText(box, at, '\n').box, 'Shift+Enter'];
    case 5:
      return r.chance(0.5)
        ? [TextBoxEdits.deleteBackward(box, at).box, 'Backspace']
        : [TextBoxEdits.deleteForward(box, at).box, 'Delete'];
    case 6: {
      const text = r.text(20);
      return [TextBoxEdits.insertParagraphs(box, at, TextBoxEdits.linesOfText(text)).box, 'paste'];
    }
    case 7: {
      const key = r.pick(TOGGLES);
      return [TextBoxEdits.toggleFormat(box, at, key), key];
    }
    case 8: {
      const patch = r.pick([
        { font: r.chance(0.2) ? null : r.pick(FONTS) },
        { size: r.chance(0.2) ? null : r.pick(SIZES) },
        { color: r.chance(0.2) ? null : r.pick(COLORS) },
      ]);
      return [TextBoxEdits.setFormat(box, at, patch), JSON.stringify(patch)];
    }
    case 9: {
      const align = r.pick(['left', 'center', 'right'] as const);
      return [TextBoxEdits.setAlign(box, at, align), align];
    }
    case 10:
      return [TextBoxEdits.toggleBullets(box, at), 'bullets'];
    default: {
      const style = {
        fill: r.pick(PAINTS),
        border: r.pick(PAINTS),
        verticalAlign: r.pick(['top', 'middle', 'bottom'] as const),
      };
      return [TextBoxEdits.setBoxStyle(box, style), JSON.stringify(style)];
    }
  }
}

const ops: Op<State>[] = [
  {
    name: 'type',
    weight: 3,
    run: (s, r) => {
      const ws = sheet(s, r);
      const text = r.chance(0.6) ? String(r.int(100)) : r.chance(0.5) ? r.text(6) : '=A1*2';
      return run(s, EditCommands.setInput(ws.name, r.int(ROWS), r.int(COLUMNS), text, LOCALE, s.workbook));
    },
  },
  {
    name: 'insertOrDelete',
    weight: 2,
    run: (s, r) =>
      run(
        s,
        new StructuralEditCommand(
          sheet(s, r).name,
          r.chance(0.5) ? 'row' : 'column',
          r.chance(0.5) ? 'insert' : 'delete',
          r.int(ROWS),
          1 + r.int(2),
        ),
      ),
  },
  {
    name: 'insertChart',
    weight: 2,
    when: (s) => s.workbook.worksheets.every((w) => w.objects.length < 12),
    run: (s, r) => {
      const ws = sheet(s, r);
      const options = r.chance(0.2)
        ? { frame: objectFrame(r) }
        : r.chance(0.3)
          ? { size: { width: 120 + r.int(400), height: 80 + r.int(300) } }
          : {};
      return build(s, () => ChartEditCommands.insert(s.workbook, ws.name, range(r), options).command);
    },
  },
  {
    name: 'insertTextBox',
    weight: 2,
    when: (s) => s.workbook.worksheets.every((w) => w.objects.length < 12),
    run: (s, r) => {
      const ws = sheet(s, r);
      const box = r.chance(0.5) ? textBoxOf(r.text(16)) : undefined;
      const options = r.chance(0.5)
        ? { frame: objectFrame(r), box }
        : { cell: { row: r.int(ROWS), column: r.int(COLUMNS) }, box };
      return build(s, () => TextBoxEditCommands.insert(s.workbook, ws.name, options).command);
    },
  },
  {
    name: 'editText',
    weight: 5,
    when: (s) => withTextBoxes(s).length > 0,
    run: (s, r) => {
      const ws = r.pick(withTextBoxes(s));
      const object = r.pick(ws.objects.filter((o) => o.kind === 'textBox'));
      // Typing makes several edits, and the app records them as one undo step.
      let box = object.box;
      const done: string[] = [];
      for (let i = 1 + r.int(3); i > 0; i--) {
        const [next, what] = editBox(box, r);
        box = next;
        done.push(what);
      }
      return `${run(s, TextBoxEditCommands.set(ws.name, object.name, box))} ${object.name}: ${done.join(', ')}`;
    },
  },
  {
    name: 'chartType',
    when: (s) => s.workbook.worksheets.some((w) => w.objects.some((o) => o.kind === 'chart')),
    run: (s, r) => {
      const ws = r.pick(s.workbook.worksheets.filter((w) => w.objects.some((o) => o.kind === 'chart')));
      const object = r.pick(ws.objects.filter((o) => o.kind === 'chart'));
      const chart = cloneChart(object.chart);
      chart.type = r.pick(CHART_TYPES);
      if (r.chance(0.3)) chart.title = r.text(10);
      return `${run(s, ChartEditCommands.setChart(ws.name, object.name, chart))} ${chart.type}`;
    },
  },
  {
    name: 'moveOrResize',
    weight: 3,
    when: (s) => withObjects(s).length > 0,
    run: (s, r) => {
      const ws = r.pick(withObjects(s));
      const frames = new Map(
        objectNames(ws, r).map((name) => {
          const current = ws.objects.find((o) => o.name.toLowerCase() === name.toLowerCase())?.frame;
          // An arrow nudge moves by 1 px (10 with Shift); a drag or a resize goes anywhere.
          const nudge = r.pick([-10, -1, 1, 10]);
          const frame =
            current && r.chance(0.4)
              ? r.chance(0.5)
                ? { ...current, x: current.x + nudge }
                : { ...current, y: current.y + nudge }
              : objectFrame(r);
          return [name, frame] as const;
        }),
      );
      return run(s, ObjectEditCommands.setFrames(ws.name, frames));
    },
  },
  {
    name: 'layer',
    when: (s) => withObjects(s).length > 0,
    run: (s, r) => {
      const ws = r.pick(withObjects(s));
      return run(s, ObjectEditCommands.reorder(ws.name, objectNames(ws, r), r.pick(ORDERS)));
    },
  },
  {
    name: 'duplicate',
    when: (s) => withObjects(s).some((w) => w.objects.length < 12),
    run: (s, r) => {
      const ws = r.pick(withObjects(s).filter((w) => w.objects.length < 12));
      return build(s, () => ObjectEditCommands.duplicate(s.workbook, ws.name, objectNames(ws, r)).command);
    },
  },
  {
    name: 'rename',
    weight: 0.5,
    when: (s) => withObjects(s).length > 0,
    run: (s, r) => {
      const ws = r.pick(withObjects(s));
      const next = r.chance(0.3) ? r.pick(ws.objects).name.toLowerCase() : r.text(10);
      return `${run(s, ObjectEditCommands.rename(ws.name, r.pick(ws.objects).name, next))} ${JSON.stringify(next)}`;
    },
  },
  {
    name: 'remove',
    when: (s) => withObjects(s).length > 0,
    run: (s, r) => {
      const ws = r.pick(withObjects(s));
      return run(s, ObjectEditCommands.remove(ws.name, objectNames(ws, r)));
    },
  },
  {
    name: 'undo',
    weight: 2,
    run: (s) => {
      if (!s.history.canUndo) return 'nothing';
      s.engine.apply(s.history.undo());
      s.steps--;
    },
  },
  {
    name: 'redo',
    run: (s) => {
      if (!s.history.canRedo) return 'nothing';
      s.engine.apply(s.history.redo());
      s.steps++;
    },
  },
  {
    name: 'saveAndOpen',
    weight: 0.3,
    run: (s) => {
      const { workbook, package: pkg }: OdsReadResult = readOdsWithPackage(writeOds(s.workbook, s.pkg));
      adopt(s, workbook, pkg);
    },
  },
];

function undoEverything(s: State): void {
  const before = snapshot(s.workbook);
  let undone = 0;
  while (s.history.canUndo) {
    s.engine.apply(s.history.undo());
    undone++;
  }
  if (undone === s.steps)
    expect(snapshot(s.workbook), 'undoing every step gives back the start').toBe(s.start);
  for (let i = 0; i < undone; i++) s.engine.apply(s.history.redo());
  expect(snapshot(s.workbook), 'redoing every step comes back').toBe(before);
}

describe('objects on a sheet', () => {
  it(
    'random object edits keep their rules, save and read back the same, and undo back to the start',
    async () => {
      await runRandomOps<State>({
        steps: 80,
        // Now and then a file LibreOffice saved, with a chart, a picture, a text frame and a rectangle with text,
        // which are written back as they were read until edited.
        setup: (r) => {
          const { workbook, package: pkg } = r.chance(0.3)
            ? readOdsWithPackage(LIBREOFFICE)
            : { workbook: Workbook.createNew(), package: null };
          workbook.addSheet('Sheet2');
          const s = { steps: 0 } as State;
          adopt(s, workbook, pkg);
          return s;
        },
        ops,
        check: (s) => {
          for (const ws of s.workbook.worksheets)
            expect(objectsProblem(ws.objects), `the objects on ${ws.name} keep their rules`).toBeNull();
          // Saved as the app saves: into the package the file was read with.
          const bytes = writeOds(s.workbook, s.pkg);
          const read = readOdsWithPackage(bytes);
          expectSameObjects(read.workbook, s.workbook);
          expect(
            savedXml(writeOds(read.workbook, read.package)),
            'the file read back saves the same again',
          ).toBe(savedXml(bytes));
        },
        finish: undoEverything,
      });
    },
    RANDOM_TIMEOUT,
  );
});
