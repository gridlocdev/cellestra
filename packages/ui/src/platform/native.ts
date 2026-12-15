// What the desktop app's bridge (apps/desktop/src-tauri/src/bridge.js) puts in the page as `cellestraNative`. The iOS app's bridge
// script (apps/ios/src/main.ts) puts one in place too, with the folder calls below.
export interface NativeFile {
  readonly path: string;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly modified: number;
  /** A hash of the contents, passed back on save to detect outside edits. */
  readonly version: string;
  /** LibreOffice's lock file beside the file, as text. Optional: older desktop builds omit it. */
  readonly lock?: string | null;
}
export interface SavedFile {
  readonly path: string;
  readonly name: string;
  readonly modified: number;
  readonly version: string;
}
export interface NativeMenuItem {
  readonly label?: string;
  readonly command?: string;
  readonly accelerator?: string;
  readonly enabled?: boolean;
  readonly checked?: boolean;
  readonly role?: string;
  readonly type?: 'normal' | 'separator' | 'checkbox' | 'submenu';
  readonly submenu?: readonly NativeMenuItem[];
}
export interface DocumentState {
  readonly title: string;
  readonly dirty: boolean;
  readonly path: string | null;
}
export interface PrintPaper {
  readonly width: number;
  readonly height: number;
  /** The page setup's margins in mm, for a shell that lays the pages out itself (iOS). */
  readonly margins?: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
}
/** A folder the user let the app use (iOS: picked in the Files picker). `id` is its path. */
export interface NativeFolder {
  readonly id: string;
  readonly name: string;
}
/** A spreadsheet or a folder inside a `NativeFolder`. */
export interface NativeEntry {
  readonly name: string;
  readonly kind: 'file' | 'dir';
  readonly size: number;
  /** Last modified, in ms since the epoch. */
  readonly modified: number;
}
/** A key the desktop app held back during a lookup, with the fields shortcuts read. */
export interface CapturedKey {
  readonly key: string;
  readonly code: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}
export interface CellestraNative {
  readonly platform: string;
  openDialog(): Promise<NativeFile | null>;
  readFile(path: string): Promise<NativeFile>;
  saveFile(
    path: string,
    bytes: Uint8Array,
    expectedVersion: string | null,
    force: boolean,
  ): Promise<SavedFile>;
  saveDialog(suggestedName: string, bytes: Uint8Array): Promise<SavedFile | null>;
  /** Give a file a new name in its folder, never replacing another. Optional: older desktop builds. */
  renameFile?(path: string, name: string): Promise<SavedFile>;
  setDocumentState(state: DocumentState): void;
  setMenu(menu: readonly NativeMenuItem[]): void;
  /**
   * macOS: the height of the page's own title bar, so the window controls sit centred in it.
   * Optional so an older desktop build without it still works.
   */
  setTitleBarHeight?(height: number): void;
  confirmClose(): void;
  /** The close (or quit) was cancelled; the window stays open. */
  cancelClose(): void;
  watch(path: string | null): void;
  /** Print a document through the system print dialog; false when cancelled. Optional: older builds. */
  print?(html: string, paper: PrintPaper): Promise<boolean>;
  /** Save a document as PDF where the user picks; the path, or null when cancelled. */
  exportPdf?(html: string, suggestedName: string, paper?: PrintPaper): Promise<string | null>;
  /**
   * A shell with no system file dialog (iOS) works in folders the user granted, and the app shows its own
   * folder dialog for Open and Save As (`NativeStore.capabilities.browse`). The granted folders:
   */
  folders?(): Promise<NativeFolder[]>;
  /** Ask the system for another folder to grant; null when the user cancels. */
  addFolder?(): Promise<NativeFolder | null>;
  /** The folders and spreadsheets in a folder at `path`. */
  listFolder?(path: string): Promise<NativeEntry[]>;
  /** Save a new file at `path`; throws EXISTS when one is there, unless `overwrite`. */
  createFile?(path: string, bytes: Uint8Array, overwrite: boolean): Promise<SavedFile>;
  /**
   * While on, the window holds keys back from the menu bar and the page and sends them to
   * `onCapturedKey` instead (the Keyboard Shortcuts lookup). Escape always gets through and turns
   * it off. Optional: older desktop builds.
   */
  captureKeys?(on: boolean): void;
  onCapturedKey?(cb: (key: CapturedKey) => void): () => void;
  /**
   * The path of the file with this name that was just dropped on the page, so Save goes back to it; null when
   * there is none. Optional: macOS only.
   */
  droppedPath?(name: string): Promise<string | null>;
  onCommand(cb: (id: string) => void): () => void;
  onOpenFile(cb: (path: string) => void): () => void;
  onCloseRequested(cb: () => void): () => void;
  onExternalChange(cb: (path: string) => void): () => void;
}

export const CONFLICT = 'CELLESTRA_CONFLICT';
/** A rename found another file with the new name. */
export const EXISTS = 'CELLESTRA_EXISTS';
/** A rename found LibreOffice's lock file beside the file. */
export const LOCKED = 'CELLESTRA_LOCKED';

/** The bridge of the iOS app, which has no windows, menu bar or system file dialog. */
export function onIos(native: { readonly platform?: string } | null): boolean {
  return native?.platform === 'ios';
}

/** The desktop app's (or iOS app's) bridge, or null in a plain browser. */
export function nativeBridge(): CellestraNative | null {
  return (globalThis as { cellestraNative?: CellestraNative }).cellestraNative ?? null;
}
