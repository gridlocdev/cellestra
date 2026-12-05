import { describe, expect, it } from 'vitest';
import { handleInPane, handlePoint } from '../src/objects/objectView.ts';

describe('handleInPane', () => {
  const pane = { w: 600, h: 400 };
  const box = { x: 0, y: 0, w: 200, h: 100 };

  it('leaves a handle on its point when the whole handle shows in the pane', () => {
    expect(handleInPane(handlePoint(box, 'nw'), { x: 50, y: 50 }, pane, 8)).toEqual({ x: 0, y: 0 });
    expect(handleInPane(handlePoint(box, 'se'), { x: 50, y: 50 }, pane, 8)).toEqual({ x: 200, y: 100 });
  });

  it('moves a handle in where the object meets the headers, at the pane’s top-left', () => {
    expect(handleInPane(handlePoint(box, 'nw'), { x: 0, y: 0 }, pane, 8)).toEqual({ x: 4, y: 4 });
    expect(handleInPane(handlePoint(box, 'n'), { x: 0, y: 0 }, pane, 12)).toEqual({ x: 100, y: 6 });
  });

  it('leaves a handle well outside the pane where it is, clipped, not on the middle of the object', () => {
    // Scrolled partly out of the pane at the left.
    expect(handleInPane(handlePoint(box, 'w'), { x: -30, y: 10 }, pane, 8)).toEqual({ x: 0, y: 50 });
    // Running under a panel at the right: the right-hand handles stay at the far edge.
    expect(handleInPane(handlePoint(box, 'e'), { x: 570, y: 10 }, pane, 12)).toEqual({ x: 200, y: 50 });
  });

  it('moves a handle in at the pane’s right and bottom edges', () => {
    expect(handleInPane(handlePoint(box, 'se'), { x: 400, y: 300 }, pane, 8)).toEqual({ x: 196, y: 96 });
  });

  it('leaves a pane too small for a handle alone', () => {
    expect(handleInPane(handlePoint(box, 'nw'), { x: 0, y: 0 }, { w: 6, h: 6 }, 8)).toEqual({ x: 0, y: 0 });
  });
});
