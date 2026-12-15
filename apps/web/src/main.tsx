import { effect } from '@preact/signals';
import { render } from 'preact';
import { followBack, followKeyboard, onIos, type CellestraNative } from '@cellestra/ui';
import '@cellestra/ui/styles.css';
import { App } from './app/App.tsx';
import { closeTopLayer, openLayers } from './app/back.ts';
import { buildCommands } from './app/commands.ts';
import { focusableButtons } from './app/controlFocus.ts';
import { AppController } from './app/controller.ts';
import { menuSchedule, menuSender, nativeMenu, watchMenuInputs } from './app/nativeMenu.ts';

/** How long the cursor must stand still before the desktop menu is worked out again. */
const MENU_SETTLE_MS = 100;

const app = new AppController();
const catalog = buildCommands(app);
// An iPhone or iPad has no mouse, and its buttons must not take the keyboard from a field.
if (!onIos(app.native)) focusableButtons();

render(<App app={app} catalog={catalog} />, document.getElementById('app')!);
// A phone's on-screen keyboard: the app fills what it leaves showing (PRD §6.9).
followKeyboard();
// Back closes the top layer in a browser and the iOS app (PRD §6.9); the desktop app has no Back.
if (!app.native || onIos(app.native))
  followBack(
    () => openLayers(app),
    () => closeTopLayer(app),
  );
void app.start();
// Dev-only handle for poking at the app from the console.
if (import.meta.env.DEV) Object.assign(globalThis, { cellestra: { app, catalog } });

// ── The desktop app ─────────────────────────────────────────────────────
const native = app.native;
if (native) {
  // Menu accelerators fire before the page sees the key. In a text field, grid commands give the
  // field its usual behaviour instead (⌘A selects the text, ⌘Z undoes typing).
  const TEXT_FALLBACK: Record<string, string> = {
    'edit.selectAll': 'selectAll',
    'edit.undo': 'undo',
    'edit.redo': 'redo',
  };
  native.onCommand((id) => {
    const inText = !!document.activeElement?.closest('input, textarea, select, [contenteditable]');
    if (inText && !catalog.get(id)?.global) {
      const fallback = TEXT_FALLBACK[id];
      if (fallback) document.execCommand(fallback);
      return;
    }
    void catalog.run(id);
  });
  native.onOpenFile((path) => void app.openNativePath(path));
  native.onCloseRequested(() => {
    // iOS doesn't ask before it suspends the app, and may end it in the background: keep the recovery copy up to
    // date and save what auto-save would have saved, with no question to answer (PRD §6.10).
    if (onIos(native)) {
      void app.snapshot();
      void app.autoSave();
    } else void app.requestClose();
  });
  native.onExternalChange(() => void app.externalChange());

  effect(() => {
    const ref = app.session.document.value;
    native.setDocumentState({
      title: app.session.title.value,
      dirty: app.session.modified.value,
      path: ref?.store === 'native' ? ref.id : null,
    });
  });

  // Enabled/checked states may have moved: work the menu out again, and send it only when it
  // differs from what the app shows. iOS has no menu bar.
  if (!onIos(native)) watchNativeMenu(native);
}

function watchNativeMenu(native: CellestraNative): void {
  const menu = menuSender((items) => native.setMenu(items));
  const menuChanged = menuSchedule(() => menu.send(nativeMenu(catalog)), MENU_SETTLE_MS);
  // The menu bar is shared: the window that sent last owns it, so a window coming to the front
  // claims it back even when its own menu didn't change.
  addEventListener('focus', () => {
    menu.forget();
    menuChanged(true);
  });
  watchMenuInputs(app, menuChanged);
}
