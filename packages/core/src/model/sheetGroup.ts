import type { ArgbColor } from '../styling/color.ts';
import type { Workbook } from './workbook.ts';
import type { Worksheet } from './worksheet.ts';

/**
 * A named group of adjacent sheets (PRD §8.20), shown in the tab strip as one group tab. Each sheet
 * of the group points at the same object (`Worksheet.group`), so the run is the sheets that do, and
 * inserting, duplicating, deleting and restoring a sheet carry its group with it. Immutable: an edit
 * puts a new object on every sheet of the run.
 */
export class SheetGroup {
  static readonly maxNameLength = 31;

  readonly name: string;
  /** The group tab's colour, also the tab colour LibreOffice is shown for its uncoloured sheets. */
  readonly color: ArgbColor | null;

  constructor(name: string, color: ArgbColor | null) {
    this.name = name;
    this.color = color;
  }

  /** Why a group name can't be used as it is (blank or too long), or null when it can. */
  static nameError(name: string): string | null {
    if (name.trim() === '') return 'A group needs a name.';
    if (name.length > SheetGroup.maxNameLength)
      return `A group name cannot be longer than ${SheetGroup.maxNameLength} characters.`;
    return null;
  }

  static sameName(a: string, b: string): boolean {
    return a.toLowerCase() === b.toLowerCase();
  }
}

/** One group and where its run lies in tab order: `first` to `last`, both included. */
export interface SheetGroupRun {
  readonly group: SheetGroup;
  readonly first: number;
  readonly last: number;
  readonly sheets: readonly Worksheet[];
}

/** Every group's run in tab order. Assumes the runs are whole (see `sheetGroupProblem`). */
export function sheetGroupRuns(sheets: readonly Worksheet[]): SheetGroupRun[] {
  const runs: SheetGroupRun[] = [];
  for (let i = 0; i < sheets.length;) {
    const group = sheets[i]!.group;
    let j = i + 1;
    while (j < sheets.length && group !== null && sheets[j]!.group === group) j++;
    if (group !== null) runs.push({ group, first: i, last: j - 1, sheets: sheets.slice(i, j) });
    i = j;
  }
  return runs;
}

/**
 * What breaks the rules for groups, or null when they hold: each group's sheets are one run, and no
 * two groups share a name (ignoring case) or have a name that's blank or too long.
 */
export function sheetGroupProblem(workbook: Workbook): string | null {
  const runs = sheetGroupRuns(workbook.worksheets);
  const seen = new Set<SheetGroup>();
  const names = new Set<string>();
  for (const run of runs) {
    if (seen.has(run.group)) return `Group '${run.group.name}' is split into more than one run.`;
    seen.add(run.group);
    const problem = SheetGroup.nameError(run.group.name);
    if (problem) return problem;
    const key = run.group.name.toLowerCase();
    if (names.has(key)) return `Two groups are named '${run.group.name}'.`;
    names.add(key);
  }
  return null;
}

/**
 * After a sheet came to rest at `index` (inserted, restored or moved there), keep every run whole:
 * landing between two sheets of one group joins that group, and leaving its group's run leaves the
 * group (unless it is the group's only sheet).
 */
export function settleSheetGroup(sheets: readonly Worksheet[], index: number): void {
  const sheet = sheets[index];
  if (!sheet) return;
  const before = sheets[index - 1]?.group ?? null;
  const after = sheets[index + 1]?.group ?? null;
  if (before !== null && before === after) {
    sheet.group = before;
    return;
  }
  const own = sheet.group;
  if (own === null || before === own || after === own) return;
  if (sheets.some((s) => s !== sheet && s.group === own)) sheet.group = null;
}
