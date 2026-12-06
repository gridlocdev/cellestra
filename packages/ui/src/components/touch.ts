/**
 * Touch screens (PRD §6.9): the phone-width, finger and keyboard signals, and a long press that
 * opens the same menu as a right-click. A mouse or pen never starts a long press; it keeps right-click.
 */
import { signal, type ReadonlySignal } from '@preact/signals';
import { after } from '../schedule.ts';

/**
 * A phone: narrower than 600 px, or a touch screen under 500 px tall (a phone on its side, where the ribbon
 * would leave the grid no room). Menus and lists open as bottom sheets. Matches the stylesheet.
 */
export const PHONE_QUERY = '(max-width: 600px), (pointer: coarse) and (max-height: 500px)';
/** How long a finger rests on an item before its menu opens. */
export const LONG_PRESS_MS = 500;
/** How far a finger moves before it is a scroll or a drag rather than a long press. */
export const SLOP_PX = 8;

function watch(query: string): ReadonlySignal<boolean> {
  const matches = signal(false);
  if (typeof matchMedia !== 'function') return matches;
  const media = matchMedia(query);
  matches.value = media.matches;
  media.addEventListener('change', (e) => (matches.value = e.matches));
  return matches;
}

/** True while the window is phone width. */
export const phone = watch(PHONE_QUERY);

/** A pointer as broad as a finger: touch sizes and no shortcut hints, at any width (an iPad too). */
export const COARSE_QUERY = '(pointer: coarse)';
/** True while the main pointer is a finger. */
export const coarse = watch(COARSE_QUERY);

/**
 * Attributes for a field that takes formulas, references or names: no autocorrect, capitals, curly quotes or
 * spelling marks. `autoCorrect` is camel-cased so Preact sets the attribute: Chromium's `autocorrect` property
 * is a boolean, and the string "off" would turn it on.
 */
export const PLAIN_FIELD = {
  spellcheck: false,
  autocomplete: 'off',
  autoCorrect: 'off',
  autocapitalize: 'off',
} as const;

/** A visual viewport this much shorter than the window means the on-screen keyboard is up, not a browser bar. */
export const KEYBOARD_MIN_PX = 100;
/**
 * Under this height with the keyboard up (an iPad on its side), the ribbon folds to one row and its buttons
 * wait for a tab to be tapped, or the grid would have no room left to show what is typed into.
 */
export const SHORT_FRAME_PX = 560;

/** The part of the page the app fills: what the on-screen keyboard leaves showing. */
export interface Frame {
  /** Its height, in px. */
  readonly height: number;
  /** How far down the page it starts, in px. */
  readonly top: number;
  /** Whether the keyboard is up. */
  readonly keyboard: boolean;
  /** Whether the keyboard is up and leaves less than `SHORT_FRAME_PX`. */
  readonly short: boolean;
}

/**
 * The frame, from the layout viewport's height (which the keyboard doesn't change) and the visual viewport (null
 * where there is none).
 */
export function frameOf(
  windowHeight: number,
  viewport: { readonly height: number; readonly pageTop: number } | null,
): Frame {
  if (!viewport) return { height: windowHeight, top: 0, keyboard: false, short: false };
  const keyboard = windowHeight - viewport.height >= KEYBOARD_MIN_PX;
  return {
    height: viewport.height,
    top: viewport.pageTop,
    keyboard,
    short: keyboard && viewport.height < SHORT_FRAME_PX,
  };
}

const up = signal(false);
/** True while the on-screen keyboard is up. */
export const keyboardUp: ReadonlySignal<boolean> = up;
const short = signal(false);
/** True while the keyboard is up and leaves the app less than `SHORT_FRAME_PX` (PRD §6.9). */
export const keyboardShort: ReadonlySignal<boolean> = short;
const shows = signal(0);
/** Counts the times the keyboard has come up, so a choice made while it was up can end when it goes down. */
export const keyboardShows: ReadonlySignal<number> = shows;

/**
 * Keeps `--cs-frame-height` and `--cs-frame-top` on the root element in step with the visual viewport (PRD
 * §6.9): a phone's keyboard covers the page without resizing it, so the app sizes itself to what still shows.
 * Returns a function that stops.
 */
export function followKeyboard(): () => void {
  const viewport = typeof visualViewport === 'object' ? visualViewport : null;
  if (!viewport) return () => undefined;
  const root = document.documentElement;
  const update = () => {
    // The layout viewport's height, which the keyboard leaves alone. iOS shrinks `innerHeight` with the keyboard,
    // part of the way and not always before this runs, so measured from it the keyboard could seem down.
    const frame = frameOf(root.clientHeight, viewport);
    root.style.setProperty('--cs-frame-height', `${frame.height}px`);
    root.style.setProperty('--cs-frame-top', `${frame.top}px`);
    if (frame.keyboard && !up.peek()) shows.value++;
    up.value = frame.keyboard;
    short.value = frame.short;
  };
  update();
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  // Turning an iPad or a phone resizes the window, and iOS doesn't always tell the visual viewport.
  addEventListener('resize', update);
  return () => {
    viewport.removeEventListener('resize', update);
    viewport.removeEventListener('scroll', update);
    removeEventListener('resize', update);
    root.style.removeProperty('--cs-frame-height');
    root.style.removeProperty('--cs-frame-top');
    up.value = false;
    short.value = false;
  };
}

/** How long after a finger lifts its tap's click can still arrive. */
const TAP_CLICK_MS = 400;

/**
 * Swallow the click a finger's tap sends after it lifts. A tap that opens something under the finger (a
 * chart's panel) would otherwise have that click land on it, as if the new thing had been tapped too.
 */
export function swallowTapClick(): void {
  const stop = () => {
    removeEventListener('click', swallow, true);
    cancel();
  };
  const swallow = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    stop();
  };
  addEventListener('click', swallow, true);
  const cancel = after(TAP_CLICK_MS, stop);
}

/** Whether a finger that started at (x0, y0) and is now at (x, y) has moved too far to be held still. */
export const movedTooFar = (x0: number, y0: number, x: number, y: number): boolean =>
  Math.hypot(x - x0, y - y0) >= SLOP_PX;

/** Pointer handlers for one item, to spread on its element. */
export interface HoldHandlers {
  onPointerDown(e: PointerEvent): void;
  onPointerMove(e: PointerEvent): void;
  onPointerUp(e: PointerEvent): void;
  onPointerCancel(e: PointerEvent): void;
  onClickCapture(e: MouseEvent): void;
}

/**
 * Long presses on a set of items, such as the tabs of a strip: one finger at a time. The click that
 * follows a long press is swallowed, so the item doesn't also act as if tapped.
 */
export class LongPress {
  #id = -1;
  #x = 0;
  #y = 0;
  #cancel: (() => void) | null = null;
  #swallow = false;

  /** Handlers that call `onHold` with the finger's point once it has rested `LONG_PRESS_MS`. */
  on(onHold: (x: number, y: number) => void): HoldHandlers {
    return {
      onPointerDown: (e) => {
        this.#swallow = false;
        if (e.pointerType !== 'touch' || !e.isPrimary) return;
        this.#stop();
        this.#id = e.pointerId;
        this.#x = e.clientX;
        this.#y = e.clientY;
        const x = e.clientX;
        const y = e.clientY;
        this.#cancel = after(LONG_PRESS_MS, () => {
          this.#cancel = null;
          this.#id = -1;
          this.#swallow = true;
          onHold(x, y);
        });
      },
      onPointerMove: (e) => {
        if (e.pointerId === this.#id && movedTooFar(this.#x, this.#y, e.clientX, e.clientY)) this.#stop();
      },
      onPointerUp: (e) => {
        if (e.pointerId === this.#id) this.#stop();
      },
      onPointerCancel: (e) => {
        if (e.pointerId === this.#id) this.#stop();
      },
      onClickCapture: (e) => {
        if (!this.#swallow) return;
        this.#swallow = false;
        e.preventDefault();
        e.stopPropagation();
      },
    };
  }

  /** Drop a press in progress, as when the strip goes away. */
  stop(): void {
    this.#stop();
  }

  #stop(): void {
    this.#cancel?.();
    this.#cancel = null;
    this.#id = -1;
  }
}
