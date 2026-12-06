import {
  approximateTextMeasurer,
  CellAddress,
  chartFrameBeside,
  cleanFormat,
  DEFAULT_TEXT_BOX_HEIGHT,
  DEFAULT_TEXT_BOX_WIDTH,
  findObject,
  MAX_RUN_SIZE,
  MIN_RUN_SIZE,
  normalizeTextBox,
  ObjectEditCommands,
  plainText,
  TextBoxEditCommands,
  TextBoxEdits,
  textBoxHeight,
  textBoxOf,
  wholeBox,
  type BoxPaint,
  type ObjectFrame,
  type ParagraphAlign,
  type RunFormat,
  type RunFormatPatch,
  type TextBox,
  type TextBoxObject,
  type TextParagraph,
  type VerticalAlign,
  type Workbook,
  type Worksheet,
} from '@cellestra/core';
import { pickSheet, resolveCell } from '../infra/cells.ts';
import type { EditSession } from '../infra/editSession.ts';
import { CliError } from '../infra/errors.ts';
import { Op } from './apply.ts';
import { parseSize } from './chartOps.ts';
import { describeObject } from './objectOps.ts';

/**
 * Text boxes from the command line (PRD §8.22): the `textbox`, `textbox-update` and
 * `textbox-remove` ops of `apply`, which the `textbox` verbs also run. Formatting given to an op
 * applies to all of the box's text, as it does to a selected box in the app.
 */

/** A text box found by sheet and name: what `textbox show|update|remove` act on. */
export interface FoundTextBox {
  readonly sheet: Worksheet;
  readonly object: TextBoxObject;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The text box called `name` on `sheet`. Without a name, the sheet's only text box; without a
 * sheet, the box of that name on any sheet, or the workbook's only text box.
 */
export function findTextBox(workbook: Workbook, sheetName: string | null, name: string | null): FoundTextBox {
  if (sheetName !== null) pickSheet(workbook, sheetName); // names the sheet in the error
  const boxes: FoundTextBox[] = [];
  for (const sheet of workbook.worksheets) {
    if (sheetName !== null && sheet.name.toLowerCase() !== sheetName.toLowerCase()) continue;
    for (const object of sheet.objects) if (object.kind === 'textBox') boxes.push({ sheet, object });
  }
  const wanted = name?.trim().toLowerCase() ?? null;
  const matches = wanted === null ? boxes : boxes.filter((b) => b.object.name.toLowerCase() === wanted);
  if (matches.length === 1) return matches[0]!;
  const where = sheetName === null ? 'the workbook' : `'${sheetName}'`;
  const listed = (list: readonly FoundTextBox[]): string =>
    list.map((b) => `${b.sheet.name}/${b.object.name}`).join(', ');
  if (matches.length === 0) {
    const there = boxes.length === 0 ? 'It has no text boxes.' : `Text boxes there: ${listed(boxes)}.`;
    throw new CliError(
      name === null
        ? `There is no text box on ${where}.`
        : `There is no text box called '${name}' on ${where}. ${there}`,
    );
  }
  throw new CliError(
    `${where} has ${matches.length} text boxes${name === null ? '' : ` called '${name}'`}: name one with --sheet and --name (${listed(matches)}).`,
  );
}

/** Everything a text box is, as JSON: what `textbox show --json` prints and `--from` reads back. */
export function describeTextBox({ sheet, object }: FoundTextBox): Record<string, unknown> {
  const { box } = object;
  return {
    ...describeObject(sheet, object),
    text: plainText(box),
    paragraphs: box.paragraphs.map((p) => ({
      align: p.align,
      bullet: p.bullet,
      runs: p.runs.map((run) => ({ text: run.text, format: run.format })),
    })),
    fill: box.fill,
    border: box.border,
    valign: box.verticalAlign,
  };
}

/** The `textbox*` ops of `apply`, which the `textbox` verbs also run. */
export function runTextBoxOp(session: EditSession, kind: string, op: Op): void {
  if (kind === 'textbox') return addTextBox(session, op);
  const { sheet, object } = findTextBox(session.workbook, op.string('sheet'), op.string('name'));
  session.field('sheet', sheet.name);
  session.field('name', object.name);
  if (kind === 'textbox-remove') {
    session.apply(ObjectEditCommands.remove(sheet.name, [object.name]));
    session.note(`Removed text box '${object.name}' from ${sheet.name}.`);
    return;
  }
  const content = contentOf(op, object.box);
  const styled = styleBox(content ?? object.box, op);
  if (content === null && !styled.asked)
    throw new CliError('Say what to change: "text", "box", or a format such as "bold", "font" or "fill".');
  session.apply(TextBoxEditCommands.set(sheet.name, object.name, styled.box));
  // As in the app, the box grows taller as its text needs and never shrinks by itself.
  const needed = textBoxHeight(styled.box, object.frame.width, approximateTextMeasurer);
  if (needed > object.frame.height) {
    const frame = { ...object.frame, height: needed };
    session.apply(ObjectEditCommands.setFrames(sheet.name, new Map([[object.name, frame]]), 'Resize Object'));
  }
  session.note(`Updated text box '${object.name}' on ${sheet.name}.`);
}

function addTextBox(session: EditSession, op: Op): void {
  const wb = session.workbook;
  const sheet = pickSheet(wb, op.string('sheet'));
  const name = op.string('name')?.trim() ?? '';
  if (name !== '' && findObject(sheet.objects, name))
    throw new CliError(`There is already an object called '${name}' on ${sheet.name}.`);
  const content = contentOf(op, null);
  if (content === null) throw new CliError('needs "text" (or "box").');
  const { box } = styleBox(content, op);
  const sized = op.string('size');
  const given = parseSize(sized, { width: DEFAULT_TEXT_BOX_WIDTH, height: DEFAULT_TEXT_BOX_HEIGHT });
  // The default box grows taller to show all its text, as one typed into in the app does; a size
  // given is kept, with a note when the text runs past its bottom edge.
  const needed = textBoxHeight(box, given.width, approximateTextMeasurer);
  const size = (sized ?? '').trim() === '' ? { ...given, height: Math.max(given.height, needed) } : given;
  if (needed > size.height)
    session.note(
      `The text needs about ${needed} px of height; the box is ${size.height} px, so its end is cut off.`,
    );
  let frame: ObjectFrame;
  const at = op.string('at');
  if (at !== null) {
    const { address } = resolveCell(wb, at, sheet.name);
    frame = { row: address.row, column: address.column, x: 0, y: 0, ...size };
  } else {
    // Beside the sheet's data, as a chart goes; at A1 on an empty sheet.
    const used = sheet.getUsedRange();
    const beside = used ? chartFrameBeside(sheet, used) : { row: 0, column: 0, x: 0, y: 0 };
    frame = { row: beside.row, column: beside.column, x: beside.x, y: beside.y, ...size };
  }
  const inserted = TextBoxEditCommands.insert(wb, sheet.name, {
    frame,
    box,
    ...(name !== '' ? { name } : {}),
  });
  session.apply(inserted.command);
  const cell = CellAddress.of(frame.row, frame.column).toString();
  session.field('sheet', sheet.name);
  session.field('name', inserted.name);
  session.field('at', cell);
  session.note(`Added text box '${inserted.name}' on ${sheet.name} at ${cell}.`);
}

/**
 * The text an op gives, as a box: `box` (rich text, as `textbox show --json` prints it) or `text`
 * (a paragraph per line). Replacing the text of `current` keeps its first run's format and its first
 * paragraph's align and bullet. Null when the op gives neither.
 */
function contentOf(op: Op, current: TextBox | null): TextBox | null {
  const text = op.string('text');
  const rich = op.has('box');
  if (rich && text !== null) throw new CliError('Give "text" or "box", not both.');
  if (rich) return richBox(op.raw('box'));
  if (text === null) return null;
  if (current === null) return textBoxOf(text);
  const format = current.paragraphs[0]?.runs[0]?.format ?? {};
  return TextBoxEdits.insertParagraphs(current, wholeBox(current), TextBoxEdits.linesOfText(text, format))
    .box;
}

/** `box` with the op's formatting applied to all of its text and to the box itself. */
function styleBox(box: TextBox, op: Op): { box: TextBox; asked: boolean } {
  let next = box;
  let asked = false;
  const patch = formatPatch(op, 'fontSize');
  if (Object.keys(patch).length > 0) {
    next = TextBoxEdits.setFormat(next, wholeBox(next), patch);
    asked = true;
  }
  const align = op.string('align');
  if (align !== null) {
    next = TextBoxEdits.setAlign(next, wholeBox(next), parseAlign(align));
    asked = true;
  }
  const bullets = op.bool('bullets');
  if (bullets !== null) {
    next = normalizeTextBox({ ...next, paragraphs: next.paragraphs.map((p) => ({ ...p, bullet: bullets })) });
    asked = true;
  }
  const fill = op.string('fill');
  const border = op.string('border');
  const valign = op.string('valign') ?? op.string('verticalAlign');
  if (fill !== null || border !== null || valign !== null) {
    next = TextBoxEdits.setBoxStyle(next, {
      ...(fill !== null ? { fill: parsePaint(fill, 'fill') } : {}),
      ...(border !== null ? { border: parsePaint(border, 'border') } : {}),
      ...(valign !== null ? { verticalAlign: parseValign(valign) } : {}),
    });
    asked = true;
  }
  return { box: next, asked };
}

type MutablePatch = { -readonly [K in keyof RunFormatPatch]: RunFormatPatch[K] };

/**
 * The run format keys an op gives. `font`, the size and `color` take null or "default" to go back to
 * the box's default. The size is `fontSize` on an op (its `size` is the box's) and `size` in a run.
 */
function formatPatch(op: Op, sizeKey: 'fontSize' | 'size'): RunFormatPatch {
  const patch: MutablePatch = {};
  for (const key of ['bold', 'italic', 'underline', 'strikethrough'] as const) {
    const on = op.bool(key);
    if (on !== null) patch[key] = on;
  }
  const font = clearable(op, 'font');
  if (font !== undefined) {
    if (font !== null && font.trim() === '') throw new CliError('"font" must name a font.');
    patch.font = font?.trim() ?? null;
  }
  const size = clearable(op, sizeKey);
  if (size !== undefined) {
    const pt = size === null ? null : op.number(sizeKey);
    if (pt !== null && !(pt >= MIN_RUN_SIZE && pt <= MAX_RUN_SIZE))
      throw new CliError(`"${sizeKey}" must be ${MIN_RUN_SIZE} to ${MAX_RUN_SIZE} pt, not ${pt}.`);
    patch.size = pt;
  }
  const color = clearable(op, 'color');
  if (color !== undefined) {
    if (color !== null && !/^#[0-9a-f]{6}$/i.test(color.trim()))
      throw new CliError(`"color" must be a #RRGGBB color or default, not '${color}'.`);
    patch.color = color?.trim().toLowerCase() ?? null;
  }
  return patch;
}

/** Absent: undefined. Null or "default": null (back to the box's default). Else the text. */
function clearable(op: Op, name: string): string | null | undefined {
  if (!op.present(name)) return undefined;
  const value = op.string(name);
  return value === null || value.trim().toLowerCase() === 'default' ? null : value;
}

function parseAlign(text: string): ParagraphAlign {
  switch (text.trim().toLowerCase()) {
    case 'left':
      return 'left';
    case 'center':
    case 'centre':
      return 'center';
    case 'right':
      return 'right';
    default:
      throw new CliError(`Unknown align '${text}'. Use left, center or right.`);
  }
}

function parseValign(text: string): VerticalAlign {
  switch (text.trim().toLowerCase()) {
    case 'top':
      return 'top';
    case 'middle':
    case 'center':
    case 'centre':
      return 'middle';
    case 'bottom':
      return 'bottom';
    default:
      throw new CliError(`Unknown valign '${text}'. Use top, middle or bottom.`);
  }
}

function parsePaint(text: string, field: string): BoxPaint {
  const t = text.trim().toLowerCase();
  if (t === 'theme' || t === 'none') return t;
  if (/^#[0-9a-f]{6}$/.test(t)) return t as BoxPaint;
  throw new CliError(`"${field}" must be theme, none or a #RRGGBB color, not '${text}'.`);
}

/** A rich-text box from JSON: `{"paragraphs": [{"runs": [{"text", "format"}], "align", "bullet"}], "fill", "border", "valign"}`. */
function richBox(value: unknown): TextBox {
  const where = '"box"';
  if (!isRecord(value) || !Array.isArray(value.paragraphs) || value.paragraphs.length === 0)
    throw new CliError(
      `${where} must be an object with a non-empty "paragraphs" array, as \`textbox show --json\` prints it.`,
    );
  const paragraphs = value.paragraphs.map((p: unknown, i): TextParagraph => {
    const at = `paragraph ${i + 1}`;
    if (!isRecord(p)) throw new CliError(`${where}: ${at} must be an object.`);
    const runs = typeof p.text === 'string' && p.runs === undefined ? [{ text: p.text }] : p.runs;
    if (!Array.isArray(runs) || runs.length === 0)
      throw new CliError(`${where}: ${at} needs "runs": [{"text": "…", "format": {…}}].`);
    if (p.bullet !== undefined && typeof p.bullet !== 'boolean')
      throw new CliError(`${where}: ${at}'s "bullet" must be true or false.`);
    return {
      runs: runs.map((run: unknown, j) => {
        if (!isRecord(run) || typeof run.text !== 'string')
          throw new CliError(`${where}: ${at} run ${j + 1} needs "text".`);
        const format = run.format === undefined ? {} : run.format;
        if (!isRecord(format))
          throw new CliError(`${where}: ${at} run ${j + 1}'s "format" must be an object.`);
        return {
          text: run.text.replace(/\r\n?|\n/g, '\n'),
          format: runFormat(new Op(JSON.parse(JSON.stringify(format)), 0)),
        };
      }),
      align: typeof p.align === 'string' ? parseAlign(p.align) : 'left',
      bullet: p.bullet === true,
    };
  });
  const paint = (key: 'fill' | 'border'): BoxPaint => {
    const v = value[key];
    if (v === undefined || v === null) return 'theme';
    if (typeof v !== 'string') throw new CliError(`${where}: "${key}" must be theme, none or #RRGGBB.`);
    return parsePaint(v, key);
  };
  const valign = value.valign ?? value.verticalAlign;
  if (valign !== undefined && typeof valign !== 'string')
    throw new CliError(`${where}: "valign" must be top, middle or bottom.`);
  return normalizeTextBox({
    paragraphs,
    fill: paint('fill'),
    border: paint('border'),
    verticalAlign: valign === undefined ? 'top' : parseValign(valign),
  });
}

/** A run's format from JSON, checked as an op's formatting is. */
function runFormat(op: Op): RunFormat {
  const p = formatPatch(op, 'size');
  return cleanFormat({
    bold: p.bold ?? undefined,
    italic: p.italic ?? undefined,
    underline: p.underline ?? undefined,
    strikethrough: p.strikethrough ?? undefined,
    font: p.font ?? undefined,
    size: p.size ?? undefined,
    color: p.color ?? undefined,
  });
}
