import { describe, expect, it } from 'vitest';
import { InputParser } from '../../src/editing/inputParser.ts';
import { DateConversion } from '../../src/formulas/evaluation/dateConversion.ts';
import { NumberFormats } from '../../src/styling/cellStyle.ts';
import { NumberFormatter } from '../../src/styling/numberFormatter.ts';
import { CellValue } from '../../src/values/cellValue.ts';

const EN_US = 'en-US';
const serial = (year: number, month: number, day: number): number =>
  DateConversion.toSerial({ year, month, day, hour: 0, minute: 0, second: 0, millisecond: 0 });

describe('InputParser', () => {
  it.each([
    ["'007", '007'],
    ["'=notaformula", '=notaformula'],
    ["'5", '5'],
    ["'TRUE", 'TRUE'],
    ["''double", "'double"], // only the first apostrophe is the flag
  ])('leading apostrophe forces text: %s', (typed, stored) => {
    const parsed = InputParser.parse(typed, EN_US);
    expect(parsed.formula).toBeNull();
    expect(parsed.value).toEqual(CellValue.text(stored)); // apostrophe stripped, not displayed
  });

  it('bare number still parses as number', () => {
    const v = InputParser.parse('007', EN_US).value;
    expect(v.kind).toBe('number');
    expect(CellValue.asNumber(v)).toBe(7);
  });

  it('slash date coerces to serial with date format', () => {
    const parsed = InputParser.parse('6/7/2026', EN_US);
    expect(parsed.value.kind).toBe('number');
    expect(CellValue.asNumber(parsed.value)).toBeCloseTo(serial(2026, 6, 7), 9);
    expect(parsed.suggestedFormat).not.toBeNull();
    expect(NumberFormats.kind(parsed.suggestedFormat!)).toBe('date');
  });

  it('ISO date coerces to serial', () => {
    const parsed = InputParser.parse('2026-06-07', EN_US);
    expect(parsed.value.kind).toBe('number');
    expect(CellValue.asNumber(parsed.value)).toBeCloseTo(serial(2026, 6, 7), 9);
    expect(NumberFormats.kind(parsed.suggestedFormat!)).toBe('date');
  });

  it('date parsing follows locale day-month order', () => {
    // 03/04/2026 is 3 April in de-DE, 4 March in en-US (#38).
    expect(CellValue.asNumber(InputParser.parse('03/04/2026', 'de-DE').value)).toBeCloseTo(
      serial(2026, 4, 3),
      9,
    );
    expect(CellValue.asNumber(InputParser.parse('03/04/2026', EN_US).value)).toBeCloseTo(
      serial(2026, 3, 4),
      9,
    );
  });

  // Two-digit years resolve on LibreOffice Calc's 1930–2029 window: 00–29 → 2000–2029, 30–99 → 1930–1999.
  it.each([
    ['6/7/26', 2026],
    ['6/7/29', 2029],
    ['6/7/30', 1930],
    ['6/7/99', 1999],
    ['6/7/00', 2000],
  ])('two-digit year uses the Calc 1930 window: %s', (typed, expectedYear) => {
    const parsed = InputParser.parse(typed, EN_US);
    expect(parsed.value.kind).toBe('number');
    expect(CellValue.asNumber(parsed.value)).toBeCloseTo(serial(expectedYear, 6, 7), 9);
  });

  it('plain text and codes are not coerced to dates', () => {
    expect(InputParser.parse('May', EN_US).value.kind).toBe('text'); // month name alone stays text
    expect(InputParser.parse('part-2', EN_US).value.kind).toBe('text'); // hyphenated token stays text
    expect(InputParser.parse('hello', EN_US).suggestedFormat).toBeNull();
  });
});

describe('InputParser: typed times (PRD §8.3)', () => {
  const day = (h: number, m: number, s = 0) => (h * 3600 + m * 60 + s) / 86_400;

  it.each([
    ['9:30', day(9, 30), 'h:mm', '9:30'],
    ['09:30:15', day(9, 30, 15), 'h:mm:ss', '9:30:15'],
    ['0:05', day(0, 5), 'h:mm', '0:05'],
    ['9:30 pm', day(21, 30), 'h:mm AM/PM', '9:30 PM'],
    ['12:15AM', day(0, 15), 'h:mm AM/PM', '12:15 AM'],
    ['12:00 PM', day(12, 0), 'h:mm AM/PM', '12:00 PM'],
    ['27:15', day(27, 15), '[h]:mm', '27:15'],
  ])('%s is a time', (typed, value, code, shown) => {
    const parsed = InputParser.parse(typed, EN_US);
    expect(CellValue.asNumber(parsed.value)).toBeCloseTo(value, 12);
    expect(parsed.suggestedFormat?.code).toBe(code);
    expect(NumberFormatter.format(parsed.value, code, EN_US)).toBe(shown);
    expect(NumberFormats.kind(parsed.suggestedFormat!)).toBe('time');
  });

  it.each([
    ['2026-06-07 9:30', serial(2026, 6, 7) + day(9, 30), 'yyyy-mm-dd h:mm', '2026-06-07 9:30'],
    ['2026-06-07T09:30:00', serial(2026, 6, 7) + day(9, 30), 'yyyy-mm-dd h:mm:ss', '2026-06-07 9:30:00'],
    ['6/7/2026 9:30 pm', serial(2026, 6, 7) + day(21, 30), 'm/d/yyyy h:mm AM/PM', '6/7/2026 9:30 PM'],
  ])('%s is a date and time', (typed, value, code, shown) => {
    const parsed = InputParser.parse(typed, EN_US);
    expect(CellValue.asNumber(parsed.value)).toBeCloseTo(value, 9);
    expect(parsed.suggestedFormat?.code).toBe(code);
    expect(NumberFormatter.format(parsed.value, code, EN_US)).toBe(shown);
    expect(NumberFormats.kind(parsed.suggestedFormat!)).toBe('dateTime');
  });

  it.each([
    '16:9',
    '9:60',
    '9:30:61',
    '13:00 pm',
    '0:30 am',
    '9:3',
    ':30',
    '9:30 xm',
    '2026-06-07 27:00',
    'Room 9:30',
    '1:2:3',
  ])('%s stays text', (typed) => {
    const parsed = InputParser.parse(typed, EN_US);
    expect(parsed.value).toEqual(CellValue.text(typed));
    expect(parsed.suggestedFormat).toBeNull();
  });

  it('reads back the text the formula bar shows for a time or date-time cell', () => {
    for (const [code, value] of [
      ['HH:MM:SS', day(9, 30, 15)],
      ['YYYY-MM-DD HH:MM:SS', serial(2026, 6, 7) + day(9, 30, 15)],
    ] as const) {
      const text = NumberFormatter.format(CellValue.number(value), code, EN_US);
      expect(CellValue.asNumber(InputParser.parse(text, EN_US).value), text).toBeCloseTo(value, 9);
    }
  });
});

describe('InputParser: percents, money and thousands (PRD §8.3)', () => {
  const shown = (typed: string, locale = EN_US) => {
    const parsed = InputParser.parse(typed, locale);
    const code = parsed.suggestedFormat?.code ?? 'General';
    return {
      value: CellValue.asNumber(parsed.value),
      code,
      text: NumberFormatter.format(parsed.value, code, locale),
    };
  };

  it.each([
    ['5%', 0.05, '0%', '5%'],
    ['2.5%', 0.025, '0.0%', '2.5%'],
    ['-10 %', -0.1, '0%', '-10%'],
    ['12.34567%', 0.1234567, '0.0000%', '12.3457%'],
  ])('a percent %s is a fraction shown as a percent', (typed, value, code, text) => {
    const s = shown(typed);
    expect(s.value).toBeCloseTo(value, 12);
    expect([s.code, s.text]).toEqual([code, text]);
  });

  it.each([
    ['$1249.50', 1249.5, '$#,##0.00', '$1,249.50'],
    ['$1,250', 1250, '$#,##0.00', '$1,250.00'],
    ['1,234', 1234, '#,##0', '1,234'],
    ['1,234.5', 1234.5, '#,##0.0', '1,234.5'],
  ])('%s keeps its look', (typed, value, code, text) => {
    expect(shown(typed)).toEqual({ value, code, text });
  });

  it('a plain number, and text with a percent sign, ask for no format', () => {
    expect(shown('1234.5').code).toBe('General');
    expect(InputParser.parse('5%off', EN_US).value).toEqual(CellValue.text('5%off'));
    expect(InputParser.parse('%', EN_US).value).toEqual(CellValue.text('%'));
  });

  it('reads money and groups the locale’s way', () => {
    expect(shown('1.234,5', 'de-DE')).toMatchObject({ value: 1234.5, code: '#,##0.0' });
    expect(shown('12,5 %', 'de-DE')).toMatchObject({ value: 0.125, code: '0.0%' });
    expect(shown('£20', 'en-GB')).toMatchObject({ value: 20, code: '£#,##0.00' });
  });
});
