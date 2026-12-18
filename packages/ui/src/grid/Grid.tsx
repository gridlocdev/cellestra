import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { effect, signal, type ReadonlySignal } from '@preact/signals';
import {
  Defaults,
  type CellStyle,
  type CellValue,
  type ObjectFrame,
  type StylePool,
  type Worksheet,
} from '@cellestra/core';
import { chromeButtons, hitChrome, TOUCH_REACH, type ChromeButton } from './chrome.ts';
import { fillDownTarget, fillTarget } from './formulaEdit.ts';
import {
  InlineEdit,
  type CellAt,
  type CommitResult,
  type FormulaAssist as Assist,
  type InlineEditDeps,
} from './inlineEdit.ts';
import {
  checkboxRect,
  fillHandleRect,
  touchHandles,
  renderGrid,
  MARQUEE_DASH,
  type DisplayText,
  type GridOverlay,
} from './render.ts';
import { CELL_PAD_X, CELL_PAD_Y } from './cellText.ts';
import { canvasRowMeasure, ContentHeights } from './rowHeights.ts';
import { startsComposition } from './keys.ts';
import { contentEnd, sheetLayout, type SheetLayout } from './sheetLayout.ts';
import { firstVisible, gridKeyAction, growOverMerges, stepFrom } from './navigation.ts';
import { insertLineBreak } from '../components/lineBreak.ts';
import { ClickCounter } from './clickCounter.ts';
import { anchorScroll, type Finger, Pinch } from './pinch.ts';
import { Viewport, HEADER_HEIGHT, HEADER_WIDTH, type Rect } from './viewport.ts';
import type { GridPalette } from './palette.ts';
import { MAX_COLUMN, MAX_ROW, rangeOf, type GridRange, type Selection } from '../session/selection.ts';
import { after, every } from '../schedule.ts';
import { coarse, LongPress, movedTooFar, PLAIN_FIELD } from '../components/touch.ts';
import { ObjectLayer, type ObjectLayerHost } from '../objects/ObjectLayer.tsx';

/** What the grid needs from the document. The grid never edits the model itself. */
export interface GridHost {
  readonly sheet: ReadonlySignal<Worksheet>;
  readonly styles: StylePool;
  /** Bumped on every model change; the grid redraws when it moves. */
  readonly version: ReadonlySignal<number>;
  /**
   * The cells of `sheet` changed since `version` (edited, recalculated, or in a row or column an
   * edit restyled, resized or merged), or null when that is unknown. Lets the grid re-measure row
   * heights for just those cells.
   */
  cellsChangedSince?(sheet: string, version: number): readonly { row: number; column: number }[] | null;
  display(value: CellValue, style: CellStyle): DisplayText;
  /**
   * The style a cell shows once its conditional formats are applied (`style` when none holds).
   * Only called for styles that carry conditional maps.
   */
  conditionalStyle?(style: CellStyle, row: number, column: number): CellStyle;
  /** What the inline editor starts with (`=SUM(A1:A3)` for formulas, the raw input otherwise). */
  editText(row: number, column: number): string;
  /** The sheets a 3D range from `first` to `last` spans, in tab order; null when either is missing. */
  sheetsBetween?(first: string, last: string): readonly string[] | null;
  /**
   * The inline editor's text as it is typed (so the formula bar can mirror it), and null once
   * the edit ends.
   */
  draft?(text: string | null): void;
  /**
   * Return false to reject the entry (validation): the editor stays open with its text selected. Return
   * `{ caret }` to reject it with the caret put where the problem is (a formula that can't be read).
   */
  commit(row: number, column: number, text: string): CommitResult;
  clearSelection(): void;
  /** Edge navigation (⌘-arrow): the cell to jump to. */
  edge(row: number, column: number, rowStep: number, columnStep: number): { row: number; column: number };
  /** Key not handled by the grid (shortcuts) → command catalog. Return true when handled. */
  shortcut(e: KeyboardEvent, inText: boolean): boolean;
  /** Column/row resize from the header borders. */
  resizeColumn(column: number, width: number): void;
  resizeRow(row: number, height: number): void;
  /** A filter chevron or validation arrow was clicked; `anchor` is its rect in client px. */
  chrome?(button: ChromeButton, anchor: { x: number; y: number; w: number; h: number }): void;
  /** ⌘/Ctrl-click on a cell with a hyperlink. Return true when it opened something. */
  openLink?(row: number, column: number): boolean;
  /** Whether a cell has a hyperlink (the pointer cursor while ⌘/Ctrl is held). */
  hasLink?(row: number, column: number): boolean;
  /**
   * Tick or clear checkboxes: the one at `at` (a click on its box), or every checkbox in the
   * selection (Space). Return false when there was none, so the key does what it otherwise would.
   */
  toggleCheckboxes?(at?: { row: number; column: number }): boolean;
  /** A fill-handle drag or double-click: copy `source` across `target`, then select the target. */
  fill?(source: GridRange, target: GridRange): void;
  /** The copy/cut source to outline with marching ants, until paste, Escape, or an edit. */
  readonly marquee?: ReadonlySignal<{ sheet: string; range: GridRange; cut: boolean } | null>;
  /** Escape or a new edit: drop the marquee (and with it a pending cut). */
  clearMarquee?(): void;
  /** A style shown over the selection without applying it (hovering a font size or colour). */
  readonly stylePreview?: ReadonlySignal<((style: CellStyle) => CellStyle) | null>;
  /** Double-click on a column header's right edge: fit the column to its content. */
  autofitColumn?(column: number): void;
  /** Right-click (or Ctrl-click on macOS); the selection already covers what was clicked. */
  contextMenu?(zone: 'cell' | 'columnHeader' | 'rowHeader', at: { x: number; y: number }): void;
  /** The hover tooltip for a cell (an error's reason, a link's hint), or null. */
  hoverTip?(row: number, column: number): string | null;
  /** Two fingers pinching the grid: scale the zoom by `factor`. */
  zoomBy?(factor: number): void;
}

export interface GridProps {
  readonly host: GridHost;
  readonly selection: Selection;
  readonly zoom: ReadonlySignal<number>;
  readonly palette: ReadonlySignal<GridPalette>;
  /** The row and column headers' colours, when they differ from the cells' (see `RenderInput`). */
  readonly headerPalette?: ReadonlySignal<GridPalette>;
  readonly showFormulas?: ReadonlySignal<boolean>;
  /** Imperative handle: the formula bar asks the grid to start / end editing. */
  readonly controller?: { current: GridController | null };
  /** The sheet's objects (PRD §8.21), drawn over the cells. */
  readonly objects?: ObjectLayerHost;
}

export interface GridController {
  focus(): void;
  beginEdit(initial?: string): void;
  isEditing(): boolean;
  /** Scroll the active cell into view (after a jump the grid didn't make: Find, Go To). */
  revealActive(): void;
  /**
   * Commit the open inline edit, if any, before something else changes the sheet or document.
   * False when the value was refused (a stop validation rule) and the editor stays open.
   */
  commitEdit(): boolean;
  /** Close the open inline edit, if any, leaving the cell as it was (Escape, or ✕ on a touch screen). */
  cancelEdit(): void;
  /** Open the active cell's list, as clicking its chip's chevron does. False when it has none. */
  openList(): boolean;
  /** The top-left cell showing in the scrolling pane (where pasted objects go). */
  topLeft(): { row: number; column: number };
  /** The scrolling pane's visible size in sheet px at 100% zoom (how big a new object can be and still show). */
  paneSize(): { width: number; height: number };
  /** Scroll so a cell shows (an object's anchor, when Tab moves to it). */
  revealCell(row: number, column: number): void;
  /** Scroll so an object's whole frame shows, or its top-left corner when it is bigger than the grid. */
  revealFrame(frame: ObjectFrame): void;
}

const MIN_COLUMN_WIDTH = 16;
const MIN_ROW_HEIGHT = 8;
/** Must match `.cs-grid-editor` in styles.css. */
const EDITOR_BORDER = 2;

const EDITOR_LINE_HEIGHT = 1.2;
const RESIZE_GRAB = 4;
/** How long after an object is revealed a change in the grid's size reveals it again (a panel opening). */
const REVEAL_SETTLE_MS = 600;
/** How near a finger must land to a touch handle to grab it, in px: the nearest one wins. */
const TOUCH_GRAB = 22;
/** How near a finger must land to a header's border to resize it. */
const TOUCH_RESIZE_GRAB = 12;
/** Extra px around the 7px fill handle that still grabs it. */
const HANDLE_GRAB = 3;
/** How long the pointer rests on a cell before its tooltip shows. */
const TIP_DELAY_MS = 450;
const MARQUEE_STEP_MS = 90;

/** How far down the page an element is laid out, leaving out transforms (the app's shift to follow the keyboard). */
function layoutTop(el: HTMLElement): number {
  let top = 0;
  for (let at: Element | null = el; at instanceof HTMLElement; at = at.offsetParent) top += at.offsetTop;
  return top;
}

/** Whether the system asks for reduced motion (Settings › Accessibility › Display). */
const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function Grid({
  host,
  selection,
  zoom,
  palette,
  headerPalette,
  showFormulas,
  controller,
  objects,
}: GridProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  /** The line shown while dragging a column/row edge; the size is committed once, on release. */
  const guideRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [editing, setEditing] = useState<CellAt | null>(null);
  const state = useRef({
    scrollX: 0,
    scrollY: 0,
    viewport: null as Viewport | null,
    /** The axes are rebuilt only when row/column layout moves (`layoutStamp`) or the sheet changes. */
    axesStamp: -1,
    axesSheet: null as Worksheet | null,
    axes: null as SheetLayout | null,
    /** The scroll extent for `usedVersion`. */
    usedVersion: -1,
    used: null as { bottom: number; right: number } | null,
    drag: null as null | Drag,
    /** A finger down on a touch handle or a header border: the drag it starts once it moves. */
    grab: null as null | Drag,
    chrome: [] as ChromeButton[],
    /** Rows their content makes taller, for `contentVersion`. */
    content: new Map<number, number>(),
    /** What `content` is kept up to date by, edit by edit. */
    heights: null as ContentHeights | null,
    contentVersion: -1,
    contentStamp: -1,
    /** A fill-handle drag's target, outlined while dragging. */
    fill: null as GridRange | null,
    /** Marching-ants dash offset. */
    phase: 0,
    /** The last pointer position over the grid (for the cursor when ⌘ goes down or up). */
    pointer: null as { x: number; y: number } | null,
    /** Cancels the hover tip waiting to show. */
    cancelTip: null as (() => void) | null,
    tipCell: null as { row: number; column: number } | null,
    /** The last Page Down / Page Up: its size, and the selection and scroll it left, so the next one can reuse it. */
    lastPage: null as { size: number; at: unknown; scrollY: number } | null,
  });
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  /** The frame's geometry, for the object layer. */
  const [view] = useState(() => signal<Viewport | null>(null));
  /** The formula aids under the editor: function names matching what is typed, or the argument hint. */
  const [assist, setAssist] = useState<Assist | null>(null);
  const clickCounter = useRef<ClickCounter | null>(null);
  // A finger's press waits for the lift: a drag scrolls, and only a still tap selects (PRD §6.9).
  const tap = useRef<{ id: number; x: number; y: number } | null>(null);
  const longPress = useRef<LongPress | null>(null);
  // The functions the edit calls are declared below; it only calls them from handlers.
  const editDeps: InlineEditDeps = {
    host: {
      get sheet() {
        return host.sheet.value;
      },
      editText: (row, column) => host.editText(row, column),
      commit: (row, column, text) => host.commit(row, column, text),
      draft: (text) => host.draft?.(text),
      sheetsBetween: (first, last) => host.sheetsBetween?.(first, last) ?? null,
    },
    get editor() {
      return editorRef.current;
    },
    view: {
      editingChanged: setEditing,
      assistChanged: setAssist,
      refit: () => refitEditor(),
      redraw: () => draw(),
      reveal: (row, column) => reveal(row, column),
    },
  };
  const editRef = useRef<InlineEdit | null>(null);
  const edit = (editRef.current ??= new InlineEdit(editDeps));
  edit.connect(editDeps);

  // --- layout -----------------------------------------------------------------------------------
  useLayoutEffect(() => {
    const el = rootRef.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The grid got shorter while a cell is typed into (the on-screen keyboard came up): the cell scrolls back into
  // what still shows, and the editor with it, or the text would be typed out of sight (PRD §6.9).
  // When its top edge moved down (the formula keys came in under the formula bar), it scrolls by as much, so the
  // rows stay where they were on screen instead of jumping down. When the keys go, it scrolls back by what it
  // scrolled for them, so the rows stay put again and the first row isn't left hidden under the formula bar.
  const lastHeight = useRef(0);
  const lastTop = useRef(0);
  const shiftedForKeys = useRef(0);
  useLayoutEffect(() => {
    const shrank = size.h < lastHeight.current;
    const top = layoutTop(rootRef.current!);
    const moved = top - lastTop.current;
    lastHeight.current = size.h;
    lastTop.current = top;
    if (moved < 0 && shiftedForKeys.current > 0 && size.w > 0) {
      const back = Math.min(shiftedForKeys.current, -moved / zoom.value);
      shiftedForKeys.current -= back;
      state.current.scrollY = Math.max(0, state.current.scrollY - back);
      scrollerRef.current!.scrollTop = state.current.scrollY * zoom.value;
      state.current.viewport = viewport();
      draw();
      if (edit.at) placeEditor(state.current.viewport);
      return;
    }
    const at = edit.at;
    if (!shrank || !at || size.w === 0) return;
    if (moved > 0) {
      shiftedForKeys.current += moved / zoom.value;
      state.current.scrollY += moved / zoom.value;
      scrollerRef.current!.scrollTop = state.current.scrollY * zoom.value;
    }
    state.current.viewport = viewport();
    if (moved > 0) draw();
    reveal(at.row, at.column);
    placeEditor(state.current.viewport);
  }, [size.h]);

  // An object scrolls into view against the grid's size, which a chart panel opening beside it may not have
  // changed yet (PRD §6.9). For a moment after, a new size reveals it again, so it ends up clear of the panel.
  const pendingFrame = useRef<{ readonly frame: ObjectFrame; readonly stop: () => void } | null>(null);
  const revealWhole = (frame: ObjectFrame) => {
    const v = currentViewport();
    const right = v.columns.indexAt(v.columns.offset(frame.column) + frame.x + frame.width - 1);
    const bottom = v.rows.indexAt(v.rows.offset(frame.row) + frame.y + frame.height - 1);
    reveal(bottom, right);
    reveal(frame.row, frame.column);
  };
  useLayoutEffect(() => {
    const pending = pendingFrame.current;
    if (pending && size.w > 0) revealWhole(pending.frame);
  }, [size.w, size.h]);

  const measureCtx = useRef<CanvasRenderingContext2D | null>(null);

  /** Recompute the rows content makes taller; true when that changed. */
  const refreshContentHeights = (sheet: Worksheet, version: number): boolean => {
    const s = state.current;
    const sameSheet = s.heights?.sheet === sheet;
    const sameLayout = s.contentStamp === sheet.layoutStamp;
    if (sameSheet && sameLayout && s.contentVersion === version) return false;
    const since = s.contentVersion;
    s.contentVersion = version;
    s.contentStamp = sheet.layoutStamp;
    // Same sheet: re-measure only the cells edited or recalculated since, and those in the rows and
    // columns an edit restyled, resized or merged. A layout change with no new version came from
    // outside the edits the session logs, so it measures everything again.
    const followed = sameSheet && (sameLayout || version !== since);
    const changed = followed ? host.cellsChangedSince?.(sheet.name, since) : null;
    if (changed && s.heights) return s.heights.update(changed);
    measureCtx.current ??= document.createElement('canvas').getContext('2d');
    s.heights = new ContentHeights(
      sheet,
      host.styles,
      canvasRowMeasure(sheet, (value, style) => host.display(value, style).text, measureCtx.current),
    );
    const prev = s.content;
    const next = s.heights.rows;
    s.content = next;
    if (prev.size !== next.size) return true;
    for (const [k, h] of next) if (prev.get(k) !== h) return true;
    return false;
  };

  /**
   * The viewport as last drawn, or a fresh one when the grid has been resized since and not drawn yet: a chart
   * panel opening beside it narrows it a frame before the next draw, and a reveal measured against the old
   * width would leave the chart under the panel (PRD §6.9).
   */
  const currentViewport = (): Viewport => {
    const v = state.current.viewport;
    return v && v.width === size.w && v.height === size.h ? v : viewport();
  };

  const viewport = (): Viewport => {
    const s = state.current;
    const version = host.version.value;
    const sheet = host.sheet.value;
    const grew = refreshContentHeights(sheet, version);
    if (grew || !s.axes || s.axesStamp !== sheet.layoutStamp || s.axesSheet !== sheet) {
      s.axes = sheetLayout(sheet, s.content);
      s.axesStamp = sheet.layoutStamp;
      s.axesSheet = sheet;
      s.usedVersion = -1;
    }
    if (s.usedVersion !== version) {
      s.used = contentEnd(sheet, s.axes);
      s.usedVersion = version;
    }
    return new Viewport({
      columns: s.axes.columns,
      rows: s.axes.rows,
      frozenColumns: sheet.frozenColumns,
      frozenRows: sheet.frozenRows,
      scrollX: s.scrollX,
      scrollY: s.scrollY,
      zoom: zoom.value,
      width: size.w,
      height: size.h,
    });
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas || size.w === 0) return;
    const dpr = globalThis.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size.w * dpr) || canvas.height !== Math.round(size.h * dpr)) {
      canvas.width = Math.round(size.w * dpr);
      canvas.height = Math.round(size.h * dpr);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const v = viewport();
    state.current.viewport = v;
    view.value = v;
    const sel = selection.state.value;
    // While objects are selected the cell selection dims (PRD §8.21).
    const objectsSelected = (objects?.selected.value.length ?? 0) > 0;
    const chrome = chromeButtons(host.sheet.value, v);
    state.current.chrome = chrome;
    const s = state.current;
    const marquee = host.marquee?.value;
    const preview = host.stylePreview?.value;
    const overlay: GridOverlay = {
      fill: s.fill,
      references: edit.references,
      point: edit.point?.range ?? null,
      marquee:
        marquee && marquee.sheet === host.sheet.value.name
          ? { range: marquee.range, cut: marquee.cut, phase: s.phase }
          : null,
      stylePreview: preview ? { ranges: sel.ranges, transform: preview } : null,
    };
    renderGrid({
      overlay,
      chrome,
      ctx,
      viewport: v,
      sheet: host.sheet.value,
      styles: host.styles,
      palette: palette.value,
      headerPalette: headerPalette?.value,
      selection: sel,
      display: (val, style) => host.display(val, style),
      conditional: host.conditionalStyle?.bind(host),
      editing,
      showFormulas: showFormulas?.value ?? false,
      touch: coarse.value,
      dimSelection: objectsSelected,
    });
    updateSpacer(v);
    placeEditor(v);
  };

  // Spacer: the native scroller's content is the used range plus room to keep scrolling, so the
  // scrollbar thumb stays useful instead of spanning a million empty rows (Calc/Excel behaviour).
  const updateSpacer = (v: Viewport) => {
    const spacer = spacerRef.current;
    if (!spacer) return;
    const used = state.current.used;
    const sel = selection.range.value;
    const z = v.zoom;
    const bottom = Math.max(used?.bottom ?? 0, sel.bottom) + 1;
    const right = Math.max(used?.right ?? 0, sel.right) + 1;
    const h = Math.min(
      v.rows.offset(bottom) * z + v.height * 2 + state.current.scrollY * z,
      v.rows.total * z,
    );
    const w = Math.min(
      v.columns.offset(right) * z + v.width * 2 + state.current.scrollX * z,
      v.columns.total * z,
    );
    spacer.style.height = `${h}px`;
    spacer.style.width = `${w}px`;
  };

  // Redraw on any signal the frame reads.
  useEffect(
    () => effect(() => draw()),
    [size, editing, host, selection, zoom, palette, headerPalette, showFormulas],
  );

  // The marquee's ants march while it is up, unless the system asks for reduced motion: then the
  // dashes stand still.
  useEffect(() => {
    const m = host.marquee;
    if (!m || reducedMotion()) return;
    let stopMarching: (() => void) | null = null;
    const stop = effect(() => {
      const on = m.value !== null;
      if (on && !stopMarching)
        stopMarching = every(MARQUEE_STEP_MS, () => {
          state.current.phase = (state.current.phase + 1) % (MARQUEE_DASH[0] + MARQUEE_DASH[1]);
          draw();
        });
      else if (!on && stopMarching) {
        stopMarching();
        stopMarching = null;
      }
    });
    return () => {
      stop();
      stopMarching?.();
    };
  }, [host, size, editing]);

  // --- scrolling ---------------------------------------------------------------------------------
  // The scroller's position in sheet px is the truth; a scroll event that only echoes a position we
  // set ourselves changes nothing (no flag to get stuck when the browser fires no event).
  /** Scroll by screen px: the wheel or a finger over an object, or an object dragged to the edge. */
  const scrollGridBy = (dx: number, dy: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollLeft += dx;
    el.scrollTop += dy;
  };

  const onScroll = () => {
    const el = scrollerRef.current!;
    const x = el.scrollLeft / zoom.value;
    const y = el.scrollTop / zoom.value;
    const s = state.current;
    if (Math.abs(x - s.scrollX) * zoom.value < 0.5 && Math.abs(y - s.scrollY) * zoom.value < 0.5) return;
    s.scrollX = x;
    s.scrollY = y;
    draw();
  };

  // Zoom keeps the same sheet position: the spacer was resized by the redraw, move the scroller to match.
  useEffect(
    () =>
      effect(() => {
        const z = zoom.value;
        const el = scrollerRef.current;
        if (!el) return;
        el.scrollLeft = state.current.scrollX * z;
        el.scrollTop = state.current.scrollY * z;
      }),
    [zoom],
  );

  /** Scroll so the cell shows; `axes` limits it to one direction (a whole-row selection's far end). */
  const reveal = (row: number, column: number, axes = { x: true, y: true }) => {
    const v = currentViewport();
    const x = axes.x ? v.scrollToReveal('x', column) : state.current.scrollX;
    const y = axes.y ? v.scrollToReveal('y', row) : state.current.scrollY;
    if (x !== state.current.scrollX || y !== state.current.scrollY) {
      state.current.scrollX = x;
      state.current.scrollY = y;
      const el = scrollerRef.current!;
      draw();
      el.scrollLeft = x * zoom.value;
      el.scrollTop = y * zoom.value;
    }
  };

  const openChrome = (button: ChromeButton) => {
    const r = canvasRef.current!.getBoundingClientRect();
    host.chrome?.(button, {
      x: r.left + button.rect.x,
      y: r.top + button.rect.y,
      w: button.rect.w,
      h: button.rect.h,
    });
  };

  // --- editing -----------------------------------------------------------------------------------
  const beginEdit = (initial?: string) => {
    const { row, column } = selection.active.value;
    // A tap before the edit and one after it are two taps, not a double tap (PRD §6.9).
    clickCounter.current?.reset();
    edit.begin({ row, column }, initial, () => {
      host.clearMarquee?.();
      hideTip();
      // Show and focus synchronously, inside the key event: the next keystrokes (and an IME
      // composition) must land in the editor, not the grid.
      reveal(row, column);
      placeEditor(currentViewport());
      editorRef.current!.focus();
    });
  };

  /** False when the host rejected the value (a stop validation rule); the editor stays open. */
  const endEdit = (
    commit: boolean,
    move: readonly [number, number] = [0, 0],
    refocus = true,
    cycle = true,
  ): boolean => {
    const result = edit.end(commit);
    if (result === 'refused') {
      const editor = editorRef.current!;
      const caret = edit.refusedCaret;
      if (refocus && caret === null) editor.select();
      else if (refocus) {
        editor.focus();
        editor.setSelectionRange(caret, caret);
      }
      return false;
    }
    if (result === 'none') return true;
    clickCounter.current?.reset();
    if (refocus) rootRef.current?.focus();
    if (move[0] || move[1]) moveActive(move[0], move[1], false, cycle);
    return true;
  };

  const placeEditor = (v: Viewport) => {
    const editor = editorRef.current;
    if (!editor) return;
    const editing = edit.at;
    if (!editing) {
      editor.style.display = 'none';
      return;
    }
    const r = host.sheet.value.selectionRangeAt(editing.row, editing.column);
    const rect = v.rangeRect(r.top, r.left, r.bottom, r.right);
    const style = host.styles.get(host.sheet.value.effectiveStyleId(editing.row, editing.column));
    const wraps = style.alignment.wrapText;
    // iOS zooms into a field whose text is under 16 px and doesn't zoom back out (PRD §6.9).
    const fontPx = Math.max(((style.font.sizePoints * 96) / 72) * v.zoom, coarse.peek() ? 16 : 0);
    // The box is exactly the cell, so the vertical padding is whatever room the line leaves
    // (none in a default 20px row), with the text near the bottom as the grid draws it.
    const room = Math.max(0, rect.h - 2 * EDITOR_BORDER - fontPx * EDITOR_LINE_HEIGHT);
    const padBottom = Math.min(room, CELL_PAD_Y * v.zoom);
    Object.assign(editor.style, {
      display: 'block',
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      // Exactly the cell: a textarea's default size (cols × rows) is wider and taller than one.
      width: `${rect.w}px`,
      height: `${rect.h}px`,
      // The 2px border sits inside the cell, so the side padding gives it back: the text then
      // starts, and wraps, exactly where the grid draws it.
      padding: `${room - padBottom}px ${Math.max(0, CELL_PAD_X * v.zoom - EDITOR_BORDER)}px ${padBottom}px`,
      font: `${style.font.italic ? 'italic ' : ''}${style.font.bold ? 'bold ' : ''}${fontPx}px "${style.font.family}", "Helvetica Neue", Arial, sans-serif`,
      // A wrapping cell wraps in the editor too, at the cell's width, as the grid will draw it.
      whiteSpace: wraps ? 'pre-wrap' : 'pre',
      overflowWrap: wraps ? 'anywhere' : 'normal',
    });
    fitEditor(rect, v, wraps);
  };

  /**
   * Grow the editor past its cell when the text needs it, as Calc does: to the right for a long
   * line (up to the grid's right edge) and down for extra lines. Never smaller than the cell.
   * Wrapping text keeps the cell's width and only grows down.
   */
  const fitEditor = (cell: Rect, v: Viewport, wraps: boolean) => {
    const editor = editorRef.current!;
    const wider = editor.scrollWidth - editor.clientWidth;
    if (wider > 0 && !wraps) {
      const room = Math.max(cell.w, v.width - cell.x - 2);
      editor.style.width = `${Math.min(room, cell.w + wider + 2 * CELL_PAD_X * v.zoom)}px`;
    }
    const taller = editor.scrollHeight - editor.clientHeight;
    if (taller > 0) {
      const room = Math.max(cell.h, v.height - cell.y - 2);
      editor.style.height = `${Math.min(room, cell.h + taller)}px`;
    }
  };

  /** Re-fit the editor after its text changed. */
  const refitEditor = () => {
    const v = state.current.viewport;
    if (v && edit.at) placeEditor(v);
  };

  // --- navigation --------------------------------------------------------------------------------
  const growOverSheetMerges = (r: GridRange): GridRange => growOverMerges(host.sheet.value.merges, r);

  const moveActive = (dr: number, dc: number, extend: boolean, cycleInRange = false, jump = false) => {
    const skipCell = (row: number, column: number) => {
      const v = currentViewport();
      if (v.rows.isHidden(row) || v.columns.isHidden(column)) return true;
      const m = host.sheet.value.findMerge(row, column);
      return !!m && (m.range.top !== row || m.range.left !== column);
    };
    if (cycleInRange && !extend && selection.cycle(dr, dc, skipCell)) {
      const a = selection.active.value;
      reveal(a.row, a.column);
      return;
    }
    const v = currentViewport();
    const sheet = host.sheet.value;
    const active = selection.active.value;
    const from = extend ? selection.extentCorner : active;
    const { row, column } = jump
      ? host.edge(from.row, from.column, dr, dc)
      : stepFrom(from, dr, dc, extend ? 'extend' : Math.abs(dr) > 1 ? 'page' : 'cell', v, sheet);
    selection.select(row, column, { extend, grow: growOverSheetMerges });
    // Extending a whole-row (or whole-column) selection must not scroll to its far end.
    reveal(row, column, extend ? { x: dc !== 0, y: dr !== 0 } : undefined);
  };

  // The hover tip's pending timer must not fire into an unmounted grid.
  useEffect(() => () => state.current.cancelTip?.(), []);

  /**
   * Page Down / Page Up: the cursor (or, with Shift, the selection's far corner) and the view move by one page
   * together. The page size is taken once and reused while the keys follow straight on, so down then up returns to
   * the same cell and view even when rows differ in height.
   */
  const page = (down: boolean, extend: boolean) => {
    const v = currentViewport();
    const last = state.current.lastPage;
    const size =
      last && last.at === selection.state.value && Math.abs(last.scrollY - state.current.scrollY) < 1
        ? last.size
        : v.pageRows();
    const from = extend ? selection.extentCorner : selection.active.value;
    const next = v.page(from.row, down ? 1 : -1, size);
    selection.select(next.row, from.column, { extend });
    if (next.scrollY !== state.current.scrollY) {
      state.current.scrollY = next.scrollY;
      draw();
      scrollerRef.current!.scrollTop = next.scrollY * zoom.value;
    }
    reveal(next.row, from.column);
    state.current.lastPage = { size, at: selection.state.value, scrollY: state.current.scrollY };
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (edit.at) return;
    // A dead key or an IME: its character arrives later as input, and a grid that can't take text
    // would lose it. Open the editor now, inside this key event and without preventing it, so the
    // composition lands there. The key itself is not a command.
    if (startsComposition(e)) {
      beginEdit('');
      edit.composing = true;
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    if (host.shortcut(e, false)) {
      e.preventDefault();
      return;
    }
    if (e.key === ' ' && !mod && !e.altKey && host.toggleCheckboxes?.()) {
      e.preventDefault();
      return;
    }
    const action = gridKeyAction(e);
    if (!action) return;
    if (action.kind === 'escape') {
      // Esc drops the copy marquee first; with none, it collapses the selection to the active cell.
      if (host.marquee?.value?.sheet === host.sheet.value.name) {
        host.clearMarquee?.();
        return;
      }
      const { row, column } = selection.active.value;
      const m = host.sheet.value.selectionRangeAt(row, column);
      if (selection.collapse({ top: m.top, left: m.left, bottom: m.bottom, right: m.right }))
        e.preventDefault();
      return;
    }
    e.preventDefault();
    switch (action.kind) {
      case 'move':
        moveActive(action.rows, action.columns, action.extend, action.cycle, action.jump);
        return;
      case 'page':
        page(action.down, action.extend);
        return;
      case 'home': {
        // The first visible column (and row, with ⌘), not a hidden A or 1.
        const v = currentViewport();
        const row = action.top ? firstVisible(v.rows) : selection.active.value.row;
        const column = firstVisible(v.columns);
        selection.select(row, column, { extend: action.extend });
        reveal(row, column);
        return;
      }
      case 'edit':
        beginEdit();
        return;
      case 'clear':
        host.clearSelection();
        return;
      case 'type':
        beginEdit(action.text);
        return;
    }
  };

  // IME: composition starts in the grid → hand it to the editor so the candidate window works.
  const onCompositionStart = () => {
    if (edit.at) return;
    beginEdit('');
    edit.composing = true;
  };

  const onEditorKeyDown = (e: KeyboardEvent) => {
    // The editor sits inside the grid's root: keep its keys from reaching the grid's handler.
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (host.shortcut(e, true)) {
      e.preventDefault();
      return;
    }
    const action = edit.key(e, () => currentViewport());
    if (!action) return;
    e.preventDefault();
    if (action.kind === 'end') endEdit(action.commit, action.move, true, action.cycle);
    // Inserted here rather than left to the textarea: macOS doesn't reliably insert one for ⌥↩.
    else if (action.kind === 'newline') insertLineBreak(e.currentTarget as HTMLTextAreaElement);
  };

  // --- pointer -----------------------------------------------------------------------------------
  const point = (e: PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const resizeTarget = (x: number, y: number, grab = RESIZE_GRAB): Drag | null => {
    const v = state.current.viewport;
    if (!v) return null;
    const nearest = <T extends { start: number; size: number }>(bands: readonly T[], at: number) => {
      let best: T | null = null;
      for (const b of bands) {
        const d = Math.abs(b.start + b.size - at);
        if (d <= grab && (!best || d < Math.abs(best.start + best.size - at))) best = b;
      }
      return best;
    };
    if (y < HEADER_HEIGHT && x > HEADER_WIDTH) {
      const b = nearest(v.visibleColumns, x);
      if (b) return { kind: 'resizeColumn', index: b.index, origin: x, start: b.size / v.zoom };
    }
    if (x < HEADER_WIDTH && y > HEADER_HEIGHT) {
      const b = nearest(v.visibleRows, y);
      if (b) return { kind: 'resizeRow', index: b.index, origin: y, start: b.size / v.zoom };
    }
    return null;
  };

  /**
   * On a touch screen, what a finger landing at (x, y) can drag (PRD §6.9): the fill square, a round
   * selection handle (the opposite corner stays put) or a header's border, whichever is nearest. The
   * drag starts only once the finger moves; a finger that lifts where it landed is still a tap, so a tap
   * beside a filter arrow opens it, while a drag from beside it (not on it) takes the handle there.
   */
  const touchGrab = (x: number, y: number): Drag | null => {
    const v = state.current.viewport;
    if (!v || edit.at) return null;
    if (hitChrome(state.current.chrome, x, y, 0)) return null;
    const sel = selection.state.value;
    const last = sel.ranges[sel.ranges.length - 1];
    const h = touchHandles(v, sel);
    if (h && last) {
      const far = (p: { x: number; y: number }) => Math.hypot(p.x - x, p.y - y);
      // The finger's offset from the middle of the cell its handle belongs to, so that cell (not the
      // one past the corner the finger covers) follows it.
      const from = (row: number, column: number) => {
        const r = v.rangeRect(row, column, row, column);
        return { x: x - (r.x + r.w / 2), y: y - (r.y + r.h / 2) };
      };
      const end = from(last.bottom, last.right);
      const picks: [number, Drag][] = [
        [
          far({ x: h.fill.x + h.fill.w / 2, y: h.fill.y + h.fill.h / 2 }),
          { ...NO_DRAG, kind: 'fill', source: last, offset: end },
        ],
        [
          far(h.end),
          { ...NO_DRAG, kind: 'cells', anchor: { row: last.top, column: last.left }, offset: end },
        ],
        [
          far(h.start),
          {
            ...NO_DRAG,
            kind: 'cells',
            anchor: { row: last.bottom, column: last.right },
            offset: from(last.top, last.left),
          },
        ],
      ];
      const near = picks.filter(([d]) => d <= TOUCH_GRAB).sort((a, b) => a[0] - b[0])[0];
      if (near) return near[1];
    }
    return resizeTarget(x, y, TOUCH_RESIZE_GRAB);
  };

  const handleAt = (x: number, y: number): boolean => {
    const v = state.current.viewport;
    if (!v || edit.at) return false;
    const h = fillHandleRect(v, selection.state.value);
    return (
      !!h &&
      x >= h.x - HANDLE_GRAB &&
      x <= h.x + h.w + HANDLE_GRAB &&
      y >= h.y - HANDLE_GRAB &&
      y <= h.y + h.h + HANDLE_GRAB
    );
  };

  /** The cursor for what is under the pointer: it says what a press there will do. */
  const cursorAt = (x: number, y: number, mod: boolean): string => {
    const v = state.current.viewport;
    if (!v) return 'default';
    const r = resizeTarget(x, y);
    if (r) return r.kind === 'resizeColumn' ? 'col-resize' : 'row-resize';
    if (hitChrome(state.current.chrome, x, y)) return 'pointer';
    if (handleAt(x, y)) return 'crosshair';
    const hit = v.hitTest(x, y);
    if (hit.zone !== 'cell') return 'default';
    if (mod && host.hasLink?.(hit.row, hit.column)) return 'pointer';
    if (checkboxAt(x, y)) return 'pointer';
    return 'cell';
  };

  /** The checkbox cell whose box is under (x, y), if any. A formula's box can't be clicked. */
  const checkboxAt = (x: number, y: number): { row: number; column: number } | null => {
    const v = state.current.viewport;
    if (!v || !host.toggleCheckboxes) return null;
    const hit = v.hitTest(x, y);
    if (hit.zone !== 'cell') return null;
    const sheet = host.sheet.value;
    const r = sheet.selectionRangeAt(hit.row, hit.column);
    const cell = sheet.find(r.top, r.left);
    if (!cell || cell.formula !== null || cell.value.kind !== 'boolean') return null;
    const style = host.styles.get(sheet.effectiveStyleId(r.top, r.left));
    if (!style.checkbox) return null;
    const box = checkboxRect(v.rangeRect(r.top, r.left, r.bottom, r.right), style, v.zoom);
    const slop = 3;
    const inside =
      x >= box.x - slop && x <= box.x + box.w + slop && y >= box.y - slop && y <= box.y + box.h + slop;
    return inside ? { row: r.top, column: r.left } : null;
  };

  const setCursor = (cursor: string) => {
    const el = scrollerRef.current;
    if (el && el.style.cursor !== cursor) el.style.cursor = cursor;
  };

  // ⌘/Ctrl going down or up over a link changes what a click does, so the cursor follows the key.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const p = state.current.pointer;
      if (!p || state.current.drag || (e.key !== 'Meta' && e.key !== 'Control')) return;
      setCursor(cursorAt(p.x, p.y, e.metaKey || e.ctrlKey));
    };
    addEventListener('keydown', onKey);
    addEventListener('keyup', onKey);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('keyup', onKey);
    };
  });

  // --- hover tooltip -------------------------------------------------------------------------------
  const hideTip = () => {
    const s = state.current;
    s.cancelTip?.();
    s.cancelTip = null;
    s.tipCell = null;
    setTip(null);
  };

  const hoverTip = (x: number, y: number, clientX: number, clientY: number) => {
    const s = state.current;
    const v = s.viewport;
    if (!v || !host.hoverTip || edit.at) return hideTip();
    const hit = v.hitTest(x, y);
    if (hit.zone !== 'cell') return hideTip();
    const cell = host.sheet.value.selectionRangeAt(hit.row, hit.column);
    if (s.tipCell && s.tipCell.row === cell.top && s.tipCell.column === cell.left) return;
    hideTip();
    s.tipCell = { row: cell.top, column: cell.left };
    s.cancelTip = after(TIP_DELAY_MS, () => {
      const text = host.hoverTip?.(cell.top, cell.left);
      const r = rootRef.current!.getBoundingClientRect();
      if (text) setTip({ text, x: clientX - r.left + 12, y: clientY - r.top + 16 });
    });
  };

  /** Zoom by `factor`, keeping the spot of the sheet under `centre` (client px) where it is. */
  const zoomAbout = (factor: number, centre: Finger) => {
    const before = viewport();
    host.zoomBy?.(factor);
    const z = zoom.peek();
    if (z === before.zoom) return;
    const after = viewport();
    const r = canvasRef.current!.getBoundingClientRect();
    const x = centre.clientX - r.left;
    const y = centre.clientY - r.top;
    const s = state.current;
    const zooms = { from: before.zoom, to: z };
    s.scrollX = anchorScroll(s.scrollX, { from: x - before.paneX, to: x - after.paneX }, zooms);
    s.scrollY = anchorScroll(s.scrollY, { from: y - before.paneY, to: y - after.paneY }, zooms);
    const el = scrollerRef.current!;
    draw();
    el.scrollLeft = s.scrollX * z;
    el.scrollTop = s.scrollY * z;
  };
  // The touch listeners are added once; they reach this render's sizes through the ref.
  const zoomAboutRef = useRef(zoomAbout);
  zoomAboutRef.current = zoomAbout;

  // Two fingers on the grid pinch its zoom, not the page's (PRD §6.9). Touch events, not pointer
  // events: the browser cancels the pointers once it pans, but still reports the touches.
  useEffect(() => {
    const el = scrollerRef.current!;
    const pinch = new Pinch();
    const onTouch = (e: TouchEvent) => {
      // A finger on a handle or a header border drags it: the grid mustn't scroll under it.
      if (e.type === 'touchstart' && e.touches.length === 1 && state.current.grab && e.cancelable)
        e.preventDefault();
      // A finger's tap acts on its lift (the pointer events), so the mouse events and click WebKit would
      // send after it are cancelled: a tap that redraws the page leaves that click waiting, and it
      // swallows the next tap anywhere else (the phone's title, a toolbar button).
      if (e.type === 'touchend' && e.touches.length === 0 && e.cancelable) e.preventDefault();
      const factor = pinch.move(e.touches);
      if (!pinch.active) return;
      if (e.cancelable) e.preventDefault();
      // A pinch is neither a tap, a long press nor a drag of a handle under either finger.
      tap.current = null;
      state.current.grab = null;
      longPress.current?.stop();
      if (factor !== null) zoomAboutRef.current(factor, pinch.centre);
    };
    // Safari also reports the same pinch as gesture events, which the app zooms by everywhere else:
    // on the grid the touches above already zoomed, so they stop here.
    const onGesture = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const options = { passive: false } as const;
    const touches = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const;
    const gestures = ['gesturestart', 'gesturechange', 'gestureend'] as const;
    for (const type of touches) el.addEventListener(type, onTouch, options);
    for (const type of gestures) el.addEventListener(type, onGesture, options);
    return () => {
      for (const type of touches) el.removeEventListener(type, onTouch);
      for (const type of gestures) el.removeEventListener(type, onGesture);
    };
  }, [host]);

  const hold = (longPress.current ??= new LongPress()).on((clientX, clientY) => {
    tap.current = null;
    openMenuAt(clientX, clientY);
  });

  const onPointerDown = (e: PointerEvent) => {
    hideTip();
    if (e.pointerType === 'touch') {
      // No mousedown after the lift to pull focus to the grid: the tap's own press sets it, and while
      // a formula is typed the editor (and the on-screen keyboard) keeps it.
      e.preventDefault();
      hold.onPointerDown(e);
      tap.current = e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
      const { x, y } = point(e);
      state.current.grab = e.isPrimary ? touchGrab(x, y) : null;
      if (state.current.grab) capture(e);
      return;
    }
    press(e);
  };

  /** Hold the pointer for a drag; a finger's tap acts on its lift, when the pointer is already gone. */
  const capture = (e: PointerEvent) => {
    if (e.type === 'pointerdown') (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  /** A press: a mouse button going down, or a finger's tap as it lifts. */
  const press = (e: PointerEvent) => {
    if (e.button !== 0) return;
    // A click on the cells takes the selection back from the objects (PRD §8.21).
    if (objects && objects.selected.peek().length > 0) objects.clear();
    // Ctrl-click on macOS is the context menu, not an added selection.
    if (IS_MAC && e.ctrlKey) return;
    const { x, y } = point(e);
    const slop = e.pointerType === 'touch' ? ClickCounter.touchSlop : ClickCounter.slop;
    const clicks = (clickCounter.current ??= new ClickCounter()).press(e.timeStamp, x, y, e.detail, slop);
    const v = state.current.viewport;
    if (!v) return;
    // Typing a formula where a reference can go: a click points at the cell instead of leaving.
    if (edit.at && editorRef.current!.value.startsWith('=')) {
      const hit = v.hitTest(x, y);
      if (hit.zone === 'cell' && (edit.canPoint() || e.shiftKey)) {
        e.preventDefault();
        capture(e);
        const p = edit.activePoint;
        const to = { row: hit.row, column: hit.column };
        if (e.shiftKey && p) edit.pointAt(p.anchor, to);
        else if (edit.canPoint()) edit.pointAt(to, to);
        state.current.drag = { kind: 'point', index: 0, origin: 0, start: 0 };
        editorRef.current!.focus();
        return;
      }
    }
    if (edit.at && !endEdit(true)) {
      // Rejected: stay in the editor on the same cell rather than moving the selection under it.
      e.preventDefault();
      editorRef.current?.focus();
      return;
    }
    rootRef.current!.focus();
    capture(e);
    // A finger near a chevron means the chevron, ahead of a column border or the fill handle beside it.
    const reach = e.pointerType === 'touch' ? TOUCH_REACH : 0;
    const near = reach ? hitChrome(state.current.chrome, x, y, reach) : null;
    if (near && host.chrome) {
      openChrome(near);
      return;
    }
    const resize = resizeTarget(x, y);
    if (resize) {
      if (clicks === 2) {
        autofit(resize);
        return;
      }
      state.current.drag = resize;
      return;
    }
    // A finger's fill square sits out past the corner and is dragged, never tapped (touchGrab).
    if (e.pointerType !== 'touch' && handleAt(x, y)) {
      const source = selection.range.value;
      if (clicks === 2) {
        const target = fillDownTarget(host.sheet.value, source);
        if (target) host.fill?.(source, target);
        return;
      }
      state.current.drag = { kind: 'fill', index: 0, origin: 0, start: 0, source };
      return;
    }
    const button = hitChrome(state.current.chrome, x, y);
    if (button && host.chrome) {
      openChrome(button);
      return;
    }
    const hit = v.hitTest(x, y);
    const add = e.metaKey || e.ctrlKey;
    if (add && hit.zone === 'cell' && host.openLink?.(hit.row, hit.column)) return;
    switch (hit.zone) {
      case 'corner':
        selection.selectRange(rangeOf(0, 0, MAX_ROW, MAX_COLUMN));
        return;
      case 'columnHeader':
        if (e.shiftKey) selection.extendLines('columns', hit.column);
        else
          selection.selectRange(rangeOf(0, hit.column, MAX_ROW, hit.column), {
            row: v.visibleRows.find((b) => !b.frozen)?.index ?? 0,
            column: hit.column,
          });
        state.current.drag = { kind: 'columns', index: hit.column, origin: 0, start: 0 };
        return;
      case 'rowHeader':
        if (e.shiftKey) selection.extendLines('rows', hit.row);
        else selection.selectRange(rangeOf(hit.row, 0, hit.row, MAX_COLUMN));
        state.current.drag = { kind: 'rows', index: hit.row, origin: 0, start: 0 };
        return;
      case 'cell': {
        const box = !e.shiftKey && !add ? checkboxAt(x, y) : null;
        if (box) {
          // A click on the box ticks it (and selects the cell) without starting a drag.
          selection.select(box.row, box.column);
          host.toggleCheckboxes?.(box);
          return;
        }
        const merged = host.sheet.value.selectionRangeAt(hit.row, hit.column);
        if (e.shiftKey) selection.select(hit.row, hit.column, { extend: true, grow: growOverSheetMerges });
        else selection.select(merged.top, merged.left, { add });
        state.current.drag = { kind: 'cells', index: 0, origin: 0, start: 0 };
        if (clicks === 2) beginEdit();
        return;
      }
    }
  };

  /** Double-click on a header edge: fit the column to its content, or the row to its text. */
  const autofit = (edge: Drag) => {
    if (edge.kind === 'resizeColumn') host.autofitColumn?.(edge.index);
    // The row's own height goes back to the default; its content then sets how tall it draws.
    else if (edge.kind === 'resizeRow') host.resizeRow(edge.index, Defaults.rowHeight);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      hold.onPointerMove(e);
      const t = tap.current;
      if (t?.id === e.pointerId && movedTooFar(t.x, t.y, e.clientX, e.clientY)) {
        tap.current = null;
        // A grabbed handle or border follows the finger from here.
        const grab = state.current.grab;
        state.current.grab = null;
        if (grab?.anchor) selection.select(grab.anchor.row, grab.anchor.column);
        if (grab) state.current.drag = grab;
      }
      if (!state.current.drag) return;
    }
    const { x, y } = point(e);
    const v = state.current.viewport;
    const drag = state.current.drag;
    state.current.pointer = { x, y };
    if (!drag) {
      setCursor(cursorAt(x, y, e.metaKey || e.ctrlKey));
      if (e.buttons === 0) hoverTip(x, y, e.clientX, e.clientY);
      return;
    }
    if (!v) return;
    switch (drag.kind) {
      case 'resizeColumn':
      case 'resizeRow': {
        const column = drag.kind === 'resizeColumn';
        const min = column ? MIN_COLUMN_WIDTH : MIN_ROW_HEIGHT;
        const size = Math.max(min, drag.start + ((column ? x : y) - drag.origin) / v.zoom);
        state.current.drag = { ...drag, size };
        const edge = drag.origin + (size - drag.start) * v.zoom;
        const g = guideRef.current;
        if (g)
          Object.assign(g.style, {
            display: 'block',
            left: column ? `${edge}px` : '0',
            top: column ? '0' : `${edge}px`,
            width: column ? '1px' : '100%',
            height: column ? '100%' : '1px',
          });
        return;
      }
      case 'cells': {
        const row = v.rowAt(y - (drag.offset?.y ?? 0));
        const column = v.columnAt(x - (drag.offset?.x ?? 0));
        selection.select(row, column, { extend: true, grow: growOverSheetMerges });
        return;
      }
      case 'columns':
        selection.extendLines('columns', v.columnAt(x));
        return;
      case 'rows':
        selection.extendLines('rows', v.rowAt(y));
        return;
      case 'fill': {
        const target = fillTarget(
          drag.source!,
          v.rowAt(y - (drag.offset?.y ?? 0)),
          v.columnAt(x - (drag.offset?.x ?? 0)),
        );
        const f = state.current.fill;
        if (
          !f ||
          f.top !== target.top ||
          f.left !== target.left ||
          f.bottom !== target.bottom ||
          f.right !== target.right
        ) {
          state.current.fill = target;
          draw();
        }
        return;
      }
      case 'point': {
        const p = edit.point;
        if (!p) return;
        const to = { row: v.rowAt(y), column: v.columnAt(x) };
        if (to.row !== p.cursor.row || to.column !== p.cursor.column) edit.pointAt(p.anchor, to);
        return;
      }
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      hold.onPointerUp(e);
      const t = tap.current;
      tap.current = null;
      state.current.grab = null;
      if (state.current.drag) {
        endDrag();
        return;
      }
      if (t?.id !== e.pointerId) return;
      press(e);
    }
    endDrag();
  };

  /** A finger that turns into a scroll, or a press the browser takes back: nothing is picked. */
  const onPointerCancel = (e: PointerEvent) => {
    hold.onPointerCancel(e);
    tap.current = null;
    state.current.grab = null;
    endDrag();
  };

  const endDrag = () => {
    const drag = state.current.drag;
    state.current.drag = null;
    if (guideRef.current) guideRef.current.style.display = 'none';
    if (drag?.kind === 'fill') {
      const target = state.current.fill;
      state.current.fill = null;
      const src = drag.source!;
      if (
        target &&
        (target.top !== src.top ||
          target.left !== src.left ||
          target.bottom !== src.bottom ||
          target.right !== src.right)
      )
        host.fill?.(src, target);
      draw();
      return;
    }
    if (drag?.kind === 'point') {
      editorRef.current?.focus();
      return;
    }
    if (drag?.size === undefined) return;
    if (drag.kind === 'resizeColumn') host.resizeColumn(drag.index, drag.size);
    else if (drag.kind === 'resizeRow') host.resizeRow(drag.index, drag.size);
  };

  const onPointerLeave = () => {
    state.current.pointer = null;
    hideTip();
  };

  const onContextMenu = (e: MouseEvent) => {
    if (objects && objects.selected.peek().length > 0) objects.clear();
    e.preventDefault();
    // A finger's long press opens the menu itself, once it has rested long enough.
    if ((e as PointerEvent).pointerType === 'touch') return;
    openMenuAt(e.clientX, e.clientY);
  };

  /** Open the menu for what is at (clientX, clientY), selecting it first when it is outside the selection. */
  const openMenuAt = (clientX: number, clientY: number) => {
    hideTip();
    if (!host.contextMenu) return;
    if (edit.at && !endEdit(true)) return;
    const r = canvasRef.current!.getBoundingClientRect();
    const v = state.current.viewport;
    if (!v) return;
    const hit = v.hitTest(clientX - r.left, clientY - r.top);
    if (hit.zone === 'corner') return;
    const ranges = selection.state.value.ranges;
    const inside = (row: number, column: number) =>
      ranges.some((g) => row >= g.top && row <= g.bottom && column >= g.left && column <= g.right);
    // A right-click outside the selection selects what was clicked first, so the menu acts on it.
    if (hit.zone === 'cell' && !inside(hit.row, hit.column)) {
      const m = host.sheet.value.selectionRangeAt(hit.row, hit.column);
      selection.select(m.top, m.left);
    } else if (
      hit.zone === 'columnHeader' &&
      !ranges.some(
        (g) => g.top === 0 && g.bottom === MAX_ROW && hit.column >= g.left && hit.column <= g.right,
      )
    )
      selection.selectRange(rangeOf(0, hit.column, MAX_ROW, hit.column), {
        row: v.visibleRows.find((b) => !b.frozen)?.index ?? 0,
        column: hit.column,
      });
    else if (
      hit.zone === 'rowHeader' &&
      !ranges.some((g) => g.left === 0 && g.right === MAX_COLUMN && hit.row >= g.top && hit.row <= g.bottom)
    )
      selection.selectRange(rangeOf(hit.row, 0, hit.row, MAX_COLUMN));
    rootRef.current?.focus();
    host.contextMenu(hit.zone, { x: clientX, y: clientY });
  };

  const onEditorInput = (e: Event) => edit.input((e as InputEvent).inputType === 'insertText');

  if (controller)
    controller.current = {
      // While a text box is edited, the keyboard goes back to its text, not the cells.
      focus: () => {
        const editor = objects?.textBoxes?.editing.peek()?.editor;
        if (editor?.element?.isConnected) editor.focus();
        else rootRef.current?.focus();
      },
      beginEdit,
      isEditing: () => edit.at !== null,
      revealActive: () => {
        const { row, column } = selection.active.peek();
        reveal(row, column);
      },
      commitEdit: () => endEdit(true),
      cancelEdit: () => void endEdit(false),
      openList: () => {
        const { row, column } = selection.active.peek();
        reveal(row, column);
        draw();
        const button = state.current.chrome.find(
          (b) => b.kind === 'validation' && b.row === row && b.column === column,
        );
        if (!button || !host.chrome) return false;
        openChrome(button);
        return true;
      },
      topLeft: () => {
        const v = currentViewport();
        return { row: v.rowAt(v.paneY), column: v.columnAt(v.paneX) };
      },
      paneSize: () => {
        const v = currentViewport();
        return {
          width: Math.max(0, (v.width - v.paneX) / v.zoom),
          height: Math.max(0, (v.height - v.paneY) / v.zoom),
        };
      },
      revealCell: (row, column) => reveal(row, column),
      revealFrame: (frame) => {
        revealWhole(frame);
        pendingFrame.current?.stop();
        const stop = after(REVEAL_SETTLE_MS, () => {
          if (pendingFrame.current?.frame === frame) pendingFrame.current = null;
        });
        pendingFrame.current = { frame, stop };
      },
    };

  return (
    <div
      ref={rootRef}
      class="cs-grid"
      // The cell editor takes the grid's colours, which can differ from the app's theme.
      style={{
        '--cs-grid-canvas': palette.value.canvas,
        '--cs-grid-text': palette.value.defaultText,
        '--cs-grid-object-border': palette.value.tableOutline,
        '--cs-grid-scheme': palette.value.dark ? 'dark' : 'light',
      }}
      tabIndex={0}
      role="grid"
      aria-label="Spreadsheet"
      onKeyDown={onKeyDown}
      onCompositionStart={onCompositionStart}
    >
      <canvas
        ref={canvasRef}
        class="cs-grid-canvas"
        style={{ width: `${size.w}px`, height: `${size.h}px` }}
      />
      <div
        ref={scrollerRef}
        class="cs-grid-scroller"
        onScroll={onScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={onPointerLeave}
        onContextMenu={onContextMenu}
      >
        <div ref={spacerRef} class="cs-grid-spacer" />
      </div>
      {objects && <ObjectLayer host={objects} viewport={view} scrollBy={scrollGridBy} />}
      <div ref={guideRef} class="cs-grid-resize-guide" />
      <textarea
        ref={editorRef}
        class="cs-grid-editor"
        {...PLAIN_FIELD}
        onKeyDown={onEditorKeyDown}
        onKeyUp={(e) => {
          // The caret moved: the argument it is in may have changed.
          if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') edit.refreshAids();
        }}
        onClick={() => edit.refreshAids()}
        onInput={onEditorInput}
        onBlur={(e) => {
          // Grid clicks are handled (and any rejection reported) by onPointerDown. A click on an object
          // isn't one: it ends the edit as a click outside the grid does.
          const to = e.relatedTarget;
          const onObject = to instanceof Element && to.closest('.cs-objects') !== null;
          if (!onObject && rootRef.current?.contains(to as Node | null)) return;
          // The window lost focus (⌘Tab to look something up): the edit stays open, and the browser
          // gives the editor its focus back when the window returns.
          if (!e.currentTarget.ownerDocument.hasFocus()) return;
          endEdit(true, [0, 0], false);
        }}
      />
      {editing && assist && (
        <FormulaAssist assist={assist} editor={editorRef.current} onPick={(i) => edit.acceptSuggestion(i)} />
      )}
      {tip && (
        <div class="cs-grid-tip" role="tooltip" style={{ left: `${tip.x}px`, top: `${tip.y}px` }}>
          {tip.text}
        </div>
      )}
    </div>
  );
}

/**
 * Moves the formula aids inside the grid: left from the right edge, and above the editor when there is no
 * room under it but more over it (a phone, or a cell low on the screen).
 */
function keepOnScreen(el: HTMLElement | null): void {
  const grid = el?.parentElement;
  if (!el || !grid) return;
  const { editorTop, editorBottom, left } = el.dataset;
  const right = grid.clientWidth - el.offsetWidth - 4;
  el.style.left = `${Math.max(0, Math.min(Number(left), right))}px`;
  const height = el.offsetHeight;
  const below = Number(editorBottom) + 2;
  const above = Number(editorTop) - 2 - height;
  const fitsBelow = below + height <= grid.clientHeight;
  el.style.top = `${fitsBelow || above < 0 ? below : above}px`;
}

/** Function names matching what is typed, or the argument hint, just under the inline editor. */
function FormulaAssist(props: {
  assist: Assist;
  editor: HTMLTextAreaElement | null;
  onPick(index: number): void;
}) {
  const { assist, editor } = props;
  if (!editor) return null;
  const left = parseFloat(editor.style.left) || 0;
  const editorTop = parseFloat(editor.style.top) || 0;
  const editorBottom = editorTop + (parseFloat(editor.style.height) || 0);
  const style = { left: `${left}px`, top: `${editorBottom + 2}px` };
  const place = { 'data-left': left, 'data-editor-top': editorTop, 'data-editor-bottom': editorBottom };
  if (assist.suggestions.length > 0) {
    const current = assist.suggestions[assist.index];
    return (
      <div class="cs-grid-assist" style={style} {...place} ref={(el) => keepOnScreen(el)}>
        <div class="cs-grid-suggest" role="listbox" aria-label="Functions">
          {assist.suggestions.map((m, i) => (
            <div
              key={m.name}
              role="option"
              aria-selected={i === assist.index}
              class={i === assist.index ? 'on' : ''}
              onPointerDown={(e) => {
                // Keep the editor's focus; picking is a click, not a blur.
                e.preventDefault();
                props.onPick(i);
              }}
            >
              <span class="cs-grid-suggest-name">{m.name}</span>
            </div>
          ))}
        </div>
        {current && (
          <div class="cs-grid-suggest-about">
            <div class="cs-grid-suggest-sig">{current.signature}</div>
            <div>{current.summary}</div>
            <div class="cs-grid-suggest-key">
              {coarse.value ? 'Tap a name to insert it' : 'Tab to insert'}
            </div>
          </div>
        )}
      </div>
    );
  }
  if (!assist.hint) return null;
  return (
    <div
      class="cs-grid-assist cs-grid-hint"
      style={style}
      {...place}
      role="status"
      ref={(el) => keepOnScreen(el)}
    >
      {assist.hint.map((p, i) => (p.active ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}
    </div>
  );
}

interface Drag {
  readonly kind: 'resizeColumn' | 'resizeRow' | 'cells' | 'columns' | 'rows' | 'fill' | 'point';
  /** A fill drag's source range. */
  readonly source?: GridRange;
  readonly index: number;
  readonly origin: number;
  readonly start: number;
  /** The size a resize drag has reached so far. */
  readonly size?: number;
  /** A touch handle's drag: the corner that stays put while the other follows the finger. */
  readonly anchor?: { readonly row: number; readonly column: number };
  /** A touch handle's drag: how far the finger is from the middle of the cell that follows it. */
  readonly offset?: { readonly x: number; readonly y: number };
}

/** The fields a drag that isn't a resize leaves at zero. */
const NO_DRAG = { index: 0, origin: 0, start: 0 } as const;
