import type { ChartDefinition } from '@cellestra/charts';
import { ChartDocument } from '@cellestra/charts';
import { ChartTableBinding } from '../../charts/chartTableBinding.ts';
import type { Workbook } from '../../model/workbook.ts';
import { tryParseXml, type XmlElement } from '../../xml/index.ts';
import type { OdsPackage } from './odsPackage.ts';
import { Draw, Xlink } from './odsXmlNames.ts';

/**
 * What each chart object in a package holds, by package and part, so a save rewrites a chart object only when
 * its chart changed: an object holds much the model does not (styles, a wall, a local table), and another
 * editor may have added it. Kept by part, not by chart: undo puts back an earlier definition that was
 * written once, but the part may hold a later one since.
 */
const writtenParts = new WeakMap<OdsPackage, Map<string, string>>();

/** Each chart's state as last read or saved, by its definition. */
const chartStates = new WeakMap<ChartDefinition, string>();

function partsOf(pkg: OdsPackage): Map<string, string> {
  let parts = writtenParts.get(pkg);
  if (!parts) {
    parts = new Map();
    writtenParts.set(pkg, parts);
  }
  return parts;
}

/** A floating chart's state when it was read, by the frame it was read from. */
const readCharts = new WeakMap<XmlElement, string>();

/** Every floating chart in the workbook. */
function* allCharts(workbook: Workbook): Generator<ChartDefinition> {
  for (const sheet of workbook.worksheets) {
    for (const o of sheet.objects) if (o.kind === 'chart') yield o.chart;
  }
}

/**
 * The spreadsheet side of chart serialization: each floating chart (PRD §8.18) is an ODF embedded
 * object, a `draw:frame`/`draw:object` in its anchor cell that points at an `Object N/`
 * sub-document, and is read back from one. The chart object's own `content.xml` is built and parsed by
 * `ChartDocument` in the chart library.
 */
export const OdsCharts = {
  /**
   * Write each chart's object into `pkg`, assigning a stable
   * `Object N` directory the first time, and return those directory names so the manifest can
   * register them.
   */
  writeObjects(workbook: Workbook, pkg: OdsPackage): string[] {
    const dirs: string[] = [];
    const used = new Set<string>();
    const parts = partsOf(pkg);
    for (const chart of allCharts(workbook)) {
      if (chart.objectName.length === 0) continue;
      // Two charts can't share one object: the first keeps it.
      if (used.has(chart.objectName)) chart.objectName = '';
      else used.add(chart.objectName);
    }

    let counter = 1;
    for (const chart of allCharts(workbook)) {
      if (!chart.objectName) {
        let name: string;
        for (;;) {
          name = `Object ${counter++}`;
          if (used.has(name) || pkg.contains(`${name}/content.xml`)) continue;
          used.add(name);
          break;
        }
        chart.objectName = name;
      }

      const part = `${chart.objectName}/content.xml`;
      // A table-bound chart is written with the table's current ranges, so other readers plot it.
      const written = ChartTableBinding.materialize(workbook, chart);
      const state = JSON.stringify(written);
      if (parts.get(part) !== state || !pkg.contains(part)) {
        pkg.setText(part, ChartDocument.buildContent(written));
        parts.set(part, state);
      }
      chartStates.set(chart, state);
      dirs.push(chart.objectName);
    }
    return dirs;
  },

  /**
   * The chart a floating `draw:frame` embeds, or null when it embeds something else or a chart
   * the library can't read (then the frame is a kept object).
   */
  readChartObject(frame: XmlElement, pkg: OdsPackage | null): ChartDefinition | null {
    if (!pkg || !frame.is(Draw('frame'))) return null;
    const reference = frame.element(Draw('object'))?.attr(Xlink('href')) ?? null;
    if (reference === null) return null;
    const dir = objectDirectory(reference);
    if (dir === '' || dir.includes('/')) return null;
    const xml = pkg.getText(`${dir}/content.xml`);
    if (xml === null) return null;
    const chart = ChartDocument.parse(tryParseXml(xml, { preserveWhitespace: false })?.root ?? null);
    if (!chart) return null;
    chart.objectName = dir;
    const state = JSON.stringify(chart);
    partsOf(pkg).set(`${dir}/content.xml`, state);
    chartStates.set(chart, state);
    readCharts.set(frame, state);
    return chart;
  },

  /**
   * Whether a floating chart's object is still the one read with `frame`, so the frame's
   * replacement image (the picture other readers show) still matches it. Call after `writeObjects`.
   */
  unchangedSinceRead(frame: XmlElement, chart: ChartDefinition): boolean {
    const read = readCharts.get(frame);
    return read !== undefined && chartStates.get(chart) === read;
  },
} as const;

/** "./Object 1" or "Object 1/" → "Object 1". */
function objectDirectory(reference: string): string {
  return reference.replace(/^\.+/, '').replace(/^\/+|\/+$/g, '');
}
