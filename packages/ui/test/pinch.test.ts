import { describe, expect, it } from 'vitest';
import { Pinch } from '../src/grid/pinch.ts';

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
});
