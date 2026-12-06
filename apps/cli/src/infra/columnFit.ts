import {
  approximateTextMeasurer,
  EditCommands,
  FIT_PADDING,
  NumberFormatter,
  type CellRange,
  type Worksheet,
} from '@cellestra/core';
import type { EditSession } from './editSession.ts';

/** The widest a fitted column gets, so one long cell can't take the screen (as when the app opens a CSV). */
const FIT_MAX_WIDTH = 400;
/** Only this many rows are measured, so a large grid still writes quickly. */
const FIT_ROWS = 2_000;

/**
 * Fit the columns of `range` to what they show, as the app does when it opens a CSV: each to its
 * widest value, the text's width estimated (there is no display here), capped at 400 px. With
 * `widenOnly`, a column that is already wide enough keeps its width, so data written into an
 * existing sheet never narrows a column someone set.
 */
export function fitColumns(
  session: EditSession,
  sheet: Worksheet,
  range: CellRange,
  widenOnly: boolean,
): void {
  const workbook = session.workbook;
  const bottom = Math.min(range.bottom, range.top + FIT_ROWS - 1);
  for (let column = range.left; column <= range.right; column++) {
    let widest = 0;
    for (let row = range.top; row <= bottom; row++) {
      const value = sheet.getValue(row, column);
      if (value.kind === 'empty' || sheet.findMerge(row, column)) continue;
      const style = workbook.styles.get(sheet.effectiveStyleId(row, column));
      if (style.alignment.wrapText) continue; // wrapped text folds; it doesn't drag the column wide
      const text = NumberFormatter.format(value, style.numberFormat.code, session.locale);
      widest = Math.max(widest, approximateTextMeasurer.measure(text, style.font));
    }
    if (widest === 0) continue;
    const width = Math.min(FIT_MAX_WIDTH, Math.ceil(widest + FIT_PADDING));
    const current = sheet.getColumnWidth(column);
    if (widenOnly ? width <= current : Math.abs(width - current) < 0.5) continue;
    session.apply(EditCommands.setColumnWidth(sheet.name, column, width));
  }
}
