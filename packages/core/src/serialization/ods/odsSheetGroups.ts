import { SheetGroup } from '../../model/sheetGroup.ts';
import type { Workbook } from '../../model/workbook.ts';
import type { Worksheet } from '../../model/worksheet.ts';
import { Argb } from '../../styling/color.ts';
import { sameTabColor } from '../../styling/tabColors.ts';
import type { XmlElement } from '../../xml/index.ts';
import { CellestraNs, Office, Table } from './odsXmlNames.ts';

/** On every sheet of a group: the group's name. */
const GROUP = CellestraNs('group');
/** On a group's first sheet: its colour, `#rrggbb`. */
const GROUP_COLOR = CellestraNs('group-color');
/** On a sheet with no colour of its own: its `table:tab-color` is the group's, for LibreOffice. */
const GROUP_TINTED = CellestraNs('group-tinted');

/** The Cellestra attributes for groups, which the writer owns, so a table's kept attributes drop them. */
export const isSheetGroupAttribute = (uri: string, local: string): boolean =>
  uri === CellestraNs.uri && (local === 'group' || local === 'group-color' || local === 'group-tinted');

/**
 * Sheet groups (PRD §8.20) as Cellestra attributes on each `table:table`. LibreOffice ignores them
 * (and drops them when it saves), but shows each uncoloured sheet of a coloured group in the
 * group's colour, which is written as the sheet's tab colour and marked as a tint.
 */
export const OdsSheetGroups = {
  /**
   * Gather the groups after the tables and tab colours are read. A damaged file still opens: sheets
   * in a row with one name make a group; a name an earlier group used gets a number ("Q1 (2)"), and
   * a blank or too-long name is dropped. A tint whose colour no longer matches the group's stays as
   * the sheet's own colour.
   */
  read(workbook: Workbook, content: XmlElement): void {
    const spreadsheet = content.element(Office('body'))?.element(Office('spreadsheet'));
    const marks = new Map<Worksheet, { name: string; color: string | null; tinted: boolean }>();
    for (const table of spreadsheet?.elements(Table('table')) ?? []) {
      const sheet = workbook.findSheet(table.attr(Table('name')) ?? '');
      const name = table.attr(GROUP)?.trim();
      if (!sheet || !name || SheetGroup.nameError(name)) continue;
      marks.set(sheet, { name, color: table.attr(GROUP_COLOR), tinted: table.attr(GROUP_TINTED) === 'true' });
    }
    if (marks.size === 0) return;
    const taken = new Set<string>();
    let group: SheetGroup | null = null;
    let previous: string | null = null;
    for (const sheet of workbook.worksheets) {
      const mark = marks.get(sheet);
      if (!mark) {
        previous = null;
        group = null;
        continue;
      }
      if (group === null || previous === null || !SheetGroup.sameName(previous, mark.name)) {
        group = new SheetGroup(freeName(mark.name, taken), Argb.tryFromHex(mark.color));
        taken.add(group.name.toLowerCase());
      }
      previous = mark.name;
      sheet.group = group;
      if (mark.tinted && group.color !== null && sameTabColor(sheet.tabColor, group.color))
        sheet.tabColor = null;
    }
  },

  /** Mark a written `table:table` with its sheet's group. */
  write(table: XmlElement, workbook: Workbook, sheet: Worksheet, index: number): void {
    const group = sheet.group;
    if (group === null) return;
    table.setAttr(GROUP, group.name);
    if (workbook.worksheets[index - 1]?.group !== group && group.color !== null)
      table.setAttr(GROUP_COLOR, Argb.toHex(group.color).toLowerCase());
    if (sheet.tabColor === null && group.color !== null) table.setAttr(GROUP_TINTED, 'true');
  },
} as const;

/** The colour LibreOffice shows on a sheet's tab: its own, else its group's. */
export const shownTabColor = (sheet: Worksheet) => sheet.tabColor ?? sheet.group?.color ?? null;

/** `name`, or `name (2)`, `name (3)`… the first not yet taken, kept within the length limit. */
function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const candidate = name.slice(0, SheetGroup.maxNameLength - suffix.length) + suffix;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}
