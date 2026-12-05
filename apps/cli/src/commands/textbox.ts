import { MAX_RUN_SIZE, MIN_RUN_SIZE, plainText } from '@cellestra/core';
import { CliError } from '../infra/errors.ts';
import { writeReport } from '../infra/report.ts';
import { load, readInputText } from '../infra/workspace.ts';
import type { CommandSpec, OptionSpec, Parsed } from '../spec.ts';
import type { Console } from '../infra/io.ts';
import { dispatch } from './apply.ts';
import { onOff } from './layout.ts';
import { fileArg, inPlaceOpt, jsonOpt, outputOpt } from './options.ts';
import { describeTextBox, findTextBox } from './textBoxOps.ts';

/**
 * Text boxes from the command line (PRD §8.22): the headless face of Insert ▸ Text Box. Each verb
 * runs the matching `apply` op, so the verb and the op make the same change.
 */

const whichBox: readonly OptionSpec[] = [
  { name: '--sheet', description: 'The sheet the text box is on' },
  { name: '--name', description: 'The text box’s name (needed when there is more than one)' },
];

const content: readonly OptionSpec[] = [
  { name: '--text', description: 'The text: each line a paragraph' },
  {
    name: '--from',
    description: 'Rich text from a JSON file (or - for stdin), as `textbox show --json` prints it',
  },
];

/** Formatting for all of the box's text and for the box itself. */
const formatting: readonly OptionSpec[] = [
  onOff('--bold'),
  onOff('--italic'),
  onOff('--underline'),
  onOff('--strikethrough'),
  { name: '--font', description: 'Font family (default goes back to the workbook’s)' },
  {
    name: '--font-size',
    description: `Font size in points, ${MIN_RUN_SIZE} to ${MAX_RUN_SIZE} (default goes back to 11)`,
  },
  { name: '--color', description: 'Text color, #RRGGBB (default goes back to the theme’s)' },
  { name: '--align', description: 'left | center | right (every paragraph)' },
  {
    ...onOff('--bullets'),
    description: 'Make every paragraph a bullet item (`--bullets false` turns it off)',
  },
  { name: '--fill', description: 'The box’s fill: theme | none | #RRGGBB' },
  { name: '--border', description: 'The box’s 1 px border: theme | none | #RRGGBB' },
  { name: '--valign', description: 'top | middle | bottom' },
];

const writeOpts = [inPlaceOpt, outputOpt, jsonOpt];

/** The fields every write verb passes: the text or rich box, and the formatting. */
function fields(p: Parsed, con: Console): Record<string, unknown> {
  const from = p.str('--from');
  let box: unknown;
  if (from !== null) {
    try {
      box = JSON.parse(readInputText(con, from));
    } catch (e) {
      if (e instanceof SyntaxError) throw new CliError(`Invalid text box JSON in ${from}: ${e.message}`);
      throw e;
    }
  }
  return {
    text: p.str('--text'),
    box,
    bold: p.onOff('--bold'),
    italic: p.onOff('--italic'),
    underline: p.onOff('--underline'),
    strikethrough: p.onOff('--strikethrough'),
    font: p.str('--font'),
    fontSize: p.str('--font-size'),
    color: p.str('--color'),
    align: p.str('--align'),
    bullets: p.onOff('--bullets'),
    fill: p.str('--fill'),
    border: p.str('--border'),
    valign: p.str('--valign'),
  };
}

export const textbox: CommandSpec = {
  name: 'textbox',
  description: 'Add, show, update or remove a text box on a sheet',
  subcommands: [
    {
      name: 'add',
      description: 'Add a text box: --text (a paragraph per line) or --from rich-text JSON',
      args: [fileArg()],
      options: [
        { name: '--sheet', description: 'The sheet it floats on (default: the active sheet)' },
        { name: '--at', description: 'The cell under its top-left corner (default: beside the data)' },
        { name: '--size', description: 'WIDTHxHEIGHT in px (default 192x96)' },
        { name: '--name', description: 'Its name, unique on the sheet (default Text Box 1, Text Box 2…)' },
        ...content,
        ...formatting,
        ...writeOpts,
      ],
      run: (p, con) =>
        dispatch(p, con, 'textbox', {
          sheet: p.str('--sheet'),
          at: p.str('--at'),
          size: p.str('--size'),
          name: p.str('--name'),
          ...fields(p, con),
        }),
    },
    {
      name: 'show',
      description: 'Print a text box’s text; --json gives its paragraphs, runs, formats and box style',
      args: [fileArg()],
      options: [...whichBox, jsonOpt],
      run(p, con) {
        const { workbook } = load(con, p.arg('file'), 'ods', null);
        const found = findTextBox(workbook, p.str('--sheet'), p.str('--name'));
        if (p.flag('--json')) writeReport(con, describeTextBox(found));
        else con.outLine(plainText(found.object.box));
        return 0;
      },
    },
    {
      name: 'update',
      description: 'Replace a text box’s text (keeping its first format) and/or format all of it',
      args: [fileArg()],
      options: [...whichBox, ...content, ...formatting, ...writeOpts],
      run: (p, con) =>
        dispatch(p, con, 'textbox-update', {
          sheet: p.str('--sheet'),
          name: p.str('--name'),
          ...fields(p, con),
        }),
    },
    {
      name: 'remove',
      description: 'Remove a text box',
      args: [fileArg()],
      options: [...whichBox, ...writeOpts],
      run: (p, con) => dispatch(p, con, 'textbox-remove', { sheet: p.str('--sheet'), name: p.str('--name') }),
    },
  ],
};
