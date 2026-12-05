import { CONFLICT, EXISTS, LOCKED, type CellestraNative, type NativeFile, type SavedFile } from './native.ts';
import { parseLockFile } from './lockFile.ts';
import {
  ConflictError,
  type DocumentRef,
  type FilePicker,
  type FileStore,
  type FolderStore,
  type OpenedDocument,
  type StoreCapabilities,
} from './fileStore.ts';
import type { NasEntry, NasRoot } from './nasStore.ts';

/**
 * Files on disk through Electron's main process, or in the folders granted in the iOS app. Version = a hash of
 * the contents, checked again before each save. Electron has system dialogs for Open and Save As; on iOS the
 * app's own folder dialog lists the granted folders (`capabilities.browse`) and calls `open` or `saveNew`.
 */
export class NativeStore implements FileStore, FilePicker, FolderStore {
  readonly kind = 'native' as const;
  readonly label = 'Files';
  readonly capabilities: StoreCapabilities;
  readonly bridge: CellestraNative;
  /** Grant another folder (the iOS Files picker); absent where the system dialogs reach every file. */
  readonly addRoot?: () => Promise<NasRoot | null>;

  constructor(bridge: CellestraNative) {
    this.bridge = bridge;
    this.capabilities = { saveInPlace: true, browse: typeof bridge.listFolder === 'function', watch: true };
    const add = bridge.addFolder?.bind(bridge);
    if (add) this.addRoot = add;
  }

  async roots(): Promise<NasRoot[]> {
    return (await this.bridge.folders?.()) ?? [];
  }

  async list(root: string, path = ''): Promise<NasEntry[]> {
    if (!this.bridge.listFolder) return [];
    const entries = await this.bridge.listFolder(inFolder(root, path));
    return entries.map((e) => ({ ...e, path: path ? `${path}/${e.name}` : e.name }));
  }

  open(root: string, path: string): Promise<OpenedDocument> {
    return this.openPath(inFolder(root, path));
  }

  async saveNew(root: string, path: string, bytes: Uint8Array, overwrite = false): Promise<DocumentRef> {
    if (!this.bridge.createFile) throw new Error('This version of the app can’t save into a folder.');
    try {
      return toRef(await this.bridge.createFile(inFolder(root, path), bytes, overwrite));
    } catch (e) {
      const name = path.split('/').pop() ?? path;
      if (e instanceof Error && e.message.includes(EXISTS))
        throw new ConflictError('exists', `There is already a file called “${name}” in that folder.`);
      throw e;
    }
  }

  canSaveInPlace(): boolean {
    return true;
  }

  async pick(): Promise<OpenedDocument | null> {
    const f = await this.bridge.openDialog();
    return f ? opened(f) : null;
  }

  async openPath(path: string): Promise<OpenedDocument> {
    return opened(await this.bridge.readFile(path));
  }

  reload(ref: DocumentRef): Promise<OpenedDocument> {
    return this.openPath(ref.id);
  }

  async save(ref: DocumentRef, bytes: Uint8Array, opts: { force?: boolean } = {}): Promise<DocumentRef> {
    try {
      return toRef(await this.bridge.saveFile(ref.id, bytes, ref.version, opts.force ?? false));
    } catch (e) {
      // Errors cross IPC as plain messages; the main process prefixes conflicts with CONFLICT.
      if (e instanceof Error && e.message.includes(CONFLICT))
        throw new ConflictError('changed', 'The file changed on disk since you opened it.');
      throw e;
    }
  }

  canRename(): boolean {
    return typeof this.bridge.renameFile === 'function';
  }

  async rename(ref: DocumentRef, name: string): Promise<DocumentRef> {
    if (!this.bridge.renameFile) throw new Error('This version of the app can’t rename files.');
    try {
      return toRef(await this.bridge.renameFile(ref.id, name));
    } catch (e) {
      if (e instanceof Error && e.message.includes(EXISTS))
        throw new ConflictError('exists', `There is already a file called “${name}” in that folder.`);
      if (e instanceof Error && e.message.includes(LOCKED))
        throw new ConflictError('locked', 'The file is open in LibreOffice.');
      throw e;
    }
  }

  async saveAs(suggestedName: string, bytes: Uint8Array): Promise<DocumentRef | null> {
    const saved = await this.bridge.saveDialog(suggestedName, bytes);
    return saved ? toRef(saved) : null;
  }
}

/** The path of `path` (relative, '' for the folder itself) inside the folder `root`. */
function inFolder(root: string, path: string): string {
  return path ? `${root}/${path}` : root;
}

function opened(f: NativeFile): OpenedDocument {
  const doc = { ref: toRef(f), bytes: f.bytes };
  return f.lock ? { ...doc, lock: parseLockFile(f.lock) } : doc;
}

function toRef(f: SavedFile | NativeFile): DocumentRef {
  return { store: 'native', name: f.name, id: f.path, version: f.version };
}
