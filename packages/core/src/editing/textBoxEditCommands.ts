import { DataRegion } from '../data/dataRegion.ts';
import { frameAtOrBeside } from '../model/objectPlacement.ts';
import { nextObjectName, type ObjectFrame, type SheetObject } from '../model/sheetObject.ts';
import {
  DEFAULT_TEXT_BOX_HEIGHT,
  DEFAULT_TEXT_BOX_WIDTH,
  normalizeTextBox,
  textBoxOf,
  type TextBox,
} from '../model/textBox.ts';
import type { Workbook } from '../model/workbook.ts';
import { type EditCommand, requireSheet } from './editCommand.ts';
import { ObjectEditCommands } from './objectEditCommands.ts';

/** Where and what a new text box is; everything has a default. */
export interface TextBoxInsertOptions {
  /** Its frame; by default the default size with its top-left corner at `cell`. */
  readonly frame?: ObjectFrame;
  /**
   * The cell its top-left corner sits on when no frame is given; A1 by default. When the box would cover
   * data or another object there, it goes beside the data around that cell instead.
   */
  readonly cell?: { readonly row: number; readonly column: number };
  /** What it holds; an empty box by default. */
  readonly box?: TextBox;
  /** Its name; the next free `Text Box N` by default. */
  readonly name?: string;
}

/** The edits that make and change text boxes (PRD §8.22), each one undo step. */
export const TextBoxEditCommands = {
  /** Insert ▸ Text Box: a new box in front of the sheet's other objects. */
  insert(
    workbook: Workbook,
    sheetName: string,
    options: TextBoxInsertOptions = {},
  ): { readonly command: EditCommand; readonly name: string } {
    const sheet = requireSheet(workbook, sheetName);
    const name = options.name?.trim() || nextObjectName(sheet.objects, 'Text Box');
    const cell = options.cell ?? { row: 0, column: 0 };
    const frame =
      options.frame ??
      frameAtOrBeside(sheet, cell, DataRegion.currentRegion(sheet, cell.row, cell.column), {
        width: DEFAULT_TEXT_BOX_WIDTH,
        height: DEFAULT_TEXT_BOX_HEIGHT,
      });
    const box = options.box ? normalizeTextBox(options.box) : textBoxOf('');
    const object: SheetObject = { kind: 'textBox', name, frame, box, source: null, read: null };
    return { command: ObjectEditCommands.add(sheetName, object, 'Insert Text Box'), name };
  },

  /**
   * Replace the box called `name` on `sheetName` with `box`. Given the box it already holds, the
   * command changes nothing.
   */
  set(sheetName: string, name: string, box: TextBox, label = 'Edit Text'): EditCommand {
    return ObjectEditCommands.setTextBox(sheetName, name, box, label);
  },
} as const;
