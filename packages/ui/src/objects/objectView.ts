import { MIN_CHART_HEIGHT, MIN_CHART_WIDTH, normalizeFrame, type ObjectFrame } from '@cellestra/core';
import type { Axis } from '../grid/axis.ts';
import { HEADER_HEIGHT, HEADER_WIDTH, type Rect, type Viewport } from '../grid/viewport.ts';

/**
 * Where objects sit on screen (PRD §8.21), measured with the grid's own axes so an object lines up
 * with the cells as they are drawn (rows grown to fit their text included). Sheet px are unzoomed,
 * from the sheet's top-left corner; screen px are the grid element's.
 */

/** A box in unzoomed sheet px. */
export interface SheetBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The part of the grid an object draws in: frozen or scrolling, on each axis. */
export interface Pane {
  readonly frozenColumns: boolean;
  readonly frozenRows: boolean;
}

export function sheetBox(v: Viewport, frame: ObjectFrame): SheetBox {
  return {
    left: v.columns.offset(frame.column) + frame.x,
    top: v.rows.offset(frame.row) + frame.y,
    width: frame.width,
    height: frame.height,
  };
}

/** The frame of a box at `box`: anchored to the cell under its top-left corner. */
export function frameOf(v: Viewport, box: SheetBox): ObjectFrame {
  const at = (axis: Axis, px: number) => {
    const p = Math.max(0, px);
    const index = axis.indexAt(p);
    return { index, offset: Math.max(0, p - axis.offset(index)) };
  };
  const column = at(v.columns, box.left);
  const row = at(v.rows, box.top);
  return normalizeFrame({
    row: row.index,
    column: column.index,
    x: column.offset,
    y: row.offset,
    width: box.width,
    height: box.height,
  });
}

export function paneOf(v: Viewport, frame: ObjectFrame): Pane {
  return { frozenColumns: frame.column < v.frozenColumns, frozenRows: frame.row < v.frozenRows };
}

/** The screen rect an object's pane covers: what it is clipped to. */
export function paneRect(v: Viewport, pane: Pane): Rect {
  const x = pane.frozenColumns ? HEADER_WIDTH : v.paneX;
  const y = pane.frozenRows ? HEADER_HEIGHT : v.paneY;
  const right = pane.frozenColumns ? v.paneX : v.width;
  const bottom = pane.frozenRows ? v.paneY : v.height;
  return { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) };
}

/** An object's rect on screen, unclipped. */
export function screenRect(v: Viewport, frame: ObjectFrame): Rect {
  return {
    x: v.columnX(frame.column) + frame.x * v.zoom,
    y: v.rowY(frame.row) + frame.y * v.zoom,
    w: frame.width * v.zoom,
    h: frame.height * v.zoom,
  };
}

/** The eight resize handles: corners and edge middles. */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

const isCorner = (h: Handle): boolean => h.length === 2;

/** The line border nearest `px` on `axis`, for ⌥ snapping. */
export function snapToLine(axis: Axis, px: number): number {
  const i = axis.indexAt(Math.max(0, px));
  const start = axis.offset(i);
  const end = axis.offset(i + 1);
  return px - start <= end - px ? start : end;
}

export interface DragKeys {
  /** Shift: a move keeps to one axis; a corner resize keeps the proportions. */
  readonly shift: boolean;
  /** ⌥: edges snap to cell borders. */
  readonly snap: boolean;
}

/** A box moved by (`dx`, `dy`) sheet px. */
export function movedBox(v: Viewport, box: SheetBox, dx: number, dy: number, keys: DragKeys): SheetBox {
  let mx = dx;
  let my = dy;
  if (keys.shift) {
    if (Math.abs(mx) >= Math.abs(my)) my = 0;
    else mx = 0;
  }
  let left = Math.max(0, box.left + mx);
  let top = Math.max(0, box.top + my);
  if (keys.snap) {
    left = snapToLine(v.columns, left);
    top = snapToLine(v.rows, top);
  }
  return { ...box, left, top };
}

/** The smallest size a drag leaves an object, in px: big enough to grab again. */
export const MIN_DRAG_SIZE = 8;

/** The smallest a drag leaves a chart (PRD §8.18), or its size if it is already smaller. */
export const MIN_CHART_SIZE = { width: MIN_CHART_WIDTH, height: MIN_CHART_HEIGHT } as const;

/**
 * A box with `handle` dragged by (`dx`, `dy`) sheet px; the opposite edge or corner stays put, and
 * the box stays at least `min` px.
 */
export function resizedBox(
  v: Viewport,
  box: SheetBox,
  handle: Handle,
  dx: number,
  dy: number,
  keys: DragKeys,
  min: { readonly width: number; readonly height: number } = { width: MIN_DRAG_SIZE, height: MIN_DRAG_SIZE },
): SheetBox {
  const minW = min.width;
  const minH = min.height;
  let left = box.left;
  let top = box.top;
  let right = box.left + box.width;
  let bottom = box.top + box.height;
  if (handle.includes('w')) left = Math.min(right - minW, Math.max(0, left + dx));
  if (handle.includes('e')) right = Math.max(left + minW, right + dx);
  if (handle.includes('n')) top = Math.min(bottom - minH, Math.max(0, top + dy));
  if (handle.includes('s')) bottom = Math.max(top + minH, bottom + dy);
  if (keys.snap) {
    if (handle.includes('w')) left = Math.min(right - minW, snapToLine(v.columns, left));
    if (handle.includes('e')) right = Math.max(left + minW, snapToLine(v.columns, right));
    if (handle.includes('n')) top = Math.min(bottom - minH, snapToLine(v.rows, top));
    if (handle.includes('s')) bottom = Math.max(top + minH, snapToLine(v.rows, bottom));
  }
  if (keys.shift && isCorner(handle) && box.width > 0 && box.height > 0) {
    // Keep the proportions: the larger change wins, the other side follows.
    const ratio = box.width / box.height;
    const w = right - left;
    const h = bottom - top;
    if (w / box.width >= h / box.height) {
      const nh = w / ratio;
      if (handle.includes('n')) top = bottom - nh;
      else bottom = top + nh;
    } else {
      const nw = h * ratio;
      if (handle.includes('w')) left = right - nw;
      else right = left + nw;
    }
    if (left < 0 || top < 0) return box;
  }
  return { left, top, width: right - left, height: bottom - top };
}

/** Where a handle sits on a screen rect: its centre. */
export function handlePoint(rect: Rect, handle: Handle): { x: number; y: number } {
  const x = handle.includes('w') ? rect.x : handle.includes('e') ? rect.x + rect.w : rect.x + rect.w / 2;
  const y = handle.includes('n') ? rect.y : handle.includes('s') ? rect.y + rect.h : rect.y + rect.h / 2;
  return { x, y };
}

/**
 * Where a handle is drawn, from its point on the object (`point`, relative to the object's corner):
 * moved in just far enough that the whole handle (`size` px across) shows inside the pane, whose
 * edge clips it where the object meets the row or column headers. `offset` is the object's corner
 * in the pane, and `pane` the pane's size.
 */
export function handleInPane(
  point: { x: number; y: number },
  offset: { x: number; y: number },
  pane: { w: number; h: number },
  size: number,
): { x: number; y: number } {
  const half = size / 2;
  // Only a handle cut by the edge moves in; one further out (an edge scrolled away or under a panel)
  // stays where it is, clipped, rather than landing on the middle of the object.
  const clamp = (value: number, from: number, extent: number) => {
    const at = value + from;
    if (extent < size || at < -half || at > extent + half) return value;
    return Math.min(Math.max(value, half - from), extent - half - from);
  };
  return { x: clamp(point.x, offset.x, pane.w), y: clamp(point.y, offset.y, pane.h) };
}

/** The cursor a handle shows with a mouse. */
export function handleCursor(handle: Handle): string {
  switch (handle) {
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
  }
}

/** How far into a sheet edge zone a pointer is: the grid scrolls towards it while an object is dragged. */
export const EDGE_ZONE = 24;

/** The scroll step (screen px, per tick) for a pointer at (`x`, `y`) inside `area`; 0 away from the edges. */
export function edgeScroll(area: Rect, x: number, y: number): { dx: number; dy: number } {
  const step = (near: number, far: number): number => {
    if (near < EDGE_ZONE) return -Math.ceil((EDGE_ZONE - near) / 2);
    if (far < EDGE_ZONE) return Math.ceil((EDGE_ZONE - far) / 2);
    return 0;
  };
  return { dx: step(x - area.x, area.x + area.w - x), dy: step(y - area.y, area.y + area.h - y) };
}

/** The sheet px under a screen point of the grid (the layer's own px), clamped inside the cells. */
export function sheetPoint(v: Viewport, x: number, y: number): { left: number; top: number } {
  const sx = Math.max(HEADER_WIDTH, x);
  const sy = Math.max(HEADER_HEIGHT, y);
  const column = v.columnAt(sx);
  const row = v.rowAt(sy);
  return {
    left: Math.max(0, v.columns.offset(column) + (sx - v.columnX(column)) / v.zoom),
    top: Math.max(0, v.rows.offset(row) + (sy - v.rowY(row)) / v.zoom),
  };
}
