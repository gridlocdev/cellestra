import { describe, expect, it } from 'vitest';
import { BackStack } from '../src/components/backStack.ts';

describe('Back closes the top layer', () => {
  const harness = () => {
    const calls: string[] = [];
    const stack = new BackStack({ push: () => calls.push('push'), back: () => calls.push('back') }, () =>
      calls.push('closeTop'),
    );
    return { calls, stack };
  };

  it('holds one history entry per open layer, and Back closes the top one', () => {
    const { calls, stack } = harness();
    stack.layers(2);
    expect(calls).toEqual(['push', 'push']);
    stack.popped();
    expect(calls.at(-1)).toBe('closeTop');
    stack.layers(1); // the app closed the layer Back asked for
    expect(calls.filter((c) => c === 'back')).toEqual([]);
  });

  it('gives back the entry of a layer the app closed itself, and its popstate closes nothing', () => {
    const { calls, stack } = harness();
    stack.layers(1);
    stack.layers(0);
    expect(calls).toEqual(['push', 'back']);
    stack.popped();
    expect(calls).toEqual(['push', 'back']);
  });

  it('never goes back past the app when a layer opens before the last one’s entry is given back', () => {
    // A browser's history: back() lands later, as a popstate, and a push made before it lands is the entry it
    // takes away.
    let entries = 1;
    let pending = 0;
    const push = () => {
      if (pending > 0) throw new Error('pushed while a back is still to land');
      entries++;
    };
    const stack = new BackStack({ push, back: () => pending++ }, () => undefined);
    const land = () => {
      while (pending > 0) {
        pending--;
        entries--;
        stack.popped();
      }
    };
    stack.layers(1); // a sheet tab's menu
    stack.layers(0); // it closes, and runs Rename…
    stack.layers(1); // whose dialog opens at once
    land();
    expect(entries).toBe(2);
    stack.layers(0);
    land();
    expect(entries).toBe(1);
  });

  it('ignores Back with nothing open', () => {
    const { calls, stack } = harness();
    stack.popped();
    expect(calls).toEqual([]);
  });
});
