import { describe, expect, it } from 'vitest';
import { approximateTextMeasurer, textBoxHeight, textBoxOf, type TextBox } from '../../src/index.ts';

/** One line of 11 pt text, 1.25 lines high, plus 8 px padding and a 1 px border above and below. */
const LINE = ((11 * 96) / 72) * 1.25;
const FRAME = 18;
const height = (box: TextBox, width = 192): number => textBoxHeight(box, width, approximateTextMeasurer);

describe('textBoxHeight (PRD §8.22)', () => {
  it('gives a line per paragraph, with the padding and border', () => {
    expect(height(textBoxOf('One'))).toBe(Math.ceil(LINE + FRAME));
    expect(height(textBoxOf('One\nTwo\nThree'))).toBe(Math.ceil(3 * LINE + FRAME));
  });

  it('wraps a long paragraph at the box width, so a narrower box is taller', () => {
    const box = textBoxOf('word '.repeat(60).trim());
    const wide = height(box, 400);
    const narrow = height(box, 150);
    expect(wide).toBeGreaterThan(Math.ceil(2 * LINE + FRAME));
    expect(narrow).toBeGreaterThan(wide);
  });

  it('breaks a word too wide for the box across lines', () => {
    expect(height(textBoxOf('x'.repeat(200)), 100)).toBeGreaterThan(Math.ceil(5 * LINE + FRAME));
  });

  it('makes a line as tall as its biggest text', () => {
    const big: TextBox = {
      ...textBoxOf(''),
      paragraphs: [{ runs: [{ text: 'Title', format: { size: 22 } }], align: 'left', bullet: false }],
    };
    expect(height(big)).toBe(Math.ceil(2 * LINE + FRAME));
  });
});
