import { cellKey } from '../../model/sheetDimensions.ts';
import { frameAt } from '../../model/objectGeometry.ts';
import {
  findObject,
  nextObjectName,
  normalizeFrame,
  objectNameBase,
  type KeptObjectKind,
  type ObjectFrame,
  type SheetObject,
} from '../../model/sheetObject.ts';
import type { Worksheet } from '../../model/worksheet.ts';
import { XmlElement } from '../../xml/index.ts';
import { OdsCharts } from './odsCharts.ts';
import { cmToPx, formatUpTo3, pxToCm } from './odsContentShared.ts';
import type { OdsPackage } from './odsPackage.ts';
import { parseLength } from './odsStyleIndex.ts';
import { OdsTextBoxes, type TextBoxStyles } from './odsTextBoxes.ts';
import { OdsTextBoxWrite, type AutomaticStyleSink } from './odsTextBoxWrite.ts';
import { CellestraNs, Draw, Svg, Table, Xlink } from './odsXmlNames.ts';

/**
 * Objects on a sheet in ODS (PRD §8.21). A frame or shape anchored to a cell sits inside that
 * cell's element, with `svg:x`/`svg:y` measured from the cell's corner; one anchored to the page
 * sits in the table's `table:shapes`, measured from the sheet's corner. Both are read as objects
 * anchored to a cell, and saved inside their anchor cell.
 */

/** A shape found while reading a table: in a cell (`row`, `column`), or in `table:shapes` (null). */
export interface ReadShape {
  readonly element: XmlElement;
  readonly anchor: { readonly row: number; readonly column: number } | null;
}

/**
 * Whether a child of a cell or of `table:shapes` is an object: a drawing element with a size and
 * no transform. A form control stays with its form (checkboxes are cells, PRD §8.19), and a line,
 * a group or a rotated shape, which have no box of their own, is kept where it was.
 */
export function isObjectShape(element: XmlElement): boolean {
  return (
    element.uri === Draw.uri &&
    element.local !== 'control' &&
    element.attr(Draw('transform')) === null &&
    lengthPx(element.attr(Svg('width'))) !== null &&
    lengthPx(element.attr(Svg('height'))) !== null
  );
}

function lengthPx(value: string | null): number | null {
  const cm = parseLength(value);
  return cm === null || !Number.isFinite(cm) ? null : cmToPx(cm);
}

function keptKind(element: XmlElement): KeptObjectKind {
  if (!element.is(Draw('frame'))) return 'shape';
  const parts = element.elements();
  if (parts.some((e) => e.is(Draw('text-box')))) return 'text box';
  if (parts.some((e) => e.is(Draw('object')) || e.is(Draw('object-ole')))) {
    const href = element.element(Draw('object'))?.attr(Xlink('href'));
    return href ? 'chart' : 'object';
  }
  if (parts.some((e) => e.is(Draw('image')))) return 'picture';
  return 'object';
}

/**
 * Turn the shapes read from one table into its objects, back to front by `draw:z-index` (then in
 * the order they were read). Each keeps its `draw:name` unless it has none or another took it.
 * Call once the table's rows and columns are read: a page-anchored shape needs their sizes.
 */
export function readObjects(
  sheet: Worksheet,
  shapes: readonly ReadShape[],
  pkg: OdsPackage | null,
  styles: TextBoxStyles,
): void {
  if (shapes.length === 0) return;
  const ordered = shapes
    .map((shape, index) => ({ shape, index, z: Number(shape.element.attr(Draw('z-index')) ?? NaN) }))
    .sort(
      (a, b) =>
        (Number.isFinite(a.z) ? a.z : Infinity) - (Number.isFinite(b.z) ? b.z : Infinity) ||
        a.index - b.index,
    );
  const objects: SheetObject[] = [];
  for (const { shape } of ordered) {
    const { element, anchor } = shape;
    const x = lengthPx(element.attr(Svg('x'))) ?? 0;
    const y = lengthPx(element.attr(Svg('y'))) ?? 0;
    const width = lengthPx(element.attr(Svg('width')))!;
    const height = lengthPx(element.attr(Svg('height')))!;
    const frame: ObjectFrame = anchor
      ? normalizeFrame({ row: anchor.row, column: anchor.column, x, y, width, height })
      : frameAt(sheet, { left: x, top: y, width, height });
    const object = readObject(element, frame, pkg, styles);
    const name = element.attr(Draw('name'))?.trim() ?? '';
    objects.push({
      ...object,
      name:
        name !== '' && !findObject(objects, name) ? name : nextObjectName(objects, objectNameBase(object)),
    });
  }
  sheet.objects = objects;
}

/** A chart Cellestra reads, a text box, or else a kept object. Named later. */
function readObject(
  element: XmlElement,
  frame: ObjectFrame,
  pkg: OdsPackage | null,
  styles: TextBoxStyles,
): SheetObject {
  const chart = OdsCharts.readChartObject(element, pkg);
  if (chart) return { kind: 'chart', name: '', frame, chart, source: element };
  const box = OdsTextBoxes.read(element, styles);
  if (box) return { kind: 'textBox', name: '', frame, box, source: element, read: box };
  return { kind: 'kept', name: '', frame, kept: keptKind(element), xml: element };
}

/**
 * Each object's `draw:frame` (or kept shape) for the cell it is anchored to, by `cellKey`. Call
 * after `OdsCharts.writeObjects`, which names each chart's object directory. A text box's
 * automatic styles go to `styles`.
 */
export function objectFrames(sheet: Worksheet, styles: AutomaticStyleSink): Map<number, XmlElement[]> {
  const frames = new Map<number, XmlElement[]>();
  sheet.objects.forEach((object, z) => {
    const element =
      object.kind === 'chart'
        ? chartFrame(object)
        : object.kind === 'textBox'
          ? OdsTextBoxWrite.element(object, styles)
          : object.xml.clone();
    placeFrame(element, object, z);
    const key = cellKey(object.frame.row, object.frame.column);
    const list = frames.get(key);
    if (list) list.push(element);
    else frames.set(key, [element]);
  });
  return frames;
}

function chartFrame(object: SheetObject & { kind: 'chart' }): XmlElement {
  const { chart, source } = object;
  const frame = source ? source.clone() : new XmlElement(Draw('frame'));
  let embedded = frame.element(Draw('object'));
  if (!embedded) {
    embedded = new XmlElement(Draw('object'))
      .setAttr(Xlink('type'), 'simple')
      .setAttr(Xlink('show'), 'embed')
      .setAttr(Xlink('actuate'), 'onLoad');
    frame.add(embedded);
  }
  embedded.setAttr(Xlink('href'), './' + chart.objectName);
  // The replacement picture and the ranges LibreOffice watches describe the chart as it was read;
  // an edited chart has neither until LibreOffice works them out again, rather than stale ones.
  if (source && !OdsCharts.unchangedSinceRead(source, chart)) {
    for (const image of frame.elements(Draw('image'))) frame.remove(image);
    embedded.setAttr(Draw('notify-on-update-of-ranges'), null);
  }
  return frame;
}

const cm = (px: number): string => formatUpTo3(pxToCm(px)) + 'cm';

/**
 * Anchor `element` to its cell, LibreOffice's "To cell": offset and size, and no end cell. An end
 * cell means "resize with cell", and LibreOffice would stretch the object to reach it with its own
 * row heights and column widths, which differ from Cellestra's for lines with no size in the file.
 */
function placeFrame(element: XmlElement, object: SheetObject, z: number): void {
  const { frame } = object;
  element
    .setAttr(Draw('name'), object.name)
    .setAttr(Draw('z-index'), z)
    .setAttr(Svg('x'), cm(frame.x))
    .setAttr(Svg('y'), cm(frame.y))
    .setAttr(Svg('width'), cm(frame.width))
    .setAttr(Svg('height'), cm(frame.height))
    .setAttr(Table('end-cell-address'), null)
    .setAttr(Table('end-x'), null)
    .setAttr(Table('end-y'), null)
    // Chart sheets, gone now, marked their frame; a file that had one shows its chart at A1.
    .setAttr(CellestraNs('chart-sheet'), null);
}

/** Take the object shapes out of a `table:shapes`; null when nothing else is left in it. */
export function takePageShapes(shapes: XmlElement, into: ReadShape[]): XmlElement | null {
  const rest = shapes.clone();
  for (const child of rest.elements()) {
    if (!isObjectShape(child)) continue;
    rest.remove(child);
    into.push({ element: child, anchor: null });
  }
  return rest.elements().length > 0 ? rest : null;
}
