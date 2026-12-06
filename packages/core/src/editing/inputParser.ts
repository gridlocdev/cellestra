import { civilFromDays, DateConversion, daysFromCivil } from '../formulas/evaluation/dateConversion.ts';
import { localeInfo, safeLocale } from '../formulas/evaluation/localeInfo.ts';
import { parseNumberAny } from '../formulas/evaluation/valueParsing.ts';
import { NumberFormats, type NumberFormat } from '../styling/cellStyle.ts';
import { CellValue } from '../values/cellValue.ts';

/** What a typed cell entry means: a formula (source without `=`), or a literal plus a suggested format. */
export interface ParsedInput {
  readonly formula: string | null;
  readonly value: CellValue;
  /**
   * A format the entry implies — a typed date or time, a percent, a currency amount, or a number
   * with thousands separators — applied only over a General format.
   */
  readonly suggestedFormat: NumberFormat | null;
}

/**
 * Interprets text typed into a cell (PRD §8.3) in the given locale: `'` forces text, `=` starts a
 * formula, TRUE/FALSE are booleans, then a percent (`5%` is 0.05), a locale number (a currency
 * amount or a number written with thousands separators keeps that look), then an ISO or slash
 * date, a time, or a date and time, else text.
 */
export const InputParser = {
  parse(text: string, locale: string): ParsedInput {
    if (!text) return literal(CellValue.empty);
    // The apostrophe is an input flag, not part of the stored value ('007, '=notaformula).
    if (text[0] === "'") return literal(CellValue.text(text.slice(1)));
    if (text[0] === '=' && text.length > 1)
      return { formula: text.slice(1), value: CellValue.empty, suggestedFormat: null };
    const upper = text.toUpperCase();
    if (upper === 'TRUE') return literal(CellValue.boolean(true));
    if (upper === 'FALSE') return literal(CellValue.boolean(false));
    const info = localeInfo(locale);
    const percent = tryParsePercent(text, locale);
    if (percent) return percent;
    const number = parseNumberAny(text, info);
    if (number !== null)
      return {
        formula: null,
        value: CellValue.number(number),
        suggestedFormat: typedNumberFormat(text, locale),
      };
    const date = tryParseDate(text, locale) ?? tryParseTime(text) ?? tryParseDateTime(text, locale);
    if (date) return { formula: null, value: CellValue.number(date.serial), suggestedFormat: date.format };
    return literal(CellValue.text(text));
  },
} as const;

/** Decimals a typed number keeps in its format, at most: more is float noise, not precision. */
const MAX_TYPED_DECIMALS = 4;
/** Money shows its cents even when an amount is round. */
const CURRENCY_DECIMALS = 2;

/** `5%`, `2.5 %`, `-10%`: the number divided by 100, shown as a percent to the decimals typed. */
function tryParsePercent(text: string, locale: string): ParsedInput | null {
  const trimmed = text.trim();
  if (!trimmed.endsWith('%')) return null;
  const body = trimmed.slice(0, -1).trimEnd();
  const info = localeInfo(locale);
  if (!body || body.includes(info.currencySymbol)) return null;
  const n = parseNumberAny(body, info);
  if (n === null) return null;
  const decimals = Math.min(fractionDigits(body, info.decimal), MAX_TYPED_DECIMALS);
  return {
    formula: null,
    value: CellValue.number(n / 100),
    suggestedFormat: NumberFormats.of(decimals === 0 ? '0%' : `0.${'0'.repeat(decimals)}%`),
  };
}

/** The look a typed number asks for: a currency amount or a grouped number keeps it; a plain one has none. */
function typedNumberFormat(text: string, locale: string): NumberFormat | null {
  const info = localeInfo(locale);
  const decimals = Math.min(fractionDigits(text, info.decimal), MAX_TYPED_DECIMALS);
  const zeros = (n: number): string => (n === 0 ? '' : `.${'0'.repeat(n)}`);
  if (info.currencySymbol && text.includes(info.currencySymbol))
    return NumberFormats.of(
      `${currencySymbolCode(locale)}#,##0${zeros(Math.max(decimals, CURRENCY_DECIMALS))}`,
    );
  // A space as the separator (fr-FR) is too easily typed by accident to read as asking for one.
  if (info.group.trim() && text.includes(info.group)) return NumberFormats.of(`#,##0${zeros(decimals)}`);
  return null;
}

/** Digits after the decimal separator as typed. */
function fractionDigits(text: string, decimal: string): number {
  const at = text.lastIndexOf(decimal);
  if (at < 0) return 0;
  let digits = 0;
  for (let i = at + decimal.length; i < text.length && /[0-9]/.test(text[i]!); i++) digits++;
  return digits;
}

/** The locale's currency symbol as a format code writes it: bare when it is a known sign, quoted otherwise. */
export function currencySymbolCode(locale: string): string {
  const symbol = localeInfo(locale).currencySymbol;
  return /^[$€£¥¤]+$/.test(symbol) ? symbol : `"${symbol}"`;
}

function literal(value: CellValue): ParsedInput {
  return { formula: null, value, suggestedFormat: null };
}

interface Dated {
  readonly serial: number;
  readonly format: NumberFormat;
}

function tryParseDate(text: string, locale: string): Dated | null {
  const date = dateCode(text.trim(), locale);
  return date && { serial: date.serial, format: NumberFormats.of(date.code) };
}

/** An ISO or slash date's serial and the format code it implies. */
function dateCode(trimmed: string, locale: string): { serial: number; code: string } | null {
  if (isIsoDate(trimmed)) {
    const parts = trimmed.split('-');
    if (parts.length === 3) {
      const serial = civilSerial(Number(parts[0]), Number(parts[1]), Number(parts[2]));
      if (serial !== null) return { serial, code: 'yyyy-mm-dd' };
    }
  }
  if (trimmed.includes('/')) {
    const serial = parseSlashDate(trimmed, locale);
    if (serial !== null) return { serial, code: shortDateCode(locale) };
  }
  return null;
}

/** `h:mm`, `h:mm:ss`, either with AM or PM after it (with or without a space). Minutes and seconds take two digits. */
const TIME = /^(\d{1,4}):(\d{2})(?::(\d{2}))?(?:\s*([ap])m)?$/i;
const SECONDS_PER_DAY = 86_400;

/** A time of day (a fraction of a day), or a duration past 23 hours; `dayTime` refuses the duration. */
function timeCode(trimmed: string, dayTime: boolean): { fraction: number; code: string } | null {
  const m = TIME.exec(trimmed);
  if (!m) return null;
  let hours = Number(m[1]);
  const minutes = Number(m[2]);
  const seconds = m[3] === undefined ? null : Number(m[3]);
  const half = m[4]?.toLowerCase();
  if (minutes > 59 || (seconds ?? 0) > 59) return null;
  const tail = seconds === null ? ':mm' : ':mm:ss';
  let code: string;
  if (half !== undefined) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (half === 'p' ? 12 : 0);
    code = `h${tail} AM/PM`;
  } else if (hours > 23) {
    if (dayTime) return null;
    code = `[h]${tail}`;
  } else code = `h${tail}`;
  return { fraction: (hours * 3600 + minutes * 60 + (seconds ?? 0)) / SECONDS_PER_DAY, code };
}

function tryParseTime(text: string): Dated | null {
  const time = timeCode(text.trim(), false);
  return time && { serial: time.fraction, format: NumberFormats.of(time.code) };
}

/** A date, then a space or `T`, then a time of day: `2026-06-07 9:30`, `6/7/2026 9:30 pm`, `2026-06-07T09:30`. */
function tryParseDateTime(text: string, locale: string): Dated | null {
  const m = /^(\S+?)(?:\s+|T)(\d.*)$/.exec(text.trim());
  if (!m) return null;
  const date = dateCode(m[1]!, locale);
  const time = date && timeCode(m[2]!.trim(), true);
  return (
    date &&
    time && { serial: date.serial + time.fraction, format: NumberFormats.of(`${date.code} ${time.code}`) }
  );
}

/** yyyy-m-d with 1- or 2-digit month/day: a dash at index 4, another later, digits and dashes only. */
function isIsoDate(text: string): boolean {
  const first = text.indexOf('-');
  const last = text.lastIndexOf('-');
  return first === 4 && last !== first && /^[\d-]+$/.test(text);
}

/** Numeric d/m/y in the locale's field order; two-digit years on Calc's 1930–2029 window. */
function parseSlashDate(text: string, locale: string): number | null {
  const fields = text.split('/').map((f) => f.trim());
  if (fields.length !== 3 || fields.some((f) => !/^\d{1,4}$/.test(f))) return null;
  const order = localeInfo(locale).dateOrder;
  let year = 0;
  let month = 0;
  let day = 0;
  order.forEach((part, i) => {
    const f = fields[i]!;
    const n = Number(f);
    if (part === 'year') year = f.length <= 2 ? (n <= 29 ? 2000 + n : 1900 + n) : n;
    else if (part === 'month') month = n;
    else day = n;
  });
  return civilSerial(year, month, day);
}

/** The serial of a real calendar date, or null (31 February, month 13, year 0). */
function civilSerial(year: number, month: number, day: number): number | null {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const back = civilFromDays(daysFromCivil(year, month, day));
  if (back.year !== year || back.month !== month || back.day !== day) return null;
  return DateConversion.toSerial({ year, month, day, hour: 0, minute: 0, second: 0, millisecond: 0 });
}

const shortDateCodes = new Map<string, string>();

/** The locale's numeric short-date pattern as a format code (`m/d/yyyy`, `dd.mm.yyyy`). */
export function shortDateCode(locale: string): string {
  let code = shortDateCodes.get(locale);
  if (code !== undefined) return code;
  const fmt = new Intl.DateTimeFormat(safeLocale(locale), {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    timeZone: 'UTC',
  });
  // 2 January: a padded field reads "01"/"02", an unpadded one "1"/"2".
  code = '';
  for (const p of fmt.formatToParts(new Date(Date.UTC(2026, 0, 2)))) {
    if (p.type === 'year') code += 'yyyy';
    else if (p.type === 'month') code += p.value.length > 1 ? 'mm' : 'm';
    else if (p.type === 'day') code += p.value.length > 1 ? 'dd' : 'd';
    else if (p.type === 'literal') code += /[a-zA-Z]/.test(p.value) ? `"${p.value}"` : p.value;
  }
  if (!code.includes('yyyy')) code = 'yyyy-mm-dd';
  shortDateCodes.set(locale, code);
  return code;
}
