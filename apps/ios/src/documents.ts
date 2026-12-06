/**
 * The data half of the `cellestraNative` bridge on iOS (PRD §6.10), built on `Files` and keeping the desktop
 * app's file rules: a file's version is a hash of its contents; a save checks the version first and refuses on a
 * mismatch; writes are atomic; a rename never replaces another file or one LibreOffice has open; Excel workbooks
 * are only read.
 *
 * The app's own folder in Files (On My iPhone ▸ Cellestra) is always there, and the user grants more in the Files
 * picker; the app's own Open dialog lists them, its own first. A folder's path inside an
 * iOS app's container changes when the app is reinstalled or updated, so the page knows each folder by the path it
 * had when it was picked (its key), which recent files keep, and the bridge maps keys to where the folders are now.
 */
import {
  debounce,
  CONFLICT,
  EXISTS,
  LOCKED,
  type CellestraNative,
  type NativeEntry,
  type NativeFile,
  type NativeFolder,
  type SavedFile,
} from '@cellestra/ui';
import { OWN_FOLDER, type Files, type Folder } from './files.ts';

/** The plugin's code for a file or folder that isn't there. */
export const NOT_FOUND = 'CELLESTRA_NOT_FOUND';

/** What Cellestra opens, and what it writes (never an Excel workbook, even one it opened). */
const OPENABLE = /\.(ods|csv|tsv|xlsx|xlsm)$/i;
const WRITABLE = /\.(ods|csv|tsv)$/i;
/** Other apps' changes come in bursts (a sync client writes, renames, sets the date): look once they settle. */
const CHANGE_SETTLE_MS = 300;

export type DocumentsData = Pick<
  CellestraNative,
  'readFile' | 'saveFile' | 'renameFile' | 'watch' | 'onExternalChange'
> &
  Required<Pick<CellestraNative, 'folders' | 'addFolder' | 'listFolder' | 'createFile'>> & {
    /** Look at the watched file again (the app came back from the background). */
    recheck(): void;
  };

const baseName = (p: string): string => p.slice(p.lastIndexOf('/') + 1);
const dirName = (p: string): string => p.slice(0, p.lastIndexOf('/')) || '/';
const inside = (root: string, p: string): boolean => p === root || p.startsWith(`${root}/`);
const folderOf = (key: string): NativeFolder => ({ id: key, name: baseName(key) || key });

/** The error the page reads as "the file is gone" (`isNotFound`). */
function notFound(path: string): Error {
  const e = new Error(`“${baseName(path)}” isn’t there any more.`);
  e.name = 'NotFoundError';
  return e;
}

const isNotFound = (e: unknown): boolean => e instanceof Error && e.message.includes(NOT_FOUND);

/** Refuses a new name the desktop app would refuse: a folder in it, a hidden name, another extension. */
function renamed(path: string, name: string): string {
  const clean = name.normalize('NFC');
  const control = [...clean].some((c) => c.charCodeAt(0) < 0x20 || c === '\u007f');
  if (!clean || control || /[/\\]/.test(clean) || clean.startsWith('.') || clean.endsWith('.'))
    throw new Error('Bad file name');
  if (new TextEncoder().encode(clean).length > 255) throw new Error('The file name is too long');
  const ext = (p: string) => /\.[^./]*$/.exec(p)?.[0].toLowerCase() ?? '';
  if (ext(clean) !== ext(path)) throw new Error('A rename keeps the file type');
  return `${dirName(path)}/${clean}`;
}

export function documentsData(files: Files): DocumentsData {
  /** Granted folders: key → where it is now (absent when it can't be reached now). */
  let folders = new Map<string, string | undefined>();
  /** Keys of the app's own folder; a folder picked before it was listed by itself keeps its key for recent files. */
  let own = new Set<string>();
  let loaded: Promise<void> | null = null;
  const load = (): Promise<void> =>
    (loaded ??= files.folders().then((list: Folder[]) => {
      folders = new Map(list.map((f) => [f.key, f.path]));
      own = new Set(list.filter((f) => f.own).map((f) => f.key));
    }));

  /** The key of the folder holding `p`, the longest first (a folder picked inside another). */
  const keyOf = (p: string): string | undefined =>
    [...folders.keys()].filter((k) => inside(k, p)).sort((a, b) => b.length - a.length)[0];

  /** Where `p` (under a key) is now. */
  const real = (p: string): string => {
    const key = keyOf(p);
    if (key === undefined) throw new Error('Forbidden');
    const now = folders.get(key);
    if (now === undefined) throw new Error(`“${baseName(key)}” can’t be reached right now.`);
    return now + p.slice(key.length);
  };

  // One call at a time, in order: a save can't overtake the rename before it.
  let last: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const task = async (): Promise<T> => {
      await load();
      return await fn();
    };
    const next = last.then(task, task);
    last = next;
    return next;
  };

  /** A file call on `path` whose "not there" becomes the page's NotFoundError. */
  const at = <T>(path: string, fn: (now: string) => Promise<T>): Promise<T> =>
    serial(async () => {
      try {
        return await fn(real(path));
      } catch (e) {
        throw isNotFound(e) ? notFound(path) : e;
      }
    });

  /** The text of LibreOffice's `.~lock.<name>#` beside the file, or null when there is none. */
  const lockText = async (now: string): Promise<string | null> => {
    const lock = `${dirName(now)}/.~lock.${baseName(now)}#`;
    try {
      if (!(await files.stat(lock))) return null;
      const { bytes } = await files.read(lock);
      return new TextDecoder().decode(bytes.subarray(0, 4096));
    } catch {
      return null; // none, or unreadable: nothing to warn about
    }
  };

  // The watched file, and the version Cellestra last read, wrote or reported, so only someone else's change counts.
  let watched: string | null = null;
  const known = new Map<string, string>();
  const listeners = new Set<(path: string) => void>();
  const check = (): Promise<void> =>
    serial(async () => {
      const path = watched;
      if (path === null || !listeners.size) return;
      const now = await files.currentVersion(real(path));
      if (now === (known.get(path) ?? null)) return;
      if (now === null) known.delete(path);
      else known.set(path, now);
      for (const cb of listeners) cb(path);
    });
  const recheck = (): void => {
    check().catch((e: unknown) => console.warn('Cellestra can’t check the file for changes:', e));
  };
  const settle = debounce(CHANGE_SETTLE_MS, recheck);

  const write = async (path: string, now: string, bytes: Uint8Array): Promise<SavedFile> => {
    const { stat, version } = await files.write(now, bytes);
    known.set(path, version);
    return { path, name: baseName(path), modified: stat.modified, version };
  };

  return {
    readFile: (path) =>
      at(path, async (now): Promise<NativeFile> => {
        if (!OPENABLE.test(path)) throw new Error('Forbidden');
        const { bytes, stat, version } = await files.read(now);
        known.set(path, version);
        const lock = await lockText(now);
        return { path, name: baseName(path), bytes, modified: stat.modified, version, lock };
      }),

    // As the desktop app: a save over a version it didn't read is refused; a file deleted since is written again.
    saveFile: (path, bytes, expected, force) =>
      at(path, async (now) => {
        if (!WRITABLE.test(path)) throw new Error('Forbidden');
        if (!force && expected !== null) {
          const current = await files.currentVersion(now);
          if (current !== null && current !== expected)
            throw new Error(`${CONFLICT}: the file changed on disk`);
        }
        return write(path, now, bytes);
      }),

    createFile: (path, bytes, overwrite) =>
      at(path, async (now) => {
        if (!WRITABLE.test(path)) throw new Error('Save as .ods, .csv, or .tsv');
        if (!overwrite && (await files.stat(now))) throw new Error(`${EXISTS}: another file has that name`);
        return write(path, now, bytes);
      }),

    renameFile: (path, name) =>
      at(path, async (now) => {
        if (!WRITABLE.test(path)) throw new Error('Forbidden');
        const target = renamed(path, name);
        if ((await lockText(now)) !== null) throw new Error(`${LOCKED}: the file is open in LibreOffice`);
        const to = real(target);
        await files.move(now, to);
        known.delete(path);
        const [stat, version] = await Promise.all([files.stat(to), files.currentVersion(to)]);
        if (!stat || version === null) throw new Error(`${NOT_FOUND}: ${name}`);
        known.set(target, version);
        return { path: target, name: baseName(target), modified: stat.modified, version };
      }),

    // The app's own folder first, once, then the folders the user picked.
    folders: () =>
      serial(async () => {
        const first = own.has(OWN_FOLDER) ? [OWN_FOLDER] : [...own].slice(0, 1);
        const picked = [...folders.keys()].filter((k) => !own.has(k)).sort((a, b) => a.localeCompare(b));
        return [...first, ...picked].map(folderOf);
      }),

    addFolder: () =>
      serial(async () => {
        const picked = await files.pickFolder();
        if (!picked) return null;
        folders.set(picked.key, picked.path);
        // The app's own folder is listed already: picking it adds no second entry.
        if (picked.own) {
          own.add(picked.key);
          return folderOf(own.has(OWN_FOLDER) ? OWN_FOLDER : picked.key);
        }
        return folderOf(picked.key);
      }),

    // Folders and the files Cellestra opens, folders first; hidden files (LibreOffice's locks) are left out.
    listFolder: (path) =>
      at(path, async (now) => {
        const entries = await files.list(now);
        return entries
          .filter((e) => !e.name.startsWith('.') && (e.kind === 'dir' || OPENABLE.test(e.name)))
          .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1))
          .map((e): NativeEntry => ({ name: e.name, kind: e.kind, size: e.size, modified: e.modified }));
      }),

    // The plugin watches the file's folder, so the watch outlives an atomic replace (ours or another app's).
    watch: (path) => {
      watched = path;
      settle.cancel();
      serial(() => files.watch(path === null ? null : real(dirName(path)))).catch((e: unknown) =>
        console.warn('Cellestra can’t watch the folder for changes:', e),
      );
    },

    onExternalChange: (cb) => {
      listeners.add(cb);
      const off = files.onChanged(() => settle.call());
      return () => {
        off();
        listeners.delete(cb);
      };
    },

    recheck,
  };
}
