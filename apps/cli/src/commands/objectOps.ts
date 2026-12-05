import {
  CellAddress,
  findObject,
  ObjectEditCommands,
  type ObjectFrame,
  type ObjectOrder,
  type SheetObject,
  type Workbook,
  type Worksheet,
} from '@cellestra/core';
import { pickSheet, resolveCell } from '../infra/cells.ts';
import type { EditSession } from '../infra/editSession.ts';
import { CliError } from '../infra/errors.ts';
import type { Op } from './apply.ts';
import { parseSize } from './chartOps.ts';

/**
 * Objects on a sheet from the command line (PRD §8.21): charts, text boxes and kept objects
 * (pictures, shapes) are listed, moved, resized, layered and removed by sheet and name.
 */

/** What kind of object it is, as the CLI prints it: chart, picture, shape, text box or object. */
export function objectKind(object: SheetObject): string {
  if (object.kind === 'kept') return object.kept;
  return object.kind === 'textBox' ? 'text box' : object.kind;
}

/** px to one decimal: a size saved in cm reads back a hair off (300 px is 7.938 cm, read as 300.02). */
const round = (n: number): number => Math.round(n * 10) / 10;

/** One object as `objects list --json` gives it. */
export function describeObject(sheet: Worksheet, object: SheetObject): Record<string, unknown> {
  const { frame } = object;
  return {
    sheet: sheet.name,
    name: object.name,
    kind: objectKind(object),
    kept: object.kind === 'kept' ? true : undefined,
    at: CellAddress.of(frame.row, frame.column).toString(),
    offset: { x: round(frame.x), y: round(frame.y) },
    size: { width: round(frame.width), height: round(frame.height) },
  };
}

/** The object called `name` on `sheet` (the active sheet when none is given). */
export function requireObject(
  workbook: Workbook,
  sheetName: string | null,
  name: string,
): { sheet: Worksheet; object: SheetObject } {
  const sheet = pickSheet(workbook, sheetName);
  const object = findObject(sheet.objects, name.trim());
  if (!object) {
    const names = sheet.objects.map((o) => o.name);
    throw new CliError(
      names.length === 0
        ? `There are no objects on ${sheet.name}.`
        : `There is no object called '${name}' on ${sheet.name}. Objects there: ${names.join(', ')}.`,
    );
  }
  return { sheet, object };
}

const ORDERS: Record<string, ObjectOrder> = {
  front: 'front',
  forward: 'forward',
  backward: 'backward',
  back: 'back',
};

/** The `object-*` ops of `apply`, which the `objects` verbs also run. */
export function runObjectOp(session: EditSession, kind: string, op: Op): void {
  const wb = session.workbook;
  const sheetName = op.string('sheet');
  if (kind === 'object-remove') {
    const names = op.has('names') ? op.strings('names') : [op.require('name')];
    const sheet = pickSheet(wb, sheetName);
    const objects = names.map((n) => requireObject(wb, sheet.name, n).object);
    session.apply(
      ObjectEditCommands.remove(
        sheet.name,
        objects.map((o) => o.name),
      ),
    );
    session.field('sheet', sheet.name);
    session.field(
      'names',
      objects.map((o) => o.name),
    );
    return;
  }
  const { sheet, object } = requireObject(wb, sheetName, op.require('name'));
  session.field('sheet', sheet.name);
  session.field('name', object.name);
  if (kind === 'object-order') {
    const to = ORDERS[(op.require('to') ?? '').trim().toLowerCase()];
    if (!to) throw new CliError(`Unknown order '${op.string('to')}'. Use front, forward, backward or back.`);
    session.apply(ObjectEditCommands.reorder(sheet.name, [object.name], to));
    return;
  }
  let frame: ObjectFrame = object.frame;
  if (kind === 'object-move') {
    const at = op.string('at');
    if (at !== null) {
      const { address } = resolveCell(wb, at, sheet.name);
      frame = { ...frame, row: address.row, column: address.column, x: 0, y: 0 };
    }
    const x = op.number('x');
    const y = op.number('y');
    if (x !== null) frame = { ...frame, x };
    if (y !== null) frame = { ...frame, y };
    if (at === null && x === null && y === null)
      throw new CliError('Say where to move it with "at", "x" or "y".');
    session.apply(ObjectEditCommands.setFrames(sheet.name, new Map([[object.name, frame]]), 'Move Object'));
  } else {
    const size = parseSize(op.require('size'), frame);
    session.apply(
      ObjectEditCommands.setFrames(
        sheet.name,
        new Map([[object.name, { ...frame, ...size }]]),
        'Resize Object',
      ),
    );
  }
  session.field('at', CellAddress.of(frame.row, frame.column).toString());
}
