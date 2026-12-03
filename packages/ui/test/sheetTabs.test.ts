import { describe, expect, it } from 'vitest';
import { stripItems } from '../src/components/SheetTabs.tsx';

describe('stripItems', () => {
  it('draws each group run as one place, in the run’s place', () => {
    const groups = [
      { name: 'Q1', color: null, first: 1, last: 3 },
      { name: 'Solo', color: null, first: 5, last: 5 },
    ];
    const items = stripItems(6, groups).map((i) => (i.kind === 'sheet' ? i.index : i.group.name));
    expect(items).toEqual([0, 'Q1', 4, 'Solo']);
    expect(stripItems(2, []).map((i) => i.kind)).toEqual(['sheet', 'sheet']);
  });
});
