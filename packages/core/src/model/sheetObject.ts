import type { ChartDefinition } from '@cellestra/charts';
import { cloneChart } from '@cellestra/charts';
import type { XmlElement } from '../xml/index.ts';
import { SheetDimensions } from './sheetDimensions.ts';
import { textBoxProblem, type TextBox } from './textBox.ts';

/**
 * Where an object sits (PRD §8.21): the cell under its top-left corner, its offset in px from that
 * cell's corner, and its size in px at 100% zoom. The box ignores the cells under it, so resizing a
 * line moves the objects past it but never resizes them.
 */
export interface ObjectFrame {
  readonly row: number;
  readonly column: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What a kept object shows as: the kind of thing Cellestra doesn't model. */
export type KeptObjectKind = 'picture' | 'shape' | 'text box' | 'chart' | 'object';

interface ObjectBase {
  /** Unique on its sheet, case ignored (`Chart 1`); saved as `draw:name`. */
  readonly name: string;
  readonly frame: ObjectFrame;
}

/** A chart floating on a sheet (PRD §8.18). */
export interface ChartObject extends ObjectBase {
  readonly kind: 'chart';
  readonly chart: ChartDefinition;
  /** The `draw:frame` the chart was read from, detached and never changed; null for a new chart. */
  readonly source: XmlElement | null;
}

/**
 * A text box (PRD §8.22): a `draw:frame` holding a `draw:text-box`, or LibreOffice's rectangle
 * with text (`draw:custom-shape`).
 */
export interface TextBoxObject extends ObjectBase {
  readonly kind: 'textBox';
  readonly box: TextBox;
  /**
   * The element the box was read from, detached and never changed, and the box as read from it.
   * While `box` is still that very object the element is written back as it was (only its anchor,
   * position, size and name rewritten), keeping what the model doesn't hold; both null for a new box.
   */
  readonly source: XmlElement | null;
  readonly read: TextBox | null;
}

/**
 * A frame or shape Cellestra doesn't model, kept as it was read (PRD §8.21): only its anchor,
 * position, size and name are rewritten on save.
 */
export interface KeptObject extends ObjectBase {
  readonly kind: 'kept';
  readonly kept: KeptObjectKind;
  /** The element as read, detached and never changed, so copies share it. */
  readonly xml: XmlElement;
}

/** Something floating over a cell sheet's grid. Immutable: an edit replaces the object. */
export type SheetObject = ChartObject | TextBoxObject | KeptObject;

/** The smallest an object may be, in px. */
export const MIN_OBJECT_SIZE = 1;

/** A name's base: what `nextObjectName` numbers. */
export function objectNameBase(object: SheetObject): string {
  if (object.kind === 'chart') return 'Chart';
  if (object.kind === 'textBox') return 'Text Box';
  switch (object.kept) {
    case 'picture':
      return 'Picture';
    case 'text box':
      return 'Text Box';
    case 'chart':
      return 'Chart';
    case 'shape':
      return 'Shape';
    case 'object':
      return 'Object';
  }
}

/** `base N` with the lowest N ≥ 1 not taken on the sheet, case ignored. */
export function nextObjectName(objects: readonly SheetObject[], base: string): string {
  const taken = new Set(objects.map((o) => o.name.toLowerCase()));
  for (let n = 1; ; n++) {
    const name = `${base} ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

export function findObject(objects: readonly SheetObject[], name: string): SheetObject | undefined {
  const key = name.toLowerCase();
  return objects.find((o) => o.name.toLowerCase() === key);
}

/**
 * A frame that keeps the rules: the anchor on the sheet, the offset at least 0 and the size at
 * least `MIN_OBJECT_SIZE`. Non-finite numbers become the nearest allowed value.
 */
export function normalizeFrame(frame: ObjectFrame): ObjectFrame {
  const finite = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);
  return {
    row: Math.min(SheetDimensions.maxRows - 1, Math.max(0, Math.trunc(finite(frame.row, 0)))),
    column: Math.min(SheetDimensions.maxColumns - 1, Math.max(0, Math.trunc(finite(frame.column, 0)))),
    x: Math.max(0, finite(frame.x, 0)),
    y: Math.max(0, finite(frame.y, 0)),
    width: Math.max(MIN_OBJECT_SIZE, finite(frame.width, MIN_OBJECT_SIZE)),
    height: Math.max(MIN_OBJECT_SIZE, finite(frame.height, MIN_OBJECT_SIZE)),
  };
}

/**
 * A copy of `object` called `name`. A copied chart is a new embedded object (its `objectName` is
 * cleared, so the writer gives it a directory of its own) and is written fresh, not from `source`.
 * A copied text box shares its immutable box and source with the original, so an unedited copy is
 * written as the original was read.
 */
export function copyObject(
  object: SheetObject,
  name: string,
  frame: ObjectFrame = object.frame,
): SheetObject {
  if (object.kind === 'chart')
    return { ...object, name, frame, chart: { ...cloneChart(object.chart), objectName: '' }, source: null };
  return { ...object, name, frame };
}

/** What breaks the rules of a sheet's object list, or null: unique names, frames that keep the rules. */
export function objectsProblem(objects: readonly SheetObject[]): string | null {
  const names = new Set<string>();
  for (const o of objects) {
    const key = o.name.toLowerCase();
    if (o.name.trim() === '') return 'an object has no name';
    if (names.has(key)) return `two objects are called ${o.name}`;
    names.add(key);
    const f = o.frame;
    const n = normalizeFrame(f);
    if (
      n.row !== f.row ||
      n.column !== f.column ||
      n.x !== f.x ||
      n.y !== f.y ||
      n.width !== f.width ||
      n.height !== f.height
    )
      return `${o.name} has a frame outside the rules`;
    if (o.kind === 'textBox') {
      const problem = textBoxProblem(o.box);
      if (problem) return `${o.name}: ${problem}`;
    }
  }
  return null;
}
