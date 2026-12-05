// Desktop scenarios: what only the Electron shell does. The built app starts headless (CELLESTRA_HEADLESS=1:
// offscreen, no window, Dock icon or system dialog) on a throwaway profile, so it can't reopen recent files, and
// opens a fixture workbook passed on its command line, the way Finder hands it one. `just e2e-desktop` builds it.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ElectronApplication, Page } from '@playwright/test';
import { enter, expect, save, test } from './fixtures.ts';

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url));
const FIXTURE = fileURLToPath(new URL('./fixtures/basic', import.meta.url));
const CLI = fileURLToPath(new URL('../apps/cli/src/main.ts', import.meta.url));
/** CLOSE_ACK_MS in apps/desktop/src/main.ts, plus room for a loaded machine. */
const PAST_CLOSE_ACK_MS = 4500;

interface Desktop {
  app: ElectronApplication;
  window: Page;
  /** The copy of budget.ods the app opened. */
  file: string;
}

/** Start the app on a copy of the fixtures and wait for budget.ods; always cleaned up after the test. */
const desktop = test.extend<{ desktop: Desktop }>({
  desktop: async ({ playwright }, use) => {
    const scratch = mkdtempSync(path.join(tmpdir(), 'cellestra-e2e-'));
    const files = path.join(scratch, 'files');
    cpSync(FIXTURE, files, { recursive: true });
    const file = path.join(files, 'budget.ods');
    const app = await playwright._electron.launch({
      cwd: DESKTOP,
      args: ['.', `--user-data-dir=${path.join(scratch, 'profile')}`, file],
      env: { ...process.env, CELLESTRA_HEADLESS: '1' },
    });
    try {
      const window = await app.firstWindow();
      await window.getByRole('main').waitFor();
      await expect(window).toHaveTitle('budget.ods — Cellestra');
      await use({ app, window, file });
    } finally {
      // A test may leave unsaved changes, which would hold the close open on a question nobody answers.
      await app
        .evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy()))
        .catch(() => undefined);
      await app.close().catch(() => undefined);
      rmSync(scratch, { recursive: true, force: true });
    }
  },
});

function cellOnDisk(file: string, cell: string): string {
  return execFileSync(process.execPath, [CLI, 'get', file, cell], { encoding: 'utf8' }).replace(/\n$/, '');
}

function closeWindow(app: ElectronApplication): Promise<void> {
  return app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
}

/** How many windows are open, after waiting `afterMs` inside the app (to show a timer did not fire). */
function windowCount(app: ElectronApplication, afterMs = 0): Promise<number> {
  return app.evaluate(async ({ BrowserWindow }, ms) => {
    await new Promise((r) => setTimeout(r, ms));
    return BrowserWindow.getAllWindows().length;
  }, afterMs);
}

function documentEdited(app: ElectronApplication): Promise<boolean> {
  return app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isDocumentEdited());
}

test.describe('Three ways to run it', () => {
  desktop(
    'the desktop app starts on a throwaway profile and opens a workbook it is given',
    async ({ desktop }) => {
      const { app, window } = desktop;
      await expect(window.getByRole('textbox', { name: 'Cell contents' })).toHaveValue('Month');
      expect(
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isVisible())),
      ).toBe(false);
    },
  );

  desktop('the page reaches the system only through the bridge', async ({ desktop }) => {
    const seen = await desktop.window.evaluate(() => ({
      bridge: Object.keys((window as unknown as { cellestraNative: object }).cellestraNative),
      require: typeof (globalThis as { require?: unknown }).require,
      process: typeof (globalThis as { process?: unknown }).process,
    }));
    expect(seen.require, 'no Node in the page').toBe('undefined');
    expect(seen.process, 'no Node in the page').toBe('undefined');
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
  });

  desktop('the menu bar is built from the commands, and its items run them', async ({ desktop }) => {
    const { app, window } = desktop;
    const labels = await app.evaluate(
      ({ Menu }) => Menu.getApplicationMenu()?.items.map((i) => i.label) ?? [],
    );
    expect(labels).toEqual(expect.arrayContaining(['File', 'Edit', 'Help']));
    const sheets = window.getByRole('tablist', { name: 'Sheets' }).getByRole('tab');
    const before = await sheets.count();
    const clicked = await app.evaluate(({ Menu }) => {
      const find = (menu: Electron.Menu | null): Electron.MenuItem | undefined => {
        for (const item of menu?.items ?? []) {
          if (item.label === 'New Sheet') return item;
          const inner = find(item.submenu ?? null);
          if (inner) return inner;
        }
        return undefined;
      };
      const item = find(Menu.getApplicationMenu());
      item?.click();
      return Boolean(item);
    });
    expect(clicked, 'New Sheet is in the menu bar').toBe(true);
    await expect(sheets).toHaveCount(before + 1);
  });

  desktop('⌘S writes the workbook to its file on disk and clears the edited mark', async ({ desktop }) => {
    const { app, window, file } = desktop;
    await enter(window, 'H20', 'Saved from the desktop');
    await expect(window).toHaveTitle(/^• /);
    if (process.platform === 'darwin') await expect.poll(() => documentEdited(app)).toBe(true);
    await save(window);
    expect(cellOnDisk(file, 'H20')).toBe('Saved from the desktop');
    if (process.platform === 'darwin') await expect.poll(() => documentEdited(app)).toBe(false);
  });

  desktop('closing a saved workbook closes the window without asking', async ({ desktop }) => {
    const closed = desktop.window.waitForEvent('close');
    await closeWindow(desktop.app);
    await closed;
  });

  desktop(
    'closing with unsaved changes asks, and the page’s answer holds off the forced close',
    async ({ desktop }) => {
      const { app, window, file } = desktop;
      await enter(window, 'H20', 'Not kept');
      await closeWindow(app);
      const ask = window.getByRole('dialog', { name: 'Unsaved changes' });
      await expect(ask).toBeVisible();
      expect(await windowCount(app, PAST_CLOSE_ACK_MS), 'the page acknowledged, so nothing forces it').toBe(
        1,
      );
      await ask.getByRole('button', { name: 'Cancel' }).click();
      await expect(ask).toBeHidden();
      expect(await windowCount(app)).toBe(1);

      await closeWindow(app);
      const closed = window.waitForEvent('close');
      await ask.getByRole('button', { name: 'Don’t Save' }).click();
      await closed;
      expect(cellOnDisk(file, 'H20')).toBe('');
    },
  );

  desktop(
    'a page that never answers the close request is closed after the ack timeout',
    async ({ desktop }) => {
      const { app, window } = desktop;
      await enter(window, 'H20', 'Hung');
      // Hang the page so it can't acknowledge; a headless run has nobody to ask, so it forces the close.
      const hung = window.waitForEvent('console', (m) => m.text() === 'hanging');
      void window
        .evaluate(() => {
          console.log('hanging');
          for (;;);
        })
        .catch(() => undefined);
      await hung;
      await closeWindow(app);
      await expect.poll(() => windowCount(app), { timeout: PAST_CLOSE_ACK_MS * 3 }).toBe(0);
    },
  );

  desktop('quitting with a saved workbook ends the app', async ({ desktop }) => {
    const exited = new Promise((resolve) => desktop.app.process().once('exit', resolve));
    await desktop.app.evaluate(({ app }) => app.quit()).catch(() => undefined);
    await exited;
  });

  desktop(
    'the ribbon tabs sit in the title bar, and drop to a row of their own when it is too narrow',
    async ({ desktop }) => {
      test.skip(process.platform !== 'darwin', 'the ribbon is the title bar only in the Mac window');
      const { app, window } = desktop;
      const tabs = window.getByRole('tablist', { name: 'Ribbon' });
      const search = window.getByRole('textbox', { name: 'Search commands' });
      // The end of the name (or of the save state after it), and the search box.
      const nameEnd = window.locator('.rb-top > :last-child');
      const searchBox = window.locator('.rb-search');
      const resize = (width: number) =>
        app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setSize(w, 820), width);
      const box = async (l: typeof tabs) => (await l.boundingBox())!;

      await resize(1280);
      await expect.poll(async () => (await box(tabs)).y).toBe(0);
      const [t, s, n] = [await box(tabs), await box(searchBox), await box(nameEnd)];
      const before = t.x - (n.x + n.width);
      const after = s.x - (t.x + t.width);
      expect(before).toBeGreaterThan(0);
      expect(Math.abs(before - after)).toBeLessThan(1);
      expect(s.width).toBeGreaterThanOrEqual(280);
      await window.screenshot({ path: test.info().outputPath('wide.png') });

      await resize(800);
      await expect.poll(async () => (await box(tabs)).y).toBe(44);
      const [narrow, narrowSearch] = [await box(tabs), await box(search)];
      expect(narrow.width).toBe(800);
      expect(narrowSearch.y).toBeLessThan(44);
      expect(await tabs.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      await window.screenshot({ path: test.info().outputPath('narrow.png') });
    },
  );
});
