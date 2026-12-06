import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { FolderSource } from '../platform/fileStore.ts';
import { AuthError, latestOnly, type NasEntry, type NasRoot } from '../platform/nasStore.ts';
import { Dialog } from './Dialog.tsx';
import { Icon } from './Icon.tsx';
import { followFocus, ROVING_GROUP, rovingItem, rovingStep } from './roving.ts';
import { coarse } from './touch.ts';

/** When a file was last changed, to the minute: seconds are noise in a file list. */
export function modifiedText(at: number, locale?: string): string {
  return new Date(at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}

/** The parent-folder row's place in the list. */
const UP = '..';

export type NasBrowserResult = { readonly root: string; readonly path: string };

/**
 * The app's folder browser, for Open (pick a file) and Save As (pick a folder + name): the NAS server's folders,
 * or the folders granted in the iOS app, where it can add another. Asks for the server token when the server
 * wants one.
 */
export function NasBrowser(props: {
  readonly store: FolderSource;
  readonly mode: 'open' | 'save';
  readonly suggestedName?: string;
  readonly onDone: (result: NasBrowserResult | null) => void;
}) {
  const { store, mode } = props;
  const [roots, setRoots] = useState<NasRoot[] | null>(null);
  const [root, setRoot] = useState<string | null>(null);
  const [path, setPath] = useState('');
  const [entries, setEntries] = useState<NasEntry[]>([]);
  // Until a folder's list arrives, say so: an empty list would read as "No spreadsheets here".
  const [loading, setLoading] = useState(true);
  // Opening a file, the list takes focus once its rows arrive, so the arrows work at once.
  const focusList = useRef(mode === 'open');
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState(props.suggestedName ?? 'Untitled.ods');
  const [error, setError] = useState<string | null>(null);
  const [needsToken, setNeedsToken] = useState(false);
  const [token, setToken] = useState('');
  const listing = useMemo(() => latestOnly(), []);

  const fail = (e: unknown) => {
    if (e instanceof AuthError) setNeedsToken(true);
    else setError(e instanceof Error ? e.message : String(e));
  };

  const loadRoots = (show?: string) =>
    store
      .roots()
      .then((r) => {
        setRoots(r);
        setNeedsToken(false);
        if (show !== undefined) {
          setRoot(show);
          setPath('');
        } else if (r.length === 1) setRoot(r[0]!.id);
      })
      .catch((e: unknown) => {
        setLoading(false);
        fail(e);
      });

  useEffect(() => {
    void loadRoots();
  }, []);

  useEffect(() => {
    if (!root) return;
    setSelected(null);
    setLoading(true);
    listing(
      store.list(root, path),
      (e) => {
        setEntries(e);
        setLoading(false);
      },
      (e) => {
        setLoading(false);
        fail(e);
      },
    );
  }, [root, path]);

  const addRoot = store.addRoot?.bind(store);
  const addFolder = () => {
    if (!addRoot) return;
    addRoot().then((added) => (added ? loadRoots(added.id) : undefined), fail);
  };

  const crumbs = path ? path.split('/') : [];
  const takeListFocus = (el: HTMLElement | null) => {
    if (el && focusList.current) {
      focusList.current = false;
      el.focus();
    } else followFocus(el);
  };
  // The list's one Tab stop: the selected row, else the parent row, else the first.
  const focusedRow = selected ?? (path ? UP : (entries[0]?.path ?? ''));
  const open = (e: NasEntry) => {
    if (e.kind === 'dir') setPath(e.path);
    else if (mode === 'open') props.onDone({ root: root!, path: e.path });
    else setName(e.name);
  };
  const submit = () => {
    if (!root) return;
    if (mode === 'open') {
      const file = entries.find((e) => e.path === selected && e.kind === 'file');
      if (file) props.onDone({ root, path: file.path });
      return;
    }
    const clean = name.trim();
    if (!clean) return;
    const withExt = /\.(ods|csv|tsv)$/i.test(clean) ? clean : `${clean}.ods`;
    props.onDone({ root, path: path ? `${path}/${withExt}` : withExt });
  };

  if (needsToken)
    return (
      <Dialog
        title="NAS access token"
        onClose={() => props.onDone(null)}
        onSubmit={() => {
          store.token = token;
          void loadRoots();
        }}
        actions={
          <>
            <button type="button" class="cs-btn" onClick={() => props.onDone(null)}>
              Cancel
            </button>
            <button type="submit" class="cs-btn primary">
              Connect
            </button>
          </>
        }
      >
        <label for="cs-token">This server needs the token set in CELLESTRA_TOKEN.</label>
        <input
          id="cs-token"
          type="password"
          autofocus
          value={token}
          onInput={(e) => setToken((e.target as HTMLInputElement).value)}
        />
      </Dialog>
    );

  return (
    <Dialog
      title={mode === 'open' ? `Open from ${store.label}` : `Save to ${store.label}`}
      onClose={() => props.onDone(null)}
      onSubmit={submit}
      actions={
        <>
          <button type="button" class="cs-btn" onClick={() => props.onDone(null)}>
            Cancel
          </button>
          {/* A tap on a file opens it, so a finger never leaves one selected for an Open button to act on. */}
          {(mode === 'save' || !coarse.value) && (
            <button type="submit" class="cs-btn primary" disabled={mode === 'open' ? !selected : !root}>
              {mode === 'open' ? 'Open' : 'Save'}
            </button>
          )}
        </>
      }
    >
      {error && <p style={{ color: 'var(--cs-danger)' }}>{error}</p>}
      <div class="cs-crumbs">
        {roots && roots.length > 1 && (
          <select
            value={root ?? ''}
            onChange={(e) => {
              setRoot((e.target as HTMLSelectElement).value);
              setPath('');
            }}
            style={{ width: 'auto' }}
          >
            <option value="" disabled>
              Choose a folder…
            </option>
            {roots.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
        {roots && roots.length === 1 && (
          <button type="button" class="cs-btn" onClick={() => setPath('')}>
            <Icon name="folder" /> {roots[0]!.name}
          </button>
        )}
        {crumbs.map((c, i) => (
          <span key={i}>
            <Icon name="chevron-right" />
            <button type="button" class="cs-btn" onClick={() => setPath(crumbs.slice(0, i + 1).join('/'))}>
              {c}
            </button>
          </span>
        ))}
        {addRoot && (
          <button type="button" class="cs-btn" onClick={addFolder}>
            <Icon name="folder-plus" /> Add Folder…
          </button>
        )}
      </div>
      {!roots && !error && <p class="cs-muted">Loading…</p>}
      {roots &&
        roots.length === 0 &&
        (addRoot ? (
          <p>Add a folder from the Files app to see its spreadsheets here.</p>
        ) : (
          <p>The server has no folders configured (CELLESTRA_ROOTS).</p>
        ))}
      {root && (
        <ul
          class="cs-file-list"
          role="listbox"
          aria-label="Files"
          {...ROVING_GROUP}
          onKeyDown={(k) => {
            // ↑ ↓ Home End move the selection, Enter opens it: a folder, or the file to open.
            const rows = [...(path ? [UP] : []), ...entries.map((e) => e.path)];
            const at = Math.max(0, rows.indexOf(focusedRow));
            if (k.key === 'Enter') {
              const entry = entries.find((e) => e.path === rows[at]);
              if (rows[at] === UP) setPath(crumbs.slice(0, -1).join('/'));
              else if (entry && (entry.kind === 'dir' || mode === 'open')) open(entry);
              else return;
              k.preventDefault();
              return;
            }
            const next = rovingStep(k, at, rows.length, 'vertical');
            if (next === undefined) return;
            k.preventDefault();
            const row = rows[next]!;
            const entry = entries.find((e) => e.path === row);
            setSelected(row === UP ? null : row);
            if (mode === 'save' && entry?.kind === 'file') setName(entry.name);
          }}
        >
          {path && (
            <li
              role="option"
              aria-selected={false}
              {...rovingItem(focusedRow === UP, takeListFocus)}
              onDblClick={() => setPath(crumbs.slice(0, -1).join('/'))}
              // A finger has no double click: one tap does what a double click does.
              onClick={() => (coarse.value ? setPath(crumbs.slice(0, -1).join('/')) : setSelected(null))}
            >
              <Icon name="arrow-left" /> ..
            </li>
          )}
          {entries.map((e) => (
            <li
              key={e.path}
              role="option"
              aria-selected={selected === e.path}
              {...rovingItem(focusedRow === e.path, takeListFocus)}
              onClick={() => {
                if (coarse.value && (e.kind === 'dir' || mode === 'open')) return open(e);
                setSelected(e.path);
                if (mode === 'save' && e.kind === 'file') setName(e.name);
              }}
              onDblClick={() => open(e)}
            >
              <Icon name={e.kind === 'dir' ? 'folder' : 'file'} />
              {e.name}
              {e.kind === 'file' && <span class="cs-meta">{modifiedText(e.modified)}</span>}
            </li>
          ))}
          {entries.length === 0 && (
            <li role="option" aria-disabled="true" aria-selected={false} style={{ opacity: 0.6 }}>
              {loading ? 'Loading…' : 'No spreadsheets here'}
            </li>
          )}
        </ul>
      )}
      {mode === 'save' && (
        <>
          <label for="cs-save-name">File name</label>
          <input
            id="cs-save-name"
            type="text"
            autofocus
            value={name}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
          />
        </>
      )}
    </Dialog>
  );
}
