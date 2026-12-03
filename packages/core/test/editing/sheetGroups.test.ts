import { describe, expect, it } from 'vitest';
import { DeleteSheetCommand } from '../../src/editing/deleteSheetCommand.ts';
import { EditRefusedError, EditResult } from '../../src/editing/editCommand.ts';
import { moveSheet } from '../../src/editing/moveSheet.ts';
import { SheetGroupCommands } from '../../src/editing/sheetGroupCommands.ts';
import { SheetGroup, sheetGroupProblem, sheetGroupRuns } from '../../src/model/sheetGroup.ts';
import { Workbook } from '../../src/model/workbook.ts';

/** Sheets A to F, with no groups. */
function book(): Workbook {
  const wb = new Workbook();
  for (const n of ['A', 'B', 'C', 'D', 'E', 'F']) wb.addSheet(n);
  return wb;
}

const order = (wb: Workbook): string => wb.worksheets.map((s) => s.name).join('');
/** Each sheet's group name, or '-': `A:-  B:Q  C:Q …`. */
const groups = (wb: Workbook): string =>
  wb.worksheets.map((s) => `${s.name}:${s.group?.name ?? '-'}`).join(' ');

describe('SheetGroup names', () => {
  it('needs a name of 1 to 31 characters and compares names ignoring case', () => {
    expect(SheetGroup.nameError('')).toMatch(/needs a name/);
    expect(SheetGroup.nameError('  ')).toMatch(/needs a name/);
    expect(SheetGroup.nameError('x'.repeat(31))).toBeNull();
    expect(SheetGroup.nameError('x'.repeat(32))).toMatch(/31/);
    expect(SheetGroup.sameName('Q1', 'q1')).toBe(true);
  });
});

describe('sheet group rules', () => {
  it('finds each run and reports a split run or a repeated name', () => {
    const wb = book();
    const g = new SheetGroup('G', null);
    wb.worksheets[1]!.group = g;
    wb.worksheets[2]!.group = g;
    expect(sheetGroupRuns(wb.worksheets).map((r) => [r.group.name, r.first, r.last])).toEqual([['G', 1, 2]]);
    expect(sheetGroupProblem(wb)).toBeNull();
    wb.worksheets[4]!.group = g;
    expect(sheetGroupProblem(wb)).toMatch(/split/);
    wb.worksheets[4]!.group = new SheetGroup('g', null);
    expect(sheetGroupProblem(wb)).toMatch(/Two groups/);
  });

  it('a sheet moved or inserted inside a run joins it; one moved out leaves it', () => {
    const wb = book();
    SheetGroupCommands.group('G', null, 'B', 'D').apply(wb);
    moveSheet(wb, 5, 2); // F lands between B and C
    expect(groups(wb)).toBe('A:- B:G F:G C:G D:G E:-');
    moveSheet(wb, 1, 5); // B leaves for the end
    expect(groups(wb)).toBe('A:- F:G C:G D:G E:- B:-');
    moveSheet(wb, 3, 1); // D moves to the front of its own run and stays in it
    expect(groups(wb)).toBe('A:- D:G F:G C:G E:- B:-');
    expect(sheetGroupProblem(wb)).toBeNull();
  });

  it("a group's only sheet keeps its group wherever it goes, unless it lands inside another run", () => {
    const wb = book();
    SheetGroupCommands.group('Solo', null, 'A', 'A').apply(wb);
    SheetGroupCommands.group('G', null, 'D', 'E').apply(wb);
    moveSheet(wb, 0, 2);
    expect(groups(wb)).toBe('B:- C:- A:Solo D:G E:G F:-');
    moveSheet(wb, 2, 3); // between D and E
    expect(groups(wb)).toBe('B:- C:- D:G A:G E:G F:-');
  });

  it('a duplicate joins its group, and undoing a delete puts the sheet back in its group', () => {
    const wb = book();
    SheetGroupCommands.group('G', null, 'B', 'C').apply(wb);
    wb.duplicateSheet(wb.findSheet('C')!);
    expect(groups(wb)).toBe('A:- B:G C:G C copy:G D:- E:- F:-');
    const del = new DeleteSheetCommand('B');
    del.apply(wb);
    expect(groups(wb)).toBe('A:- C:G C copy:G D:- E:- F:-');
    del.undo(wb);
    expect(groups(wb)).toBe('A:- B:G C:G C copy:G D:- E:- F:-');
  });

  it("deleting a group's last sheet takes the group with it", () => {
    const wb = book();
    SheetGroupCommands.group('G', null, 'B', 'B').apply(wb);
    new DeleteSheetCommand('B').apply(wb);
    expect(wb.sheetGroups).toEqual([]);
  });
});

describe('SheetGroupCommands', () => {
  it('groups a run of ungrouped sheets, in either order, and undoes', () => {
    const wb = book();
    const cmd = SheetGroupCommands.group(' Q1 ', 0xff12a594, 'D', 'B');
    expect(cmd.apply(wb)).toBe(EditResult.none);
    expect(groups(wb)).toBe('A:- B:Q1 C:Q1 D:Q1 E:- F:-');
    expect(wb.findSheetGroup('q1')?.group.color).toBe(0xff12a594);
    cmd.undo(wb);
    expect(groups(wb)).toBe('A:- B:- C:- D:- E:- F:-');
    cmd.apply(wb);
    expect(groups(wb)).toBe('A:- B:Q1 C:Q1 D:Q1 E:- F:-');
  });

  it('refuses a bad or taken name, a missing sheet and a sheet already grouped', () => {
    const wb = book();
    SheetGroupCommands.group('Q1', null, 'B', 'C').apply(wb);
    const refused = (f: () => unknown) => expect(f).toThrow(EditRefusedError);
    refused(() => SheetGroupCommands.group('', null, 'E', 'F').apply(wb));
    refused(() => SheetGroupCommands.group('x'.repeat(32), null, 'E', 'F').apply(wb));
    refused(() => SheetGroupCommands.group('q1', null, 'E', 'F').apply(wb));
    refused(() => SheetGroupCommands.group('Q2', null, 'E', 'Nope').apply(wb));
    refused(() => SheetGroupCommands.group('Q2', null, 'C', 'D').apply(wb));
    expect(groups(wb)).toBe('A:- B:Q1 C:Q1 D:- E:- F:-');
  });

  it('ungroups, leaving the sheets where they are', () => {
    const wb = book();
    SheetGroupCommands.group('G', null, 'B', 'C').apply(wb);
    const cmd = SheetGroupCommands.ungroup('g');
    cmd.apply(wb);
    expect(groups(wb)).toBe('A:- B:- C:- D:- E:- F:-');
    cmd.undo(wb);
    expect(groups(wb)).toBe('A:- B:G C:G D:- E:- F:-');
    expect(() => SheetGroupCommands.ungroup('Nope').apply(wb)).toThrow(EditRefusedError);
  });

  it('renames and recolours a group, refusing a name another group has', () => {
    const wb = book();
    SheetGroupCommands.group('G', 0xff0000ff, 'B', 'C').apply(wb);
    SheetGroupCommands.group('H', null, 'E', 'F').apply(wb);
    const cmd = SheetGroupCommands.edit('G', 'Inputs', null);
    cmd.apply(wb);
    expect(groups(wb)).toBe('A:- B:Inputs C:Inputs D:- E:H F:H');
    expect(wb.worksheets[1]!.group).toBe(wb.worksheets[2]!.group);
    expect(wb.worksheets[1]!.group!.color).toBeNull();
    cmd.undo(wb);
    expect(wb.findSheetGroup('G')?.group.color).toBe(0xff0000ff);
    SheetGroupCommands.edit('G', 'g', null).apply(wb); // its own name, in another case
    expect(wb.findSheetGroup('G')?.group.name).toBe('g');
    expect(() => SheetGroupCommands.edit('g', 'h', null).apply(wb)).toThrow(EditRefusedError);
  });

  it('adds a sheet to the end of a run, moving it there, and undoes the move', () => {
    const wb = book();
    wb.worksheets[5]!.setFormula(0, 0, 'SUM(A.A1:C.A1)');
    SheetGroupCommands.group('G', null, 'B', 'C').apply(wb);
    const cmd = SheetGroupCommands.addSheet('E', 'G');
    expect(cmd.apply(wb)).toBe(EditResult.structuralChange);
    expect(groups(wb)).toBe('A:- B:G C:G E:G D:- F:-');
    cmd.undo(wb);
    expect(groups(wb)).toBe('A:- B:G C:G D:- E:- F:-');
    expect(wb.findSheet('F')!.find(0, 0)?.formula).toBe('SUM(A.A1:C.A1)');
    cmd.apply(wb); // redo
    expect(order(wb)).toBe('ABCEDF');
    expect(() => SheetGroupCommands.addSheet('E', 'G').apply(wb)).toThrow(EditRefusedError);
  });

  it('adds the sheet just after a run where it is', () => {
    const wb = book();
    SheetGroupCommands.group('G', null, 'B', 'C').apply(wb);
    SheetGroupCommands.addSheet('D', 'G').apply(wb);
    expect(groups(wb)).toBe('A:- B:G C:G D:G E:- F:-');
  });

  it('removes a sheet from its group, moving it just past the run', () => {
    const wb = book();
    SheetGroupCommands.group('G', null, 'B', 'D').apply(wb);
    const cmd = SheetGroupCommands.removeSheet('B');
    cmd.apply(wb);
    expect(groups(wb)).toBe('A:- C:G D:G B:- E:- F:-');
    cmd.undo(wb);
    expect(groups(wb)).toBe('A:- B:G C:G D:G E:- F:-');
    expect(() => SheetGroupCommands.removeSheet('A').apply(wb)).toThrow(EditRefusedError);
  });

  it('moves a sheet within its run', () => {
    const wb = book();
    SheetGroupCommands.group('G', null, 'B', 'D').apply(wb);
    const cmd = SheetGroupCommands.moveInGroup('D', 0);
    cmd.apply(wb);
    expect(groups(wb)).toBe('A:- D:G B:G C:G E:- F:-');
    cmd.undo(wb);
    expect(order(wb)).toBe('ABCDEF');
    SheetGroupCommands.moveInGroup('B', 99).apply(wb);
    expect(order(wb)).toBe('ACDBEF');
  });

  it('places a sheet before another or at the end, out of its group, never inside a run', () => {
    const wb = book();
    SheetGroupCommands.group('G', null, 'B', 'D').apply(wb);
    expect(() => SheetGroupCommands.placeSheet('B', 'D').apply(wb)).toThrow(/Move Up or Move Down/);
    const cmd = SheetGroupCommands.placeSheet('C', 'A');
    expect(cmd.apply(wb)).toBe(EditResult.structuralChange);
    expect(groups(wb)).toBe('C:- A:- B:G D:G E:- F:-');
    cmd.undo(wb);
    expect(groups(wb)).toBe('A:- B:G C:G D:G E:- F:-');
    SheetGroupCommands.placeSheet('F', 'B').apply(wb); // just before the run, outside it
    expect(groups(wb)).toBe('A:- F:- B:G C:G D:G E:-');
    SheetGroupCommands.placeSheet('B', null).apply(wb);
    expect(groups(wb)).toBe('A:- F:- C:G D:G E:- B:-');
    const refused = (f: () => unknown) => expect(f).toThrow(EditRefusedError);
    refused(() => SheetGroupCommands.placeSheet('A', 'D').apply(wb));
    SheetGroupCommands.placeSheet('C', 'E').apply(wb); // just past its run: leaves the group
    expect(groups(wb)).toBe('A:- F:- D:G C:- E:- B:-');
  });

  it('moves a whole run before a sheet or to the end, never into another run', () => {
    const wb = book();
    SheetGroupCommands.group('G', null, 'B', 'C').apply(wb);
    SheetGroupCommands.group('H', null, 'E', 'F').apply(wb);
    const cmd = SheetGroupCommands.moveGroup('H', 'A');
    cmd.apply(wb);
    expect(groups(wb)).toBe('E:H F:H A:- B:G C:G D:-');
    cmd.undo(wb);
    expect(order(wb)).toBe('ABCDEF');
    SheetGroupCommands.moveGroup('G', null).apply(wb);
    expect(order(wb)).toBe('ADEFBC');
    expect(() => SheetGroupCommands.moveGroup('H', 'C').apply(wb)).toThrow(EditRefusedError);
    SheetGroupCommands.moveGroup('H', 'B').apply(wb); // B starts G's run
    expect(order(wb)).toBe('ADEFBC');
    SheetGroupCommands.moveGroup('H', 'A').apply(wb);
    expect(order(wb)).toBe('EFADBC');
  });

  it('a moved run rewrites 3D ranges by the new order, and undo puts the text back', () => {
    const wb = book();
    const out = wb.findSheet('F')!;
    out.setFormula(0, 0, 'SUM(A.A1:B.A1)');
    SheetGroupCommands.group('G', null, 'D', 'E').apply(wb);
    const cmd = SheetGroupCommands.moveGroup('G', 'B');
    cmd.apply(wb);
    expect(order(wb)).toBe('ADEBCF');
    expect(out.find(0, 0)?.formula).toBe('SUM(A.A1:B.A1)');
    cmd.undo(wb);
    expect(out.find(0, 0)?.formula).toBe('SUM(A.A1:B.A1)');
  });
});
