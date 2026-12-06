// An in-memory stand-in for the iOS file plugin, with the plugin's refusals: paths outside a granted folder,
// a taken name on a move, a missing file. `failNextRename` makes the next atomic write fail at its rename.
import { createHash } from 'node:crypto';
import { EXISTS } from '@cellestra/ui';
import { NOT_FOUND } from '../src/documents.ts';
import { OWN_FOLDER, type FileStat, type Files, type Folder } from '../src/files.ts';

interface Node {
  kind: 'file' | 'dir';
  bytes: Uint8Array;
  modified: number;
  ino: number;
}

export interface MemoryFiles extends Files {
  /** Paths and contents, for checks. */
  readonly nodes: Map<string, Node>;
  /** The folder the next pickFolder returns (null: the user cancels). */
  nextPick: string | null;
  /** Where the app's own folder is (null: the plugin lists none, as before it did). */
  ownFolder: string | null;
  /** Folders granted, by key, and where each is now (undefined: unreachable). */
  readonly granted: Map<string, string | undefined>;
  failNextRename: boolean;
  /** The folder being watched. */
  watching: string | null;
  /** Pretend another app wrote `path`. */
  touch(path: string, text: string): void;
  emit(paths: string[]): void;
}

const parent = (p: string) => p.slice(0, p.lastIndexOf('/')) || '/';
const inside = (root: string, p: string) => p === root || p.startsWith(`${root}/`);
/** As the plugin's: a hash of the contents. */
const version = (bytes: Uint8Array) => `sha256:${createHash('sha256').update(bytes).digest('base64url')}`;

export function memoryFiles(): MemoryFiles {
  const nodes = new Map<string, Node>();
  const granted = new Map<string, string | undefined>();
  const listeners = new Set<(paths: readonly string[]) => void>();
  let ino = 1;
  let clock = 1_700_000_000_000;
  const stat = (n: Node): FileStat => ({
    kind: n.kind,
    size: n.kind === 'dir' ? 0 : n.bytes.length,
    modified: n.modified,
    created: n.modified,
    ino: n.ino,
  });
  const confined = (p: string) => {
    const roots = [...granted.values(), files.ownFolder ?? undefined];
    if (!roots.some((r) => r !== undefined && inside(r, p))) throw new Error('Forbidden');
    return p;
  };
  const mkdirs = (p: string) => {
    for (let at = p; at !== '/' && !nodes.has(at); at = parent(at))
      nodes.set(at, { kind: 'dir', bytes: new Uint8Array(), modified: ++clock, ino: ino++ });
  };
  const missing = (p: string) => new Error(`${NOT_FOUND}: ${p.slice(p.lastIndexOf('/') + 1)}`);

  const files: MemoryFiles = {
    nodes,
    granted,
    nextPick: null,
    ownFolder: null,
    failNextRename: false,
    watching: null,
    touch(path, text) {
      mkdirs(parent(path));
      nodes.set(path, { kind: 'file', bytes: new TextEncoder().encode(text), modified: ++clock, ino: ino++ });
    },
    emit(paths) {
      for (const cb of listeners) cb(paths);
    },
    async pickFolder() {
      const p = files.nextPick;
      if (p === null) return null;
      mkdirs(p);
      granted.set(p, p);
      return { key: p, path: p, own: p === files.ownFolder };
    },
    async folders(): Promise<Folder[]> {
      const own = files.ownFolder;
      const picked = [...granted].map(([key, path]): Folder => {
        if (path === undefined) return { key };
        return path === own ? { key, path, own: true } : { key, path };
      });
      if (own === null) return picked;
      mkdirs(own);
      return [{ key: OWN_FOLDER, path: own, own: true }, ...picked];
    },
    async stat(path) {
      const n = nodes.get(confined(path));
      return n ? stat(n) : null;
    },
    async list(dir) {
      if (nodes.get(confined(dir))?.kind !== 'dir') throw missing(dir);
      return [...nodes]
        .filter(([p]) => parent(p) === dir && p !== dir)
        .map(([p, n]) => ({ ...stat(n), name: p.slice(dir.length + 1) }));
    },
    async read(path) {
      const n = nodes.get(confined(path));
      if (!n || n.kind !== 'file') throw missing(path);
      return { bytes: n.bytes.slice(), stat: stat(n), version: version(n.bytes) };
    },
    async currentVersion(path) {
      const n = nodes.get(confined(path));
      return n?.kind === 'file' ? version(n.bytes) : null;
    },
    async write(path, bytes) {
      confined(path);
      if (nodes.get(parent(path))?.kind !== 'dir') throw missing(parent(path));
      const temp = `${parent(path)}/.${path.slice(parent(path).length + 1)}.0123456789abcdef.tmp`;
      nodes.set(temp, { kind: 'file', bytes: bytes.slice(), modified: ++clock, ino: ino++ });
      if (files.failNextRename) {
        files.failNextRename = false;
        nodes.delete(temp);
        throw new Error('The disk is full');
      }
      const n = nodes.get(temp)!;
      nodes.delete(temp);
      nodes.set(path, n);
      return { stat: stat(n), version: version(n.bytes) };
    },
    async move(from, to) {
      confined(from);
      confined(to);
      const src = nodes.get(from);
      if (!src) throw missing(from);
      const dest = nodes.get(to);
      if (dest && dest !== src) throw new Error(`${EXISTS}: “${to}” already exists there`);
      nodes.delete(from);
      nodes.set(to, src);
    },
    async watch(path) {
      files.watching = path === null ? null : confined(path);
    },
    onChanged(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  return files;
}
