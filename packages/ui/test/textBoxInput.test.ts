import { plainText, textBoxOf, type TextBox } from '@cellestra/core';
import { describe, expect, it } from 'vitest';
import {
  alignOf,
  applyInput,
  bulletsOf,
  editorState,
  endOf,
  formatOf,
  select,
  selectedRange,
  selectedText,
  setAlign,
  setFormat,
  toggle,
  toggleBullets,
  TextUndo,
  wordBefore,
  type EditorState,
} from '../src/objects/textBoxInput.ts';

const at = (paragraph: number, offset: number) => ({ paragraph, offset });
const textOf = (s: EditorState) => plainText(s.box);
/** The paragraphs' runs as [text, bold] pairs. */
const runs = (box: TextBox) => box.paragraphs.map((p) => p.runs.map((r) => [r.text, r.format.bold ?? false]));

function typed(s: EditorState, text: string): EditorState {
  return applyInput(s, { kind: 'text', text });
}

describe('applyInput', () => {
  it('types at the caret and moves it on', () => {
    const s = typed(editorState(textBoxOf('')), 'Hi');
    expect(textOf(s)).toBe('Hi');
    expect(s.selection.focus).toEqual(at(0, 2));
  });

  it('typing over a selection replaces it', () => {
    const s = select(editorState(textBoxOf('Hello world')), at(0, 6), at(0, 11));
    expect(textOf(typed(s, 'there'))).toBe('Hello there');
  });

  it('typing into a range the browser names (a spelling fix) replaces that range', () => {
    const s = editorState(textBoxOf('teh cat'), at(0, 7));
    const fixed = applyInput(s, { kind: 'text', text: 'the', range: { start: at(0, 0), end: at(0, 3) } });
    expect(textOf(fixed)).toBe('the cat');
  });

  it('Enter splits the paragraph, Shift+Enter breaks the line inside it', () => {
    const s = editorState(textBoxOf('ab'), at(0, 1));
    const split = applyInput(s, { kind: 'paragraph' });
    expect(split.box.paragraphs).toHaveLength(2);
    expect(split.selection.focus).toEqual(at(1, 0));
    const broken = applyInput(s, { kind: 'lineBreak' });
    expect(broken.box.paragraphs).toHaveLength(1);
    expect(textOf(broken)).toBe('a\nb');
    expect(broken.selection.focus).toEqual(at(0, 2));
  });

  it('Backspace at a paragraph’s start joins it to the one before', () => {
    const s = editorState(textBoxOf('ab\ncd'), at(1, 0));
    const joined = applyInput(s, { kind: 'deleteBackward' });
    expect(textOf(joined)).toBe('abcd');
    expect(joined.selection.focus).toEqual(at(0, 2));
  });

  it('a word delete removes the range the browser names', () => {
    const s = editorState(textBoxOf('one two'), at(0, 7));
    const out = applyInput(s, { kind: 'deleteBackward', range: wordBefore(s.box, at(0, 7)) });
    expect(textOf(out)).toBe('one ');
  });

  it('Delete removes the character after the caret, Cut the selection', () => {
    const s = editorState(textBoxOf('abc'), at(0, 1));
    expect(textOf(applyInput(s, { kind: 'deleteForward' }))).toBe('ac');
    expect(textOf(applyInput(select(s, at(0, 0), at(0, 2)), { kind: 'delete' }))).toBe('c');
  });

  it('a paste of lines makes paragraphs, with their runs', () => {
    const s = editorState(textBoxOf('[]'), at(0, 1));
    const out = applyInput(s, {
      kind: 'paste',
      lines: [[{ text: 'one', format: { bold: true } }], [{ text: 'two', format: {} }]],
    });
    expect(textOf(out)).toBe('[one\ntwo]');
    expect(out.box.paragraphs[0]!.runs.some((r) => r.text === 'one' && r.format.bold)).toBe(true);
    expect(out.selection.focus).toEqual(at(1, 3));
  });

  it('empty text changes nothing', () => {
    const s = editorState(textBoxOf('a'));
    expect(typed(s, '')).toBe(s);
  });
});

describe('formatting', () => {
  it('Bold over a selection bolds it', () => {
    const s = toggle(select(editorState(textBoxOf('Hello world')), at(0, 6), at(0, 11)), 'bold');
    expect(runs(s.box)).toEqual([
      [
        ['Hello ', false],
        ['world', true],
      ],
    ]);
    expect(formatOf(s).bold).toBe(true);
  });

  it('Bold with a caret in text waits for typing, and moving the caret drops it', () => {
    const s = toggle(editorState(textBoxOf('ab'), at(0, 1)), 'bold');
    expect(s.pending).toEqual({ bold: true });
    expect(formatOf(s).bold).toBe(true);
    expect(runs(typed(s, 'X').box)).toEqual([
      [
        ['a', false],
        ['X', true],
        ['b', false],
      ],
    ]);
    expect(select(s, at(0, 0)).pending).toBeNull();
  });

  it('a pending format survives Enter, so the next paragraph types in it', () => {
    let s = toggle(editorState(textBoxOf('ab'), at(0, 2)), 'italic');
    s = applyInput(s, { kind: 'paragraph' });
    s = typed(s, 'c');
    expect(s.box.paragraphs[1]!.runs[0]!.format.italic).toBe(true);
  });

  it('Bold in an empty paragraph changes the paragraph itself', () => {
    const s = toggle(editorState(textBoxOf('')), 'bold');
    expect(s.pending).toBeNull();
    expect(s.box.paragraphs[0]!.runs[0]!.format.bold).toBe(true);
  });

  it('a colour with a caret waits for typing, and null clears it', () => {
    let s = setFormat(editorState(textBoxOf('ab'), at(0, 1)), { color: '#ff0000' });
    expect(s.pending).toEqual({ color: '#ff0000' });
    s = setFormat(s, { color: null });
    expect(s.pending).toEqual({});
  });

  it('alignment and bullets apply to the paragraphs the selection touches', () => {
    const s = select(editorState(textBoxOf('a\nb\nc')), at(0, 0), at(1, 1));
    const centred = setAlign(s, 'center');
    expect(centred.box.paragraphs.map((p) => p.align)).toEqual(['center', 'center', 'left']);
    expect(alignOf(centred)).toBe('center');
    const bulleted = toggleBullets(s);
    expect(bulleted.box.paragraphs.map((p) => p.bullet)).toEqual([true, true, false]);
    expect(bulletsOf(bulleted)).toBe(true);
    expect(bulletsOf(toggleBullets(bulleted))).toBe(false);
  });
});

describe('selection helpers', () => {
  it('the selection’s range runs start to end whichever way it was made', () => {
    const s = select(editorState(textBoxOf('abc\ndef')), at(1, 2), at(0, 1));
    expect(selectedRange(s)).toEqual({ start: at(0, 1), end: at(1, 2) });
    expect(selectedText(s)).toBe('bc\nde');
  });

  it('select returns the same state when nothing moved', () => {
    const s = editorState(textBoxOf('ab'), at(0, 1));
    expect(select(s, at(0, 1))).toBe(s);
  });

  it('endOf is after the last character', () => {
    expect(endOf(textBoxOf('ab\ncde'))).toEqual(at(1, 3));
  });

  it('wordBefore takes the word and the spaces after it', () => {
    expect(wordBefore(textBoxOf('one two  '), at(0, 9))).toEqual({ start: at(0, 4), end: at(0, 9) });
  });
});

describe('TextUndo', () => {
  it('a run of typing is one step, and moving the caret starts another', () => {
    const undo = new TextUndo();
    let s = editorState(textBoxOf(''));
    const states = [s];
    for (const ch of 'ab') {
      undo.record(s, true);
      s = typed(s, ch);
    }
    undo.breakRun();
    undo.record(s, true);
    states.push(s);
    s = typed(s, 'c');
    expect(textOf(s)).toBe('abc');
    const once = undo.undo(s)!;
    expect(textOf(once)).toBe('ab');
    const twice = undo.undo(once)!;
    expect(textOf(twice)).toBe('');
    expect(undo.canUndo).toBe(false);
    expect(undo.undo(twice)).toBeNull();
    expect(textOf(undo.redo(twice)!)).toBe('ab');
    expect(undo.canRedo).toBe(true);
  });

  it('a new change clears redo, and a paragraph is a step of its own', () => {
    const undo = new TextUndo();
    let s = editorState(textBoxOf(''));
    undo.record(s, true);
    s = typed(s, 'a');
    undo.record(s, false);
    s = applyInput(s, { kind: 'paragraph' });
    undo.record(s, true);
    s = typed(s, 'b');
    expect(textOf(undo.undo(s)!)).toBe('a\n');
    undo.record(s, true);
    expect(undo.canRedo).toBe(false);
  });
});
