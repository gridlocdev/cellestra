import { describe, expect, it } from 'vitest';
import { wholeLines } from '../src/app/controller.ts';

describe('wholeLines', () => {
  it('reads whole columns and whole rows, as the Name Box shows them', () => {
    expect(wholeLines('B:B')?.toString()).toBe('B1:B1048576');
    expect(wholeLines('$d:b')?.toString()).toBe('B1:D1048576');
    expect(wholeLines('5:2')?.toString()).toBe('A2:XFD5');
  });

  it('leaves everything else alone', () => {
    for (const text of ['B1:C2', 'B', '0:3', 'A:XFE', '2:1048577', 'Sales'])
      expect(wholeLines(text)).toBeNull();
  });
});
