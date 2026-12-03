import { describe, expect, it } from 'vitest';
import { anchorScroll, Pinch } from '../src/grid/pinch.ts';

const at = (...xs: number[]) => xs.map((x) => ({ clientX: x, clientY: 0 }));

describe('Pinch', () => {
  it('zooms by how far the fingers spread since the last move', () => {
    const p = new Pinch();
    expect(p.move(at(100, 200))).toBeNull();
    expect(p.active).toBe(true);
    expect(p.move(at(100, 300))).toBe(2);
    expect(p.move(at(100, 200))).toBe(0.5);
  });

  it('does nothing with one finger, and starts afresh when a second lands again', () => {
    const p = new Pinch();
    expect(p.move(at(100))).toBeNull();
    expect(p.active).toBe(false);
    p.move(at(100, 200));
    expect(p.move(at(100))).toBeNull();
    expect(p.active).toBe(false);
    expect(p.move(at(0, 400))).toBeNull();
    expect(p.move(at(0, 200))).toBe(0.5);
  });

  it('never divides by fingers on the same spot', () => {
    const p = new Pinch();
    p.move(at(100, 100));
    expect(p.move(at(100, 200))).toBeNull();
  });

  it('knows the point between the fingers', () => {
    const p = new Pinch();
    p.move([
      { clientX: 100, clientY: 40 },
      { clientX: 300, clientY: 80 },
    ]);
    expect(p.centre).toEqual({ clientX: 200, clientY: 60 });
  });
});

describe('anchorScroll', () => {
  it('keeps the spot under the fingers where it is', () => {
    // 200 screen px into the pane at 100% is sheet px 50 + 200; at 200% the same spot needs 150 + 100.
    expect(anchorScroll(50, { from: 200, to: 200 }, { from: 1, to: 2 })).toBe(150);
    expect(anchorScroll(150, { from: 200, to: 200 }, { from: 2, to: 1 })).toBe(50);
  });

  it('follows the pane when frozen columns grow with the zoom', () => {
    // The pane starts 100 px further right after zooming, so the fingers are 100 px less into it.
    expect(anchorScroll(0, { from: 300, to: 200 }, { from: 1, to: 2 })).toBe(200);
  });

  it('never scrolls before the start, and holds the pane edge when the fingers are on a header', () => {
    expect(anchorScroll(10, { from: 20, to: 20 }, { from: 2, to: 1 })).toBe(0);
    expect(anchorScroll(40, { from: -30, to: -30 }, { from: 1, to: 2 })).toBe(40);
  });
});
