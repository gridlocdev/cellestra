import { civilFromDays, DateConversion, daysFromCivil } from '../formulas/evaluation/dateConversion.ts';
import { safeLocale } from '../formulas/evaluation/localeInfo.ts';
import type { NumberFormatKind } from '../styling/numberFormatParser.ts';
import { CellValue } from '../values/cellValue.ts';

/** One source cell of a fill lane: its value, whether it holds a formula, and its number format's kind. */
export interface SeriesSource {
  readonly value: CellValue;
  readonly formula: boolean;
  readonly kind: NumberFormatKind;
}

/**
 * The value at step `n` of the series a lane of source cells starts (PRD §8.15): `n` counts from the
 * first source cell, so the cells after an `count`-cell source are `count`, `count + 1`…, and the cells
 * before it (a fill up or left) are -1, -2….
 */
export type Series = (n: number) => CellValue;

const HOUR = 1 / 24;

/** The series a lane starts, or null when it is none and the fill copies it. */
export function seriesOf(lane: readonly SeriesSource[], locale: string): Series | null {
  if (lane.length === 0 || lane.some((c) => c.formula)) return null;
  const values = lane.map((c) => c.value);
  if (values.every((v) => v.kind === 'number')) return numberSeries(lane);
  const texts = values.flatMap((v) => (CellValue.isText(v) ? [v.value] : []));
  if (texts.length === values.length) return textSeries(texts, locale);
  return null;
}

// ---- numbers and dates ------------------------------------------------------

function numberSeries(lane: readonly SeriesSource[]): Series | null {
  const xs = lane.map((c) => CellValue.asNumber(c.value));
  const kinds = new Set(lane.map((c) => c.kind));
  const dated = [...kinds].every((k) => k === 'date' || k === 'dateTime' || k === 'time');
  if (xs.length === 1) {
    if (!dated) return null;
    const step = kinds.has('time') ? HOUR : 1;
    return (n) => CellValue.number(xs[0]! + n * step);
  }
  if (dated && kinds.has('date') && kinds.size === 1) {
    const months = monthSeries(xs);
    if (months) return months;
  }
  return linear(xs);
}

/** The least-squares line through the values at 0, 1, 2…: a constant step continues exactly. */
function linear(ys: readonly number[]): Series {
  const n = ys.length;
  const meanX = (n - 1) / 2;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  ys.forEach((y, x) => {
    num += (x - meanX) * (y - meanY);
    den += (x - meanX) ** 2;
  });
  const slope = num / den;
  const constantStep = ys.every((y, i) => i === 0 || y - ys[i - 1]! === ys[1]! - ys[0]!);
  // A constant step adds it, so 0.1, 0.2 runs on as 0.3 rather than 0.30000000000000004 from the fit.
  if (constantStep) {
    const step = ys[1]! - ys[0]!;
    return (k) => CellValue.number(roundLike(ys[0]! + k * step, ys[0]!, step));
  }
  return (k) => CellValue.number(meanY + slope * (k - meanX));
}

/** Rounds away binary noise to the decimals the start and step were written with (at most 10). */
function roundLike(value: number, start: number, step: number): number {
  const places = Math.min(10, Math.max(decimals(start), decimals(step)));
  return Number(value.toFixed(places));
}

function decimals(x: number): number {
  const text = String(x);
  if (text.includes('e')) return 10;
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
}

/** Whole dates on the same day of the month (or all month ends) a constant number of months apart. */
function monthSeries(xs: readonly number[]): Series | null {
  if (xs.some((x) => !Number.isInteger(x))) return null;
  const dates = xs.map((x) => DateConversion.dateFromSerial(x));
  const monthIndex = (d: { year: number; month: number }) => d.year * 12 + (d.month - 1);
  const step = monthIndex(dates[1]!) - monthIndex(dates[0]!);
  if (step === 0 || dates.some((d, i) => i > 0 && monthIndex(d) - monthIndex(dates[i - 1]!) !== step))
    return null;
  const monthEnds = dates.every((d) => d.day === daysInMonth(d.year, d.month));
  const sameDay = dates.every((d) => d.day === dates[0]!.day);
  if (!monthEnds && !sameDay) return null;
  const first = monthIndex(dates[0]!);
  const day = dates[0]!.day;
  return (n) => {
    const m = first + n * step;
    const year = Math.floor(m / 12);
    const month = (m % 12) + 1;
    const last = daysInMonth(year, month);
    return CellValue.number(DateConversion.dateToSerial(year, month, monthEnds ? last : Math.min(day, last)));
  };
}

function daysInMonth(year: number, month: number): number {
  const next = month === 12 ? daysFromCivil(year + 1, 1, 1) : daysFromCivil(year, month + 1, 1);
  return civilFromDays(next - 1).day;
}

// ---- text -------------------------------------------------------------------

function textSeries(texts: readonly string[], locale: string): Series | null {
  return nameSeries(texts, locale) ?? numberedSeries(texts);
}

/** `Item 1`, `Row 007`: text, then a whole number at the end. */
const NUMBERED = /^(.*?)(\d+)$/;

function numberedSeries(texts: readonly string[]): Series | null {
  const parts = texts.map((t) => NUMBERED.exec(t));
  if (parts.some((p) => !p)) return null;
  const prefix = parts[0]![1]!;
  const width = parts[0]![2]!.length;
  const padded = width > 1 && parts[0]![2]!.startsWith('0');
  const numbers = parts.map((p) => Number(p![2]));
  const samePrefix = parts.every((p) => p![1] === prefix);
  let step = 1;
  if (samePrefix && numbers.length > 1) {
    step = numbers[1]! - numbers[0]!;
    if (numbers.some((x, i) => i > 0 && x - numbers[i - 1]! !== step)) return null;
  } else if (!samePrefix) return null;
  return (n) => {
    const x = Math.abs(numbers[0]! + n * step);
    const digits = padded ? String(x).padStart(width, '0') : String(x);
    return CellValue.text(prefix + digits);
  };
}

/** Month and weekday names, long and short, in English and the locale; and Q1–Q4. */
function nameSeries(texts: readonly string[], locale: string): Series | null {
  for (const list of nameLists(locale)) {
    const at = texts.map((t) => list.findIndex((name) => name.toLowerCase() === t.toLowerCase()));
    if (at.some((i) => i < 0)) continue;
    const size = list.length;
    let step = 1;
    if (at.length > 1) {
      step = mod(at[1]! - at[0]!, size);
      if (at.some((i, k) => k > 0 && mod(i - at[k - 1]!, size) !== step)) continue;
    }
    const caseOf = letterCase(texts[0]!);
    return (n) => CellValue.text(caseOf(list[mod(at[0]! + n * step, size)]!));
  }
  return null;
}

const nameListCache = new Map<string, readonly (readonly string[])[]>();

function nameLists(locale: string): readonly (readonly string[])[] {
  let lists = nameListCache.get(locale);
  if (lists) return lists;
  const out: string[][] = [];
  for (const tag of new Set([safeLocale(locale), 'en-US'])) {
    for (const width of ['long', 'short'] as const) {
      const months = new Intl.DateTimeFormat(tag, { month: width, timeZone: 'UTC' });
      out.push(Array.from({ length: 12 }, (_, m) => months.format(Date.UTC(2026, m, 1)).replace(/\.$/, '')));
      const days = new Intl.DateTimeFormat(tag, { weekday: width, timeZone: 'UTC' });
      // 2026-01-05 is a Monday.
      out.push(Array.from({ length: 7 }, (_, d) => days.format(Date.UTC(2026, 0, 5 + d)).replace(/\.$/, '')));
    }
  }
  out.push(['Q1', 'Q2', 'Q3', 'Q4']);
  lists = out;
  nameListCache.set(locale, lists);
  return lists;
}

/** Writes a name the way the source was written: all capitals, all lower case, or as listed. */
function letterCase(sample: string): (name: string) => string {
  if (sample.length > 1 && sample === sample.toUpperCase() && sample !== sample.toLowerCase())
    return (name) => name.toUpperCase();
  if (sample === sample.toLowerCase() && sample !== sample.toUpperCase()) return (name) => name.toLowerCase();
  return (name) => name;
}

const mod = (value: number, modulus: number): number => ((value % modulus) + modulus) % modulus;
