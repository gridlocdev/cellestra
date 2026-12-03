/** A point a finger touches, in client px. */
export interface Finger {
  readonly clientX: number;
  readonly clientY: number;
}

/**
 * Two fingers pinching the grid (PRD §6.9): each move gives the zoom factor since the last one, the
 * ratio of the fingers' spread now to their spread then, and the point between the fingers.
 */
export class Pinch {
  #spread = 0;
  #centre: Finger = { clientX: 0, clientY: 0 };

  /** The fingers down now: the factor to zoom by since the last call, or null when there is none. */
  move(fingers: ArrayLike<Finger>): number | null {
    if (fingers.length < 2) {
      this.#spread = 0;
      return null;
    }
    const a = fingers[0]!;
    const b = fingers[1]!;
    const spread = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
    const last = this.#spread;
    this.#spread = spread;
    this.#centre = { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 };
    return last > 0 && spread > 0 ? spread / last : null;
  }

  /** Whether two fingers are down and pinching. */
  get active(): boolean {
    return this.#spread > 0;
  }

  /** The point between the two fingers at the last move, in client px. */
  get centre(): Finger {
    return this.#centre;
  }
}

/**
 * The scroll offset (unzoomed px) that keeps the same spot of the sheet under a point on screen
 * when the zoom changes: `focus` is how far the point lies past the start of the scrolling pane,
 * in screen px, before (`from`) and after (`to`) the zoom.
 */
export function anchorScroll(
  scroll: number,
  focus: { from: number; to: number },
  zoom: { from: number; to: number },
): number {
  return Math.max(0, scroll + Math.max(0, focus.from) / zoom.from - Math.max(0, focus.to) / zoom.to);
}
