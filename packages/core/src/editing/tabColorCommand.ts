import type { Workbook } from '../model/workbook.ts';
import type { ArgbColor } from '../styling/color.ts';
import { EditResult, requireSheet, type EditCommand } from './editCommand.ts';

/** Set or clear a sheet's tab colour (PRD §8.20). Undo puts the colour it had back. */
export class TabColorCommand implements EditCommand {
  readonly label = 'Tab Colour';
  private readonly sheetName: string;
  private readonly color: ArgbColor | null;
  private before: ArgbColor | null = null;

  constructor(sheetName: string, color: ArgbColor | null) {
    this.sheetName = sheetName;
    this.color = color === null ? null : (color | 0xff000000) >>> 0;
  }

  apply(workbook: Workbook): EditResult {
    const sheet = requireSheet(workbook, this.sheetName);
    this.before = sheet.tabColor;
    sheet.tabColor = this.color;
    return EditResult.none;
  }

  undo(workbook: Workbook): EditResult {
    requireSheet(workbook, this.sheetName).tabColor = this.before;
    return EditResult.none;
  }
}
