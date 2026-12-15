// Desktop checks: the built app starts headless (no window, Dock icon or system dialog, and a clipboard of its own) on
// a throwaway profile, with fixture workbooks. `just e2e-desktop` builds it first. The throwaway profile matters: the
// app must never open the owner's recent files. What the page itself does is covered by `webkit` and `web`.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DesktopApp } from './desktopApp.ts';
import { expect, test } from './fixtures.ts';

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const CLI = fileURLToPath(new URL('../apps/cli/src/main.ts', import.meta.url));
/** CLOSE_ACK in apps/desktop/src-tauri/src/main.rs, plus room for a loaded machine. */
const PAST_CLOSE_ACK_MS = 4500;
const MAC = process.platform === 'darwin';
const Q = [12, 'q'] as const;
const S = [1, 's'] as const;

const cli = (...args: string[]) =>
  execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8' }).replace(/\n$/, '');

test.describe('Three ways to run it', () => {
  let temp: string;
  let files: string;
  let profile: string;
  let file: string;
  let app: DesktopApp;

  const inFiles = (name: string) => path.join(files, name);
  const cellOnDisk = (cell: string, at = file) => cli('get', at, cell);
  const text = (selector: string) =>
    app.evaluate((s) => document.querySelector(s)?.textContent ?? '', selector);
  const title = () => app.evaluate(() => document.title);
  const dialog = () =>
    app.evaluate(() => document.querySelector('[role=dialog]')?.getAttribute('aria-label') ?? null);
  /** What the selected cell holds. */
  const contents = () =>
    app.evaluate(() => {
      const field = document.querySelector<HTMLTextAreaElement>('[aria-label="Cell contents"]');
      return field?.value ?? null;
    });
  const pause = (ms: number) =>
    app.evaluate((time) => new Promise<void>((done) => setTimeout(done, time)), ms);

  function start(args: readonly string[], extra: NodeJS.ProcessEnv = {}, cwd?: string): void {
    const env = { ...process.env, CELLESTRA_HEADLESS: '1', CELLESTRA_USER_DATA: profile, ...extra };
    app = new DesktopApp(env, args, cwd);
  }
  const drawn = () =>
    expect.poll(() => app.evaluate(() => document.querySelector('main') !== null), 'it has drawn').toBe(true);
  const shows = (name: string) => expect.poll(title, `${name} is open`).toBe(`${name} — Cellestra`);

  /** Waits for the page of a window made again: one that is still loading answers nothing. */
  async function loadedAgain(): Promise<void> {
    await expect.poll(app.loads).toBe(2);
    await drawn();
  }

  /** Starts the app with budget.ods on its command line, as `cellestra budget.ods` does. */
  async function openBudget(): Promise<void> {
    start([file]);
    await shows('budget.ods');
  }

  /** Presses the button with this name, once there is one. */
  const press = (name: string) =>
    expect
      .poll(
        () =>
          app.evaluate((wanted) => {
            const all = [...document.querySelectorAll<HTMLElement>('button, [role=option]')];
            const found = all.find((e) => (e.ariaLabel ?? e.innerText).trim() === wanted);
            found?.click();
            return found !== undefined;
          }, name),
        `a button named ${name}`,
      )
      .toBe(true);

  /** What a bridge call answers, or the message of its error. */
  const bridge = (call: string, ...args: unknown[]) =>
    app.evaluate(
      async ([name, given]) => {
        const native = (
          globalThis as unknown as { cellestraNative: Record<string, (...a: unknown[]) => unknown> }
        ).cellestraNative;
        try {
          return await native[name]!(...given);
        } catch (e) {
          return e instanceof Error ? `Error: ${e.message}` : 'not an Error';
        }
      },
      [call, args] as [string, unknown[]],
    );

  const gone = async () => {
    expect(await app.exited, 'the app ends').toBe(0);
    expect(app.stderr).toBe('');
  };

  test.beforeEach(() => {
    // realpath: macOS's temp folder is behind a symlink, and the app may report the real path.
    temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'cellestra-e2e-')));
    files = path.join(temp, 'files');
    profile = path.join(temp, 'profile');
    cpSync(fixture('basic'), files, { recursive: true });
    file = inFiles('budget.ods');
  });

  test.afterEach(async () => {
    if (app.process.exitCode === null) app.process.kill();
    await app.exited;
    rmSync(temp, { recursive: true, force: true });
    // The web view keeps a store for each profile, named for it (`check_storage` in window.rs): remove this one's.
    if (MAC) {
      const hex = createHash('sha256').update(profile).digest('hex');
      const id = [0, 8, 12, 16, 20].map((at, i) => hex.slice(at, [8, 12, 16, 20, 32][i])).join('-');
      const store = path.join(homedir(), 'Library/WebKit/cellestra/WebsiteDataStore', id);
      rmSync(store, { recursive: true, force: true });
    }
  });

  // ── Opening ───────────────────────────────────────────────────────────────

  test('the desktop app starts on a throwaway profile and opens a workbook it is given', async () => {
    await openBudget();
    expect(await contents()).toBe('Month');
    const info = await app.window();
    expect(info.visible, 'no window shows on the screen').toBe(false);
    expect(info.title).toBe('budget.ods');
    expect([info.width, info.height]).toEqual([1280, 820]);
    if (MAC) expect(info.lights.file, 'the title bar knows the file').toBe(file);
    expect((await app.log()).recent).toEqual([file]);
    expect((await app.log()).dialogs, 'nothing was asked').toEqual([]);
  });

  test('a name on the command line is looked up in the folder the app was started in', async () => {
    start(['Café ☕ notes.ods'], {}, files);
    await shows('Café ☕ notes.ods');
    expect(await contents()).toBe('Crème brûlée');
  });

  test('files opened from outside reach the app before its page, while it runs, and without a window', async () => {
    start([]);
    await app.request('loads');
    await app.request('open-files', file);
    await shows('budget.ods');
    await app.request('open-files', inFiles('empty.ods'));
    await shows('empty.ods');
    expect((await app.log()).recent).toEqual([file, inFiles('empty.ods')]);
    expect((await app.log()).dialogs).toEqual([]);
    if (!MAC) return;
    // With its window closed the app gets a new one, and the file waits for its page.
    await app.request('outlive-window');
    await app.closeWindow();
    await expect.poll(app.hasWindow).toBe(false);
    await app.request('open-files', file);
    await loadedAgain();
    await shows('budget.ods');
  });

  test('a file opened from outside asks about unsaved changes first', async () => {
    await openBudget();
    await app.enterCell('H20', 'Mine');
    await app.request('open-files', inFiles('empty.ods'));
    await expect.poll(dialog).toBe('Unsaved changes');
    await press('Cancel');
    await expect.poll(dialog).toBe(null);
    expect(await title()).toBe('• budget.ods — Cellestra');
  });

  test('starting the app again opens the file it is given in the window there is', async () => {
    await openBudget();
    await app.request('start-again', [files, '--flag', 'empty.ods', 'nothing.txt'].join('\n'));
    await shows('empty.ods');
    expect(await app.loads()).toBe(1);
  });

  test('Open… shows the file that was picked, and an Excel workbook opens as a new one', async () => {
    await openBudget();
    await app.clickMenu('file.open');
    await expect.poll(async () => (await app.log()).dialogs).toEqual(['Open']);
    expect(await title(), 'cancelled').toBe('budget.ods — Cellestra');
    await app.answer(inFiles('expenses.xlsx'));
    await app.clickMenu('file.open');
    await shows('expenses.ods');
    const before = readFileSync(inFiles('expenses.xlsx'));
    expect(await bridge('saveFile', inFiles('expenses.xlsx'), [], null, true)).toBe('Error: Forbidden');
    expect(readFileSync(inFiles('expenses.xlsx')).equals(before)).toBe(true);
  });

  test('a recent file opens again after a restart without a question', async () => {
    await openBudget();
    await app.closeWindow();
    await gone();
    start([]);
    await drawn();
    await app.clickMenu('file.recent');
    await expect.poll(dialog).toBe('Open recent');
    await app.evaluate(() => document.querySelector<HTMLElement>('[role=dialog] [role=option]')!.click());
    await shows('budget.ods');
    expect((await app.log()).dialogs).toEqual([]);
  });

  test('a file dropped on the page saves back to where it came from', async () => {
    test.skip(!MAC, 'only the Mac tells where a dropped file is');
    start([]);
    await drawn();
    await app.request('drag', file);
    await app.evaluate(
      (bytes) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([Uint8Array.from(bytes)], 'budget.ods'));
        for (const type of ['dragenter', 'dragover', 'drop'])
          document.body.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
      },
      [...readFileSync(file)],
    );
    await shows('budget.ods');
    await app.enterCell('H20', 'Dropped');
    await app.command(...S);
    await expect.poll(() => cellOnDisk('H20')).toBe('Dropped');
    expect((await app.log()).dialogs, 'it knows the file').toEqual([]);
    // A name that isn't in the drag has no path.
    expect(await bridge('droppedPath', 'empty.ods')).toBe(null);
  });

  // ── The bridge ────────────────────────────────────────────────────────────

  test('the page reaches the system only through the bridge, which refuses files it was not given', async () => {
    await openBudget();
    const seen = await app.evaluate(async () => {
      const { invoke } = (globalThis as unknown as Record<string, { invoke(c: string): Promise<unknown> }>)
        .__TAURI_INTERNALS__!;
      const tried = ['plugin:dialog|open', 'plugin:opener|open_url', 'plugin:window|close'];
      const ran = (name: string) =>
        invoke(name).then(
          () => 'ran',
          () => 'refused',
        );
      return {
        bridge: Object.keys((globalThis as unknown as { cellestraNative: object }).cellestraNative),
        require: typeof (globalThis as { require?: unknown }).require,
        process: typeof (globalThis as { process?: unknown }).process,
        other: await Promise.all(tried.map(ran)),
      };
    });
    expect(seen.require, 'no Node in the page').toBe('undefined');
    expect(seen.process, 'no Node in the page').toBe('undefined');
    expect(seen.other, 'the shell’s own commands').toEqual(['refused', 'refused', 'refused']);
    expect(seen.bridge).toEqual(
      expect.arrayContaining([
        'openDialog',
        'readFile',
        'saveFile',
        'setMenu',
        'confirmClose',
        'onCloseRequested',
      ]),
    );
    const other = inFiles('empty.ods');
    expect(await bridge('saveFile', other, [], null, true)).toBe('Error: Forbidden');
    expect(await bridge('renameFile', other, 'x.ods')).toBe('Error: Forbidden');
    expect(await bridge('readFile', '/etc/hosts')).toBe('Error: Forbidden');
    expect(await bridge('readFile', inFiles('missing.ods'))).toContain('ENOENT');
    // An old recent file is only opened if the user agrees.
    expect(await bridge('readFile', other)).toBe('Error: Opening the file was cancelled');
    await app.answer('yes');
    expect(await bridge('readFile', other)).toMatchObject({ path: other, name: 'empty.ods', lock: null });
    expect((await app.log()).dialogs).toEqual(['Open “empty.ods”?', 'Open “empty.ods”?']);
  });

  test('a link in a cell opens in the browser, and nothing else leaves the app', async () => {
    await openBudget();
    await app.evaluate(() => {
      open('https://example.com/a', '_blank', 'noopener');
      open('file:///etc/hosts', '_blank');
      location.href = 'https://example.com/b';
    });
    const links = async () => (await app.log()).opened_links;
    await expect.poll(links).toEqual(['https://example.com/a']);
    await pause(300);
    expect(await title(), 'the page is still there').toBe('budget.ods — Cellestra');
    expect(await links()).toHaveLength(1);
    if (!MAC) return;
    // ⌘-click on A1, whose link is set through the dialog.
    await app.enterCell('A1', 'Month');
    await app.goTo('A1');
    await app.clickMenu('insert.hyperlink');
    await expect.poll(dialog).toBe('Hyperlink');
    await app.fill('[role=dialog] input', 'https://example.com/cell');
    await app.evaluate(() => {
      document.querySelector<HTMLElement>('[role=dialog] button[type=submit]')!.click();
    });
    await expect.poll(dialog).toBe(null);
    const cell = await app.evaluate(() => {
      const box = document.querySelector('canvas')!.getBoundingClientRect();
      return `${box.x + 70},${box.y + 32},command`;
    });
    await app.request('mouse', cell);
    await expect.poll(links).toEqual(['https://example.com/a', 'https://example.com/cell']);
  });

  // ── The menu bar and the keyboard ─────────────────────────────────────────

  test('the menu bar is built from the commands, and its items run them', async () => {
    await openBudget();
    const items = async (menu: string) => (await app.menu()).find((m) => m.menu === menu)?.items ?? [];
    await expect.poll(() => items('Insert')).toContain('New Sheet');
    expect((await app.menu()).map((m) => m.menu)).toEqual([
      ...(MAC ? ['Cellestra'] : []),
      'File',
      'Edit',
      'View',
      'Insert',
      'Format',
      'Data',
      'Sheet',
      'Chart',
      'Window',
      'Help',
    ]);
    const sheets = () =>
      app.evaluate(() => document.querySelectorAll('[role=tablist][aria-label=Sheets] [role=tab]').length);
    const before = await sheets();
    await app.clickMenu('insert.sheet');
    await expect.poll(sheets).toBe(before + 1);
  });

  test('a ticked menu item follows the page', async () => {
    await openBudget();
    const ribbon = 'view.toggleLayout';
    await expect.poll(() => app.checked(ribbon)).toBe(true);
    await app.clickMenu(ribbon);
    await expect.poll(() => app.checked(ribbon)).toBe(false);
    await app.clickMenu(ribbon);
    await expect.poll(() => app.checked(ribbon)).toBe(true);
  });

  test('⌘S writes the workbook to its file on disk and clears the edited mark', async () => {
    await openBudget();
    await app.enterCell('H20', 'Saved from the desktop');
    await expect.poll(title).toMatch(/^• /);
    if (MAC) await expect.poll(async () => (await app.window()).lights.edited).toBe(true);
    if (MAC) await app.command(...S);
    else await app.clickMenu('file.save');
    await expect.poll(title).not.toMatch(/^• /);
    expect(cellOnDisk('H20')).toBe('Saved from the desktop');
    if (MAC) await expect.poll(async () => (await app.window()).lights.edited).toBe(false);
  });

  if (MAC) {
    test('a ⌘ key the page and the menu bar both know runs once', async () => {
      await openBudget();
      await app.enterCell('H20', 'one');
      await app.enterCell('H21', 'two');
      await app.command(6, 'z');
      await pause(400);
      await app.goTo('H20');
      expect(await contents(), 'one ⌘Z undoes one entry').toBe('one');
      await app.goTo('H21');
      expect(await contents()).toBe('');
    });

    test('keys typed on the grid go into the cell', async () => {
      await openBudget();
      await app.goTo('H20');
      await app.press(4, 'h');
      await app.press(34, 'i');
      await app.press(36, '\r');
      await pause(100);
      await app.goTo('H20');
      expect(await contents()).toBe('hi');
    });

    test('Cut, Copy and Paste in the Edit menu carry cells to and from other apps', async () => {
      await openBudget();
      // With nothing selected as text, only the page can say that there is something to copy.
      await app.edit('copy');
      await expect.poll(async () => (await app.clipboard()).text).toBe('Month');
      await app.goTo('A1:B2');
      await app.edit('copy');
      await expect.poll(async () => (await app.clipboard()).text).toBe('Month\tRent\nJanuary\t1200');
      await app.goTo('H20');
      await app.edit('paste');
      await app.goTo('I21');
      expect(await contents()).toBe('1200');
      // From another app, as tab-separated text.
      await app.setClipboard('x1\ty1\r\nx2\t"quoted"');
      await app.goTo('D30');
      await app.edit('paste');
      await app.goTo('E30');
      expect(await contents()).toBe('y1');
      // A cut cell moves when it is pasted.
      await app.goTo('D31');
      await app.edit('cut');
      await expect.poll(async () => (await app.clipboard()).text).toBe('x2');
      await app.goTo('H31');
      await app.edit('paste');
      await expect.poll(contents).toBe('x2');
      await app.goTo('D31');
      expect(await contents()).toBe('');
    });

    test('a chart is copied as a picture, with its name', async () => {
      start([inFiles('objects.ods')]);
      await shows('objects.ods');
      await app.click('.cs-object[data-object="Sales chart"]');
      await app.edit('copy');
      await expect.poll(app.clipboard).toEqual({ text: 'Sales chart', picture: true });
    });

    test('looking up a key holds ⌘Q back, and Escape gives the keys back', async () => {
      await openBudget();
      await app.evaluate(() => {
        const w = globalThis as { keys?: string[] };
        w.keys = [];
        addEventListener('keydown', (e) => w.keys!.push(`${e.metaKey ? '⌘' : ''}${e.key}`), true);
      });
      await bridge('captureKeys', true);
      await expect
        .poll(async () => {
          await app.command(...Q);
          return app.evaluate(() => (globalThis as { keys?: string[] }).keys);
        })
        .toContain('⌘q');
      expect(await app.hasWindow()).toBe(true);
      await app.press(53, '\u001b');
      await pause(300);
      app.command(...Q).catch(() => undefined);
      await gone();
    });
  }

  // ── Files ─────────────────────────────────────────────────────────────────

  test('Save As writes where it was told, and won’t give a file the wrong name', async () => {
    await openBudget();
    await app.clickMenu('file.saveAs');
    await expect.poll(async () => (await app.log()).dialogs).toEqual(['Save budget.ods']);
    await app.answer(inFiles('copy.ods'));
    await app.clickMenu('file.saveAs');
    await shows('copy.ods');
    expect(cellOnDisk('A1', inFiles('copy.ods'))).toBe('Month');
    await app.answer(inFiles('copy.txt'));
    await app.clickMenu('file.saveAs');
    await expect.poll(() => text('.cs-toast')).not.toBe('');
    expect(existsSync(inFiles('copy.txt'))).toBe(false);
    expect(await title()).toBe('copy.ods — Cellestra');
  });

  test('a file changed by someone else is asked about before it is overwritten', async () => {
    await openBudget();
    await app.enterCell('H20', 'Mine');
    cli('set', file, '--in-place', 'H20=Theirs');
    // The page hears about it and keeps the changes made here.
    await expect.poll(() => text('.cs-toast')).toContain('changed on disk');
    await app.clickMenu('file.save');
    await expect.poll(dialog).toBe('File changed');
    expect(cellOnDisk('H20')).toBe('Theirs');
    await press('Overwrite');
    await expect.poll(title).toBe('budget.ods — Cellestra');
    expect(cellOnDisk('H20')).toBe('Mine');
  });

  test('a change on disk shows in a workbook with nothing unsaved, and our own save doesn’t count', async () => {
    await openBudget();
    await app.enterCell('H20', 'Ours');
    await app.clickMenu('file.save');
    await expect.poll(title).toBe('budget.ods — Cellestra');
    await pause(1500);
    expect(await text('.cs-toast')).not.toContain('disk');
    await app.goTo('H20');
    cli('set', file, '--in-place', 'H20=Theirs');
    await expect.poll(contents).toBe('Theirs');
  });

  test('a file LibreOffice has open is warned about and not renamed', async () => {
    const lockFile = inFiles('.~lock.budget.ods#');
    writeFileSync(lockFile, ',someone,desk,01.01.2026 10:00,file:///x;');
    await openBudget();
    await expect.poll(() => text('.cs-toast')).toContain('LibreOffice');
    expect(await bridge('renameFile', file, 'other.ods')).toContain('CELLESTRA_LOCKED');
    rmSync(lockFile);
    expect(await bridge('renameFile', file, 'empty.ods')).toContain('CELLESTRA_EXISTS');
    expect(await bridge('renameFile', file, '../out.ods')).toContain('Error: ');
    expect(await bridge('renameFile', file, 'Renamed.ods')).toMatchObject({ path: inFiles('Renamed.ods') });
    expect(existsSync(file)).toBe(false);
  });

  if (MAC)
    test('a sheet is exported as a PDF, and an older one is only replaced when the user says so', async () => {
      await openBudget();
      const pdf = inFiles('budget.pdf');
      await app.answer(pdf);
      await app.clickMenu('file.exportPdf');
      await expect.poll(() => existsSync(pdf)).toBe(true);
      const made = readFileSync(pdf).toString('latin1');
      expect(made).toMatch(/^%PDF-/);
      expect(made.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
      writeFileSync(pdf, 'old');
      const dialogs = async () => (await app.log()).dialogs;
      // Without its ending, the dialog didn't ask about the file that gets written.
      await app.answer(inFiles('budget'));
      await app.clickMenu('file.exportPdf');
      await expect.poll(async () => (await dialogs()).at(-1)).toContain('already exists');
      await pause(300);
      expect(readFileSync(pdf, 'latin1')).toBe('old');
      await app.clickMenu('file.print');
      await expect.poll(async () => (await dialogs()).at(-1)).toBe('Print');
    });

  // ── Closing ───────────────────────────────────────────────────────────────

  test('closing a saved workbook closes the window without asking', async () => {
    await openBudget();
    await app.closeWindow();
    await gone();
  });

  test('closing with unsaved changes asks, and the page’s answer holds off the forced close', async () => {
    await openBudget();
    await app.enterCell('H20', 'Not kept');
    await app.closeWindow();
    await expect.poll(dialog).toBe('Unsaved changes');
    await pause(PAST_CLOSE_ACK_MS);
    expect(await app.hasWindow(), 'the page heard, so nothing forces it').toBe(true);
    await press('Cancel');
    await expect.poll(dialog).toBe(null);
    await app.closeWindow();
    await expect.poll(dialog).toBe('Unsaved changes');
    await press('Don’t Save');
    await gone();
    expect(cellOnDisk('H20')).toBe('');
  });

  test('Save in that question saves and closes', async () => {
    await openBudget();
    await app.enterCell('H20', 'Kept');
    await app.closeWindow();
    await expect.poll(dialog).toBe('Unsaved changes');
    await press('Save');
    await gone();
    expect(cellOnDisk('H20')).toBe('Kept');
  });

  test('a page that never answers the close request is closed after the ack timeout', async () => {
    await openBudget();
    // Hang the page so it can't hear; a headless run has nobody to ask, so it forces the close.
    app.request('eval', 'for (;;);').catch(() => undefined);
    await new Promise((done) => setTimeout(done, 300));
    const asked = Date.now();
    await app.closeWindow();
    expect(await app.exited).toBe(0);
    expect(Date.now() - asked).toBeGreaterThan(2900);
  });

  const quits: readonly (readonly [string, () => Promise<unknown>])[] = [
    ['Quit in the menu', () => app.clickMenu('app:quit')],
    ...(MAC ? ([['Quit in the Dock', () => app.request('terminate')]] as const) : []),
  ];
  for (const [how, quit] of quits) {
    test(`${how} ends the app with a saved workbook, and asks about an unsaved one`, async () => {
      await openBudget();
      await app.enterCell('H20', 'Unsaved');
      await quit();
      await expect.poll(dialog).toBe('Unsaved changes');
      await press('Cancel');
      await expect.poll(dialog).toBe(null);
      // The quit is over: closing the window later only closes it.
      if (MAC) await app.request('outlive-window');
      await app.clickMenu('file.save');
      await expect.poll(title).toBe('budget.ods — Cellestra');
      if (MAC) {
        await app.closeWindow();
        await expect.poll(app.hasWindow).toBe(false);
        await app.request('come-back');
        await loadedAgain();
      }
      quit().catch(() => undefined);
      await gone();
      expect(cellOnDisk('H20')).toBe('Unsaved');
    });

    test(`a setting changed just before ${how} is kept`, async () => {
      await openBudget();
      await app.evaluate(() => localStorage.setItem('cellestra.autoSaveSeconds', '30'));
      quit().catch(() => undefined);
      await gone();
      start([]);
      await drawn();
      expect(await app.evaluate(() => localStorage.getItem('cellestra.autoSaveSeconds'))).toBe('30');
    });
  }

  if (MAC)
    test('Quit ends an app whose window is closed, without losing what it last kept', async () => {
      await openBudget();
      await app.request('outlive-window');
      await app.evaluate(() => localStorage.setItem('cellestra.check', 'kept'));
      await app.closeWindow();
      await expect.poll(app.hasWindow).toBe(false);
      app.clickMenu('app:quit').catch(() => undefined);
      await gone();
      start([]);
      await drawn();
      expect(await app.evaluate(() => localStorage.getItem('cellestra.check'))).toBe('kept');
    });

  // ── Recovery and the old app's data ───────────────────────────────────────

  /** Waits until the page has kept a recovery snapshot, a few seconds after the last edit. */
  const snapshotKept = () =>
    expect
      .poll(
        () =>
          app.evaluate(
            () =>
              new Promise<number>((resolve) => {
                const opening = indexedDB.open('cellestra', 1);
                opening.onerror = () => resolve(-1);
                opening.onsuccess = () => {
                  const count = opening.result.transaction('recovery').objectStore('recovery').count();
                  count.onsuccess = () => {
                    opening.result.close();
                    resolve(count.result);
                  };
                };
              }),
          ),
        { timeout: 20_000 },
      )
      .toBe(1);

  test('changes that were never saved are offered again after the app is killed', async () => {
    await openBudget();
    await app.enterCell('H20', 'Only in the snapshot');
    await snapshotKept();
    await pause(1000);
    app.process.kill('SIGKILL');
    await app.exited;
    expect(cellOnDisk('H20')).toBe('');
    start([]);
    await expect.poll(dialog).toBe('Recover unsaved work?');
    await press('Recover');
    await shows('• budget.ods');
    await app.goTo('H20');
    expect(await contents()).toBe('Only in the snapshot');
  });

  if (MAC) {
    // Only the Mac's web view can be asked to end its process. A page that is gone doesn't answer, so each question
    // has a time limit.
    const back = () =>
      Promise.race([
        app.request('eval', "!('before' in globalThis) && document.querySelector('main') !== null"),
        new Promise((resolve) => setTimeout(() => resolve('no answer'), 300)),
      ]);

    test('the page comes back when its process ends, with the changes it had', async () => {
      await openBudget();
      await app.enterCell('H20', 'Before the crash');
      await snapshotKept();
      await app.request('eval', 'globalThis.before = true');
      await app.request('crash');
      await expect.poll(back).toBe(true);
      await expect.poll(dialog).toBe('Recover unsaved work?');
      await press('Recover');
      await shows('• budget.ods');
    });

    test('an app that was quitting ends when its page’s process does', async () => {
      await openBudget();
      await app.enterCell('H20', 'Asked about');
      await app.clickMenu('app:quit');
      await expect.poll(dialog).toBe('Unsaved changes');
      await app.request('crash');
      expect(await app.exited).toBe(0);
    });
  }

  test('the first start takes over what the Electron version kept, once', async () => {
    cpSync(fixture('electron-profile'), profile, { recursive: true });
    start([]);
    // Its three snapshots, asked about one after the other.
    for (let i = 0; i < 3; i++) {
      await expect.poll(dialog).toBe('Recover unsaved work?');
      const about = await text('[role=dialog] p');
      await press('Discard');
      await expect.poll(() => text('[role=dialog] p')).not.toBe(about);
    }
    expect(await app.evaluate(() => localStorage.getItem('cellestra.theme'))).toBe('dark');
    await app.clickMenu('view.theme');
    await expect.poll(() => app.evaluate(() => localStorage.getItem('cellestra.theme'))).toBe('light');
    await app.clickMenu('file.recent');
    await expect.poll(dialog).toBe('Open recent');
    const recent = () =>
      app.evaluate(() =>
        [...document.querySelectorAll('[role=dialog] [role=option]')].map((o) => o.textContent),
      );
    await expect.poll(async () => (await recent()).length).toBe(3);
    expect((await recent()).join()).toContain('Café ☕ 🎉.ods');
    await app.closeWindow();
    await gone();
    start([]);
    await drawn();
    await pause(500);
    expect(await dialog(), 'nothing is offered twice').toBe(null);
    expect(await app.evaluate(() => localStorage.getItem('cellestra.theme')), 'the theme chosen since').toBe(
      'light',
    );
  });

  // ── The window ────────────────────────────────────────────────────────────

  if (MAC) {
    test('the ribbon tabs sit in the title bar, and drop to a row of their own when it is too narrow', async () => {
      await openBudget();
      const layout = () =>
        app.evaluate(() => {
          const box = (s: string) => {
            const { x, y, width } = document.querySelector(s)!.getBoundingClientRect();
            return { x, y, width, end: x + width };
          };
          const tabs = document.querySelector('[role=tablist][aria-label=Ribbon]')!;
          return {
            tabs: box('[role=tablist][aria-label=Ribbon]'),
            search: box('.rb-search'),
            // The end of the name, or of the save state after it.
            name: box('.rb-top > :last-child'),
            fits: tabs.scrollWidth <= tabs.clientWidth,
          };
        });
      await expect.poll(async () => (await layout()).tabs.y).toBe(0);
      const wide = await layout();
      const before = wide.tabs.x - wide.name.end;
      const after = wide.search.x - wide.tabs.end;
      expect(before).toBeGreaterThan(0);
      expect(Math.abs(before - after)).toBeLessThan(1);
      expect(wide.search.width).toBeGreaterThanOrEqual(280);

      await app.request('resize', '800');
      await expect.poll(async () => (await layout()).tabs.y).toBe(44);
      const narrow = await layout();
      expect(narrow.tabs.width).toBe(800);
      expect(narrow.search.y).toBeLessThan(44);
      expect(narrow.fits).toBe(true);
    });

    test('the traffic lights stay in the middle of the page’s title bar', async () => {
      await openBudget();
      const lights = async () => {
        const { middle, left } = (await app.window()).lights;
        return { middle, left };
      };
      const inTallBar = { middle: 22, left: 16 };
      await expect.poll(lights).toEqual(inTallBar);
      // The system moves them when the window changes size or title.
      await app.request('resize', '900');
      await expect.poll(lights).toEqual(inTallBar);
      await app.enterCell('H20', 'x');
      await expect.poll(async () => (await app.window()).lights.edited).toBe(true);
      await expect.poll(lights).toEqual(inTallBar);
      await bridge('setTitleBarHeight', 28);
      await expect.poll(async () => Math.abs((await lights()).middle - 14)).toBeLessThanOrEqual(2);
      expect((await lights()).left).toBeLessThan(16);
    });

    test('the top row moves the window, and the controls in it don’t', async () => {
      await openBudget();
      const down = (selector: string, detail = 1) =>
        app.evaluate(
          ([s, clicks]) => {
            const init = { detail: clicks, button: 0, bubbles: true, cancelable: true };
            document.querySelector(s)!.dispatchEvent(new MouseEvent('mousedown', init));
          },
          [selector, detail] as [string, number],
        );
      await down('.rb-top');
      await down('.rb-top', 2);
      await down('.rb-search input');
      await down('[role=tablist][aria-label=Ribbon] [role=tab]');
      await down('canvas');
      await expect.poll(async () => (await app.log()).title_bar).toEqual(['drag', 'double-click']);
    });
  }

  // ── The checks themselves ─────────────────────────────────────────────────

  test('--headless alone runs on a throwaway profile and never meets the running app', async () => {
    const { CELLESTRA_HEADLESS: _headless, CELLESTRA_USER_DATA: _data, ...inherited } = process.env;
    // The app's temporary folder goes in one of the test's own, which the test removes afterwards.
    const own = { ...inherited, TMPDIR: temp, TEMP: temp, TMP: temp };
    app = new DesktopApp(own, ['--headless']);
    await drawn();
    expect(existsSync(path.join(temp, `cellestra-headless-${app.process.pid}`))).toBe(true);
    // A second one runs beside it instead of handing over to the first.
    const first = app;
    app = new DesktopApp(own, ['--headless']);
    await drawn();
    expect(first.process.exitCode).toBe(null);
    await first.closeWindow();
    expect(await first.exited).toBe(0);
  });

  for (const where of ['main', 'another'])
    test(`a bug on the ${where} thread of a headless run exits instead of showing a crash report`, async () => {
      await openBudget();
      app.request('panic', where).catch(() => undefined);
      expect(await app.exited, 'the app exits with an error code').toBe(1);
      expect(app.stderr).toContain('a deliberate error from the check');
    });

  test('a check that dies leaves no app behind', async () => {
    await openBudget();
    app.process.stdin!.end();
    expect(await app.exited).toBe(0);
  });
});
