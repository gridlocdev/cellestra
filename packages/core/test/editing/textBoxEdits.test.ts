import { describe, expect, it } from 'vitest';
import { TextBoxEdits as E } from '../../src/editing/textBoxEdits.ts';
import {
  normalizeTextBox,
  paragraphText,
  plainText,
  textBoxOf,
  textBoxProblem,
  wholeBox,
  type RunFormat,
  type TextBox,
  type TextParagraph,
  type TextPosition,
  type TextRange,
} from '../../src/model/textBox.ts';

type RunSpec = string | [string, RunFormat];

/** A paragraph from runs: plain text, or text with a format. */
const para = (runs: RunSpec[], init: Partial<TextParagraph> = {}): TextParagraph => ({
  runs: runs.map((r) => (typeof r === 'string' ? { text: r, format: {} } : { text: r[0], format: r[1] })),
  align: 'left',
  bullet: false,
  ...init,
});

const boxOf = (...paragraphs: TextParagraph[]): TextBox =>
  normalizeTextBox({ paragraphs, fill: 'theme', border: 'theme', verticalAlign: 'top' });

const at = (paragraph: number, offset: number): TextPosition => ({ paragraph, offset });
const caret = (paragraph: number, offset: number): TextRange => ({
  start: at(paragraph, offset),
  end: at(paragraph, offset),
});
const span = (p1: number, o1: number, p2: number, o2: number): TextRange => ({
  start: at(p1, o1),
  end: at(p2, o2),
});

const texts = (box: TextBox): string[] => box.paragraphs.map(paragraphText);
const B = { bold: true } as const;
const I = { italic: true } as const;

describe('formatAt', () => {
  const box = boxOf(
    para([
      ['ab', B],
      ['cd', I],
    ]),
    para([['', { color: '#ff0000' }]]),
  );

  it('takes the character before the position', () => {
    expect(E.formatAt(box, at(0, 1))).toEqual(B);
    expect(E.formatAt(box, at(0, 2))).toEqual(B);
    expect(E.formatAt(box, at(0, 3))).toEqual(I);
    expect(E.formatAt(box, at(0, 4))).toEqual(I);
  });

  it('takes the first run at a paragraph’s start, the empty run in an empty paragraph', () => {
    expect(E.formatAt(box, at(0, 0))).toEqual(B);
    expect(E.formatAt(box, at(1, 0))).toEqual({ color: '#ff0000' });
  });
});

describe('insertText', () => {
  it('types in the typing format and moves the caret past the text', () => {
    const box = boxOf(para([['ab', B], 'cd']));
    const out = E.insertText(box, caret(0, 2), 'X');
    expect(out.box.paragraphs[0]!.runs).toEqual([
      { text: 'abX', format: B },
      { text: 'cd', format: {} },
    ]);
    expect(out.caret).toEqual(at(0, 3));
  });

  it('uses a given format, merging with a neighbour alike', () => {
    const box = boxOf(para(['ab']));
    const out = E.insertText(box, caret(0, 1), 'X', { italic: true, bold: false });
    expect(out.box.paragraphs[0]!.runs.map((r) => [r.text, r.format])).toEqual([
      ['a', {}],
      ['X', I],
      ['b', {}],
    ]);
  });

  it('keeps line breaks as \\n inside the paragraph, turning CR and CRLF into \\n', () => {
    const out = E.insertText(textBoxOf('ab'), caret(0, 1), 'x\r\ny\rz');
    expect(texts(out.box)).toEqual(['ax\ny\nzb']);
    expect(out.caret).toEqual(at(0, 6));
  });

  it('replaces a range across paragraphs, keeping the first paragraph’s align and bullet', () => {
    const box = boxOf(para(['abc'], { align: 'center' }), para(['def'], { bullet: true }));
    const out = E.insertText(box, span(0, 1, 1, 2), 'X');
    expect(texts(out.box)).toEqual(['aXf']);
    expect(out.box.paragraphs[0]!.align).toBe('center');
    expect(out.box.paragraphs[0]!.bullet).toBe(false);
    expect(out.caret).toEqual(at(0, 2));
  });

  it('types over a selection in the format of its first character', () => {
    const box = boxOf(para([['ab', B], 'cd']));
    expect(E.insertText(box, span(0, 0, 0, 3), 'X').box.paragraphs[0]!.runs).toEqual([
      { text: 'X', format: B },
      { text: 'd', format: {} },
    ]);
  });

  it('types into an empty paragraph in its empty run’s format', () => {
    const box = boxOf(para([['', I]]));
    expect(E.insertText(box, caret(0, 0), 'hi').box.paragraphs[0]!.runs).toEqual([{ text: 'hi', format: I }]);
  });

  it('changes nothing for empty text at a caret', () => {
    const box = textBoxOf('ab');
    const out = E.insertText(box, caret(0, 1), '');
    expect(out.box).toBe(box);
    expect(out.caret).toEqual(at(0, 1));
  });

  it('clamps a range outside the box', () => {
    const out = E.insertText(textBoxOf('ab'), caret(5, 99), '!');
    expect(texts(out.box)).toEqual(['ab!']);
  });
});

describe('deleteRange', () => {
  it('joins the ends of a range across paragraphs', () => {
    const out = E.deleteRange(textBoxOf('abc\nxyz\n123'), span(0, 1, 2, 2));
    expect(texts(out.box)).toEqual(['a3']);
    expect(out.caret).toEqual(at(0, 1));
  });

  it('keeps the format of an emptied paragraph for typing', () => {
    const out = E.deleteRange(boxOf(para([['ab', B]])), span(0, 0, 0, 2));
    expect(out.box.paragraphs[0]!.runs).toEqual([{ text: '', format: B }]);
  });

  it('deletes all of the box to one empty paragraph', () => {
    const box = textBoxOf('ab\ncd');
    const out = E.deleteRange(box, wholeBox(box));
    expect(texts(out.box)).toEqual(['']);
    expect(textBoxProblem(out.box)).toBeNull();
  });

  it('changes nothing for a collapsed range', () => {
    const box = textBoxOf('ab');
    expect(E.deleteRange(box, caret(0, 1)).box).toBe(box);
  });
});

describe('splitParagraph (Enter)', () => {
  it('splits at the caret, the new paragraph keeping align and bullet', () => {
    const box = boxOf(para(['abcd'], { align: 'right', bullet: true }));
    const out = E.splitParagraph(box, caret(0, 2));
    expect(texts(out.box)).toEqual(['ab', 'cd']);
    expect(out.box.paragraphs.map((p) => [p.align, p.bullet])).toEqual([
      ['right', true],
      ['right', true],
    ]);
    expect(out.caret).toEqual(at(1, 0));
  });

  it('keeps the typing format in the empty paragraph at the end', () => {
    const out = E.splitParagraph(boxOf(para(['a', ['b', B]])), caret(0, 2));
    expect(out.box.paragraphs[1]!.runs).toEqual([{ text: '', format: B }]);
  });

  it('keeps the first run’s format in the empty paragraph at the start', () => {
    const out = E.splitParagraph(boxOf(para([['a', I], 'b'])), caret(0, 0));
    expect(out.box.paragraphs[0]!.runs).toEqual([{ text: '', format: I }]);
    expect(texts(out.box)).toEqual(['', 'ab']);
  });

  it('splits an empty box into two empty paragraphs', () => {
    const out = E.splitParagraph(textBoxOf(), caret(0, 0));
    expect(texts(out.box)).toEqual(['', '']);
    expect(textBoxProblem(out.box)).toBeNull();
  });

  it('replaces a selection first', () => {
    const out = E.splitParagraph(textBoxOf('abc\ndef'), span(0, 1, 1, 1));
    expect(texts(out.box)).toEqual(['a', 'ef']);
    expect(out.caret).toEqual(at(1, 0));
  });

  it('splits after a line break', () => {
    const out = E.splitParagraph(textBoxOf('a'), caret(0, 1));
    const withBreak = E.insertText(out.box, caret(0, 1), '\n');
    expect(texts(withBreak.box)).toEqual(['a\n', '']);
  });
});

describe('insertParagraphs (paste)', () => {
  it('joins the first line to the caret’s paragraph and the last to what was after it', () => {
    const box = boxOf(para(['abcd'], { align: 'center', bullet: true }), para(['z']));
    const out = E.insertParagraphs(box, caret(0, 2), E.linesOfText('1\r\n2\r3\n4'));
    expect(texts(out.box)).toEqual(['ab1', '2', '3', '4cd', 'z']);
    expect(out.box.paragraphs.slice(0, 4).every((p) => p.align === 'center' && p.bullet)).toBe(true);
    expect(out.box.paragraphs[4]!.bullet).toBe(false);
    expect(out.caret).toEqual(at(3, 1));
  });

  it('pastes one line inline', () => {
    const out = E.insertParagraphs(textBoxOf('ab'), caret(0, 1), E.linesOfText('xy'));
    expect(texts(out.box)).toEqual(['axyb']);
    expect(out.caret).toEqual(at(0, 3));
  });

  it('keeps the formats of pasted runs', () => {
    const lines = [[{ text: 'x', format: B }], [{ text: 'y', format: I }]];
    const out = E.insertParagraphs(textBoxOf('ab'), caret(0, 1), lines);
    expect(out.box.paragraphs[0]!.runs.map((r) => r.format)).toEqual([{}, B]);
    expect(out.box.paragraphs[1]!.runs.map((r) => r.format)).toEqual([I, {}]);
  });

  it('keeps empty pasted lines as empty paragraphs in the given format', () => {
    const out = E.insertParagraphs(textBoxOf(), caret(0, 0), E.linesOfText('a\n\nb', { italic: true }));
    expect(texts(out.box)).toEqual(['a', '', 'b']);
    expect(out.box.paragraphs[1]!.runs[0]!.format).toEqual(I);
  });

  it('replaces the selection; no lines just deletes it', () => {
    expect(texts(E.insertParagraphs(textBoxOf('abc'), span(0, 1, 0, 2), []).box)).toEqual(['ac']);
    const box = textBoxOf('abc');
    expect(E.insertParagraphs(box, caret(0, 1), []).box).toBe(box);
  });
});

describe('deleteBackward (Backspace)', () => {
  it('deletes the character before the caret', () => {
    const out = E.deleteBackward(textBoxOf('abc'), caret(0, 2));
    expect(texts(out.box)).toEqual(['ac']);
    expect(out.caret).toEqual(at(0, 1));
  });

  it('deletes a surrogate pair as one character', () => {
    const out = E.deleteBackward(textBoxOf('a😀b'), caret(0, 3));
    expect(texts(out.box)).toEqual(['ab']);
    expect(out.caret).toEqual(at(0, 1));
  });

  it('deletes a line break as one character', () => {
    expect(
      texts(E.deleteBackward(E.insertText(textBoxOf('ab'), caret(0, 1), '\n').box, caret(0, 2)).box),
    ).toEqual(['ab']);
  });

  it('joins with the paragraph before at offset 0, keeping that paragraph’s align', () => {
    const box = boxOf(para(['ab'], { align: 'right' }), para([['cd', B]]));
    const out = E.deleteBackward(box, caret(1, 0));
    expect(out.box.paragraphs).toEqual([
      {
        runs: [
          { text: 'ab', format: {} },
          { text: 'cd', format: B },
        ],
        align: 'right',
        bullet: false,
      },
    ]);
    expect(out.caret).toEqual(at(0, 2));
  });

  it('turns a bullet off before joining', () => {
    const box = boxOf(para(['a']), para(['b'], { bullet: true }));
    const once = E.deleteBackward(box, caret(1, 0));
    expect(texts(once.box)).toEqual(['a', 'b']);
    expect(once.box.paragraphs[1]!.bullet).toBe(false);
    expect(once.caret).toEqual(at(1, 0));
    expect(texts(E.deleteBackward(once.box, caret(1, 0)).box)).toEqual(['ab']);
  });

  it('changes nothing at the box’s start', () => {
    const box = textBoxOf('ab');
    const out = E.deleteBackward(box, caret(0, 0));
    expect(out.box).toBe(box);
    expect(out.caret).toEqual(at(0, 0));
    const empty = textBoxOf();
    expect(E.deleteBackward(empty, caret(0, 0)).box).toBe(empty);
  });

  it('deletes a selection', () => {
    expect(texts(E.deleteBackward(textBoxOf('abc\nd'), span(0, 2, 1, 0)).box)).toEqual(['abd']);
  });

  it('takes the emptied paragraph’s format for typing', () => {
    const out = E.deleteBackward(boxOf(para([['a', B]])), caret(0, 1));
    expect(out.box.paragraphs[0]!.runs).toEqual([{ text: '', format: B }]);
  });
});

describe('deleteForward (Delete)', () => {
  it('deletes the character after the caret, a surrogate pair as one', () => {
    expect(texts(E.deleteForward(textBoxOf('abc'), caret(0, 1)).box)).toEqual(['ac']);
    const out = E.deleteForward(textBoxOf('a😀b'), caret(0, 1));
    expect(texts(out.box)).toEqual(['ab']);
    expect(out.caret).toEqual(at(0, 1));
  });

  it('joins the next paragraph at a paragraph’s end, bullet or not', () => {
    const box = boxOf(para(['ab']), para(['cd'], { bullet: true }));
    const out = E.deleteForward(box, caret(0, 2));
    expect(texts(out.box)).toEqual(['abcd']);
    expect(out.box.paragraphs[0]!.bullet).toBe(false);
    expect(out.caret).toEqual(at(0, 2));
  });

  it('changes nothing at the box’s end', () => {
    const box = textBoxOf('ab\ncd');
    expect(E.deleteForward(box, caret(1, 2)).box).toBe(box);
  });

  it('removes an empty paragraph', () => {
    expect(texts(E.deleteForward(textBoxOf('\nab'), caret(0, 0)).box)).toEqual(['ab']);
  });
});

describe('commonFormat', () => {
  const box = boxOf(
    para([
      ['ab', { bold: true, size: 14 }],
      ['cd', { bold: true, italic: true, size: 14 }],
    ]),
  );

  it('is the typing format for a caret', () => {
    expect(E.commonFormat(box, caret(0, 3))).toEqual({ bold: true, italic: true, size: 14 });
  });

  it('keeps only what every character agrees on', () => {
    expect(E.commonFormat(box, span(0, 1, 0, 3))).toEqual({ bold: true, size: 14 });
    expect(E.commonFormat(box, span(0, 2, 0, 4))).toEqual({ bold: true, italic: true, size: 14 });
  });

  it('reads the empty runs of an all-empty box', () => {
    const empty = boxOf(para([['', B]]), para([['', { bold: true, italic: true }]]));
    expect(E.commonFormat(empty, wholeBox(empty))).toEqual(B);
  });

  it('falls back to the typing format when a range covers only a paragraph break', () => {
    const two = boxOf(para([['a', B]]), para(['b']));
    expect(E.commonFormat(two, span(0, 1, 1, 0))).toEqual(B);
  });
});

describe('toggleFormat', () => {
  it('turns a toggle on for the range unless every character has it', () => {
    const box = boxOf(para([['ab', B], 'cd']));
    const on = E.toggleFormat(box, span(0, 1, 0, 3), 'bold');
    expect(on.paragraphs[0]!.runs).toEqual([
      { text: 'abc', format: B },
      { text: 'd', format: {} },
    ]);
    const off = E.toggleFormat(on, span(0, 1, 0, 3), 'bold');
    expect(off.paragraphs[0]!.runs).toEqual([
      { text: 'a', format: B },
      { text: 'bcd', format: {} },
    ]);
  });

  it('spans paragraphs, formatting an empty paragraph in between', () => {
    const box = textBoxOf('ab\n\ncd');
    const out = E.toggleFormat(box, span(0, 1, 2, 1), 'italic');
    expect(out.paragraphs.map((p) => p.runs.map((r) => [r.text, r.format]))).toEqual([
      [
        ['a', {}],
        ['b', I],
      ],
      [['', I]],
      [
        ['c', I],
        ['d', {}],
      ],
    ]);
  });

  it('sets an empty paragraph’s typing format at a caret', () => {
    const out = E.toggleFormat(textBoxOf(), caret(0, 0), 'underline');
    expect(out.paragraphs[0]!.runs).toEqual([{ text: '', format: { underline: true } }]);
  });

  it('changes nothing at a caret in text', () => {
    const box = textBoxOf('ab');
    expect(E.toggleFormat(box, caret(0, 1), 'bold')).toBe(box);
  });

  it('formats a whole selected box, an all-empty one too', () => {
    const box = textBoxOf('ab\ncd');
    const out = E.toggleFormat(box, wholeBox(box), 'strikethrough');
    expect(out.paragraphs.every((p) => p.runs.every((r) => r.format.strikethrough))).toBe(true);
    const empty = textBoxOf('\n');
    const emptyOut = E.toggleFormat(empty, wholeBox(empty), 'bold');
    expect(emptyOut.paragraphs.map((p) => p.runs[0]!.format)).toEqual([B, B]);
    expect(E.toggleFormat(emptyOut, wholeBox(emptyOut), 'bold')).toEqual(empty);
  });
});

describe('setFormat', () => {
  it('sets and clears keys over the range, keeping the rest', () => {
    const box = boxOf(para([['abcd', { bold: true, color: '#00ff00' }]]));
    const out = E.setFormat(box, span(0, 1, 0, 3), { size: 20, color: null });
    expect(out.paragraphs[0]!.runs).toEqual([
      { text: 'a', format: { bold: true, color: '#00ff00' } },
      { text: 'bc', format: { bold: true, size: 20 } },
      { text: 'd', format: { bold: true, color: '#00ff00' } },
    ]);
  });

  it('cleans what it sets', () => {
    const out = E.setFormat(textBoxOf('ab'), span(0, 0, 0, 2), { size: 1000, color: '#ABCDEF', font: ' ' });
    expect(out.paragraphs[0]!.runs[0]!.format).toEqual({ size: 400, color: '#abcdef' });
  });

  it('returns the same box when nothing changes', () => {
    const box = boxOf(para([['ab', { size: 12 }]]));
    expect(E.setFormat(box, wholeBox(box), { size: 12 })).toBe(box);
    expect(E.setFormat(box, wholeBox(box), { color: null })).toBe(box);
    expect(E.setFormat(box, caret(0, 1), { size: 30 })).toBe(box);
  });

  it('sets an empty box’s typing format', () => {
    const box = textBoxOf();
    expect(E.setFormat(box, wholeBox(box), { font: 'Inter' }).paragraphs[0]!.runs[0]!.format).toEqual({
      font: 'Inter',
    });
  });
});

describe('paragraph formatting', () => {
  it('aligns every paragraph the range touches', () => {
    const box = textBoxOf('a\nb\nc');
    const out = E.setAlign(box, span(0, 1, 1, 0), 'center');
    expect(out.paragraphs.map((p) => p.align)).toEqual(['center', 'center', 'left']);
    expect(E.setAlign(out, caret(0, 0), 'center')).toBe(out);
  });

  it('turns bullets off only when every touched paragraph has one', () => {
    const box = boxOf(para(['a'], { bullet: true }), para(['b']), para(['c']));
    const on = E.toggleBullets(box, span(0, 0, 1, 0));
    expect(on.paragraphs.map((p) => p.bullet)).toEqual([true, true, false]);
    const off = E.toggleBullets(on, span(0, 0, 1, 1));
    expect(off.paragraphs.map((p) => p.bullet)).toEqual([false, false, false]);
  });

  it('bullets an empty box', () => {
    const box = textBoxOf();
    expect(E.toggleBullets(box, wholeBox(box)).paragraphs[0]!.bullet).toBe(true);
  });
});

describe('setBoxStyle', () => {
  it('sets fill, border and vertical alignment, cleaning the paints', () => {
    const out = E.setBoxStyle(textBoxOf('a'), { fill: '#FF0000', border: 'none', verticalAlign: 'middle' });
    expect([out.fill, out.border, out.verticalAlign]).toEqual(['#ff0000', 'none', 'middle']);
    expect(E.setBoxStyle(out, { fill: '#bad' }).fill).toBe('theme');
  });

  it('returns the same box when nothing changes', () => {
    const box = textBoxOf('a');
    expect(E.setBoxStyle(box, {})).toBe(box);
    expect(E.setBoxStyle(box, { fill: 'theme', verticalAlign: 'top' })).toBe(box);
  });
});

describe('every edit keeps the rules', () => {
  it('leaves plain text as expected after a mix of edits', () => {
    let box = textBoxOf();
    ({ box } = E.insertText(box, caret(0, 0), 'Hello world'));
    box = E.toggleFormat(box, span(0, 0, 0, 5), 'bold');
    ({ box } = E.splitParagraph(box, caret(0, 5)));
    ({ box } = E.deleteForward(box, caret(1, 0)));
    expect(plainText(box)).toBe('Hello\nworld');
    expect(textBoxProblem(box)).toBeNull();
  });
});
