// Runs in the page before its own scripts: gives it `cellestraNative` (`CellestraNative` in packages/ui), the only way
// it reaches the desktop app. `__HOST__` is replaced by the system's name and what the Electron version kept.
(() => {
  const host = __HOST__;
  const mac = host.platform === 'darwin';
  // A command that fails answers with a string; the page expects an `Error`.
  const call = (name, args) =>
    globalThis.__TAURI_INTERNALS__.invoke(name, args).catch((e) => {
      throw new Error(String(e));
    });
  const tell = (name, args) => void call(name, args).catch((e) => console.warn(`${name} failed:`, e));

  /** What the app said before the page listened waits for it. */
  const events = {};
  for (const event of ['command', 'openFile', 'closeRequested', 'externalChange'])
    events[event] = { listeners: [], waiting: [] };
  const send = (event, value) => {
    const { listeners, waiting } = events[event];
    if (event === 'closeRequested') {
      // The page is alive. One that hasn't started yet has nothing to lose.
      tell('close_heard');
      if (!listeners.length) return tell('confirm_close');
    }
    if (listeners.length) for (const fn of [...listeners]) fn(value);
    else waiting.push(value);
  };
  const on = (event) => (fn) => {
    const { listeners, waiting } = events[event];
    listeners.push(fn);
    for (const value of waiting.splice(0)) fn(value);
    return () => {
      const at = listeners.indexOf(fn);
      if (at >= 0) listeners.splice(at, 1);
    };
  };

  // A file's bytes travel as they are, after the JSON about the file and the length of that JSON (documents.rs).
  const pack = (about, bytes) => {
    const json = new TextEncoder().encode(JSON.stringify(about));
    const packed = new Uint8Array(4 + json.length + bytes.length);
    new DataView(packed.buffer).setUint32(0, json.length, true);
    packed.set(json, 4);
    packed.set(bytes, 4 + json.length);
    return packed;
  };
  const unpack = (buffer) => {
    const start = 4 + new DataView(buffer).getUint32(0, true);
    const about = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, start - 4)));
    return about && { ...about, bytes: new Uint8Array(buffer.slice(start)) };
  };

  // Called by the Rust side.
  Object.defineProperty(globalThis, '__cellestraHost', { value: Object.freeze({ send }) });

  Object.defineProperty(globalThis, 'cellestraNative', {
    value: Object.freeze({
      platform: host.platform,
      openDialog: () => call('open_dialog').then(unpack),
      readFile: (path) => call('read_file', { path }).then(unpack),
      saveFile: (path, bytes, expected, force) => call('save_file', pack({ path, expected, force }, bytes)),
      saveDialog: (name, bytes) => call('save_dialog', pack({ name }, bytes)),
      renameFile: (path, name) => call('rename_file', { path, name }),
      setDocumentState: ({ title, dirty, path }) => tell('set_document_state', { title, dirty, path }),
      setMenu: (items) => tell('set_menu', { items }),
      setTitleBarHeight: (height) => tell('set_title_bar_height', { height: Math.round(height) }),
      confirmClose: () => tell('confirm_close'),
      cancelClose: () => tell('cancel_close'),
      watch: (path) => tell('watch_file', { path }),
      onCommand: on('command'),
      onOpenFile: on('openFile'),
      onCloseRequested: on('closeRequested'),
      onExternalChange: on('externalChange'),
      // Elsewhere the page prints from a frame, and its own listener hears every key.
      ...(mac && {
        print: (html, paper) => call('print', { html, paper }),
        exportPdf: (html, name, paper) => call('export_pdf', { html, name, paper }),
        droppedPath: (name) => call('dropped_path', { name }),
        captureKeys: (on) => tell('capture_keys', { on }),
        // The keys held back from the menu bar reach the page as ordinary key presses.
        onCapturedKey: () => () => {},
      }),
    }),
  });

  // The web view asks with a bubble before a page reads the clipboard, and lets it write only right after a click or a
  // key press, which a choice in the menu bar isn't.
  if (mac && globalThis.Clipboard) {
    const base64 = async (blob) => {
      const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      return url.slice(url.indexOf(',') + 1);
    };
    const clipboard = {
      readText: () => call('read_clipboard'),
      writeText: async (text) =>
        call('write_clipboard', { parts: { 'text/plain': await base64(new Blob([String(text)])) } }),
      write: async (items) => {
        const parts = {};
        for (const item of items)
          for (const type of item.types) parts[type] = await base64(await item.getType(type));
        return call('write_clipboard', { parts });
      },
    };
    for (const [name, value] of Object.entries(clipboard))
      Object.defineProperty(Clipboard.prototype, name, { value, configurable: true });
  }

  // The page opens its own menus; the web view's would offer to reload the page.
  addEventListener('contextmenu', (e) => e.preventDefault());

  // With no title bar, the page's top row drags the window, and a double-click on it does what the title bar's does.
  // Styles mark the places that drag (`--app-region: drag`) and the controls in them that don't (`no-drag`).
  if (mac)
    addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.defaultPrevented || !(e.target instanceof Element)) return;
      if (getComputedStyle(e.target).getPropertyValue('--app-region').trim() !== 'drag') return;
      e.preventDefault();
      tell(e.detail === 2 ? 'title_bar_double_click' : 'drag_window');
    });

  bringOver(host.imported);

  /**
   * Puts what the Electron version kept into this page's storage, once; anything this version saved already wins. The
   * database is filled while it is being made, so the page, which opens it later, finds it complete.
   */
  function bringOver({ settings, recent, recovery }) {
    if (sessionStorage.getItem('cellestra.imported')) return;
    sessionStorage.setItem('cellestra.imported', '1');
    for (const [key, value] of Object.entries(settings))
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    if (!recent.length && !recovery.length) return tell('imported');
    const snapshots = recovery.map((entry) => ({
      ...entry,
      bytes: Uint8Array.from(atob(entry.bytes.$bytes), (c) => c.charCodeAt(0)),
    }));
    const fill = (transaction) => {
      for (const [name, entries] of [
        ['recent', recent],
        ['recovery', snapshots],
      ])
        for (const entry of entries)
          transaction.objectStore(name).add(entry).onerror = (e) => {
            // This version has an entry by that name.
            e.preventDefault();
            e.stopPropagation();
          };
    };
    const opening = indexedDB.open('cellestra', 1);
    let filled = false;
    opening.onupgradeneeded = () => {
      for (const name of ['recent', 'recovery']) opening.result.createObjectStore(name, { keyPath: 'key' });
      fill(opening.transaction);
      filled = true;
    };
    opening.onsuccess = () => {
      const database = opening.result;
      const done = () => {
        database.close();
        tell('imported');
      };
      if (filled) return done();
      const transaction = database.transaction(['recent', 'recovery'], 'readwrite');
      transaction.oncomplete = done;
      fill(transaction);
    };
    opening.onerror = () => console.warn('The last version’s recent files could not be kept:', opening.error);
  }
})();
