import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  Icon,
  onScrim,
  phone,
  ROVING_GROUP,
  rovingItem,
  rovingStep,
  Scrim,
  takeFocus,
  type CommandCatalog,
} from '@cellestra/ui';
import type { AppController, ContextZone } from './controller.ts';

/**
 * What each part of the grid offers on right-click, as command ids (`|` is a separator). What removes or
 * clears comes last, in `DANGER`, after a separator: away from the items a finger reaches for most (PRD §6.9).
 */
const MENUS: Record<ContextZone, readonly string[]> = {
  object: [
    'edit.cut',
    'edit.copy',
    'edit.paste',
    'object.duplicate',
    '|',
    'object.bringToFront',
    'object.bringForward',
    'object.sendBackward',
    'object.sendToBack',
  ],
  cell: [
    'edit.cut',
    'edit.copy',
    'edit.paste',
    '|',
    'insert.rowsAbove',
    'insert.columnsLeft',
    '|',
    'format.merge',
    'format.cells',
    '|',
    'edit.comment',
  ],
  columnHeader: [
    'edit.cut',
    'edit.copy',
    'edit.paste',
    '|',
    'insert.columnsLeft',
    'edit.moveColumnsLeft',
    'edit.moveColumnsRight',
    '|',
    'format.columnWidth',
    'data.autofitColumns',
    'format.hideColumns',
    'format.unhideColumns',
    '|',
    'format.cells',
  ],
  rowHeader: [
    'edit.cut',
    'edit.copy',
    'edit.paste',
    '|',
    'insert.rowsAbove',
    'edit.moveRowsUp',
    'edit.moveRowsDown',
    '|',
    'format.rowHeight',
    'format.hideRows',
    'format.unhideRows',
    '|',
    'format.cells',
  ],
};

/** The commands that remove or clear, at the foot of each menu. */
const DANGER: Record<ContextZone, readonly string[]> = {
  object: ['|', 'object.delete'],
  cell: ['|', 'edit.clearFormats', 'edit.delete', 'edit.clearAll'],
  columnHeader: ['|', 'edit.clearFormats', 'edit.delete', 'edit.deleteColumns'],
  rowHeader: ['|', 'edit.clearFormats', 'edit.delete', 'edit.deleteRows'],
};

/** Added to the cell menu when the click lands in a table: its own formatting, ticked when on. */
const TABLE_ITEMS: readonly string[] = ['|', 'data.bandedRows', 'data.headerColumn'];

/** Added to an object's menu when it is a text box (PRD §8.21): its own commands. */
const TEXT_BOX_ITEMS: readonly string[] = ['|', 'object.editText', 'object.formatTextBox'];

/** Added to an object's menu when it is a chart: its panel, which Done on a phone puts away. */
const CHART_ITEMS: readonly string[] = ['|', 'chart.data'];

/** The grid's right-click menu: the catalog's own commands, so titles and shortcuts match the rest. */
export function GridContextMenu({
  app,
  catalog,
}: {
  readonly app: AppController;
  readonly catalog: CommandCatalog;
}) {
  const menu = app.contextMenu.value;
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  // The item the arrow keys are on, among the enabled ones; null until an arrow key is pressed, so a
  // right-click leaves the keyboard on the grid.
  const [current, setCurrent] = useState<number | null>(null);
  const pickable = useRef<readonly string[]>([]);
  // An item acts only on a press that started on it after the menu opened: the finger whose long
  // press opened the menu must not pick whatever is under it as it lifts.
  const pressed = useRef<EventTarget | null>(null);

  const close = () => {
    app.contextMenu.value = null;
    app.grid.current?.focus();
  };

  // Before paint, not after: a key pressed as soon as the menu shows must reach it.
  useLayoutEffect(() => {
    setCurrent(null);
    pressed.current = null;
    if (!menu) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !onScrim(e)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      const count = pickable.current.length;
      // From no item yet, ↑ starts at the bottom and ↓ at the top.
      const from = (c: number | null) => c ?? (e.key === 'ArrowUp' ? 0 : -1);
      if (rovingStep(e, from(null), count, 'vertical') === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      setCurrent((c) => rovingStep(e, from(c), count, 'vertical') ?? c);
    };
    addEventListener('pointerdown', away, true);
    addEventListener('keydown', key, true);
    addEventListener('blur', close);
    return () => {
      removeEventListener('pointerdown', away, true);
      removeEventListener('keydown', key, true);
      removeEventListener('blur', close);
    };
  }, [menu]);

  // Keep the menu on screen: flip it up or left when it would run off the window.
  useLayoutEffect(() => {
    if (!menu) return setAt(null);
    const el = ref.current;
    const w = el?.offsetWidth ?? 220;
    const h = el?.offsetHeight ?? 300;
    setAt({
      x: menu.x + w > innerWidth - 4 ? Math.max(4, menu.x - w) : menu.x,
      y: menu.y + h > innerHeight - 4 ? Math.max(4, menu.y - h) : menu.y,
    });
  }, [menu]);

  if (!menu) return null;
  const { row, column } = app.selection.active.peek();
  const list =
    menu.zone === 'cell' && app.sheet.findValidation(row, column)?.kind === 'list'
      ? ['data.chooseFromList', '|']
      : [];
  const extra =
    menu.zone === 'cell' && app.activeTable
      ? TABLE_ITEMS
      : menu.zone === 'object' && app.textBoxes.target.peek()
        ? TEXT_BOX_ITEMS
        : menu.zone === 'object' && app.charts.target.peek()
          ? CHART_ITEMS
          : [];
  const table = menu.zone === 'cell' && app.activeTable ? ['data.removeTable'] : [];
  const comment = menu.zone === 'cell' && app.sheet.find(row, column)?.comment ? ['edit.deleteComment'] : [];
  const items = [...list, ...MENUS[menu.zone], ...extra, ...DANGER[menu.zone], ...comment, ...table];
  pickable.current = items.filter((id) => {
    const c = id === '|' ? undefined : catalog.get(id);
    return c !== undefined && !c.hidden && catalog.isEnabled(c);
  });
  const focused = current === null ? undefined : pickable.current[current];
  // On a phone, a sheet along the bottom; elsewhere, beside the pointer or the finger.
  const sheet = phone.value;
  return (
    <>
      <Scrim onClose={close} />
      <div
        ref={ref}
        class={`cs-context-menu${sheet ? ' cs-sheet' : ''}`}
        role="menu"
        aria-label={menu.zone === 'object' ? 'Object actions' : 'Cell actions'}
        {...ROVING_GROUP}
        style={
          sheet
            ? undefined
            : {
                left: `${(at ?? menu).x}px`,
                top: `${(at ?? menu).y}px`,
                visibility: at ? 'visible' : 'hidden',
              }
        }
        onContextMenu={(e) => e.preventDefault()}
      >
        {items.map((id, i) => {
          if (id === '|') return <div key={i} class="cs-context-sep" role="separator" />;
          const c = catalog.get(id);
          if (!c || c.hidden) return null;
          const on = c.active?.();
          return (
            <button
              key={id}
              type="button"
              role={on === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={on}
              class="cs-context-item"
              disabled={!catalog.isEnabled(c)}
              {...rovingItem(id === focused, takeFocus)}
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                pressed.current = e.currentTarget;
              }}
              onClick={(e) => {
                // A click from the keyboard (Enter, Space) has no press.
                if (e.detail !== 0 && pressed.current !== e.currentTarget) return;
                close();
                catalog.run(id);
              }}
            >
              <Icon name={c.icon ?? 'square'} />
              <span class="cs-context-title">{c.title}</span>
              {c.shortcutText && <span class="cs-context-key">{c.shortcutText}</span>}
              {on !== undefined && <span class="cs-context-check">{on ? <Icon name="check" /> : null}</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}
