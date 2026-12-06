import type { ReadonlySignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { ChartAggregate } from '@cellestra/charts';
import type { ChartObject, ObjectFrame, ResolvedChart, SheetObject } from '@cellestra/core';
import { ChartSvg } from '../charts/ChartSvg.tsx';
import { Icon } from '../components/Icon.tsx';
import { coarse, LongPress, movedTooFar, swallowTapClick } from '../components/touch.ts';
import { every } from '../schedule.ts';
import type { Rect, Viewport } from '../grid/viewport.ts';
import type { TextBoxEditor, TextBoxEditStart } from './textBoxEditor.ts';
import { TextBoxDraw } from './TextBoxDraw.tsx';
import { TextBoxView } from './TextBoxView.tsx';
import { QuickAggregate } from './QuickAggregate.tsx';
import {
  edgeScroll,
  frameOf,
  HANDLES,
  handleCursor,
  handleInPane,
  handlePoint,
  MIN_CHART_SIZE,
  MIN_DRAG_SIZE,
  movedBox,
  paneOf,
  paneRect,
  resizedBox,
  screenRect,
  sheetBox,
  type Handle,
  type SheetBox,
} from './objectView.ts';

/** What the object layer needs from the app. The layer never edits the model itself. */
export interface ObjectLayerHost {
  /** The active sheet's objects, back to front. */
  readonly objects: ReadonlySignal<readonly SheetObject[]>;
  /** The selected objects' names, on the active sheet; empty while the cells are selected. */
  readonly selected: ReadonlySignal<readonly string[]>;
  /** Select these objects instead of what was selected (cells or objects). */
  select(names: readonly string[]): void;
  /** Shift- or ⌘-click: add the object to the selection, or take it out. */
  toggle(name: string): void;
  /** Esc: back to the cell selection. */
  clear(): void;
  /** A move or resize ends: the new frames, as one undo step. */
  setFrames(frames: ReadonlyMap<string, ObjectFrame>, label: 'Move Object' | 'Resize Object'): void;
  /** An arrow key: move the selection by (`dx`, `dy`) px. */
  nudge(dx: number, dy: number): void;
  /** Tab and Shift+Tab: the next or previous object, back to front. */
  cycle(step: 1 | -1): void;
  /** Delete or Backspace. */
  remove(): void;
  /** A double-click: open the object (a chart's panel, a text box's editor). */
  open?(name: string): void;
  /** Right-click or a long press, with the object already selected. */
  contextMenu(at: { x: number; y: number }): void;
  /** A key the layer doesn't use → the command catalog. True when it ran a command. */
  shortcut(e: KeyboardEvent): boolean;
  /** A chart's data, resolved against the workbook. */
  chart(object: ChartObject): ResolvedChart | null;
  /** The quick aggregate button: how a chart's repeated categories combine. Omitted, no button. */
  setAggregate?(name: string, aggregate: ChartAggregate): void;
  /** What a screen reader says for the object: "Chart: Sales, column chart". */
  describe(object: SheetObject): string;
  /** Content the app draws itself (a text box), or undefined for the layer's own. */
  content?(object: SheetObject, width: number, height: number): ComponentChildren | undefined;
  /** The chart theme: forced dark or light to match the cells, or undefined to follow the app. */
  readonly dark?: ReadonlySignal<boolean | undefined>;
  /** Drawing and editing text boxes; omitted, text boxes show but don't edit. */
  readonly textBoxes?: TextBoxLayerHost;
}

/** What the layer needs to draw, start and show the editing of text boxes (PRD §8.22). */
export interface TextBoxLayerHost {
  /** The text box being edited and its editor, or null. */
  readonly editing: ReadonlySignal<{ readonly name: string; readonly editor: TextBoxEditor } | null>;
  /** Start editing the text box `name` (selected first). */
  edit(name: string, start: TextBoxEditStart): void;
  /** Insert ▸ Text Box with a mouse: the crosshair is up. */
  readonly drawing: ReadonlySignal<boolean>;
  /** The crosshair's box, or null when it was cancelled. */
  drawn(frame: ObjectFrame | null): void;
  /** The workbook's default font, which a run with no font of its own uses. */
  readonly font: ReadonlySignal<string>;
}

export interface ObjectLayerProps {
  readonly host: ObjectLayerHost;
  readonly viewport: ReadonlySignal<Viewport | null>;
  /** Scroll the grid by screen px (the wheel over an object, a finger panning, a drag at the edge). */
  scrollBy(dx: number, dy: number): void;
}

/** A drag in progress: what it started from, in sheet px, and where the pointer was. */
interface Drag {
  readonly kind: 'move' | 'resize';
  readonly handle: Handle | null;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly scrollX: number;
  readonly scrollY: number;
  readonly boxes: ReadonlyMap<string, { box: SheetBox; frozenColumns: boolean; frozenRows: boolean }>;
  moved: boolean;
  lastX: number;
  lastY: number;
  shift: boolean;
  snap: boolean;
  stopEdge: (() => void) | null;
  /** A finger on the one selected text box: lifted unmoved, it starts editing there. */
  tapEdit: string | null;
}

/** A finger on an object that isn't selected: a tap selects it, a slide scrolls the grid. */
interface Pan {
  readonly pointerId: number;
  readonly name: string;
  readonly startX: number;
  readonly startY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
}

const KEPT_LABELS: Record<string, string> = {
  picture: 'Picture',
  shape: 'Shape',
  'text box': 'Text box',
  chart: 'Chart Cellestra can’t show',
  object: 'Object',
};
const KEPT_ICONS: Record<string, string> = {
  picture: 'image',
  shape: 'square',
  'text box': 'type',
  chart: 'chart-column',
  object: 'square-dashed',
};

/** A handle's drawn size in px, with a mouse and with a finger: `.cs-object-handle` in objects.css. */
const HANDLE_SIZE = 8;
const TOUCH_HANDLE_SIZE = 12;

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * Objects over the grid (PRD §8.21): above the cells and the selection, below the cell editor.
 * Each object is clipped to the pane its anchor is in, scrolls and zooms with the grid, and is
 * selected, moved and resized here; every change goes to the host as one edit.
 */
export function ObjectLayer({ host, viewport, scrollBy }: ObjectLayerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const pan = useRef<Pan | null>(null);
  const hold = useRef(new LongPress());
  const keyRef = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState<ReadonlyMap<string, ObjectFrame> | null>(null);
  const v = viewport.value;
  const objects = host.objects.value;
  const selected = host.selected.value;
  const dark = host.dark?.value;
  const tb = host.textBoxes;
  const editing = tb?.editing.value ?? null;
  const draw = tb?.drawing.value ? <TextBoxDraw viewport={viewport} done={(f) => tb.drawn(f)} /> : null;
  // A hidden field a finger's tap focuses at once, so the on-screen keyboard comes up for the text
  // box's editor, which takes over the keyboard when it is drawn (iOS raises it only inside a tap).
  const keyboard = <textarea ref={keyRef} class="cs-objects-keyboard" aria-hidden="true" tabIndex={-1} />;
  if (!v || objects.length === 0)
    return (
      <div ref={rootRef} class="cs-objects">
        {keyboard}
        {draw}
      </div>
    );
  const isSelected = (name: string) => selected.some((n) => sameName(n, name));

  /** The frames a drag at the pointer's current place gives, with the scroll since it began. */
  const dragFrames = (d: Drag): Map<string, ObjectFrame> => {
    const view = viewport.peek()!;
    const z = view.zoom;
    const frames = new Map<string, ObjectFrame>();
    const keys = { shift: d.shift, snap: d.snap };
    for (const [name, start] of d.boxes) {
      const dx = (d.lastX - d.startX) / z + (start.frozenColumns ? 0 : view.scrollX - d.scrollX);
      const dy = (d.lastY - d.startY) / z + (start.frozenRows ? 0 : view.scrollY - d.scrollY);
      const box =
        d.kind === 'move'
          ? movedBox(view, start.box, dx, dy, keys)
          : resizedBox(view, start.box, d.handle!, dx, dy, keys, minSize(host, name, start.box));
      frames.set(name, frameOf(view, box));
    }
    return frames;
  };

  const startDrag = (
    e: PointerEvent,
    kind: Drag['kind'],
    handle: Handle | null,
    names: readonly string[],
  ) => {
    const view = viewport.peek()!;
    const boxes = new Map<string, { box: SheetBox; frozenColumns: boolean; frozenRows: boolean }>();
    for (const o of host.objects.peek()) {
      if (!names.some((n) => sameName(n, o.name))) continue;
      const pane = paneOf(view, o.frame);
      boxes.set(o.name, { box: sheetBox(view, o.frame), ...pane });
    }
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = {
      kind,
      handle,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      scrollX: view.scrollX,
      scrollY: view.scrollY,
      boxes,
      moved: false,
      lastX: e.clientX,
      lastY: e.clientY,
      shift: e.shiftKey,
      snap: e.altKey,
      stopEdge: null,
      tapEdit: null,
    };
  };

  const area = (): Rect => {
    const r = rootRef.current!.getBoundingClientRect();
    const view = viewport.peek()!;
    const left = r.left + view.paneX;
    const top = r.top + view.paneY;
    return { x: left, y: top, w: r.right - left, h: r.bottom - top };
  };

  /** While the pointer rests near the grid's edge, scroll towards it and keep the drag under it. */
  const followEdge = (d: Drag) => {
    const { dx, dy } = edgeScroll(area(), d.lastX, d.lastY);
    if (dx === 0 && dy === 0) {
      d.stopEdge?.();
      d.stopEdge = null;
      return;
    }
    d.stopEdge ??= every(30, () => {
      const step = edgeScroll(area(), d.lastX, d.lastY);
      if (step.dx === 0 && step.dy === 0) return;
      scrollBy(step.dx, step.dy);
      setPreview(dragFrames(d));
    });
  };

  const onObjectDown = (e: PointerEvent, object: SheetObject) => {
    hold.current.on((x, y) => openMenu(object, x, y)).onPointerDown(e);
    if (e.button !== 0) return;
    const on = isSelected(object.name);
    if (e.pointerType === 'touch' && !on) {
      // A finger slides the grid, unless it lands on a selected object.
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      pan.current = {
        pointerId: e.pointerId,
        name: object.name,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
      };
      return;
    }
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      host.toggle(object.name);
      return;
    }
    const names = on ? host.selected.peek() : [object.name];
    if (!on) host.select(names);
    startDrag(e, 'move', null, names);
    // A second tap on a lone selected text box edits it (PRD §6.9).
    if (on && e.pointerType === 'touch' && object.kind === 'textBox' && names.length === 1 && drag.current)
      drag.current.tapEdit = object.name;
  };

  const onHandleDown = (e: PointerEvent, object: SheetObject, handle: Handle) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    startDrag(e, 'resize', handle, [object.name]);
  };

  const onMove = (e: PointerEvent) => {
    hold.current.on(() => {}).onPointerMove(e);
    const p = pan.current;
    if (p && p.pointerId === e.pointerId) {
      if (!p.moved && movedTooFar(p.startX, p.startY, e.clientX, e.clientY)) p.moved = true;
      if (p.moved) scrollBy(p.lastX - e.clientX, p.lastY - e.clientY);
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      return;
    }
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    d.shift = e.shiftKey;
    d.snap = e.altKey;
    if (!d.moved) {
      const slop =
        e.pointerType === 'touch'
          ? movedTooFar(d.startX, d.startY, e.clientX, e.clientY)
          : Math.hypot(e.clientX - d.startX, e.clientY - d.startY) >= 3;
      if (!slop) return;
      d.moved = true;
    }
    setPreview(dragFrames(d));
    followEdge(d);
  };

  const onUp = (e: PointerEvent, cancelled = false) => {
    hold.current.on(() => {}).onPointerUp(e);
    const p = pan.current;
    if (p && p.pointerId === e.pointerId) {
      pan.current = null;
      if (p.moved || cancelled) return;
      // Its panel can open under the finger: the tap's click must not land on it (PRD §6.9).
      swallowTapClick();
      host.select([p.name]);
      return;
    }
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    d.stopEdge?.();
    setPreview(null);
    if (!d.moved && !cancelled && d.tapEdit && tb) {
      keyRef.current?.focus({ preventScroll: true });
      tb.edit(d.tapEdit, { kind: 'point', x: e.clientX, y: e.clientY });
      return;
    }
    if (!d.moved || cancelled) return;
    host.setFrames(dragFrames(d), d.kind === 'move' ? 'Move Object' : 'Resize Object');
  };

  const openMenu = (object: SheetObject, x: number, y: number) => {
    drag.current?.stopEdge?.();
    drag.current = null;
    pan.current = null;
    setPreview(null);
    if (!isSelected(object.name)) host.select([object.name]);
    host.contextMenu({ x, y });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // The grid's own keys (arrows move the cell cursor, typing edits a cell) stay out of it.
    e.stopPropagation();
    const step = e.shiftKey ? 10 : 1;
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const arrow = arrows[e.key];
    if (arrow && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      host.nudge(arrow[0], arrow[1]);
      return;
    }
    if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      host.cycle(e.shiftKey ? -1 : 1);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      host.clear();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      host.remove();
      return;
    }
    // A lone selected text box: Enter or F2 edits it, a typed character replaces its text (PRD §8.22).
    const box = selected.length === 1 ? objects.find((o) => sameName(o.name, selected[0]!)) : undefined;
    if (tb && box?.kind === 'textBox' && !e.metaKey && !e.ctrlKey && !e.isComposing) {
      const start: TextBoxEditStart | null =
        (e.key === 'Enter' && !e.shiftKey && !e.altKey) || e.key === 'F2'
          ? { kind: 'end' }
          : [...e.key].length === 1
            ? { kind: 'type', text: e.key }
            : null;
      if (start) {
        e.preventDefault();
        tb.edit(box.name, start);
        return;
      }
    }
    if (host.shortcut(e)) e.preventDefault();
  };

  const onWheel = (e: WheelEvent) => {
    // ⌘ or Ctrl with the wheel zooms the sheet (the app's own listener).
    if (e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? v.height : 1;
    scrollBy(e.deltaX * scale, e.deltaY * scale);
  };

  // One clipping box per pane, objects back to front inside it.
  const panes = new Map<string, { rect: Rect; items: SheetObject[] }>();
  for (const o of objects) {
    const frame = preview?.get(o.name) ?? o.frame;
    const pane = paneOf(v, frame);
    const key = `${pane.frozenColumns ? 'f' : 's'}${pane.frozenRows ? 'f' : 's'}`;
    let entry = panes.get(key);
    if (!entry) panes.set(key, (entry = { rect: paneRect(v, pane), items: [] }));
    entry.items.push(o);
  }
  const touch = coarse.value;
  const dragging = preview !== null;

  return (
    <div
      ref={rootRef}
      class={`cs-objects${dragging ? ' cs-objects-dragging' : ''}`}
      onPointerMove={onMove}
      onPointerUp={(e) => onUp(e)}
      onPointerCancel={(e) => onUp(e, true)}
      onLostPointerCapture={(e) => onUp(e, true)}
    >
      {keyboard}
      {[...panes].map(([key, { rect, items }]) => (
        <div
          key={key}
          class="cs-objects-pane"
          style={{ left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` }}
        >
          {items.map((o) => {
            const frame = preview?.get(o.name) ?? o.frame;
            const r = screenRect(v, frame);
            const on = isSelected(o.name);
            const editor = editing && sameName(editing.name, o.name) ? editing.editor : null;
            return (
              <div
                key={o.name}
                data-object={o.name}
                class={`cs-object${on ? ' cs-object-selected' : ''}${o.kind === 'kept' ? ' cs-object-kept' : ''}${editor ? ' cs-object-editing' : ''}`}
                style={{
                  left: `${r.x - rect.x}px`,
                  top: `${r.y - rect.y}px`,
                  width: `${r.w}px`,
                  height: `${r.h}px`,
                }}
                tabIndex={on ? 0 : -1}
                role={o.kind === 'chart' || o.kind === 'kept' ? 'img' : 'group'}
                aria-label={host.describe(o)}
                aria-selected={on}
                onPointerDown={(e) => onObjectDown(e, o)}
                onDblClick={(e) => {
                  if (o.kind === 'textBox' && tb)
                    tb.edit(o.name, { kind: 'point', x: e.clientX, y: e.clientY });
                  else host.open?.(o.name);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openMenu(o, e.clientX, e.clientY);
                }}
                onClickCapture={(e) => hold.current.on(() => {}).onClickCapture(e)}
                onKeyDown={onKeyDown}
                onWheel={onWheel}
              >
                <div
                  class="cs-object-content"
                  style={{
                    width: `${frame.width}px`,
                    height: `${frame.height}px`,
                    transform: `scale(${v.zoom})`,
                  }}
                >
                  {o.kind === 'textBox' ? (
                    <TextBoxView box={o.box} font={tb?.font.value ?? ''} editor={editor} />
                  ) : (
                    <ObjectContent
                      host={host}
                      object={o}
                      width={frame.width}
                      height={frame.height}
                      dark={dark}
                    />
                  )}
                </div>
                {on &&
                  selected.length === 1 &&
                  HANDLES.map((h) => {
                    const p = handleInPane(
                      handlePoint({ x: 0, y: 0, w: r.w, h: r.h }, h),
                      { x: r.x - rect.x, y: r.y - rect.y },
                      rect,
                      touch ? TOUCH_HANDLE_SIZE : HANDLE_SIZE,
                    );
                    return (
                      <div
                        key={h}
                        class={`cs-object-handle${touch ? ' cs-object-handle-touch' : ''}`}
                        style={{ left: `${p.x}px`, top: `${p.y}px`, cursor: handleCursor(h) }}
                        onPointerDown={(e) => onHandleDown(e, o, h)}
                      />
                    );
                  })}
                {on && selected.length === 1 && o.kind === 'chart' && host.setAggregate && (
                  <QuickAggregate host={host} object={o} />
                )}
              </div>
            );
          })}
        </div>
      ))}
      {draw}
    </div>
  );
}

/** How small a drag may make the object `name`: a chart keeps room to be read. */
function minSize(host: ObjectLayerHost, name: string, box: SheetBox): { width: number; height: number } {
  const object = host.objects.peek().find((o) => o.name === name);
  if (object?.kind !== 'chart') return { width: MIN_DRAG_SIZE, height: MIN_DRAG_SIZE };
  return {
    width: Math.min(MIN_CHART_SIZE.width, box.width),
    height: Math.min(MIN_CHART_SIZE.height, box.height),
  };
}

/**
 * A chart's text, markers and gaps scale with its width (PRD §8.18): full size from 480 px, down
 * in proportion to 60% at 288 px, and 60% below that.
 */
export function chartScale(width: number): number {
  return Math.min(1, Math.max(0.6, width / 480));
}

function ObjectContent(props: {
  host: ObjectLayerHost;
  object: SheetObject;
  width: number;
  height: number;
  dark: boolean | undefined;
}) {
  const { host, object, width, height } = props;
  const own = host.content?.(object, width, height);
  if (own !== undefined) return <>{own}</>;
  if (object.kind === 'chart') {
    // Drawn larger and shrunk, so everything in it shrinks together.
    const scale = chartScale(width);
    return (
      <div class="cs-object-chart" style={{ transform: scale < 1 ? `scale(${scale})` : undefined }}>
        <ChartSvg
          chart={host.chart(object)}
          width={width / scale}
          height={height / scale}
          dark={props.dark}
        />
      </div>
    );
  }
  // A small box shows the icon alone, a tiny one only its dashed border.
  const kind = object.kind === 'kept' ? object.kept : 'object';
  const label = KEPT_LABELS[kind] ?? 'Object';
  return (
    <div class="cs-object-kept-label" title={label}>
      {width >= 20 && height >= 16 && <Icon name={KEPT_ICONS[kind] ?? 'square-dashed'} />}
      {width >= 110 && height >= 24 && <span>{label}</span>}
    </div>
  );
}
