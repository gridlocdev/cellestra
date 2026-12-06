import { ReferenceAdjuster } from '../formulas/references/referenceAdjuster.ts';
import { Cell } from '../model/cell.ts';
import type { CellRange } from '../model/cellRange.ts';
import type { Workbook } from '../model/workbook.ts';
import type { Worksheet } from '../model/worksheet.ts';
import { cellKey } from '../model/sheetDimensions.ts';
import { ClipboardBlock, type ClipboardCell } from './clipboardBlock.ts';
import { EditResult, requireSheet, type EditCommand } from './editCommand.ts';
import { clampToUsed, OVERSIZED_CELL_CAP } from './editCommands.ts';
import { seriesOf, type Series } from './fillSeries.ts';
import { rewriteFormula } from './formulaRewrite.ts';
import { NumberFormats } from '../styling/cellStyle.ts';
import type { ProjectedWrite } from './pasteBlockCommand.ts';

/**
 * Fill handle: tile the source block over the fill range (the source itself stays as is), shifting
 * relative formula references by each target's offset from its source cell. With `series` and a fill
 * that runs one way (PRD §8.15), each lane of the source that starts a series (numbers, dates, numbered
 * text, month and day names) runs on instead, keeping the tiled cell's style. A fill range past the
 * oversized cap (whole columns or rows) stops at the end of the used cells, like the other edits on
 * such ranges: a copy in each of a million rows would freeze the app.
 */
export class FillCommand implements EditCommand {
  readonly label = 'Fill';
  private readonly sheetName: string;
  private readonly source: CellRange;
  private readonly fill: CellRange;
  private readonly series: { readonly locale: string } | null;
  private before: Map<number, [row: number, column: number, before: Cell | null]> | null = null;

  /** `series` (with the locale its names are read in) makes a one-way fill continue series. */
  constructor(
    sheetName: string,
    source: CellRange,
    fill: CellRange,
    series: { locale: string } | null = null,
  ) {
    this.sheetName = sheetName;
    this.source = source;
    this.fill = fill;
    this.series = series;
  }

  apply(workbook: Workbook): EditResult {
    const sheet = requireSheet(workbook, this.sheetName);
    this.before = new Map();
    for (const t of this.targets(workbook, sheet)) {
      this.before.set(cellKey(t.row, t.column), [
        t.row,
        t.column,
        sheet.find(t.row, t.column)?.clone() ?? null,
      ]);
      writeCell(sheet, t.row, t.column, t.cell, t.row - t.sourceRow, t.column - t.sourceColumn);
    }
    return EditResult.cells(this.changedRefs());
  }

  undo(workbook: Workbook): EditResult {
    if (!this.before) return EditResult.none;
    const sheet = workbook.findSheet(this.sheetName);
    for (const [row, column, before] of this.before.values())
      sheet?.putCell(row, column, before?.clone() ?? null);
    return EditResult.cells(this.changedRefs());
  }

  /** The values this fill would write, without applying it. */
  *projectWrites(workbook: Workbook): IterableIterator<ProjectedWrite> {
    const sheet = workbook.findSheet(this.sheetName);
    if (!sheet) return;
    for (const t of this.targets(workbook, sheet)) {
      if (t.cell)
        yield { row: t.row, column: t.column, value: t.cell.value, isFormula: t.cell.formula !== null };
    }
  }

  private *targets(workbook: Workbook, sheet: Worksheet) {
    const block = ClipboardBlock.capture(sheet, this.source, false).cells;
    const s = this.source;
    const fill = this.fill.cellCount < OVERSIZED_CELL_CAP ? this.fill : (clampToUsed(sheet, this.fill) ?? s);
    const lanes = this.lanes(workbook, block);
    for (const [row, column] of fill.positions()) {
      if (s.contains(row, column)) continue;
      const sourceRow = s.top + mod(row - s.top, s.rowCount);
      const sourceColumn = s.left + mod(column - s.left, s.columnCount);
      let cell = block[sourceRow - s.top]?.[sourceColumn - s.left] ?? null;
      const series = lanes?.down ? lanes.series[column - s.left] : lanes?.series[row - s.top];
      if (cell && series) {
        const value = series(lanes!.down ? row - s.top : column - s.left);
        cell = { ...cell, value, formula: null, formulaSource: null, richText: null };
      }
      yield { row, column, sourceRow, sourceColumn, cell };
    }
  }

  /** The series each lane of the source starts, when this fill runs them: a column each for a fill up or down. */
  private lanes(
    workbook: Workbook,
    block: readonly (readonly (ClipboardCell | null)[])[],
  ): { down: boolean; series: (Series | null)[] } | null {
    if (!this.series) return null;
    const s = this.source;
    const f = this.fill;
    const down = f.left === s.left && f.right === s.right && (f.top < s.top || f.bottom > s.bottom);
    const across = f.top === s.top && f.bottom === s.bottom && (f.left < s.left || f.right > s.right);
    if (down === across) return null;
    const source = (c: ClipboardCell | null) =>
      c && {
        value: c.value,
        formula: c.formula !== null || c.formulaSource !== null,
        kind: NumberFormats.kind(workbook.styles.get(c.styleId).numberFormat),
      };
    const laneOf = (cells: readonly (ClipboardCell | null)[]) => {
      const lane = cells.map(source);
      return lane.every((c) => c !== null) ? seriesOf(lane, this.series!.locale) : null;
    };
    const series = down
      ? Array.from({ length: s.columnCount }, (_, c) => laneOf(block.map((r) => r[c] ?? null)))
      : Array.from({ length: s.rowCount }, (_, r) => laneOf(block[r] ?? []));
    return { down, series };
  }

  private changedRefs() {
    return [...this.before!.values()].map(([row, column]) => ({ sheet: this.sheetName, row, column }));
  }
}

function writeCell(
  sheet: Worksheet,
  row: number,
  column: number,
  source: ClipboardCell | null,
  rowDelta: number,
  columnDelta: number,
): void {
  if (!source) {
    sheet.putCell(row, column, null);
    return;
  }
  const cell = new Cell();
  cell.value = source.value;
  cell.formula =
    source.formula === null
      ? null
      : rewriteFormula(source.formula, (expr) => ReferenceAdjuster.forCopy(expr, columnDelta, rowDelta));
  cell.formulaSource = source.formulaSource;
  cell.hyperlink = source.hyperlink;
  cell.styleId = source.styleId;
  sheet.putCell(row, column, cell);
}

const mod = (value: number, modulus: number): number => ((value % modulus) + modulus) % modulus;
