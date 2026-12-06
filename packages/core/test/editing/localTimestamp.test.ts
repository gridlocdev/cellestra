import { describe, expect, it } from 'vitest';
import { localTimestamp } from '../../src/editing/localTimestamp.ts';

describe('a comment’s date', () => {
  it('is the local wall-clock time, which reads back as the same time', () => {
    const now = new Date(2026, 11, 6, 13, 1, 5);
    expect(localTimestamp(now)).toBe('2026-12-06T13:01:05');
    expect(new Date(localTimestamp(now)).getTime()).toBe(now.getTime());
  });
});
