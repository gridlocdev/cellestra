import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell } from 'electron';
import type {
  MenuItemConstructorOptions,
  MessageBoxOptions,
  OpenDialogOptions,
  OpenDialogReturnValue,
  SaveDialogOptions,
  SaveDialogReturnValue,
} from 'electron';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  Channels,
  CONFLICT,
  type DocumentState,
  EXISTS,
  LOCKED,
  type NativeFile,
  type NativeMenuItem,
  type PrintPaper,
  type SavedFile,
} from './bridge.ts';
import {
  changedSince,
  contentVersion,
  isAppUrl,
  isSpreadsheetPath,
  isWritablePath,
  saveAsMismatch,
  spreadsheetFormat,
  PathGrants,
  renamedPath,
  renameNoReplace,
  spreadsheetArgs,
  watchFile,
  withFileLock,
  withFileLocks,
  pdfExportTarget,
  readLockFile,
  writeAtomic,
} from './files.ts';
import { capturedKey, keyCaptureAction } from './keyCapture.ts';
import { withStandardMenus } from './menu.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.join(here, 'web');
const FILTERS = [
  { name: 'Spreadsheets', extensions: ['ods', 'csv', 'tsv'] },
  { name: 'OpenDocument Spreadsheet', extensions: ['ods'] },
];
/** Open also offers Excel workbooks, which open as a new .ods (PRD §8.19). */
const OPEN_FILTERS = [
  { name: 'Spreadsheets', extensions: ['ods', 'csv', 'tsv', 'xlsx', 'xlsm'] },
  { name: 'OpenDocument Spreadsheet', extensions: ['ods'] },
  { name: 'Excel Workbook', extensions: ['xlsx', 'xlsm'] },
];
/** How long the renderer has to acknowledge a close request before we offer to force it. */
const CLOSE_ACK_MS = 3000;

/**
 * CELLESTRA_HEADLESS=1 (automated checks): render offscreen, and never show a window, a Dock icon,
 * a system dialog or an entry in the system's recent documents.
 */
const headless = process.env.CELLESTRA_HEADLESS === '1';
if (headless) app.dock?.hide();

/** Ask with a system message box; returns the button chosen. A headless run answers Cancel. */
async function askBox(win: BrowserWindow | null, opts: MessageBoxOptions): Promise<number> {
  if (headless) return opts.cancelId ?? 0;
  const { response } = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
  return response;
}

/** The system's open dialog. A headless run cancels it. */
function pickToOpen(win: BrowserWindow | null, opts: OpenDialogOptions): Promise<OpenDialogReturnValue> {
  if (headless) return Promise.resolve({ canceled: true, filePaths: [] });
  return win ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts);
}

/** The system's save dialog. A headless run cancels it. */
function pickToSave(win: BrowserWindow | null, opts: SaveDialogOptions): Promise<SaveDialogReturnValue> {
  if (headless) return Promise.resolve({ canceled: true, filePath: '' });
  return win ? dialog.showSaveDialog(win, opts) : dialog.showSaveDialog(opts);
}

/** Add a file to the system's recent documents, except in a headless run. */
function addRecent(p: string): void {
  if (!headless) app.addRecentDocument(p);
}

// The web client loads from app://cellestra/ — a standard, secure scheme so fetch, modules and
// CSP behave like https, without file:// quirks.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

/** Per-window state the main process must know: allow-close flag, file watcher, renderer health. */
interface WindowState {
  allowClose: boolean;
  stopWatch: (() => void) | null;
  /** Running while a close request waits for the renderer's ack. */
  closeTimer: NodeJS.Timeout | null;
  /** The renderer crashed or was killed: nothing is left to ask about unsaved changes. */
  rendererGone: boolean;
  unresponsive: boolean;
  /** The Keyboard Shortcuts lookup holds keys back from the menu bar (see keyCapture.ts). */
  capturingKeys: boolean;
}
const windows = new Map<number, WindowState>();
/** Files the renderer may touch: picked in a dialog, opened by the OS, or opened before. */
const grants = new PathGrants(path.join(app.getPath('userData'), 'granted-files.json'));
/**
 * Another instance is already running: it gets our argv (second-instance) and owns
 * granted-files.json, so this one must not write it on its way out.
 */
const single = app.requestSingleInstanceLock();
if (!single) {
  grants.disablePersist();
  app.quit();
}
/** mtime we last read or wrote per path, so the watcher can ignore our own saves. */
const knownMtime = new Map<string, number>();
/** Set by Cmd+Q / app.quit() so the last window closing ends the app on macOS too. */
let quitting = false;

function grantAll(paths: readonly string[]): string[] {
  for (const p of paths) grants.grant(p);
  return [...paths];
}

/** Files asked for before a window was ready (macOS open-file at launch, argv). */
const pendingOpen: string[] = grantAll(
  spreadsheetArgs(process.argv.slice(app.isPackaged ? 1 : 2), process.cwd()),
);

function stopWatching(state: WindowState): void {
  state.stopWatch?.();
  state.stopWatch = null;
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 640,
    minHeight: 400,
    title: 'Cellestra',
    // 'hidden' keeps the controls at their usual spot, centred in the web app's 28px title bar.
    titleBarStyle: process.platform === 'darwin' ? 'hidden' : 'default',
    backgroundColor: '#1e1e1e',
    // macOS ignores this and shows the bundle's icon.icns.
    ...(process.platform === 'darwin' ? {} : { icon: path.join(here, '..', 'build', 'icon.png') }),
    show: false,
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      offscreen: headless,
    },
  });
  const state: WindowState = {
    allowClose: false,
    stopWatch: null,
    closeTimer: null,
    rendererGone: false,
    unresponsive: false,
    capturingKeys: false,
  };
  windows.set(win.id, state);

  if (!headless) win.once('ready-to-show', () => win.show());
  win.on('close', (e) => {
    // A dead renderer cannot answer; its last recovery snapshot is all there is to keep.
    if (state.allowClose || state.rendererGone) return;
    e.preventDefault();
    if (state.unresponsive) return void offerForceClose(win, state);
    if (state.closeTimer) return; // already asked; waiting for the renderer
    win.webContents.send(Channels.closeRequested);
    state.closeTimer = setTimeout(() => {
      state.closeTimer = null;
      void offerForceClose(win, state);
    }, CLOSE_ACK_MS);
  });
  win.on('closed', () => {
    stopWatching(state);
    if (state.closeTimer) clearTimeout(state.closeTimer);
    windows.delete(win.id);
  });
  // Key capture never outlives the lookup: it ends on Escape, when the window loses focus, and
  // when the page reloads or dies.
  win.webContents.on('before-input-event', (e, input) => {
    const action = keyCaptureAction(state.capturingKeys, input);
    if (action === 'release') state.capturingKeys = false;
    if (action !== 'forward') return;
    e.preventDefault();
    win.webContents.send(Channels.capturedKey, capturedKey(input));
  });
  win.on('blur', () => (state.capturingKeys = false));
  win.webContents.on('did-start-navigation', () => (state.capturingKeys = false));
  win.on('unresponsive', () => (state.unresponsive = true));
  win.on('responsive', () => (state.unresponsive = false));
  win.webContents.on('render-process-gone', () => {
    state.rendererGone = true;
    state.capturingKeys = false;
    stopWatching(state);
    // A close or quit was waiting on this renderer: finish it.
    if (state.closeTimer || quitting) {
      if (state.closeTimer) clearTimeout(state.closeTimer);
      state.closeTimer = null;
      win.destroy();
    }
  });
  // Links (cell hyperlinks) open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!isAppUrl(url)) e.preventDefault();
  });
  win.webContents.on('did-finish-load', () => {
    for (const p of pendingOpen.splice(0)) win.webContents.send(Channels.openFile, p);
  });

  void win.loadURL('app://cellestra/index.html');
  return win;
}

/** The renderer is hung or never answered the close request: let the user force it. */
async function offerForceClose(win: BrowserWindow, state: WindowState): Promise<void> {
  if (win.isDestroyed()) return;
  // A headless run has nobody to ask, so it closes.
  const response = headless
    ? 0
    : await askBox(win, {
        type: 'warning',
        buttons: ['Close Anyway', 'Wait'],
        defaultId: 1,
        cancelId: 1,
        message: 'Cellestra is not responding.',
        detail: 'Closing now loses changes made since the last recovery snapshot.',
      });
  if (win.isDestroyed()) return;
  if (response === 0) {
    state.allowClose = true;
    win.destroy();
  } else quitting = false;
}

function fromEvent(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(e.sender);
}

/** Only our own page may use the bridge. */
function trusted(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  return isAppUrl(e.senderFrame?.url);
}

function forbidden(): never {
  throw new Error('Forbidden');
}

async function readNative(p: string): Promise<NativeFile> {
  const [bytes, s, lock] = await Promise.all([readFile(p), stat(p), readLockFile(p)]);
  grants.grant(p);
  knownMtime.set(p, s.mtimeMs);
  addRecent(p);
  return {
    path: p,
    name: path.basename(p),
    bytes: new Uint8Array(bytes),
    modified: s.mtimeMs,
    version: contentVersion(bytes),
    lock,
  };
}

/**
 * The renderer asks for a path we never handed it (an old recent, or a compromised page): open it
 * only if it exists and the user agrees.
 */
async function allowRead(win: BrowserWindow | null, p: unknown): Promise<string> {
  if (grants.has(p)) return p;
  if (!isSpreadsheetPath(p) || !path.isAbsolute(p)) forbidden();
  await stat(p); // ENOENT reaches the renderer as "not found"
  const opts = {
    type: 'question' as const,
    buttons: ['Open', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    message: `Open “${path.basename(p)}”?`,
    detail: p,
  };
  if ((await askBox(win, opts)) !== 0) throw new Error('Opening the file was cancelled');
  grants.grant(p);
  return p;
}

/**
 * Atomic save that keeps mode and hard links. Refuses if the file's contents changed since it was
 * opened at `expectedVersion` (a hash, so an edit that keeps the size and mtime is still caught).
 */
async function writeNative(
  p: string,
  bytes: Uint8Array,
  expectedVersion: string | null,
  force: boolean,
): Promise<SavedFile> {
  // One save per file at a time, so the check and the write can't interleave with another save.
  // An Excel workbook is only ever read: its converted copy is saved as a new file.
  if (!isWritablePath(p)) forbidden();
  return withFileLock(p, async () => {
    if (!force && expectedVersion !== null) {
      const [current, s] = await Promise.all([readFile(p).catch(() => null), stat(p).catch(() => null)]);
      if (current && s && changedSince(expectedVersion, { bytes: current, mtimeMs: s.mtimeMs }))
        throw new Error(`${CONFLICT}: the file changed on disk`);
    }
    await writeAtomic(p, bytes);
    const s = await stat(p);
    grants.grant(p);
    knownMtime.set(p, s.mtimeMs);
    addRecent(p);
    return { path: p, name: path.basename(p), modified: s.mtimeMs, version: contentVersion(bytes) };
  });
}

/**
 * Give a granted file a new name in its folder (PRD §6.1). Never replaces another file, and leaves a
 * file LibreOffice has open alone. The new path is granted, so the renderer can save and watch it.
 */
async function renameNative(p: string, name: unknown): Promise<SavedFile> {
  if (!isWritablePath(p)) forbidden();
  const target = renamedPath(p, name);
  return withFileLocks([p, target], async () => {
    if ((await readLockFile(p)) !== null) throw new Error(`${LOCKED}: the file is open in LibreOffice`);
    if ((await renameNoReplace(p, target)) === 'exists')
      throw new Error(`${EXISTS}: another file has that name`);
    const [bytes, s] = await Promise.all([readFile(target), stat(target)]);
    grants.grant(target);
    knownMtime.set(target, s.mtimeMs);
    addRecent(target);
    return { path: target, name: path.basename(target), modified: s.mtimeMs, version: contentVersion(bytes) };
  });
}

function toTemplate(items: readonly NativeMenuItem[], win: BrowserWindow): MenuItemConstructorOptions[] {
  return items.map((item): MenuItemConstructorOptions => {
    if (item.type === 'separator') return { type: 'separator' };
    if (item.role)
      return {
        role: item.role as MenuItemConstructorOptions['role'],
        ...(item.label ? { label: item.label } : {}),
      };
    const opts: MenuItemConstructorOptions = {
      label: item.label ?? '',
      enabled: item.enabled ?? true,
      ...(item.accelerator ? { accelerator: item.accelerator } : {}),
      ...(item.type === 'checkbox' ? { type: 'checkbox', checked: item.checked ?? false } : {}),
    };
    if (item.submenu) opts.submenu = toTemplate(item.submenu, win);
    else if (item.command) {
      const id = item.command;
      opts.click = () => win.webContents.send(Channels.command, id);
    }
    return opts;
  });
}

/**
 * Load a print document in a hidden, script-less window and hand it to `use`. The document goes
 * through a temporary file: a data: URL that long would be refused.
 */
async function withPrintWindow<T>(html: string, use: (win: BrowserWindow) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cellestra-print-'));
  const file = path.join(dir, 'print.html');
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
  });
  // The document is ours and self-contained: nothing in it may navigate or open anything.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await writeFile(file, html, 'utf8');
    await win.loadFile(file);
    return await use(win);
  } finally {
    win.destroy();
    await rm(dir, { recursive: true, force: true });
  }
}

function registerIpc(): void {
  ipcMain.handle(Channels.print, async (e, html: unknown, paper: PrintPaper) => {
    if (!trusted(e) || typeof html !== 'string') forbidden();
    const width = Math.round(Number(paper?.width) * 1000);
    const height = Math.round(Number(paper?.height) * 1000);
    const pageSize =
      width > 0 && height > 0 ? { width: Math.min(width, height), height: Math.max(width, height) } : 'A4';
    return withPrintWindow(
      html,
      (win) =>
        new Promise<boolean>((resolve) =>
          win.webContents.print({ printBackground: true, pageSize, landscape: width > height }, (ok) =>
            resolve(ok),
          ),
        ),
    );
  });
  ipcMain.handle(Channels.exportPdf, async (e, html: unknown, suggestedName: unknown) => {
    if (!trusted(e) || typeof html !== 'string') forbidden();
    const win = fromEvent(e);
    const opts = {
      defaultPath: String(suggestedName),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    };
    const result = await pickToSave(win, opts);
    if (result.canceled || !result.filePath) return null;
    const { path: target, askOverwrite } = await pdfExportTarget(result.filePath);
    if (askOverwrite) {
      const confirm = {
        type: 'warning' as const,
        buttons: ['Replace', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        message: `“${path.basename(target)}” already exists. Do you want to replace it?`,
        detail: target,
      };
      if ((await askBox(win, confirm)) !== 0) return null;
    }
    const pdf = await withPrintWindow(html, (w) =>
      w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true }),
    );
    await writeAtomic(target, pdf);
    return target;
  });

  ipcMain.handle(Channels.openDialog, async (e) => {
    if (!trusted(e)) forbidden();
    const win = fromEvent(e);
    const result = await pickToOpen(win, { properties: ['openFile'], filters: OPEN_FILTERS });
    const p = result.filePaths[0];
    return result.canceled || !p ? null : readNative(p);
  });
  ipcMain.handle(Channels.readFile, async (e, p: unknown) => {
    if (!trusted(e)) forbidden();
    return readNative(await allowRead(fromEvent(e), p));
  });
  ipcMain.handle(Channels.saveFile, (e, p: unknown, bytes: Uint8Array, expected: unknown, force: boolean) => {
    if (!trusted(e) || !grants.has(p)) forbidden();
    return writeNative(p, bytes, typeof expected === 'string' ? expected : null, force);
  });
  ipcMain.handle(Channels.renameFile, (e, p: unknown, name: unknown) => {
    if (!trusted(e) || !grants.has(p)) forbidden();
    return renameNative(p, name);
  });
  ipcMain.handle(Channels.saveDialog, async (e, suggestedName: string, bytes: Uint8Array) => {
    if (!trusted(e)) forbidden();
    const win = fromEvent(e);
    const name = String(suggestedName);
    const format = spreadsheetFormat(name);
    const filters = format ? [{ name: format.toUpperCase(), extensions: [format] }] : FILTERS;
    const opts = { defaultPath: name, filters };
    const result = await pickToSave(win, opts);
    if (result.canceled || !result.filePath) return null;
    const refused = saveAsMismatch(name, result.filePath);
    if (refused) throw new Error(refused);
    return writeNative(result.filePath, bytes, null, true);
  });
  ipcMain.on(Channels.setDocumentState, (e, s: DocumentState) => {
    const win = fromEvent(e);
    if (!win || !trusted(e)) return;
    win.setTitle(s.title);
    win.setDocumentEdited(s.dirty);
    if (process.platform === 'darwin') win.setRepresentedFilename(grants.has(s.path) ? s.path : '');
  });
  ipcMain.on(Channels.setTitleBarHeight, (e, height: unknown) => {
    const win = fromEvent(e);
    if (!win || !trusted(e) || process.platform !== 'darwin') return;
    if (typeof height !== 'number' || !Number.isFinite(height) || height < 20 || height > 120) return;
    // The controls are 14px tall; 28px is the standard bar, where macOS's own spot is right.
    win.setWindowButtonPosition(height === 28 ? null : { x: 16, y: Math.round((height - 14) / 2) });
  });
  ipcMain.on(Channels.setMenu, (e, items: readonly NativeMenuItem[]) => {
    const win = fromEvent(e);
    if (!win || !trusted(e)) return;
    const template = withStandardMenus(toTemplate(items, win), process.platform);
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  });
  ipcMain.on(Channels.captureKeys, (e, on: unknown) => {
    const win = fromEvent(e);
    const state = win && windows.get(win.id);
    if (!win || !state || !trusted(e) || typeof on !== 'boolean') return;
    state.capturingKeys = on && win.isFocused();
  });
  ipcMain.on(Channels.closeAck, (e) => {
    const win = fromEvent(e);
    const state = win && windows.get(win.id);
    if (!state || !trusted(e)) return;
    if (state.closeTimer) clearTimeout(state.closeTimer);
    state.closeTimer = null;
  });
  ipcMain.on(Channels.confirmClose, (e) => {
    const win = fromEvent(e);
    const state = win && windows.get(win.id);
    if (!win || !state || !trusted(e)) return;
    state.allowClose = true;
    win.close();
  });
  ipcMain.on(Channels.cancelClose, (e) => {
    if (trusted(e)) quitting = false;
  });
  ipcMain.on(Channels.watch, (e, p: unknown) => {
    const win = fromEvent(e);
    const state = win && windows.get(win.id);
    if (!win || !state || !trusted(e)) return;
    stopWatching(state);
    if (!grants.has(p)) return;
    // Watch the folder, so the watch survives atomic replaces (ours and other apps').
    state.stopWatch = watchFile(p, () => {
      void stat(p)
        .then((s) => {
          const known = knownMtime.get(p);
          if (known !== undefined && Math.abs(s.mtimeMs - known) <= 1) return; // our own save
          if (!win.isDestroyed()) win.webContents.send(Channels.externalChange, p);
        })
        .catch(() => {}); // gone for now (mid-replace or deleted): a later event will tell
    });
  });
}

/** Open files in the first window, or remember them until one has loaded. */
function openInWindow(paths: readonly string[]): void {
  const win = BrowserWindow.getAllWindows()[0];
  if (win && !win.webContents.isLoading()) {
    for (const p of paths) win.webContents.send(Channels.openFile, p);
    return;
  }
  pendingOpen.push(...paths);
  if (!win && app.isReady()) createWindow();
}

app.on('open-file', (e, p) => {
  e.preventDefault();
  openInWindow(grantAll([path.resolve(p)]));
});

app.on('second-instance', (_e, argv, workingDirectory) => {
  const files = grantAll(spreadsheetArgs(argv.slice(1), workingDirectory));
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
  if (files.length > 0 || !win) openInWindow(files);
});

app.on('before-quit', () => {
  quitting = true;
});

void app.whenReady().then(async () => {
  if (!single) return; // quitting: the running instance has the files
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(webRoot, decodeURIComponent(pathname)));
    if (!file.startsWith(webRoot + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  registerIpc();
  await grants.load();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  // macOS keeps the app running when its last window closes, except after Cmd+Q.
  if (process.platform !== 'darwin' || quitting) app.quit();
});
