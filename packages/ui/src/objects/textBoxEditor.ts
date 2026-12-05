import { signal, type ReadonlySignal } from '@preact/signals';
import {
  rangeOf,
  TEXT_BOX_PADDING,
  TextBoxEdits,
  wholeBox,
  type BoxStyle,
  type ParagraphAlign,
  type RunFormatPatch,
  type RunToggle,
  type TextBox,
  type TextLine,
  type TextRange,
} from '@cellestra/core';
import {
  applyInput,
  editorState,
  endOf,
  formatOf,
  select,
  selectedLines,
  selectedRange,
  selectedText,
  setAlign,
  setFormat,
  TextUndo,
  toggle,
  toggleBullets,
  wordBefore,
  type EditorInput,
  type EditorState,
} from './textBoxInput.ts';
import {
  htmlOfLines,
  linesOfHtml,
  paragraphViews,
  pointOfPosition,
  positionOfPoint,
  runStyle,
  type DomNode,
} from './textBoxDom.ts';

/** Where the caret goes when editing starts (PRD §8.22). */
export type TextBoxEditStart =
  /** Enter or F2: at the end. */
  | { readonly kind: 'end' }
  /** A double-click or a second tap: where it landed, in client px. */
  | { readonly kind: 'point'; readonly x: number; readonly y: number }
  /** A key typed on the selected box: it replaces the text, as typing into a cell does. */
  | { readonly kind: 'type'; readonly text: string };

/** How editing ends from inside the box. */
export type TextBoxEditEnd = 'escape' | 'tab' | 'shiftTab';

/** What the editor tells the app. */
export interface TextBoxEditorHost {
  /** The box changed; `needed` is the height its text takes now, in px with padding and border. */
  changed(box: TextBox, needed: number): void;
  /** Esc, Tab or Shift+Tab. */
  end(how: TextBoxEditEnd): void;
  /** A key with ⌘, Ctrl or a function key: run its command. True when one ran. */
  shortcut(e: KeyboardEvent): boolean;
}

/** Padding and border around the text, top and bottom together. */
const FRAME = 2 * TEXT_BOX_PADDING + 2;

/** Keys that move the caret or delete: the browser's (or `beforeinput`'s), never a command's. */
const CARET_KEYS = /^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown|Backspace|Delete)$/;

/** Draw `box` into the text element `el`: one `<p>` per paragraph, `<span>` runs, `<br>` breaks. */
export function drawText(el: HTMLElement, box: TextBox): void {
  const doc = el.ownerDocument;
  const paragraphs = paragraphViews(box).map((view, i) => {
    const p = doc.createElement('p');
    p.className = view.bullet ? 'cs-tb-p cs-tb-bullet' : 'cs-tb-p';
    p.dataset['p'] = String(i);
    p.style.textAlign = view.align;
    for (const run of view.runs) {
      const span = doc.createElement('span');
      for (const [key, value] of Object.entries(runStyle(run.format))) span.style.setProperty(key, value);
      for (const piece of run.pieces) {
        if (piece.kind === 'text') span.append(doc.createTextNode(piece.text));
        else {
          const br = doc.createElement('br');
          br.dataset['br'] = '';
          span.append(br);
        }
      }
      p.append(span);
    }
    if (view.filler) {
      const filler = doc.createElement('br');
      filler.dataset['filler'] = '';
      p.append(filler);
    }
    return p;
  });
  el.replaceChildren(...paragraphs);
}

/** The height `box` needs at `width` px (padding and border included), measured off screen. */
export function measureTextBox(box: TextBox, width: number, boxClass: string): number {
  const outer = document.createElement('div');
  outer.className = boxClass;
  outer.style.cssText = `position:absolute;left:-100000px;top:0;width:${width}px;height:auto;visibility:hidden`;
  const text = document.createElement('div');
  text.className = 'cs-tb-text';
  outer.append(text);
  drawText(text, box);
  // Inside the grid, so it takes the grid's fonts and colours.
  (document.querySelector('.cs-objects') ?? document.body).append(outer);
  const needed = Math.ceil(text.offsetHeight + FRAME);
  outer.remove();
  return needed;
}

/** Plain text pasted, as lines in the format typing would use there. */
function linesOfData(state: EditorState, data: DataTransfer | null): TextLine[] | null {
  if (!data) return null;
  const html = data.getData('text/html');
  if (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const lines = linesOfHtml(doc.body as unknown as DomNode);
    if (lines.some((line) => line.length > 0)) return lines;
  }
  const text = data.getData('text/plain');
  if (!text) return null;
  const format = state.pending ?? TextBoxEdits.formatAt(state.box, selectedRange(state).start);
  return TextBoxEdits.linesOfText(text, format);
}

/**
 * The editor of one text box: a `contenteditable` element whose every change arrives as a
 * `beforeinput` (or a paste, or a finished composition), is applied to the model, and is drawn back
 * from it. The DOM never holds text the model doesn't.
 */
export class TextBoxEditor {
  readonly #state = signal<EditorState>(null as unknown as EditorState);
  readonly #undo = new TextUndo();
  readonly #host: TextBoxEditorHost;
  #start: TextBoxEditStart;
  #el: HTMLElement | null = null;
  /** The selection when a composition (an IME, a dead key) began; the browser draws it meanwhile. */
  #composing: TextRange | null = null;
  #cleanup: (() => void) | null = null;

  constructor(box: TextBox, start: TextBoxEditStart, host: TextBoxEditorHost) {
    this.#state.value = editorState(box, endOf(box));
    this.#start = start;
    this.#host = host;
  }

  /** The box, the selection and the pending format; the ribbon reads it. */
  get state(): ReadonlySignal<EditorState> {
    return this.#state;
  }

  get box(): TextBox {
    return this.#state.peek().box;
  }

  get element(): HTMLElement | null {
    return this.#el;
  }

  // ── The element ─────────────────────────────────────────────────────────

  /** The ref of the text element: draws the box, places the caret and takes the keyboard. */
  readonly attach = (el: HTMLElement | null): void => {
    if (el === this.#el) return;
    this.#cleanup?.();
    this.#cleanup = null;
    this.#el = el;
    if (!el) return;
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      listener: (e: HTMLElementEventMap[K]) => void,
    ) => {
      el.addEventListener(type, listener);
      return () => el.removeEventListener(type, listener);
    };
    const doc = el.ownerDocument;
    const selectionChanged = () => this.#readSelection();
    doc.addEventListener('selectionchange', selectionChanged);
    const offs = [
      on('beforeinput', (e) => this.#beforeInput(e)),
      on('compositionstart', () => this.#compositionStart()),
      on('compositionend', (e) => this.#compositionEnd(e)),
      on('paste', (e) => this.#paste(e)),
      on('copy', (e) => this.#copy(e, false)),
      on('cut', (e) => this.#copy(e, true)),
      on('drop', (e) => e.preventDefault()),
      () => doc.removeEventListener('selectionchange', selectionChanged),
    ];
    this.#cleanup = () => offs.forEach((off) => off());
    this.#draw();
    el.focus({ preventScroll: true });
    const start = this.#start;
    this.#start = { kind: 'end' };
    if (start.kind === 'type') {
      this.#apply({ kind: 'text', text: start.text, range: wholeBox(this.box) });
    } else if (start.kind === 'point') {
      const at = this.#pointAt(start.x, start.y);
      if (at) this.#set(select(this.#state.peek(), at), null);
    }
  };

  /** Give the keyboard back to the text (after a dialog or a ribbon box took it). */
  focus(): void {
    this.#el?.focus({ preventScroll: true });
    this.#showSelection();
  }

  // ── Keys and input ──────────────────────────────────────────────────────

  /** The text element's keydown. */
  readonly onKeyDown = (e: KeyboardEvent): void => {
    // The object layer's keys (arrows nudge, Delete removes) stay out of the text.
    e.stopPropagation();
    if (e.isComposing || this.#composing) return;
    // `selectionchange` comes later than the next key can: read where the selection is now.
    this.#readSelection();
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.#host.end('escape');
    } else if (e.key === 'Tab' && !mod && !e.altKey) {
      e.preventDefault();
      this.#host.end(e.shiftKey ? 'shiftTab' : 'tab');
    } else if (e.key === 'Enter' && !mod && !e.altKey) {
      e.preventDefault();
      this.#apply({ kind: e.shiftKey ? 'lineBreak' : 'paragraph' });
    } else if (mod && !e.altKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
    } else if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'y' && !e.metaKey) {
      e.preventDefault();
      this.redo();
    } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
      // Select All: the box's text, drawn as the model has it.
      e.preventDefault();
      const all = wholeBox(this.box);
      this.#set(select(this.#state.peek(), all.start, all.end), null);
    } else if ((mod || /^F\d+$/.test(e.key)) && !CARET_KEYS.test(e.key)) {
      if (this.#host.shortcut(e)) e.preventDefault();
    }
  };

  #beforeInput(e: InputEvent): void {
    if (this.#composing || e.inputType === 'insertCompositionText') return;
    e.preventDefault();
    this.#readSelection();
    const target = this.#targetRange(e);
    switch (e.inputType) {
      case 'insertText':
      case 'insertReplacementText': {
        const text = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
        const range = e.inputType === 'insertReplacementText' ? (target ?? undefined) : undefined;
        return this.#apply(range ? { kind: 'text', text, range } : { kind: 'text', text });
      }
      case 'insertParagraph':
        return this.#apply({ kind: 'paragraph' });
      case 'insertLineBreak':
        return this.#apply({ kind: 'lineBreak' });
      case 'deleteContentBackward':
        return this.#apply({ kind: 'deleteBackward' });
      case 'deleteContentForward':
        return this.#apply({ kind: 'deleteForward' });
      case 'deleteWordBackward':
      case 'deleteSoftLineBackward':
      case 'deleteHardLineBackward': {
        const range = target ?? wordBefore(this.box, selectedRange(this.#state.peek()).start);
        return this.#apply({ kind: 'deleteBackward', range });
      }
      case 'deleteWordForward':
      case 'deleteSoftLineForward':
      case 'deleteHardLineForward':
        return this.#apply(target ? { kind: 'deleteForward', range: target } : { kind: 'deleteForward' });
      case 'deleteByCut':
      case 'deleteByDrag':
      case 'deleteContent':
        return this.#apply({ kind: 'delete' });
      case 'insertFromPaste':
      case 'insertFromPasteAsQuotation':
      case 'insertFromDrop': {
        const lines = linesOfData(this.#state.peek(), e.dataTransfer);
        if (lines) this.#apply({ kind: 'paste', lines });
        return;
      }
      case 'historyUndo':
        return this.undo();
      case 'historyRedo':
        return this.redo();
      case 'formatBold':
        return this.toggle('bold');
      case 'formatItalic':
        return this.toggle('italic');
      case 'formatUnderline':
        return this.toggle('underline');
      case 'formatStrikeThrough':
        return this.toggle('strikethrough');
    }
  }

  /** The browser's own range for the input (the word ⌥⌫ removes), or null when it names none. */
  #targetRange(e: InputEvent): TextRange | null {
    const el = this.#el;
    const range = e.getTargetRanges?.()[0];
    if (!el || !range) return null;
    const start = positionOfPoint(el, range.startContainer, range.startOffset);
    const end = positionOfPoint(el, range.endContainer, range.endOffset);
    if (!start || !end) return null;
    const r = rangeOf(this.box, start, end);
    return r.start.paragraph === r.end.paragraph && r.start.offset === r.end.offset ? null : r;
  }

  #compositionStart(): void {
    this.#readSelection();
    this.#composing = selectedRange(this.#state.peek());
  }

  #compositionEnd(e: CompositionEvent): void {
    const range = this.#composing;
    this.#composing = null;
    if (!range) return;
    // Whatever the browser drew while composing goes; the model's text with the result comes back.
    if (e.data) this.#apply({ kind: 'text', text: e.data, range });
    else this.#draw();
  }

  #paste(e: ClipboardEvent): void {
    e.preventDefault();
    this.#readSelection();
    const lines = linesOfData(this.#state.peek(), e.clipboardData);
    if (lines) this.#apply({ kind: 'paste', lines });
  }

  #copy(e: ClipboardEvent, cut: boolean): void {
    this.#readSelection();
    const state = this.#state.peek();
    const r = selectedRange(state);
    if (r.start.paragraph === r.end.paragraph && r.start.offset === r.end.offset) return;
    e.preventDefault();
    e.clipboardData?.setData('text/plain', selectedText(state));
    e.clipboardData?.setData('text/html', htmlOfLines(selectedLines(state)));
    if (cut) this.#apply({ kind: 'delete' });
  }

  // ── Commands ────────────────────────────────────────────────────────────

  undo(): void {
    const back = this.#undo.undo(this.#state.peek());
    if (back) this.#set(back, 'draw');
  }

  redo(): void {
    const again = this.#undo.redo(this.#state.peek());
    if (again) this.#set(again, 'draw');
  }

  get canUndo(): boolean {
    return this.#undo.canUndo;
  }

  get canRedo(): boolean {
    return this.#undo.canRedo;
  }

  toggle(key: RunToggle): void {
    this.#readSelection();
    this.#change(toggle(this.#state.peek(), key));
  }

  setFormat(patch: RunFormatPatch): void {
    this.#readSelection();
    this.#change(setFormat(this.#state.peek(), patch));
  }

  setAlign(align: ParagraphAlign): void {
    this.#readSelection();
    this.#change(setAlign(this.#state.peek(), align));
  }

  toggleBullets(): void {
    this.#readSelection();
    this.#change(toggleBullets(this.#state.peek()));
  }

  /** The box's fill, border or vertical alignment. */
  setBoxStyle(style: BoxStyle): void {
    this.#readSelection();
    const state = this.#state.peek();
    this.#change({ ...state, box: TextBoxEdits.setBoxStyle(state.box, style) });
  }

  /** The format at the caret or over the selection, as the ribbon shows it. */
  get format() {
    return formatOf(this.#state.value);
  }

  // ── State and drawing ───────────────────────────────────────────────────

  #apply(input: EditorInput): void {
    const before = this.#state.peek();
    const after = applyInput(before, input);
    if (after.box !== before.box) this.#undo.record(before, input.kind === 'text' && !input.range);
    this.#set(after, after.box !== before.box ? 'draw' : 'caret');
  }

  /** A formatting command: one undo step when it changed the box. */
  #change(next: EditorState): void {
    const before = this.#state.peek();
    if (next.box !== before.box) this.#undo.record(before, false);
    this.#set(next, next.box !== before.box ? 'draw' : null);
  }

  /** Take `next`; `draw` redraws the text, `caret` only moves the DOM selection. */
  #set(next: EditorState, how: 'draw' | 'caret' | null): void {
    const changed = next.box !== this.#state.peek().box;
    this.#state.value = next;
    if (how === 'draw') this.#draw();
    else this.#showSelection();
    if (changed) this.#host.changed(next.box, this.#needed());
  }

  #needed(): number {
    return this.#el ? Math.ceil(this.#el.offsetHeight + FRAME) : 0;
  }

  #draw(): void {
    const el = this.#el;
    if (!el) return;
    drawText(el, this.box);
    this.#showSelection();
  }

  /** Put the DOM selection where the model's is, while the text has the keyboard. */
  #showSelection(): void {
    const el = this.#el;
    const sel = el?.ownerDocument.getSelection();
    if (!el || !sel || el.ownerDocument.activeElement !== el) return;
    const { anchor, focus } = this.#state.peek().selection;
    const a = pointOfPosition(el, anchor) as { node: Node; offset: number };
    const f = pointOfPosition(el, focus) as { node: Node; offset: number };
    sel.setBaseAndExtent(a.node, a.offset, f.node, f.offset);
  }

  /** The DOM selection moved (a click, an arrow key): the model's follows. */
  #readSelection(): void {
    const el = this.#el;
    const sel = el?.ownerDocument.getSelection();
    if (!el || !sel || this.#composing || !sel.anchorNode || !sel.focusNode) return;
    if (!el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return;
    const anchor = positionOfPoint(el, sel.anchorNode, sel.anchorOffset);
    const focus = positionOfPoint(el, sel.focusNode, sel.focusOffset);
    if (!anchor || !focus) return;
    const before = this.#state.peek();
    const next = select(before, anchor, focus);
    if (next === before) return;
    this.#undo.breakRun();
    this.#state.value = next;
  }

  /** The text position under a client point, if it is in the text. */
  #pointAt(x: number, y: number) {
    const el = this.#el;
    if (!el) return null;
    const doc = el.ownerDocument as Document & {
      caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
    };
    const position = doc.caretPositionFromPoint?.(x, y);
    if (position && el.contains(position.offsetNode))
      return positionOfPoint(el, position.offsetNode, position.offset);
    const range = doc.caretRangeFromPoint?.(x, y);
    if (range && el.contains(range.startContainer))
      return positionOfPoint(el, range.startContainer, range.startOffset);
    return null;
  }
}
