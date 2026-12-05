import {
  cleanFormat,
  DEFAULT_RUN_SIZE,
  paragraphText,
  type BoxPaint,
  type ParagraphAlign,
  type RunFormat,
  type TextBox,
  type TextLine,
  type TextPosition,
  type TextRun,
} from '@cellestra/core';
import { cssFamily } from '../grid/cellText.ts';

/**
 * How a text box is drawn in the page, and how a place in that drawing maps back to the model
 * (PRD §8.22). The editor draws its DOM from the model only; these functions read a DOM point as a
 * `TextPosition` and back. They work on anything shaped like a DOM node, so they are tested without a
 * browser.
 *
 * The drawing: the text element holds one `<p data-p>` per paragraph, each run a `<span>`, a line
 * break inside a paragraph a `<br data-br>`. An empty paragraph, or one ending in a line break, ends
 * with a `<br data-filler>` that gives the empty line its height and counts as no text.
 */

/** pt to CSS px. */
export const PT_TO_PX = 4 / 3;

/** One piece of a run as drawn: text, or a line break. */
export type RunPiece = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'break' };

export interface RunView {
  readonly format: RunFormat;
  readonly pieces: readonly RunPiece[];
}

export interface ParagraphView {
  readonly align: ParagraphAlign;
  readonly bullet: boolean;
  readonly runs: readonly RunView[];
  /** Ends with an empty line that needs a filler to show. */
  readonly filler: boolean;
}

/** The paragraphs as they are drawn. */
export function paragraphViews(box: TextBox): ParagraphView[] {
  return box.paragraphs.map((p) => {
    const runs = p.runs
      .filter((run) => run.text !== '')
      .map((run): RunView => {
        const pieces: RunPiece[] = [];
        run.text.split('\n').forEach((text, i) => {
          if (i > 0) pieces.push({ kind: 'break' });
          if (text !== '') pieces.push({ kind: 'text', text });
        });
        return { format: run.format, pieces };
      });
    const text = paragraphText(p);
    return { align: p.align, bullet: p.bullet, runs, filler: text === '' || text.endsWith('\n') };
  });
}

/** A run's CSS. Keys a run doesn't set are left to the box, which carries the defaults. */
export function runStyle(format: RunFormat): Record<string, string> {
  const style: Record<string, string> = {};
  if (format.bold) style['font-weight'] = '700';
  if (format.italic) style['font-style'] = 'italic';
  const lines = [format.underline ? 'underline' : '', format.strikethrough ? 'line-through' : '']
    .filter(Boolean)
    .join(' ');
  if (lines) style['text-decoration'] = lines;
  if (format.font) style['font-family'] = cssFamily(format.font);
  if (format.size !== undefined) style['font-size'] = `${round(format.size * PT_TO_PX)}px`;
  if (format.color) style['color'] = format.color;
  return style;
}

const round = (n: number): number => Math.round(n * 1000) / 1000;

/** The box's own CSS: the default font, fill, border and vertical alignment. */
export function boxStyle(box: TextBox, font: string): Record<string, string> {
  return {
    'font-family': cssFamily(font),
    'font-size': `${round(DEFAULT_RUN_SIZE * PT_TO_PX)}px`,
    background: paint(box.fill, 'var(--cs-grid-canvas, #fff)'),
    'border-color': paint(box.border, 'var(--cs-grid-object-border, #8a8a8a)'),
    'border-style': box.border === 'none' ? 'none' : 'solid',
  };
}

function paint(value: BoxPaint, theme: string): string {
  if (value === 'none') return 'transparent';
  return value === 'theme' ? theme : value;
}

/** What a screen reader calls a text box (PRD §8.21): its first line, or its name when it has none. */
export function textBoxLabel(box: TextBox, name: string): string {
  const first = paragraphText(box.paragraphs[0]!).split('\n')[0]!.trim();
  return `Text box: ${first || name}`;
}

// ── DOM points ↔ text positions ─────────────────────────────────────────────

/** The part of a DOM node these functions read. A real `Node` is one. */
export interface DomNode {
  readonly nodeType: number;
  readonly nodeName: string;
  readonly childNodes: ArrayLike<DomNode>;
  readonly parentNode: DomNode | null;
  readonly nodeValue: string | null;
  getAttribute?(name: string): string | null;
}

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

const isText = (node: DomNode): boolean => node.nodeType === TEXT_NODE;
const attr = (node: DomNode, name: string): string | null =>
  node.nodeType === ELEMENT_NODE ? (node.getAttribute?.(name) ?? null) : null;
const isBreak = (node: DomNode): boolean => node.nodeName === 'BR' && attr(node, 'data-filler') === null;
const isFiller = (node: DomNode): boolean => node.nodeName === 'BR' && attr(node, 'data-filler') !== null;

/** The paragraph elements of the text element, in order. */
function paragraphsOf(root: DomNode): DomNode[] {
  return Array.from(root.childNodes).filter((n) => attr(n, 'data-p') !== null);
}

/** How many characters a node stands for: its text, 1 for a line break. */
function lengthOf(node: DomNode): number {
  if (isText(node)) return node.nodeValue?.length ?? 0;
  if (isBreak(node)) return 1;
  let n = 0;
  for (const child of Array.from(node.childNodes)) n += lengthOf(child);
  return n;
}

/** The characters before a DOM point inside `within`. */
function charsBefore(within: DomNode, node: DomNode, offset: number): number {
  let count = 0;
  let found = false;
  const visit = (n: DomNode): void => {
    if (found) return;
    if (n === node) {
      found = true;
      if (isText(n)) count += Math.min(offset, n.nodeValue?.length ?? 0);
      else {
        const children = Array.from(n.childNodes);
        for (let i = 0; i < Math.min(offset, children.length); i++) count += lengthOf(children[i]!);
      }
      return;
    }
    if (isText(n) || isBreak(n)) {
      count += lengthOf(n);
      return;
    }
    for (const child of Array.from(n.childNodes)) visit(child);
  };
  visit(within);
  return count;
}

/**
 * The text position of a DOM point (a selection's anchor or focus) inside the text element `root`, or
 * null when the point is outside it.
 */
export function positionOfPoint(root: DomNode, node: DomNode, offset: number): TextPosition | null {
  const paragraphs = paragraphsOf(root);
  if (paragraphs.length === 0) return null;
  if (node === root) {
    // Between paragraphs: the start of the one after the point, or the end of the last.
    const children = Array.from(root.childNodes).slice(0, offset);
    const before = children.filter((n) => attr(n, 'data-p') !== null).length;
    if (before >= paragraphs.length)
      return { paragraph: paragraphs.length - 1, offset: lengthOf(paragraphs[paragraphs.length - 1]!) };
    return { paragraph: before, offset: 0 };
  }
  let p: DomNode | null = node;
  while (p && p.parentNode !== root) p = p.parentNode;
  if (!p) return null;
  const index = paragraphs.indexOf(p);
  if (index < 0) return null;
  return { paragraph: index, offset: charsBefore(p, node, offset) };
}

/** The DOM point for a text position: in a text node where there is one, else between elements. */
export function pointOfPosition(root: DomNode, position: TextPosition): { node: DomNode; offset: number } {
  const paragraphs = paragraphsOf(root);
  const p = paragraphs[Math.min(Math.max(0, position.paragraph), paragraphs.length - 1)];
  if (!p) return { node: root, offset: 0 };
  let remaining = Math.max(0, position.offset);
  let result: { node: DomNode; offset: number } | null = null;
  const indexIn = (n: DomNode) => Array.from(n.parentNode!.childNodes).indexOf(n);
  const visit = (n: DomNode): void => {
    if (result) return;
    if (isText(n)) {
      const length = n.nodeValue?.length ?? 0;
      if (remaining <= length) result = { node: n, offset: remaining };
      else remaining -= length;
      return;
    }
    if (isBreak(n)) {
      if (remaining === 0) result = { node: n.parentNode!, offset: indexIn(n) };
      else remaining -= 1;
      return;
    }
    if (isFiller(n)) {
      result = { node: n.parentNode!, offset: indexIn(n) };
      return;
    }
    for (const child of Array.from(n.childNodes)) visit(child);
  };
  visit(p);
  return result ?? { node: p, offset: p.childNodes.length };
}

// ── Pasted HTML ─────────────────────────────────────────────────────────────

const SKIPPED = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'META', 'TEMPLATE', 'NOSCRIPT', 'svg', 'SVG']);
const BLOCKS = new Set([
  'P',
  'DIV',
  'LI',
  'UL',
  'OL',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'TR',
  'BLOCKQUOTE',
  'PRE',
  'TABLE',
  'SECTION',
  'ARTICLE',
  'HEADER',
  'FOOTER',
]);

/** A CSS declaration's value from an inline style, lower case. */
function cssValue(style: string, property: string): string | null {
  for (const part of style.split(';')) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    if (part.slice(0, colon).trim().toLowerCase() === property)
      return part
        .slice(colon + 1)
        .replace(/!important/i, '')
        .trim()
        .toLowerCase();
  }
  return null;
}

/** `#rgb`, `#rrggbb` or `rgb(…)` as `#rrggbb`; null for anything else (or full transparency). */
export function cssColor(value: string | null): string | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v);
  if (!rgb) return null;
  if (rgb[4] !== undefined && parseFloat(rgb[4]) === 0) return null;
  const hex = (n: string) => Math.min(255, Number(n)).toString(16).padStart(2, '0');
  return `#${hex(rgb[1]!)}${hex(rgb[2]!)}${hex(rgb[3]!)}`;
}

/** The format an element gives its text, on top of what it inherits. */
function formatOf(node: DomNode, inherited: RunFormat): RunFormat {
  const out: { -readonly [K in keyof RunFormat]?: RunFormat[K] } = { ...inherited };
  const name = node.nodeName.toUpperCase();
  if (name === 'B' || name === 'STRONG') out.bold = true;
  if (name === 'I' || name === 'EM') out.italic = true;
  if (name === 'U' || name === 'INS') out.underline = true;
  if (name === 'S' || name === 'STRIKE' || name === 'DEL') out.strikethrough = true;
  if (name === 'FONT') out.color = cssColor(attr(node, 'color')) ?? out.color;
  const style = attr(node, 'style') ?? '';
  const weight = cssValue(style, 'font-weight');
  if (weight) out.bold = weight === 'bold' || weight === 'bolder' || Number(weight) >= 600;
  const fontStyle = cssValue(style, 'font-style');
  if (fontStyle) out.italic = fontStyle === 'italic' || fontStyle === 'oblique';
  const decoration = cssValue(style, 'text-decoration') ?? cssValue(style, 'text-decoration-line');
  if (decoration) {
    out.underline = decoration.includes('underline');
    out.strikethrough = decoration.includes('line-through');
  }
  const color = cssColor(cssValue(style, 'color'));
  if (color) out.color = color;
  return out;
}

/**
 * Pasted HTML as lines of runs (PRD §8.22): only bold, italic, underline, strikethrough and colour
 * are kept. Each block and each line break starts a new line (a paragraph when pasted). Black text
 * takes the box's own colour, since pages mark most text black and the box may be dark.
 */
export function linesOfHtml(root: DomNode): TextLine[] {
  const lines: TextRun[][] = [[]];
  const current = () => lines[lines.length - 1]!;
  const newLine = () => lines.push([]);
  const visit = (node: DomNode, format: RunFormat, pre: boolean): void => {
    const name = node.nodeName.toUpperCase();
    if (isText(node)) {
      const raw = node.nodeValue ?? '';
      if (pre) {
        raw
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .forEach((text, i) => {
            if (i > 0) newLine();
            if (text) current().push({ text, format });
          });
        return;
      }
      let text = raw.replace(/\s+/g, ' ');
      if (current().length === 0) text = text.trimStart();
      if (text) current().push({ text, format });
      return;
    }
    if (node.nodeType !== ELEMENT_NODE && node.nodeType !== 9 && node.nodeType !== 11) return;
    if (SKIPPED.has(name) || SKIPPED.has(node.nodeName)) return;
    if (name === 'BR') {
      newLine();
      return;
    }
    const block = BLOCKS.has(name);
    if (block && current().length > 0) newLine();
    const inner = node.nodeType === ELEMENT_NODE ? formatOf(node, format) : format;
    for (const child of Array.from(node.childNodes)) visit(child, inner, pre || name === 'PRE');
    if (block && current().length > 0) newLine();
  };
  visit(root, {}, false);
  while (lines.length > 1 && lines[lines.length - 1]!.length === 0) lines.pop();
  return lines.map((line) => {
    const last = line[line.length - 1];
    if (last) line[line.length - 1] = { ...last, text: last.text.trimEnd() };
    return line
      .filter((run) => run.text !== '')
      .map((run) => {
        const format = cleanFormat(run.format);
        if (format.color !== '#000000') return { text: run.text, format };
        const rest: Record<string, unknown> = { ...format };
        delete rest['color'];
        return { text: run.text, format: rest as RunFormat };
      });
  });
}

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Lines of runs as the HTML Copy puts on the clipboard, with what `linesOfHtml` reads back. */
export function htmlOfLines(lines: readonly TextLine[]): string {
  return lines
    .map((line) => {
      const runs = line.map((run) => {
        const style = Object.entries(runStyle(run.format))
          .filter(([key]) => key !== 'font-family' && key !== 'font-size')
          .map(([key, value]) => `${key}: ${value}`)
          .join('; ');
        const text = run.text.split('\n').map(escapeHtml).join('<br>');
        return style ? `<span style="${escapeHtml(style)}">${text}</span>` : text;
      });
      return `<p>${runs.join('')}</p>`;
    })
    .join('');
}
