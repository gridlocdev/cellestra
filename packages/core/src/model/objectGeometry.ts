import { Defaults } from '../defaults.ts';
import type { ObjectFrame } from './sheetObject.ts';
import { normalizeFrame } from './sheetObject.ts';
import { SheetDimensions } from './sheetDimensions.ts';
import type { Worksheet } from './worksheet.ts';

/**
 * Where objects sit in sheet px (PRD §8.21): the top-left of the sheet is (0, 0), hidden lines take
 * no room. Only lines whose size differs from the default are visited, so an anchor far down a
 * sheet costs as little as one near the top.
 */
export type LineAxis = 'row' | 'column';

interface Lines {
  readonly defaultSize: number;
  readonly limit: number;
  /** The lines whose size isn't the default, in increasing order. */
  readonly special: readonly number[];
  size(index: number): number;
}

function lines(sheet: Worksheet, axis: LineAxis): Lines {
  const rows = axis === 'row';
  const defaultSize = rows ? Defaults.rowHeight : Defaults.columnWidth;
  const size = (index: number): number =>
    rows
      ? sheet.isRowHidden(index)
        ? 0
        : sheet.getRowHeight(index)
      : sheet.isColumnHidden(index)
        ? 0
        : sheet.getColumnWidth(index);
  const special = [...(rows ? sheet.rows : sheet.columns).keys()]
    .filter((i) => size(i) !== defaultSize)
    .sort((a, b) => a - b);
  return {
    defaultSize,
    limit: rows ? SheetDimensions.maxRows : SheetDimensions.maxColumns,
    special,
    size,
  };
}

/** The px from the sheet's top (or left) edge to the start of line `index`. */
export function linePosition(sheet: Worksheet, axis: LineAxis, index: number): number {
  const l = lines(sheet, axis);
  let position = index * l.defaultSize;
  for (const i of l.special) {
    if (i >= index) break;
    position += l.size(i) - l.defaultSize;
  }
  return position;
}

/**
 * The line under `position` px and how far into it, never a hidden line. Past the last line the
 * last line is given, with the rest as its offset; before the first, line 0 at offset 0.
 */
export function lineAtPosition(
  sheet: Worksheet,
  axis: LineAxis,
  position: number,
): { index: number; offset: number } {
  const l = lines(sheet, axis);
  const px = Math.max(0, position);
  let cursor = 0;
  let start = 0;
  const inDefaults = (to: number): { index: number; offset: number } | null => {
    const span = (to - cursor) * l.defaultSize;
    if (px >= start + span) {
      start += span;
      cursor = to;
      return null;
    }
    const steps = Math.floor((px - start) / l.defaultSize);
    return { index: cursor + steps, offset: px - start - steps * l.defaultSize };
  };
  for (const i of l.special) {
    const found = inDefaults(i);
    if (found) return found;
    const size = l.size(i);
    if (size > 0 && px < start + size) return { index: i, offset: px - start };
    start += size;
    cursor = i + 1;
  }
  const found = inDefaults(l.limit);
  if (found) return found;
  const last = l.limit - 1;
  return { index: last, offset: px - linePosition(sheet, axis, last) };
}

/** An object's box in sheet px. */
export interface ObjectRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export function objectRect(sheet: Worksheet, frame: ObjectFrame): ObjectRect {
  return {
    left: linePosition(sheet, 'column', frame.column) + frame.x,
    top: linePosition(sheet, 'row', frame.row) + frame.y,
    width: frame.width,
    height: frame.height,
  };
}

/** The frame of a box at `rect` in sheet px: anchored to the cell under its top-left corner. */
export function frameAt(sheet: Worksheet, rect: ObjectRect): ObjectFrame {
  const column = lineAtPosition(sheet, 'column', rect.left);
  const row = lineAtPosition(sheet, 'row', rect.top);
  return normalizeFrame({
    row: row.index,
    column: column.index,
    x: column.offset,
    y: row.offset,
    width: rect.width,
    height: rect.height,
  });
}
