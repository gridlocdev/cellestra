import { DEFAULT_RUN_SIZE, TEXT_BOX_PADDING, type TextBox, type TextRun } from '../model/textBox.ts';
import { Fonts, type Font } from './cellStyle.ts';
import type { TextMeasurer } from './textMeasurer.ts';

/** The box's padding and 1 px border, top and bottom (or left and right) together. */
const FRAME = 2 * TEXT_BOX_PADDING + 2;
/** A text box's line height, as a multiple of its text's size (the app's stylesheet). */
const LINE_HEIGHT = 1.25;
/** How far a bullet item's text is indented, in ems of its text. */
const BULLET_INDENT = 1.2;
const PT_TO_PX = 96 / 72;

/**
 * The height `box` needs at `width` px, padding and border included, with text widths from
 * `measurer`: what the app grows a box to as its text needs (PRD §8.22), worked out without a
 * display. Each paragraph wraps word by word at the box's inner width (a word wider than that
 * breaks anywhere, as `overflow-wrap: anywhere` does), and each line is as tall as its tallest text.
 */
export function textBoxHeight(box: TextBox, width: number, measurer: TextMeasurer): number {
  const inner = Math.max(1, width - FRAME);
  let height = 0;
  for (const paragraph of box.paragraphs) {
    const size = Math.max(...paragraph.runs.map(runSize));
    const room = paragraph.bullet ? Math.max(1, inner - BULLET_INDENT * size * PT_TO_PX) : inner;
    const lineHeight = size * PT_TO_PX * LINE_HEIGHT;
    height += lineCount(paragraph.runs, room, measurer) * lineHeight;
  }
  return Math.ceil(height + FRAME);
}

const runSize = (run: TextRun): number => run.format.size ?? DEFAULT_RUN_SIZE;

function fontOf(run: TextRun): Font {
  return { ...Fonts.default, sizePoints: runSize(run), bold: run.format.bold ?? false };
}

/** The lines a paragraph's runs take at `room` px: a line break (`\n`) starts a new one. */
function lineCount(runs: readonly TextRun[], room: number, measurer: TextMeasurer): number {
  let lines = 1;
  let used = 0;
  for (const run of runs) {
    const font = fontOf(run);
    // Words keep the spaces after them, as the browser's line breaking does.
    for (const piece of run.text.split(/(\n|[^\s]+\s*|\s+)/)) {
      if (piece === '') continue;
      if (piece === '\n') {
        lines++;
        used = 0;
        continue;
      }
      const w = measurer.measure(piece.trimEnd(), font);
      const trailing = measurer.measure(piece, font) - w;
      if (used > 0 && used + w > room) {
        lines++;
        used = 0;
      }
      if (w > room) {
        // Too wide for any line: it breaks anywhere, filling lines.
        lines += Math.ceil(w / room) - 1;
        used = w % room;
      } else used += w;
      used += trailing;
    }
  }
  return lines;
}
