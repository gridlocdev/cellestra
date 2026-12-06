import type { ReadonlySignal } from '@preact/signals';
import { useRef, useState } from 'preact/hooks';
import { DEFAULT_TEXT_BOX_HEIGHT, DEFAULT_TEXT_BOX_WIDTH, type ObjectFrame } from '@cellestra/core';
import type { Rect, Viewport } from '../grid/viewport.ts';
import { frameOf, MIN_DRAG_SIZE, sheetPoint } from './objectView.ts';

/** How far the pointer moves before a press draws rather than clicks, in screen px. */
const CLICK_SLOP = 4;

/** The frame a press from `a` to `b` (layer px) draws: the default box for a click (PRD §8.22). */
export function drawnFrame(
  v: Viewport,
  a: { x: number; y: number },
  b: { x: number; y: number },
): ObjectFrame {
  const from = sheetPoint(v, a.x, a.y);
  if (Math.abs(b.x - a.x) < CLICK_SLOP && Math.abs(b.y - a.y) < CLICK_SLOP)
    return frameOf(v, { ...from, width: DEFAULT_TEXT_BOX_WIDTH, height: DEFAULT_TEXT_BOX_HEIGHT });
  const to = sheetPoint(v, b.x, b.y);
  return frameOf(v, {
    left: Math.min(from.left, to.left),
    top: Math.min(from.top, to.top),
    width: Math.max(MIN_DRAG_SIZE, Math.abs(to.left - from.left)),
    height: Math.max(MIN_DRAG_SIZE, Math.abs(to.top - from.top)),
  });
}

/**
 * Insert ▸ Text Box with a mouse (PRD §8.22): a crosshair over the grid. Dragging draws the box, a
 * click makes the default one there, and Esc (or anything that takes the keyboard away) cancels.
 */
export function TextBoxDraw({
  viewport,
  done,
}: {
  readonly viewport: ReadonlySignal<Viewport | null>;
  /** The frame drawn, or null when drawing was cancelled. */
  done(frame: ObjectFrame | null): void;
}) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const local = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  return (
    <div
      class="cs-objects-draw"
      tabIndex={-1}
      role="application"
      aria-label="Drag to draw a text box, or press Escape to cancel"
      ref={(el) => el?.focus({ preventScroll: true })}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
        const at = local(e);
        start.current = { id: e.pointerId, ...at };
        setRect({ ...at, w: 0, h: 0 });
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s || s.id !== e.pointerId) return;
        const at = local(e);
        setRect({
          x: Math.min(s.x, at.x),
          y: Math.min(s.y, at.y),
          w: Math.abs(at.x - s.x),
          h: Math.abs(at.y - s.y),
        });
      }}
      onPointerUp={(e) => {
        const s = start.current;
        const v = viewport.peek();
        if (!s || s.id !== e.pointerId || !v) return;
        start.current = null;
        setRect(null);
        done(drawnFrame(v, s, local(e)));
      }}
      onPointerCancel={() => {
        start.current = null;
        setRect(null);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key !== 'Escape') return;
        e.preventDefault();
        done(null);
      }}
      onBlur={() => done(null)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* The crosshair only shows over the sheet, and the pointer starts on the ribbon. */}
      {!rect && (
        <p class="cs-objects-draw-hint" aria-hidden="true">
          Drag on the sheet to draw a text box, or click for the default size. Esc cancels.
        </p>
      )}
      {rect && (
        <div
          class="cs-objects-draw-box"
          style={{ left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` }}
        />
      )}
    </div>
  );
}
