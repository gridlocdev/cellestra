import { computed, effect, signal, type ReadonlySignal } from '@preact/signals';
import {
  ChartDataResolver,
  CompositeEditCommand,
  copyObject,
  findObject,
  frameAt,
  nextObjectName,
  objectNameBase,
  ObjectEditCommands,
  objectRect,
  plainText,
  SheetDimensions,
  type ChartObject,
  type EditCommand,
  type ObjectFrame,
  type ObjectOrder,
  type ResolvedChart,
  type SheetObject,
} from '@cellestra/core';
import {
  after,
  CHART_TYPE_LABELS,
  chartPng,
  nextFrame,
  textBoxLabel,
  type SelectionState,
} from '@cellestra/ui';
import { BASE_GRID_ZOOM, type AppController } from './controller.ts';

/** How long arrow-key nudges keep merging into one undo step, in ms (PRD §8.21). */
const NUDGE_MERGE_MS = 1000;

/** Where the objects on the clipboard came from, and copies of them. */
interface ObjectClipboard {
  readonly sheet: string;
  readonly objects: readonly SheetObject[];
  /** What went on the system clipboard as text: Paste uses the objects while it still holds this. */
  readonly text: string;
  /** How many times they have been pasted, so each paste lands a step further on. */
  pastes: number;
}

const KEPT_KIND: Record<string, string> = {
  picture: 'Picture',
  shape: 'Shape',
  'text box': 'Text box',
  chart: 'Chart Cellestra can’t show',
  object: 'Object',
};

const sameSelection = (a: SelectionState | null, b: SelectionState): boolean =>
  a !== null &&
  a.row === b.row &&
  a.column === b.column &&
  a.ranges.length === b.ranges.length &&
  a.ranges.every((r, i) => {
    const o = b.ranges[i]!;
    return r.top === o.top && r.left === o.left && r.bottom === o.bottom && r.right === o.right;
  });

/**
 * The objects on the active sheet as the app works with them (PRD §8.21): which are selected, and
 * the edits, clipboard and announcements for them. The selection belongs to the sheet it was made
 * on and holds while the cell selection stays where it was: moving the cells' selection, or
 * switching sheets, returns to the cells.
 */
export class SheetObjects {
  readonly #app: AppController;
  readonly #picked = signal<{ sheet: string; names: readonly string[]; cells: SelectionState | null }>({
    sheet: '',
    names: [],
    cells: null,
  });
  #clipboard: ObjectClipboard | null = null;
  #nudge: { command: EditCommand; at: number; names: string } | null = null;
  readonly #resolved = new WeakMap<object, { version: number; chart: ResolvedChart | null }>();
  /** What the screen reader says after the latest object change. */
  readonly announcement = signal('');

  constructor(app: AppController) {
    this.#app = app;
    // Once the cells move away from where the objects were picked (a command, the Name Box), the pick
    // is over: coming back to those cells later doesn't select the objects again.
    effect(() => {
      const picked = this.#picked.value;
      const cells = app.selection.state.value;
      if (picked.names.length > 0 && !sameSelection(picked.cells, cells))
        this.#picked.value = { sheet: '', names: [], cells: null };
    });
  }

  /** The active sheet's objects, back to front. */
  readonly objects: ReadonlySignal<readonly SheetObject[]> = computed(() => {
    void this.#app.session.version.value;
    return this.#app.session.activeSheet.value.objects;
  });

  /** The selected objects' names as the sheet spells them; empty while the cells are selected. */
  readonly selected: ReadonlySignal<readonly string[]> = computed(() => {
    const picked = this.#picked.value;
    const sheet = this.#app.session.activeSheet.value;
    if (picked.names.length === 0 || picked.sheet !== sheet.name) return [];
    if (!sameSelection(picked.cells, this.#app.selection.state.value)) return [];
    const objects = this.objects.value;
    return picked.names.flatMap((n) => {
      const o = findObject(objects, n);
      return o ? [o.name] : [];
    });
  });

  readonly any: ReadonlySignal<boolean> = computed(() => this.selected.value.length > 0);

  get #sheet(): string {
    return this.#app.session.activeSheet.peek().name;
  }

  /** Select these objects, focus the last one and say so. */
  select(names: readonly string[]): void {
    const objects = this.objects.peek();
    const found = names.flatMap((n) => {
      const o = findObject(objects, n);
      return o ? [o] : [];
    });
    if (found.length === 0) {
      this.clear();
      return;
    }
    this.#picked.value = {
      sheet: this.#sheet,
      names: found.map((o) => o.name),
      cells: this.#app.selection.state.peek(),
    };
    const last = found[found.length - 1]!;
    this.announcement.value =
      found.length === 1 ? `${this.describe(last)}, selected` : `${found.length} objects selected`;
    this.focus();
  }

  toggle(name: string): void {
    const now = this.selected.peek();
    const on = now.some((n) => n.toLowerCase() === name.toLowerCase());
    const next = on ? now.filter((n) => n.toLowerCase() !== name.toLowerCase()) : [...now, name];
    if (next.length === 0) this.clear();
    else this.select(next);
  }

  /** Back to the cell selection, the grid focused. */
  clear(): void {
    if (this.#picked.peek().names.length > 0) this.#picked.value = { sheet: '', names: [], cells: null };
    this.#app.grid.current?.focus();
  }

  /**
   * Put the keyboard on the last selected object, once it is drawn, unless focus has gone somewhere
   * else meanwhile (a ⌘K pressed right after ⌘] keeps the command menu).
   */
  focus(): void {
    const name = this.selected.peek().at(-1);
    if (name === undefined) return;
    const element = () =>
      [...document.querySelectorAll<HTMLElement>('.cs-object')].find((e) => e.dataset['object'] === name);
    // From an object (a text box whose edit just ended) take the keyboard now, so a key pressed
    // before the next frame reaches the object, not the page.
    const from = document.activeElement;
    const now = from?.closest('.cs-object') ? element() : undefined;
    if (now && !this.#app.textBoxes.editing.peek()) {
      now.focus({ preventScroll: true });
      return;
    }
    const was = document.activeElement;
    nextFrame(() => {
      const now = document.activeElement;
      if (now !== was && now !== document.body && !now?.closest('.cs-grid')) return;
      // A text box's text being typed in keeps the keyboard.
      if (this.#app.textBoxes.editing.peek()) return;
      element()?.focus({ preventScroll: true });
    });
  }

  /** Tab and Shift+Tab: the next object back to front, wrapping. */
  cycle(step: 1 | -1): void {
    const objects = this.objects.peek();
    if (objects.length === 0) return;
    const current = this.selected.peek().at(-1);
    const at = current === undefined ? -1 : objects.findIndex((o) => o.name === current);
    const next = objects[(at + step + objects.length) % objects.length]!;
    this.#app.grid.current?.revealCell(next.frame.row, next.frame.column);
    this.select([next.name]);
  }

  /** Select Objects: the first object on the sheet. */
  selectFirst(): boolean {
    const first = this.objects.peek()[0];
    if (!first) {
      this.#app.info('This sheet has no objects.');
      return false;
    }
    this.#app.grid.current?.revealCell(first.frame.row, first.frame.column);
    this.select([first.name]);
    return true;
  }

  /** ⌘A with objects selected: all of them. */
  selectAll(): void {
    this.select(this.objects.peek().map((o) => o.name));
  }

  /** The Name Box: an object's name selects it. False when there is no such object. */
  selectByName(name: string): boolean {
    const o = findObject(this.objects.peek(), name.trim());
    if (!o) return false;
    this.#app.grid.current?.revealCell(o.frame.row, o.frame.column);
    this.select([o.name]);
    return true;
  }

  describe(object: SheetObject): string {
    if (object.kind === 'chart') {
      const type = CHART_TYPE_LABELS.find(([t]) => t === object.chart.type)?.[1] ?? 'Chart';
      const title = object.chart.title.trim() || object.name;
      return `Chart: ${title}, ${type.toLowerCase()} chart`;
    }
    if (object.kind === 'textBox') return textBoxLabel(object.box, object.name);
    return `${KEPT_KIND[object.kept] ?? 'Object'}: ${object.name}`;
  }

  /** A chart's data, resolved once per workbook version. */
  chart(object: ChartObject): ResolvedChart | null {
    const version = this.#app.session.version.peek();
    const hit = this.#resolved.get(object.chart);
    if (hit && hit.version === version) return hit.chart;
    const chart = ChartDataResolver.resolve(this.#app.session.workbook.peek(), object.chart);
    this.#resolved.set(object.chart, { version, chart });
    return chart;
  }

  // ── Edits ────────────────────────────────────────────────────────────────

  setFrames(frames: ReadonlyMap<string, ObjectFrame>, label: 'Move Object' | 'Resize Object'): void {
    this.#nudge = null;
    this.#app.run(ObjectEditCommands.setFrames(this.#sheet, frames, label), []);
    this.#sayWhere([...frames.keys()], label === 'Move Object' ? 'moved' : 'resized');
  }

  /**
   * An arrow key: the selected objects move by (`dx`, `dy`) px. Presses within a second of the last
   * one replace it, so a run of presses is one undo step.
   */
  nudge(dx: number, dy: number): void {
    const names = this.selected.peek();
    if (names.length === 0) return;
    const s = this.#app.session;
    const key = names.join('\n');
    const merging =
      this.#nudge !== null &&
      this.#nudge.names === key &&
      performance.now() - this.#nudge.at < NUDGE_MERGE_MS &&
      s.isLastEdit(this.#nudge.command);
    const sheet = this.#app.sheet;
    const frames = new Map<string, ObjectFrame>();
    for (const name of names) {
      const o = findObject(sheet.objects, name)!;
      const r = objectRect(sheet, o.frame);
      frames.set(
        o.name,
        frameAt(sheet, { ...r, left: Math.max(0, r.left + dx), top: Math.max(0, r.top + dy) }),
      );
    }
    if (merging) s.undo();
    const command = ObjectEditCommands.setFrames(this.#sheet, frames, 'Move Object');
    this.#app.run(command, []);
    this.#nudge = { command, at: performance.now(), names: key };
    this.select(names);
    this.#sayWhere(names, 'moved');
  }

  remove(): void {
    const names = this.selected.peek();
    if (names.length === 0) return;
    this.#app.run(ObjectEditCommands.remove(this.#sheet, names), []);
    this.announcement.value = names.length === 1 ? `${names[0]} deleted` : `${names.length} objects deleted`;
    this.clear();
  }

  duplicate(): void {
    const names = this.selected.peek();
    if (names.length === 0) return;
    const { command, names: copies } = ObjectEditCommands.duplicate(
      this.#app.session.workbook.peek(),
      this.#sheet,
      names,
    );
    this.#app.run(command, []);
    this.select(copies);
  }

  reorder(order: ObjectOrder): void {
    const names = this.selected.peek();
    if (names.length === 0) return;
    this.#app.run(ObjectEditCommands.reorder(this.#sheet, names, order), []);
    this.focus();
  }

  // ── Clipboard ────────────────────────────────────────────────────────────

  /**
   * Copy (or cut) the selected objects: Cellestra keeps them, and the system clipboard gets them for
   * other apps as text (a text box's text, any other object's name) plus a PNG of the first chart.
   */
  copy(cut: boolean, data?: DataTransfer | null): void {
    const sheet = this.#app.sheet;
    const objects = this.selected.peek().map((n) => findObject(sheet.objects, n)!);
    if (objects.length === 0) return;
    const text = objects.map((o) => (o.kind === 'textBox' && plainText(o.box).trim()) || o.name).join('\n');
    this.#clipboard = { sheet: sheet.name, objects, text, pastes: 0 };
    if (data) data.setData('text/plain', text);
    // The picture replaces the event's text a moment later, with the text again beside it.
    const chart = objects.find((o): o is ChartObject => o.kind === 'chart');
    const pictured = chart !== undefined && this.#writeChart(text, chart, data != null);
    if (!data && !pictured)
      void navigator.clipboard
        ?.writeText(text)
        .catch((e: unknown) => console.warn('Could not put the objects on the clipboard', e));
    if (cut) this.remove();
  }

  /**
   * Put `text` and a PNG of `chart` on the system clipboard, where the browser can hold an image
   * there (Chromium, Safari, Firefox 127 on); false where it can't, so the caller writes the text.
   * `inEvent`: a copy event is still writing its own text.
   */
  #writeChart(text: string, chart: ChartObject, inEvent: boolean): boolean {
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (typeof ClipboardItem === 'undefined' || typeof clipboard?.write !== 'function') return false;
    if (typeof ClipboardItem.supports === 'function' && !ClipboardItem.supports('image/png')) return false;
    const { width, height } = objectRect(this.#app.sheet, chart.frame);
    // As big as it looks at 100% zoom, as sharp as the screen.
    const png = chartPng(this.chart(chart), width, height, BASE_GRID_ZOOM * window.devicePixelRatio);
    const item = new ClipboardItem({
      'text/plain': new Blob([text], { type: 'text/plain' }),
      'image/png': png,
    });
    const write = () =>
      void clipboard
        .write([item])
        .catch((e: unknown) => console.warn('Could not put the chart on the clipboard as a picture', e));
    // Safari gives up on a write when the clipboard changes under it, as it does when the event ends.
    if (inEvent) after(0, write);
    else write();
    return true;
  }

  /** Whether Paste should paste objects: ours are on the clipboard and the system one still says so. */
  canPaste(text: string | null): boolean {
    const own = this.#clipboard;
    return own !== null && (text === null || text.replace(/\r\n?/g, '\n').trim() === own.text);
  }

  /**
   * Paste the objects: 16 px right and down of the copied ones while they are still on this sheet,
   * else at the top-left of the visible grid. Each gets a fresh name; a chart keeps its references.
   */
  paste(): void {
    const own = this.#clipboard;
    if (!own) return;
    const sheet = this.#app.sheet;
    const here = own.sheet.toLowerCase() === sheet.name.toLowerCase();
    const stillHere = here && own.objects.some((o) => findObject(sheet.objects, o.name));
    own.pastes++;
    const rects = own.objects.map((o) => objectRect(sheet, o.frame));
    const left = Math.min(...rects.map((r) => r.left));
    const top = Math.min(...rects.map((r) => r.top));
    let dx: number;
    let dy: number;
    if (stillHere) {
      dx = dy = 16 * own.pastes;
    } else {
      const at = this.#app.grid.current?.topLeft() ?? { row: 0, column: 0 };
      const origin = objectRect(sheet, { row: at.row, column: at.column, x: 0, y: 0, width: 1, height: 1 });
      dx = origin.left - left + 16 * (own.pastes - 1);
      dy = origin.top - top + 16 * (own.pastes - 1);
    }
    const taken = [...sheet.objects];
    const commands: EditCommand[] = [];
    const names: string[] = [];
    own.objects.forEach((o, i) => {
      const r = rects[i]!;
      const frame = frameAt(sheet, { ...r, left: Math.max(0, r.left + dx), top: Math.max(0, r.top + dy) });
      const name = findObject(taken, o.name) ? nextObjectName(taken, objectNameBase(o)) : o.name;
      const copy = copyObject(o, name, frame);
      taken.push(copy);
      names.push(name);
      commands.push(ObjectEditCommands.add(sheet.name, copy, 'Paste'));
    });
    this.#app.run(commands.length === 1 ? commands[0]! : new CompositeEditCommand('Paste', commands), []);
    this.select(names);
  }

  #sayWhere(names: readonly string[], verb: 'moved' | 'resized'): void {
    const o = names.length === 1 ? findObject(this.#app.sheet.objects, names[0]!) : undefined;
    if (!o) {
      this.announcement.value = `${names.length} objects ${verb}`;
      return;
    }
    const cell = `${SheetDimensions.columnToLetters(o.frame.column)}${o.frame.row + 1}`;
    this.announcement.value = `${o.name} ${verb}: at ${cell}, ${Math.round(o.frame.width)} by ${Math.round(o.frame.height)}`;
  }
}
