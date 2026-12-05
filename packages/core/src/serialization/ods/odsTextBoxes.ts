import {
  normalizeTextBox,
  type BoxPaint,
  type ParagraphAlign,
  type RunFormat,
  type RunFormatKey,
  type TextBox,
  type TextParagraph,
  type TextRun,
  type VerticalAlign,
} from '../../model/textBox.ts';
import { XmlElement, XmlText } from '../../xml/index.ts';
import { parseInvariantFloat, unquoteFamily } from './mapping/odsCellStyles.ts';
import { CM_PER_INCH } from './odsContentShared.ts';
import { parseLength, type DrawingStyleFamily } from './odsStyleIndex.ts';
import { CellestraNs, Draw, Fo, Office, Style, Svg, Text } from './odsXmlNames.ts';

/**
 * Reading text boxes from ODS (PRD §8.22): a `draw:frame` holding a `draw:text-box`, or
 * LibreOffice's rectangle with text (a `draw:custom-shape` of `draw:type="rectangle"`). Their
 * paragraphs, runs and the box's fill, border and vertical alignment come from the automatic text,
 * paragraph and graphic styles they name. The writing half is `odsTextBoxWrite.ts`.
 */

/** The styles a text box names, as the content reader indexes them (`OdsStyleIndex`). */
export interface TextBoxStyles {
  drawingStyle(family: DrawingStyleFamily, name: string | null, commonOnly?: boolean): XmlElement | null;
  fontFamily(name: string): string | null;
}

/**
 * The names of the automatic styles a save writes for text boxes start with this. A read drops
 * them (each save writes them again from the model), so they never pile up across saves.
 */
export const TEXT_BOX_STYLE_PREFIX = 'CellestraTb';

/**
 * Marks on a written graphic style: `cellestra:fill`/`cellestra:stroke` = `theme` where the box
 * uses the theme's colour (the colour written beside it is only what other readers show).
 */
export const THEME_FILL = CellestraNs('fill');
export const THEME_STROKE = CellestraNs('stroke');

/** How deep a `style:parent-style-name` chain may go before it is treated as a cycle. */
const MAX_STYLE_DEPTH = 32;
/** The most spaces one `text:s` may stand for. */
const MAX_SPACE_RUN = 65536;

/** What a custom-shape or frame may hold besides its text and still be a text box. */
const SHAPE_EXTRAS: ReadonlySet<string> = new Set([
  `${Svg.uri} title`,
  `${Svg.uri} desc`,
  `${Draw.uri} glue-point`,
  `${Office.uri} event-listeners`,
]);
const key = (e: XmlElement): string => `${e.uri} ${e.local}`;

type MutableFormat = { -readonly [K in RunFormatKey]?: RunFormat[K] | false };

export const OdsTextBoxes = {
  /**
   * The text box `element` holds, or null when it is not one Cellestra reads (then it stays a kept
   * object): a frame holding something besides one text box, a shape other than a rectangle, or
   * text holding something besides paragraphs and lists.
   */
  read(element: XmlElement, styles: TextBoxStyles): TextBox | null {
    const blocks = textBlocks(element);
    if (!blocks) return null;
    const graphic = chain(styles, 'graphic', element.attr(Draw('style-name')));
    const defaultGraphic = styles.drawingStyle('graphic', null);
    const shapeParagraph = chain(styles, 'paragraph', element.attr(Draw('text-style-name')));
    const base: MutableFormat = {};
    for (const style of graphic) {
      const props = style.element(Style('text-properties'));
      if (props) Object.assign(base, textFormat(props, styles));
    }
    for (const style of shapeParagraph) Object.assign(base, textFormatOf(style, styles));
    const align = alignOf([...graphic, ...shapeParagraph]) ?? 'left';

    const paragraphs: TextParagraph[] = [];
    const reader: BlockReader = { styles, base, align, paragraphs };
    for (const block of blocks) readBlock(reader, block, false);
    if (paragraphs.length === 0) return null;

    // Nearest style first; LibreOffice's default graphic style last (its fill shows in LibreOffice).
    const paints = [...graphic].reverse();
    if (defaultGraphic) paints.push(defaultGraphic);
    const graphicAttr = (name: ReturnType<typeof Draw>): string | null => {
      for (const style of paints) {
        const value = style.element(Style('graphic-properties'))?.attr(name);
        if (value !== null && value !== undefined) return value;
      }
      return null;
    };
    return normalizeTextBox({
      paragraphs,
      fill: paintOf(graphicAttr(THEME_FILL), graphicAttr(Draw('fill')), graphicAttr(Draw('fill-color'))),
      border: paintOf(
        graphicAttr(THEME_STROKE),
        graphicAttr(Draw('stroke')),
        graphicAttr(Svg('stroke-color')),
      ),
      verticalAlign: verticalOf(graphicAttr(Draw('textarea-vertical-align'))),
    });
  },
} as const;

/** The paragraphs and lists `element` holds as a text box, or null when it is not one. */
function textBlocks(element: XmlElement): XmlElement[] | null {
  let container: XmlElement;
  if (element.is(Draw('frame'))) {
    const children = element.elements();
    const boxes = children.filter((e) => e.is(Draw('text-box')));
    const box = boxes[0];
    if (!box || boxes.length > 1 || children.some((e) => e !== box && !SHAPE_EXTRAS.has(key(e)))) return null;
    container = box;
  } else if (element.is(Draw('custom-shape'))) {
    const geometry = element.elements(Draw('enhanced-geometry'));
    if (geometry.length !== 1 || geometry[0]!.attr(Draw('type')) !== 'rectangle') return null;
    container = element;
  } else {
    return null;
  }
  const blocks: XmlElement[] = [];
  for (const child of container.elements()) {
    if (isBlock(child)) blocks.push(child);
    else if (child.is(Text('soft-page-break'))) continue;
    else if (container === element && (child.is(Draw('enhanced-geometry')) || SHAPE_EXTRAS.has(key(child))))
      continue;
    else return null;
  }
  // A rectangle with no text is a drawing shape, not a text box.
  if (container === element && blocks.length === 0) return null;
  return blocks;
}

const isBlock = (e: XmlElement): boolean => e.is(Text('p')) || e.is(Text('h')) || e.is(Text('list'));

interface BlockReader {
  readonly styles: TextBoxStyles;
  readonly base: MutableFormat;
  readonly align: ParagraphAlign;
  readonly paragraphs: TextParagraph[];
}

/** A paragraph or a list (its items are bullets, nested lists too); a list header's are not. */
function readBlock(reader: BlockReader, block: XmlElement, bullet: boolean): void {
  if (block.is(Text('p')) || block.is(Text('h'))) {
    reader.paragraphs.push(readParagraph(reader, block, bullet));
    return;
  }
  if (!block.is(Text('list'))) return;
  for (const item of block.elements()) {
    const itemBullet = item.is(Text('list-item'));
    if (!itemBullet && !item.is(Text('list-header'))) continue;
    for (const child of item.elements()) if (isBlock(child)) readBlock(reader, child, itemBullet);
  }
}

function readParagraph(reader: BlockReader, p: XmlElement, bullet: boolean): TextParagraph {
  const { styles } = reader;
  const own = chain(styles, 'paragraph', p.attr(Text('style-name')));
  const format: MutableFormat = { ...reader.base };
  for (const style of own) Object.assign(format, textFormatOf(style, styles));
  const align = alignOf(own) ?? reader.align;

  const runs: TextRun[] = [{ text: '', format: finish(format) }];
  let atStart = true;
  /** Whether the last character is a space that white-space collapsing made (ODF 6.1.2). */
  let collapsed = false;
  // The first text replaces the empty run; `normalizeTextBox` merges runs alike.
  const emit = (text: string, runFormat: MutableFormat): void => {
    const run = { text, format: finish(runFormat) };
    if (runs.length === 1 && runs[0]!.text === '') runs[0] = run;
    else runs.push(run);
  };
  const stack: Array<{ e: XmlElement; i: number; format: MutableFormat }> = [{ e: p, i: 0, format }];
  while (stack.length > 0) {
    const top = stack[stack.length - 1]!;
    if (top.i >= top.e.nodes.length) {
      stack.pop();
      continue;
    }
    const node = top.e.nodes[top.i++]!;
    if (node instanceof XmlText) {
      let text = '';
      for (const c of node.value) {
        if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
          if (atStart || collapsed) continue;
          text += ' ';
          collapsed = true;
        } else {
          text += c;
          collapsed = false;
          atStart = false;
        }
      }
      if (text !== '') emit(text, top.format);
      continue;
    }
    if (!(node instanceof XmlElement)) continue;
    const literal = literalText(node);
    if (literal !== null) {
      emit(literal, top.format);
      atStart = false;
      collapsed = false;
      continue;
    }
    // Notes, annotations and drawings inside the text are not part of it.
    if (node.is(Text('note')) || node.is(Office('annotation')) || node.uri === Draw.uri) continue;
    let inner = top.format;
    if (node.is(Text('span'))) {
      inner = { ...top.format };
      for (const style of chain(styles, 'text', node.attr(Text('style-name'))))
        Object.assign(inner, textFormatOf(style, styles));
    }
    // Links, fields and other inline markup keep their text, as plain text.
    stack.push({ e: node, i: 0, format: inner });
  }
  if (collapsed) {
    const last = runs[runs.length - 1]!;
    runs[runs.length - 1] = { text: last.text.slice(0, -1), format: last.format };
  }
  return { runs, align, bullet };
}

/** `text:s`, `text:tab` and `text:line-break` as text; null for any other element. */
function literalText(node: XmlElement): string | null {
  if (node.uri !== Text.uri) return null;
  if (node.local === 'tab') return '\t';
  if (node.local === 'line-break') return '\n';
  if (node.local !== 's') return null;
  const t = node.attr(Text('c'))?.trim() ?? '';
  const n = /^\d+$/.test(t) ? Number(t) : 1;
  return ' '.repeat(Math.min(Math.max(1, n), MAX_SPACE_RUN));
}

/** A format with its switched-off keys taken out (`normalizeTextBox` cleans the rest). */
function finish(format: MutableFormat): RunFormat {
  const out: { -readonly [K in RunFormatKey]?: RunFormat[K] } = {};
  for (const k of Object.keys(format) as RunFormatKey[]) {
    const v = format[k];
    if (v !== false && v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/**
 * A style and its parents, the farthest parent first. A parent is a common style (ODF 16.2), so
 * only the first name may be an automatic one.
 */
function chain(styles: TextBoxStyles, family: DrawingStyleFamily, name: string | null): XmlElement[] {
  const out: XmlElement[] = [];
  let next = name;
  for (let depth = 0; next !== null && depth < MAX_STYLE_DEPTH; depth++) {
    const style = styles.drawingStyle(family, next, depth > 0);
    if (!style || out.includes(style)) break;
    out.unshift(style);
    next = style.attr(Style('parent-style-name'));
  }
  return out;
}

function textFormatOf(style: XmlElement, styles: TextBoxStyles): MutableFormat {
  const props = style.element(Style('text-properties'));
  return props ? textFormat(props, styles) : {};
}

/** What a `style:text-properties` says about a run; false where it switches a key off. */
function textFormat(props: XmlElement, styles: TextBoxStyles): MutableFormat {
  const out: MutableFormat = {};
  const weight = props.attr(Fo('font-weight'));
  if (weight !== null) out.bold = weight === 'bold' || Number(weight) >= 600;
  const style = props.attr(Fo('font-style'));
  if (style !== null) out.italic = style === 'italic' || style === 'oblique';
  const underline = props.attr(Style('text-underline-style'));
  if (underline !== null) out.underline = underline !== 'none';
  const through = props.attr(Style('text-line-through-style'));
  if (through !== null) out.strikethrough = through !== 'none';
  const fontName = props.attr(Style('font-name'));
  const family =
    fontName !== null ? (styles.fontFamily(fontName) ?? fontName) : props.attr(Fo('font-family'));
  if (family !== null && family.trim() !== '') out.font = unquoteFamily(family);
  const size = pointSize(props.attr(Fo('font-size')));
  if (size !== null) out.size = size;
  const color = props.attr(Fo('color'))?.toLowerCase();
  if (color && /^#[0-9a-f]{6}$/.test(color)) out.color = color;
  return out;
}

/** `12pt` or another length, in pt; null for a percentage or nonsense. */
function pointSize(value: string | null): number | null {
  if (value === null) return null;
  const t = value.trim().toLowerCase();
  if (t.endsWith('pt')) return parseInvariantFloat(t.slice(0, -2));
  const cm = parseLength(t);
  return cm === null ? null : (cm / CM_PER_INCH) * 72;
}

/** The last `fo:text-align` the styles set, nearest style last. */
function alignOf(styles: readonly XmlElement[]): ParagraphAlign | null {
  let align: ParagraphAlign | null = null;
  for (const style of styles) {
    const value = style.element(Style('paragraph-properties'))?.attr(Fo('text-align'));
    if (value === 'center') align = 'center';
    else if (value === 'end' || value === 'right') align = 'right';
    else if (value === 'start' || value === 'left' || value === 'justify') align = 'left';
  }
  return align;
}

/**
 * A fill or border: the theme's when marked so; none; else the colour (a fill or line that isn't
 * solid, a gradient or a dash, shows its colour). No colour anywhere is the theme's.
 */
function paintOf(theme: string | null, kind: string | null, color: string | null): BoxPaint {
  if (theme === 'theme') return 'theme';
  if (kind === 'none') return 'none';
  const hex = color?.trim().toLowerCase();
  return hex && /^#[0-9a-f]{6}$/.test(hex) ? (hex as BoxPaint) : 'theme';
}

function verticalOf(value: string | null): VerticalAlign {
  if (value === 'middle') return 'middle';
  if (value === 'bottom') return 'bottom';
  return 'top';
}
