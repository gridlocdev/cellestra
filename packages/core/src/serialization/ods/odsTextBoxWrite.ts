import type { TextBoxObject } from '../../model/sheetObject.ts';
import {
  TEXT_BOX_PADDING,
  type BoxPaint,
  type RunFormat,
  type TextBox,
  type TextParagraph,
} from '../../model/textBox.ts';
import { XmlElement, XmlText, type XmlName } from '../../xml/index.ts';
import { appendParagraphText, formatUpTo3, pxToCm } from './odsContentShared.ts';
import { TEXT_BOX_STYLE_PREFIX, THEME_FILL, THEME_STROKE } from './odsTextBoxes.ts';
import { Draw, Fo, Style, Svg, Text } from './odsXmlNames.ts';

/**
 * Writing text boxes to ODS (PRD §8.22). A box still as it was read is its source element, as read;
 * an edited or new one is written from the model: paragraphs as `text:p` with `text:span` runs,
 * bullets in a `text:list`, and its formatting in automatic text, paragraph, list and graphic
 * styles named `CellestraTb…`. A box read as LibreOffice's rectangle with text stays a
 * `draw:custom-shape`, with its attributes and geometry kept and its text replaced.
 */

/** Where a save's automatic styles go: one per distinct `key`, named `prefix` and a number. */
export interface AutomaticStyleSink {
  automaticStyle(key: string, prefix: string, build: (name: string) => XmlElement): string;
}

/**
 * The light theme's colours (packages/ui's `--cs-bg` and `--cs-border`), written for a
 * box that uses the theme's so other readers show something like what Cellestra shows.
 */
const THEME_BACKGROUND = '#ffffff';
const THEME_BORDER = '#d9d9d9';
/** A 1 px border. */
const STROKE_WIDTH = '0.0264cm';

const cm = (px: number): string => formatUpTo3(pxToCm(px)) + 'cm';

/** What a shape keeps of its own when its text is written again. */
const KEPT_CHILDREN = new Set(['title', 'desc', 'glue-point', 'event-listeners', 'enhanced-geometry']);

/** A style name a save wrote for a text box (dropped on save: the model writes them again). */
export const isGeneratedTextBoxStyle = (style: XmlElement): boolean =>
  style.attr(Style('name'))?.startsWith(TEXT_BOX_STYLE_PREFIX) ?? false;

/** Whether `element` or anything in it names a style an earlier save wrote for a text box. */
function namesGeneratedStyle(element: XmlElement): boolean {
  for (const e of [element, ...element.descendants()])
    for (const a of e.attributes)
      if (a.name.local.endsWith('style-name') && a.value.startsWith(TEXT_BOX_STYLE_PREFIX)) return true;
  return false;
}

export const OdsTextBoxWrite = {
  /**
   * The element for `object`, before its anchor, position, size and name are set. A box read from
   * a file and not edited since is its source; one whose source names styles an earlier save
   * wrote is written again, since those styles are.
   */
  element(object: TextBoxObject, sink: AutomaticStyleSink): XmlElement {
    const { source, box } = object;
    if (source && box === object.read && !namesGeneratedStyle(source)) return source.clone();
    const graphic = graphicStyle(box, sink);
    const blocks = textBlocks(box, sink);
    if (source?.is(Draw('custom-shape'))) {
      const shape = source.clone();
      shape.setAttr(Draw('style-name'), graphic).setAttr(Draw('text-style-name'), null);
      const kept = shape.elements().filter((e) => KEPT_CHILDREN.has(e.local));
      for (const node of [...shape.nodes]) shape.remove(node);
      // Schema order: title, description, event listeners, glue points, text, geometry.
      shape.add(...kept.filter((e) => e.local !== 'enhanced-geometry'), ...blocks);
      shape.add(...kept.filter((e) => e.local === 'enhanced-geometry'));
      return shape;
    }
    const frame = source?.is(Draw('frame')) ? source.clone() : new XmlElement(Draw('frame'));
    const oldBox = frame.element(Draw('text-box'));
    const textBox = new XmlElement(Draw('text-box'));
    for (const a of oldBox?.attributes ?? []) textBox.setAttr(a.name, a.value);
    const kept = frame.elements().filter((e) => e.local === 'title' || e.local === 'desc');
    for (const node of [...frame.nodes]) frame.remove(node);
    frame.setAttr(Draw('style-name'), graphic).setAttr(Draw('text-style-name'), null);
    frame.add(...kept, textBox.add(...blocks));
    return frame;
  },
} as const;

/** The box's paragraphs, bullet items grouped in a `text:list` each. */
function textBlocks(box: TextBox, sink: AutomaticStyleSink): XmlElement[] {
  const blocks: XmlElement[] = [];
  let list: XmlElement | null = null;
  for (const paragraph of box.paragraphs) {
    const p = paragraphElement(paragraph, sink);
    if (!paragraph.bullet) {
      list = null;
      blocks.push(p);
      continue;
    }
    if (!list) {
      list = new XmlElement(Text('list')).setAttr(Text('style-name'), listStyle(sink));
      blocks.push(list);
    }
    list.add(new XmlElement(Text('list-item'), p));
  }
  return blocks;
}

function paragraphElement(paragraph: TextParagraph, sink: AutomaticStyleSink): XmlElement {
  // An empty text node first: the paragraph is mixed content, never indented.
  const p = new XmlElement(Text('p'), new XmlText(''));
  // An empty paragraph keeps the format typing into it uses in its paragraph style.
  const first = paragraph.runs[0];
  const emptyFormat = paragraph.runs.length === 1 && first?.text === '' ? first.format : {};
  const text = textProperties(emptyFormat);
  if (paragraph.align !== 'left' || text.hasAttributes) {
    const align = paragraph.align === 'center' ? 'center' : paragraph.align === 'right' ? 'end' : 'start';
    const key = `paragraph:${align}:${JSON.stringify(emptyFormat)}`;
    p.setAttr(
      Text('style-name'),
      sink.automaticStyle(key, TEXT_BOX_STYLE_PREFIX + 'P', (name) =>
        new XmlElement(Style('style'))
          .setAttr(Style('name'), name)
          .setAttr(Style('family'), 'paragraph')
          .add(
            new XmlElement(Style('paragraph-properties')).setAttr(Fo('text-align'), align),
            text.hasAttributes ? text : null,
          ),
      ),
    );
  }
  for (const run of paragraph.runs) {
    if (run.text === '') continue;
    const style = textStyle(run.format, sink);
    const target =
      style === null ? p : new XmlElement(Text('span'), new XmlText('')).setAttr(Text('style-name'), style);
    run.text.split('\n').forEach((line, i) => {
      if (i > 0) target.add(new XmlElement(Text('line-break')));
      if (line !== '') appendParagraphText(target, line);
    });
    if (target !== p) p.add(target);
  }
  return p;
}

/** The automatic text style for a run's format; null for a run with none. */
function textStyle(format: RunFormat, sink: AutomaticStyleSink): string | null {
  const props = textProperties(format);
  if (!props.hasAttributes) return null;
  return sink.automaticStyle(`text:${JSON.stringify(format)}`, TEXT_BOX_STYLE_PREFIX + 'T', (name) =>
    new XmlElement(Style('style')).setAttr(Style('name'), name).setAttr(Style('family'), 'text').add(props),
  );
}

function textProperties(format: RunFormat): XmlElement {
  const props = new XmlElement(Style('text-properties'));
  if (format.bold) props.setAttr(Fo('font-weight'), 'bold');
  if (format.italic) props.setAttr(Fo('font-style'), 'italic');
  if (format.underline)
    props
      .setAttr(Style('text-underline-style'), 'solid')
      .setAttr(Style('text-underline-width'), 'auto')
      .setAttr(Style('text-underline-color'), 'font-color');
  if (format.strikethrough)
    props
      .setAttr(Style('text-line-through-style'), 'solid')
      .setAttr(Style('text-line-through-type'), 'single');
  if (format.font) props.setAttr(Fo('font-family'), quoteFamily(format.font));
  if (format.size !== undefined) props.setAttr(Fo('font-size'), `${formatUpTo3(format.size)}pt`);
  if (format.color) props.setAttr(Fo('color'), format.color);
  return props;
}

const quoteFamily = (family: string): string =>
  /[\s,'"]/.test(family) ? `'${family.replace(/'/g, '')}'` : family;

/** One bullet list style for every text box of the save. */
function listStyle(sink: AutomaticStyleSink): string {
  return sink.automaticStyle('list:bullet', TEXT_BOX_STYLE_PREFIX + 'L', (name) =>
    new XmlElement(Text('list-style')).setAttr(Style('name'), name).add(
      new XmlElement(Text('list-level-style-bullet'))
        .setAttr(Text('level'), 1)
        .setAttr(Text('bullet-char'), '•')
        .add(
          new XmlElement(Style('list-level-properties'))
            .setAttr(Text('list-level-position-and-space-mode'), 'label-alignment')
            .add(
              new XmlElement(Style('list-level-label-alignment'))
                .setAttr(Text('label-followed-by'), 'listtab')
                .setAttr(Fo('text-indent'), '-0.3cm')
                .setAttr(Fo('margin-left'), '0.6cm'),
            ),
        ),
    ),
  );
}

/**
 * The box's fill, border, padding and vertical alignment. A theme paint is written as the light
 * theme's colour and marked, so a read gives `theme` again. The box's text defaults are not
 * written: LibreOffice ignores a frame's graphic and paragraph text defaults, and shows its own.
 */
function graphicStyle(box: TextBox, sink: AutomaticStyleSink): string {
  const key = `graphic:${box.fill}:${box.border}:${box.verticalAlign}`;
  return sink.automaticStyle(key, TEXT_BOX_STYLE_PREFIX + 'Gr', (name) => {
    const props = new XmlElement(Style('graphic-properties'));
    paint(props, box.fill, Draw('fill'), Draw('fill-color'), THEME_FILL, THEME_BACKGROUND);
    paint(props, box.border, Draw('stroke'), Svg('stroke-color'), THEME_STROKE, THEME_BORDER);
    if (box.border !== 'none') props.setAttr(Svg('stroke-width'), STROKE_WIDTH);
    // LibreOffice reads the four sides, not the shorthand.
    for (const side of ['top', 'bottom', 'left', 'right'])
      props.setAttr(Fo(`padding-${side}`), cm(TEXT_BOX_PADDING));
    props
      .setAttr(Draw('textarea-vertical-align'), box.verticalAlign)
      .setAttr(Draw('auto-grow-height'), 'false')
      .setAttr(Draw('auto-grow-width'), 'false')
      .setAttr(Fo('wrap-option'), 'wrap');
    return new XmlElement(Style('style'))
      .setAttr(Style('name'), name)
      .setAttr(Style('family'), 'graphic')
      .add(props);
  });
}

function paint(
  props: XmlElement,
  value: BoxPaint,
  kind: XmlName,
  color: XmlName,
  mark: XmlName,
  theme: string,
): void {
  if (value === 'none') {
    props.setAttr(kind, 'none');
    return;
  }
  props.setAttr(kind, 'solid').setAttr(color, value === 'theme' ? theme : value);
  if (value === 'theme') props.setAttr(mark, 'theme');
}
