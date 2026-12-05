import { EditSession } from '../infra/editSession.ts';
import { writeReport } from '../infra/report.ts';
import { load } from '../infra/workspace.ts';
import type { CommandSpec, OptionSpec } from '../spec.ts';
import { dispatch } from './apply.ts';
import { addChart, chartTypeName, describeChart, findChart, type FoundChart } from './chartOps.ts';
import { editTarget, fileArg, inPlaceOpt, jsonOpt, outputOpt } from './options.ts';
import { onOff } from './layout.ts';

/**
 * Floating charts from the command line — the headless face of the desktop's Insert ▸ Chart. The
 * result round-trips as an ODF embedded chart object in a cell-anchored frame, same as a GUI-made one.
 */

const TYPES = 'column|bar|line|area|pie|doughnut|scatter|bubble|radar|filled-radar';

const greedy = (name: string, description: string): OptionSpec => ({
  name,
  description,
  kind: 'multi',
  greedy: true,
});

export const chart: CommandSpec = {
  name: 'chart',
  description: 'Add a chart on a sheet, beside the data it plots',
  args: [fileArg()],
  options: [
    { name: '--sheet', description: 'The sheet the chart floats on (default: the sheet its data is on)' },
    { name: '--at', description: 'The cell under its top-left corner (default: beside the data)' },
    { name: '--size', description: 'WIDTHxHEIGHT in px (default 480x288)' },
    { name: '--name', description: 'Its name, unique on the sheet (default Chart 1, Chart 2…)' },
    { name: '--type', description: TYPES, default: 'column' },
    { name: '--title', description: 'Chart title' },
    {
      name: '--from',
      description:
        'Seed from a tabular range: 1st column = categories (or X for scatter/bubble), the rest = series; a text header row names them. A table name binds the chart to the table: 1st text column = categories, number columns = series, and the chart follows the table as it grows',
    },
    { name: '--categories', description: 'Category-label range (category & pie families)' },
    greedy('--values', "A series' value range; repeat for multiple series"),
    greedy('--names', 'Literal series names, paired with --values in order'),
    { name: '--x-values', description: 'Shared X-value range (scatter & bubble)' },
    { name: '--bubble-sizes', description: 'Shared bubble-size range (bubble only)' },
    { name: '--stacking', description: 'none|stacked|percent (column/bar/area only)' },
    {
      name: '--aggregate',
      description:
        'sum|average|count|min|max: how rows that repeat a category combine (default sum; not scatter/bubble)',
    },
    { name: '--no-legend', description: 'Hide the legend', kind: 'flag' },
    { name: '--x-title', description: 'Category/X axis title' },
    { name: '--y-title', description: 'Value/Y axis title' },
    inPlaceOpt,
    outputOpt,
    jsonOpt,
  ],
  run(p, con) {
    const path = p.arg('file');
    const target = editTarget(path, p.flag('--in-place'), p.str('--output'));
    return EditSession.run(con, path, target, null, p.flag('--json'), (session) =>
      addChart(
        session,
        p.str('--type')!,
        {
          title: p.str('--title'),
          xTitle: p.str('--x-title'),
          yTitle: p.str('--y-title'),
          stacking: p.str('--stacking'),
          aggregate: p.str('--aggregate'),
        },
        p.flag('--no-legend'),
        {
          values: p.multi('--values'),
          names: p.multi('--names'),
          categories: p.str('--categories'),
          xValues: p.str('--x-values'),
          bubbleSizes: p.str('--bubble-sizes'),
          from: p.str('--from'),
        },
        { sheet: p.str('--sheet'), at: p.str('--at'), size: p.str('--size'), name: p.str('--name') },
      ),
    );
  },
};

const whichChart: readonly OptionSpec[] = [
  { name: '--sheet', description: 'The sheet the chart is on' },
  { name: '--name', description: 'The chart’s name (needed when the sheet has more than one)' },
];

export const charts: CommandSpec = {
  name: 'charts',
  description: "List, show, update, or remove the workbook's charts",
  subcommands: [
    {
      name: 'list',
      description: 'List charts: sheet, name, type, title, series',
      args: [fileArg()],
      options: [jsonOpt],
      run(p, con) {
        const loaded = load(con, p.arg('file'), 'ods', null);
        const found: FoundChart[] = loaded.workbook.worksheets.flatMap((sheet) =>
          sheet.objects.flatMap((object) => (object.kind === 'chart' ? [{ sheet, object }] : [])),
        );
        if (p.flag('--json')) {
          writeReport(con, found.map(describeChart));
          return 0;
        }
        for (const { sheet, object } of found) {
          const c = object.chart;
          con.outLine(
            `${sheet.name}\t${object.name}\t${chartTypeName(c.type)}\t${c.title ?? ''}\t${c.series.length} series`,
          );
        }
        return 0;
      },
    },
    {
      name: 'show',
      description: "Print a chart's definition as JSON",
      args: [fileArg()],
      options: whichChart,
      run(p, con) {
        const loaded = load(con, p.arg('file'), 'ods', null);
        writeReport(con, describeChart(findChart(loaded.workbook, p.str('--sheet'), p.str('--name'))));
        return 0;
      },
    },
    {
      name: 'remove',
      description: 'Remove a chart',
      args: [fileArg()],
      options: [...whichChart, inPlaceOpt, outputOpt, jsonOpt],
      run: (p, con) => dispatch(p, con, 'chart-remove', { sheet: p.str('--sheet'), name: p.str('--name') }),
    },
    {
      name: 'update',
      description: 'Change a chart: any option given replaces that part; data options rebuild the series',
      args: [fileArg()],
      options: [
        ...whichChart,
        { name: '--type', description: TYPES },
        { name: '--title', description: 'Chart title' },
        {
          name: '--from',
          description: 'Rebuild the series from a tabular range, or bind the chart to a table',
        },
        { name: '--categories', description: 'Category-label range' },
        greedy('--values', 'Rebuild the series: a value range per series'),
        greedy('--names', 'Series names, paired with --values'),
        { name: '--x-values', description: 'Shared X-value range (scatter & bubble)' },
        { name: '--bubble-sizes', description: 'Shared bubble-size range (bubble only)' },
        { name: '--stacking', description: 'none|stacked|percent' },
        { name: '--aggregate', description: 'sum|average|count|min|max' },
        { ...onOff('--legend'), description: 'true | false' },
        { name: '--x-title', description: 'Category/X axis title' },
        { name: '--y-title', description: 'Value/Y axis title' },
        inPlaceOpt,
        outputOpt,
        jsonOpt,
      ],
      run: (p, con) => {
        const values = p.multi('--values');
        const names = p.multi('--names');
        return dispatch(p, con, 'chart-update', {
          sheet: p.str('--sheet'),
          name: p.str('--name'),
          type: p.str('--type'),
          title: p.str('--title'),
          from: p.str('--from'),
          categories: p.str('--categories'),
          values: values.length > 0 ? values : null,
          names: names.length > 0 ? names : null,
          xValues: p.str('--x-values'),
          bubbleSizes: p.str('--bubble-sizes'),
          stacking: p.str('--stacking'),
          aggregate: p.str('--aggregate'),
          legend: p.onOff('--legend'),
          xTitle: p.str('--x-title'),
          yTitle: p.str('--y-title'),
        });
      },
    },
  ],
};
