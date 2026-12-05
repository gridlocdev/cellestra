import { writeReport } from '../infra/report.ts';
import { pickSheet } from '../infra/cells.ts';
import { load } from '../infra/workspace.ts';
import type { CommandSpec, OptionSpec } from '../spec.ts';
import { dispatch } from './apply.ts';
import { describeObject, objectKind } from './objectOps.ts';
import { fileArg, inPlaceOpt, jsonOpt, outputOpt } from './options.ts';

/**
 * Objects on a sheet (PRD §8.21) from the command line: charts, text boxes, and pictures and
 * shapes Cellestra keeps as they were read. Each is named by `--sheet` and its name.
 */

const sheetOpt: OptionSpec = {
  name: '--sheet',
  description: 'The sheet the object is on (default: the active sheet)',
};
const nameArg = { name: 'name', description: 'The object’s name, as `objects list` shows it' };
const writeOpts = [inPlaceOpt, outputOpt, jsonOpt];

export const objects: CommandSpec = {
  name: 'objects',
  description: 'List, move, resize, layer or remove the charts, text boxes, pictures and shapes on sheets',
  subcommands: [
    {
      name: 'list',
      description: 'List objects back to front: sheet, name, kind, top-left cell, size',
      args: [fileArg()],
      options: [{ name: '--sheet', description: 'Only this sheet' }, jsonOpt],
      run(p, con) {
        const { workbook } = load(con, p.arg('file'), 'ods', null);
        const only = p.str('--sheet');
        const sheets = only === null ? workbook.worksheets : [pickSheet(workbook, only)];
        const rows = sheets.flatMap((sheet) => sheet.objects.map((object) => ({ sheet, object })));
        if (p.flag('--json')) {
          writeReport(
            con,
            rows.map(({ sheet, object }) => describeObject(sheet, object)),
          );
          return 0;
        }
        for (const { sheet, object } of rows) {
          const d = describeObject(sheet, object) as { at: string; size: { width: number; height: number } };
          con.outLine(
            `${sheet.name}\t${object.name}\t${objectKind(object)}\t${d.at}\t${d.size.width}x${d.size.height}`,
          );
        }
        return 0;
      },
    },
    {
      name: 'move',
      description: 'Move an object: to a cell (--at), and/or to an offset in px inside it (--x, --y)',
      args: [fileArg(), nameArg],
      options: [
        sheetOpt,
        { name: '--at', description: 'The cell under its top-left corner (the offset resets to 0)' },
        { name: '--x', description: 'Offset from the cell’s left edge, px', type: 'number' },
        { name: '--y', description: 'Offset from the cell’s top edge, px', type: 'number' },
        ...writeOpts,
      ],
      run: (p, con) =>
        dispatch(p, con, 'object-move', {
          sheet: p.str('--sheet'),
          name: p.arg('name'),
          at: p.str('--at'),
          x: p.num('--x'),
          y: p.num('--y'),
        }),
    },
    {
      name: 'resize',
      description: 'Resize an object; its top-left corner stays',
      args: [fileArg(), nameArg],
      options: [
        sheetOpt,
        { name: '--size', description: 'WIDTHxHEIGHT in px', required: true },
        ...writeOpts,
      ],
      run: (p, con) =>
        dispatch(p, con, 'object-resize', {
          sheet: p.str('--sheet'),
          name: p.arg('name'),
          size: p.str('--size'),
        }),
    },
    {
      name: 'order',
      description: 'Bring an object to the front or forward, or send it backward or to the back',
      args: [fileArg(), nameArg],
      options: [
        sheetOpt,
        { name: '--to', description: 'front|forward|backward|back', required: true },
        ...writeOpts,
      ],
      run: (p, con) =>
        dispatch(p, con, 'object-order', { sheet: p.str('--sheet'), name: p.arg('name'), to: p.str('--to') }),
    },
    {
      name: 'remove',
      description: 'Remove objects',
      args: [fileArg(), { name: 'names', description: 'The objects’ names', arity: 'many' }],
      options: [sheetOpt, ...writeOpts],
      run: (p, con) => dispatch(p, con, 'object-remove', { sheet: p.str('--sheet'), names: p.args('names') }),
    },
  ],
};
