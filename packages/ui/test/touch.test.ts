import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frameOf, LONG_PRESS_MS, LongPress, movedTooFar } from '../src/components/touch.ts';

/** A pointer event as the handlers read it. */
const pointer = (pointerType: string, x = 10, y = 10, pointerId = 1) =>
  ({ pointerType, isPrimary: true, pointerId, clientX: x, clientY: y }) as PointerEvent;

const click = () => ({ preventDefault: vi.fn(), stopPropagation: vi.fn() }) as unknown as MouseEvent;

describe('LongPress', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('opens after a finger rests, at its point, and swallows the click that follows', () => {
    const held = vi.fn();
    const on = new LongPress().on(held);
    on.onPointerDown(pointer('touch', 30, 40));
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(held).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(held).toHaveBeenCalledWith(30, 40);
    on.onPointerUp(pointer('touch', 30, 40));
    const first = click();
    on.onClickCapture(first);
    expect(first.preventDefault).toHaveBeenCalled();
    const next = click();
    on.onClickCapture(next);
    expect(next.preventDefault).not.toHaveBeenCalled();
  });

  it('does nothing for a tap, a scroll or a mouse', () => {
    const held = vi.fn();
    const on = new LongPress().on(held);
    on.onPointerDown(pointer('touch'));
    on.onPointerUp(pointer('touch'));
    on.onPointerDown(pointer('touch', 10, 10));
    on.onPointerMove(pointer('touch', 10, 30));
    on.onPointerDown(pointer('mouse'));
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    expect(held).not.toHaveBeenCalled();
    const tap = click();
    on.onClickCapture(tap);
    expect(tap.preventDefault).not.toHaveBeenCalled();
  });

  it('stop() drops a press in progress', () => {
    const held = vi.fn();
    const press = new LongPress();
    press.on(held).onPointerDown(pointer('touch'));
    press.stop();
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(held).not.toHaveBeenCalled();
  });
});

describe('movedTooFar', () => {
  it('lets a finger wobble a little before it counts as moving', () => {
    expect(movedTooFar(0, 0, 3, 4)).toBe(false);
    expect(movedTooFar(0, 0, 6, 8)).toBe(true);
  });
});

describe('frameOf', () => {
  it('fills the window when there is no visual viewport', () => {
    expect(frameOf(844, null)).toEqual({ height: 844, top: 0, keyboard: false, short: false });
  });

  it('fills what the keyboard leaves, and tells a keyboard from a browser bar', () => {
    expect(frameOf(844, { height: 600, pageTop: 20 })).toEqual({
      height: 600,
      top: 20,
      keyboard: true,
      short: false,
    });
    expect(frameOf(844, { height: 790, pageTop: 0 })).toEqual({
      height: 790,
      top: 0,
      keyboard: false,
      short: false,
    });
  });

  it('is short when the keyboard leaves an iPad on its side little room', () => {
    // An iPad mini on its side: 744 px tall, about 400 of them keyboard.
    expect(frameOf(744, { height: 340, pageTop: 0 }).short).toBe(true);
    // A short window with no keyboard is not.
    expect(frameOf(500, { height: 500, pageTop: 0 }).short).toBe(false);
  });
});
