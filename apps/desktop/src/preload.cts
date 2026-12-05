// Sandboxed preload: may only require('electron'), so channel names are inlined here.
// Keep them in step with `Channels` in bridge.ts.
import type {
  CapturedKey,
  DocumentState,
  NativeFile,
  NativeMenuItem,
  PrintPaper,
  SavedFile,
} from './bridge.ts';

// A sandboxed preload is CommonJS and can only reach Electron through require().
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/consistent-type-imports
const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

function on(channel: string, cb: (...args: never[]) => void): () => void {
  const listener = (_e: unknown, ...args: unknown[]) => (cb as (...a: unknown[]) => void)(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('cellestraNative', {
  platform: process.platform,
  openDialog: (): Promise<NativeFile | null> => ipcRenderer.invoke('cellestra:open-dialog'),
  readFile: (path: string): Promise<NativeFile> => ipcRenderer.invoke('cellestra:read-file', path),
  saveFile: (
    path: string,
    bytes: Uint8Array,
    expectedVersion: string | null,
    force: boolean,
  ): Promise<SavedFile> => ipcRenderer.invoke('cellestra:save-file', path, bytes, expectedVersion, force),
  saveDialog: (suggestedName: string, bytes: Uint8Array): Promise<SavedFile | null> =>
    ipcRenderer.invoke('cellestra:save-dialog', suggestedName, bytes),
  renameFile: (path: string, name: string): Promise<SavedFile> =>
    ipcRenderer.invoke('cellestra:rename-file', path, name),
  setDocumentState: (state: DocumentState): void => ipcRenderer.send('cellestra:document-state', state),
  setMenu: (menu: readonly NativeMenuItem[]): void => ipcRenderer.send('cellestra:set-menu', menu),
  setTitleBarHeight: (height: number): void => ipcRenderer.send('cellestra:title-bar-height', height),
  confirmClose: (): void => ipcRenderer.send('cellestra:confirm-close'),
  cancelClose: (): void => ipcRenderer.send('cellestra:cancel-close'),
  watch: (path: string | null): void => ipcRenderer.send('cellestra:watch', path),
  print: (html: string, paper: PrintPaper): Promise<boolean> =>
    ipcRenderer.invoke('cellestra:print', html, paper),
  exportPdf: (html: string, suggestedName: string): Promise<string | null> =>
    ipcRenderer.invoke('cellestra:export-pdf', html, suggestedName),
  captureKeys: (on: boolean): void => ipcRenderer.send('cellestra:capture-keys', on),
  onCapturedKey: (cb: (key: CapturedKey) => void) => on('cellestra:captured-key', cb),
  onCommand: (cb: (id: string) => void) => on('cellestra:command', cb),
  onOpenFile: (cb: (path: string) => void) => on('cellestra:open-file', cb),
  onCloseRequested: (cb: () => void) =>
    on('cellestra:close-requested', () => {
      // Tell the main process the page is alive before it starts asking about unsaved changes.
      ipcRenderer.send('cellestra:close-ack');
      cb();
    }),
  onExternalChange: (cb: (path: string) => void) => on('cellestra:external-change', cb),
});
