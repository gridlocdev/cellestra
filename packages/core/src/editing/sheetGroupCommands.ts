import type { NamedRange } from '../model/namedRange.ts';
import { SheetGroup, sheetGroupProblem, type SheetGroupRun } from '../model/sheetGroup.ts';
import type { Workbook } from '../model/workbook.ts';
import type { Worksheet } from '../model/worksheet.ts';
import type { ArgbColor } from '../styling/color.ts';
import { captureFormulas, restoreFormulas } from './deleteSheetCommand.ts';
import {
  EditRefusedError,
  EditResult,
  requireSheet,
  type ChangedCell,
  type EditCommand,
} from './editCommand.ts';
import { reorderSheets } from './moveSheet.ts';

/** Where the sheets end up and which group each is in. */
interface Arrangement {
  readonly order: readonly Worksheet[];
  readonly groups: ReadonlyMap<Worksheet, SheetGroup | null>;
}

interface Before {
  readonly order: readonly Worksheet[];
  readonly groups: ReadonlyMap<Worksheet, SheetGroup | null>;
  readonly formulas: [ChangedCell, string][];
  readonly names: readonly NamedRange[];
}

const sameOrder = (a: readonly Worksheet[], b: readonly Worksheet[]): boolean =>
  a.length === b.length && a.every((s, i) => s === b[i]);

/**
 * One change to the sheet groups (PRD §8.20), as one undoable edit: a new sheet order and group per
 * sheet, planned from the workbook when first applied. A new order rewrites 3D ranges as a sheet
 * move does; undo puts the order, the groups and every formula and name back exactly.
 */
class ArrangeSheetsCommand implements EditCommand {
  #before: Before | null = null;
  #after: Arrangement | null = null;

  readonly label: string;
  readonly #plan: (workbook: Workbook) => Arrangement;

  constructor(label: string, plan: (workbook: Workbook) => Arrangement) {
    this.label = label;
    this.#plan = plan;
  }

  apply(workbook: Workbook): EditResult {
    const target = this.#after ?? this.#planned(workbook);
    const sheets = workbook.worksheets;
    const moves = !sameOrder(sheets, target.order);
    this.#before = {
      order: [...sheets],
      groups: new Map(sheets.map((s) => [s, s.group])),
      formulas: moves ? captureFormulas(workbook, null) : [],
      names: workbook.namedRanges,
    };
    for (const s of sheets) s.group = target.groups.get(s) ?? null;
    if (moves) reorderSheets(workbook, target.order);
    const problem = sheetGroupProblem(workbook);
    if (problem) throw new Error(`${this.label} broke the sheet groups: ${problem}`);
    this.#after = target;
    return moves ? EditResult.structuralChange : EditResult.none;
  }

  /** The plan, its order copied: a plan may hand back the workbook's own list, which later edits change. */
  #planned(workbook: Workbook): Arrangement {
    const plan = this.#plan(workbook);
    return { order: [...plan.order], groups: plan.groups };
  }

  undo(workbook: Workbook): EditResult {
    const before = this.#before;
    if (!before) return EditResult.none;
    const moves = !sameOrder(workbook.worksheets, before.order);
    if (moves) workbook.setSheetOrder(before.order);
    for (const [s, group] of before.groups) s.group = group;
    if (moves) {
      restoreFormulas(workbook, before.formulas);
      workbook.replaceNamedRanges(before.names);
    }
    return moves ? EditResult.structuralChange : EditResult.none;
  }
}

/** The groups as they are, for a plan to change. */
const groupsOf = (workbook: Workbook): Map<Worksheet, SheetGroup | null> =>
  new Map(workbook.worksheets.map((s) => [s, s.group]));

function requireGroup(workbook: Workbook, name: string): SheetGroupRun {
  const run = workbook.findSheetGroup(name);
  if (!run) throw new EditRefusedError(`There is no group named '${name}'.`);
  return run;
}

/** A name for a new or renamed group: trimmed, valid and not taken by another group. */
function groupName(workbook: Workbook, name: string, except: SheetGroup | null): string {
  const trimmed = name.trim();
  const problem = SheetGroup.nameError(trimmed);
  if (problem) throw new EditRefusedError(problem);
  const taken = workbook.findSheetGroup(trimmed);
  if (taken && taken.group !== except)
    throw new EditRefusedError(`A group named '${taken.group.name}' already exists.`);
  return trimmed;
}

/**
 * The order with `moving` taken out and put back in before `before` (or at the end for null). When
 * `before` is itself moving, the sheets go before the first sheet after it that isn't.
 */
function placed(
  order: readonly Worksheet[],
  moving: readonly Worksheet[],
  before: Worksheet | null,
): Worksheet[] {
  const rest = order.filter((s) => !moving.includes(s));
  const anchor = before === null ? null : order.slice(order.indexOf(before)).find((s) => !moving.includes(s));
  const at = anchor === undefined || anchor === null ? rest.length : rest.indexOf(anchor);
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

/** The sheet just after a run, or null when the run ends the workbook. */
const after = (workbook: Workbook, run: SheetGroupRun): Worksheet | null =>
  workbook.worksheets[run.last + 1] ?? null;

/** The sheet group edits (PRD §8.20). Each refuses, changing nothing, when the rules wouldn't hold. */
export const SheetGroupCommands = {
  /** Gather the sheets from `first` to `last` (either order), none of them grouped, into a new group. */
  group(name: string, color: ArgbColor | null, first: string, last: string): EditCommand {
    return new ArrangeSheetsCommand('Group Sheets', (wb) => {
      const run = wb.sheetsBetween(first, last);
      if (!run) throw new EditRefusedError(`Sheet '${wb.findSheet(first) ? last : first}' not found.`);
      const grouped = run.find((s) => s.group !== null);
      if (grouped)
        throw new EditRefusedError(`'${grouped.name}' is already in group '${grouped.group!.name}'.`);
      const group = new SheetGroup(
        groupName(wb, name, null),
        color === null ? null : (color | 0xff000000) >>> 0,
      );
      const groups = groupsOf(wb);
      for (const s of run) groups.set(s, group);
      return { order: wb.worksheets, groups };
    });
  },

  /** Take a group away; its sheets stay where they are. */
  ungroup(name: string): EditCommand {
    return new ArrangeSheetsCommand('Ungroup', (wb) => {
      const run = requireGroup(wb, name);
      const groups = groupsOf(wb);
      for (const s of run.sheets) groups.set(s, null);
      return { order: wb.worksheets, groups };
    });
  },

  /** Rename a group or change its colour. */
  edit(name: string, newName: string, color: ArgbColor | null): EditCommand {
    return new ArrangeSheetsCommand('Edit Group', (wb) => {
      const run = requireGroup(wb, name);
      const group = new SheetGroup(
        groupName(wb, newName, run.group),
        color === null ? null : (color | 0xff000000) >>> 0,
      );
      const groups = groupsOf(wb);
      for (const s of run.sheets) groups.set(s, group);
      return { order: wb.worksheets, groups };
    });
  },

  /** Move an ungrouped sheet to the end of a group's run, joining the group. */
  addSheet(sheetName: string, name: string): EditCommand {
    return new ArrangeSheetsCommand('Add to Group', (wb) => {
      const sheet = requireSheet(wb, sheetName);
      const run = requireGroup(wb, name);
      if (sheet.group === run.group)
        throw new EditRefusedError(`'${sheet.name}' is already in group '${run.group.name}'.`);
      if (sheet.group) throw new EditRefusedError(`'${sheet.name}' is in group '${sheet.group.name}'.`);
      const groups = groupsOf(wb);
      groups.set(sheet, run.group);
      return { order: placed(wb.worksheets, [sheet], after(wb, run)), groups };
    });
  },

  /** Take a sheet out of its group, moving it to just after the rest of the run so the run stays whole. */
  removeSheet(sheetName: string): EditCommand {
    return new ArrangeSheetsCommand('Remove from Group', (wb) => {
      const sheet = requireSheet(wb, sheetName);
      if (!sheet.group) throw new EditRefusedError(`'${sheet.name}' is not in a group.`);
      const run = requireGroup(wb, sheet.group.name);
      const groups = groupsOf(wb);
      groups.set(sheet, null);
      return { order: placed(wb.worksheets, [sheet], after(wb, run)), groups };
    });
  },

  /** Move a grouped sheet to `position` (0-based) within its group's run. */
  moveInGroup(sheetName: string, position: number): EditCommand {
    return new ArrangeSheetsCommand('Move Sheet', (wb) => {
      const sheet = requireSheet(wb, sheetName);
      if (!sheet.group) throw new EditRefusedError(`'${sheet.name}' is not in a group.`);
      const run = requireGroup(wb, sheet.group.name);
      const others = run.sheets.filter((s) => s !== sheet);
      const at = Math.min(Math.max(position, 0), others.length);
      const reordered = [...others.slice(0, at), sheet, ...others.slice(at)];
      const order = [...wb.worksheets];
      order.splice(run.first, reordered.length, ...reordered);
      return { order, groups: groupsOf(wb) };
    });
  },

  /**
   * Move a sheet to just before the sheet `before` (null: to the end), out of any group it was in. The
   * place must keep every run whole: `before` is ungrouped or starts a run, once the sheet has left.
   * A plain tab dragged along the strip, or a list row dragged out onto it.
   */
  placeSheet(sheetName: string, before: string | null): EditCommand {
    return new ArrangeSheetsCommand('Move Sheet', (wb) => {
      const sheet = requireSheet(wb, sheetName);
      const target = before === null ? null : requireSheet(wb, before);
      const order = placed(wb.worksheets, [sheet], target);
      const next = order[order.indexOf(sheet) + 1];
      const prev = order[order.indexOf(sheet) - 1];
      if (next?.group && next.group !== sheet.group && prev?.group === next.group)
        throw new EditRefusedError(`A sheet can't go inside group '${next.group.name}'.`);
      if (sheet.group && next?.group === sheet.group && prev?.group === sheet.group)
        throw new EditRefusedError(`Use Move Up or Move Down to move a sheet within its group.`);
      const groups = groupsOf(wb);
      groups.set(sheet, null);
      return { order, groups };
    });
  },

  /**
   * Move a whole group's run to just before the sheet `before` (null: to the end). `before` must
   * start a run or be ungrouped, so no other group is split.
   */
  moveGroup(name: string, before: string | null): EditCommand {
    return new ArrangeSheetsCommand('Move Group', (wb) => {
      const run = requireGroup(wb, name);
      const target = before === null ? null : requireSheet(wb, before);
      if (target && target.group === run.group) return { order: wb.worksheets, groups: groupsOf(wb) };
      if (target?.group && wb.findSheetGroup(target.group.name)!.sheets[0] !== target)
        throw new EditRefusedError(`A group can't go inside group '${target.group.name}'.`);
      return { order: placed(wb.worksheets, run.sheets, target), groups: groupsOf(wb) };
    });
  },
};
