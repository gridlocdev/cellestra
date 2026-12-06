import { CellRange } from '../../model/cellRange.ts';
import { CellError } from '../../values/cellError.ts';
import { CellValue } from '../../values/cellValue.ts';
import type { Expr } from '../ast/expr.ts';
import { approxEqual, booleanAsNumber, ValueComparer } from '../evaluation/valueComparer.ts';
import { textPattern } from './criteriaMatcher.ts';
import {
  defineFunction,
  defineReferenceFunction,
  type FormulaFunction,
  type FunctionEvaluator,
} from './formulaFunction.ts';
import { Arg, createMetadata } from './functionMetadata.ts';
import { isFailure, readBoolean, readInt } from './helpers.ts';
import { RangeValues } from './rangeValues.ts';

/**
 * The exact-match test of MATCH/VLOOKUP: plain value equality, never a criteria expression. Text is
 * compared case-insensitively with `*`/`?` wildcards (so ">3" only finds the text ">3"); numbers
 * match numbers within `approxEqual` and are never coerced from text; TRUE and FALSE are the
 * numbers 1 and 0, as in Calc. Error cells never match.
 */
function exactMatcher(lookup: CellValue): (v: CellValue) => boolean {
  switch (lookup.kind) {
    case 'text': {
      const test = textPattern(lookup.value);
      // A blank cell reads as "" here, so MATCH("", …, 0) finds the first blank.
      return (v) => (v.kind === 'text' ? test(v.value) : v.kind === 'empty' && test(''));
    }
    case 'number':
    case 'boolean': {
      const target = lookup.kind === 'number' ? lookup.value : Number(lookup.value);
      return (v) => {
        const n = booleanAsNumber(v);
        return n.kind === 'number' && approxEqual(n.value, target);
      };
    }
    case 'empty':
    case 'error':
    default:
      // A blank lookup value takes the shape of each cell it meets (0, "" or FALSE), as before.
      return (v) => v.kind !== 'error' && ValueComparer.compare(v, lookup) === 0;
  }
}

/** Whether a sorted search compares `v` with `lookup`: only values of the same type do, and TRUE/FALSE are numbers. */
function sameType(v: CellValue, lookup: CellValue): boolean {
  const numeric = (c: CellValue): boolean => c.kind === 'number' || c.kind === 'boolean';
  if (lookup.kind === 'empty') return numeric(v);
  if (numeric(lookup)) return numeric(v);
  return v.kind === lookup.kind;
}

/**
 * Position of `lookup` among the first `count` values `read` gives (−1 when absent), or the error
 * value to return. Values are read one at a time, so an exact match stops at the first hit.
 */
function search(
  read: (i: number) => CellValue,
  count: number,
  lookup: CellValue,
  matchType: number,
): number | CellValue {
  if (matchType === 0) {
    const matches = exactMatcher(lookup);
    for (let i = 0; i < count; i++) if (matches(read(i))) return i;
    return -1;
  }
  // Approximate: assume sorted (ascending for 1, descending for -1); take the last value on the
  // correct side of the lookup. Cells of another type (a text header above numbers, blanks, errors)
  // are skipped, not treated as the boundary.
  let best = -1;
  for (let i = 0; i < count; i++) {
    const v = read(i);
    if (!sameType(v, lookup)) continue;
    const cmp = ValueComparer.compare(booleanAsNumber(v), booleanAsNumber(lookup));
    if (cmp instanceof CellError) return CellValue.error(cmp);
    const onSide = matchType > 0 ? cmp <= 0 : cmp >= 0;
    if (!onSide) break; // sorted assumption: once past the boundary, stop
    best = i;
  }
  return best;
}

/**
 * `search` over the first `used` cells of a vector of `length`, where every cell past `used` is
 * empty (beyond the sheet's data). An exact match for an empty cell lands on the first of those.
 */
function searchUsed(
  read: (i: number) => CellValue,
  used: number,
  length: number,
  lookup: CellValue,
  matchType: number,
): number | CellValue {
  const position = search(read, used, lookup, matchType);
  if (position !== -1 || used >= length || matchType !== 0) return position;
  return search(() => CellValue.empty, 1, lookup, 0) === 0 ? used : -1;
}

function lookupTable(args: readonly Expr[], ev: FunctionEvaluator, vertical: boolean): CellValue {
  const lookup = ev.evaluate(args[0]!);
  if (lookup.kind === 'error') return lookup;
  const table = ev.tryEvaluateRange(args[1]!);
  if (!table) return CellValue.error(CellError.value('The lookup table must be a range.'));
  const index = readInt(ev, args[2]!);
  if (isFailure(index)) return index.failed;
  let approximate = true;
  if (args.length > 3) {
    const a = readBoolean(ev, args[3]!);
    if (isFailure(a)) return a.failed;
    approximate = a;
  }
  // The first row/column is the search vector.
  const position = searchUsed(
    (i) => (vertical ? table.get(i, 0) : table.get(0, i)),
    vertical ? table.usedRowCount : table.usedColumnCount,
    vertical ? table.rowCount : table.columnCount,
    lookup,
    approximate ? 1 : 0,
  );
  if (typeof position !== 'number') return position;
  if (position < 0) return CellValue.error(CellError.notAvailable('No match found.'));
  const otherCount = vertical ? table.columnCount : table.rowCount;
  if (index < 1 || index > otherCount) {
    return CellValue.error(CellError.reference(`Index ${index} is outside the table.`));
  }
  return vertical ? table.get(position, index - 1) : table.get(index - 1, position);
}

/**
 * The cells INDEX refers to, as Calc does: a row or column of 0 (or a column left out of a 2D range)
 * means all of them, so INDEX(A1:B3, 0, 2) is B1:B3. With one number, a single row is indexed by
 * column. A position past the range is #REF!.
 */
function indexReference(range: RangeValues, rowArg: number, colArg: number | null): CellRange | CellValue {
  let row = rowArg;
  let column = colArg ?? 0;
  if (colArg === null && range.rowCount === 1 && range.columnCount > 1) {
    row = 0;
    column = rowArg;
  }
  if (row < 0 || row > range.rowCount || column < 0 || column > range.columnCount) {
    return CellValue.error(CellError.reference('INDEX position is outside the range.'));
  }
  const r = range.range;
  const top = row === 0 ? r.top : r.top + row - 1;
  const bottom = row === 0 ? r.bottom : top;
  const left = column === 0 ? r.left : r.left + column - 1;
  const right = column === 0 ? r.right : left;
  return CellRange.fromBounds(top, left, bottom, right, r.sheet);
}

/**
 * The area INDEX reads: its 4th argument picks one (1-based) of a list of ranges such as
 * `(A1:B2,D1:E2)` or the sheets of a 3D range, and the first is the default. Past the last → #REF!.
 */
function indexSource(args: readonly Expr[], ev: FunctionEvaluator): RangeValues | CellValue {
  let area = 1;
  if (args.length > 3) {
    const a = readInt(ev, args[3]!);
    if (isFailure(a)) return a.failed;
    area = a;
  }
  const areas = ev.tryEvaluateAreas(args[0]!);
  if (!areas) {
    // Not a reference: evaluate it for its error, or say INDEX needs a range.
    const value = ev.evaluate(args[0]!);
    return value.kind === 'error' ? value : CellValue.error(CellError.value('INDEX needs a range.'));
  }
  // As LibreOffice: an area below 1 is a bad argument (Err:502, saved to .xlsx as #VALUE!), one past
  // the last area is #REF!.
  if (area < 1) return CellValue.error(CellError.value('INDEX areas are numbered from 1.'));
  const source = areas[area - 1];
  if (!source)
    return CellValue.error(CellError.reference(`INDEX has no area ${area}; it has ${areas.length}.`));
  return source;
}

/** The cells INDEX points at within its range (or inline array), or the error value it gives. */
function indexTarget(
  args: readonly Expr[],
  ev: FunctionEvaluator,
): { readonly source: RangeValues; readonly target: CellRange } | CellValue {
  const source = indexSource(args, ev);
  if (!(source instanceof RangeValues)) return source;
  const target = evaluateIndexIn(source, args, ev);
  return target instanceof CellRange ? { source, target } : target;
}

/** INDEX as a reference; an inline array has no cells to refer to. */
function evaluateIndex(args: readonly Expr[], ev: FunctionEvaluator): CellRange | CellValue {
  const found = indexTarget(args, ev);
  if (!('target' in found)) return found;
  if (found.source.isArray) return CellValue.error(CellError.value('An inline array is not a reference.'));
  return found.target;
}

/** INDEX where one value is needed. Out of an inline array it takes the one element it picks. */
function indexValue(args: readonly Expr[], ev: FunctionEvaluator): CellValue {
  const found = indexTarget(args, ev);
  if (!('target' in found)) return found;
  const { source, target } = found;
  if (!source.isArray) return ev.intersect(target);
  if (!target.isSingleCell)
    return CellValue.error(CellError.value('INDEX of an inline array must pick one element here.'));
  return source.get(target.top, target.left);
}

function evaluateIndexIn(
  range: RangeValues,
  args: readonly Expr[],
  ev: FunctionEvaluator,
): CellRange | CellValue {
  const rowArg = readInt(ev, args[1]!);
  if (isFailure(rowArg)) return rowArg.failed;
  let colArg: number | null = null;
  if (args.length > 2) {
    const c = readInt(ev, args[2]!);
    if (isFailure(c)) return c.failed;
    colArg = c;
  }
  return indexReference(range, rowArg, colArg);
}

/**
 * Where XLOOKUP finds `lookup` among `count` values (PRD §8.2), or -1. Mode 0 is plain equality (text
 * ignoring case, no wildcards), 2 reads wildcards, and -1 / 1 fall back to the largest smaller or
 * smallest larger value of the same type, in an unsorted range. `order` lists the positions to try.
 */
function xlookupPosition(
  read: (i: number) => CellValue,
  order: readonly number[],
  lookup: CellValue,
  matchMode: number,
): number | CellValue {
  const equal =
    matchMode === 2 && lookup.kind === 'text'
      ? exactMatcher(lookup)
      : (v: CellValue) =>
          lookup.kind === 'empty'
            ? v.kind === 'empty'
            : v.kind === lookup.kind && ValueComparer.compare(v, lookup) === 0;
  let best = -1;
  let bestValue: CellValue | null = null;
  for (const i of order) {
    const v = read(i);
    if (v.kind === 'error') continue;
    if (equal(v)) return i;
    if (matchMode !== -1 && matchMode !== 1) continue;
    if (v.kind !== lookup.kind || (v.kind !== 'number' && v.kind !== 'text')) continue;
    const cmp = ValueComparer.compare(v, lookup);
    if (cmp instanceof CellError) return CellValue.error(cmp);
    if (matchMode === -1 ? cmp >= 0 : cmp <= 0) continue;
    const better = bestValue === null ? 0 : ValueComparer.compare(v, bestValue);
    if (better instanceof CellError) return CellValue.error(better);
    if (bestValue === null || (matchMode === -1 ? better > 0 : better < 0)) {
      best = i;
      bestValue = v;
    }
  }
  return best;
}

/** What XLOOKUP gives: the row or column of the return range it found, or the value to show instead. */
function xlookupTarget(
  args: readonly Expr[],
  ev: FunctionEvaluator,
): { readonly source: RangeValues; readonly target: CellRange } | CellValue {
  const lookup = ev.evaluate(args[0]!);
  if (lookup.kind === 'error') return lookup;
  const keys = ev.tryEvaluateRange(args[1]!);
  const values = ev.tryEvaluateRange(args[2]!);
  if (!keys || !values)
    return CellValue.error(CellError.value('XLOOKUP searches a range and returns from a range.'));
  if (keys.rowCount !== 1 && keys.columnCount !== 1)
    return CellValue.error(CellError.value('XLOOKUP searches a single row or column.'));
  const vertical = keys.columnCount === 1 && !(keys.rowCount === 1 && values.rowCount === 1);
  const length = vertical ? keys.rowCount : keys.columnCount;
  if ((vertical ? values.rowCount : values.columnCount) !== length)
    return CellValue.error(
      CellError.value('XLOOKUP’s return range must be as long as the range it searches.'),
    );
  const mode = (at: number, fallback: number): number | CellValue => {
    if (args.length <= at) return fallback;
    const n = readInt(ev, args[at]!);
    return isFailure(n) ? n.failed : n;
  };
  const matchMode = mode(4, 0);
  if (typeof matchMode !== 'number') return matchMode;
  const searchMode = mode(5, 1);
  if (typeof searchMode !== 'number') return searchMode;
  if (![0, -1, 1, 2].includes(matchMode))
    return CellValue.error(CellError.value(`XLOOKUP has no match mode ${matchMode}.`));
  if (![1, -1, 2, -2].includes(searchMode))
    return CellValue.error(CellError.value(`XLOOKUP has no search mode ${searchMode}.`));
  // Past the range's data every cell is empty: search the used part, and the first empty cell after it.
  const used = Math.min(length, (vertical ? keys.usedRowCount : keys.usedColumnCount) + 1);
  const order = Array.from({ length: used }, (_, i) => i);
  if (searchMode < 0) order.reverse();
  const position = xlookupPosition(
    (i) => (vertical ? keys.get(i, 0) : keys.get(0, i)),
    order,
    lookup,
    matchMode,
  );
  if (typeof position !== 'number') return position;
  if (position < 0) {
    if (args.length > 3) return ev.evaluate(args[3]!);
    return CellValue.error(CellError.notAvailable('No match found.'));
  }
  const r = values.range;
  const target = vertical
    ? CellRange.fromBounds(r.top + position, r.left, r.top + position, r.right, r.sheet)
    : CellRange.fromBounds(r.top, r.left + position, r.bottom, r.left + position, r.sheet);
  return { source: values, target };
}

/** XLOOKUP as a reference, so SUM(XLOOKUP(…)) adds the whole row it found. */
function xlookupReference(args: readonly Expr[], ev: FunctionEvaluator): CellRange | CellValue {
  const found = xlookupTarget(args, ev);
  if (!('target' in found)) return found;
  if (found.source.isArray) return CellValue.error(CellError.value('An inline array is not a reference.'));
  return found.target;
}

/** XLOOKUP where one value is needed: one cell found is its value; a row or column meets the formula's cell. */
function xlookupValue(args: readonly Expr[], ev: FunctionEvaluator): CellValue {
  const found = xlookupTarget(args, ev);
  if (!('target' in found)) return found;
  const { source, target } = found;
  if (!source.isArray) return ev.intersect(target);
  if (!target.isSingleCell)
    return CellValue.error(CellError.value('XLOOKUP of an inline array must find one element here.'));
  return source.get(target.top - source.range.top, target.left - source.range.left);
}

/** The lookup & reference functions. */
export function lookupFunctions(): FormulaFunction[] {
  return [
    defineFunction(
      createMetadata(
        'VLOOKUP',
        'lookup',
        'Looks up a value in the first column of a table and returns a value in the same row.',
        'any',
        'VLOOKUP(A1, D1:F20, 3, FALSE)',
        Arg.any('lookup'),
        Arg.range('table'),
        Arg.number('column'),
        Arg.boolean('approximate', { optional: true }),
      ),
      (args, ev) => lookupTable(args, ev, true),
    ),
    defineFunction(
      createMetadata(
        'HLOOKUP',
        'lookup',
        'Looks up a value in the first row of a table and returns a value in the same column.',
        'any',
        'HLOOKUP(A1, D1:Z2, 2, FALSE)',
        Arg.any('lookup'),
        Arg.range('table'),
        Arg.number('row'),
        Arg.boolean('approximate', { optional: true }),
      ),
      (args, ev) => lookupTable(args, ev, false),
    ),
    defineFunction(
      createMetadata(
        'MATCH',
        'lookup',
        'Returns the position of a value within a row or column.',
        'number',
        'MATCH(A1, D1:D20, 0)',
        Arg.any('lookup'),
        Arg.range('range'),
        Arg.number('match_type', { optional: true }),
      ),
      (args, ev) => {
        const lookup = ev.evaluate(args[0]!);
        if (lookup.kind === 'error') return lookup;
        const range = ev.tryEvaluateRange(args[1]!);
        if (!range) return CellValue.error(CellError.value('MATCH needs a range to search.'));
        let matchType = 1;
        if (args.length > 2) {
          const m = readInt(ev, args[2]!);
          if (isFailure(m)) return m.failed;
          matchType = m;
        }
        if (range.rowCount !== 1 && range.columnCount !== 1) {
          return CellValue.error(CellError.notAvailable('MATCH needs a single row or column.'));
        }
        const vertical = range.columnCount === 1;
        const position = searchUsed(
          (i) => (vertical ? range.get(i, 0) : range.get(0, i)),
          vertical ? range.usedRowCount : range.usedColumnCount,
          vertical ? range.rowCount : range.columnCount,
          lookup,
          matchType,
        );
        if (typeof position !== 'number') return position;
        return position < 0
          ? CellValue.error(CellError.notAvailable('No match found.'))
          : CellValue.number(position + 1);
      },
    ),
    defineReferenceFunction(
      createMetadata(
        'INDEX',
        'lookup',
        'Returns the value at a position within a range, or a whole row or column when one is 0. With a list of ranges, area picks which one.',
        'any',
        'INDEX(A1:C10, 2, 3)',
        Arg.range('range'),
        Arg.number('row'),
        Arg.number('column', { optional: true }),
        Arg.number('area', { optional: true }),
      ),
      evaluateIndex,
      indexValue,
    ),
    defineReferenceFunction(
      createMetadata(
        'XLOOKUP',
        'lookup',
        'Finds a value in a row or column and returns what is in the same place in another range.',
        'any',
        'XLOOKUP(A2, D2:D20, E2:E20, "Not found")',
        Arg.any('lookup'),
        Arg.range('lookup_range'),
        Arg.range('return_range'),
        Arg.any('if_not_found', { optional: true }),
        Arg.number('match_mode', { optional: true }),
        Arg.number('search_mode', { optional: true }),
      ),
      xlookupReference,
      xlookupValue,
    ),
  ];
}
