import { describe, expect, it } from 'vitest';
import { shortGeneralNumber } from '../src/grid/cellText.ts';

/** Fits when the text has at most `n` characters. */
const upTo = (n: number) => (text: string) => text.length <= n;

describe('a General number too wide for its cell is written shorter (PRD §8.8)', () => {
  it.each([
    [Math.PI, 7, '3.14159'],
    [Math.PI, 3, '3.1'],
    [Math.PI, 1, '3'],
    [-2.5, 2, '-3'],
    [1234567.891, 8, '1234568'],
    [1234567890123, 11, '1.23457E+12'],
    [1234567890123, 8, '1.23E+12'],
    [1e12, 8, '1E+12'],
    [-1234567890123, 8, '-1.2E+12'],
    [0.000012345, 10, '0.00001234'],
    [0.000012345, 8, '1.23E-05'],
    [0.25, 3, '0.3'],
    [0.000012345, 6, '1E-05'],
  ])('%d in %d characters is %s', (value, room, expected) => {
    expect(shortGeneralNumber(value, '.', upTo(room))).toBe(expected);
  });

  it('uses the locale’s decimal separator', () => {
    expect(shortGeneralNumber(Math.PI, ',', upTo(4))).toBe('3,14');
    expect(shortGeneralNumber(1234567890123, ',', upTo(8))).toBe('1,23E+12');
  });

  it('gives up when nothing fits, so the cell shows ###', () => {
    expect(shortGeneralNumber(1234567890123, '.', upTo(4))).toBeNull();
    expect(shortGeneralNumber(Number.NaN, '.', upTo(20))).toBeNull();
  });
});
