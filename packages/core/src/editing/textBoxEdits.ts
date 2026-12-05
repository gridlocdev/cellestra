/**
 * The pure edits a text box's editor makes (PRD §8.22): typing, deleting, Enter, paste and formatting.
 * Each takes a box and a range and gives back a normalised box, plus where the caret goes. An edit that
 * changes nothing gives back the very same box object, so the app records no undo step for it.
 */
import {
  cleanFormat,
  isCollapsed,
  normalizeTextBox,
  paragraphLength,
  paragraphText,
  rangeOf,
  sameTextBox,
  type BoxPaint,
  type ParagraphAlign,
  type RunFormat,
  type RunFormatKey,
  type RunToggle,
  type TextBox,
  type TextParagraph,
  type TextPosition,
  type TextRange,
  type TextRun,
  type VerticalAlign,
} from '../model/textBox.ts';

/** A box after an edit, and where the caret goes. */
export interface TextEditResult {
  readonly box: TextBox;
  readonly caret: TextPosition;
}

/** A change to some format keys: a value sets the key, null clears it back to the box's default. */
export type RunFormatPatch = { readonly [K in RunFormatKey]?: RunFormat[K] | null };

/** What Format… sets on the box itself. */
export interface BoxStyle {
  readonly fill?: BoxPaint;
  readonly border?: BoxPaint;
  readonly verticalAlign?: VerticalAlign;
}

/** One pasted paragraph's runs. */
export type TextLine = readonly TextRun[];

type MutableFormat = { -readonly [K in RunFormatKey]?: RunFormat[K] };

/** `next`, or `box` itself when nothing changed. */
function keep(box: TextBox, next: TextBox): TextBox {
  return sameTextBox(box, next) ? box : next;
}

/** The runs of `runs` between two offsets, cut where needed, with no empty runs. */
function sliceRuns(runs: readonly TextRun[], from: number, to: number): TextRun[] {
  const out: TextRun[] = [];
  let at = 0;
  for (const run of runs) {
    const end = at + run.text.length;
    const text = run.text.slice(Math.max(0, from - at), Math.max(0, to - at));
    if (text !== '') out.push({ text, format: run.format });
    at = end;
  }
  return out;
}

function paragraphAt(box: TextBox, index: number): TextParagraph {
  return box.paragraphs[index]!;
}

/**
 * The typing format at `position` (PRD §8.22): the format of the character before it, or at the start of
 * a paragraph its first run's (an empty paragraph's empty run).
 */
function formatAt(box: TextBox, position: TextPosition): RunFormat {
  const { paragraph, offset } = rangeOf(box, position).start;
  const runs = paragraphAt(box, paragraph).runs;
  let at = 0;
  for (const run of runs) {
    at += run.text.length;
    if (offset <= at && offset > 0) return run.format;
  }
  return runs[0]!.format;
}

/**
 * Put `lines` where `range` was. The first line joins the text before the range and the last the text
 * after it; every paragraph made takes the first touched paragraph's align and bullet. A paragraph left
 * with no text keeps `emptyFormat` for typing, unless the line gave it an empty run of its own.
 */
function replaceRange(
  box: TextBox,
  range: TextRange,
  lines: readonly TextLine[],
  emptyFormat: RunFormat,
): TextEditResult {
  const { start, end } = rangeOf(box, range.start, range.end);
  const first = paragraphAt(box, start.paragraph);
  const last = paragraphAt(box, end.paragraph);
  const before = sliceRuns(first.runs, 0, start.offset);
  const after = sliceRuns(last.runs, end.offset, paragraphLength(last));
  const made = lines.map((line, i): TextParagraph => {
    const runs = [...(i === 0 ? before : []), ...line, ...(i === lines.length - 1 ? after : [])];
    return {
      runs: runs.length > 0 ? runs : [{ text: '', format: emptyFormat }],
      align: first.align,
      bullet: first.bullet,
    };
  });
  const paragraphs = [
    ...box.paragraphs.slice(0, start.paragraph),
    ...made,
    ...box.paragraphs.slice(end.paragraph + 1),
  ];
  const lastLine = lines[lines.length - 1] ?? [];
  const lastLength = lastLine.reduce((n, run) => n + run.text.length, 0);
  const caret = {
    paragraph: start.paragraph + lines.length - 1,
    offset: (lines.length === 1 ? start.offset : 0) + lastLength,
  };
  return { box: keep(box, normalizeTextBox({ ...box, paragraphs })), caret };
}

function deleteRange(box: TextBox, range: TextRange): TextEditResult {
  const r = rangeOf(box, range.start, range.end);
  if (isCollapsed(r)) return { box, caret: r.start };
  return replaceRange(box, r, [[]], formatAt(box, r.start));
}

/** Line breaks as `\n`, whatever the source used. */
function unifyBreaks(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** Replace `range` with `text` (`\n` is a line break), in `format` or the typing format at its start. */
function insertText(box: TextBox, range: TextRange, text: string, format?: RunFormat): TextEditResult {
  const r = rangeOf(box, range.start, range.end);
  const clean = unifyBreaks(text);
  if (clean === '') return deleteRange(box, r);
  const run = { text: clean, format: cleanFormat(format ?? formatAt(box, r.start)) };
  return replaceRange(box, r, [[run]], formatAt(box, r.start));
}

/** Enter: replace `range`, then start a new paragraph at the caret with the same align and bullet. */
function splitParagraph(box: TextBox, range: TextRange): TextEditResult {
  const r = rangeOf(box, range.start, range.end);
  return replaceRange(box, r, [[], []], formatAt(box, r.start));
}

/**
 * Paste: the first line joins the paragraph at the caret, the last joins what was after it, and the
 * ones between become paragraphs with the target paragraph's align and bullet (PRD §8.22).
 */
function insertParagraphs(box: TextBox, range: TextRange, lines: readonly TextLine[]): TextEditResult {
  const r = rangeOf(box, range.start, range.end);
  if (lines.length === 0) return deleteRange(box, r);
  const cleaned = lines.map((line) =>
    line.map((run) => ({ text: unifyBreaks(run.text), format: cleanFormat(run.format) })),
  );
  return replaceRange(box, r, cleaned, formatAt(box, r.start));
}

/** Plain text as lines to paste: one per line of the text (CRLF, CR or LF), each in `format`. */
function linesOfText(text: string, format: RunFormat = {}): TextLine[] {
  const clean = cleanFormat(format);
  return unifyBreaks(text)
    .split('\n')
    .map((line) => [{ text: line, format: clean }]);
}

/** UTF-16 units of the character just before `offset`: 2 for a surrogate pair (an emoji), else 1. */
function charBefore(text: string, offset: number): number {
  const low = text.charCodeAt(offset - 1);
  const high = text.charCodeAt(offset - 2);
  return offset >= 2 && low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff ? 2 : 1;
}

/** UTF-16 units of the character at `offset`. */
function charAt(text: string, offset: number): number {
  const high = text.charCodeAt(offset);
  const low = text.charCodeAt(offset + 1);
  return high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff ? 2 : 1;
}

/**
 * Backspace. A selection is deleted; otherwise the character before the caret goes, or at a paragraph's
 * start the paragraph joins the one before. At the start of a bullet item it turns the bullet off first
 * (PRD §8.22).
 */
function deleteBackward(box: TextBox, range: TextRange): TextEditResult {
  const r = rangeOf(box, range.start, range.end);
  if (!isCollapsed(r)) return deleteRange(box, r);
  const { paragraph, offset } = r.start;
  const current = paragraphAt(box, paragraph);
  if (offset > 0) {
    const from = { paragraph, offset: offset - charBefore(paragraphText(current), offset) };
    return deleteRange(box, { start: from, end: r.start });
  }
  if (current.bullet) return setBullets(box, r, false);
  if (paragraph === 0) return { box, caret: r.start };
  const previous = { paragraph: paragraph - 1, offset: paragraphLength(paragraphAt(box, paragraph - 1)) };
  return deleteRange(box, { start: previous, end: r.start });
}

/** Delete (⌦): like Backspace forwards; at a paragraph's end the next paragraph joins it. */
function deleteForward(box: TextBox, range: TextRange): TextEditResult {
  const r = rangeOf(box, range.start, range.end);
  if (!isCollapsed(r)) return deleteRange(box, r);
  const { paragraph, offset } = r.start;
  const current = paragraphAt(box, paragraph);
  const length = paragraphLength(current);
  if (offset < length) {
    const to = { paragraph, offset: offset + charAt(paragraphText(current), offset) };
    return deleteRange(box, { start: r.start, end: to });
  }
  if (paragraph === box.paragraphs.length - 1) return { box, caret: r.start };
  return deleteRange(box, { start: r.start, end: { paragraph: paragraph + 1, offset: 0 } });
}

/**
 * Visit what a formatting command covers: each run piece inside `range`, and the empty run of each empty
 * paragraph the range touches (so formatting an empty box, or the caret in an empty paragraph, sets what
 * typing will use).
 */
function formatsIn(box: TextBox, range: TextRange): RunFormat[] {
  const { start, end } = range;
  const out: RunFormat[] = [];
  for (let i = start.paragraph; i <= end.paragraph; i++) {
    const p = paragraphAt(box, i);
    const length = paragraphLength(p);
    if (length === 0) {
      out.push(p.runs[0]!.format);
      continue;
    }
    const from = i === start.paragraph ? start.offset : 0;
    const to = i === end.paragraph ? end.offset : length;
    for (const run of sliceRuns(p.runs, from, to)) out.push(run.format);
  }
  return out;
}

/** `box` with `change` applied to every format `formatsIn` would visit. */
function mapFormats(box: TextBox, range: TextRange, change: (format: RunFormat) => RunFormat): TextBox {
  const { start, end } = range;
  const paragraphs = box.paragraphs.map((p, i): TextParagraph => {
    if (i < start.paragraph || i > end.paragraph) return p;
    const length = paragraphLength(p);
    if (length === 0) return { ...p, runs: [{ text: '', format: cleanFormat(change(p.runs[0]!.format)) }] };
    const from = i === start.paragraph ? start.offset : 0;
    const to = i === end.paragraph ? end.offset : length;
    if (from === to) return p;
    const inside = sliceRuns(p.runs, from, to).map((run) => ({
      text: run.text,
      format: cleanFormat(change(run.format)),
    }));
    return { ...p, runs: [...sliceRuns(p.runs, 0, from), ...inside, ...sliceRuns(p.runs, to, length)] };
  });
  return keep(box, normalizeTextBox({ ...box, paragraphs }));
}

/**
 * The format the ribbon shows for `range`: the typing format for a caret, else each key only where every
 * character agrees (a toggle is on only when every character has it).
 */
function commonFormat(box: TextBox, range: TextRange): RunFormat {
  const r = rangeOf(box, range.start, range.end);
  const formats = isCollapsed(r) ? [] : formatsIn(box, r);
  const [first, ...rest] = formats;
  if (!first) return formatAt(box, r.start);
  const out: MutableFormat = { ...first };
  for (const format of rest) {
    for (const key of Object.keys(out) as RunFormatKey[]) if (out[key] !== format[key]) delete out[key];
  }
  return out;
}

/**
 * Bold, Italic, Underline or Strikethrough: on for the whole range unless every character already has it,
 * then off. A caret only changes an empty paragraph; elsewhere the app holds the pending typing format.
 */
function toggleFormat(box: TextBox, range: TextRange, key: RunToggle): TextBox {
  const r = rangeOf(box, range.start, range.end);
  const formats = formatsIn(box, r);
  if (formats.length === 0) return box;
  const on = !formats.every((format) => format[key] === true);
  return mapFormats(box, r, (format) => ({ ...format, [key]: on }));
}

/** Font, size or colour (or any key) over the range; null clears a key. Same caret rule as `toggleFormat`. */
function setFormat(box: TextBox, range: TextRange, patch: RunFormatPatch): TextBox {
  const r = rangeOf(box, range.start, range.end);
  return mapFormats(box, r, (format) => {
    const out: MutableFormat = { ...format };
    for (const key of Object.keys(patch) as RunFormatKey[]) {
      const value = patch[key];
      if (value === null) delete out[key];
      else if (value !== undefined) Object.assign(out, { [key]: value });
    }
    return out;
  });
}

/** `box` with `change` applied to every paragraph the range touches. */
function mapParagraphs(box: TextBox, range: TextRange, change: (p: TextParagraph) => TextParagraph): TextBox {
  const { start, end } = rangeOf(box, range.start, range.end);
  const paragraphs = box.paragraphs.map((p, i) =>
    i >= start.paragraph && i <= end.paragraph ? change(p) : p,
  );
  return keep(box, { ...box, paragraphs });
}

function setAlign(box: TextBox, range: TextRange, align: ParagraphAlign): TextBox {
  return mapParagraphs(box, range, (p) => ({ ...p, align }));
}

function setBullets(box: TextBox, range: TextRange, bullet: boolean): TextEditResult {
  return { box: mapParagraphs(box, range, (p) => ({ ...p, bullet })), caret: range.start };
}

/** Bullets (⌘⇧8): off when every touched paragraph is a bullet item, else on for all of them. */
function toggleBullets(box: TextBox, range: TextRange): TextBox {
  const { start, end } = rangeOf(box, range.start, range.end);
  const all = box.paragraphs.slice(start.paragraph, end.paragraph + 1).every((p) => p.bullet);
  return setBullets(box, { start, end }, !all).box;
}

/** Format…: the box's fill, border and vertical alignment. A paint that isn't valid becomes `theme`. */
function setBoxStyle(box: TextBox, style: BoxStyle): TextBox {
  const next = {
    ...box,
    fill: style.fill ?? box.fill,
    border: style.border ?? box.border,
    verticalAlign: style.verticalAlign ?? box.verticalAlign,
  };
  return keep(box, normalizeTextBox(next));
}

/** The text box edits of PRD §8.22. For a selected (not editing) box, pass `wholeBox(box)` as the range. */
export const TextBoxEdits = {
  formatAt,
  commonFormat,
  deleteRange,
  insertText,
  splitParagraph,
  insertParagraphs,
  linesOfText,
  deleteBackward,
  deleteForward,
  toggleFormat,
  setFormat,
  setAlign,
  toggleBullets,
  setBoxStyle,
};
