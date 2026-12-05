import { textBoxOf, TextBoxEdits, type TextBox } from '@cellestra/core';
import { describe, expect, it } from 'vitest';
import {
  boxStyle,
  cssColor,
  htmlOfLines,
  linesOfHtml,
  paragraphViews,
  pointOfPosition,
  positionOfPoint,
  runStyle,
  textBoxLabel,
  type DomNode,
} from '../src/objects/textBoxDom.ts';

/** A tiny DOM: enough of `Node` for the mapping functions. */
interface FakeNode extends DomNode {
  parentNode: FakeNode | null;
  readonly childNodes: FakeNode[];
}

function text(value: string): FakeNode {
  return { nodeType: 3, nodeName: '#text', childNodes: [], parentNode: null, nodeValue: value };
}

function el(name: string, attrs: Record<string, string> = {}, children: FakeNode[] = []): FakeNode {
  const node: FakeNode = {
    nodeType: 1,
    nodeName: name.toUpperCase(),
    childNodes: children,
    parentNode: null,
    nodeValue: null,
    getAttribute: (key) => attrs[key] ?? null,
  };
  for (const child of children) child.parentNode = node;
  return node;
}

/** The editor's drawing of `box`, built the way `drawText` builds it. */
function draw(box: TextBox): FakeNode {
  const paragraphs = paragraphViews(box).map((p) => {
    const children: FakeNode[] = p.runs.map((run) =>
      el(
        'span',
        {},
        run.pieces.map((piece) => (piece.kind === 'text' ? text(piece.text) : el('br', { 'data-br': '' }))),
      ),
    );
    if (p.filler) children.push(el('br', { 'data-filler': '' }));
    return el('p', { 'data-p': '' }, children);
  });
  return el('div', {}, paragraphs);
}

const at = (paragraph: number, offset: number) => ({ paragraph, offset });

/** "Hello world" with "world" bold, then a paragraph "a⏎b" (a line break), then an empty one. */
function sample(): TextBox {
  let box = textBoxOf('Hello world\na\nb\n');
  box = TextBoxEdits.toggleFormat(box, { start: at(0, 6), end: at(0, 11) }, 'bold');
  // Join "a" and "b" into one paragraph with a line break between them.
  box = TextBoxEdits.deleteRange(box, { start: at(1, 1), end: at(2, 0) }).box;
  return TextBoxEdits.insertText(box, { start: at(1, 1), end: at(1, 1) }, '\n').box;
}

describe('paragraphViews', () => {
  it('splits runs at line breaks and marks empty last lines for a filler', () => {
    const views = paragraphViews(sample());
    expect(views).toHaveLength(3);
    expect(views[0]!.runs.map((r) => r.format.bold ?? false)).toEqual([false, true]);
    expect(views[1]!.runs[0]!.pieces).toEqual([
      { kind: 'text', text: 'a' },
      { kind: 'break' },
      { kind: 'text', text: 'b' },
    ]);
    expect(views.map((v) => v.filler)).toEqual([false, false, true]);
  });

  it('a paragraph ending in a line break gets a filler for its empty last line', () => {
    const box = TextBoxEdits.insertText(textBoxOf('a'), { start: at(0, 1), end: at(0, 1) }, '\n').box;
    expect(paragraphViews(box)[0]!.filler).toBe(true);
  });
});

describe('positionOfPoint and pointOfPosition', () => {
  it('maps every position to a DOM point and back', () => {
    const box = sample();
    const root = draw(box);
    for (let p = 0; p < box.paragraphs.length; p++) {
      const length = box.paragraphs[p]!.runs.reduce((n, r) => n + r.text.length, 0);
      for (let offset = 0; offset <= length; offset++) {
        const point = pointOfPosition(root, at(p, offset));
        expect(positionOfPoint(root, point.node, point.offset)).toEqual(at(p, offset));
      }
    }
  });

  it('counts a line break as one character and a filler as none', () => {
    const root = draw(sample());
    const second = root.childNodes[1]!;
    const span = second.childNodes[0]!;
    // After the <br>: between it and "b".
    expect(positionOfPoint(root, span, 2)).toEqual(at(1, 2));
    const empty = root.childNodes[2]!;
    expect(positionOfPoint(root, empty, 1)).toEqual(at(2, 0));
    expect(pointOfPosition(root, at(2, 0))).toEqual({ node: empty, offset: 0 });
  });

  it('reads a point inside a bold span as an offset in the paragraph', () => {
    const root = draw(sample());
    const bold = root.childNodes[0]!.childNodes[1]!.childNodes[0]!;
    expect(bold.nodeValue).toBe('world');
    expect(positionOfPoint(root, bold, 3)).toEqual(at(0, 9));
  });

  it('a point between paragraphs is the start of the next, or the end of the last', () => {
    const root = draw(textBoxOf('ab\ncd'));
    expect(positionOfPoint(root, root, 1)).toEqual(at(1, 0));
    expect(positionOfPoint(root, root, 2)).toEqual(at(1, 2));
  });

  it('a point outside the text element is null', () => {
    const root = draw(textBoxOf('ab'));
    const elsewhere = el('div', {}, [text('x')]);
    expect(positionOfPoint(root, elsewhere.childNodes[0]!, 0)).toBeNull();
  });

  it('clamps a position past the end to the paragraph’s end', () => {
    const root = draw(textBoxOf('ab'));
    const point = pointOfPosition(root, at(5, 9));
    expect(positionOfPoint(root, point.node, point.offset)).toEqual(at(0, 2));
  });
});

describe('linesOfHtml', () => {
  const body = (...children: FakeNode[]) => el('body', {}, children);

  it('keeps bold, italic, underline, strikethrough and colour, and nothing else', () => {
    const lines = linesOfHtml(
      body(
        el('p', {}, [
          el('b', {}, [text('B')]),
          el('em', {}, [text('I')]),
          el('u', {}, [text('U')]),
          el('del', {}, [text('S')]),
          el('span', { style: 'color: rgb(255, 0, 0); font-size: 40px; font-family: Comic Sans' }, [
            text('R'),
          ]),
          el('font', { color: '#0f0' }, [text('G')]),
        ]),
      ),
    );
    expect(lines).toEqual([
      [
        { text: 'B', format: { bold: true } },
        { text: 'I', format: { italic: true } },
        { text: 'U', format: { underline: true } },
        { text: 'S', format: { strikethrough: true } },
        { text: 'R', format: { color: '#ff0000' } },
        { text: 'G', format: { color: '#00ff00' } },
      ],
    ]);
  });

  it('reads inline weight, style and decoration', () => {
    const lines = linesOfHtml(
      body(
        el(
          'span',
          { style: 'font-weight: 700; font-style: italic; text-decoration: underline line-through' },
          [text('x')],
        ),
      ),
    );
    expect(lines).toEqual([
      [{ text: 'x', format: { bold: true, italic: true, underline: true, strikethrough: true } }],
    ]);
  });

  it('drops scripts, styles and images, and makes blocks and <br> into lines', () => {
    const lines = linesOfHtml(
      body(
        el('script', {}, [text('window.pwned = 1')]),
        el('style', {}, [text('p { color: red }')]),
        el('p', {}, [text('one'), el('img', { src: 'x.png', onerror: 'alert(1)' }), el('br'), text('two')]),
        el('div', {}, [text('  three   and\n four ')]),
      ),
    );
    expect(lines.map((l) => l.map((r) => r.text).join(''))).toEqual(['one', 'two', 'three and four']);
  });

  it('keeps line breaks inside <pre>', () => {
    const lines = linesOfHtml(body(el('pre', {}, [text('a\n  b')])));
    expect(lines.map((l) => l.map((r) => r.text).join(''))).toEqual(['a', '  b']);
  });

  it('black text takes the box’s own colour', () => {
    expect(linesOfHtml(body(el('span', { style: 'color: #000' }, [text('k')])))).toEqual([
      [{ text: 'k', format: {} }],
    ]);
  });

  it('reads back what Copy writes', () => {
    const box = sample();
    const lines = box.paragraphs.slice(0, 1).map((p) => p.runs);
    const html = htmlOfLines(lines);
    expect(html).toBe('<p>Hello <span style="font-weight: 700">world</span></p>');
    expect(htmlOfLines([[{ text: 'a<b>&"', format: {} }]])).toBe('<p>a&lt;b&gt;&amp;&quot;</p>');
  });
});

describe('cssColor', () => {
  it('reads hex and rgb colours, and nothing else', () => {
    expect(cssColor('#ABC')).toBe('#aabbcc');
    expect(cssColor('#a1b2c3')).toBe('#a1b2c3');
    expect(cssColor('rgb(255, 136, 0)')).toBe('#ff8800');
    expect(cssColor('rgba(1, 2, 3, 0.5)')).toBe('#010203');
    expect(cssColor('rgba(1, 2, 3, 0)')).toBeNull();
    expect(cssColor('red')).toBeNull();
    expect(cssColor('url(javascript:alert(1))')).toBeNull();
    expect(cssColor(null)).toBeNull();
  });
});

describe('styles and labels', () => {
  it('a run’s CSS has only what it sets, sizes in px from pt', () => {
    expect(runStyle({})).toEqual({});
    expect(
      runStyle({ bold: true, underline: true, strikethrough: true, size: 12, color: '#ff0000' }),
    ).toEqual({
      'font-weight': '700',
      'text-decoration': 'underline line-through',
      'font-size': '16px',
      color: '#ff0000',
    });
  });

  it('the box’s CSS follows its fill and border', () => {
    const box = TextBoxEdits.setBoxStyle(textBoxOf('x'), { fill: '#ff8800', border: 'none' });
    const style = boxStyle(box, 'Arial');
    expect(style['background']).toBe('#ff8800');
    expect(style['border-style']).toBe('none');
    expect(boxStyle(textBoxOf('x'), 'Arial')['background']).toContain('var(--cs-grid-canvas');
  });

  it('a text box is labelled by its first line, or its name when it is empty', () => {
    expect(textBoxLabel(textBoxOf('  Totals \nmore'), 'Note')).toBe('Text box: Totals');
    expect(textBoxLabel(textBoxOf(''), 'Text Box 2')).toBe('Text box: Text Box 2');
  });
});
