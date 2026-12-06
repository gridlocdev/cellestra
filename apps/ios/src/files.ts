/**
 * The file calls the iOS bridge needs, on folders the user picked in the Files picker (PRD §6.10). `pluginFiles`
 * is the real one, over the app's own Swift plugin (ios/App/App/CellestraFilesPlugin.swift); tests pass an
 * in-memory one. Paths are absolute, as the plugin sees them now.
 */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface FileStat {
  readonly kind: 'file' | 'dir';
  readonly size: number;
  /** Last modified, in ms since the epoch. */
  readonly modified: number;
  readonly created: number;
  readonly ino: number;
}

/** A granted folder: `key` is the path it had when picked, `path` where it is now (absent: not reachable now). */
export interface Folder {
  readonly key: string;
  readonly path?: string;
  /** It is the app's own folder in Files (On My iPhone ▸ Cellestra), which needs no picking. */
  readonly own?: boolean;
}

export type PickedFolder = Folder & { readonly path: string };

/** The key of the app's own folder, which the plugin lists first. */
export const OWN_FOLDER = '/Cellestra';

/** Bytes as written or read, with their stat and version (a hash of the contents, as the desktop app's). */
export interface FileData {
  readonly bytes: Uint8Array;
  readonly stat: FileStat;
  readonly version: string;
}

export interface Files {
  /** Ask the user for a folder; null when they cancel. */
  pickFolder(): Promise<PickedFolder | null>;
  /** The app's own folder first, then every folder granted so far. */
  folders(): Promise<Folder[]>;
  stat(path: string): Promise<FileStat | null>;
  /** The entries in a folder; our own temp files are left out. Throws NOT_FOUND when there is no folder. */
  list(dir: string): Promise<(FileStat & { readonly name: string })[]>;
  read(path: string): Promise<FileData>;
  /** The version of the file as it is now; null when there is no file. */
  currentVersion(path: string): Promise<string | null>;
  /** Replaces the file atomically (temp file, then rename); returns its new stat and version. */
  write(path: string, bytes: Uint8Array): Promise<Omit<FileData, 'bytes'>>;
  /** Renames a file; refuses a taken name (EXISTS) unless it is the same file. */
  move(from: string, to: string): Promise<void>;
  /** Watch one folder for other apps' changes; null stops. */
  watch(path: string | null): Promise<void>;
  onChanged(cb: (paths: readonly string[]) => void): () => void;
}

interface Plugin {
  pickFolder(): Promise<Partial<PickedFolder>>;
  folders(): Promise<{ folders: Folder[] }>;
  stat(o: { path: string }): Promise<{ stat?: FileStat }>;
  list(o: { path: string }): Promise<{ entries: (FileStat & { name: string })[] }>;
  read(o: { path: string }): Promise<{ data: string; stat: FileStat; version: string }>;
  currentVersion(o: { path: string }): Promise<{ version?: string }>;
  write(o: { path: string; data: string }): Promise<{ stat: FileStat; version: string }>;
  move(o: { path: string; to: string }): Promise<void>;
  watch(o: { path?: string }): Promise<void>;
  addListener(event: 'changed', cb: (e: { paths: string[] }) => void): Promise<PluginListenerHandle>;
}

/** Bytes per String.fromCharCode call when encoding base64, to stay under the argument limit. */
const BASE64_CHUNK = 0x8000;

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK)
    binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK));
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function pluginFiles(): Files {
  const p = registerPlugin<Plugin>('CellestraFiles');
  return {
    async pickFolder() {
      const { key, path, own } = await p.pickFolder();
      return key && path ? { key, path, own: own === true } : null;
    },
    async folders() {
      return (await p.folders()).folders;
    },
    async stat(path) {
      return (await p.stat({ path })).stat ?? null;
    },
    async list(dir) {
      return (await p.list({ path: dir })).entries;
    },
    async read(path) {
      const { data, stat, version } = await p.read({ path });
      return { bytes: fromBase64(data), stat, version };
    },
    async currentVersion(path) {
      return (await p.currentVersion({ path })).version ?? null;
    },
    write: (path, bytes) => p.write({ path, data: toBase64(bytes) }),
    move: (from, to) => p.move({ path: from, to }),
    watch: (path) => p.watch(path === null ? {} : { path }),
    onChanged(cb) {
      const handle = p.addListener('changed', (e) => cb(e.paths));
      return () => {
        handle.then((h) => h.remove()).catch((e: unknown) => console.warn(e));
      };
    },
  };
}
