import type { ChartDefinition } from '@cellestra/charts';
import { findObject, type ChartObject, type ObjectFrame } from '../../src/model/sheetObject.ts';
import type { Workbook } from '../../src/model/workbook.ts';
import type { Worksheet } from '../../src/model/worksheet.ts';

/** The frame a test chart gets unless it names one: A1, 480 × 288 px. */
export const TEST_CHART_FRAME: ObjectFrame = { row: 0, column: 0, x: 0, y: 0, width: 480, height: 288 };

/** The first free `Chart<N>` sheet name, as a new sheet for a chart is called by default. */
function nextChartSheetName(workbook: Workbook): string {
  for (let n = 1; ; n++) if (!workbook.findSheet(`Chart${n}`)) return `Chart${n}`;
}

/**
 * Put `chart` on a sheet as a floating chart object and return the sheet. The sheet is `sheet`
 * (a worksheet, or the name of one, made when missing) or else a new sheet called `Chart<N>`.
 */
export function addChart(
  workbook: Workbook,
  chart: ChartDefinition,
  options: { readonly sheet?: Worksheet | string; readonly name?: string; readonly frame?: ObjectFrame } = {},
): Worksheet {
  const given = options.sheet;
  const sheet =
    typeof given === 'object'
      ? given
      : (workbook.findSheet(given ?? '') ?? workbook.addSheet(given ?? nextChartSheetName(workbook)));
  const object: ChartObject = {
    kind: 'chart',
    name: options.name ?? 'Chart 1',
    frame: options.frame ?? TEST_CHART_FRAME,
    chart,
    source: null,
  };
  sheet.objects = [...sheet.objects, object];
  return sheet;
}

/** The floating chart called `name` on `sheet`, or null. */
export function chartOn(sheet: Worksheet | undefined, name = 'Chart 1'): ChartDefinition | null {
  const found = findObject(sheet?.objects ?? [], name);
  return found?.kind === 'chart' ? found.chart : null;
}
