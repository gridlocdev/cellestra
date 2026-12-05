import type { ChartDefinition } from '@cellestra/charts';
import {
  copyObject,
  findObject,
  nextObjectName,
  normalizeFrame,
  objectNameBase,
  type ObjectFrame,
  type SheetObject,
  type TextBoxObject,
} from '../model/sheetObject.ts';
import { textBoxProblem, type TextBox } from '../model/textBox.ts';
import type { Workbook } from '../model/workbook.ts';
import {
  ActionCommand,
  type EditCommand,
  EditRefusedError,
  EditResult,
  requireSheet,
} from './editCommand.ts';

/** Where the order commands send objects (PRD §8.21). */
export type ObjectOrder = 'front' | 'forward' | 'backward' | 'back';

/** How far Duplicate and Paste move a copy right and down, in px. */
export const DUPLICATE_OFFSET = 16;

/**
 * One change to a sheet's object list as one undo step. Objects are immutable and the list is
 * replaced whole, so the step keeps the list before it (shared objects, never copies) to undo.
 */
function changeObjects(
  sheet: string,
  label: string,
  change: (objects: readonly SheetObject[]) => readonly SheetObject[],
): EditCommand {
  let before: readonly SheetObject[] | null = null;
  return new ActionCommand(
    label,
    (wb) => {
      const target = requireSheet(wb, sheet);
      before = target.objects;
      target.objects = change(before);
      return EditResult.none;
    },
    (wb) => {
      if (before) requireSheet(wb, sheet).objects = before;
      return EditResult.none;
    },
  );
}

function requireObject(objects: readonly SheetObject[], name: string): SheetObject {
  const found = findObject(objects, name);
  if (!found) throw new EditRefusedError(`There is no object called ${name} on this sheet.`);
  return found;
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * The edits to objects on a sheet (PRD §8.21), by sheet and object name. Each is one undo step and
 * changes only the objects it names; one naming an object that isn't there is refused.
 */
export const ObjectEditCommands = {
  /** Put `object` in front of the others. A name already on the sheet is refused. */
  add(sheet: string, object: SheetObject, label = 'Insert Object'): EditCommand {
    return changeObjects(sheet, label, (objects) => {
      if (object.name.trim() === '') throw new EditRefusedError('An object needs a name.');
      if (findObject(objects, object.name))
        throw new EditRefusedError(`There is already an object called ${object.name} on this sheet.`);
      return [...objects, { ...object, frame: normalizeFrame(object.frame) }];
    });
  },

  remove(sheet: string, names: readonly string[]): EditCommand {
    return changeObjects(sheet, names.length === 1 ? 'Delete Object' : 'Delete Objects', (objects) => {
      for (const name of names) requireObject(objects, name);
      return objects.filter((o) => !names.some((n) => sameName(n, o.name)));
    });
  },

  /** Move or resize: each named object takes its new frame (kept within the rules). */
  setFrames(sheet: string, frames: ReadonlyMap<string, ObjectFrame>, label = 'Move Object'): EditCommand {
    return changeObjects(sheet, label, (objects) => {
      for (const name of frames.keys()) requireObject(objects, name);
      return objects.map((o) => {
        const entry = [...frames].find(([n]) => sameName(n, o.name));
        return entry ? { ...o, frame: normalizeFrame(entry[1]) } : o;
      });
    });
  },

  /**
   * Bring to Front, Bring Forward, Send Backward, Send to Back. Forward and backward move each
   * named object one place past the nearest object not named; the named ones keep their own order.
   */
  reorder(sheet: string, names: readonly string[], order: ObjectOrder): EditCommand {
    const labels: Record<ObjectOrder, string> = {
      front: 'Bring to Front',
      forward: 'Bring Forward',
      backward: 'Send Backward',
      back: 'Send to Back',
    };
    return changeObjects(sheet, labels[order], (objects) => {
      for (const name of names) requireObject(objects, name);
      const named = (o: SheetObject): boolean => names.some((n) => sameName(n, o.name));
      const moving = objects.filter(named);
      const rest = objects.filter((o) => !named(o));
      if (order === 'front') return [...rest, ...moving];
      if (order === 'back') return [...moving, ...rest];
      const list = [...objects];
      // Walk from the side the objects move towards, so a run of named objects moves together.
      const forward = order === 'forward';
      for (let k = 0; k < list.length; k++) {
        const i = forward ? list.length - 1 - k : k;
        if (!named(list[i]!)) continue;
        const j = forward ? i + 1 : i - 1;
        if (j < 0 || j >= list.length || named(list[j]!)) continue;
        [list[i], list[j]] = [list[j]!, list[i]!];
      }
      return list;
    });
  },

  /**
   * Copies of the named objects, `offset` px right and down, in front of everything, with fresh
   * names. Returns the command and the copies' names, in the order given.
   */
  duplicate(
    workbook: Workbook,
    sheet: string,
    names: readonly string[],
    offset = DUPLICATE_OFFSET,
  ): { command: EditCommand; names: string[] } {
    const objects = requireSheet(workbook, sheet).objects;
    const sources = names.map((n) => requireObject(objects, n));
    const taken = [...objects];
    const copies: SheetObject[] = [];
    for (const source of sources) {
      const name = nextObjectName(taken, objectNameBase(source));
      const f = source.frame;
      const copy = copyObject(source, name, normalizeFrame({ ...f, x: f.x + offset, y: f.y + offset }));
      taken.push(copy);
      copies.push(copy);
    }
    const command = changeObjects(
      sheet,
      names.length === 1 ? 'Duplicate Object' : 'Duplicate Objects',
      (list) => {
        for (const copy of copies)
          if (findObject(list, copy.name))
            throw new EditRefusedError(`There is already an object called ${copy.name} on this sheet.`);
        return [...list, ...copies];
      },
    );
    return { command, names: copies.map((c) => c.name) };
  },

  rename(sheet: string, name: string, next: string): EditCommand {
    return changeObjects(sheet, 'Rename Object', (objects) => {
      const object = requireObject(objects, name);
      const trimmed = next.trim();
      if (trimmed === '') throw new EditRefusedError('An object needs a name.');
      const clash = findObject(objects, trimmed);
      if (clash && clash !== object)
        throw new EditRefusedError(`There is already an object called ${trimmed} on this sheet.`);
      return objects.map((o) => (o === object ? { ...o, name: trimmed } : o));
    });
  },

  /** Replace a floating chart's definition. */
  setChart(sheet: string, name: string, chart: ChartDefinition): EditCommand {
    return changeObjects(sheet, 'Edit Chart', (objects) => {
      const object = requireObject(objects, name);
      if (object.kind !== 'chart') throw new EditRefusedError(`${object.name} is not a chart.`);
      return objects.map((o) => (o === object ? { ...object, chart } : o));
    });
  },

  /**
   * Replace a text box's content and look (PRD §8.22). The step keeps only the box before and after,
   * not the list. Given the box it already holds, it changes nothing and keeps nothing (the list
   * stays the same array), so a caller can tell an edit that changed nothing. A box that breaks the
   * model's rules is refused.
   */
  setTextBox(sheet: string, name: string, box: TextBox, label = 'Edit Text'): EditCommand {
    let swap: { readonly before: TextBoxObject; readonly after: TextBoxObject } | null = null;
    const replace = (wb: Workbook, from: SheetObject, to: SheetObject): void => {
      const target = requireSheet(wb, sheet);
      target.objects = target.objects.map((o) => (o === from ? to : o));
    };
    return new ActionCommand(
      label,
      (wb) => {
        swap = null;
        const object = requireObject(requireSheet(wb, sheet).objects, name);
        if (object.kind !== 'textBox') throw new EditRefusedError(`${object.name} is not a text box.`);
        if (object.box === box) return EditResult.none;
        const problem = textBoxProblem(box);
        if (problem) throw new EditRefusedError(`That text box can't be saved: ${problem}.`);
        swap = { before: object, after: { ...object, box } };
        replace(wb, swap.before, swap.after);
        return EditResult.none;
      },
      (wb) => {
        if (swap) replace(wb, swap.after, swap.before);
        return EditResult.none;
      },
    );
  },
} as const;
