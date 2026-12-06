import type { Font } from './cellStyle.ts';

/** Measures rendered text width in CSS px; the UI supplies a canvas-backed one for auto-fit. */
export interface TextMeasurer {
  measure(text: string, font: Font): number;
}

/** Room a fitted column keeps beside its widest text, as the grid's auto-fit does. */
export const FIT_PADDING = 10;

/** A per-character advance estimate, for headless use (tests, CLI). */
export const approximateTextMeasurer: TextMeasurer = {
  measure(text, font) {
    if (!text) return 0;
    const em = (font.sizePoints * 96) / 72;
    let units = 0;
    for (const c of text) units += advance(c);
    return units * em * (font.bold ? 1.04 : 1);
  },
};

// Rounded up from Helvetica Neue and Arial: a fitted column that comes out a pixel narrow shows ###.
function advance(c: string): number {
  if ("ijlI.,:;'`|!()[]/\\".includes(c)) return 0.28;
  if ('-'.includes(c)) return 0.39;
  if ('ftr '.includes(c)) return 0.34;
  if ('mwMW@%'.includes(c)) return 0.88;
  if (c >= 'A' && c <= 'Z') return 0.68;
  if (c >= '0' && c <= '9') return 0.57;
  return 0.53;
}
