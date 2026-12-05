import type { ChartDefinition } from '@cellestra/charts';
import { cloneChart } from '@cellestra/charts';
import type { ColumnFilter, DataValidation, FilterSpec, SortSpec, Table } from '../data/types.ts';
import { Expr } from '../formulas/ast/expr.ts';
import { CellAddress } from '../model/cellAddress.ts';
import { CellRange } from '../model/cellRange.ts';
import type { NamedRange } from '../model/namedRange.ts';
import type { SheetObject } from '../model/sheetObject.ts';
import { SheetDimensions } from '../model/sheetDimensions.ts';
import type { Workbook } from '../model/workbook.ts';
import { rewriteFormula } from './formulaRewrite.ts';
import type { Worksheet } from '../model/worksheet.ts';
import {
  captureStyleMaps,
  restoreStyleMaps,
  transformStyleMaps,
  type StyleMapSnapshot,
} from './styleMapReferences.ts';

/**
 * A reference fix-up, the same one formulas get: rewrite `expr` as seen from `homeSheet` (the sheet
 * an unqualified reference means). A reference that no longer exists comes back as `refError`.
 */
export type ReferenceTransform = (expr: Expr, homeSheet: string) => Expr;

/** One sheet's reference-holding state outside its cells. */
interface SheetReferences {
  readonly validations: readonly DataValidation[];
  readonly activeFilter: CellRange | null;
  readonly activeFilterSpec: FilterSpec | null;
  readonly activeSort: SortSpec | null;
  readonly chart: ChartDefinition | null;
  /** Immutable, so the list itself is the snapshot. */
  readonly objects: readonly SheetObject[];
}

/** Everything outside cell formulas that names cells, for undo of a structural edit or a rename. */
export interface ReferenceSnapshot {
  readonly names: readonly NamedRange[];
  readonly sheets: ReadonlyMap<string, SheetReferences>;
  readonly styleMaps: StyleMapSnapshot;
}

const key = (name: string): string => name.toLowerCase();

export function captureReferences(workbook: Workbook): ReferenceSnapshot {
  const sheets = new Map<string, SheetReferences>();
  for (const s of workbook.worksheets) {
    sheets.set(key(s.name), {
      validations: [...s.validations],
      activeFilter: s.activeFilter,
      activeFilterSpec: s.activeFilterSpec,
      activeSort: s.activeSort,
      chart: s.chart ? cloneChart(s.chart) : null,
      objects: s.objects,
    });
  }
  return { names: [...workbook.namedRanges], sheets, styleMaps: captureStyleMaps(workbook) };
}

/** Put back what `captureReferences` saw; sheets are matched by (current) name. */
export function restoreReferences(workbook: Workbook, snapshot: ReferenceSnapshot): void {
  workbook.replaceNamedRanges(snapshot.names);
  restoreStyleMaps(workbook, snapshot.styleMaps);
  for (const s of workbook.worksheets) {
    const saved = snapshot.sheets.get(key(s.name));
    if (!saved) continue;
    s.replaceValidations(saved.validations);
    s.activeFilter = saved.activeFilter;
    s.activeFilterSpec = saved.activeFilterSpec;
    s.activeSort = saved.activeSort;
    s.chart = saved.chart ? cloneChart(saved.chart) : null;
    s.objects = saved.objects;
  }
}

/** A range through the transform; null when it was deleted. */
export function transformRange(
  range: CellRange,
  homeSheet: string,
  transform: ReferenceTransform,
): CellRange | null {
  const out = transform(Expr.range(range), homeSheet);
  return out.kind === 'range' ? out.range : null;
}

/** Where a sheet column lands (a whole-column probe, so row edits never lose it); null if deleted. */
export function transformColumn(
  column: number,
  homeSheet: string,
  transform: ReferenceTransform,
): number | null {
  const probe = new CellRange(
    new CellAddress(column, 0, false, true),
    new CellAddress(column, SheetDimensions.maxRows - 1, false, true),
  );
  return transformRange(probe, homeSheet, transform)?.left ?? null;
}

/** Filter criteria keyed by absolute column, re-keyed; columns that were deleted lose their criteria. */
export function transformFilterSpec(
  spec: FilterSpec,
  homeSheet: string,
  transform: ReferenceTransform,
): FilterSpec {
  const columns = new Map<number, ColumnFilter>();
  for (const [column, criteria] of spec.columns) {
    const mapped = transformColumn(column, homeSheet, transform);
    if (mapped !== null) columns.set(mapped, criteria);
  }
  return { ...spec, columns };
}

/** Sort levels by absolute column, re-pointed; levels on deleted columns are dropped. */
export function transformSortSpec(
  spec: SortSpec,
  homeSheet: string,
  transform: ReferenceTransform,
): SortSpec {
  const levels = [];
  for (const level of spec.levels) {
    const column = transformColumn(level.column, homeSheet, transform);
    if (column !== null) levels.push({ ...level, column });
  }
  return { ...spec, levels };
}

/** A table's filter and sort keys follow their columns (its range is shifted by the caller). */
export function transformTableKeys(t: Table, homeSheet: string, transform: ReferenceTransform): Table {
  return {
    ...t,
    filter: t.filter ? transformFilterSpec(t.filter, homeSheet, transform) : t.filter,
    sort: t.sort ? transformSortSpec(t.sort, homeSheet, transform) : t.sort,
  };
}

/** A chart's stored reference text through the transform; null when its cells were deleted. */
function transformChartReference(
  reference: string | null,
  homeSheet: string,
  transform: ReferenceTransform,
): string | null {
  if (reference === null || reference.trim() === '') return reference;
  const range = CellRange.tryParse(reference.trim());
  if (!range) return reference; // not a plain range: leave it as it was
  const mapped = transformRange(range, homeSheet, transform);
  return mapped ? mapped.toString() : null;
}

/** The chart with its ranges through the transform; the same object when none of them moved. */
function transformChart(
  chart: ChartDefinition,
  homeSheet: string,
  transform: ReferenceTransform,
): ChartDefinition {
  let changed = false;
  const ref = (r: string | null): string | null => {
    const out = transformChartReference(r, homeSheet, transform);
    if (out !== r) changed = true;
    return out;
  };
  const series = [];
  for (const s of chart.series) {
    const values = ref(s.valuesReference);
    if (values === null) continue; // its data is gone: the series goes too
    series.push({
      ...s,
      valuesReference: values,
      nameReference: ref(s.nameReference),
      xValuesReference: ref(s.xValuesReference),
      bubbleSizeReference: ref(s.bubbleSizeReference),
    });
  }
  const categoriesReference = ref(chart.categoriesReference);
  return changed ? { ...chart, categoriesReference, series } : chart;
}

/**
 * Apply a reference fix-up to everything outside cell formulas that names cells: named-range targets,
 * data validations (target and list source), each sheet's AutoFilter range and criteria columns, its
 * sort keys, chart ranges (of chart sheets and floating charts), and conditional maps' base cells and conditions. A validation whose target was deleted goes, and so does a name whose
 * target was deleted (as a chart series whose values were).
 */
export function transformReferences(
  workbook: Workbook,
  transform: ReferenceTransform,
  chartHome: string | undefined = defaultChartHome(workbook),
): void {
  const names: NamedRange[] = [];
  for (const n of workbook.namedRanges) {
    if (n.expression !== undefined) {
      // An unqualified reference in an expression means the using formula's sheet, which varies, so
      // only a sheet-local name's (whose formulas are all on its sheet) or a qualified one moves.
      const expression = rewriteFormula(n.expression, (e) => transform(e, n.scope ?? ''));
      names.push(expression === n.expression ? n : { ...n, expression });
      continue;
    }
    // A name's unqualified target means its scope's sheet; a global one has no home to resolve.
    const home = n.scope ?? n.target.sheet;
    if (home === null || home === undefined) {
      names.push(n);
      continue;
    }
    const target = transformRange(n.target, home, transform);
    if (target) names.push({ ...n, target });
  }
  workbook.replaceNamedRanges(names);

  for (const s of workbook.worksheets) transformSheetReferences(s, transform, chartHome ?? s.name);
  transformStyleMaps(workbook, transform);
}

/** A chart's unqualified reference means the first data sheet (ChartDataResolver's rule). */
export function defaultChartHome(workbook: Workbook): string | undefined {
  return workbook.worksheets.find((s) => !s.isChartSheet)?.name ?? workbook.worksheets[0]?.name;
}

function transformSheetReferences(s: Worksheet, transform: ReferenceTransform, chartHome: string): void {
  const home = s.name;
  const validations: DataValidation[] = [];
  for (const v of s.validations) {
    const target = transformRange(v.target, home, transform);
    if (!target) continue;
    const listSource = v.listSource ? transformRange(v.listSource, home, transform) : v.listSource;
    validations.push({ ...v, target, listSource });
  }
  s.replaceValidations(validations);

  if (s.activeFilter) {
    const filter = transformRange(s.activeFilter, home, transform);
    s.activeFilter = filter;
    s.activeFilterSpec =
      filter && s.activeFilterSpec ? transformFilterSpec(s.activeFilterSpec, home, transform) : null;
  } else if (s.activeFilterSpec) {
    s.activeFilterSpec = transformFilterSpec(s.activeFilterSpec, home, transform);
  }
  if (s.activeSort) s.activeSort = transformSortSpec(s.activeSort, home, transform);
  if (s.chart) s.chart = transformChart(s.chart, chartHome, transform);
  if (s.objects.some((o) => o.kind === 'chart')) {
    let changed = false;
    const objects = s.objects.map((o) => {
      if (o.kind !== 'chart') return o;
      const chart = transformChart(o.chart, chartHome, transform);
      if (chart === o.chart) return o;
      changed = true;
      return { ...o, chart };
    });
    if (changed) s.objects = objects;
  }
}
