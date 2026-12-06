import { computed, effect, signal, type ReadonlySignal } from '@preact/signals';
import { cloneChart, type ChartAggregate, type ChartDefinition, type ChartType } from '@cellestra/charts';
import {
  ChartChecks,
  ChartEditCommands,
  newChartSize,
  ChartFields,
  ChartSwap,
  ChartTableBinding,
  findObject,
  type ChartField,
  type ChartObject,
  type Worksheet,
} from '@cellestra/core';
import { nextFrame, phone } from '@cellestra/ui';

/** The chart panel's width beside the grid, as `.cs-chart-panel` sets it. */
const CHART_PANEL_WIDTH = 320;
/** Room left between a new chart and the panel, so its edge and handles show. */
const BESIDE_MARGIN = 24;
import type { AppController } from './controller.ts';

/** A chart field being picked on a sheet: the chart to go back to and the field to set. */
export interface ChartPick {
  /** The sheet the chart floats on. */
  readonly sheet: Worksheet;
  /** The chart's name on that sheet. */
  readonly name: string;
  /** The field to set, or `data`: Edit Data Range, which re-plots the chart from one block. */
  readonly field: ChartField | 'data';
  /** How the prompt names the field: “the category labels”. */
  readonly label: string;
}

/** A floating chart and the sheet it is on. */
export interface ChartTarget {
  readonly sheet: Worksheet;
  readonly object: ChartObject;
}

/**
 * Floating charts as the app works with them (PRD §8.18): Insert ▸ Chart, the chart the Chart
 * commands and the chart panel act on (the one selected chart, or the chart cells are being picked
 * for), its edits, and picking its cells on a sheet.
 */
export class SheetCharts {
  readonly #app: AppController;
  /** Cells being picked for a chart's field, or null. */
  readonly pick = signal<ChartPick | null>(null);
  /** Done closed the chart's panel on a phone; the chart stays selected. Selecting a chart opens it again. */
  readonly panelClosed = signal(false);

  constructor(app: AppController) {
    this.#app = app;
    // As a chart's panel opens, the chart scrolls into what the panel leaves of the grid, so it isn't hidden
    // under the panel it is being edited in (PRD §6.9). Two frames on, the grid has measured that room.
    let shown = '';
    effect(() => {
      const target = this.target.value;
      const key = target && !this.pick.value ? `${target.sheet.name}\u0000${target.object.name}` : '';
      if (key === shown) return;
      shown = key;
      this.panelClosed.value = false;
      if (target) nextFrame(() => nextFrame(() => app.grid.current?.revealFrame(target.object.frame)));
    });
  }

  /** The chart being worked on: the one selected object when it is a chart, or the picked-for one. */
  readonly target: ReadonlySignal<ChartTarget | null> = computed(() => {
    void this.#app.session.version.value;
    const pick = this.pick.value;
    if (pick) {
      const object = findObject(pick.sheet.objects, pick.name);
      return object?.kind === 'chart' ? { sheet: pick.sheet, object } : null;
    }
    const selected = this.#app.objects.selected.value;
    if (selected.length !== 1) return null;
    const sheet = this.#app.session.activeSheet.value;
    const object = findObject(sheet.objects, selected[0]!);
    return object?.kind === 'chart' ? { sheet, object } : null;
  });

  /** The chart the Chart commands act on, or null. */
  get active(): ChartDefinition | null {
    return this.target.value?.object.chart ?? null;
  }

  /**
   * Insert ▸ Chart: a chart of the selection (or the region around the active cell) beside the data,
   * selected so its panel opens.
   */
  insert(): void {
    const app = this.#app;
    const wb = app.session.workbook.peek();
    const { command, name } = ChartEditCommands.insert(wb, app.sheetName, app.range, {
      size: newChartSize(this.#roomBeside()),
    });
    const added = command;
    app.run(added, []);
    if (!app.session.isLastEdit(added)) return;
    const object = findObject(app.sheet.objects, name);
    if (object?.kind === 'chart' && object.chart.series.length === 0)
      app.info('Pick the data in the chart panel: nothing in the selection could be plotted.');
    // Selecting it opens its panel, which scrolls it into the room the panel leaves.
    app.objects.select([name]);
  }

  /**
   * How wide a new chart can be and still show beside the chart panel that opens with it: the grid's
   * visible width, less the panel's when it opens beside the grid (not on a phone, where it rises
   * from the bottom) and unless a chart's panel is already open, less a column's margin.
   */
  #roomBeside(): number {
    const pane = this.#app.grid.current?.paneSize();
    if (!pane) return Infinity;
    const panelOpens = !phone.peek() && this.target.peek() === null;
    return pane.width - (panelOpens ? CHART_PANEL_WIDTH : 0) - BESIDE_MARGIN;
  }

  /** Replace the target chart (one undo step); `notice` announces it with Undo. */
  set(next: ChartDefinition, notice?: string): void {
    const target = this.target.peek();
    if (!target) return;
    const command = ChartEditCommands.setChart(target.sheet.name, target.object.name, next);
    this.#app.run(command, []);
    if (notice && this.#app.session.isLastEdit(command)) this.#app.undoableInfo(notice, command);
  }

  /**
   * "Make a Table" from the chart panel: make the chart's cells a table called `name` and plot its
   * columns by name, as one undo step. Returns why it couldn't, or null.
   */
  makeTable(name: string): string | null {
    const target = this.target.peek();
    if (!target) return 'No chart is selected.';
    const app = this.#app;
    const plan = ChartEditCommands.makeTableForChart(
      app.session.workbook.peek(),
      target.sheet.name,
      target.object.name,
      name,
    );
    if (!plan.ok) return plan.reason;
    app.run(plan.command);
    if (!app.session.isLastEdit(plan.command)) return 'The table couldn’t be made here.';
    app.undoableInfo(`Made table “${name.trim()}”.`, plan.command);
    return null;
  }

  /** Chart › Type: draw the chart as `type`, keeping what it plots where it can. */
  setType(type: ChartType): void {
    const chart = this.active;
    if (!chart || chart.type === type) return;
    this.set(ChartTableBinding.retype(this.#app.session.workbook.peek(), chart, type));
  }

  /** The quick aggregate button: how the rows that repeat a category combine. */
  setAggregate(aggregate: ChartAggregate): void {
    const chart = this.active;
    if (!chart || chart.aggregate === aggregate) return;
    const next = cloneChart(chart);
    next.aggregate = aggregate;
    this.set(next);
  }

  /** Whether the chart's data can be drawn as `type` (a bound chart may lack the columns). */
  typeAvailable(type: ChartType): boolean {
    const chart = this.active;
    if (!chart) return false;
    // Ten Chart commands ask this on every menu refresh, and each answer reads the whole table:
    // work it out once per chart and workbook version.
    const version = this.#app.session.version.peek();
    let cached = this.#unavailable;
    if (!cached || cached.chart !== chart || cached.version !== version) {
      cached = {
        chart,
        version,
        types: ChartTableBinding.unavailableTypes(this.#app.session.workbook.peek(), chart),
      };
      this.#unavailable = cached;
    }
    return !cached.types.has(type);
  }
  #unavailable: {
    readonly chart: ChartDefinition;
    readonly version: number;
    readonly types: ReadonlyMap<ChartType, string>;
  } | null = null;

  toggleLegend(): void {
    const chart = this.active;
    if (!chart) return;
    const next = cloneChart(chart);
    next.showLegend = !chart.showLegend;
    this.set(next);
  }

  /** Chart › Swap Rows and Columns: series become categories and categories series. */
  swap(): void {
    const chart = this.active;
    if (!chart) return;
    const result = ChartSwap.swap(this.#app.session.workbook.peek(), chart);
    if (!result.ok) return this.#app.info(result.reason);
    this.set(result.chart, 'Swapped rows and columns.');
  }

  /**
   * "Pick on sheet" from the chart panel: show the field's sheet with its current range selected,
   * keep the panel open, and wait for Enter (`finishPick`) or Escape (`cancelPick`).
   */
  startPick(field: ChartField): void {
    const target = this.target.peek();
    if (!target) return;
    const wb = this.#app.session.workbook.peek();
    this.#beginPick(
      target,
      field,
      ChartFields.label(field),
      ChartFields.pickTarget(wb, target.object.chart, field),
    );
  }

  /**
   * Chart › Edit Data Range: show the chart's data selected on its sheet, and on Enter re-plot the
   * chart from the block picked (labels in the first column, a series in each other column).
   */
  startDataPick(): void {
    const target = this.target.peek();
    if (!target) return;
    const wb = this.#app.session.workbook.peek();
    this.#beginPick(
      target,
      'data',
      'the chart’s data',
      ChartEditCommands.dataRangeTarget(wb, target.object.chart),
    );
  }

  #beginPick(
    target: ChartTarget,
    field: ChartField | 'data',
    label: string,
    at: { sheet: string; range: { top: number; left: number; bottom: number; right: number } | null } | null,
  ): void {
    const app = this.#app;
    const wb = app.session.workbook.peek();
    const sheet = at ? wb.findSheet(at.sheet) : null;
    if (!at || !sheet) return app.info('There is no sheet with cells to pick.');
    this.pick.value = { sheet: target.sheet, name: target.object.name, field, label };
    if (sheet !== app.sheet) app.session.setActiveSheet(wb.indexOf(sheet));
    const r = at.range;
    if (r) app.selection.selectRange({ top: r.top, left: r.left, bottom: r.bottom, right: r.right });
    queueMicrotask(() => app.grid.current?.focus());
  }

  /** Enter while picking: put the selection in the chart's field and go back to the chart. */
  finishPick(): void {
    const pick = this.pick.peek();
    const target = this.target.peek();
    if (!pick || !target) return this.cancelPick();
    const app = this.#app;
    const sheetName = app.sheetName;
    const range = app.range;
    const wb = app.session.workbook.peek();
    const chart = target.object.chart;
    if (pick.field === 'data') {
      const next = ChartEditCommands.withDataRange(wb, chart, sheetName, range);
      if (!next) return app.info('Select cells with numbers to chart.');
      const summary = ChartChecks.summary(wb, next);
      this.set(next, `The chart now plots ${summary.charAt(0).toLowerCase()}${summary.slice(1)}`);
    } else {
      this.set(ChartFields.set(chart, pick.field, ChartFields.reference(sheetName, range)));
    }
    this.#endPick(pick);
  }

  /** Escape while picking: go back to the chart and change nothing. */
  cancelPick(): void {
    const pick = this.pick.peek();
    if (pick) this.#endPick(pick);
  }

  /** A pick ends when another workbook opens or its chart is gone. */
  dropStalePick(): void {
    const pick = this.pick.peek();
    if (!pick) return;
    const wb = this.#app.session.workbook.peek();
    if (wb.indexOf(pick.sheet) < 0 || !findObject(pick.sheet.objects, pick.name)) this.pick.value = null;
  }

  #endPick(pick: ChartPick): void {
    const app = this.#app;
    const i = app.session.workbook.peek().indexOf(pick.sheet);
    if (i >= 0 && app.sheet !== pick.sheet) app.session.setActiveSheet(i);
    // Select the chart again before the pick ends, so the panel never closes in between.
    if (i >= 0) app.objects.select([pick.name]);
    this.pick.value = null;
  }
}
