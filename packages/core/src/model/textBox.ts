/**
 * What a text box holds (PRD §8.22): paragraphs of runs, and the box's own fill, border and
 * vertical alignment. Pure and immutable: every edit returns a new `TextBox`, so a box read from a
 * file can be told apart from an edited one by reference.
 */

/**
 * How a run looks. A key that is absent uses the box's default (the workbook's default font,
 * 11 pt, the theme's text colour, none of bold, italic, underline or strikethrough).
 */
export interface RunFormat {
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly strikethrough?: boolean;
  /** A font family name. */
  readonly font?: string;
  /** Size in pt, `MIN_RUN_SIZE` to `MAX_RUN_SIZE`. */
  readonly size?: number;
  /** `#rrggbb`, lower case. */
  readonly color?: string;
}

export type RunFormatKey = keyof RunFormat;

/** The keys that switch on and off: what Bold, Italic, Underline and Strikethrough toggle. */
export type RunToggle = 'bold' | 'italic' | 'underline' | 'strikethrough';

/** Text with one format. A line break inside a paragraph (Shift+Enter) is `\n` in the text. */
export interface TextRun {
  readonly text: string;
  readonly format: RunFormat;
}

export type ParagraphAlign = 'left' | 'center' | 'right';

export interface TextParagraph {
  /**
   * Never empty. Only an empty paragraph has an empty run, and that run's format is what typing
   * into the paragraph uses.
   */
  readonly runs: readonly TextRun[];
  readonly align: ParagraphAlign;
  /** A bullet item. */
  readonly bullet: boolean;
}

/** A box's fill or border: the theme's colour, none, or `#rrggbb`. */
export type BoxPaint = 'theme' | 'none' | `#${string}`;

export type VerticalAlign = 'top' | 'middle' | 'bottom';

export interface TextBox {
  /** At least one. */
  readonly paragraphs: readonly TextParagraph[];
  /** Default `theme`: the theme's background. */
  readonly fill: BoxPaint;
  /** A 1 px border. Default `theme`: the theme's border colour. */
  readonly border: BoxPaint;
  readonly verticalAlign: VerticalAlign;
}

/** A place in a box's text: a paragraph and a character offset into it (`\n` counts as one). */
export interface TextPosition {
  readonly paragraph: number;
  readonly offset: number;
}

/** From `start` to `end`, `start` never after `end`. Empty when they are equal. */
export interface TextRange {
  readonly start: TextPosition;
  readonly end: TextPosition;
}

export const MIN_RUN_SIZE = 6;
export const MAX_RUN_SIZE = 400;
/** The default box's size in px (PRD §8.22). */
export const DEFAULT_TEXT_BOX_WIDTH = 192;
export const DEFAULT_TEXT_BOX_HEIGHT = 96;
/** Padding inside the box, in px. */
export const TEXT_BOX_PADDING = 8;
/** A run's size when its format sets none, in pt. */
export const DEFAULT_RUN_SIZE = 11;

const FORMAT_KEYS: readonly RunFormatKey[] = [
  'bold',
  'italic',
  'underline',
  'strikethrough',
  'font',
  'size',
  'color',
];

const HEX = /^#[0-9a-f]{6}$/;

/** A format with the keys that are false, empty or out of range taken out. */
export function cleanFormat(format: RunFormat): RunFormat {
  const out: { -readonly [K in RunFormatKey]?: RunFormat[K] } = {};
  if (format.bold) out.bold = true;
  if (format.italic) out.italic = true;
  if (format.underline) out.underline = true;
  if (format.strikethrough) out.strikethrough = true;
  const font = format.font?.trim();
  if (font) out.font = font;
  if (format.size !== undefined && Number.isFinite(format.size))
    out.size = Math.min(MAX_RUN_SIZE, Math.max(MIN_RUN_SIZE, format.size));
  const color = format.color?.toLowerCase();
  if (color && HEX.test(color)) out.color = color;
  return out;
}

export function sameFormat(a: RunFormat, b: RunFormat): boolean {
  return FORMAT_KEYS.every((k) => a[k] === b[k]);
}

export function paragraphLength(paragraph: TextParagraph): number {
  let n = 0;
  for (const run of paragraph.runs) n += run.text.length;
  return n;
}

export function paragraphText(paragraph: TextParagraph): string {
  return paragraph.runs.map((r) => r.text).join('');
}

/** The box's text, paragraphs on their own lines (a line break inside one is a line too). */
export function plainText(box: TextBox): string {
  return box.paragraphs.map(paragraphText).join('\n');
}

export function emptyParagraph(
  format: RunFormat = {},
  align: ParagraphAlign = 'left',
  bullet = false,
): TextParagraph {
  return { runs: [{ text: '', format: cleanFormat(format) }], align, bullet };
}

/** A box of plain text: each line a paragraph, in the default format. */
export function textBoxOf(text = ''): TextBox {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return normalizeTextBox({
    paragraphs: lines.map((line) => ({ runs: [{ text: line, format: {} }], align: 'left', bullet: false })),
    fill: 'theme',
    border: 'theme',
    verticalAlign: 'top',
  });
}

/** `paragraph` with its runs merged and trimmed to the rules. */
export function normalizeParagraph(paragraph: TextParagraph): TextParagraph {
  const runs: TextRun[] = [];
  for (const run of paragraph.runs) {
    const format = cleanFormat(run.format);
    const last = runs[runs.length - 1];
    if (run.text === '') continue;
    if (last && sameFormat(last.format, format))
      runs[runs.length - 1] = { text: last.text + run.text, format };
    else runs.push({ text: run.text, format });
  }
  if (runs.length === 0) {
    // Keep the format of the first run, so an emptied paragraph types on in it.
    const first = paragraph.runs[0];
    runs.push({ text: '', format: cleanFormat(first?.format ?? {}) });
  }
  return { runs, align: paragraph.align, bullet: paragraph.bullet };
}

function paint(value: string): BoxPaint {
  if (value === 'theme' || value === 'none') return value;
  const lower = value.toLowerCase();
  return HEX.test(lower) ? (lower as BoxPaint) : 'theme';
}

/** `box` keeping its rules: at least one paragraph, each normalised, paints that are valid. */
export function normalizeTextBox(box: TextBox): TextBox {
  const paragraphs = box.paragraphs.length > 0 ? box.paragraphs.map(normalizeParagraph) : [emptyParagraph()];
  return {
    paragraphs,
    fill: paint(box.fill),
    border: paint(box.border),
    verticalAlign: box.verticalAlign,
  };
}

/** What breaks a box's rules (PRD §8.22), or null. */
export function textBoxProblem(box: TextBox): string | null {
  if (box.paragraphs.length === 0) return 'a text box has no paragraphs';
  for (const [i, p] of box.paragraphs.entries()) {
    if (p.runs.length === 0) return `paragraph ${i + 1} has no runs`;
    for (const [j, run] of p.runs.entries()) {
      if (run.text === '' && p.runs.length > 1) return `paragraph ${i + 1} has an empty run`;
      if (
        !sameFormat(run.format, cleanFormat(run.format)) ||
        Object.keys(run.format).length !== Object.keys(cleanFormat(run.format)).length
      )
        return `paragraph ${i + 1} run ${j + 1} has a format outside the rules`;
      const prev = p.runs[j - 1];
      if (prev && sameFormat(prev.format, run.format))
        return `paragraph ${i + 1} has two runs alike side by side`;
    }
  }
  if (paint(box.fill) !== box.fill) return 'the fill is not a colour';
  if (paint(box.border) !== box.border) return 'the border is not a colour';
  return null;
}

/** `position` moved inside the box: a real paragraph, an offset within it. */
export function clampPosition(box: TextBox, position: TextPosition): TextPosition {
  const paragraph = Math.min(box.paragraphs.length - 1, Math.max(0, Math.trunc(position.paragraph)));
  const length = paragraphLength(box.paragraphs[paragraph]!);
  return { paragraph, offset: Math.min(length, Math.max(0, Math.trunc(position.offset))) };
}

export function comparePositions(a: TextPosition, b: TextPosition): number {
  return a.paragraph - b.paragraph || a.offset - b.offset;
}

/** The range between two positions in either order, clamped to the box. */
export function rangeOf(box: TextBox, a: TextPosition, b: TextPosition = a): TextRange {
  const x = clampPosition(box, a);
  const y = clampPosition(box, b);
  return comparePositions(x, y) <= 0 ? { start: x, end: y } : { start: y, end: x };
}

export function isCollapsed(range: TextRange): boolean {
  return comparePositions(range.start, range.end) === 0;
}

/** From the box's first character to its last. */
export function wholeBox(box: TextBox): TextRange {
  const last = box.paragraphs.length - 1;
  return {
    start: { paragraph: 0, offset: 0 },
    end: { paragraph: last, offset: paragraphLength(box.paragraphs[last]!) },
  };
}

/** Whether two boxes hold the same text, formatting and style. An edit that gives back an equal box changed nothing. */
export function sameTextBox(a: TextBox, b: TextBox): boolean {
  if (a === b) return true;
  if (a.fill !== b.fill || a.border !== b.border || a.verticalAlign !== b.verticalAlign) return false;
  if (a.paragraphs.length !== b.paragraphs.length) return false;
  return a.paragraphs.every((p, i) => {
    const q = b.paragraphs[i]!;
    if (p.align !== q.align || p.bullet !== q.bullet || p.runs.length !== q.runs.length) return false;
    return p.runs.every((run, j) => {
      const other = q.runs[j]!;
      return run.text === other.text && sameFormat(run.format, other.format);
    });
  });
}
