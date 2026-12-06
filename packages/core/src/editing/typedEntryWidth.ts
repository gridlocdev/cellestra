import type { Workbook } from '../model/workbook.ts';
import type { Worksheet } from '../model/worksheet.ts';
import { Defaults } from '../defaults.ts';
import { NumberFormats, type CellStyle } from '../styling/cellStyle.ts';
import type { CellValue } from '../values/cellValue.ts';
import { InputParser } from './inputParser.ts';

/**
 * The width a column takes when `text` is typed into it (PRD §8.3), or null when it keeps its own.
 * An entry that brings its own format, such as a date or a time, widens a column still at its
 * default width that is too narrow to show it, so it shows at once instead of as `###`. A column
 * with a set width, a merged cell, a formula, an entry with no format of its own and a cell
 * already formatted all keep the width. `measure` gives the width the value needs in that style,
 * padding included: the app measures it as the grid draws it, the command line estimates it.
 */
export function typedEntryWidth(
  workbook: Workbook,
  sheet: Worksheet,
  row: number,
  column: number,
  text: string,
  locale: string,
  measure: (value: CellValue, style: CellStyle) => number,
): number | null {
  const width = sheet.getColumnWidth(column);
  if (width !== Defaults.columnWidth || sheet.findMerge(row, column)) return null;
  const parsed = InputParser.parse(text, locale);
  if (parsed.formula !== null || parsed.suggestedFormat === null) return null;
  const style = workbook.styles.get(sheet.effectiveStyleId(row, column));
  if (!NumberFormats.isGeneral(style.numberFormat)) return null;
  const needed = Math.ceil(measure(parsed.value, { ...style, numberFormat: parsed.suggestedFormat }));
  return needed > width ? needed : null;
}
