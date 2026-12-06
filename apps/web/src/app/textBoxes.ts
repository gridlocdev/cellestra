import { computed, effect, signal, type ReadonlySignal, type Signal } from '@preact/signals';
import {
  Argb,
  CompositeEditCommand,
  DEFAULT_RUN_SIZE,
  findObject,
  ObjectEditCommands,
  sameTextBox,
  TextBoxEditCommands,
  TextBoxEdits,
  wholeBox,
  type CellStyle,
  type EditCommand,
  type ObjectFrame,
  type RunFormat,
  type RunFormatPatch,
  type SheetObject,
  type TextBox,
  type TextBoxObject,
  type Workbook,
} from '@cellestra/core';
import {
  alignOf,
  bulletsOf,
  coarse,
  measureTextBox,
  nextFrame,
  textBoxClass,
  textBoxLabel,
  TextBoxEditor,
  textFormatOf,
  type TextBoxEditEnd,
  type TextBoxEditStart,
} from '@cellestra/ui';
import type { AppController } from './controller.ts';

/** A text box being edited: where it is, its editor, and how it was before. */
interface Editing {
  readonly workbook: Workbook;
  readonly sheet: string;
  readonly name: string;
  readonly editor: TextBoxEditor;
  readonly original: TextBox;
  readonly frame: ObjectFrame;
  /** Its height as its text has grown it (PRD §8.22: never shrinks by itself). */
  readonly height: Signal<number>;
  readonly stopAway: () => void;
}

/** How editing ended: from the box's own keys, a click elsewhere, or a command that needs the text saved. */
type EndHow = TextBoxEditEnd | 'away' | 'command';

/** Where a click ends editing: on the sheet (cells, other objects), its tabs or the formula bar. */
const ENDS_EDITING = '.cs-main, .cs-tabs, .cs-formula-bar';

/**
 * Commands that act on the text being edited rather than ending the edit: the text formatting
 * commands, Undo and Redo (inside the box), and the command menu that finds them.
 */
export const TEXT_EDITING_COMMANDS = new Set([
  'format.bold',
  'format.italic',
  'format.underline',
  'format.strikethrough',
  'format.alignLeft',
  'format.alignCenter',
  'format.alignRight',
  'format.alignTop',
  'format.alignMiddle',
  'format.alignBottom',
  'format.bullets',
  'format.textColor',
  'edit.undo',
  'edit.redo',
  'view.commandMenu',
  'help.shortcuts',
]);

/**
 * Text boxes as the app works with them (PRD §8.22): Insert ▸ Text Box (drawn with a mouse, the
 * default box otherwise), the edit session, and formatting a text box from the ribbon, while editing
 * (the selection or what is typed next) or while it is selected (all its text).
 */
export class SheetTextBoxes {
  readonly #app: AppController;
  /** Insert ▸ Text Box with a mouse: the crosshair is up. */
  readonly drawing = signal(false);
  readonly #editing = signal<Editing | null>(null);
  /** Set while a mouse click on a ribbon or toolbar button runs a command (Insert ▸ Text Box draws then). */
  #byMouse = false;
  /** A key with ⌘, Ctrl or a function key pressed in the text: runs its catalog command (set by the catalog). */
  shortcut: (e: KeyboardEvent) => boolean = () => false;

  constructor(app: AppController) {
    this.#app = app;
    // A sheet switch ends the edit; another workbook drops it (its sheet is gone).
    effect(() => {
      const e = this.#editing.value;
      const sheet = app.session.activeSheet.value;
      const wb = app.session.workbook.value;
      if (!e) return;
      if (wb !== e.workbook) this.#drop();
      else if (sheet.name !== e.sheet) queueMicrotask(() => this.end('away'));
    });
  }

  /** The edited text box on the active sheet and its editor, for the object layer. */
  readonly editing: ReadonlySignal<{ readonly name: string; readonly editor: TextBoxEditor } | null> =
    computed(() => {
      const e = this.#editing.value;
      return e && e.sheet === this.#app.session.activeSheet.value.name ? e : null;
    });

  /** The workbook's default font, which text with no font of its own uses. */
  readonly font: ReadonlySignal<string> = computed(
    () => this.#app.session.workbook.value.styles.get(0).font.family,
  );

  /** The active sheet's objects with the edited box drawn as typed, at the height its text grew it to. */
  readonly layerObjects: ReadonlySignal<readonly SheetObject[]> = computed(() => {
    const objects = this.#app.objects.objects.value;
    const e = this.editing.value as Editing | null;
    if (!e) return objects;
    const box = e.editor.state.value.box;
    const height = e.height.value;
    return objects.map((o) =>
      o.kind === 'textBox' && o.name === e.name ? { ...o, box, frame: { ...o.frame, height } } : o,
    );
  });

  /** The text box the text commands act on: the one being edited, else the one selected alone. */
  readonly target: ReadonlySignal<TextBoxObject | null> = computed(() => {
    void this.#app.session.version.value;
    const e = this.editing.value;
    const selected = this.#app.objects.selected.value;
    const name = e?.name ?? (selected.length === 1 ? selected[0]! : null);
    if (name === null) return null;
    const object = findObject(this.#app.session.activeSheet.value.objects, name);
    return object?.kind === 'textBox' ? object : null;
  });

  get editor(): TextBoxEditor | null {
    return this.editing.peek()?.editor ?? null;
  }

  /** Run `run` as a mouse click on a button: Insert ▸ Text Box then draws rather than placing the default box. */
  clicked(byMouse: boolean, run: () => void): void {
    this.#byMouse = byMouse && !coarse.peek();
    try {
      run();
    } finally {
      this.#byMouse = false;
    }
  }

  // ── Insert ──────────────────────────────────────────────────────────────

  /**
   * Insert ▸ Text Box: with a mouse, the crosshair; on a touch screen, from the keyboard or ⌘K, the
   * default box at the active cell.
   */
  insert(): void {
    this.end('command');
    if (this.#byMouse) {
      this.drawing.value = true;
      return;
    }
    const { row, column } = this.#app.selection.active.peek();
    this.#add({ cell: { row, column } });
  }

  /** The crosshair's box (or a click's default box), or null when drawing was cancelled. */
  drawn(frame: ObjectFrame | null): void {
    if (!this.drawing.peek()) return;
    this.drawing.value = false;
    if (frame) this.#add({ frame });
    else this.#app.grid.current?.focus();
  }

  #add(options: { frame?: ObjectFrame; cell?: { row: number; column: number } }): void {
    const app = this.#app;
    const { command, name } = TextBoxEditCommands.insert(app.session.workbook.peek(), app.sheetName, options);
    app.run(command, []);
    if (!app.session.isLastEdit(command)) return;
    const object = findObject(app.sheet.objects, name);
    if (object) app.grid.current?.revealFrame(object.frame);
    this.edit(name, { kind: 'end' });
  }

  // ── Editing ─────────────────────────────────────────────────────────────

  /** Start editing the text box `name` on the active sheet, selected, with the caret at `start`. */
  edit(name: string, start: TextBoxEditStart): void {
    const app = this.#app;
    const now = this.#editing.peek();
    if (now && now.name === name && now.sheet === app.sheetName) return;
    this.end('command');
    const object = findObject(app.sheet.objects, name);
    if (object?.kind !== 'textBox') return;
    app.objects.select([object.name]);
    const height = signal(object.frame.height);
    const editor: TextBoxEditor = new TextBoxEditor(object.box, start, {
      changed: (_box, needed) => {
        if (needed > height.peek()) height.value = needed;
      },
      end: (how) => this.end(how),
      shortcut: (e) => this.shortcut(e),
    });
    // A press on the sheet, its tabs or the formula bar ends the edit (the ribbon and menus don't).
    const away = (e: PointerEvent) => {
      const target = e.target as Element | null;
      // The formula bar's Done ends the edit itself, keeping the box selected.
      if (!target || editor.element?.contains(target) || target.closest('.cs-edit-button')) return;
      if (target.closest(ENDS_EDITING)) this.end('away');
    };
    document.addEventListener('pointerdown', away, true);
    this.#editing.value = {
      workbook: app.session.workbook.peek(),
      sheet: app.sheetName,
      name: object.name,
      editor,
      original: object.box,
      frame: object.frame,
      height,
      stopAway: () => document.removeEventListener('pointerdown', away, true),
    };
    app.objects.announcement.value = `Editing ${textBoxLabel(object.box, object.name)}`;
    // On a touch screen the keyboard slides up and the grid shrinks: keep the box in view above it.
    nextFrame(() => app.grid.current?.revealFrame(object.frame));
  }

  /**
   * End the edit (PRD §8.22): what was typed is one undo step with the height it grew to, and an edit
   * that changed nothing records nothing. Esc keeps the box selected, Tab moves to the next object.
   */
  end(how: EndHow): void {
    const e = this.#editing.peek();
    if (!e) return;
    this.#drop();
    const app = this.#app;
    const sheet = app.session.workbook.peek().findSheet(e.sheet);
    const object = sheet ? findObject(sheet.objects, e.name) : undefined;
    if (!sheet || object?.kind !== 'textBox') return;
    const box = e.editor.box;
    const commands: EditCommand[] = [];
    if (!sameTextBox(box, object.box)) commands.push(TextBoxEditCommands.set(sheet.name, object.name, box));
    const height = e.height.peek();
    if (height > object.frame.height) {
      const frames = new Map([[object.name, { ...object.frame, height }]]);
      commands.push(ObjectEditCommands.setFrames(sheet.name, frames, 'Edit Text'));
    }
    if (commands.length > 0) app.run(new CompositeEditCommand('Edit Text', commands), []);
    if (sheet !== app.sheet) return;
    if (how === 'escape' || how === 'command') app.objects.select([object.name]);
    else if (how === 'tab' || how === 'shiftTab') {
      app.objects.select([object.name]);
      app.objects.cycle(how === 'tab' ? 1 : -1);
    }
  }

  /** Stop editing without saving anything (the workbook it was in is gone). */
  #drop(): void {
    const e = this.#editing.peek();
    if (!e) return;
    e.stopAway();
    this.#editing.value = null;
  }

  /** Before a command runs: one that isn't about the text ends the edit, so it sees what was typed. */
  beforeCommand(id: string): void {
    if (!TEXT_EDITING_COMMANDS.has(id)) this.end('command');
  }

  // ── Formatting ──────────────────────────────────────────────────────────

  /**
   * The text box as the ribbon's font, size, colour and alignment controls see it: `base` with the
   * format at the caret (or shared by the selection, or by all the text of a selected box).
   */
  styleOf(base: CellStyle): CellStyle | null {
    const target = this.target.value;
    if (!target) return null;
    // Read, not peeked: double-clicking the selected box starts an edit without changing the target.
    const editor = this.editing.value?.editor ?? null;
    const format: RunFormat = editor
      ? textFormatOf(editor.state.value)
      : TextBoxEdits.commonFormat(target.box, wholeBox(target.box));
    const align = editor ? alignOf(editor.state.value) : target.box.paragraphs[0]!.align;
    return {
      ...base,
      font: {
        family: format.font ?? this.font.peek(),
        sizePoints: format.size ?? DEFAULT_RUN_SIZE,
        bold: !!format.bold,
        italic: !!format.italic,
        underline: !!format.underline,
        strikethrough: !!format.strikethrough,
        color: format.color ? Argb.fromHex(format.color) : Argb.black,
      },
      alignment: {
        ...base.alignment,
        horizontal: align,
        vertical: (editor?.box ?? target.box).verticalAlign,
      },
    };
  }

  /** Whether the paragraphs at the caret, or all of a selected box's, are bullet items. */
  get bullets(): boolean {
    const editor = this.editing.value?.editor ?? null;
    if (editor) return bulletsOf(editor.state.value);
    const target = this.target.value;
    return !!target && target.box.paragraphs.every((p) => p.bullet);
  }

  /**
   * A cell style change from the ribbon, given its text box meaning: the font keys it changes become a
   * run format, a horizontal alignment the paragraphs'. False when no text box is the target.
   */
  applyStyle(label: string, change: (s: CellStyle) => CellStyle, base: CellStyle): boolean {
    const before = this.styleOf(base);
    if (!before) return false;
    const after = change(before);
    const patch: { -readonly [K in keyof RunFormatPatch]: RunFormatPatch[K] } = {};
    const a = before.font;
    const b = after.font;
    if (b.bold !== a.bold) patch.bold = b.bold;
    if (b.italic !== a.italic) patch.italic = b.italic;
    if (b.underline !== a.underline) patch.underline = b.underline;
    if (b.strikethrough !== a.strikethrough) patch.strikethrough = b.strikethrough;
    if (b.family !== a.family) patch.font = b.family;
    if (b.sizePoints !== a.sizePoints) patch.size = b.sizePoints;
    if (b.color !== a.color) patch.color = b.color === Argb.black ? null : Argb.toHex(b.color).toLowerCase();
    const h = after.alignment.horizontal;
    const align = h !== before.alignment.horizontal ? (h === 'general' ? 'left' : h) : null;
    const v = after.alignment.vertical;
    const verticalAlign = v !== before.alignment.vertical ? v : null;
    const editor = this.editor;
    if (editor) {
      if (Object.keys(patch).length > 0) editor.setFormat(patch);
      if (align) editor.setAlign(align);
      if (verticalAlign) editor.setBoxStyle({ verticalAlign });
      return true;
    }
    this.change(label, (box) => {
      const all = wholeBox(box);
      let next = Object.keys(patch).length > 0 ? TextBoxEdits.setFormat(box, all, patch) : box;
      if (align) next = TextBoxEdits.setAlign(next, all, align);
      return verticalAlign ? TextBoxEdits.setBoxStyle(next, { verticalAlign }) : next;
    });
    return true;
  }

  /** Bullets (⌘⇧8): on the paragraphs at the caret, or all of a selected box's. */
  toggleBullets(): void {
    const editor = this.editor;
    if (editor) editor.toggleBullets();
    else this.change('Bullets', (box) => TextBoxEdits.toggleBullets(box, wholeBox(box)));
  }

  /**
   * Change the selected (not edited) text box: one undo step, growing the box when its text needs
   * more room (PRD §8.22). Nothing is recorded when nothing changed.
   */
  change(label: string, edit: (box: TextBox) => TextBox): void {
    const target = this.target.peek();
    if (!target || this.editor) return;
    const box = edit(target.box);
    if (box === target.box || sameTextBox(box, target.box)) return;
    const app = this.#app;
    const commands: EditCommand[] = [TextBoxEditCommands.set(app.sheetName, target.name, box, label)];
    const needed = measureTextBox(box, target.frame.width, textBoxClass(box));
    if (needed > target.frame.height) {
      const frames = new Map([[target.name, { ...target.frame, height: needed }]]);
      commands.push(ObjectEditCommands.setFrames(app.sheetName, frames, label));
    }
    app.run(commands.length === 1 ? commands[0]! : new CompositeEditCommand(label, commands), []);
    app.objects.focus();
  }
}
