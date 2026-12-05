/**
 * Random runs of text box edits (PRD §8.22): after each one the box keeps its rules, its text matches a plain
 * string edited the same way, the caret lands where the string says, and an edit that changed nothing gave
 * back the same box. `just fuzz` runs more seeds.
 */
import { describe, expect, it } from 'vitest';
import { TextBoxEdits as E, type TextEditResult } from '../../src/editing/textBoxEdits.ts';
import {
  clampPosition,
  paragraphLength,
  paragraphText,
  rangeOf,
  sameTextBox,
  textBoxOf,
  textBoxProblem,
  wholeBox,
  type RunToggle,
  type TextBox,
  type TextPosition,
  type TextRange,
} from '../../src/model/textBox.ts';
import { RANDOM_TIMEOUT, runRandomOps, type Op, type Random } from '../support/randomOps.ts';

/** Stands for a paragraph break in the plain-string model. Random text never holds it. */
const SEP = '\u0000';
const TOGGLES: readonly RunToggle[] = ['bold', 'italic', 'underline', 'strikethrough'];
const COLORS = ['#ff0000', '#00aa00', '#3355ff'];

interface State {
  box: TextBox;
  /** The text as one string: paragraphs joined by SEP, line breaks as \n. */
  model: string;
  /** The caret the last edit gave, and the one the model expects. */
  caret: TextPosition | null;
  expectedCaret: number | null;
  /** The box before the last edit, to check that an unchanged result is the same object. */
  before: TextBox;
}

/** A position as an index into the model string. */
function flat(box: TextBox, position: TextPosition): number {
  let n = 0;
  for (let i = 0; i < position.paragraph; i++) n += paragraphLength(box.paragraphs[i]!) + 1;
  return n + position.offset;
}

function randomPosition(box: TextBox, random: Random): TextPosition {
  const paragraph = random.int(box.paragraphs.length);
  return { paragraph, offset: random.int(paragraphLength(box.paragraphs[paragraph]!) + 1) };
}

function randomRange(box: TextBox, random: Random): TextRange {
  if (random.chance(0.15)) return wholeBox(box);
  const a = randomPosition(box, random);
  return rangeOf(box, a, random.chance(0.4) ? a : randomPosition(box, random));
}

function unify(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** Record an edit: the new box, its caret, and the model's version of the same edit. */
function apply(s: State, result: TextEditResult | TextBox, model: string, caret: number | null): void {
  s.before = s.box;
  s.box = 'box' in result ? result.box : result;
  s.caret = 'box' in result ? result.caret : null;
  s.model = model;
  s.expectedCaret = caret;
}

function splice(s: State, range: TextRange, insert: string): [string, number] {
  const a = flat(s.box, range.start);
  const b = flat(s.box, range.end);
  return [s.model.slice(0, a) + insert + s.model.slice(b), a + insert.length];
}

const ops: Op<State>[] = [
  {
    name: 'insertText',
    weight: 4,
    run: (s, random) => {
      const range = randomRange(s.box, random);
      const text = random.text(4);
      const format = random.chance(0.3)
        ? { bold: random.chance(0.5), color: random.pick(COLORS) }
        : undefined;
      const [model, caret] = splice(s, range, unify(text));
      apply(s, E.insertText(s.box, range, text, format), model, caret);
      return JSON.stringify({ range, text });
    },
  },
  {
    name: 'splitParagraph',
    weight: 2,
    run: (s, random) => {
      const range = randomRange(s.box, random);
      const [model, caret] = splice(s, range, SEP);
      apply(s, E.splitParagraph(s.box, range), model, caret);
      return JSON.stringify(range);
    },
  },
  {
    name: 'insertParagraphs',
    run: (s, random) => {
      const range = randomRange(s.box, random);
      const text = random.text(5);
      const [model, caret] = splice(s, range, unify(text).replaceAll('\n', SEP));
      apply(
        s,
        E.insertParagraphs(s.box, range, E.linesOfText(text, random.chance(0.5) ? { italic: true } : {})),
        model,
        caret,
      );
      return JSON.stringify({ range, text });
    },
  },
  {
    name: 'deleteRange',
    run: (s, random) => {
      const range = randomRange(s.box, random);
      const [model, caret] = splice(s, range, '');
      apply(s, E.deleteRange(s.box, range), model, caret);
      return JSON.stringify(range);
    },
  },
  {
    name: 'deleteBackward',
    weight: 3,
    run: (s, random) => {
      const range = randomRange(s.box, random);
      let [model, caret] = splice(s, range, '');
      const a = flat(s.box, range.start);
      if (a === flat(s.box, range.end)) {
        // One character back (a surrogate pair is one), a bullet off, or nothing at the box's start.
        const bullet = range.start.offset === 0 && s.box.paragraphs[range.start.paragraph]!.bullet;
        const size = a >= 2 && s.model.codePointAt(a - 2)! > 0xffff ? 2 : 1;
        [model, caret] =
          a === 0 || bullet ? [s.model, a] : [s.model.slice(0, a - size) + s.model.slice(a), a - size];
      }
      apply(s, E.deleteBackward(s.box, range), model, caret);
      return JSON.stringify(range);
    },
  },
  {
    name: 'deleteForward',
    weight: 3,
    run: (s, random) => {
      const range = randomRange(s.box, random);
      let [model, caret] = splice(s, range, '');
      const a = flat(s.box, range.start);
      if (a === flat(s.box, range.end)) {
        const size = s.model.codePointAt(a)! > 0xffff ? 2 : 1;
        model = a === s.model.length ? s.model : s.model.slice(0, a) + s.model.slice(a + size);
        caret = a;
      }
      apply(s, E.deleteForward(s.box, range), model, caret);
      return JSON.stringify(range);
    },
  },
  {
    name: 'toggleFormat',
    weight: 2,
    run: (s, random) => {
      const range = randomRange(s.box, random);
      const key = random.pick(TOGGLES);
      const next = E.toggleFormat(s.box, range, key);
      if (next !== s.box) {
        // Every character (or empty paragraph) the range covers now agrees on the key.
        const want = E.commonFormat(s.box, range)[key] ? undefined : true;
        expect(E.commonFormat(next, range)[key]).toBe(want);
      }
      apply(s, next, s.model, null);
      return `${key} ${JSON.stringify(range)}`;
    },
  },
  {
    name: 'setFormat',
    run: (s, random) => {
      const range = randomRange(s.box, random);
      const patch = random.chance(0.5)
        ? { size: random.pick([8, 11, 24, null]) }
        : { color: random.pick([...COLORS, null]), font: random.pick(['Inter', null]) };
      apply(s, E.setFormat(s.box, range, patch), s.model, null);
      return JSON.stringify({ range, patch });
    },
  },
  {
    name: 'setAlign',
    run: (s, random) => {
      const range = randomRange(s.box, random);
      apply(s, E.setAlign(s.box, range, random.pick(['left', 'center', 'right'] as const)), s.model, null);
    },
  },
  {
    name: 'toggleBullets',
    run: (s, random) => apply(s, E.toggleBullets(s.box, randomRange(s.box, random)), s.model, null),
  },
  {
    name: 'setBoxStyle',
    weight: 0.3,
    run: (s, random) =>
      apply(
        s,
        E.setBoxStyle(s.box, {
          fill: random.pick(['theme', 'none', '#112233'] as const),
          verticalAlign: 'middle',
        }),
        s.model,
        null,
      ),
  },
];

describe('text box edits', () => {
  it(
    'random edits keep the rules and match a plain-string model',
    async () => {
      await runRandomOps<State>({
        steps: 200,
        setup: () => {
          const box = textBoxOf('ab\ncd');
          return { box, model: `ab${SEP}cd`, caret: null, expectedCaret: null, before: box };
        },
        ops,
        check: (s) => {
          expect(textBoxProblem(s.box)).toBeNull();
          expect(s.box.paragraphs.map(paragraphText).join(SEP)).toBe(s.model);
          if (s.box !== s.before)
            expect(sameTextBox(s.box, s.before), 'a new box only when it changed').toBe(false);
          if (s.caret) {
            expect(clampPosition(s.box, s.caret), 'the caret is inside the box').toEqual(s.caret);
            expect(flat(s.box, s.caret)).toBe(s.expectedCaret);
          }
        },
      });
    },
    RANDOM_TIMEOUT,
  );
});
