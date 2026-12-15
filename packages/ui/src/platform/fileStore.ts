import type { LockOwner } from './lockFile.ts';
import type { NasEntry, NasRoot } from './nasStore.ts';

/**
 * Where a document lives. The UI only ever talks to a FileStore; it never knows whether bytes came
 * from the browser, the NAS server, or the desktop app's native file system.
 */
export type StoreKind = 'browser' | 'nas' | 'native';

/** An opened document's identity and the version it was read at (for conflict-on-save). */
export interface DocumentRef {
  readonly store: StoreKind;
  readonly name: string;
  /** Store-specific locator: a native path, `root:path` on the NAS, or an opaque browser key. */
  readonly id: string;
  /** Etag (NAS) or mtime (native) at open/save; null when the store can't tell. */
  readonly version: string | null;
  /** Browser-only: the File System Access handle, when the browser granted one. */
  readonly handle?: FileSystemFileHandle;
  /**
   * Browser-only: the bytes went out as a download. The browser doesn't say whether the user
   * kept the file, so this is a copy, not a save: the document stays modified.
   */
  readonly downloaded?: boolean;
}

export interface OpenedDocument {
  readonly ref: DocumentRef;
  readonly bytes: Uint8Array;
  /** LibreOffice had the file open when it was read (a lock file beside it), where the store can tell. */
  readonly lock?: LockOwner;
}

export interface StoreCapabilities {
  /** Save writes back to the same file (false → Save downloads a copy). */
  readonly saveInPlace: boolean;
  /** The store can list folders (NAS) — the UI shows its own browser dialog. */
  readonly browse: boolean;
  /** The store can notice the file changing underneath us. */
  readonly watch: boolean;
}

export interface FileStore {
  readonly kind: StoreKind;
  readonly label: string;
  readonly capabilities: StoreCapabilities;
  /** Whether Save can write back over `ref` without asking where (a browser upload can't). */
  canSaveInPlace(ref: DocumentRef): boolean;
  /** Re-read a document (revert, external change). */
  reload(ref: DocumentRef): Promise<OpenedDocument>;
  /** Write back over `ref`. Throws ConflictError when it changed since `ref.version`, unless forced. */
  /**
   * `force` overwrites a file changed since it was opened. `ignoreLock` overwrites a file another
   * app (LibreOffice) has open, once the user chose to; `force` alone never does. `background`
   * (auto-save) never asks the user anything, such as a browser permission prompt; it fails with
   * NotAllowedError instead.
   */
  save(
    ref: DocumentRef,
    bytes: Uint8Array,
    opts?: { force?: boolean; ignoreLock?: boolean; background?: boolean },
  ): Promise<DocumentRef>;
  /** Whether `rename` can give the file itself a new name, in its own folder. */
  canRename(ref: DocumentRef): boolean;
  /**
   * Give the file a new name (`name` keeps the extension) in the same folder. Throws ConflictError
   * 'exists' when another file has that name and 'locked' when LibreOffice has the file open.
   */
  rename(ref: DocumentRef, name: string): Promise<DocumentRef>;
}

/**
 * How Open and Save As ask the user for a file. The browser and desktop stores have their own
 * pickers; the NAS has none (the app shows its own folder dialog), so it is not one.
 */
export interface FilePicker {
  /** Ask the user for a file to open. Null when cancelled. */
  pick(): Promise<OpenedDocument | null>;
  /** Ask where to save a new copy. Null when cancelled. */
  saveAs(suggestedName: string, bytes: Uint8Array): Promise<DocumentRef | null>;
}

/**
 * Where the app's own folder dialog lists from: the NAS server's folders, or the folders the user granted in the
 * iOS app. Entry paths are relative to their root.
 */
export interface FolderSource {
  /** Where the files are, as the dialog's title says it: "Open from NAS", "Open from Files". */
  readonly label: string;
  roots(): Promise<NasRoot[]>;
  list(root: string, path?: string): Promise<NasEntry[]>;
  /** Ask the system for another folder (the iOS Files picker); absent where the list is fixed (the NAS). */
  addRoot?(): Promise<NasRoot | null>;
  /** The NAS server's token, asked for when the server wants one. */
  token?: string | null;
}

/** A store whose Open and Save As go through the app's folder dialog: it reads or writes the place chosen there. */
export interface FolderStore extends FolderSource {
  open(root: string, path: string): Promise<OpenedDocument>;
  /** Save a new file; refuses (ConflictError 'exists') to replace one unless `overwrite`. */
  saveNew(root: string, path: string, bytes: Uint8Array, overwrite?: boolean): Promise<DocumentRef>;
}

/** The file changed (or is locked) since we opened it. `force` save overwrites anyway. */
export class ConflictError extends Error {
  readonly reason: 'changed' | 'locked' | 'exists';

  constructor(reason: 'changed' | 'locked' | 'exists', message: string) {
    super(message);
    this.name = 'ConflictError';
    this.reason = reason;
  }
}

/** What Cellestra saves: `.ods`, `.csv` and `.tsv`. */
export const SPREADSHEET_TYPES = {
  'application/vnd.oasis.opendocument.spreadsheet': ['.ods'],
  'text/csv': ['.csv'],
  'text/tab-separated-values': ['.tsv'],
} as const;

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const XLSM_MIME = 'application/vnd.ms-excel.sheet.macroEnabled.12';

/** What Cellestra opens: what it saves, and Excel workbooks it converts (PRD §8.19). */
export const OPENABLE_TYPES = {
  ...SPREADSHEET_TYPES,
  [XLSX_MIME]: ['.xlsx'],
  [XLSM_MIME]: ['.xlsm'],
} as const;

export const ACCEPT = '.ods,.csv,.tsv,.xlsx,.xlsm';

export function mimeFor(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.xlsx')) return XLSX_MIME;
  if (lower.endsWith('.xlsm')) return XLSM_MIME;
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.tsv')) return 'text/tab-separated-values';
  return 'application/vnd.oasis.opendocument.spreadsheet';
}
