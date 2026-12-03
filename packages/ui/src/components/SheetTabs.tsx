import { Argb, type ArgbColor } from '@cellestra/core';
import { useSignal, type Signal } from '@preact/signals';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { SheetGroupView } from '../session/workbookSession.ts';
import { Icon } from './Icon.tsx';
import { Scrim } from './Scrim.tsx';
import { region } from './regions.ts';
import { followFocus, ROVING_GROUP, rovingItem, rovingStep, takeFocus } from './roving.ts';
import { LongPress, phone } from './touch.ts';

/** Scroll a tab into view within the strip, only as far as needed. */
const reveal = (tab: HTMLElement | null): void =>
  tab?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });

/** The active tab: in view, and holding the keyboard when an arrow key moved to it. */
const activeTab = (tab: HTMLElement | null): void => {
  reveal(tab);
  followFocus(tab);
};

export interface SheetTabsProps {
  readonly names: readonly string[];
  /** Each tab's colour, or null; drawn as a bar under the name. */
  readonly colors?: readonly (ArgbColor | null)[];
  readonly active: number;
  /** `keyboard`: an arrow key moved along the strip, and the keyboard stays on the tabs. */
  readonly onSelect: (index: number, via?: 'keyboard') => void;
  readonly onAdd: () => void;
  /** Returns an error message to show, or null when the rename succeeded. */
  readonly onRename: (index: number, name: string) => string | null;
  /** A tab, or a group list row, dragged to just before the sheet at `before` (null: the end). */
  readonly onPlace: (index: number, before: number | null) => void;
  readonly onMenu: (index: number, x: number, y: number) => void;
  /** The sheet groups (PRD §8.20): each run is drawn as one group tab whose sheets open in a list. */
  readonly groups?: readonly SheetGroupView[];
  readonly onGroupMenu?: (name: string, x: number, y: number) => void;
  /** The group whose list is open, by name, when the app wants to see or close it (Back does). */
  readonly listOpen?: Signal<string | null>;
  /** The group list's last row: a new sheet at the end of the group. */
  readonly onAddToGroup?: (name: string) => void;
  /** A group tab dragged: the whole run goes before the sheet at `before` (null: the end). */
  readonly onMoveGroup?: (name: string, before: number | null) => void;
  /** A tab dropped on a group tab joins the end of its run. */
  readonly onDropIntoGroup?: (index: number, name: string) => void;
  /** A group list row dragged to `position` (0-based) within its run. */
  readonly onPlaceInGroup?: (index: number, position: number) => void;
}

/** One place in the strip: a sheet's own tab, or a group tab standing for its run. */
type StripItem =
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

const holds = (item: StripItem, index: number): boolean =>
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

/** Start a drag, as a move. Firefox only starts one that carries data. */
function startDrag(e: DragEvent, label: string): void {
  e.stopPropagation();
  if (!e.dataTransfer) return;
  e.dataTransfer.setData('text/plain', label);
  e.dataTransfer.effectAllowed = 'move';
}

/** Accept a drag over here as a move: the cursor shows it, and a drop will follow. */
function acceptDrag(e: DragEvent): void {
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
}

const sameDrop = (a: StripDrop, b: StripDrop): boolean =>
  a.kind === 'gap' ? b.kind === 'gap' && a.gap === b.gap : b.kind === 'into' && a.name === b.name;

/**
 * Sheet tabs: click to switch, double-click to rename, drag to reorder, right-click for more. One Tab
 * stop, the active sheet's tab; ← → Home End switch sheets from there.
 */
export function SheetTabs(props: SheetTabsProps) {
  const [renaming, setRenaming] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  /** The tab, group tab or list row being dragged, and where it would land on the strip. */
  const [drag, setDrag] = useState<StripDrag | null>(null);
  const [drop, setDrop] = useState<{ at: StripDrop; x: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  /** The group whose list is open, by name, and the group tab it opens from. */
  const ownList = useSignal<string | null>(null);
  const listOpen = props.listOpen ?? ownList;
  const groupTabs = useRef(new Map<string, HTMLElement>());
  const openName = listOpen.value;
  const openAnchor = openName === null ? undefined : groupTabs.current.get(openName);
  const open = openName !== null && openAnchor ? { name: openName, anchor: openAnchor } : null;
  const setOpen = (to: { name: string } | null) => (listOpen.value = to?.name ?? null);
  /** A finger held on a tab, group tab or list row opens its menu, as a right-click does. */
  const hold = useRef(new LongPress()).current;
  const groups = props.groups ?? [];
  const items = stripItems(props.names.length, groups);
  const current = Math.max(
    0,
    items.findIndex((item) => holds(item, props.active)),
  );
  const openGroup = open ? groups.find((g) => g.name === open.name) : undefined;
  /** Close the list, handing the keyboard back to its group tab when it had it. */
  const close = (refocus: boolean) => {
    const name = open?.name;
    setOpen(null);
    if (refocus && name !== undefined) groupTabs.current.get(name)?.focus();
  };
  useEffect(() => {
    if (renaming !== null) input.current?.select();
  }, [renaming]);
  // The strip narrows when the status text beside it grows; keep the active tab showing.
  const resizes = useRef<ResizeObserver | null>(null);
  const watchStrip = useCallback((el: HTMLDivElement | null) => {
    resizes.current?.disconnect();
    resizes.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    resizes.current = new ResizeObserver(() => reveal(el.querySelector('[aria-selected="true"]')));
    resizes.current.observe(el);
  }, []);

  const endDrag = () => {
    setDrag(null);
    setDrop(null);
  };
  /** Show where the drag would land (null: nowhere, and the cursor says so). */
  const showDrop = (e: DragEvent, at: StripDrop | null, x: number) => {
    e.stopPropagation();
    if (!at) {
      setDrop(null);
      return;
    }
    acceptDrag(e);
    if (!drop || !sameDrop(drop.at, at) || drop.x !== x) setDrop({ at, x });
  };
  /** Over strip item `k`: before or after it, or into it when it is a group tab. */
  const dragOverItem = (e: DragEvent, k: number) => {
    if (!drag) return;
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const at = stripDrop(items, drag, k, r.width > 0 ? (e.clientX - r.left) / r.width : 0);
    // The marker sits in the 2px gap on that side of the tab.
    showDrop(e, at, at?.kind === 'gap' && at.gap === k ? el.offsetLeft - 2 : el.offsetLeft + el.offsetWidth);
  };
  /** Over the strip past the tabs: after the last one. */
  const dragOverEnd = (e: DragEvent) => {
    if (!drag) return;
    const tabs = (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(':scope > [role="tab"]');
    const last = tabs[tabs.length - 1];
    const k = items.length - 1;
    const at = last ? stripDrop(items, drag, k, 1) : null;
    showDrop(e, at, last ? last.offsetLeft + last.offsetWidth : 0);
  };
  const dropOnStrip = (e: DragEvent) => {
    if (!drag || !drop) return;
    e.preventDefault();
    const at = drop.at;
    endDrag();
    if (at.kind === 'into') {
      if (drag.kind === 'sheet') props.onDropIntoGroup?.(drag.index, at.name);
      return;
    }
    const before = gapBefore(items, at.gap);
    if (drag.kind === 'group') props.onMoveGroup?.(drag.name, before);
    else {
      if (drag.kind === 'row') setOpen(null);
      props.onPlace(drag.index, before);
    }
  };

  const commit = () => {
    if (renaming === null) return;
    const err = draft.trim() === props.names[renaming] ? null : props.onRename(renaming, draft.trim());
    if (err) setError(err);
    else {
      setRenaming(null);
      setError(null);
    }
  };

  return (
    <>
      <div
        class="cs-tabs"
        role="tablist"
        aria-label="Sheets"
        ref={watchStrip}
        {...ROVING_GROUP}
        {...region('sheets')}
        onDragOver={dragOverEnd}
        onDrop={dropOnStrip}
        onDragLeave={(e) => {
          if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) setDrop(null);
        }}
        onKeyDown={(e) => {
          const target = e.target as HTMLElement;
          if (renaming !== null || !target.matches('.cs-tab')) return;
          const here = items[current];
          if (e.key === 'ArrowUp' && here?.kind === 'group') {
            e.preventDefault();
            setOpen({ name: here.group.name });
            return;
          }
          const next = rovingStep(e, current, items.length, 'horizontal');
          if (next === undefined) return;
          e.preventDefault();
          const item = items[next]!;
          if (next !== current)
            props.onSelect(item.kind === 'sheet' ? item.index : item.group.first, 'keyboard');
        }}
      >
        {items.map((item, k) => {
          if (item.kind === 'group') {
            const g = item.group;
            const active = g.first <= props.active && props.active <= g.last;
            const count = g.last - g.first + 1;
            const shown = active ? props.names[props.active] : undefined;
            return (
              <button
                key={`group-${g.name}`}
                class={`cs-tab cs-group-tab${drag?.kind === 'group' && drag.name === g.name ? ' cs-dragging' : ''}${drop?.at.kind === 'into' && drop.at.name === g.name ? ' cs-drop-into' : ''}`}
                role="tab"
                aria-selected={active}
                aria-haspopup="listbox"
                aria-expanded={open?.name === g.name}
                aria-label={`${g.name}, group of ${count} sheet${count === 1 ? '' : 's'}${shown === undefined ? '' : `, ${shown} showing`}`}
                {...rovingItem(active, activeTab)}
                ref={(el: HTMLElement | null) => {
                  if (el) groupTabs.current.set(g.name, el);
                  else groupTabs.current.delete(g.name);
                  if (active) activeTab(el);
                }}
                onClick={() => (open?.name === g.name ? close(false) : setOpen({ name: g.name }))}
                draggable
                onDragStart={(e) => {
                  startDrag(e, g.name);
                  setOpen(null);
                  setDrag({ kind: 'group', name: g.name });
                }}
                onDragOver={(e) => dragOverItem(e, k)}
                onDragEnd={endDrag}
                onContextMenu={(e) => {
                  e.preventDefault();
                  props.onGroupMenu?.(g.name, e.clientX, e.clientY);
                }}
                {...hold.on((x, y) => props.onGroupMenu?.(g.name, x, y))}
              >
                <span class="cs-group-name cs-tab-name" data-name={g.name}>
                  {g.name}
                </span>
                {shown !== undefined && <span class="cs-group-shown"> · {shown}</span>}
                <span class="cs-group-count" aria-hidden="true">
                  {count}
                </span>
                <Icon name="chevron-up" />
                {g.color !== null && (
                  <span class="cs-tab-color" aria-hidden="true" style={{ background: Argb.toCss(g.color) }} />
                )}
              </button>
            );
          }
          const i = item.index;
          const name = props.names[i]!;
          return renaming === i ? (
            <input
              key={`edit-${i}`}
              ref={input}
              class="cs-tab-input"
              value={draft}
              title={error ?? undefined}
              style={error ? { borderColor: 'var(--cs-danger)' } : undefined}
              onInput={(e) => setDraft((e.target as HTMLInputElement).value)}
              onBlur={() => {
                setRenaming(null);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit();
                else if (e.key === 'Escape') {
                  setRenaming(null);
                  setError(null);
                }
                e.stopPropagation();
              }}
            />
          ) : (
            <button
              key={name}
              class={`cs-tab${drag?.kind === 'sheet' && drag.index === i ? ' cs-dragging' : ''}`}
              role="tab"
              aria-selected={i === props.active}
              // The active sheet's tab comes into view, also when there are more tabs than fit.
              {...rovingItem(i === props.active, activeTab)}
              draggable
              onClick={() => props.onSelect(i)}
              onDblClick={() => {
                setDraft(name);
                setRenaming(i);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                props.onMenu(i, e.clientX, e.clientY);
              }}
              {...hold.on((x, y) => props.onMenu(i, x, y))}
              onDragStart={(e) => {
                startDrag(e, name);
                setOpen(null);
                setDrag({ kind: 'sheet', index: i });
              }}
              onDragOver={(e) => dragOverItem(e, k)}
              onDragEnd={endDrag}
            >
              <span class="cs-tab-name" data-name={name}>
                {name}
              </span>
              {props.colors?.[i] != null && (
                <span
                  class="cs-tab-color"
                  aria-hidden="true"
                  style={{ background: Argb.toCss(props.colors[i]!) }}
                />
              )}
            </button>
          );
        })}
        <button class="cs-btn" title="New Sheet" aria-label="New Sheet" onClick={props.onAdd}>
          <Icon name="plus" />
        </button>
        {error && (
          <span class="cs-status" style={{ color: 'var(--cs-danger)' }}>
            {error}
          </span>
        )}
        {drop?.at.kind === 'gap' && (
          <span class="cs-drop-marker" aria-hidden="true" style={{ left: `${drop.x}px` }} />
        )}
      </div>
      {open && openGroup && (
        <GroupList
          group={openGroup}
          anchor={open.anchor}
          names={props.names}
          colors={props.colors}
          active={props.active}
          onPick={(index, via) => {
            props.onSelect(index, via);
            close(via === 'keyboard');
          }}
          onAdd={() => {
            close(false);
            props.onAddToGroup?.(openGroup.name);
          }}
          onMenu={props.onMenu}
          onClose={close}
          drag={drag}
          onDragRow={(index) => setDrag(index === null ? null : { kind: 'row', index })}
          onDragEnd={endDrag}
          hold={hold}
          onPlaceInGroup={(index, position) => {
            endDrag();
            props.onPlaceInGroup?.(index, position);
          }}
        />
      )}
    </>
  );
}

/**
 * A group's sheets as a list that opens upwards from its group tab: a swatch, the name and a tick on
 * the sheet showing, then New Sheet in Group. ↑ ↓ Home End move, Enter or Space shows a sheet, Esc or
 * Tab closes. It scrolls when the group is taller than the room above the tab.
 */
function GroupList(props: {
  readonly group: SheetGroupView;
  readonly anchor: HTMLElement;
  readonly names: readonly string[];
  readonly colors: readonly (ArgbColor | null)[] | undefined;
  readonly active: number;
  readonly onPick: (index: number, via?: 'keyboard') => void;
  readonly onAdd: () => void;
  readonly onMenu: (index: number, x: number, y: number) => void;
  readonly onClose: (refocus: boolean) => void;
  readonly drag: StripDrag | null;
  readonly onDragRow: (index: number | null) => void;
  readonly onDragEnd: () => void;
  readonly onPlaceInGroup: (index: number, position: number) => void;
  /** Long presses on the rows, which open a row's menu as a right-click does. */
  readonly hold: LongPress;
}) {
  const { group } = props;
  const count = group.last - group.first + 1;
  const [focus, setFocus] = useState(() =>
    props.active >= group.first && props.active <= group.last ? props.active - group.first : 0,
  );
  const position = Math.min(focus, count); // `count` is the Add row
  const list = useRef<HTMLDivElement>(null);
  const { onClose, anchor } = props;
  const rect = anchor.getBoundingClientRect();
  const color = (i: number) => props.colors?.[i] ?? group.color;
  /** A row being dragged within the list: the gap before row `gap` it would land in (`count`: last). */
  const [rowDrop, setRowDrop] = useState<{ gap: number; y: number } | null>(null);
  const dragging = props.drag?.kind === 'row' ? props.drag.index - group.first : null;
  /** Over row `n` (`count`: the Add row): above or below it, unless that leaves the row where it is. */
  const dragOverRow = (e: DragEvent, n: number) => {
    if (dragging === null) return;
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const gap = n === count || e.clientY - r.top < r.height / 2 ? n : n + 1;
    if (gap === dragging || gap === dragging + 1) {
      setRowDrop(null);
      return;
    }
    acceptDrag(e);
    const y = gap === n ? el.offsetTop - 1 : el.offsetTop + el.offsetHeight - 1;
    if (rowDrop?.gap !== gap || rowDrop.y !== y) setRowDrop({ gap, y });
  };
  return (
    <>
      <Scrim under="list" onClose={() => onClose(false)} />
      <div
        ref={list}
        // On a phone, a bottom sheet across the width; elsewhere, a popover just above its group tab.
        class={`cs-group-list${phone.value ? ' cs-sheet' : ''}`}
        style={
          phone.value
            ? undefined
            : {
                left: `${rect.left}px`,
                bottom: `${window.innerHeight - rect.top + 4}px`,
                maxHeight: `${Math.max(rect.top - 8, 80)}px`,
              }
        }
        {...ROVING_GROUP}
        onDragLeave={(e) => {
          if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) setRowDrop(null);
        }}
        onDrop={(e) => {
          if (dragging === null || !rowDrop) return;
          e.preventDefault();
          e.stopPropagation();
          const gap = rowDrop.gap;
          const to = gap > dragging ? gap - 1 : gap;
          setRowDrop(null);
          // The keyboard follows the dragged row, not the place it left.
          setFocus(to);
          props.onPlaceInGroup(group.first + dragging, to);
        }}
        // A click anywhere else closes the list: it takes the focus away. Its group tab toggles it, and
        // a row's right-click menu keeps the focus here.
        onFocusOut={(e) => {
          const to = e.relatedTarget as Node | null;
          if (to && (list.current?.contains(to) || anchor.contains(to))) return;
          if (to instanceof Element && to.closest('.cs-context-menu')) return;
          const from = e.target as HTMLElement;
          queueMicrotask(() => {
            // The focused row went away (its sheet left the group): stay open, on the current row.
            if (!to && !from.isConnected && list.current?.isConnected)
              list.current.querySelector<HTMLElement>('[data-focused]')?.focus();
            else onClose(false);
          });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' || e.key === 'Tab') {
            e.preventDefault();
            e.stopPropagation();
            onClose(true);
            return;
          }
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            if (position === count) props.onAdd();
            else props.onPick(group.first + position, 'keyboard');
            return;
          }
          const next = rovingStep(e, position, count + 1, 'vertical');
          if (next === undefined) return;
          e.preventDefault();
          e.stopPropagation();
          setFocus(next);
        }}
      >
        <div role="listbox" aria-label={`Sheets in ${group.name}`}>
          {props.names.slice(group.first, group.last + 1).map((name, n) => {
            const i = group.first + n;
            const c = color(i);
            return (
              <div
                key={name}
                class={`cs-group-row${n === dragging ? ' cs-dragging' : ''}`}
                role="option"
                aria-selected={i === props.active}
                {...rovingItem(n === position, takeFocus)}
                onClick={() => props.onPick(i)}
                draggable
                onDragStart={(e) => {
                  startDrag(e, name);
                  props.onDragRow(i);
                }}
                onDragOver={(e) => dragOverRow(e, n)}
                onDragEnd={() => {
                  setRowDrop(null);
                  props.onDragEnd();
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  props.onMenu(i, e.clientX, e.clientY);
                }}
                {...props.hold.on((x, y) => props.onMenu(i, x, y))}
              >
                <span
                  class="cs-tab-swatch"
                  aria-hidden="true"
                  style={c === null ? undefined : { background: Argb.toCss(c) }}
                />
                <span class="cs-group-row-name">{name}</span>
                {i === props.active && <Icon name="check" />}
              </div>
            );
          })}
        </div>
        <div
          class="cs-group-row cs-group-add"
          role="button"
          {...rovingItem(position === count, takeFocus)}
          onClick={props.onAdd}
          onDragOver={(e) => dragOverRow(e, count)}
        >
          <Icon name="plus" />
          <span class="cs-group-row-name">New Sheet in Group</span>
        </div>
        {rowDrop && <span class="cs-drop-marker" aria-hidden="true" style={{ top: `${rowDrop.y}px` }} />}
      </div>
    </>
  );
}
