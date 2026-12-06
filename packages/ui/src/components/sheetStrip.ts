// The sheet strip's places and where a drag drops (PRD §6.1): pure, so the tab strip's drag and drop is tested
// without a browser.
import type { SheetGroupView } from '../session/workbookSession.ts';

/** One place in the strip: a sheet's own tab, or a group tab standing for its run. */
export type StripItem =
  | { readonly kind: 'sheet'; readonly index: number }
  | { readonly kind: 'group'; readonly group: SheetGroupView };

/** The strip's places in order: every ungrouped sheet, and one per group in its run's place. */
export function stripItems(count: number, groups: readonly SheetGroupView[]): StripItem[] {
  const items: StripItem[] = [];
  for (let i = 0; i < count; i++) {
    const group = groups.find((g) => g.first === i);
    if (group) {
      items.push({ kind: 'group', group });
      i = group.last;
    } else items.push({ kind: 'sheet', index: i });
  }
  return items;
}

/** Whether a place in the strip holds the sheet at `index`. */
export const holds = (item: StripItem, index: number): boolean =>
  item.kind === 'sheet' ? item.index === index : item.group.first <= index && index <= item.group.last;

/** What is being dragged: a tab, a group tab (its whole run) or a row of a group list. */
export type StripDrag =
  | { readonly kind: 'sheet'; readonly index: number }
  | { readonly kind: 'group'; readonly name: string }
  | { readonly kind: 'row'; readonly index: number };

/**
 * Where a drag over the strip lands: the gap before strip item `gap` (`items.length`: after the last),
 * or into a group. Gaps between strip items are the only places offered, so every run stays whole.
 */
export type StripDrop =
  { readonly kind: 'gap'; readonly gap: number } | { readonly kind: 'into'; readonly name: string };

/**
 * The drop for a drag over strip item `over`, `fraction` of the way across it: its left or right
 * side, or, for a tab over a group tab's middle half, into that group. Null where nothing would move
 * (either side of the dragged tab itself).
 */
export function stripDrop(
  items: readonly StripItem[],
  drag: StripDrag,
  over: number,
  fraction: number,
): StripDrop | null {
  const item = items[over];
  if (!item) return null;
  if (item.kind === 'group' && drag.kind === 'sheet' && fraction > 0.25 && fraction < 0.75)
    return { kind: 'into', name: item.group.name };
  const gap = fraction < 0.5 ? over : over + 1;
  const from = items.findIndex((it) =>
    drag.kind === 'sheet'
      ? it.kind === 'sheet' && it.index === drag.index
      : drag.kind === 'group' && it.kind === 'group' && it.group.name === drag.name,
  );
  if (from >= 0 && (gap === from || gap === from + 1)) return null;
  return { kind: 'gap', gap };
}

/** The sheet a gap comes before (a group's first sheet), or null for the gap after the last item. */
export function gapBefore(items: readonly StripItem[], gap: number): number | null {
  const item = items[gap];
  return item === undefined ? null : item.kind === 'sheet' ? item.index : item.group.first;
}

/** Whether two drop targets are the same place. */
export const sameDrop = (a: StripDrop, b: StripDrop): boolean =>
  a.kind === 'gap' ? b.kind === 'gap' && a.gap === b.gap : b.kind === 'into' && a.name === b.name;
