import type { Expr } from '../formulas/ast/expr.ts';
import { Parser } from '../formulas/parsing/parser.ts';
import type { CellAddress } from '../model/cellAddress.ts';
import type { Workbook } from '../model/workbook.ts';
import { NumberFormats, type NumberFormat } from '../styling/cellStyle.ts';
import type { NumberFormatKind } from '../styling/numberFormatParser.ts';
import { shortDateCode } from './inputParser.ts';

/** A format a result carries, with its kind so the rules can tell money from dates. */
interface Typed {
  readonly format: NumberFormat;
  readonly kind: NumberFormatKind;
}

/** The kinds a result carries on to the formulas that use it: what a reader would want kept. */
const CARRIED: ReadonlySet<NumberFormatKind> = new Set(['currency', 'percent', 'date', 'time', 'dateTime']);

/** Functions whose result is one of their values, so it keeps that value's format. */
const KEEPS_VALUES = new Set([
  'SUM',
  'AVERAGE',
  'MIN',
  'MAX',
  'MEDIAN',
  'ABS',
  'ROUND',
  'ROUNDUP',
  'ROUNDDOWN',
  'IFERROR',
  'IFNA',
]);

/** Functions that make a date (TODAY, DATE…), a date and time (NOW) or a time (TIME). */
const MAKES: Readonly<Record<string, 'date' | 'dateTime' | 'time'>> = {
  TODAY: 'date',
  DATE: 'date',
  EDATE: 'date',
  EOMONTH: 'date',
  WORKDAY: 'date',
  NOW: 'dateTime',
  TIME: 'time',
};

/**
 * The format a formula's result has (PRD §8.3), worked out from the formula as it is entered: a
 * price times a quantity is money, a sum of amounts is money, a date plus days is a date. Null when
 * the result has none worth showing (a count, text, a ratio) or the formula can't be read.
 */
export function formulaResultFormat(
  workbook: Workbook,
  sheet: string,
  formula: string,
  locale: string,
): NumberFormat | null {
  let expr: Expr;
  try {
    expr = Parser.parse(formula);
  } catch {
    return null;
  }
  return new Inference(workbook, sheet, locale).of(expr)?.format ?? null;
}

class Inference {
  readonly #workbook: Workbook;
  readonly #sheet: string;
  readonly #locale: string;

  constructor(workbook: Workbook, sheet: string, locale: string) {
    this.#workbook = workbook;
    this.#sheet = sheet;
    this.#locale = locale;
  }

  of(expr: Expr): Typed | null {
    switch (expr.kind) {
      case 'reference':
        return this.cell(expr.address, 0, 0);
      case 'range':
      case 'sheetSpan':
        return this.cell(expr.range.start, 0, 0);
      case 'unary':
        if (expr.operator === 'percent') return typed(NumberFormats.of('0%'));
        return this.of(expr.operand);
      case 'binary':
        return this.binary(expr.operator, expr.left, expr.right);
      case 'call':
        return this.call(expr.name, expr.args);
      // A constant, an array, a name or a broken reference carries no format.
      case 'literal':
      case 'array':
      case 'name':
      case 'refError':
        return null;
    }
  }

  private binary(operator: string, leftExpr: Expr, rightExpr: Expr): Typed | null {
    const left = this.of(leftExpr);
    const right = this.of(rightExpr);
    switch (operator) {
      case 'add':
        return left ?? right;
      case 'subtract':
        // A date minus a date is a number of days.
        if (isDate(left) && isDate(right)) return null;
        return left ?? right;
      case 'multiply':
        return money(left) ?? money(right);
      case 'divide':
        // Money over money is a ratio; money over a count is still money.
        return money(right) ? null : money(left);
      default:
        return null;
    }
  }

  private call(name: string, args: readonly Expr[]): Typed | null {
    const made = MAKES[name];
    if (made === 'date') return typed(NumberFormats.of(shortDateCode(this.#locale)));
    if (made === 'dateTime') return typed(NumberFormats.of(`${shortDateCode(this.#locale)} h:mm`));
    if (made === 'time') return typed(NumberFormats.of('h:mm'));
    const first = (list: readonly Expr[]): Typed | null => {
      for (const arg of list) {
        const t = this.of(arg);
        if (t) return t;
      }
      return null;
    };
    if (KEEPS_VALUES.has(name)) return first(args);
    switch (name) {
      case 'IF':
        return first(args.slice(1, 3));
      case 'SUBTOTAL':
        return first(args.slice(1));
      case 'SUMIF':
      case 'AVERAGEIF':
        return first(args.length > 2 ? [args[2]!] : args.slice(0, 1));
      case 'SUMIFS':
      case 'AVERAGEIFS':
      case 'INDEX':
        return first(args.slice(0, 1));
      case 'XLOOKUP':
        return first(args.slice(2, 3));
      case 'LOOKUP':
        return first(args.length > 2 ? [args[2]!] : args.slice(1, 2));
      case 'VLOOKUP':
      case 'HLOOKUP':
        return this.lookupColumn(args[1], args[2], name === 'VLOOKUP');
      default:
        return null;
    }
  }

  /** VLOOKUP's (or HLOOKUP's) result column (row) of its table, when the index is a number as typed. */
  private lookupColumn(table: Expr | undefined, index: Expr | undefined, vertical: boolean): Typed | null {
    if (table?.kind !== 'range' || index?.kind !== 'literal' || index.value.kind !== 'number') return null;
    const n = Math.trunc(index.value.value) - 1;
    if (n < 0) return null;
    return this.cell(table.range.start, vertical ? 0 : n, vertical ? n : 0);
  }

  private cell(address: CellAddress, down: number, across: number): Typed | null {
    const ws = this.#workbook.findSheet(address.sheet ?? this.#sheet);
    if (!ws) return null;
    const style = this.#workbook.styles.get(ws.effectiveStyleId(address.row + down, address.column + across));
    return typed(style.numberFormat);
  }
}

function typed(format: NumberFormat): Typed | null {
  const kind = NumberFormats.kind(format);
  return CARRIED.has(kind) ? { format, kind } : null;
}

const isDate = (t: Typed | null): boolean => t?.kind === 'date' || t?.kind === 'dateTime';
const money = (t: Typed | null): Typed | null => (t?.kind === 'currency' ? t : null);
