import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, NativeStore, type CellestraNative } from '@cellestra/ui';
import { documentsData, type DocumentsData } from '../src/documents.ts';
import { printJob } from '../src/print.ts';
import { memoryFiles, type MemoryFiles } from './memoryFiles.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const noop = () => undefined;

function bridgeOver(files: MemoryFiles): CellestraNative & DocumentsData {
  return {
    ...documentsData(files),
    platform: 'ios',
    openDialog: () => Promise.resolve(null),
    saveDialog: () => Promise.resolve(null),
    setDocumentState: noop,
    setMenu: noop,
    onCommand: () => noop,
    onOpenFile: () => noop,
    onCloseRequested: () => noop,
    confirmClose: noop,
    cancelClose: noop,
  };
}

const ROOT = '/var/mobile/Containers/Data/Application/A/Documents/Budgets';

/** Why a call failed: a ConflictError's reason, else the error's name and message. */
const reason = (p: Promise<unknown>) =>
  p.then(
    () => 'no error',
    (e: unknown) =>
      e instanceof ConflictError ? e.reason : e instanceof Error ? `${e.name}: ${e.message}` : e,
  );

describe('the iOS bridge, through the store the app uses', () => {
  let files: MemoryFiles;
  let bridge: CellestraNative & DocumentsData;
  let store: NativeStore;
  beforeEach(async () => {
    files = memoryFiles();
    files.nextPick = ROOT;
    bridge = bridgeOver(files);
    store = new NativeStore(bridge);
    expect(store.capabilities.browse).toBe(true);
    expect((await store.addRoot!())?.id).toBe(ROOT);
  });

  const text = async (p: string) => dec((await store.open(ROOT, p)).bytes);

  it('lists the granted folders, and their folders and spreadsheets for the Open dialog', async () => {
    files.touch(`${ROOT}/b.ods`, 'b');
    files.touch(`${ROOT}/a.csv`, 'a');
    files.touch(`${ROOT}/old.xlsx`, 'x');
    files.touch(`${ROOT}/notes.txt`, 'n');
    files.touch(`${ROOT}/.~lock.b.ods#`, 'Sam,sam,host,01.01.2026 10:00,;');
    files.touch(`${ROOT}/2026/q1.ods`, 'q');
    expect(await store.roots()).toEqual([{ id: ROOT, name: 'Budgets' }]);
    expect((await store.list(ROOT)).map((e) => [e.path, e.kind])).toEqual([
      ['2026', 'dir'],
      ['a.csv', 'file'],
      ['b.ods', 'file'],
      ['old.xlsx', 'file'],
    ]);
    expect((await store.list(ROOT, '2026')).map((e) => [e.path, e.name, e.size])).toEqual([
      ['2026/q1.ods', 'q1.ods', 1],
    ]);
  });

  it('opens a file at the place the dialog chose, and saves it back with the version it read', async () => {
    files.touch(`${ROOT}/a.ods`, 'one');
    const opened = await store.open(ROOT, 'a.ods');
    expect(opened.ref).toMatchObject({ store: 'native', name: 'a.ods', id: `${ROOT}/a.ods` });
    const saved = await store.save(opened.ref, enc('two'));
    expect(saved.version).not.toBe(opened.ref.version);
    expect(await text('a.ods')).toBe('two');
    expect((await store.reload(saved)).ref.version).toBe(saved.version);
  });

  it('refuses a save over a change made elsewhere, and a forced save overwrites it', async () => {
    files.touch(`${ROOT}/a.ods`, 'one');
    const { ref } = await store.open(ROOT, 'a.ods');
    files.touch(`${ROOT}/a.ods`, 'two, from the Files app');
    expect(await reason(store.save(ref, enc('mine')))).toBe('changed');
    expect(await text('a.ods')).toBe('two, from the Files app');
    await store.save(ref, enc('mine'), { force: true });
    expect(await text('a.ods')).toBe('mine');
  });

  it('writes again a file deleted since it was read, as the desktop app does', async () => {
    files.touch(`${ROOT}/a.ods`, 'one');
    const { ref } = await store.open(ROOT, 'a.ods');
    files.nodes.delete(`${ROOT}/a.ods`);
    await store.save(ref, enc('kept'));
    expect(await text('a.ods')).toBe('kept');
  });

  it('saves a new file into a folder, asking before it replaces one', async () => {
    files.touch(`${ROOT}/a.ods`, 'one');
    expect(await reason(store.saveNew(ROOT, 'a.ods', enc('new')))).toBe('exists');
    expect(await text('a.ods')).toBe('one');
    expect((await store.saveNew(ROOT, 'a.ods', enc('new'), true)).id).toBe(`${ROOT}/a.ods`);
    expect(await text('a.ods')).toBe('new');
    expect((await store.saveNew(ROOT, 'b.csv', enc('1,2'))).name).toBe('b.csv');
    expect(await reason(store.saveNew(ROOT, 'c.xlsx', enc('x')))).toBe('Error: Save as .ods, .csv, or .tsv');
  });

  it('never writes an Excel workbook it opened', async () => {
    files.touch(`${ROOT}/old.xlsx`, 'x');
    const { ref } = await store.open(ROOT, 'old.xlsx');
    expect(await reason(store.save(ref, enc('y')))).toBe('Error: Forbidden');
  });

  it('renames a file in its folder, never over another or one LibreOffice has open', async () => {
    files.touch(`${ROOT}/a.ods`, 'a');
    files.touch(`${ROOT}/b.ods`, 'b');
    const { ref } = await store.open(ROOT, 'a.ods');
    expect(await reason(store.rename(ref, 'b.ods'))).toBe('exists');
    expect(await reason(store.rename(ref, 'a.csv'))).toBe('Error: A rename keeps the file type');
    expect(await reason(store.rename(ref, 'x/y.ods'))).toBe('Error: Bad file name');
    const renamed = await store.rename(ref, 'Budget 2027.ods');
    expect(renamed).toMatchObject({
      name: 'Budget 2027.ods',
      id: `${ROOT}/Budget 2027.ods`,
      version: ref.version,
    });
    expect(files.nodes.has(`${ROOT}/a.ods`)).toBe(false);
    files.touch(`${ROOT}/.~lock.Budget 2027.ods#`, 'Sam,sam,host,01.01.2026 10:00,;');
    expect(await reason(store.rename(renamed, 'c.ods'))).toBe('locked');
  });

  it('warns about a file LibreOffice has open', async () => {
    files.touch(`${ROOT}/a.ods`, 'a');
    files.touch(`${ROOT}/.~lock.a.ods#`, 'Sam Doe,sam,host,01.01.2026 10:00,;');
    expect((await store.open(ROOT, 'a.ods')).lock).toEqual({ name: 'Sam Doe', date: '01.01.2026 10:00' });
  });

  it('leaves the old file and no temp file when a save fails', async () => {
    files.touch(`${ROOT}/a.ods`, 'old');
    const { ref } = await store.open(ROOT, 'a.ods');
    files.failNextRename = true;
    await expect(store.save(ref, enc('new'))).rejects.toThrow('disk is full');
    expect(await text('a.ods')).toBe('old');
    expect([...files.nodes.keys()].filter((p) => p.endsWith('.tmp'))).toEqual([]);
  });

  it('says a missing file is gone, so a recent file that went away is forgotten', async () => {
    expect(await reason(store.openPath(`${ROOT}/nope.ods`))).toBe(
      'NotFoundError: “nope.ods” isn’t there any more.',
    );
  });

  it('refuses paths outside the granted folders', async () => {
    expect(await reason(bridge.readFile('/etc/hosts.ods'))).toBe('Error: Forbidden');
    expect(await reason(bridge.readFile(`${ROOT}-2/a.ods`))).toBe('Error: Forbidden');
  });
});

describe('folders granted on iOS', () => {
  it('keep the path they had when picked, after the app container moves', async () => {
    const files = memoryFiles();
    files.nextPick = ROOT;
    const store = new NativeStore(bridgeOver(files));
    await store.addRoot!();
    await store.saveNew(ROOT, 'a.ods', enc('kept'));
    // An update moved the app's container: the bookmark now resolves somewhere else.
    const moved = ROOT.replace('/A/', '/B/');
    for (const [p, n] of [...files.nodes]) {
      files.nodes.delete(p);
      files.nodes.set(p.replace('/A/', '/B/'), n);
    }
    files.granted.set(ROOT, moved);
    const later = new NativeStore(bridgeOver(files));
    const opened = await later.openPath(`${ROOT}/a.ods`);
    expect(dec(opened.bytes)).toBe('kept');
    expect(opened.ref.id).toBe(`${ROOT}/a.ods`);
  });

  it('say so when one can’t be reached right now', async () => {
    const files = memoryFiles();
    files.granted.set('/offline/Shared', undefined);
    const store = new NativeStore(bridgeOver(files));
    expect(await store.roots()).toEqual([{ id: '/offline/Shared', name: 'Shared' }]);
    await expect(store.list('/offline/Shared')).rejects.toThrow('can’t be reached');
  });

  it('start with the app’s own folder, listed first and usable on a fresh install', async () => {
    const files = memoryFiles();
    files.ownFolder = '/var/mobile/Containers/Data/Application/A/Documents';
    files.nextPick = ROOT;
    const store = new NativeStore(bridgeOver(files));
    expect(await store.roots()).toEqual([{ id: '/Cellestra', name: 'Cellestra' }]);
    await store.saveNew('/Cellestra', 'Budget.ods', enc('mine'));
    expect(dec(files.nodes.get(`${files.ownFolder}/Budget.ods`)!.bytes)).toBe('mine');
    expect((await store.list('/Cellestra')).map((e) => e.path)).toEqual(['Budget.ods']);
    await store.addRoot!();
    expect((await store.roots()).map((r) => r.id)).toEqual(['/Cellestra', ROOT]);
  });

  it('list the app’s own folder once, even when it was also picked in the Files picker', async () => {
    const files = memoryFiles();
    const docs = '/var/mobile/Containers/Data/Application/A/Documents';
    files.ownFolder = docs;
    files.granted.set(docs, docs); // picked before the app listed its own folder
    const store = new NativeStore(bridgeOver(files));
    expect(await store.roots()).toEqual([{ id: '/Cellestra', name: 'Cellestra' }]);
    files.touch(`${docs}/old.ods`, 'recent');
    expect(dec((await store.openPath(`${docs}/old.ods`)).bytes)).toBe('recent');
    files.nextPick = docs;
    expect((await store.addRoot!())?.id).toBe('/Cellestra');
    expect(await store.roots()).toHaveLength(1);
  });

  it('add none when the picker is cancelled', async () => {
    const store = new NativeStore(bridgeOver(memoryFiles()));
    expect(await store.addRoot!()).toBeNull();
    expect(await store.roots()).toEqual([]);
  });
});

describe('changes made elsewhere', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('are reported once for the open file, and Cellestra’s own saves are not', async () => {
    const files = memoryFiles();
    files.nextPick = ROOT;
    const bridge = bridgeOver(files);
    const store = new NativeStore(bridge);
    await store.addRoot!();
    files.touch(`${ROOT}/a.ods`, 'one');
    const changed: string[] = [];
    bridge.onExternalChange((p) => changed.push(p));
    const { ref } = await store.open(ROOT, 'a.ods');
    bridge.watch(ref.id);
    await vi.advanceTimersByTimeAsync(0);
    expect(files.watching).toBe(ROOT);

    await store.save(ref, enc('mine'));
    files.emit([`${ROOT}/a.ods`]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(changed).toEqual([]);

    files.touch(`${ROOT}/a.ods`, 'theirs');
    files.emit([`${ROOT}/a.ods`]);
    files.emit([`${ROOT}/a.ods`]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(changed).toEqual([ref.id]);
  });

  it('are noticed when the app comes back from the background', async () => {
    const files = memoryFiles();
    files.nextPick = ROOT;
    const bridge = bridgeOver(files);
    const store = new NativeStore(bridge);
    await store.addRoot!();
    files.touch(`${ROOT}/a.ods`, 'one');
    const changed: string[] = [];
    bridge.onExternalChange((p) => changed.push(p));
    const { ref } = await store.open(ROOT, 'a.ods');
    bridge.watch(ref.id);
    bridge.recheck();
    await vi.advanceTimersByTimeAsync(0);
    expect(changed).toEqual([]);
    files.touch(`${ROOT}/a.ods`, 'synced from another device');
    bridge.recheck();
    await vi.advanceTimersByTimeAsync(0);
    expect(changed).toEqual([ref.id]);
  });
});

describe('print jobs', () => {
  it('carry the paper and margins in mm, and fall back to A4 with none', () => {
    const paper = { width: 297, height: 210, margins: { top: 20, right: 15, bottom: 20, left: 15 } };
    expect(printJob('<p>', 'a.pdf', paper)).toEqual({
      html: '<p>',
      name: 'a.pdf',
      width: 297,
      height: 210,
      top: 20,
      right: 15,
      bottom: 20,
      left: 15,
    });
    expect(printJob('<p>', 'a.pdf')).toMatchObject({ width: 210, height: 297, top: 0, left: 0 });
  });
});
