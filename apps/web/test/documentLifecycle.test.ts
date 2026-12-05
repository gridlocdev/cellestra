import { readFileSync } from 'node:fs';
import { CellValue, OdsWriter, Workbook } from '@cellestra/core';
import { signal } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import {
  ConflictError,
  WorkbookSession,
  type DocumentRef,
  type FileStore,
  type OpenedDocument,
} from '@cellestra/ui';
import { DocumentLifecycle } from '../src/app/documentLifecycle.ts';
import type { LifecycleHost } from '../src/app/lifecycleHost.ts';
import type { DocumentStores } from '../src/app/documentStores.ts';

/** A store whose saves finish (or fail) when the test says so. */
class SlowStore {
  readonly writes: { bytes: Uint8Array; finish: () => void; fail: (e: unknown) => void }[] = [];
  version = 1;
  reloadBytes = odsWith('on disk');

  save(ref: DocumentRef): Promise<DocumentRef> {
    return new Promise((resolve, reject) => {
      this.writes.push({
        bytes: new Uint8Array(),
        finish: () => resolve({ ...ref, version: `v${++this.version}` }),
        fail: reject,
      });
    });
  }
  async reload(ref: DocumentRef): Promise<OpenedDocument> {
    return { ref: { ...ref, version: 'v-disk' }, bytes: this.reloadBytes };
  }
  readonly renames: { ref: DocumentRef; name: string }[] = [];
  renameError: unknown = null;
  async rename(ref: DocumentRef, name: string): Promise<DocumentRef> {
    this.renames.push({ ref, name });
    if (this.renameError) throw this.renameError;
    return { ...ref, name, id: `r:${name}` };
  }
}

function odsWith(text: string): Uint8Array {
  const wb = Workbook.createNew();
  wb.worksheets[0]!.setValue(0, 0, CellValue.text(text));
  return OdsWriter.write(wb, null);
}

const ref = (name: string): DocumentRef => ({ store: 'nas', name, id: `r:${name}`, version: 'v1' });
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(overrides: Partial<LifecycleHost> = {}) {
  const session = new WorkbookSession();
  const store = new SlowStore();
  /** Set `renamable.on` to false for a store that can't rename (a browser upload). */
  const renamable = { on: true };
  const stores = {
    storeFor: () => store as unknown as FileStore,
    canRename: () => renamable.on,
    canSaveInPlace: () => renamable.on,
    primary: { saveAs: vi.fn(), pick: vi.fn() },
  } as unknown as DocumentStores;
  const native = { watch: vi.fn(), confirmClose: vi.fn(), cancelClose: vi.fn() };
  /** Set `desktop.on` to run as the Electron app. */
  const desktop = { on: false };
  const errors: string[] = [];
  const host: LifecycleHost = {
    session,
    stores,
    autoSaveSeconds: signal(0),
    native: () => (desktop.on ? native : null),
    questions: {
      discard: vi.fn(async () => 'discard' as const),
      csvLoss: vi.fn(async () => 'csv' as const),
      conflict: vi.fn(async () => 'cancel' as const),
    },
    commitOpenEdit: () => true,
    isEditing: () => false,
    dialogOpen: () => false,
    info: () => {},
    error: (e) => errors.push(e instanceof Error ? e.message : String(e)),
    recovery: { clear: vi.fn(async () => {}), keepAside: vi.fn(async () => {}) },
    remember: async () => {},
    renamedFile: vi.fn(async () => {}),
    replaced: () => {},
    reloadInPlace: (run) => run(),
    ...overrides,
  };
  const lifecycle = new DocumentLifecycle(host);
  const edit = (text: string) => {
    session.activeSheet.peek().setValue(3, 3, CellValue.text(text));
    session.touch();
  };
  return { session, store, host, lifecycle, native, desktop, errors, edit, renamable, stores };
}

function openedDoc(name: string, text = name): OpenedDocument {
  return { ref: ref(name), bytes: odsWith(text) };
}

describe('saving', () => {
  it('runs one save at a time, and a second save of the same changes does not write again', async () => {
    const { lifecycle, store, edit, session } = setup();
    lifecycle.adopt(openedDoc('a.ods'));
    edit('changed');
    const first = lifecycle.save();
    const second = lifecycle.save();
    await flush();
    expect(store.writes).toHaveLength(1);
    expect(lifecycle.busy).toBe(true);
    store.writes[0]!.finish();
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(store.writes).toHaveLength(1);
    expect(session.modified.peek()).toBe(false);
    expect(lifecycle.busy).toBe(false);
  });

  it('stands auto-save down after a failed write, until a save succeeds', async () => {
    const { lifecycle, store, edit, errors, host } = setup();
    (host.autoSaveSeconds as ReturnType<typeof signal<number>>).value = 30;
    lifecycle.adopt(openedDoc('a.ods'));
    edit('one');
    const failing = lifecycle.autoSave();
    await flush();
    store.writes[0]!.fail(new Error('disk full'));
    expect(await failing).toBe(false);
    expect(errors).toEqual([
      "Auto-save couldn't write the file: disk full. Auto-save is paused until you save with ⌘S.",
    ]);

    edit('two');
    expect(await lifecycle.autoSave()).toBe(false);
    expect(store.writes).toHaveLength(1);

    const saving = lifecycle.save();
    await flush();
    store.writes[1]!.finish();
    await saving;
    edit('three');
    const resumed = lifecycle.autoSave();
    await flush();
    store.writes[2]!.finish();
    expect(await resumed).toBe(true);
  });
});

describe('renaming (PRD §6.1)', () => {
  it('renames the file and keeps unsaved edits unsaved', async () => {
    const notices: string[] = [];
    const { lifecycle, session, store, host, edit } = setup({ info: (t) => notices.push(t) });
    lifecycle.adopt(openedDoc('a.ods'));
    edit('changed');
    expect(await lifecycle.rename('Budget 2027')).toBeNull();
    expect(store.renames.map((r) => r.name)).toEqual(['Budget 2027.ods']);
    expect(session.document.peek()).toMatchObject({ name: 'Budget 2027.ods', id: 'r:Budget 2027.ods' });
    expect(session.title.peek()).toBe('Budget 2027.ods');
    expect(session.modified.peek()).toBe(true);
    expect(host.renamedFile).toHaveBeenCalledWith(ref('a.ods'), session.document.peek());
    expect(notices.at(-1)).toBe("Renamed the file to Budget 2027.ods. Your changes aren't saved yet.");
  });

  it('waits for a save in flight, so the save cannot land under the old name', async () => {
    const { lifecycle, session, store, edit } = setup();
    lifecycle.adopt(openedDoc('a.ods'));
    edit('changed');
    const saving = lifecycle.save();
    const renaming = lifecycle.rename('b');
    await flush();
    expect(store.renames).toHaveLength(0);
    store.writes[0]!.finish();
    await saving;
    expect(await renaming).toBeNull();
    expect(store.renames[0]!.ref.version).toBe('v2');
    expect(session.document.peek()).toMatchObject({ name: 'b.ods', version: 'v2' });
  });

  it('says the changes are saved when there were none left to save', async () => {
    const notices: string[] = [];
    const { lifecycle } = setup({ info: (t) => notices.push(t) });
    lifecycle.adopt(openedDoc('a.ods'));
    await lifecycle.rename('b');
    expect(notices.at(-1)).toBe('Renamed the file to b.ods');
  });

  it('refuses a bad name and does nothing for the same name, without asking the store', async () => {
    const { lifecycle, session, store } = setup();
    lifecycle.adopt(openedDoc('a.ods'));
    expect(await lifecycle.rename('  ')).toBe('Type a name.');
    expect(await lifecycle.rename('a/b')).toMatch(/can’t contain/);
    expect(await lifecycle.rename('a.ods')).toBeNull();
    expect(store.renames).toHaveLength(0);
    expect(session.title.peek()).toBe('a.ods');
  });

  it('says why when another file has the name or LibreOffice has the file open', async () => {
    const { lifecycle, session, store } = setup();
    lifecycle.adopt(openedDoc('a.ods'));
    store.renameError = new ConflictError('exists', 'exists');
    expect(await lifecycle.rename('b')).toBe('There is already a file called b.ods in that folder.');
    store.renameError = new ConflictError('locked', 'locked');
    expect(await lifecycle.rename('b')).toBe('a.ods is open in LibreOffice. Close it there, then rename it.');
    expect(session.document.peek()?.name).toBe('a.ods');
  });

  it('names a file the store cannot rename for its next save, and leaves the file alone', async () => {
    const notices: string[] = [];
    const { lifecycle, session, store, renamable, stores } = setup({ info: (t) => notices.push(t) });
    lifecycle.adopt(openedDoc('a.ods'));
    renamable.on = false;
    expect(await lifecycle.rename('b')).toBeNull();
    expect(store.renames).toHaveLength(0);
    expect(session.document.peek()).toBeNull();
    expect(session.title.peek()).toBe('b.ods');
    expect(notices.at(-1)).toBe(
      "Named the workbook b.ods. This browser can't rename a.ods, so that file stays as it is, and Save makes a new file called b.ods.",
    );
    const saveAs = vi.mocked(stores.primary.saveAs).mockResolvedValue(null);
    await lifecycle.save();
    expect(saveAs.mock.calls[0]![0]).toBe('b.ods');
  });

  it('names a new workbook, and says it is not saved', async () => {
    const notices: string[] = [];
    const { lifecycle, session } = setup({ info: (t) => notices.push(t) });
    lifecycle.adopt(openedDoc('a.ods'));
    await lifecycle.newDocument();
    expect(await lifecycle.rename('Plans')).toBeNull();
    expect(session.title.peek()).toBe('Plans.ods');
    expect(notices.at(-1)).toBe("Named the workbook Plans.ods. It isn't saved yet: Save puts it in a file.");
  });
});

describe('opening', () => {
  it('lets a newer open win over a slower one', async () => {
    const { lifecycle, session } = setup();
    let releaseSlow!: (d: OpenedDocument) => void;
    const slow = lifecycle.open(() => new Promise((r) => (releaseSlow = r)));
    await flush();
    await lifecycle.open(async () => openedDoc('fast.ods'));
    releaseSlow(openedDoc('slow.ods'));
    await slow;
    expect(session.document.peek()?.name).toBe('fast.ods');
  });

  it('asks again about edits made while a slow open was on its way', async () => {
    const { lifecycle, session, host, edit } = setup();
    let release!: (d: OpenedDocument) => void;
    const opening = lifecycle.open(() => new Promise((r) => (release = r)));
    await flush();
    edit('typed meanwhile');
    vi.mocked(host.questions.discard).mockResolvedValueOnce('cancel');
    release(openedDoc('slow.ods'));
    await opening;
    expect(host.questions.discard).toHaveBeenCalledOnce();
    expect(session.activeSheet.peek().getValue(3, 3)).toEqual(CellValue.text('typed meanwhile'));
    expect(session.document.peek()).toBeNull();
  });

  it('runs `gone` and shows the error when the file no longer exists', async () => {
    const { lifecycle, errors } = setup();
    const gone = vi.fn(async () => {});
    await lifecycle.open(async () => {
      throw new DOMException('missing', 'NotFoundError');
    }, gone);
    expect(gone).toHaveBeenCalledOnce();
    expect(errors).toEqual(['missing']);
  });
});

describe('closing', () => {
  it('cancels the close when the user stays, and confirms it once changes are discarded', async () => {
    const { lifecycle, host, native, desktop, edit } = setup();
    desktop.on = true;
    lifecycle.adopt(openedDoc('a.ods'));
    edit('unsaved');
    vi.mocked(host.questions.discard).mockResolvedValueOnce('cancel');
    await lifecycle.requestClose();
    expect(native.cancelClose).toHaveBeenCalledOnce();
    expect(native.confirmClose).not.toHaveBeenCalled();

    await lifecycle.closeDocument();
    expect(native.confirmClose).toHaveBeenCalledOnce();
    expect(host.recovery.clear).toHaveBeenCalled();
  });
});

describe('Revert to Saved', () => {
  it('drops the recovery copy, since what is on screen is the file again', async () => {
    const { lifecycle, host, session, edit } = setup();
    lifecycle.adopt(openedDoc('a.ods'));
    edit('unsaved');
    vi.mocked(host.recovery.clear).mockClear();
    await lifecycle.reloadFromStore();
    expect(session.activeSheet.peek().getValue(0, 0)).toEqual(CellValue.text('on disk'));
    expect(host.recovery.clear).toHaveBeenCalled();
  });
});

describe('a file changed on disk', () => {
  it('waits while a dialog is open, then reloads a clean document', async () => {
    vi.useFakeTimers();
    try {
      let dialog = true;
      const { lifecycle, session } = setup({ dialogOpen: () => dialog });
      lifecycle.adopt(openedDoc('a.ods', 'before'));
      await lifecycle.externalChange();
      expect(session.activeSheet.peek().getValue(0, 0)).toEqual(CellValue.text('before'));
      dialog = false;
      await vi.advanceTimersByTimeAsync(1_000);
      expect(session.activeSheet.peek().getValue(0, 0)).toEqual(CellValue.text('on disk'));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('opening an .xlsx (PRD §8.19)', () => {
  const xlsx = readFileSync(
    new URL('../../../packages/core/test/serialization/fixtures/libreoffice-sample.xlsx', import.meta.url),
  );

  it('opens it as a new unsaved .ods, says so, and never watches or saves to the .xlsx', async () => {
    const notices: string[] = [];
    const { session, lifecycle, native, desktop } = setup({ info: (t) => notices.push(t) });
    desktop.on = true;
    lifecycle.adopt({
      ref: { store: 'native', name: 'Budget.xlsx', id: '/x/Budget.xlsx', version: 'v1' },
      bytes: xlsx,
    });
    await flush();
    expect(session.title.value).toBe('Budget.ods');
    expect(session.document.value).toBeNull();
    expect(session.importReport).not.toBeNull();
    expect(native.watch).toHaveBeenLastCalledWith(null);
    expect(notices[0]).toMatch(/^Opened Budget\.xlsx as a new workbook, Budget\.ods\./);
  });
});
