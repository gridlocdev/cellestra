import { describe, expect, it } from 'vitest';
import {
  clampPosition,
  cleanFormat,
  comparePositions,
  emptyParagraph,
  isCollapsed,
  MAX_RUN_SIZE,
  MIN_RUN_SIZE,
  normalizeTextBox,
  paragraphLength,
  plainText,
  rangeOf,
  sameFormat,
  sameTextBox,
  textBoxOf,
  textBoxProblem,
  wholeBox,
  type TextBox,
  type TextParagraph,
} from '../../src/model/textBox.ts';

const paragraph = (...runs: [string, object?][]): TextParagraph => ({
  runs: runs.map(([text, format = {}]) => ({ text, format })),
  align: 'left',
  bullet: false,
});

const boxOf = (...paragraphs: TextParagraph[]): TextBox => ({
  paragraphs,
  fill: 'theme',
  border: 'theme',
  verticalAlign: 'top',
});

describe('cleanFormat', () => {
  it('drops false toggles, blank fonts and bad colours, and clamps the size', () => {
    expect(cleanFormat({ bold: false, italic: true, font: '  ', color: 'red' })).toEqual({ italic: true });
    expect(cleanFormat({ size: 1 })).toEqual({ size: MIN_RUN_SIZE });
    expect(cleanFormat({ size: 9999 })).toEqual({ size: MAX_RUN_SIZE });
    expect(cleanFormat({ size: Number.NaN })).toEqual({});
    expect(cleanFormat({ font: ' Arial ', color: '#AABBCC' })).toEqual({ font: 'Arial', color: '#aabbcc' });
  });

  it('treats an absent key and a false toggle alike when comparing', () => {
    expect(sameFormat(cleanFormat({ bold: false }), {})).toBe(true);
    expect(sameFormat({ bold: true }, {})).toBe(false);
  });
});

describe('textBoxOf and plainText', () => {
  it('makes one paragraph per line, whatever the line ends', () => {
    const box = textBoxOf('a\r\nb\rc\nd');
    expect(box.paragraphs).toHaveLength(4);
    expect(plainText(box)).toBe('a\nb\nc\nd');
    expect(textBoxProblem(box)).toBeNull();
  });

  it('makes an empty box with one empty paragraph', () => {
    const box = textBoxOf();
    expect(box.paragraphs).toEqual([emptyParagraph()]);
    expect(plainText(box)).toBe('');
    expect(textBoxProblem(box)).toBeNull();
  });

  it('keeps empty lines as empty paragraphs', () => {
    expect(textBoxOf('a\n\nb').paragraphs.map(paragraphLength)).toEqual([1, 0, 1]);
  });
});

describe('normalizeTextBox', () => {
  it('merges runs alike side by side and drops empty ones', () => {
    const box = normalizeTextBox(
      boxOf(paragraph(['a', { bold: true }], ['', { italic: true }], ['b', { bold: true, italic: false }])),
    );
    expect(box.paragraphs[0]!.runs).toEqual([{ text: 'ab', format: { bold: true } }]);
    expect(textBoxProblem(box)).toBeNull();
  });

  it('keeps the first run’s format in a paragraph emptied of text', () => {
    const box = normalizeTextBox(boxOf(paragraph(['', { bold: true }], ['', { italic: true }])));
    expect(box.paragraphs[0]!.runs).toEqual([{ text: '', format: { bold: true } }]);
  });

  it('gives a box with no paragraphs an empty one, and makes bad paints theme', () => {
    const box = normalizeTextBox({ ...boxOf(), fill: '#XYZ' as `#${string}`, border: '#FF0000' });
    expect(box.paragraphs).toHaveLength(1);
    expect(box.fill).toBe('theme');
    expect(box.border).toBe('#ff0000');
    expect(textBoxProblem(box)).toBeNull();
  });
});

describe('textBoxProblem', () => {
  it('names each broken rule', () => {
    expect(textBoxProblem(boxOf())).toMatch(/no paragraphs/);
    expect(textBoxProblem(boxOf({ runs: [], align: 'left', bullet: false }))).toMatch(/no runs/);
    expect(textBoxProblem(boxOf(paragraph(['a'], ['', { bold: true }])))).toMatch(/empty run/);
    expect(textBoxProblem(boxOf(paragraph(['a', { bold: false }])))).toMatch(/outside the rules/);
    expect(textBoxProblem(boxOf(paragraph(['a'], ['b'])))).toMatch(/alike side by side/);
    expect(textBoxProblem({ ...boxOf(paragraph(['a'])), fill: 'red' as `#${string}` })).toMatch(/fill/);
    expect(textBoxProblem({ ...boxOf(paragraph(['a'])), border: '#12' })).toMatch(/border/);
  });
});

describe('positions and ranges', () => {
  const box = textBoxOf('abc\n\nde');

  it('clamps a position into the box', () => {
    expect(clampPosition(box, { paragraph: 9, offset: 9 })).toEqual({ paragraph: 2, offset: 2 });
    expect(clampPosition(box, { paragraph: -1, offset: -4 })).toEqual({ paragraph: 0, offset: 0 });
    expect(clampPosition(box, { paragraph: 1, offset: 3 })).toEqual({ paragraph: 1, offset: 0 });
    expect(clampPosition(box, { paragraph: 0.7, offset: 1.9 })).toEqual({ paragraph: 0, offset: 1 });
  });

  it('orders the ends of a range', () => {
    const range = rangeOf(box, { paragraph: 2, offset: 1 }, { paragraph: 0, offset: 2 });
    expect(range).toEqual({ start: { paragraph: 0, offset: 2 }, end: { paragraph: 2, offset: 1 } });
    expect(comparePositions(range.start, range.end)).toBeLessThan(0);
    expect(isCollapsed(rangeOf(box, { paragraph: 1, offset: 0 }))).toBe(true);
  });

  it('spans the whole box, an empty one too', () => {
    expect(wholeBox(box)).toEqual({ start: { paragraph: 0, offset: 0 }, end: { paragraph: 2, offset: 2 } });
    expect(isCollapsed(wholeBox(textBoxOf()))).toBe(true);
  });
});

describe('sameTextBox', () => {
  it('compares text, formats, paragraphs and box style', () => {
    const a = textBoxOf('ab\nc');
    expect(sameTextBox(a, textBoxOf('ab\nc'))).toBe(true);
    expect(sameTextBox(a, textBoxOf('ab\nd'))).toBe(false);
    expect(sameTextBox(a, { ...a, fill: 'none' })).toBe(false);
    expect(
      sameTextBox(a, { ...a, paragraphs: [{ ...a.paragraphs[0]!, bullet: true }, a.paragraphs[1]!] }),
    ).toBe(false);
    expect(sameTextBox(boxOf(paragraph(['a', { bold: true }])), boxOf(paragraph(['a'])))).toBe(false);
  });
});
