/**
 * Where a new object goes (PRD §8.21): beside the data it belongs to, clear of the cells that hold data
 * and of the objects already on the sheet.
 */
import type { CellRange } from './cellRange.ts';
import { frameAt, linePosition, objectRect, type ObjectRect } from './objectGeometry.ts';
import type { ObjectFrame } from './sheetObject.ts';
import type { Worksheet } from './worksheet.ts';

/** Room left between a new object and one it steps past, in px. */
export const PLACEMENT_GAP = 16;
/** How many objects in a row a new one steps past before giving up on that direction. */
const MAX_STEPS = 12;

/** A new object's size in px. */
export interface ObjectSize {
  readonly width: number;
  readonly height: number;
}

/** Whether any cell under `rect` (sheet px) has a value or a formula. */
export function coversData(sheet: Worksheet, rect: ObjectRect): boolean {
  const used = sheet.getUsedRange();
  if (!used) return false;
  const start = frameAt(sheet, rect);
  const end = frameAt(sheet, { ...rect, left: rect.left + rect.width, top: rect.top + rect.height });
  for (let row = Math.max(start.row, used.top); row <= Math.min(end.row, used.bottom); row++)
    for (let column = Math.max(start.column, used.left); column <= Math.min(end.column, used.right); column++)
      if (sheet.getValue(row, column).kind !== 'empty') return true;
  return false;
}

const overlap = (a: ObjectRect, b: ObjectRect): boolean =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height;

/** The boxes of the sheet's objects that `rect` overlaps. */
function objectsUnder(sheet: Worksheet, rect: ObjectRect): ObjectRect[] {
  return sheet.objects.map((o) => objectRect(sheet, o.frame)).filter((r) => overlap(r, rect));
}

/**
 * `rect` moved right (`x`) or down (`y`) past the objects in its way, or null when it would cover data
 * first (or it meets more objects than it steps past).
 */
export function clearSpot(sheet: Worksheet, rect: ObjectRect, axis: 'x' | 'y'): ObjectRect | null {
  let at = rect;
  for (let step = 0; step <= MAX_STEPS; step++) {
    if (coversData(sheet, at)) return null;
    const under = objectsUnder(sheet, at);
    if (under.length === 0) return at;
    at =
      axis === 'x'
        ? { ...at, left: Math.max(...under.map((r) => r.left + r.width)) + PLACEMENT_GAP }
        : { ...at, top: Math.max(...under.map((r) => r.top + r.height)) + PLACEMENT_GAP };
  }
  return null;
}

/**
 * A new object beside `block`: one column right of it, level with its top row; when that covers data, one
 * row below it, level with its left column. Either way it steps past objects in its way. When both cover
 * data, right of the block anyway.
 */
export function frameBeside(sheet: Worksheet, block: CellRange, size: ObjectSize): ObjectFrame {
  const right = {
    ...size,
    left: linePosition(sheet, 'column', block.right + 2),
    top: linePosition(sheet, 'row', block.top),
  };
  const below = {
    ...size,
    left: linePosition(sheet, 'column', block.left),
    top: linePosition(sheet, 'row', block.bottom + 2),
  };
  return frameAt(sheet, clearSpot(sheet, right, 'x') ?? clearSpot(sheet, below, 'y') ?? right);
}

/**
 * A new object at the cell (`row`, `column`) when it covers neither data nor another object there;
 * otherwise beside the data around that cell (`block`).
 */
export function frameAtOrBeside(
  sheet: Worksheet,
  cell: { readonly row: number; readonly column: number },
  block: CellRange,
  size: ObjectSize,
): ObjectFrame {
  const here = {
    ...size,
    left: linePosition(sheet, 'column', cell.column),
    top: linePosition(sheet, 'row', cell.row),
  };
  if (!coversData(sheet, here) && objectsUnder(sheet, here).length === 0) return frameAt(sheet, here);
  return frameBeside(sheet, block, size);
}
