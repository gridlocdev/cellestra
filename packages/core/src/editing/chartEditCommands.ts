import type { ChartDefinition } from '@cellestra/charts';
import { ChartTypes, cloneChart, createChart, createSeries } from '@cellestra/charts';
import { findTableByName } from '../data/tables.ts';
import { ChartTableBinding } from '../charts/chartTableBinding.ts';
import { quoteSheetIfNeeded } from '../model/cellAddress.ts';
import type { CellRange } from '../model/cellRange.ts';
import { SheetDimensions } from '../model/sheetDimensions.ts';
import type { Workbook } from '../model/workbook.ts';
import type { Worksheet } from '../model/worksheet.ts';
import { ActionCommand, type EditCommand, EditResult, requireSheet } from './editCommand.ts';
import { ObjectEditCommands } from './objectEditCommands.ts';
import { DataRegion } from '../data/dataRegion.ts';
import { frameAt, linePosition, type ObjectRect } from '../model/objectGeometry.ts';
import { findObject, nextObjectName, type ObjectFrame, type SheetObject } from '../model/sheetObject.ts';
import { clampToUsed, EditCommands, OVERSIZED_CELL_CAP } from './editCommands.ts';
import { tableNameError, TableCommands } from './tableCommands.ts';
import { parseChartRange } from '../charts/chartReference.ts';

const letters = (column: number): string => SheetDimensions.columnToLetters(column);

/** `Sheet.B2:B7`: one column's rows `fromRow..toRow` (zero-based) on `sheet`. */
function columnRef(sheet: string, column: number, fromRow: number, toRow: number): string {
  return `${quoteSheetIfNeeded(sheet)}.${letters(column)}${fromRow + 1}:${letters(column)}${toRow + 1}`;
}

/**
 * Seed `definition` from a range that looks tabular: the first column labels the categories (the X
 * values, for a scatter or bubble chart) and each other column becomes a series, named from a text
 * header row when present. A single column becomes one unnamed series with no categories. Nothing
 * when fewer than two rows are given. A huge range (whole columns, the whole sheet) is cut to the
 * used cells first, or it would chart every row. Insert ▸ Chart and the CLI's `chart --from`
 * share it.
 */
export function seedChartFromRange(definition: ChartDefinition, sheet: Worksheet, selected: CellRange): void {
  const range = selected.cellCount < OVERSIZED_CELL_CAP ? selected : clampToUsed(sheet, selected);
  if (!range || range.rowCount < 2) return;
  const xy = ChartTypes.isXY(definition.type);
  const { top, bottom, left, right } = range;
  // A header row has a text label over the value columns (the top-left corner is often blank).
  let headerRow = false;
  for (let column = right > left ? left + 1 : left; column <= right && !headerRow; column++)
    headerRow = sheet.getValue(top, column).kind === 'text';
  const dataTop = headerRow && bottom > top ? top + 1 : top;
  if (right > left) {
    const firstColumn = columnRef(sheet.name, left, dataTop, bottom);
    if (!xy) definition.categoriesReference = firstColumn;
    for (let column = left + 1; column <= right; column++) {
      const series = createSeries({
        valuesReference: columnRef(sheet.name, column, dataTop, bottom),
        xValuesReference: xy ? firstColumn : null,
      });
      if (headerRow) series.nameReference = `${quoteSheetIfNeeded(sheet.name)}.${letters(column)}${top + 1}`;
      definition.series.push(series);
    }
  } else {
    definition.series.push(createSeries({ valuesReference: columnRef(sheet.name, left, dataTop, bottom) }));
  }
}

/** The block of cells a chart plots on `sheet` (its table, or the block its ranges span), or null. */
function plottedBlock(workbook: Workbook, sheet: string, chart: ChartDefinition): CellRange | null {
  const same = (name: string): boolean => name.toLowerCase() === sheet.toLowerCase();
  if (chart.source) {
    const found = findTableByName(workbook, chart.source.table);
    return found && same(found.sheet.name) ? found.table.range : null;
  }
  const region = ChartTableBinding.tableRegion(workbook, chart);
  return region && same(region.sheet) ? region.range : null;
}

/** The edit that makes a chart's data a table and binds the chart to it, or why it can't. */
export type ChartTablePlan =
  { readonly ok: true; readonly command: EditCommand } | { readonly ok: false; readonly reason: string };

/** A new chart's size in px (PRD §8.18). */
export const NEW_CHART_WIDTH = 480;
export const NEW_CHART_HEIGHT = 288;

/** The smallest a chart can be, in px (PRD §8.18). */
export const MIN_CHART_WIDTH = 120;
export const MIN_CHART_HEIGHT = 80;

/** A chart's width and height in px. */
export interface ChartSize {
  readonly width: number;
  readonly height: number;
}

/**
 * The size of a new chart that has `available` px of grid width to show in: the default 480 × 288,
 * or narrower to fit, keeping its 5:3 proportions, and never below the chart minimum.
 */
export function newChartSize(available: number): ChartSize {
  if (!(available < NEW_CHART_WIDTH)) return { width: NEW_CHART_WIDTH, height: NEW_CHART_HEIGHT };
  const width = Math.max(MIN_CHART_WIDTH, Math.floor(available));
  const height = Math.max(MIN_CHART_HEIGHT, Math.round((width * NEW_CHART_HEIGHT) / NEW_CHART_WIDTH));
  return { width, height };
}

/** The floating chart called `name` on `sheet`, or null. */
export function findChart(workbook: Workbook, sheet: string, name: string): ChartDefinition | null {
  const found = findObject(workbook.findSheet(sheet)?.objects ?? [], name);
  return found?.kind === 'chart' ? found.chart : null;
}

/** Whether any cell under `rect` (sheet px) has a value or a formula. */
function coversData(sheet: Worksheet, rect: ObjectRect): boolean {
  const used = sheet.getUsedRange();
  if (!used) return false;
  const start = frameAt(sheet, rect);
  const end = frameAt(sheet, { ...rect, left: rect.left + rect.width, top: rect.top + rect.height });
  for (let row = Math.max(start.row, used.top); row <= Math.min(end.row, used.bottom); row++)
    for (let column = Math.max(start.column, used.left); column <= Math.min(end.column, used.right); column++)
      if (sheet.getValue(row, column).kind !== 'empty') return true;
  return false;
}

/**
 * Where Insert ▸ Chart puts a chart of `block` (PRD §8.18): one column right of the block, level
 * with its top row; when that box covers data, one row below the block, level with its left column;
 * when that covers data too, right of the block anyway.
 */
export function chartFrameBeside(
  sheet: Worksheet,
  block: CellRange,
  size: ChartSize = { width: NEW_CHART_WIDTH, height: NEW_CHART_HEIGHT },
): ObjectFrame {
  const right = {
    ...size,
    left: linePosition(sheet, 'column', block.right + 2),
    top: linePosition(sheet, 'row', block.top),
  };
  if (!coversData(sheet, right)) return frameAt(sheet, right);
  const below = {
    ...size,
    left: linePosition(sheet, 'column', block.left),
    top: linePosition(sheet, 'row', block.bottom + 2),
  };
  return frameAt(sheet, coversData(sheet, below) ? right : below);
}

export const ChartEditCommands = {
  plottedBlock,

  /**
   * Insert ▸ Chart: a chart of `range` on `sheetName` (`chartFromRange`), placed beside the block it
   * plots, as one undo step. `range` is the selection, or the current region around a single cell.
   * `size` sets the chart's size there (default 480 × 288); `frame` places it instead.
   */
  insert(
    workbook: Workbook,
    sheetName: string,
    range: CellRange,
    options: {
      readonly name?: string;
      readonly frame?: ObjectFrame;
      readonly size?: ChartSize;
      readonly chart?: ChartDefinition;
    } = {},
  ): { readonly command: EditCommand; readonly name: string } {
    const sheet = requireSheet(workbook, sheetName);
    const block = range.isSingleCell ? DataRegion.currentRegion(sheet, range.top, range.left) : range;
    const chart = options.chart ?? ChartEditCommands.chartFromRange(workbook, sheetName, block);
    const name = options.name?.trim() || nextObjectName(sheet.objects, 'Chart');
    const frame =
      options.frame ??
      chartFrameBeside(sheet, plottedBlock(workbook, sheetName, chart) ?? block, options.size);
    const object: SheetObject = { kind: 'chart', name, frame, chart, source: null };
    return { command: ObjectEditCommands.add(sheetName, object, 'Insert Chart'), name };
  },

  /** Replace the definition of the floating chart `name` on `sheet` (undo restores the previous one). */
  setChart(sheet: string, name: string, next: ChartDefinition): EditCommand {
    return ObjectEditCommands.setChart(sheet, name, next);
  },

  /**
   * "Make a table" from the chart panel, as one undo step: the block the chart's ranges cover
   * (`ChartTableBinding.tableRegion`) becomes a table called `name`, with a header row of labels
   * (one is added when the data has none), and the chart on `chartSheet` then plots the table's
   * columns by name. Each range binds to the column it sits in, so a range a row short still binds.
   * The chart is `chartName` on `chartSheet`.
   */
  makeTableForChart(workbook: Workbook, chartSheet: string, chartName: string, name: string): ChartTablePlan {
    const chart = findChart(workbook, chartSheet, chartName);
    const region = chart ? ChartTableBinding.tableRegion(workbook, chart) : null;
    if (!region) return { ok: false, reason: 'The chart’s data can’t be made into one table.' };
    const error = tableNameError(workbook, name.trim());
    if (error) return { ok: false, reason: error };
    const plan = TableCommands.create(workbook, region.sheet, region.range, {
      header: 'labels',
      name: name.trim(),
    });
    if (!plan.ok) return { ok: false, reason: 'The chart’s data overlaps a table.' };
    let previous: readonly SheetObject[] | null = null;
    const bind = new ActionCommand(
      'Plot Table Columns',
      (wb) => {
        // The table exists now, and a header row it inserted has moved the chart's ranges down.
        const target = requireSheet(wb, chartSheet);
        previous = target.objects;
        const object = findObject(previous, chartName);
        if (object?.kind !== 'chart') return EditResult.none;
        const result = ChartTableBinding.fromRanges(wb, object.chart, { wholeColumns: true });
        if (result.ok)
          target.objects = previous.map((o) => (o === object ? { ...object, chart: result.chart } : o));
        return EditResult.none;
      },
      (wb) => {
        if (previous) requireSheet(wb, chartSheet).objects = previous;
        return EditResult.none;
      },
    );
    return { ok: true, command: EditCommands.composite('Make Table', [plan.command, bind]) };
  },

  /**
   * The default chart for Insert ▸ Chart, built from `range` on `sheetName` (the editor's
   * selection). When the selection is in a table (or the sheet has just one table), the chart is
   * bound to that table: its first text column labels the categories and its number columns become
   * series (`ChartTableBinding.seed`). Otherwise, or when the table has no number column, the
   * selection seeds plain ranges. A missing sheet gives an empty column chart.
   */
  chartFromRange(workbook: Workbook, sheetName: string, range: CellRange): ChartDefinition {
    const definition = createChart({ type: 'column', title: 'Chart', series: [] });
    const sheet = workbook.findSheet(sheetName);
    if (!sheet) return definition;
    const table =
      sheet.tables.find((t) => t.range.contains(range.top, range.left)) ??
      (sheet.tables.length === 1 ? sheet.tables[0] : undefined);
    const source = table ? ChartTableBinding.seed(workbook, table.name, definition.type) : null;
    if (source && source.series.length > 0) return ChartTableBinding.bind(workbook, definition, source);
    seedChartFromRange(definition, sheet, range);
    return definition;
  },

  /**
   * Edit Data Range: where to start picking one block for the whole chart: its table, the block its
   * ranges span (with the labels above them), else just the sheet its data is on.
   */
  dataRangeTarget(
    workbook: Workbook,
    chart: ChartDefinition,
  ): { sheet: string; range: CellRange | null } | null {
    if (chart.source) {
      const found = findTableByName(workbook, chart.source.table);
      if (found) return { sheet: found.sheet.name, range: found.table.range };
    }
    const region = ChartTableBinding.tableRegion(workbook, chart);
    if (region) return { sheet: region.sheet, range: region.range };
    const fallback = workbook.worksheets[0]?.name ?? null;
    for (const text of [chart.categoriesReference, ...chart.series.map((s) => s.valuesReference)]) {
      const range = parseChartRange(text);
      const sheet = range ? workbook.findSheet(range.sheet ?? fallback ?? '') : null;
      if (sheet) return { sheet: sheet.name, range: null };
    }
    return fallback === null ? null : { sheet: fallback, range: null };
  },

  /**
   * Edit Data Range: the chart re-plotted from one block, as Insert ▸ Chart seeds a new chart (the
   * first column labels the categories, the others are series named from a header row), keeping
   * its type and look. A block inside a table binds the chart to that table. Null when the block
   * has nothing to plot.
   */
  withDataRange(
    workbook: Workbook,
    chart: ChartDefinition,
    sheetName: string,
    range: CellRange,
  ): ChartDefinition | null {
    const sheet = workbook.findSheet(sheetName);
    if (!sheet) return null;
    const next = cloneChart(chart);
    next.categoriesReference = null;
    next.series = [];
    next.source = null;
    seedChartFromRange(next, sheet, range);
    if (next.series.length === 0) return null;
    // Columns picked whole from a table (header and every data row) plot the table by name.
    const bound = ChartTableBinding.fromRanges(workbook, next);
    return bound.ok ? bound.chart : next;
  },
} as const;
