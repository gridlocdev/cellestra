/** A point a finger touches, in client px. */
export interface Finger {
  readonly clientX: number;
  readonly clientY: number;
}

/**
 * Two fingers pinching the grid (PRD §6.9): each move gives the zoom factor since the last one, the
 * ratio of the fingers' spread now to their spread then.
 */
export class Pinch {
  #spread = 0;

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
    return last > 0 && spread > 0 ? spread / last : null;
  }

  /** Whether two fingers are down and pinching. */
  get active(): boolean {
    return this.#spread > 0;
  }
}
