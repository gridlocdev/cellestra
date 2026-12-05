/**
 * The contract between the Electron main process and the renderer, shared by `main.ts` and
 * `preload.cts`. The renderer sees `window.cellestraNative` (typed again on the UI side in
 * `packages/ui/src/platform/native.ts` — keep the two in step).
 */

export interface NativeFile {
  readonly path: string;
  readonly name: string;
  readonly bytes: Uint8Array;
  /** mtime in ms when read. */
  readonly modified: number;
  /** A hash of the contents; passed back on save to detect outside edits. */
  readonly version: string;
  /** The text of LibreOffice's `.~lock.<name>#` beside the file when it was read, else null. */
  readonly lock: string | null;
}

export interface SavedFile {
  readonly path: string;
  readonly name: string;
  readonly modified: number;
  readonly version: string;
}

/** A menu the renderer builds from its command catalog; `command` ids come back via onCommand. */
export interface NativeMenuItem {
  readonly label?: string;
  readonly command?: string;
  readonly accelerator?: string;
  readonly enabled?: boolean;
  readonly checked?: boolean;
  readonly role?: string;
  readonly type?: 'separator' | 'checkbox' | 'normal';
  readonly submenu?: readonly NativeMenuItem[];
}

export interface DocumentState {
  readonly title: string;
  readonly dirty: boolean;
  readonly path: string | null;
}

/** A key held back during the Keyboard Shortcuts lookup, with the fields shortcuts read. */
export interface CapturedKey {
  readonly key: string;
  readonly code: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/** The paper a print job uses, as the page setup gives it (mm, as the page lies). */
export interface PrintPaper {
  readonly width: number;
  readonly height: number;
}

export const Channels = {
  openDialog: 'cellestra:open-dialog',
  readFile: 'cellestra:read-file',
  saveFile: 'cellestra:save-file',
  saveDialog: 'cellestra:save-dialog',
  renameFile: 'cellestra:rename-file',
  setDocumentState: 'cellestra:document-state',
  setMenu: 'cellestra:set-menu',
  setTitleBarHeight: 'cellestra:title-bar-height',
  confirmClose: 'cellestra:confirm-close',
  /** The renderer kept the window open (the user cancelled the unsaved-changes prompt). */
  cancelClose: 'cellestra:cancel-close',
  /** Sent by the preload as soon as a close request arrives: proves the renderer is alive. */
  closeAck: 'cellestra:close-ack',
  watch: 'cellestra:watch',
  print: 'cellestra:print',
  exportPdf: 'cellestra:export-pdf',
  /** Turn the Keyboard Shortcuts lookup's key capture on or off (see keyCapture.ts). */
  captureKeys: 'cellestra:capture-keys',
  // main → renderer
  command: 'cellestra:command',
  openFile: 'cellestra:open-file',
  closeRequested: 'cellestra:close-requested',
  externalChange: 'cellestra:external-change',
  capturedKey: 'cellestra:captured-key',
} as const;

/** Thrown (as an IPC error message prefix) when the file changed on disk since it was opened. */
export const CONFLICT = 'CELLESTRA_CONFLICT';
/** Thrown (as a prefix) when a rename finds another file with the new name. */
export const EXISTS = 'CELLESTRA_EXISTS';
/** Thrown (as a prefix) when a rename finds LibreOffice's lock file beside the file. */
export const LOCKED = 'CELLESTRA_LOCKED';
