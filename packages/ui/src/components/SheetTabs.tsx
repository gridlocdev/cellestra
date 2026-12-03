import { Argb, type ArgbColor } from '@cellestra/core';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { SheetGroupView } from '../session/workbookSession.ts';
import { Icon } from './Icon.tsx';
import { region } from './regions.ts';
import { followFocus, ROVING_GROUP, rovingItem, rovingStep, takeFocus } from './roving.ts';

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
  readonly onMove: (from: number, to: number) => void;
  readonly onMenu: (index: number, x: number, y: number) => void;
  /** The sheet groups (PRD §8.20): each run is drawn as one group tab whose sheets open in a list. */
  readonly groups?: readonly SheetGroupView[];
  readonly onGroupMenu?: (name: string, x: number, y: number) => void;
  /** The group list's last row: a new sheet at the end of the group. */
  readonly onAddToGroup?: (name: string) => void;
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

/**
 * Sheet tabs: click to switch, double-click to rename, drag to reorder, right-click for more. One Tab
 * stop, the active sheet's tab; ← → Home End switch sheets from there.
 */
export function SheetTabs(props: SheetTabsProps) {
  const [renaming, setRenaming] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  /** The group whose list is open, by name, and the group tab it opens from. */
  const [open, setOpen] = useState<{ name: string; anchor: HTMLElement } | null>(null);
  const groupTabs = useRef(new Map<string, HTMLElement>());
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
        onKeyDown={(e) => {
          const target = e.target as HTMLElement;
          if (renaming !== null || !target.matches('.cs-tab')) return;
          const here = items[current];
          if (e.key === 'ArrowUp' && here?.kind === 'group') {
            e.preventDefault();
            setOpen({ name: here.group.name, anchor: target });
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
        {items.map((item) => {
          if (item.kind === 'group') {
            const g = item.group;
            const active = g.first <= props.active && props.active <= g.last;
            const count = g.last - g.first + 1;
            const shown = active ? props.names[props.active] : undefined;
            return (
              <button
                key={`group-${g.name}`}
                class="cs-tab cs-group-tab"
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
                onClick={(e) =>
                  open?.name === g.name ? close(false) : setOpen({ name: g.name, anchor: e.currentTarget })
                }
                onContextMenu={(e) => {
                  e.preventDefault();
                  props.onGroupMenu?.(g.name, e.clientX, e.clientY);
                }}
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
              class="cs-tab"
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
              onDragStart={() => setDragFrom(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom !== null && dragFrom !== i) props.onMove(dragFrom, i);
                setDragFrom(null);
              }}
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
        <button class="cs-btn" title="Add sheet" aria-label="Add sheet" onClick={props.onAdd}>
          <Icon name="plus" />
        </button>
        {error && (
          <span class="cs-status" style={{ color: 'var(--cs-danger)' }}>
            {error}
          </span>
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
        />
      )}
    </>
  );
}

/**
 * A group's sheets as a list that opens upwards from its group tab: a swatch, the name and a tick on
 * the sheet showing, then Add Sheet to Group. ↑ ↓ Home End move, Enter or Space shows a sheet, Esc or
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
  return (
    <div
      ref={list}
      class="cs-group-list"
      style={{
        left: `${rect.left}px`,
        bottom: `${window.innerHeight - rect.top + 4}px`,
        maxHeight: `${Math.max(rect.top - 8, 80)}px`,
      }}
      {...ROVING_GROUP}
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
              class="cs-group-row"
              role="option"
              aria-selected={i === props.active}
              {...rovingItem(n === position, takeFocus)}
              onClick={() => props.onPick(i)}
              onContextMenu={(e) => {
                e.preventDefault();
                props.onMenu(i, e.clientX, e.clientY);
              }}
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
      >
        <Icon name="plus" />
        <span class="cs-group-row-name">Add Sheet to Group</span>
      </div>
    </div>
  );
}
