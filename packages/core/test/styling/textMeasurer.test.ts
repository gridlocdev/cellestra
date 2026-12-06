import { describe, expect, it } from 'vitest';
import { approximateTextMeasurer, Fonts } from '../../src/index.ts';

describe('approximateTextMeasurer', () => {
  it('never comes out narrower than a browser draws a date, so a fitted column never shows ###', () => {
    // Helvetica Neue at 10 pt draws 2026-01-05 69.7 px wide (measured in Chromium); Arial a little narrower.
    expect(approximateTextMeasurer.measure('2026-01-05', Fonts.default)).toBeGreaterThanOrEqual(69.7);
  });
});
