/**
 * Back closes what is open over the sheet (PRD §6.9): the browser's Back button and Android's Back each close
 * the top layer (a dialog, the command menu, a menu or sheet, the group list) instead of leaving the app. Each
 * open layer holds one history entry; a layer the app closes itself gives its entry back.
 */
import { effect } from '@preact/signals';

/** The page's history, as far as the stack uses it. */
export interface BackHistory {
  push(): void;
  back(): void;
}

/**
 * Keeps one history entry per open layer, and closes the top layer when Back takes one. `history.back()` lands
 * later, as a `popstate`: until it does, the stack makes no other history moves (a push now would be the entry
 * that back takes away), and once it lands it catches up with the layers open then.
 */
export class BackStack {
  /** History entries the stack holds. */
  #held = 0;
  /** Layers open now. */
  #wanted = 0;
  /** Entries the app gave back itself, whose `popstate` is still to come. */
  #returning = 0;

  readonly #history: BackHistory;
  /** Close the top layer; it was Back. */
  readonly #closeTop: () => void;

  constructor(history: BackHistory, closeTop: () => void) {
    this.#history = history;
    this.#closeTop = closeTop;
  }

  /** How many layers are open now. */
  layers(count: number): void {
    this.#wanted = count;
    this.#sync();
  }

  /** The history went back one entry. */
  popped(): void {
    if (this.#returning > 0) {
      this.#returning--;
      this.#sync();
      return;
    }
    if (this.#held === 0) return;
    this.#held--;
    this.#closeTop();
  }

  #sync(): void {
    if (this.#returning > 0) return;
    while (this.#held < this.#wanted) {
      this.#history.push();
      this.#held++;
    }
    while (this.#held > this.#wanted) {
      this.#held--;
      this.#returning++;
      this.#history.back();
    }
  }
}

/**
 * Starts Back closing layers on this page: `count` reads the signals of what is open, and `closeTop` closes
 * the top one. Returns a function that stops.
 */
export function followBack(count: () => number, closeTop: () => void): () => void {
  const stack = new BackStack(
    {
      push: () => history.pushState({ cellestraLayer: true }, ''),
      back: () => history.back(),
    },
    closeTop,
  );
  const onPop = () => stack.popped();
  addEventListener('popstate', onPop);
  const stop = effect(() => stack.layers(count()));
  return () => {
    stop();
    removeEventListener('popstate', onPop);
  };
}
