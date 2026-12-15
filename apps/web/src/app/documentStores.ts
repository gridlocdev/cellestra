import {
  ConflictError,
  type BrowserStore,
  type DocumentRef,
  type FilePicker,
  type FileStore,
  type FolderSource,
  type FolderStore,
  type NasStore,
  type NativeStore,
  type OpenedDocument,
} from '@cellestra/ui';

/** A place in a folder the user chose in the app's folder dialog (a NAS folder, or one granted on iOS). */
export interface FolderLocation {
  readonly root: string;
  readonly path: string;
}

/** The questions a folder picker (the NAS, the iOS app) asks through the app's own dialogs. */
export interface FolderDialogs {
  /** Show the folder browser on `source`. Null when cancelled. */
  choose(source: FolderSource, mode: 'open' | 'save', suggestedName?: string): Promise<FolderLocation | null>;
  /** A file of that name is already there: whether to overwrite it. */
  confirmOverwrite(e: ConflictError): Promise<boolean>;
}

export interface DocumentStoresOptions {
  readonly browser: BrowserStore;
  /** The desktop app's file system, or the iOS app's granted folders; null in a browser. */
  readonly native: NativeStore | null;
  readonly nas: NasStore;
  /** Whether the NAS server answered, so Open and Save As go there. Read at each call. */
  readonly nasAvailable: () => boolean;
  readonly folderDialogs: FolderDialogs;
}

/**
 * The file stores a document can live in, and which one Open and Save As use. Callers ask for a
 * store by document or for the primary picker; they never switch on the store's kind.
 */
export class DocumentStores {
  readonly browser: BrowserStore;
  readonly native: NativeStore | null;
  nas: NasStore;
  readonly #nasAvailable: () => boolean;
  readonly #nasPicker: FilePicker;
  /** The iOS app's: its folders are listed in the app's folder dialog, as the NAS's are. */
  readonly #nativePicker: FilePicker | null;

  constructor(options: DocumentStoresOptions) {
    this.browser = options.browser;
    this.native = options.native;
    this.nas = options.nas;
    this.#nasAvailable = options.nasAvailable;
    this.#nasPicker = folderPicker(() => this.nas, options.folderDialogs);
    const native = options.native;
    this.#nativePicker = native?.capabilities.browse
      ? folderPicker(() => native, options.folderDialogs)
      : null;
  }

  /** The store that holds `ref`. A native file seen in a browser falls back to the browser store. */
  storeFor(ref: DocumentRef): FileStore {
    if (ref.store === 'native' && this.native) return this.native;
    if (ref.store === 'nas') return this.nas;
    return this.browser;
  }

  /** Where Open and Save As go: the desktop app's file system (iOS: its folders), else the NAS, else this computer. */
  get primary(): FilePicker {
    if (this.native) return this.#nativePicker ?? this.native;
    return this.#nasAvailable() ? this.#nasPicker : this.browser;
  }

  /** Open a document again from where it was last seen (a recent file). */
  reopen(ref: DocumentRef): Promise<OpenedDocument> {
    return this.storeFor(ref).reload(ref);
  }

  /** Whether Rename can give `ref`'s file itself a new name; when not, only the document is renamed. */
  canRename(ref: DocumentRef): boolean {
    return this.storeFor(ref).canRename(ref);
  }

  /** Whether Save writes `ref` back in place; when not, Save asks where (Save As). */
  canSaveInPlace(ref: DocumentRef): boolean {
    const store = this.storeFor(ref);
    return store.capabilities.saveInPlace && store.canSaveInPlace(ref);
  }
}

/**
 * Open and Save As in a store with folders (the NAS, the iOS app): the app's folder dialog picks the place, the
 * store reads or writes it.
 */
export function folderPicker(store: () => FolderStore, dialogs: FolderDialogs): FilePicker {
  return {
    async pick() {
      const where = await dialogs.choose(store(), 'open');
      return where ? store().open(where.root, where.path) : null;
    },
    async saveAs(name, bytes) {
      const where = await dialogs.choose(store(), 'save', name);
      if (!where) return null;
      try {
        return await store().saveNew(where.root, where.path, bytes);
      } catch (e) {
        if (!(e instanceof ConflictError) || e.reason !== 'exists') throw e;
        return (await dialogs.confirmOverwrite(e))
          ? store().saveNew(where.root, where.path, bytes, true)
          : null;
      }
    },
  };
}
