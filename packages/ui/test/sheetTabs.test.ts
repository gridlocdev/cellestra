import { describe, expect, it } from 'vitest';
import { gapBefore, stripDrop, stripItems } from '../src/components/sheetStrip.ts';

const groups = [
  { name: 'Q1', color: null, first: 1, last: 3 },
  { name: 'Solo', color: null, first: 5, last: 5 },
];

describe('stripItems', () => {
  it('draws each group run as one place, in the run’s place', () => {
    const items = stripItems(6, groups).map((i) => (i.kind === 'sheet' ? i.index : i.group.name));
    expect(items).toEqual([0, 'Q1', 4, 'Solo']);
    expect(stripItems(2, []).map((i) => i.kind)).toEqual(['sheet', 'sheet']);
  });
});

describe('dropping on the strip', () => {
  // Strip items: 0 = sheet 0, 1 = Q1 (sheets 1–3), 2 = sheet 4, 3 = Solo (sheet 5).
  const items = stripItems(6, groups);

  it('offers the gaps between strip items, so a run is never split', () => {
    const tab = { kind: 'sheet', index: 4 } as const;
    expect(stripDrop(items, tab, 0, 0.2)).toEqual({ kind: 'gap', gap: 0 });
    expect(stripDrop(items, tab, 1, 0.1)).toEqual({ kind: 'gap', gap: 1 });
    expect(stripDrop(items, tab, 3, 0.9)).toEqual({ kind: 'gap', gap: 4 });
    expect(gapBefore(items, 1)).toBe(1); // before Q1's first sheet
    expect(gapBefore(items, 2)).toBe(4);
    expect(gapBefore(items, 4)).toBeNull(); // the end
  });

  it('a tab over the middle of a group tab joins the group; a group tab or row never does', () => {
    expect(stripDrop(items, { kind: 'sheet', index: 0 }, 1, 0.5)).toEqual({ kind: 'into', name: 'Q1' });
    expect(stripDrop(items, { kind: 'group', name: 'Solo' }, 1, 0.4)).toEqual({ kind: 'gap', gap: 1 });
    expect(stripDrop(items, { kind: 'row', index: 2 }, 1, 0.6)).toEqual({ kind: 'gap', gap: 2 });
  });

  it('offers nothing on either side of the dragged tab, where it would stay put', () => {
    expect(stripDrop(items, { kind: 'sheet', index: 4 }, 2, 0.2)).toBeNull();
    expect(stripDrop(items, { kind: 'sheet', index: 4 }, 1, 0.9)).toBeNull();
    expect(stripDrop(items, { kind: 'group', name: 'Q1' }, 0, 0.9)).toBeNull();
    // A row leaves its group from either side of its group tab.
    expect(stripDrop(items, { kind: 'row', index: 2 }, 1, 0.1)).toEqual({ kind: 'gap', gap: 1 });
  });
});
