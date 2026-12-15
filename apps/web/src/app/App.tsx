import { useComputed, useSignal, useSignalEffect, type ReadonlySignal } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { SheetDimensions, type CellValue } from '@cellestra/core';
import {
  CommandMenu,
  Dialog,
  DESTRUCTIVE,
  FormatCellsDialog,
  ConditionalFormatDialog,
  PageSetupDialog,
  coarse,
  FormulaBar,
  formulaFieldFocused,
  FormulaKeys,
  Grid,
  NasBrowser,
  onIos,
  keyboardShort,
  keyboardUp,
  phone,
  Scrim,
  QuickPick,
  region,
  SheetTabs,
  after,
  calculationBadge,
  type CommandCatalog,
  type GridHost,
  type ObjectLayerHost,
  type RecentEntry,
  nextFrame,
} from '@cellestra/ui';
import {
  AutoSaveSeconds,
  autoSaveFromInput,
  wheelZoomFactor,
  type AppController,
  type GridTheme,
  type Layout,
  type Theme,
} from './controller.ts';
import {
  FilterPopup,
  FunctionPicker,
  HyperlinkDialog,
  CommentDialog,
  NamedRangesDialog,
  SortFilterDialog,
  ValidationDialog,
  ValidationListPopup,
} from './DataDialogs.tsx';
import { ChartPanelConnected } from './ChartPanelConnected.tsx';
import { cellAnnouncement } from './announce.ts';
import { Ribbon } from './Ribbon.tsx';
import { GridContextMenu } from './ContextMenu.tsx';
import { TabColorDialog } from './TabColorDialog.tsx';
import { TextBoxFormatDialog, TextColorDialog } from './TextBoxDialogs.tsx';
import { GroupDialog } from './GroupDialog.tsx';
import { NewSheetDialog } from './NewSheetDialog.tsx';
import { ShortcutsDialog } from './ShortcutsDialog.tsx';
import { Toolbar } from './Toolbar.tsx';
import { DocumentName } from './DocumentName.tsx';
import { FileSheet, PhoneHeader, PhoneToolbar } from './PhoneChrome.tsx';

export function App({ app, catalog }: { readonly app: AppController; readonly catalog: CommandCatalog }) {
  const s = app.session;
  const dragging = useSignal(false);
  /** The cell editor's text while editing: the formula bar shows it as it is typed. */
  const draft = useSignal<string | null>(null);

  const host = useMemo<GridHost>(
    () => ({
      sheet: s.activeSheet,
      get styles() {
        return s.workbook.value.styles;
      },
      version: s.version,
      cellsChangedSince: (sheet, version) => s.cellsChangedSince(sheet, version),
      display: (value: CellValue, style) => ({ text: s.display(value, style) }),
      conditionalStyle: (style, row, column) => app.conditionalStyle(style, row, column),
      editText: (row, column) => s.editText(row, column),
      sheetsBetween: (first, last) =>
        s.workbook
          .peek()
          .sheetsBetween(first, last)
          ?.map((sheet) => sheet.name) ?? null,
      draft: (text) => (draft.value = text),
      commit: (row, column, text) => app.commit(row, column, text),
      clearSelection: () => void app.clearContents(),
      edge: (row, column, dr, dc) => app.edge(row, column, dr, dc),
      shortcut: (e, inText) => {
        // Picking cells for a chart: Enter takes the selection, Escape goes back unchanged.
        if (app.charts.pick.peek() && !inText && (e.key === 'Enter' || e.key === 'Escape')) {
          if (e.key === 'Enter') app.charts.finishPick();
          else app.charts.cancelPick();
          return true;
        }
        // A dialog or menu open over the grid keeps the shortcuts to itself.
        if (app.modalOpen()) return false;
        // Copy/cut/paste use the native clipboard events below (no permission prompt).
        const command = catalog.forEvent(e, inText);
        if (!command || ['edit.copy', 'edit.cut', 'edit.paste'].includes(command.id)) return false;
        void catalog.run(command.id);
        return true;
      },
      resizeColumn: (column, width) => app.resizeColumn(column, width),
      resizeRow: (row, height) => app.resizeRow(row, height),
      chrome: (button, anchor) => {
        if (button.kind === 'filter') {
          const target = app.sheet.tables.find((t) => t.range.equals(button.range)) ?? null;
          app.dialog.value = {
            kind: 'filter',
            target: { range: button.range, hasHeader: button.hasHeader, table: target },
            column: button.column,
            anchor,
          };
        } else {
          const { row, column } = button;
          app.selection.select(row, column);
          app.dialog.value = { kind: 'validationList', rule: button.rule, row, column, anchor };
        }
      },
      openLink: (row, column) => app.openLink(row, column),
      hasLink: (row, column) => !!app.sheet.find(row, column)?.hyperlink,
      toggleCheckboxes: (at) => app.toggleCheckboxes(at),
      fill: (source, target) => app.fillRange(source, target),
      marquee: app.marquee,
      clearMarquee: () => app.clearMarquee(),
      stylePreview: app.stylePreview,
      autofitColumn: (column) => app.autofitColumn(column),
      contextMenu: (zone, at) => (app.contextMenu.value = { zone, ...at }),
      hoverTip: (row, column) => app.hoverTip(row, column),
      zoomBy: (factor) => app.zoomBy(factor),
    }),
    [app, catalog, s, draft],
  );

  const objectHost = useMemo<ObjectLayerHost>(() => {
    const o = app.objects;
    const t = app.textBoxes;
    return {
      objects: t.layerObjects,
      selected: o.selected,
      select: (names) => o.select(names),
      toggle: (name) => o.toggle(name),
      clear: () => o.clear(),
      setFrames: (frames, label) => o.setFrames(frames, label),
      nudge: (dx, dy) => o.nudge(dx, dy),
      cycle: (step) => o.cycle(step),
      remove: () => o.remove(),
      contextMenu: (at) => (app.contextMenu.value = { zone: 'object', ...at }),
      shortcut: (e) => {
        if (app.modalOpen()) return false;
        const command = catalog.forEvent(e, false);
        // Copy, cut and paste come as the browser's clipboard events (App's listeners).
        if (!command || ['edit.copy', 'edit.cut', 'edit.paste'].includes(command.id)) return false;
        return catalog.run(command.id);
      },
      chart: (object) => o.chart(object),
      setAggregate: (_name, aggregate) => app.charts.setAggregate(aggregate),
      // A double-click on a chart puts the keyboard in its panel.
      open: () => nextFrame(() => document.querySelector<HTMLElement>('.cs-chart-panel input')?.focus()),
      describe: (object) => o.describe(object),
      dark: app.isGridDark,
      textBoxes: {
        editing: t.editing,
        edit: (name, start) => t.edit(name, start),
        drawing: t.drawing,
        drawn: (frame) => t.drawn(frame),
        font: t.font,
      },
    };
  }, [app, catalog]);

  // Pinching a trackpad or ⌘/Ctrl-scrolling zooms the sheet, not the whole page (ribbon included).
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      app.zoomBy(wheelZoomFactor(e.deltaY, e.deltaMode));
    };
    // Safari reports a pinch as gesture events with a running scale, not as ⌘-wheel.
    let lastScale = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      lastScale = 1;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const scale = (e as Event & { scale?: number }).scale ?? 1;
      if (scale > 0 && lastScale > 0) app.zoomBy(scale / lastScale);
      lastScale = scale;
    };
    const options = { passive: false } as const;
    addEventListener('wheel', onWheel, options);
    addEventListener('gesturestart', onGestureStart, options);
    addEventListener('gesturechange', onGestureChange, options);
    return () => {
      removeEventListener('wheel', onWheel);
      removeEventListener('gesturestart', onGestureStart);
      removeEventListener('gesturechange', onGestureChange);
    };
  }, [app]);

  // Shortcuts that fire anywhere (outside the grid too): ⌘K, ⌘S, ⌘O…
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || app.modalOpen()) return;
      const target = e.target as HTMLElement | null;
      const inText = !!target?.closest('input, textarea, select, [contenteditable]');
      const inGrid = !!target?.closest('.cs-grid');
      if (inGrid) return; // the grid routes its own keys through host.shortcut
      const command = catalog.forEvent(e, inText);
      if (!command || (inText && !command.global)) return;
      if (['edit.copy', 'edit.cut', 'edit.paste'].includes(command.id)) return;
      e.preventDefault();
      void catalog.run(command.id);
    };
    const inField = (e: Event) =>
      e.target instanceof Element &&
      !!e.target.closest('input, textarea:not(.cs-grid-editor), [contenteditable]');
    const gridHasFocus = () =>
      !!document.activeElement?.closest('.cs-grid') && !(app.grid.current?.isEditing() ?? false);
    const onCopy = (e: ClipboardEvent) => {
      if (inField(e) || !gridHasFocus()) return;
      e.preventDefault();
      app.copy(e.type === 'cut', e.clipboardData);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (inField(e) || !gridHasFocus()) return;
      e.preventDefault();
      app.paste(e.clipboardData?.getData('text/plain') ?? null);
    };
    // With no text selected, Safari (and the Mac app's Edit menu) asks here whether there is something to cut or copy,
    // or room to paste. Without an answer it dims the item and the key does nothing.
    const onBefore = (e: Event) => {
      if (!inField(e) && gridHasFocus()) e.preventDefault();
    };
    // The browser's own ⌘Z undoes the last typing in any field, even one without focus (from a
    // dialog's button, say): it would put old text back into a hidden editor as a draft.
    const onHistory = (e: InputEvent) => {
      if (e.inputType.startsWith('history') && e.target !== document.activeElement) e.preventDefault();
    };
    addEventListener('keydown', onKey);
    document.addEventListener('beforeinput', onHistory, true);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCopy);
    document.addEventListener('paste', onPaste);
    const asks = ['beforecopy', 'beforecut', 'beforepaste'];
    for (const ask of asks) document.addEventListener(ask, onBefore);
    return () => {
      removeEventListener('keydown', onKey);
      document.removeEventListener('beforeinput', onHistory, true);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCopy);
      document.removeEventListener('paste', onPaste);
      for (const ask of asks) document.removeEventListener(ask, onBefore);
    };
  }, [app, catalog]);

  // Window title.
  useSignalEffect(() => {
    document.title = `${s.modified.value ? '• ' : ''}${s.title.value} — Cellestra`;
  });

  // Drag a file anywhere to open it.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      dragging.value = true;
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) dragging.value = false;
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      depth = 0;
      dragging.value = false;
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      e.preventDefault();
      // Chromium can hand over a writable handle, so Save goes back to the dropped file (the Mac app finds its path). It must
      // be asked for now: the DataTransfer is emptied once this handler returns.
      const item = e.dataTransfer.items[0] as
        (DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }) | undefined;
      void app.openFile(file, item?.getAsFileSystemHandle?.());
    };
    addEventListener('dragenter', enter);
    addEventListener('dragleave', leave);
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragenter', enter);
      removeEventListener('dragleave', leave);
      removeEventListener('dragover', over);
      removeEventListener('drop', drop);
    };
  }, [app, dragging]);

  const isMacNative = app.native?.platform === 'darwin';
  const ribbon = app.layout.value === 'ribbon';

  // The ribbon's top bar is the (taller) title bar, so the window controls move down into it.
  useEffect(() => {
    if (isMacNative) app.native?.setTitleBarHeight?.(ribbon ? 44 : 28);
  }, [app, isMacNative, ribbon]);

  const typing = coarse.value && (draft.value !== null || formulaFieldFocused.value);
  const formulaKeys = typing && keyboardUp.value;
  // A split, floating or hardware keyboard leaves the page its full height, so no keyboard is seen: the formula
  // keys sit under the formula bar instead, showing once a docked keyboard would have slid up (PRD §6.9).
  const formulaKeysTop = typing && !keyboardUp.value;
  return (
    <div
      class={`cs-app${isMacNative ? ' cs-native-mac' : ''}${keyboardUp.value ? ' cs-keyboard' : ''}${keyboardShort.value ? ' cs-short' : ''}${typing ? ' cs-typing' : ''}`}
    >
      {phone.value ? (
        // On a phone on its side the two share one row (styles.css), to leave the grid its height.
        <div class="cs-phone-top">
          <PhoneHeader app={app} />
          <FormulaBarConnected app={app} draft={draft} />
        </div>
      ) : ribbon ? (
        <Ribbon app={app} catalog={catalog} macTitleBar={isMacNative} />
      ) : (
        <>
          {isMacNative && <TitleBar app={app} />}
          <Toolbar app={app} catalog={catalog} titleInline={!isMacNative} />
        </>
      )}
      {!phone.value && <FormulaBarConnected app={app} draft={draft} />}
      {formulaKeysTop && <FormulaKeys top />}
      {app.charts.pick.value && <ChartPickBanner app={app} />}
      <main class="cs-main" {...region('grid')} onPointerUp={() => app.selectionDone()}>
        <div class="cs-main-row">
          <Grid
            host={host}
            selection={app.selection}
            zoom={app.gridZoom}
            palette={app.palette}
            headerPalette={app.headerPalette}
            showFormulas={app.showFormulas}
            controller={app.grid}
            objects={objectHost}
          />
          <ChartPanelConnected app={app} />
        </div>
        {/* At the foot of the grid, so it never covers the toolbar, the formula keys or the sheet tabs below. */}
        {app.toast.value && (
          <div
            class="cs-toast"
            style={
              app.toast.value.tone === 'error' ? { background: 'var(--cs-danger)', color: '#fff' } : undefined
            }
          >
            {/* The announcer reads the text; the Undo button is for keyboard and screen-reader users. */}
            <span aria-hidden="true">{app.toast.value.text}</span>
            {app.noticeCanUndo && (
              <button type="button" class="cs-toast-undo" onClick={() => app.undoFromNotice()}>
                Undo
              </button>
            )}
          </div>
        )}
      </main>
      {phone.value && !formulaKeys && <PhoneToolbar app={app} catalog={catalog} />}
      <GridContextMenu app={app} catalog={catalog} />
      <Footer app={app} />
      {/* While a cell is typed into on a touch screen, the formula keys sit right on a docked keyboard (PRD
          §6.9); on a phone they take the bottom toolbar's place. */}
      {formulaKeys && <FormulaKeys />}
      <FileSheet app={app} catalog={catalog} />
      <Overlays app={app} catalog={catalog} />
      {dragging.value && <div class="cs-drop">Drop a spreadsheet to open it</div>}
      <Announcer app={app} />
    </div>
  );
}

/**
 * The Mac window's title bar: the workbook's name centred on the row with the window controls,
 * where the eye finds it first. Elsewhere the native title bar (or the browser tab) shows it.
 */
function TitleBar({ app }: { readonly app: AppController }) {
  return (
    <div class="cs-titlebar">
      <span class="cs-title">
        <DocumentName app={app} />
      </span>
    </div>
  );
}

const cellLabel = (row: number, column: number) => SheetDimensions.columnToLetters(column) + (row + 1);

/**
 * `A1:C9` for a range of more than one cell, null for a single cell. Whole columns read `B:D` and whole
 * rows `2:5`, so the Name Box shows them in full on a phone.
 */
function rangeLabel(r: { top: number; left: number; bottom: number; right: number }): string | null {
  if (r.top === r.bottom && r.left === r.right) return null;
  const letters = SheetDimensions.columnToLetters;
  const allRows = r.top === 0 && r.bottom === SheetDimensions.maxRows - 1;
  const allColumns = r.left === 0 && r.right === SheetDimensions.maxColumns - 1;
  if (allRows && !allColumns) return `${letters(r.left)}:${letters(r.right)}`;
  if (allColumns && !allRows) return `${r.top + 1}:${r.bottom + 1}`;
  return `${cellLabel(r.top, r.left)}:${cellLabel(r.bottom, r.right)}`;
}

/**
 * Screen-reader live regions, visually hidden: one says the active cell's address and value each
 * time it moves (or its value changes), one repeats toasts. They stay in the page so the reader
 * notices their text changing; a region that appears with its text already in it is often missed.
 */
function Announcer({ app }: { readonly app: AppController }) {
  const s = app.session;
  const cell = useComputed(() => {
    void s.version.value;
    if (app.objects.any.value) return app.objects.announcement.value;
    const { row, column } = app.selection.active.value;
    const range = rangeLabel(app.selection.range.value);
    const comment = !!app.sheet.find(row, column)?.comment;
    return cellAnnouncement(cellLabel(row, column), app.shownText(row, column), range, comment);
  });
  const toast = app.toast.value;
  return (
    <>
      <div class="cs-sr-only" aria-live="polite" aria-atomic="true">
        {cell.value}
      </div>
      <div class="cs-sr-only" role="status" aria-atomic="true">
        {toast?.tone === 'info' ? toast.text : ''}
      </div>
      <div class="cs-sr-only" role="alert" aria-atomic="true">
        {toast?.tone === 'error' ? toast.text : ''}
      </div>
    </>
  );
}

function FormulaBarConnected({
  app,
  draft,
}: {
  readonly app: AppController;
  readonly draft: ReadonlySignal<string | null>;
}) {
  const s = app.session;
  const address = useComputed(() => {
    // A selected object shows its name (PRD §8.21).
    const picked = app.objects.selected.value;
    if (picked.length > 0) return picked.length === 1 ? picked[0]! : `${picked.length} objects`;
    const st = app.selection.state.value;
    return rangeLabel(app.selection.range.value) ?? cellLabel(st.row, st.column);
  });
  // The cell typing in the bar belongs to: its document, sheet and position.
  const target = useComputed(() => {
    void s.workbook.value;
    const { row, column } = app.selection.active.value;
    return `${s.generation}|${s.activeSheet.value.name}|${row}|${column}`;
  });
  const content = useComputed(() => {
    void s.version.value;
    void s.activeSheet.value;
    const typing = draft.value;
    if (typing !== null) return typing;
    const { row, column } = app.selection.active.value;
    return s.editText(row, column);
  });
  return (
    <FormulaBar
      contentDisabled={app.objects.any.value}
      address={address.value}
      content={content.value}
      target={target.value}
      onCommit={(text, stay) => {
        const { row, column } = app.selection.active.peek();
        if (app.commit(row, column, text) !== true) return false;
        if (stay) return true;
        app.selection.select(Math.min(row + 1, 1_048_575), column);
        return true;
      }}
      gridEditing={draft.value !== null}
      onTextDone={app.textBoxes.editing.value ? () => app.textBoxes.end('escape') : null}
      onGridEdit={(commit) => {
        if (commit) app.grid.current?.commitEdit();
        else app.grid.current?.cancelEdit();
      }}
      nameBoxRef={app.nameBox}
      onGoTo={(ref) => app.goTo(ref) || app.objects.selectByName(ref)}
      onDone={() => (app.objects.any.peek() ? app.objects.focus() : app.grid.current?.focus())}
    />
  );
}

function Footer({ app }: { readonly app: AppController }) {
  const s = app.session;
  const menu = app.tabMenu.value;
  const setMenu = (to: typeof menu) => (app.tabMenu.value = to);
  const summary = useSignal('');
  useSignalEffect(() => {
    void s.version.value;
    const scope = summaryScope(app);
    if (!scope) {
      summary.value = '';
      return;
    }
    if (Math.min(scope.area, scope.sheet.cellCount) <= SUMMARY_SYNC_CELLS) {
      summary.value = selectionSummary(app, scope);
      return;
    }
    return after(120, () => (summary.value = selectionSummary(app, scope)));
  });
  const inputMessage = useComputed(() => {
    void s.version.value;
    const { row, column } = app.selection.active.value;
    return s.activeSheet.value.findValidation(row, column)?.inputMessage ?? '';
  });
  return (
    <div class="cs-footer">
      <SheetTabs
        names={s.sheetNames.value}
        colors={s.tabColors.value}
        active={s.activeIndex.value}
        onSelect={(i, via) => {
          // An open cell edit belongs to the sheet it was typed on.
          if (app.grid.current?.commitEdit() ?? true) s.setActiveSheet(i);
          // An arrow key along the tabs keeps the keyboard there.
          if (via === 'keyboard') return;
          // The tab button took focus with the click: hand the keyboard back to the grid so arrows
          // and typing act on the new sheet's active cell.
          queueMicrotask(() => app.grid.current?.focus());
        }}
        onAdd={() => {
          if (!(app.grid.current?.commitEdit() ?? true)) return;
          if (app.newSheet()) queueMicrotask(() => app.grid.current?.focus());
        }}
        onRename={(i, name) => s.renameSheet(i, name)}
        onPlace={(index, before) => {
          s.placeSheet(index, before);
          // A list row dragged out onto the strip took the focus with it when the list closed.
          queueMicrotask(() => focusGridIfLost(app));
        }}
        onMoveGroup={(name, before) => s.moveGroup(name, before)}
        onDropIntoGroup={(index, name) => s.dropIntoGroup(index, name)}
        onPlaceInGroup={(index, position) => s.placeInGroup(index, position)}
        onMenu={(index, x, y) => setMenu({ kind: 'sheet', index, x, y })}
        groups={s.sheetGroups.value}
        listOpen={app.groupListOpen}
        onGroupMenu={(name, x, y) => setMenu({ kind: 'group', name, x, y })}
        onAddToGroup={(name) => {
          if (!(app.grid.current?.commitEdit() ?? true)) return;
          if (app.newSheet(name)) queueMicrotask(() => app.grid.current?.focus());
        }}
      />
      {s.lastAction.value && (
        <span class="cs-status cs-last-action" title={s.lastAction.value}>
          {s.lastAction.value}
        </span>
      )}
      {inputMessage.value && (
        <span class="cs-status cs-input-message" title={inputMessage.value}>
          {inputMessage.value}
        </span>
      )}
      {s.hasCircularReference.value && (
        <span class="cs-status cs-circular" style={{ color: 'var(--cs-danger)' }}>
          Circular reference
        </span>
      )}
      <span class="cs-status">{summary.value}</span>
      <button
        type="button"
        class="cs-status cs-calc-badge"
        title={
          s.calculationMode.value === 'manual'
            ? 'Manual calculation: press F9 to recalculate. Click to switch to automatic.'
            : 'Automatic calculation. Click to switch to manual.'
        }
        onClick={() => {
          s.setCalculationMode(s.calculationMode.peek() === 'manual' ? 'automatic' : 'manual');
          queueMicrotask(() => app.grid.current?.focus());
        }}
      >
        {calculationBadge(s.calculationMode.value)}
      </button>
      <span class="cs-status" title="Zoom">
        {Math.round(app.zoom.value * 100)}%
      </span>
      {menu && (
        <SheetMenu
          x={menu.x}
          y={menu.y}
          entries={menu.kind === 'group' ? groupMenu(app, menu.name) : sheetMenu(app, menu.index)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/** One item of a sheet or group menu, or `'-'` for a separator. */
type MenuEntry = { readonly label: string; readonly disabled?: boolean; readonly run: () => void } | '-';

/** A sheet's menu, on its tab or its row in a group list: the group items when it's in one. Delete is last. */
function sheetMenu(app: AppController, index: number): MenuEntry[] {
  const s = app.session;
  const group = s.sheetGroups.peek().find((g) => g.first <= index && index <= g.last);
  const entries: MenuEntry[] = [
    { label: 'Rename…', run: () => void app.renameSheet(index) },
    { label: 'Duplicate', run: () => s.duplicateSheet(index) },
    { label: 'Tab Colour…', run: () => void (app.dialog.value = { kind: 'tabColor', index }) },
    '-',
  ];
  const remove: MenuEntry[] = [
    '-',
    { label: 'Delete', disabled: s.sheetNames.peek().length <= 1, run: () => void app.deleteSheet(index) },
  ];
  if (!group)
    return [
      ...entries,
      { label: 'Move Left', disabled: !s.canStepSheet(index, -1), run: () => s.stepSheet(index, -1) },
      { label: 'Move Right', disabled: !s.canStepSheet(index, 1), run: () => s.stepSheet(index, 1) },
      { label: 'Group Sheets…', run: () => void (app.dialog.value = { kind: 'groupSheets', index }) },
      ...remove,
    ];
  return [
    ...entries,
    { label: 'Move Up', disabled: index === group.first, run: () => s.moveInGroup(index, -1) },
    { label: 'Move Down', disabled: index === group.last, run: () => s.moveInGroup(index, 1) },
    { label: 'Remove from Group', run: () => s.removeFromGroup(index) },
    '-',
    ...groupMenu(app, group.name),
    ...remove,
  ];
}

/** A group tab's menu. */
function groupMenu(app: AppController, name: string): MenuEntry[] {
  const s = app.session;
  return [
    { label: 'Edit Group…', run: () => void (app.dialog.value = { kind: 'editGroup', name }) },
    { label: 'New Sheet in Group', run: () => void app.newSheet(name) },
    { label: 'Move Group Left', disabled: !s.canStepGroup(name, -1), run: () => s.stepGroup(name, -1) },
    { label: 'Move Group Right', disabled: !s.canStepGroup(name, 1), run: () => s.stepGroup(name, 1) },
    { label: 'Ungroup', run: () => s.ungroup(name) },
  ];
}

function SheetMenu(props: { x: number; y: number; entries: readonly MenuEntry[]; onClose: () => void }) {
  useEffect(() => {
    const close = () => props.onClose();
    const cancel = after(0, () => addEventListener('pointerdown', close, { once: true }));
    return () => {
      cancel();
      removeEventListener('pointerdown', close);
    };
  }, []);
  // Open above the tab that was clicked (the tab bar is at the bottom), kept inside the window. On a
  // phone it is a bottom sheet across the width instead.
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const sheet = phone.value;
  // An item acts only on a press that started on it after the menu opened: the finger whose long
  // press opened the menu must not pick whatever is under it as it lifts.
  const pressed = useRef<EventTarget | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const w = el?.offsetWidth ?? 180;
    const h = el?.offsetHeight ?? 100;
    setAt({
      x: Math.max(4, Math.min(props.x, innerWidth - w - 4)),
      y: Math.max(4, props.y - h - 4),
    });
  }, [props.x, props.y]);
  return (
    <>
      <Scrim onClose={props.onClose} />
      <div
        ref={ref}
        class={`cs-context-menu${sheet ? ' cs-sheet' : ''}`}
        role="menu"
        aria-label="Sheet actions"
        style={
          sheet
            ? undefined
            : {
                left: `${(at ?? props).x}px`,
                top: `${(at ?? props).y}px`,
                minWidth: '180px',
                visibility: at ? 'visible' : 'hidden',
              }
        }
        onContextMenu={(e) => e.preventDefault()}
      >
        {props.entries.map((entry, i) =>
          entry === '-' ? (
            <div key={i} class="cs-context-sep" role="separator" />
          ) : (
            <button
              key={entry.label}
              type="button"
              role="menuitem"
              class="cs-context-item"
              disabled={entry.disabled}
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                // Keep the window listener from closing the menu before the click lands.
                e.stopPropagation();
                pressed.current = e.currentTarget;
              }}
              onClick={(e) => {
                // A click from the keyboard (Enter, Space) has no press.
                if (e.detail !== 0 && pressed.current !== e.currentTarget) return;
                props.onClose();
                entry.run();
              }}
            >
              <span class="cs-context-title">{entry.label}</span>
            </button>
          ),
        )}
      </div>
    </>
  );
}

/** The selection's ranges cut to the sheet's last stored cell, and how many cells they cover. */
function summaryScope(app: AppController) {
  const st = app.selection.state.value;
  const sheet = app.session.activeSheet.value;
  const r = app.selection.range.value;
  const extent = sheet.cellExtent();
  if ((r.top === r.bottom && r.left === r.right && st.ranges.length === 1) || !extent) return null;
  const ranges = st.ranges.map((range) => ({
    top: range.top,
    left: range.left,
    bottom: Math.min(range.bottom, extent.lastRow),
    right: Math.min(range.right, extent.lastColumn),
  }));
  const area = ranges.reduce(
    (n, g) => n + Math.max(0, g.bottom - g.top + 1) * Math.max(0, g.right - g.left + 1),
    0,
  );
  return { sheet, ranges, area };
}

/** The prompt while cells are picked for a chart: what to select, and how to finish. */
function ChartPickBanner({ app }: { readonly app: AppController }) {
  const pick = app.charts.pick.value;
  if (!pick) return null;
  return (
    <div class="cs-pick-banner" role="status">
      <span>
        {pick.field === 'data'
          ? `Select the data for the chart “${pick.name}”: labels in the first column, a series in each other column. Then press Enter. Esc cancels.`
          : `Select the cells for ${pick.label} of the chart “${pick.name}”, then press Enter. Esc cancels.`}
      </span>
      <button type="button" class="cs-btn" onClick={() => app.charts.finishPick()}>
        Use selection
      </button>
      <button type="button" class="cs-btn" onClick={() => app.charts.cancelPick()}>
        Cancel
      </button>
    </div>
  );
}

/** Sum / average / count of the selection's numbers, like the old status bar. */
function selectionSummary(app: AppController, scope: NonNullable<ReturnType<typeof summaryScope>>): string {
  const { sheet, ranges, area } = scope;
  let count = 0;
  let numbers = 0;
  let sum = 0;
  const add = (v: CellValue) => {
    if (v.kind === 'empty') return;
    count++;
    if (v.kind === 'number') {
      numbers++;
      sum += v.value;
    }
  };
  if (area > sheet.cellCount) {
    // A big selection over sparse data: visit the stored cells, not every position.
    for (const [row, column, cell] of sheet.enumerateCells()) {
      // Like Calc: rows a filter (or the user) hid don't count.
      if (sheet.findRow(row)?.hidden) continue;
      for (const g of ranges)
        if (row >= g.top && row <= g.bottom && column >= g.left && column <= g.right) add(cell.value);
    }
  } else {
    for (const g of ranges) {
      for (let row = g.top; row <= g.bottom; row++) {
        if (sheet.findRow(row)?.hidden) continue;
        for (let c = g.left; c <= g.right; c++) add(sheet.getValue(row, c));
      }
    }
  }
  if (count === 0) return '';
  const fmt = (n: number) => n.toLocaleString(app.session.locale, { maximumFractionDigits: 10 });
  return numbers > 0 ? `Sum ${fmt(sum)}   Average ${fmt(sum / numbers)}   Count ${count}` : `Count ${count}`;
}

/** Above this many cells the summary waits for the selection to settle instead of following each move. */
const SUMMARY_SYNC_CELLS = 20_000;

/** Focus the grid when nothing in particular has it, as after a dialog whose opener has gone. */
function focusGridIfLost(app: AppController): void {
  const active = document.activeElement;
  if (!active || active === document.body || !active.isConnected) app.grid.current?.focus();
}

function Overlays({ app, catalog }: { readonly app: AppController; readonly catalog: CommandCatalog }) {
  const s = app.session;
  const d = app.dialog.value;
  // A dialog hands focus back to whatever opened it (a sheet tab, a ribbon tab, the grid). When that
  // was a menu item that has since gone (or nothing), focus would be left on the page itself, where
  // no key reaches the grid: use the grid.
  const refocus = () => queueMicrotask(() => focusGridIfLost(app));
  const open = d !== null;
  const wasOpen = useRef(open);
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (closed) focusGridIfLost(app);
  }, [open]);
  return (
    <>
      {app.paletteOpen.value && (
        <CommandMenu
          catalog={catalog}
          onClose={() => {
            app.paletteOpen.value = false;
            refocus();
          }}
        />
      )}
      {app.sheetPickerOpen.value && (
        <QuickPick
          items={s.sheetNames.value.map((name, index) => ({ name, index }))}
          label={(i) => i.name}
          detail={(i) => s.sheetGroups.value.find((g) => g.first <= i.index && i.index <= g.last)?.name}
          name="Go to sheet"
          placeholder="Go to sheet…"
          onPick={(i) => s.setActiveSheet(i.index)}
          onClose={() => {
            app.sheetPickerOpen.value = false;
            refocus();
          }}
        />
      )}
      {app.groupPickerOpen.value && (
        <QuickPick
          items={s.sheetGroups.value}
          label={(g) => g.name}
          detail={(g) => `${g.last - g.first + 1} sheet${g.last === g.first ? '' : 's'}`}
          name="New sheet in group"
          placeholder="Add a new sheet to group…"
          onPick={(g) => void app.newSheet(g.name)}
          onClose={() => {
            app.groupPickerOpen.value = false;
            refocus();
          }}
        />
      )}
      {app.recentOpen.value && (
        <QuickPick<RecentEntry>
          items={app.recents.value}
          label={(e) => `${e.ref.name} — ${storeLabel(e.ref.store, onIos(app.native))}`}
          name="Open recent"
          placeholder="Open recent…"
          onPick={(e) => void app.openRecent(e)}
          onClose={() => {
            app.recentOpen.value = false;
            refocus();
          }}
        />
      )}
      {d?.kind === 'confirm-discard' && (
        <Dialog
          title="Unsaved changes"
          onClose={() => d.resolve('cancel')}
          actions={
            <>
              <button type="button" class="cs-btn danger" onClick={() => d.resolve('discard')}>
                Don’t Save
              </button>
              <button type="button" class="cs-btn" onClick={() => d.resolve('cancel')}>
                Cancel
              </button>
              <button type="submit" class="cs-btn primary" autofocus>
                Save
              </button>
            </>
          }
          onSubmit={() => d.resolve('save')}
        >
          <p>Do you want to save the changes to “{s.title.value}”?</p>
        </Dialog>
      )}
      {d?.kind === 'conflict' && (
        <Dialog
          title={
            d.reason === 'exists'
              ? 'File exists'
              : d.reason === 'locked'
                ? 'File is open elsewhere'
                : 'File changed'
          }
          onClose={() => d.resolve('cancel')}
          actions={
            <>
              {d.reason !== 'exists' && (
                <button type="button" class="cs-btn" onClick={() => d.resolve('reload')}>
                  Discard Mine &amp; Reload
                </button>
              )}
              {d.reason !== 'exists' && (
                <button type="button" class="cs-btn" onClick={() => d.resolve('saveAs')}>
                  Save a Copy…
                </button>
              )}
              <button type="button" class="cs-btn" onClick={() => d.resolve('cancel')}>
                Cancel
              </button>
              <button type="button" class="cs-btn danger" onClick={() => d.resolve('overwrite')}>
                {d.reason === 'exists' ? 'Replace' : 'Overwrite'}
              </button>
            </>
          }
        >
          <p>{d.message}</p>
          {d.reason === 'changed' && (
            <p>Someone else saved this file after you opened it. Overwriting replaces their changes.</p>
          )}
          {d.reason === 'locked' && (
            <p>LibreOffice has the file open. Overwriting may lose the changes made there.</p>
          )}
        </Dialog>
      )}
      {d?.kind === 'outside-change' && (
        <Dialog
          title="File changed on the server"
          onClose={() => d.resolve(false)}
          actions={
            <>
              <button type="button" class="cs-btn" onClick={() => d.resolve(false)}>
                Keep This Version
              </button>
              <button type="submit" class="cs-btn primary" autofocus>
                Reload
              </button>
            </>
          }
          onSubmit={() => d.resolve(true)}
        >
          <p>“{d.name}” was saved on the server since you opened it. Reload it to see those changes?</p>
          <p>If you keep this version, saving it later asks before overwriting theirs.</p>
        </Dialog>
      )}
      {d?.kind === 'folders' && (
        <NasBrowser
          store={d.source}
          mode={d.mode}
          {...(d.suggestedName === undefined ? {} : { suggestedName: d.suggestedName })}
          onDone={(r) => d.resolve(r)}
        />
      )}
      {d?.kind === 'prompt' && (
        <PromptDialog title={d.title} label={d.label} value={d.value} onDone={d.resolve} />
      )}
      {d?.kind === 'confirm' && (
        <Dialog
          title={d.title}
          onClose={() => d.resolve(false)}
          actions={
            <>
              {/* Every confirm asks before removing or replacing data: Cancel has focus, and ⌘↵ does nothing. */}
              <button type="button" class="cs-btn" autofocus onClick={() => d.resolve(false)}>
                Cancel
              </button>
              <button type="submit" class="cs-btn primary" {...DESTRUCTIVE}>
                {d.ok}
              </button>
            </>
          }
          onSubmit={() => d.resolve(true)}
        >
          <p>{d.message}</p>
        </Dialog>
      )}
      {d?.kind === 'recovery' && (
        <Dialog
          title="Recover unsaved work?"
          onClose={() => d.resolve(false)}
          actions={
            <>
              <button type="button" class="cs-btn" onClick={() => d.resolve(false)}>
                Discard
              </button>
              <button type="submit" class="cs-btn primary" autofocus>
                Recover
              </button>
            </>
          }
          onSubmit={() => d.resolve(true)}
        >
          <p>Cellestra closed with unsaved changes to “{d.name}”. Recover them?</p>
        </Dialog>
      )}
      {d?.kind === 'csv-loss' && (
        <Dialog
          title="Keep CSV format?"
          onClose={() => d.resolve('cancel')}
          actions={
            <>
              <button type="button" class="cs-btn" onClick={() => d.resolve('cancel')}>
                Cancel
              </button>
              <button type="button" class="cs-btn" onClick={() => d.resolve('csv')}>
                Keep CSV Format
              </button>
              <button type="submit" class="cs-btn primary" autofocus>
                Save as .ods…
              </button>
            </>
          }
          onSubmit={() => d.resolve('ods')}
        >
          <p>
            CSV keeps only the values of the current sheet. Saving “{d.name}” as CSV loses its{' '}
            {d.losses.join(', ')}.
          </p>
        </Dialog>
      )}
      {d?.kind === 'find' && <FindDialog app={app} />}
      {d?.kind === 'shortcuts' && (
        <ShortcutsDialog
          catalog={catalog}
          native={app.native}
          onClose={() => {
            app.dialog.value = null;
            refocus();
          }}
        />
      )}
      {d?.kind === 'about' && (
        <Dialog
          title="About Cellestra"
          onClose={() => {
            app.dialog.value = null;
            refocus();
          }}
          actions={
            <button type="submit" class="cs-btn primary">
              OK
            </button>
          }
          onSubmit={() => {
            app.dialog.value = null;
            refocus();
          }}
        >
          <p>
            <strong>Cellestra</strong> — a spreadsheet for OpenDocument (.ods) files.
          </p>
          <p>
            {onIos(app.native)
              ? 'An app that works on spreadsheets in folders you add from the Files app.'
              : app.native
                ? 'A desktop app that works on files on this computer.'
                : app.nasAvailable.value
                  ? 'Runs in your browser, with files in folders on your NAS.'
                  : 'Runs entirely in your browser; files stay on this computer.'}{' '}
            MIT licensed.
          </p>
        </Dialog>
      )}
      {d?.kind === 'formatCells' && (
        <FormatCellsDialog
          current={app.activeStyle}
          styles={d.styles}
          locale={s.locale}
          onApply={(transform) => app.style('Format Cells', transform)}
          onClose={() => {
            app.dialog.value = null;
            refocus();
          }}
        />
      )}
      {d?.kind === 'pageSetup' && (
        <PageSetupDialog
          sheetName={app.sheetName}
          current={app.sheet.pageSetup}
          onApply={(setup) => app.setPageSetup(setup)}
          onPrint={(setup) => void app.print(false, setup)}
          onClose={() => {
            app.dialog.value = null;
            refocus();
          }}
        />
      )}
      {d?.kind === 'conditionalFormats' && (
        <ConditionalFormatDialog
          current={app.activeStyle}
          base={{ sheet: app.sheetName, row: app.ranges[0]!.top, column: app.ranges[0]!.left }}
          onApply={(transform) => app.style('Conditional Formatting', transform)}
          onClose={() => {
            app.dialog.value = null;
            refocus();
          }}
        />
      )}
      {d?.kind === 'filter' && (
        <FilterPopup
          key={`${d.target.range.toString()}:${d.column}`}
          app={app}
          target={d.target}
          column={d.column}
          anchor={d.anchor}
        />
      )}
      {d?.kind === 'validationList' && (
        <ValidationListPopup
          key={`${d.row}:${d.column}`}
          app={app}
          rule={d.rule}
          row={d.row}
          column={d.column}
          anchor={d.anchor}
        />
      )}
      {d?.kind === 'sortFilter' && <SortFilterDialog app={app} target={d.target} sortOnly={d.sortOnly} />}
      {d?.kind === 'validation' && <ValidationDialog app={app} range={d.range} existing={d.existing} />}
      {d?.kind === 'hyperlink' && <HyperlinkDialog app={app} row={d.row} column={d.column} />}
      {d?.kind === 'comment' && <CommentDialog app={app} row={d.row} column={d.column} />}
      {d?.kind === 'namedRanges' && <NamedRangesDialog app={app} />}
      {d?.kind === 'tabColor' && <TabColorDialog app={app} index={d.index} />}
      {d?.kind === 'textBoxFormat' && <TextBoxFormatDialog app={app} />}
      {d?.kind === 'textColor' && <TextColorDialog app={app} />}
      {(d?.kind === 'groupSheets' || d?.kind === 'editGroup') && <GroupDialog app={app} mode={d} />}
      {d?.kind === 'functions' && <FunctionPicker app={app} />}
      {d?.kind === 'newSheet' && <NewSheetDialog app={app} group={d.group} />}
      {d?.kind === 'settings' && (
        <SettingsDialog
          app={app}
          onClose={() => {
            app.dialog.value = null;
            refocus();
          }}
        />
      )}
    </>
  );
}

function storeLabel(kind: string, ios: boolean): string {
  if (kind === 'native' && ios) return 'Files';
  return kind === 'nas' ? 'NAS' : kind === 'native' ? 'This Mac' : 'This computer';
}

function PromptDialog(props: {
  title: string;
  label: string;
  value: string;
  onDone: (v: string | null) => void;
}) {
  const [value, setValue] = useState(props.value);
  return (
    <Dialog
      title={props.title}
      onClose={() => props.onDone(null)}
      onSubmit={() => props.onDone(value)}
      actions={
        <>
          <button type="button" class="cs-btn" onClick={() => props.onDone(null)}>
            Cancel
          </button>
          <button type="submit" class="cs-btn primary">
            OK
          </button>
        </>
      }
    >
      <label style={{ display: 'grid', gap: '6px' }}>
        {props.label}
        <input
          value={value}
          autofocus
          onInput={(e) => setValue(e.currentTarget.value)}
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
    </Dialog>
  );
}

/** How many matches the Find dialog lists; the count still says how many there are. */
const FIND_LIST_LIMIT = 200;

function FindDialog({ app }: { readonly app: AppController }) {
  const [query, setQuery] = useState(app.findQuery.peek());
  const [replacement, setReplacement] = useState('');
  const [note, setNote] = useState('');
  // The list follows edits (Replace changes it) and the sheet in view.
  const version = app.session.version.value;
  const sheet = app.session.activeSheet.value;
  const active = app.selection.active.value;
  const matches = useMemo(() => app.findAll(query), [app, query, version, sheet]);
  const close = () => {
    app.findQuery.value = query;
    app.dialog.value = null;
    queueMicrotask(() => focusGridIfLost(app));
  };
  const next = (back = false) => {
    app.findQuery.value = query;
    setNote(app.findNext(query, back) ? '' : 'No matches.');
  };
  const replaceOne = () => {
    app.findQuery.value = query;
    const r = app.replaceNext(query, replacement);
    setNote(r.found ? '' : r.replaced ? 'Replaced the last match.' : 'No matches.');
  };
  const count = matches.length === 1 ? '1 match' : `${matches.length} matches`;
  return (
    <Dialog
      title="Find and Replace"
      onClose={close}
      onSubmit={() => next()}
      actions={
        <>
          {/* Every match at once: quiet and set apart at the far end, away from Find Next (PRD §6.9). */}
          <button
            type="button"
            class="cs-btn quiet cs-apart"
            disabled={matches.length === 0}
            onClick={() => setNote(`Replaced ${app.replaceAll(query, replacement)} cell(s).`)}
          >
            Replace All
          </button>
          <button type="button" class="cs-btn" onClick={close}>
            Close
          </button>
          <button type="button" class="cs-btn" onClick={replaceOne}>
            Replace
          </button>
          <button type="button" class="cs-btn" onClick={() => next(true)}>
            Previous
          </button>
          <button type="submit" class="cs-btn primary">
            Find Next
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: '8px', minWidth: '320px' }}>
        <label style={{ display: 'grid', gap: '4px' }}>
          Find
          <input type="text" value={query} autofocus onInput={(e) => setQuery(e.currentTarget.value)} />
        </label>
        <label style={{ display: 'grid', gap: '4px' }}>
          Replace with
          <input type="text" value={replacement} onInput={(e) => setReplacement(e.currentTarget.value)} />
        </label>
        <span class="cs-status" style={{ padding: 0 }} aria-live="polite">
          {note || (query ? count : '')}
        </span>
        {matches.length > 0 && (
          <ul class="cs-find-results" aria-label="Matches">
            {matches.slice(0, FIND_LIST_LIMIT).map((m) => (
              <li key={`${m.row}:${m.column}`}>
                <button
                  type="button"
                  aria-current={m.row === active.row && m.column === active.column ? 'true' : undefined}
                  onClick={() => {
                    app.findQuery.value = query;
                    app.goToMatch(m);
                  }}
                >
                  <span class="cs-find-address">{m.address}</span>
                  <span class="cs-find-text">{m.text}</span>
                </button>
              </li>
            ))}
            {matches.length > FIND_LIST_LIMIT && (
              <li class="cs-muted">and {matches.length - FIND_LIST_LIMIT} more</li>
            )}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

function SettingsDialog({ app, onClose }: { readonly app: AppController; readonly onClose: () => void }) {
  const themes: Theme[] = ['system', 'light', 'dark'];
  const gridThemes: GridTheme[] = ['app', ...themes];
  const themeLabel = (t: GridTheme) =>
    t === 'app' ? 'Match app' : t === 'system' ? 'Match system' : t[0]!.toUpperCase() + t.slice(1);
  return (
    <Dialog
      title="Settings"
      onClose={onClose}
      actions={
        <button type="submit" class="cs-btn primary">
          Done
        </button>
      }
      onSubmit={onClose}
    >
      <div style={{ display: 'grid', gap: '12px', minWidth: '320px' }}>
        <label style={{ display: 'grid', gap: '4px' }}>
          App appearance
          <select
            value={app.theme.value}
            onChange={(e) => (app.theme.value = e.currentTarget.value as Theme)}
          >
            {themes.map((t) => (
              <option key={t} value={t}>
                {themeLabel(t)}
              </option>
            ))}
          </select>
        </label>
        <label style={{ display: 'grid', gap: '4px' }}>
          Cell grid
          <select
            value={app.gridTheme.value}
            onChange={(e) => (app.gridTheme.value = e.currentTarget.value as GridTheme)}
          >
            {gridThemes.map((t) => (
              <option key={t} value={t}>
                {themeLabel(t)}
              </option>
            ))}
          </select>
        </label>
        {/* A phone always has its bottom toolbar, whichever layout is chosen (PRD §6.9). */}
        {!phone.value && (
          <label style={{ display: 'grid', gap: '4px' }}>
            Layout
            <select
              value={app.layout.value}
              onChange={(e) => (app.layout.value = e.currentTarget.value as Layout)}
            >
              <option value="ribbon">Ribbon (tabs)</option>
              <option value="bar">Compact toolbar</option>
            </select>
          </label>
        )}
        <label class="cs-check">
          <input
            type="checkbox"
            checked={app.askSheetName.value}
            onChange={(e) => (app.askSheetName.value = e.currentTarget.checked)}
          />
          Ask for a name for each new sheet
        </label>
        <label style={{ display: 'grid', gap: '4px' }}>
          Auto-save (seconds)
          <input
            type="number"
            min={0}
            max={AutoSaveSeconds.maximum}
            step={5}
            value={app.autoSaveSeconds.value}
            onChange={(e) => {
              const v = autoSaveFromInput(e.currentTarget.value, app.autoSaveSeconds.peek());
              app.autoSaveSeconds.value = v;
              e.currentTarget.value = String(v);
            }}
          />
          <span class="cs-muted" style={{ fontSize: '0.75rem' }}>
            Seconds of no editing before the file is saved in place. 0 turns auto-save off; anything below{' '}
            {AutoSaveSeconds.minimum} counts as {AutoSaveSeconds.minimum}. A new or uploaded file waits until
            you save it.
          </span>
        </label>
        {app.nasAvailable.value && (
          <label style={{ display: 'grid', gap: '4px' }}>
            Server access token
            <input
              type="password"
              value={app.nas.token ?? ''}
              placeholder="Not set"
              onChange={(e) => (app.nas.token = e.currentTarget.value || null)}
            />
          </label>
        )}
      </div>
    </Dialog>
  );
}
