import { useCallback, useRef, useState } from 'preact/hooks';
import {
  Icon,
  region,
  ROVING_GROUP,
  rovingItem,
  rovingStep,
  Scrim,
  type CommandCatalog,
} from '@cellestra/ui';
import type { AppController } from './controller.ts';

/**
 * The phone's bottom toolbar (PRD §6.9), between Undo and Redo at its left end and ⋯ at its right: the
 * tools used most while editing, in one row that scrolls sideways. `|` is a gap between groups.
 */
const PHONE_TOOLS: readonly string[] = [
  'format.bold',
  'format.italic',
  'format.underline',
  'format.strikethrough',
  '|',
  'format.alignLeft',
  'format.alignCenter',
  'format.alignRight',
  'format.wrap',
  'format.merge',
  '|',
  'format.asCurrency',
  'format.asPercent',
  'format.asDate',
  'format.decreaseDecimal',
  'format.increaseDecimal',
  '|',
  'edit.autoSum',
  'insert.function',
  '|',
  'data.sortAsc',
  'data.sortDesc',
  'data.toggleFilter',
  '|',
  'insert.rowsAbove',
  'insert.columnsLeft',
  '|',
  'format.cells',
];

/** The row while a text box is selected or edited (PRD §6.9): its text commands, then Format Text Box…. */
const TEXT_BOX_TOOLS: readonly string[] = [
  'format.bold',
  'format.italic',
  'format.underline',
  'format.strikethrough',
  'format.textColor',
  '|',
  'format.alignLeft',
  'format.alignCenter',
  'format.alignRight',
  'format.bullets',
  '|',
  'object.formatTextBox',
];

/** The File sheet, opened from the workbook's name in the phone header (PRD §6.9). */
const FILE_SHEET: readonly string[] = [
  'file.rename',
  '|',
  'file.new',
  'file.open',
  'file.recent',
  '|',
  'file.save',
  'file.saveAs',
  'file.download',
  'file.exportCsv',
  'file.exportPdf',
  '|',
  'file.close',
  '|',
  'app.preferences',
  'help.about',
];

/** The command menu's place among the toolbar's stops. */
const MORE = 'more';

/** The phone's header: the workbook's name, which opens the File sheet. */
export function PhoneHeader({ app }: { readonly app: AppController }) {
  const s = app.session;
  return (
    <header class="cs-phone-header">
      <button
        type="button"
        class="cs-phone-title"
        aria-haspopup="menu"
        aria-expanded={app.fileSheetOpen.value}
        aria-label={`${s.title.value}${s.modified.value ? ', edited' : ''}: File`}
        onClick={() => (app.fileSheetOpen.value = true)}
      >
        {s.modified.value && (
          <span class="cs-phone-edited" aria-hidden="true">
            ●
          </span>
        )}
        <span class="cs-phone-name">{s.title.value}</span>
        <Icon name="chevron-down" />
      </button>
    </header>
  );
}

/**
 * The phone's bottom toolbar: Undo and Redo, the scrolling row of tools, and ⋯ for every command. One Tab
 * stop, as the desktop toolbar is; ← → Home End move along it.
 */
export function PhoneToolbar({
  app,
  catalog,
}: {
  readonly app: AppController;
  readonly catalog: CommandCatalog;
}) {
  const s = app.session;
  const [current, setCurrent] = useState<string | null>(null);
  // Read the signals the enabled and lit checks depend on, so the bar re-renders with them.
  void s.version.value;
  void app.selection.state.value;
  void app.textBoxes.editing.value;
  const tools = app.textBoxes.target.value ? TEXT_BOX_TOOLS : PHONE_TOOLS;
  const ids = ['edit.undo', 'edit.redo', ...tools];
  const stops = [
    ...ids.filter((id) => {
      const c = id === '|' ? undefined : catalog.get(id);
      return c !== undefined && !c.hidden && catalog.isEnabled(c);
    }),
    MORE,
  ];
  const at = current !== null && stops.includes(current) ? current : stops[0]!;
  const button = (id: string) => {
    const c = catalog.get(id);
    if (!c || c.hidden) return null;
    return (
      <button
        key={id}
        type="button"
        class="cs-btn"
        aria-label={c.title}
        aria-pressed={c.active ? c.active() : undefined}
        disabled={!catalog.isEnabled(c)}
        {...rovingItem(id === at)}
        onMouseDown={(e) => e.preventDefault() /* keep focus (and the selection) in the grid */}
        onClick={() => void catalog.run(id)}
      >
        <Icon name={c.icon ?? 'square'} />
      </button>
    );
  };
  return (
    <div
      class="cs-phone-toolbar"
      role="toolbar"
      aria-label="Commands"
      {...ROVING_GROUP}
      {...region('toolbar')}
      onKeyDown={(e) => {
        const next = rovingStep(e, stops.indexOf(at), stops.length, 'horizontal');
        if (next === undefined) return;
        e.preventDefault();
        setCurrent(stops[next]!);
      }}
    >
      {button('edit.undo')}
      {button('edit.redo')}
      <div class="cs-phone-tools">
        {tools.map((id, i) => (id === '|' ? <span key={i} class="cs-phone-gap" /> : button(id)))}
      </div>
      <button
        type="button"
        class="cs-btn"
        aria-label="All Commands"
        {...rovingItem(at === MORE)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (app.paletteOpen.value = true)}
      >
        <Icon name="ellipsis" />
      </button>
    </div>
  );
}

/**
 * The File sheet: the file commands as a sheet from the bottom, each the catalog's own. A scrim behind it
 * takes the tap that closes it, so that tap doesn't also land on the grid.
 */
export function FileSheet({
  app,
  catalog,
}: {
  readonly app: AppController;
  readonly catalog: CommandCatalog;
}) {
  // An item acts only on a press that started on it after the sheet opened.
  const pressed = useRef<EventTarget | null>(null);
  // Focus the first item as the sheet shows, so the keyboard (Escape, Tab, Enter) reaches it.
  const focusFirst = useCallback((el: HTMLDivElement | null) => {
    pressed.current = null;
    el?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
  }, []);
  if (!app.fileSheetOpen.value) return null;
  const close = () => (app.fileSheetOpen.value = false);
  return (
    <>
      <Scrim onClose={close} />
      <div
        ref={focusFirst}
        class="cs-context-menu cs-sheet"
        role="menu"
        aria-label="File"
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          close();
          document.querySelector<HTMLElement>('.cs-phone-title')?.focus();
        }}
      >
        {FILE_SHEET.map((id, i) => {
          if (id === '|') return <div key={i} class="cs-context-sep" role="separator" />;
          const c = catalog.get(id);
          if (!c || c.hidden) return null;
          return (
            <button
              key={id}
              type="button"
              role="menuitem"
              class="cs-context-item"
              disabled={!catalog.isEnabled(c)}
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                pressed.current = e.currentTarget;
              }}
              onClick={(e) => {
                // A click from the keyboard (Enter, Space) has no press.
                if (e.detail !== 0 && pressed.current !== e.currentTarget) return;
                close();
                void catalog.run(id);
              }}
            >
              <Icon name={c.icon ?? 'square'} />
              <span class="cs-context-title">{c.title}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
