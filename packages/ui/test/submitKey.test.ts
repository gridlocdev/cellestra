import { describe, expect, it } from 'vitest';
import { isSubmitKey } from '../src/components/submitKey.ts';

const key = (mods: Partial<KeyboardEvent> = {}) =>
  ({
    key: 'Enter',
    keyCode: 13,
    isComposing: false,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    ...mods,
  }) as KeyboardEvent;

describe('isSubmitKey', () => {
  it('is ⌘Enter on macOS and Ctrl+Enter elsewhere', () => {
    expect(isSubmitKey(key({ metaKey: true }), true)).toBe(true);
    expect(isSubmitKey(key({ ctrlKey: true }), true)).toBe(false);
    expect(isSubmitKey(key({ ctrlKey: true }), false)).toBe(true);
    expect(isSubmitKey(key({ metaKey: true }), false)).toBe(false);
  });

  it('leaves plain Enter, other chords and IME composition alone', () => {
    expect(isSubmitKey(key(), true)).toBe(false);
    expect(isSubmitKey(key({ metaKey: true, shiftKey: true }), true)).toBe(false);
    expect(isSubmitKey(key({ metaKey: true, altKey: true }), true)).toBe(false);
    expect(isSubmitKey(key({ metaKey: true, isComposing: true }), true)).toBe(false);
    expect(isSubmitKey(key({ metaKey: true, keyCode: 229 }), true)).toBe(false);
    expect(isSubmitKey(key({ key: 'a', metaKey: true }), true)).toBe(false);
  });
});
