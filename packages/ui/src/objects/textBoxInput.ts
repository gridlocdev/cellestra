import {
  comparePositions,
  isCollapsed,
  paragraphLength,
  paragraphText,
  rangeOf,
  TextBoxEdits,
  type ParagraphAlign,
  type RunFormat,
  type RunFormatPatch,
  type RunToggle,
  type TextBox,
  type TextLine,
  type TextPosition,
  type TextRange,
  type TextRun,
} from '@cellestra/core';

/**
 * A text box's editor as data (PRD §8.22): the box being edited, the selection in it, and the format
 * typing will use next. Every key, paste and formatting command is a function from one state to the
 * next, so the editor's DOM only ever shows what these functions made.
 */

/** Where the selection starts (`anchor`) and where it was extended to (`focus`). */
export interface TextSelection {
  readonly anchor: TextPosition;
  readonly focus: TextPosition;
}

export interface EditorState {
  readonly box: TextBox;
  readonly selection: TextSelection;
  /**
   * The format the next typed text takes, when a formatting command ran with the caret in text
   * (Bold with nothing selected). Moving the caret drops it.
   */
  readonly pending: RunFormat | null;
}

/** What the browser asked for in a `beforeinput`, or a paste, already read into the model's terms. */
export type EditorInput =
  /** Typing, a replacement (spelling) or a finished composition; `range` is the browser's target. */
  | { readonly kind: 'text'; readonly text: string; readonly range?: TextRange }
  /** Enter. */
  | { readonly kind: 'paragraph' }
  /** Shift+Enter. */
  | { readonly kind: 'lineBreak' }
  /** Backspace, or ⌥/Ctrl+Backspace with the word as `range`. */
  | { readonly kind: 'deleteBackward'; readonly range?: TextRange }
  /** Delete (⌦), or the word after the caret as `range`. */
  | { readonly kind: 'deleteForward'; readonly range?: TextRange }
  /** Cut, or anything else that removes the selection. */
  | { readonly kind: 'delete' }
  | { readonly kind: 'paste'; readonly lines: readonly TextLine[] };

const caretAt = (position: TextPosition): TextSelection => ({ anchor: position, focus: position });

/** A state with the caret at `position`. */
export function editorState(box: TextBox, position: TextPosition = { paragraph: 0, offset: 0 }): EditorState {
  return { box, selection: caretAt(rangeOf(box, position).start), pending: null };
}

/** The selection as a range, start before end. */
export function selectedRange(state: EditorState): TextRange {
  return rangeOf(state.box, state.selection.anchor, state.selection.focus);
}

/** The end of the box's text. */
export function endOf(box: TextBox): TextPosition {
  const last = box.paragraphs.length - 1;
  return { paragraph: last, offset: paragraphLength(box.paragraphs[last]!) };
}

/** A range the browser gave, or null when it is the selection itself or nothing at all. */
function targetOr(range: TextRange | undefined, fallback: TextRange, box: TextBox): TextRange {
  if (!range) return fallback;
  const r = rangeOf(box, range.start, range.end);
  return isCollapsed(r) ? fallback : r;
}

/** The state after one input. Nothing changes the box object when nothing changed. */
export function applyInput(state: EditorState, input: EditorInput): EditorState {
  const { box, pending } = state;
  const range = selectedRange(state);
  const next = (
    result: { box: TextBox; caret: TextPosition },
    keep: RunFormat | null = null,
  ): EditorState => ({
    box: result.box,
    selection: caretAt(result.caret),
    pending: keep,
  });
  switch (input.kind) {
    case 'text': {
      if (input.text === '') return state;
      const at = input.range ? rangeOf(box, input.range.start, input.range.end) : range;
      return next(TextBoxEdits.insertText(box, at, input.text, pending ?? undefined));
    }
    case 'paragraph':
      // Typing in the new paragraph keeps a format picked before Enter.
      return next(TextBoxEdits.splitParagraph(box, range), pending);
    case 'lineBreak':
      return next(TextBoxEdits.insertText(box, range, '\n', pending ?? undefined), pending);
    case 'deleteBackward':
      return next(TextBoxEdits.deleteBackward(box, targetOr(input.range, range, box)));
    case 'deleteForward':
      return next(TextBoxEdits.deleteForward(box, targetOr(input.range, range, box)));
    case 'delete':
      return next(TextBoxEdits.deleteRange(box, range));
    case 'paste':
      return next(TextBoxEdits.insertParagraphs(box, range, input.lines));
  }
}

/** The selection moved (a click, an arrow key): a pending format is dropped. */
export function select(state: EditorState, anchor: TextPosition, focus: TextPosition = anchor): EditorState {
  const a = rangeOf(state.box, anchor).start;
  const f = rangeOf(state.box, focus).start;
  const same =
    comparePositions(a, state.selection.anchor) === 0 && comparePositions(f, state.selection.focus) === 0;
  return same ? state : { box: state.box, selection: { anchor: a, focus: f }, pending: null };
}

/** Whether a caret sits in a paragraph that has text (where formatting waits for typing). */
function caretInText(state: EditorState): boolean {
  const range = selectedRange(state);
  return isCollapsed(range) && paragraphLength(state.box.paragraphs[range.start.paragraph]!) > 0;
}

/** The format the ribbon shows: what typing would use, or what the whole selection shares. */
export function formatOf(state: EditorState): RunFormat {
  return state.pending ?? TextBoxEdits.commonFormat(state.box, selectedRange(state));
}

/** The alignment of the paragraph the selection starts in. */
export function alignOf(state: EditorState): ParagraphAlign {
  return state.box.paragraphs[selectedRange(state).start.paragraph]!.align;
}

/** Whether every paragraph the selection touches is a bullet item. */
export function bulletsOf(state: EditorState): boolean {
  const { start, end } = selectedRange(state);
  return state.box.paragraphs.slice(start.paragraph, end.paragraph + 1).every((p) => p.bullet);
}

/**
 * Bold, Italic, Underline or Strikethrough: over the selection, or with a caret in text, for what is
 * typed next.
 */
export function toggle(state: EditorState, key: RunToggle): EditorState {
  if (caretInText(state)) {
    const now = formatOf(state);
    return { ...state, pending: { ...now, [key]: !now[key] } };
  }
  return { ...state, box: TextBoxEdits.toggleFormat(state.box, selectedRange(state), key) };
}

/** Font, size or colour (null clears a key), with the same caret rule as `toggle`. */
export function setFormat(state: EditorState, patch: RunFormatPatch): EditorState {
  if (caretInText(state)) {
    const out: Record<string, unknown> = { ...formatOf(state) };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete out[key];
      else if (value !== undefined) out[key] = value;
    }
    return { ...state, pending: out as RunFormat };
  }
  return { ...state, box: TextBoxEdits.setFormat(state.box, selectedRange(state), patch) };
}

export function setAlign(state: EditorState, align: ParagraphAlign): EditorState {
  return { ...state, box: TextBoxEdits.setAlign(state.box, selectedRange(state), align) };
}

export function toggleBullets(state: EditorState): EditorState {
  return { ...state, box: TextBoxEdits.toggleBullets(state.box, selectedRange(state)) };
}

/** The selected text as lines of runs (for Copy and Cut). */
export function selectedLines(state: EditorState): TextLine[] {
  const { start, end } = selectedRange(state);
  const lines: TextLine[] = [];
  for (let i = start.paragraph; i <= end.paragraph; i++) {
    const p = state.box.paragraphs[i]!;
    const from = i === start.paragraph ? start.offset : 0;
    const to = i === end.paragraph ? end.offset : paragraphLength(p);
    const runs: TextRun[] = [];
    let at = 0;
    for (const run of p.runs) {
      const text = run.text.slice(Math.max(0, from - at), Math.max(0, to - at));
      if (text !== '') runs.push({ text, format: run.format });
      at += run.text.length;
    }
    lines.push(runs);
  }
  return lines;
}

/** The selected text, paragraphs on their own lines. */
export function selectedText(state: EditorState): string {
  return selectedLines(state)
    .map((line) => line.map((run) => run.text).join(''))
    .join('\n');
}

/** The word around or before `position`, for a double-click or ⌥⌫ when the browser names none. */
export function wordBefore(box: TextBox, position: TextPosition): TextRange {
  const text = paragraphText(box.paragraphs[position.paragraph]!);
  let from = position.offset;
  while (from > 0 && /\s/.test(text[from - 1]!)) from--;
  while (from > 0 && !/\s/.test(text[from - 1]!)) from--;
  return { start: { paragraph: position.paragraph, offset: from }, end: position };
}

/**
 * The editor's own undo (⌘Z while editing, PRD §8.22): states before each change. A run of typing is
 * one step, as in a text field; moving the caret or any other change starts a new one.
 */
export class TextUndo {
  readonly #past: EditorState[] = [];
  readonly #future: EditorState[] = [];
  #typing = false;

  /** `before` was the state before a change; `typing` when the change typed text at the caret. */
  record(before: EditorState, typing: boolean): void {
    if (!(typing && this.#typing)) this.#past.push(before);
    this.#future.length = 0;
    this.#typing = typing;
  }

  /** The caret moved: the next typing is a step of its own. */
  breakRun(): void {
    this.#typing = false;
  }

  get canUndo(): boolean {
    return this.#past.length > 0;
  }

  get canRedo(): boolean {
    return this.#future.length > 0;
  }

  undo(current: EditorState): EditorState | null {
    const state = this.#past.pop();
    if (!state) return null;
    this.#future.push(current);
    this.#typing = false;
    return state;
  }

  redo(current: EditorState): EditorState | null {
    const state = this.#future.pop();
    if (!state) return null;
    this.#past.push(current);
    this.#typing = false;
    return state;
  }
}
