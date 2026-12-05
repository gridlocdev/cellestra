import { createHash, randomBytes } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import {
  access,
  chown,
  link,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  stat,
  unlink,
} from 'node:fs/promises';
import path from 'node:path';

/** A named folder on the NAS that the web client may browse and save into. */
export interface Root {
  readonly id: string;
  readonly name: string;
  readonly dir: string;
}

export interface Entry {
  readonly name: string;
  /** Root-relative POSIX path. */
  readonly path: string;
  readonly kind: 'file' | 'dir';
  readonly size: number;
  readonly modified: number;
}

/** A failure the HTTP layer maps to a status code. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Parse `CELLESTRA_ROOTS` — `Name=/abs/dir;Other=/abs/dir2` — into roots. Ids are URL-safe slugs
 * of the names, so a root keeps its id across restarts as long as its name is stable.
 */
export function parseRoots(spec: string, baseDir: string): Root[] {
  const roots: Root[] = [];
  for (const part of spec.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) throw new Error(`CELLESTRA_ROOTS entry '${trimmed}' must look like Name=/path`);
    const name = trimmed.slice(0, eq).trim();
    const dir = path.resolve(baseDir, trimmed.slice(eq + 1).trim());
    const id =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `root${roots.length + 1}`;
    if (roots.some((r) => r.id === id)) throw new Error(`Duplicate root id '${id}'`);
    roots.push({ id, name, dir });
  }
  return roots;
}

/** Files the picker offers. Everything else is hidden (dirs are always listed). */
const OPENABLE = /\.(ods|csv|tsv|xlsx|xlsm)$/i;
/** Files a save may write: an Excel workbook is only read, and opens as a new .ods (PRD §8.19). */
const WRITABLE = /\.(ods|csv|tsv)$/i;

/**
 * The rule `list` shows and `read`/`write` enforce: a spreadsheet file, reached without any
 * dot-named segment (dotfiles, `.git`, LibreOffice `.~lock` files, our own temp files).
 */
function checkSpreadsheetPath(rel: string | null, verb: string): void {
  const segments = checkVisiblePath(rel);
  const base = segments.at(-1) ?? '';
  if (verb === 'saved' ? !WRITABLE.test(base) : !OPENABLE.test(base))
    throw new ApiError(
      400,
      verb === 'saved'
        ? 'Only .ods, .csv, and .tsv files can be saved'
        : `Only .ods, .csv, .tsv, .xlsx, and .xlsm files can be ${verb}`,
    );
}

/** Refuse a path with any dot-named segment; returns its segments. */
function checkVisiblePath(rel: string | null): string[] {
  const segments = (rel ?? '').replaceAll('\\', '/').split('/').filter(Boolean);
  if (segments.some((s) => s.startsWith('.'))) throw new ApiError(403, 'Hidden paths are not served');
  return segments;
}

export class FileApi {
  readonly roots: readonly Root[];
  /** Tail of the write queue per resolved path: check-then-write runs one at a time per file. */
  private readonly writeQueue = new Map<string, Promise<unknown>>();
  /** The last ETag per file with the stat it was taken at, so a poll re-hashes only a changed file. */
  private readonly etags = new Map<string, { stamp: string; etag: string }>();

  constructor(roots: readonly Root[]) {
    this.roots = roots;
  }

  root(id: string | null): Root {
    const r = this.roots.find((x) => x.id === id);
    if (!r) throw new ApiError(404, `Unknown root '${id ?? ''}'`);
    return r;
  }

  /**
   * Resolve a root-relative path inside the root, refusing anything that escapes it — `..`,
   * absolute paths, NUL bytes, and (via realpath of the parent) symlinks pointing outside.
   */
  resolve(root: Root, rel: string | null): string {
    const clean = (rel ?? '').replaceAll('\\', '/');
    if (clean.includes('\0')) throw new ApiError(400, 'Bad path');
    const full = path.resolve(root.dir, '.' + path.posix.normalize('/' + clean));
    const inside = path.relative(root.dir, full);
    if (inside.startsWith('..') || path.isAbsolute(inside)) throw new ApiError(403, 'Path escapes root');
    return full;
  }

  /** Like `resolve`, then also refuse a path whose nearest existing ancestor symlinks out of the root. */
  async resolveReal(root: Root, rel: string | null): Promise<string> {
    const full = this.resolve(root, rel);
    const rootReal = await realpath(root.dir).catch(() => root.dir);
    let probe = full;
    for (;;) {
      const real = await realpath(probe).catch(() => null);
      if (real !== null) {
        const inside = path.relative(rootReal, real);
        if (inside.startsWith('..') || path.isAbsolute(inside)) throw new ApiError(403, 'Path escapes root');
        return full;
      }
      const parent = path.dirname(probe);
      if (parent === probe) return full;
      probe = parent;
    }
  }

  async list(rootId: string | null, rel: string | null): Promise<Entry[]> {
    const root = this.root(rootId);
    checkVisiblePath(rel);
    const dir = await this.resolveReal(root, rel);
    let dirents;
    try {
      dirents = await readdir(dir, { withFileTypes: true });
    } catch (e) {
      throw fsError(e);
    }
    const entries: Entry[] = [];
    for (const d of dirents) {
      if (d.name.startsWith('.')) continue; // dotfiles, LibreOffice .~lock files, our temp files
      const isDir = d.isDirectory();
      if (!isDir && !(d.isFile() && OPENABLE.test(d.name))) continue;
      const full = path.join(dir, d.name);
      const s = await stat(full).catch(() => null);
      if (!s) continue;
      entries.push({
        name: d.name,
        path: path.relative(root.dir, full).split(path.sep).join('/'),
        kind: isDir ? 'dir' : 'file',
        size: isDir ? 0 : s.size,
        modified: s.mtimeMs,
      });
    }
    entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1));
    return entries;
  }

  async read(
    rootId: string | null,
    rel: string | null,
  ): Promise<{ bytes: Buffer; etag: string; modified: number; lock: string | null }> {
    const root = this.root(rootId);
    checkSpreadsheetPath(rel, 'opened');
    const full = await this.resolveReal(root, rel);
    try {
      const [bytes, s, lock] = await Promise.all([readFile(full), stat(full), readLockFile(full)]);
      if (!s.isFile()) throw new ApiError(400, 'Not a file');
      return { bytes, etag: etagOf(bytes), modified: s.mtimeMs, lock };
    } catch (e) {
      throw fsError(e);
    }
  }

  /**
   * The file's ETag without sending it, for clients polling for outside changes. The content hash is
   * reused while the file's size, inode, and modify and change times are the same: a rewrite in
   * place moves the change time even when a tool puts the modify time back, and a replace by rename
   * gives a new inode. So a poll of an unchanged file costs one stat, not a read of the whole file.
   */
  async version(rootId: string | null, rel: string | null): Promise<{ etag: string; modified: number }> {
    const root = this.root(rootId);
    checkSpreadsheetPath(rel, 'opened');
    const full = await this.resolveReal(root, rel);
    try {
      const s = await stat(full, { bigint: true });
      if (!s.isFile()) throw new ApiError(400, 'Not a file');
      const stamp = `${s.size}:${s.ino}:${s.mtimeNs}:${s.ctimeNs}`;
      const modified = Number(s.mtimeMs);
      const cached = this.etags.get(full);
      if (cached?.stamp === stamp) return { etag: cached.etag, modified };
      const etag = await this.hashFile(full);
      if (this.etags.size >= ETAG_CACHE_SIZE) this.etags.delete(this.etags.keys().next().value!);
      this.etags.delete(full);
      this.etags.set(full, { stamp, etag });
      return { etag, modified };
    } catch (e) {
      throw fsError(e);
    }
  }

  private async hashFile(full: string): Promise<string> {
    return etagOf(await readFile(full));
  }

  /**
   * Atomic save: write a temp file beside the target, fsync, rename over it, fsync the folder. `ifMatch` is the etag
   * the client opened (conflict → 412); `'*'`-less create with `ifNoneMatch` refuses to overwrite.
   * A LibreOffice `.~lock.<name>#` file means someone has it open there (PRD §10.2) → 423.
   * `force` skips only the If-Match check (overwrite a newer save); `ignoreLock` skips only the
   * lock check, for a user who saw that LibreOffice has the file open and chose to overwrite it.
   * Writes to one path run one at a time, so two saves from the same etag cannot both win. The
   * replacement keeps the target's mode (and owner, where permitted); a hard-linked target is
   * written in place so the link survives. A file we may not write (mode 0444, say) is refused with
   * 403 rather than replaced, even though the folder would allow the rename.
   */
  async write(
    rootId: string | null,
    rel: string | null,
    bytes: Buffer,
    opts: { ifMatch?: string | null; ifNoneMatch?: string | null; force?: boolean; ignoreLock?: boolean },
  ): Promise<{ etag: string }> {
    const root = this.root(rootId);
    checkSpreadsheetPath(rel, 'saved');
    const full = await this.resolveReal(root, rel);
    return this.serialized(await queueKey(full), () => this.writeLocked(full, bytes, opts));
  }

  /**
   * Rename a spreadsheet in its folder (PRD §6.1). `to` is the new file name, with the same
   * extension. Refuses a name another file has (409) and a file LibreOffice has open (423); it never
   * replaces anything. Runs in the write queue of both names, so a save can't land halfway through.
   */
  async rename(
    rootId: string | null,
    rel: string | null,
    to: string | null,
  ): Promise<{ path: string; etag: string }> {
    const root = this.root(rootId);
    checkSpreadsheetPath(rel, 'saved');
    const segments = checkVisiblePath(rel);
    const name = checkNewName(segments.at(-1) ?? '', to);
    const newRel = [...segments.slice(0, -1), name].join('/');
    checkSpreadsheetPath(newRel, 'saved');
    const full = await this.resolveReal(root, rel);
    const target = path.join(path.dirname(full), name);
    const keys = [...new Set([await queueKey(full), await queueKey(target)])].sort();
    const run = keys.reduceRight<() => Promise<{ path: string; etag: string }>>(
      (inner, key) => () => this.serialized(key, inner),
      async () => {
        try {
          const s = await stat(full);
          if (!s.isFile()) throw new ApiError(400, 'Not a file');
          if (await stat(lockFileOf(full)).catch(() => null))
            throw new ApiError(423, 'The file is open in LibreOffice');
          if ((await renameNoReplace(full, target)) === 'exists')
            throw new ApiError(409, 'A file with that name already exists');
          return { path: newRel, etag: await this.hashFile(target) };
        } catch (e) {
          throw fsError(e);
        }
      },
    );
    return run();
  }

  /** Run `fn` after every earlier write to `key` has settled, so the If-Match check and the rename are atomic. */
  private async serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.writeQueue.get(key) ?? Promise.resolve();
    // Runs after the one before it either way; that one's failure went to its own caller.
    const run = prev.then(fn, fn);
    this.writeQueue.set(key, run);
    try {
      return await run;
    } finally {
      if (this.writeQueue.get(key) === run) this.writeQueue.delete(key);
    }
  }

  private async writeLocked(
    full: string,
    bytes: Buffer,
    opts: { ifMatch?: string | null; ifNoneMatch?: string | null; force?: boolean; ignoreLock?: boolean },
  ): Promise<{ etag: string }> {
    const dir = path.dirname(full);
    const base = path.basename(full);
    await mkdir(dir, { recursive: true }).catch((e: unknown) => {
      throw fsError(e);
    });

    const existing = await stat(full).catch(() => null);
    if (existing && !existing.isFile()) throw new ApiError(400, 'Not a file');
    const current = existing ? await readFile(full).catch(() => null) : null;
    if (opts.ifNoneMatch === '*' && current) throw new ApiError(412, 'A file with that name already exists');
    if (opts.ifMatch && !opts.force) {
      if (!current)
        throw new ApiError(412, 'The file was moved or deleted on the server since you opened it');
      if (!etagListMatches(opts.ifMatch, etagOf(current)))
        throw new ApiError(412, 'The file changed on the server since you opened it');
    }
    if (!opts.ignoreLock) {
      const lock = await stat(lockFileOf(full)).catch(() => null);
      if (lock) throw new ApiError(423, 'The file is open in LibreOffice');
    }

    const target = await stat(full).catch(() => null);
    if (target && !(await writable(full))) throw new ApiError(403, 'The file is read-only on the server');
    try {
      if (target && target.nlink > 1) {
        await writeInPlace(full, bytes);
        return { etag: etagOf(bytes) };
      }
    } catch (e) {
      throw fsError(e);
    }

    const mode = target ? target.mode & 0o7777 : 0o644;
    const tmp = path.join(dir, `.${base}.${randomBytes(6).toString('hex')}.tmp`);
    try {
      const handle = await open(tmp, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY, mode);
      try {
        await handle.chmod(mode); // open() applies the umask; the replacement keeps the original bits
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (target) await chown(tmp, target.uid, target.gid).catch(() => {}); // only root may give files away
      await rename(tmp, full);
    } catch (e) {
      await unlink(tmp).catch(() => {});
      throw fsError(e);
    }
    await syncDir(dir).catch((e: unknown) => {
      throw fsError(e);
    });
    return { etag: etagOf(bytes) };
  }
}

/** LibreOffice's lock file for `full`: `.~lock.<name>#` beside it. */
function lockFileOf(full: string): string {
  return path.join(path.dirname(full), `.~lock.${path.basename(full)}#`);
}

/** The longest file name most file systems take, in UTF-8 bytes. */
const MAX_NAME_BYTES = 255;

/**
 * The new name for a rename of the file named `from`: a plain file name (no folder, not hidden, no
 * control characters) with the same extension, so a rename never changes the format.
 */
export function checkNewName(from: string, to: string | null): string {
  const name = (to ?? '').normalize('NFC');
  const control = [...name].some((c) => c.charCodeAt(0) < 0x20 || c === '\u007f');
  if (!name || control || /[/\\]/.test(name) || name.startsWith('.') || name.endsWith('.'))
    throw new ApiError(400, 'Bad file name');
  if (Buffer.byteLength(name) > MAX_NAME_BYTES) throw new ApiError(400, 'The file name is too long');
  if (path.extname(name).toLowerCase() !== path.extname(from).toLowerCase())
    throw new ApiError(400, 'A rename keeps the file type');
  return name;
}

/**
 * Rename `from` to `to` without replacing a file already called `to`: hard-link the new name (which
 * fails if it is taken), then drop the old one. Where the volume has no hard links, check and rename.
 * A change of case on a case-insensitive volume finds the same file at `to` and renames it in place.
 */
export async function renameNoReplace(from: string, to: string): Promise<'renamed' | 'exists'> {
  const [source, existing] = await Promise.all([stat(from), stat(to).catch(() => null)]);
  if (existing && !(existing.dev === source.dev && existing.ino === source.ino)) return 'exists';
  if (existing) {
    await rename(from, to);
  } else {
    const linked = await link(from, to).then(
      () => true,
      (e: unknown) => {
        const code = (e as NodeJS.ErrnoException | null)?.code;
        if (code === 'EEXIST') return 'exists' as const;
        if (code === undefined || !NO_HARD_LINKS.has(code)) throw e;
        return false;
      },
    );
    if (linked === 'exists') return 'exists';
    if (linked) {
      // The old name couldn't go: drop the new one again, so the file keeps the one name it had.
      await unlink(from).catch(async (e: unknown) => {
        await unlink(to).catch((undo: unknown) => {
          throw new AggregateError([e, undo], `${from} is now also called ${to}`);
        });
        throw e;
      });
    } else {
      if (await stat(to).catch(() => null)) return 'exists';
      await rename(from, to);
    }
  }
  await syncDir(path.dirname(to));
  return 'renamed';
}

/** Errors from `link` on volumes without hard links (FAT, exFAT, some SMB shares). */
const NO_HARD_LINKS = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EMLINK']);

/** Errors from fsyncing a folder on platforms or file systems that don't allow it (Windows, some SMB). */
const DIR_SYNC_UNSUPPORTED = new Set(['EISDIR', 'EPERM', 'EINVAL', 'ENOTSUP', 'EBADF']);

/**
 * fsync a folder, so a rename into it (an atomic save) is on disk, not just the file's bytes. Where
 * the platform can't fsync a folder, this does nothing.
 */
export async function syncDir(dir: string): Promise<void> {
  let handle;
  try {
    handle = await open(dir, 'r');
    await handle.sync();
  } catch (e) {
    const code = (e as NodeJS.ErrnoException | null)?.code;
    if (code === undefined || !DIR_SYNC_UNSUPPORTED.has(code)) throw e;
  } finally {
    await handle?.close();
  }
}

/** May this process write to the existing file at `full`? */
async function writable(full: string): Promise<boolean> {
  try {
    await access(full, fsConstants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Overwrite a hard-linked file through the link, since a rename would split it. This cannot be
 * atomic, so it is made as safe as it can be: the new bytes are written over the old ones first and
 * the file is cut to length only after, then fsynced. A crash part-way leaves the new bytes at the
 * front and old ones after them, never an empty file, but it can still leave a mix of the two.
 */
async function writeInPlace(full: string, bytes: Uint8Array): Promise<void> {
  const handle = await open(full, fsConstants.O_WRONLY);
  try {
    await handle.writeFile(bytes);
    await handle.truncate(bytes.length);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Files whose ETag `version` remembers; the oldest is dropped past this. */
const ETAG_CACHE_SIZE = 256;

/** LibreOffice's lock files are a few hundred bytes; more than this is not one. */
const LOCK_FILE_MAX_BYTES = 4096;

/**
 * The text of LibreOffice's `.~lock.<name>#` beside `full`, or null when there is none. Read so
 * the client can say who has the file open; the server never writes or removes one.
 */
export async function readLockFile(full: string): Promise<string | null> {
  const lock = lockFileOf(full);
  try {
    const h = await open(lock, 'r');
    try {
      const buffer = Buffer.alloc(LOCK_FILE_MAX_BYTES);
      const { bytesRead } = await h.read(buffer, 0, buffer.length, 0);
      return buffer.subarray(0, bytesRead).toString('utf8');
    } finally {
      await h.close();
    }
  } catch {
    return null; // none, or unreadable: nothing to report
  }
}

/**
 * The write-queue key for a path: the same file under any spelling gets the same key. Symlinks are
 * resolved (for a new file, through its nearest existing folder), and the key is case- and
 * normalization-folded, since `Book.ods` and `book.ods` are one file on a case-insensitive volume
 * (macOS, Windows, most SMB shares). On a case-sensitive volume that only serializes two distinct
 * files' saves, which costs nothing.
 */
async function queueKey(full: string): Promise<string> {
  let probe = full;
  const tail: string[] = [];
  for (;;) {
    const real = await realpath(probe).catch(() => null);
    if (real !== null)
      return path
        .join(real, ...tail)
        .normalize('NFC')
        .toLowerCase();
    const parent = path.dirname(probe);
    if (parent === probe) return full.normalize('NFC').toLowerCase();
    tail.unshift(path.basename(probe));
    probe = parent;
  }
}

export function etagOf(bytes: Uint8Array): string {
  return '"' + createHash('sha256').update(bytes).digest('base64url').slice(0, 27) + '"';
}

/**
 * Does an `If-Match` or `If-None-Match` header (`*`, or a list like `"a", W/"b"`) name `etag`? A
 * `W/` prefix is ignored. RFC 9110 asks for the strong comparison in If-Match, where a weak tag never
 * matches, but we only emit strong tags, so a weak one is ours weakened by a proxy on the way (for
 * example when it compressed the reply). Our tags hash the stored bytes, so it still names them.
 */
export function etagListMatches(header: string, etag: string): boolean {
  if (header.trim() === '*') return true;
  const tags = header.match(/(?:W\/)?"[^"]*"/g) ?? [];
  return tags.some((t) => t.replace(/^W\//, '') === etag);
}

function fsError(e: unknown): Error {
  if (e instanceof ApiError) return e;
  const code = (e as NodeJS.ErrnoException | null)?.code;
  if (code === 'ENOENT') return new ApiError(404, 'Not found');
  if (code === 'EACCES' || code === 'EPERM') return new ApiError(403, 'Permission denied');
  if (code === 'ENOTDIR') return new ApiError(400, 'Not a folder');
  if (code === 'EISDIR') return new ApiError(400, 'Not a file');
  return e instanceof Error ? e : new Error(String(e));
}
