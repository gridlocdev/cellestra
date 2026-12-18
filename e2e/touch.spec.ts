// Phones and iPads (PRD §6.9), and sheet groups on them (§8.20): a finger's long press opens the menus a
// right-click does, targets are 44 pt, fields are 16 px, and on a phone the menus, the group list and
// dialogs open as bottom sheets.
import type { Locator, Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  DATA,
  NOW,
  expect,
  hold,
  isChromium,
  openApp,
  openFile,
  runCommand,
  smallTargets,
  smallText,
  test,
} from './fixtures.ts';

const PHONE = { width: 390, height: 844 };
const IPAD_MINI = { width: 744, height: 1133 };
/** Why a scenario runs only in Chromium: it slides, swipes or pinches, and Playwright drives those only there. */
const CHROMIUM_TOUCH = 'needs a finger that moves, which Playwright drives only in Chromium';

/** Open budget.ods with Sheet1 to Sheet4, then group Sheet2 and Sheet3 as Q1 from Sheet2's held tab. */
async function setUp(page: Page): Promise<void> {
  await openApp(page);
  await openFile(page, 'budget.ods');
  for (let i = 0; i < 3; i++) await runCommand(page, 'New Sheet');
  await hold(page, page.getByRole('tab', { name: 'Sheet2' }));
  await page.getByRole('menuitem', { name: 'Group Sheets…' }).tap();
  const dialog = page.getByRole('dialog', { name: 'Group Sheets' });
  await dialog.getByLabel('Name').fill('Q1');
  await dialog.getByLabel('To').selectOption({ label: 'Sheet3' });
  await dialog.getByRole('button', { name: 'OK' }).tap();
  await expect(dialog).toBeHidden();
}

async function box(target: Locator) {
  const b = await target.boundingBox();
  if (!b) throw new Error('not on screen');
  return b;
}

/** Whether `target` is a bottom sheet: the window's full width, resting on its bottom edge. */
async function expectSheet(page: Page, target: Locator): Promise<void> {
  const b = await box(target);
  const size = page.viewportSize()!;
  expect(b.x).toBe(0);
  expect(b.width).toBe(size.width);
  expect(Math.round(b.y + b.height)).toBe(size.height);
}

// On a phone.
test.describe('Sheet groups', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await setUp(page);
  });

  test('on a phone, a held tab opens its menu as a bottom sheet, and its dialogs dock to the bottom', async ({
    page,
  }) => {
    const tab = page.getByRole('tab', { name: 'Sheet4' });
    expect((await box(tab)).height).toBeGreaterThanOrEqual(44);
    await hold(page, tab);
    const menu = page.getByRole('menu', { name: 'Sheet actions' });
    // The finger that opened it picked nothing as it lifted.
    await expect(menu).toBeVisible();
    await expectSheet(page, menu);
    expect((await box(menu.getByRole('menuitem', { name: 'Rename…' }))).height).toBeGreaterThanOrEqual(44);
    await menu.getByRole('menuitem', { name: 'Tab Colour…' }).tap();
    const dialog = page.getByRole('dialog', { name: 'Tab Colour' });
    await expectSheet(page, dialog);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('on a phone, a held tab moves its sheet past a whole group, and Delete comes last', async ({
    page,
  }) => {
    await hold(page, page.getByRole('tab', { name: 'Sheet4' }));
    const menu = page.getByRole('menu', { name: 'Sheet actions' });
    await expect(menu.getByRole('menuitem').last()).toHaveText('Delete');
    await expect(menu.getByRole('menuitem', { name: 'Move Right' })).toBeDisabled();
    await menu.getByRole('menuitem', { name: 'Move Left' }).tap();
    await expect(menu).toBeHidden();
    await expect(page.getByRole('tab', { name: /^Sheet4$|^Q1,/ })).toHaveText([/^Sheet4$/, /^Q1/]);
  });

  test('on a phone, the group list is a bottom sheet whose held rows move sheets without dragging', async ({
    page,
  }) => {
    const group = page.getByRole('tab', { name: 'Q1, group of 2 sheets' });
    expect((await box(group)).height).toBeGreaterThanOrEqual(44);
    await group.tap();
    const list = page.getByRole('listbox', { name: 'Sheets in Q1' });
    await expectSheet(page, page.locator('.cs-group-list'));
    const row = list.getByRole('option', { name: 'Sheet2' });
    expect((await box(row)).height).toBeGreaterThanOrEqual(44);

    await hold(page, row);
    const menu = page.getByRole('menu', { name: 'Sheet actions' });
    await expectSheet(page, menu);
    await menu.getByRole('menuitem', { name: 'Move Down' }).tap();
    await expect(list.getByRole('option')).toHaveText(['Sheet3', 'Sheet2']);
  });

  test('on a phone, Back closes a held row’s menu, then the group list', async ({ page }) => {
    await page.getByRole('tab', { name: 'Q1, group of 2 sheets' }).tap();
    const list = page.getByRole('listbox', { name: 'Sheets in Q1' });
    await hold(page, list.getByRole('option', { name: 'Sheet2' }));
    const menu = page.getByRole('menu', { name: 'Sheet actions' });
    await expect(menu).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(menu).toBeHidden();
    await expect(list).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(list).toBeHidden();
  });

  test('on a phone, a held group tab opens the group menu', async ({ page }) => {
    await hold(page, page.getByRole('tab', { name: 'Q1, group of 2 sheets' }));
    const menu = page.getByRole('menu', { name: 'Sheet actions' });
    await expect(menu.getByRole('menuitem', { name: 'Edit Group…' })).toBeVisible();
    // A long press doesn't also open the list, as a tap would.
    await expect(page.getByRole('listbox', { name: 'Sheets in Q1' })).toBeHidden();
  });
});

// On an iPad mini, upright.
test.describe('Sheet groups', () => {
  test.use({ viewport: IPAD_MINI, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await setUp(page);
  });

  test('on an iPad, a tap away from a menu or the group list closes it and lands nowhere else', async ({
    page,
  }) => {
    const nameBox = page.getByRole('textbox', { name: 'Cell reference' });
    await hold(page, await cellAt(page, 2, 3));
    await expect(nameBox).toHaveValue('C4');
    const cellMenu = page.getByRole('menu', { name: 'Cell actions' });
    await expect(cellMenu).toBeVisible();
    const away = await cellAt(page, 5, 8);
    await page.touchscreen.tap(away.x, away.y);
    await expect(cellMenu).toBeHidden();
    await expect(nameBox).toHaveValue('C4');

    await hold(page, page.getByRole('tab', { name: 'Sheet4' }));
    const tabMenu = page.getByRole('menu', { name: 'Sheet actions' });
    await expect(tabMenu).toBeVisible();
    await page.touchscreen.tap(away.x, away.y);
    await expect(tabMenu).toBeHidden();
    await expect(nameBox).toHaveValue('C4');

    await page.getByRole('tab', { name: 'Q1, group of 2 sheets' }).tap();
    const list = page.getByRole('listbox', { name: 'Sheets in Q1' });
    await expect(list).toBeVisible();
    await page.touchscreen.tap(away.x, away.y);
    await expect(list).toBeHidden();
    await expect(nameBox).toHaveValue('C4');
  });

  test('on an iPad, menus and the group list open beside their tab, at touch sizes', async ({ page }) => {
    const group = page.getByRole('tab', { name: 'Q1, group of 2 sheets' });
    const tab = await box(group);
    await group.tap();
    const list = await box(page.locator('.cs-group-list'));
    expect(list.width).toBeLessThan(IPAD_MINI.width / 2);
    expect(list.y + list.height).toBeLessThanOrEqual(tab.y);
    const row = page.getByRole('listbox', { name: 'Sheets in Q1' }).getByRole('option', { name: 'Sheet3' });
    expect((await box(row)).height).toBeGreaterThanOrEqual(44);

    await page.keyboard.press('Escape');
    await hold(page, page.getByRole('tab', { name: 'Sheet4' }));
    const menu = await box(page.getByRole('menu', { name: 'Sheet actions' }));
    expect(menu.width).toBeLessThan(IPAD_MINI.width / 2);
    // Above the finger, which held the middle of the tab.
    expect(menu.y + menu.height).toBeLessThanOrEqual(tab.y + tab.height / 2);
  });
});

// On an iPad mini, upright.
test.describe('Phones and iPads', () => {
  test.use({ viewport: IPAD_MINI, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await openApp(page);
  });

  test('on an iPad, the save state shows once, beside the name', async ({ page }) => {
    await expect(page.getByText('Not saved', { exact: true })).toHaveCount(1);
  });

  test('on an iPad mini, Home shows the clipboard as icons so Bold and Alignment fit, and New goes back to Home', async ({
    page,
  }) => {
    const ribbon = page.getByRole('tabpanel');
    const clipboard = ribbon.getByRole('group', { name: 'Clipboard' });
    await expect(clipboard.getByRole('button', { name: /^Paste/ })).toBeVisible();
    await expect(clipboard).not.toContainText('Paste');
    // Without scrolling the ribbon, Bold and the whole Alignment group are on screen.
    for (const target of [
      ribbon.getByRole('button', { name: /^Bold/ }),
      ribbon.getByRole('group', { name: 'Alignment' }),
    ]) {
      const b = await box(target);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(IPAD_MINI.width);
    }
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/ipad-ribbon.png` });
    // The File tab's New leaves File for Home, where the new workbook's tools are.
    await page.getByRole('tab', { name: 'File', exact: true }).tap();
    await ribbon.getByRole('button', { name: /^New/ }).tap();
    await expect(page.getByRole('tab', { name: 'Home', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  test('on an iPad, every ribbon control is a finger high, in one row that scrolls sideways', async ({
    page,
  }) => {
    for (const tab of ['Home', 'Insert', 'Formulas', 'Data', 'Review', 'View']) {
      await page.getByRole('tab', { name: tab, exact: true }).tap();
      const small = await page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            '.rb button, .rb input, .rb select, .cs-formula-bar input',
          ),
        ]
          .filter((el) => el.offsetParent)
          .map((el) => ({
            name: el.getAttribute('aria-label') ?? el.textContent!.trim(),
            r: el.getBoundingClientRect(),
          }))
          .filter(({ r }) => r.height < 44 || r.width < 44)
          .map(({ name, r }) => `${name} ${Math.round(r.width)}×${Math.round(r.height)}`),
      );
      expect(small, tab).toEqual([]);
    }
    const body = page.locator('.rb-body');
    expect(await body.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  });

  test('on an iPad, a held cell opens its menu beside the finger, and the ribbon stays', async ({ page }) => {
    await expect(page.getByRole('tablist', { name: 'Ribbon' })).toBeVisible();
    const at = await cellAt(page, 2, 3);
    await hold(page, at);
    const menu = await box(page.getByRole('menu', { name: 'Cell actions' }));
    expect(menu.width).toBeLessThan(IPAD_MINI.width / 2);
    expect(Math.abs(menu.x - at.x)).toBeLessThan(8);
  });

  test('on an iPad, text is big enough to read at arm’s length, on the screen and every kind of menu', async ({
    page,
  }) => {
    await openFile(page, 'budget.ods');
    await expectReadableText(page, false);
  });

  test('on an iPad, the ribbon, sheet tabs and grid use iPadOS sizes, and the zoom still reads 100%', async ({
    page,
  }) => {
    const size = (target: Locator) => target.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(await size(page.getByRole('tab', { name: 'Home', exact: true }))).toBeGreaterThanOrEqual(17);
    expect(await size(page.locator('.rb-grp-label').first())).toBeGreaterThanOrEqual(13);
    expect(await size(page.getByRole('tab', { name: 'Sheet1' }))).toBeGreaterThanOrEqual(17);
    const icon = await box(page.getByRole('button', { name: /^Cut/ }).locator('svg').first());
    expect(Math.round(icon.width)).toBeGreaterThanOrEqual(22);
    // Cells draw a quarter bigger than on a phone, but the zoom the user sees and the file keeps is unchanged.
    const d7 = await cellAt(page, 3, 6);
    await page.touchscreen.tap(d7.x, d7.y);
    await expect(page.getByRole('textbox', { name: 'Cell reference' })).toHaveValue('D7');
    await expect(page.locator('.cs-footer')).toContainText('100%');
  });

  test('on an iPad with a split or floating keyboard, the formula keys sit under the formula bar', async ({
    page,
  }) => {
    const editor = page.locator('.cs-grid-editor');
    const strip = page.getByRole('toolbar', { name: 'Formula Keys' });
    const c5 = await cellAt(page, 2, 4);
    await page.touchscreen.tap(c5.x, c5.y);
    await page.keyboard.type('=SUM');
    // No keyboard shrinks the page, as with a split, floating or hardware one.
    await expect(strip).toBeVisible();
    const bar = await box(page.locator('.cs-formula-bar'));
    expect(Math.round((await box(strip)).y)).toBe(Math.round(bar.y + bar.height));
    await strip.getByRole('button', { name: 'Open Bracket', exact: true }).tap();
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('=SUM(');

    // A docked keyboard sliding up after all takes them back down onto it.
    const keyboard = await fakeKeyboard(page);
    await keyboard(300);
    await expect(strip).not.toHaveClass(/\btop\b/);
    const b = await box(strip);
    expect(Math.round(b.y + b.height)).toBe(IPAD_MINI.height - 300);

    await keyboard(0);
    await page.keyboard.type('A1)');
    await page.getByRole('button', { name: 'Enter', exact: true }).tap();
    await expect(editor).toBeHidden();
    await expect(strip).toBeHidden();
  });

  test('with no docked keyboard, the formula keys coming in under the formula bar leave the rows where they were', async ({
    page,
  }) => {
    const editor = page.locator('.cs-grid-editor');
    const strip = page.getByRole('toolbar', { name: 'Formula Keys' });
    const c10 = await cellAt(page, 2, 9);
    await page.touchscreen.tap(c10.x, c10.y);
    await page.keyboard.type('=');
    await expect(editor).toBeFocused();
    const before = (await box(editor)).y;
    await expect(strip).toBeVisible();
    await expect.poll(async () => Math.round((await box(strip)).height)).toBeGreaterThan(40);
    expect(Math.abs((await box(editor)).y - before)).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: 'Enter', exact: true }).tap();
    await expect(editor).toBeHidden();
    // The keys going away scroll the grid back, so the first row isn't left hidden under the formula bar.
    await expect(strip).toBeHidden();
    await expect.poll(() => page.locator('.cs-grid-scroller').evaluate((el) => el.scrollTop)).toBe(0);
  });

  test('with a hardware keyboard on an iPad, a cell low on the screen stays clear of its shortcut bar', async ({
    page,
  }) => {
    const keyboard = await fakeKeyboard(page);
    const editor = page.locator('.cs-grid-editor');
    const strip = page.getByRole('toolbar', { name: 'Formula Keys' });
    // The lowest row the grid shows in full.
    const main = await box(page.getByRole('main'));
    const row = Math.floor((main.height - 22) / rowHeight(page)) - 1;
    const low = await cellAt(page, 2, row);
    await page.touchscreen.tap(low.x, low.y);
    await expect(page.getByRole('textbox', { name: 'Cell reference' })).toHaveValue(`C${row + 1}`);
    await page.keyboard.type('=');
    // The bar iOS shows over a hardware keyboard covers too little to count as the keyboard.
    await keyboard(60);
    await expect(strip).toHaveClass(/\btop\b/);
    await expect
      .poll(async () => {
        const b = await box(editor);
        return b.y + b.height;
      })
      .toBeLessThanOrEqual(IPAD_MINI.height - 60);
    await expect(editor).toHaveValue('=');
  });
});

/**
 * Open each kind of layer in turn (the ⌘K menu, a held cell's and a held tab's menus, the ribbon's or the File
 * menu, a filter popover and a dialog) and expect no text under the touch-screen floors on any of them, nor on
 * the main screen (PRD §6.9).
 */
async function expectReadableText(page: Page, phone: boolean): Promise<void> {
  const check = async (what: string, layer: Locator, close = () => page.keyboard.press('Escape')) => {
    await expect(layer).toBeVisible();
    expect(await smallText(page), what).toEqual([]);
    // A popover listens for a tap away a moment after it shows, sooner than a finger could tap.
    await expect(async () => {
      await close();
      await expect(layer).toBeHidden({ timeout: 500 });
    }).toPass();
  };
  const tapAway = async () => {
    // The formula bar's fx label, which no menu, sheet or popover covers.
    const fx = await box(page.locator('.cs-fx'));
    await page.touchscreen.tap(fx.x + fx.width / 2, fx.y + fx.height / 2);
  };
  expect(await smallText(page), 'main screen').toEqual([]);

  await page.keyboard.press('ControlOrMeta+KeyK');
  const commands = page.getByRole('dialog', { name: 'Command menu' });
  await expect(commands.getByRole('combobox')).toBeFocused();
  await page.keyboard.type('Bo');
  await check('command menu', commands);

  await hold(page, await cellAt(page, 1, 2));
  await check('cell menu', page.getByRole('menu', { name: 'Cell actions' }));
  await hold(page, page.getByRole('tab', { name: 'Sheet1' }));
  await check('tab menu', page.getByRole('menu', { name: 'Sheet actions' }), tapAway);

  if (phone) {
    await page.getByRole('button', { name: /^budget\.ods.*: File$/ }).tap();
    await check('File menu', page.getByRole('menu', { name: 'File' }));
  } else {
    await page.getByRole('button', { name: 'Borders' }).tap();
    await check('ribbon menu', page.getByRole('menu', { name: 'Borders' }));
  }

  await runCommand(page, 'AutoFilter');
  const arrow = await cellAt(page, 0, 0);
  const main = await box(page.getByRole('main'));
  await page.touchscreen.tap(main.x + 46 + columnWidth(page) - 10, arrow.y);
  const filter = page.locator('.cs-filter-popup');
  await expect(filter).toBeVisible();
  // Its text grows on a touch screen, and so does its width, which stays on screen.
  const pop = await box(filter);
  expect(pop.x + pop.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await check('filter popover', filter, tapAway);

  await runCommand(page, 'Format Cells…');
  await check('dialog', page.getByRole('dialog', { name: 'Format Cells' }));
}

/** Stand in for the on-screen keyboard, which Chromium lacks: shrink the visual viewport as a phone does. */
async function fakeKeyboard(page: Page): Promise<(px: number) => Promise<void>> {
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    let covered = 0;
    Object.defineProperty(viewport, 'height', { get: () => innerHeight - covered });
    Object.defineProperty(viewport, 'pageTop', { get: () => 0 });
    Object.assign(window, {
      keyboard: (px: number) => {
        covered = px;
        viewport.dispatchEvent(new Event('resize'));
      },
    });
  });
  return (px) => page.evaluate((h) => (window as unknown as { keyboard(px: number): void }).keyboard(h), px);
}

/** The middle of a cell on screen at the default zoom: `column` and `row` count from 0. */
async function cellAt(page: Page, column: number, row: number): Promise<{ x: number; y: number }> {
  const main = await box(page.getByRole('main'));
  return {
    x: main.x + 46 + columnWidth(page) * (column + 0.5),
    y: main.y + 22 + rowHeight(page) * (row + 0.5),
  };
}

/** An iPad draws the grid a quarter bigger than a phone does (PRD §6.9); the headers stay their size. */
function gridScale(page: Page): number {
  const { width, height } = page.viewportSize()!;
  return width > 600 && height > 500 ? 1.25 : 1;
}

/** A default column's width on screen at the default zoom. */
function columnWidth(page: Page): number {
  return 82.5 * gridScale(page);
}

/** A default row's height on screen at the default zoom. */
function rowHeight(page: Page): number {
  return 26 * gridScale(page);
}

/** The bottom-right corner of a cell on screen at the default zoom, where its touch handle sits. */
async function cornerOf(page: Page, column: number, row: number): Promise<{ x: number; y: number }> {
  const c = await cellAt(page, column, row);
  return { x: c.x + columnWidth(page) / 2, y: c.y + rowHeight(page) / 2 };
}

/** Drag one finger from `from` to `to` in small steps, as a hand does. */
async function slide(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let i = 1; i <= 8; i++) {
    const at = { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** Slide a finger up the grid from `from` by `by` px, scrolling it down as a phone does. */
async function swipeUp(page: Page, from: { x: number; y: number }, by: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.synthesizeScrollGesture', {
    x: from.x,
    y: from.y,
    yDistance: -by,
    gestureSourceType: 'touch',
    speed: 2000,
  });
  await cdp.detach();
}

test.describe('Phones and iPads', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await openApp(page);
    await openFile(page, 'budget.ods');
  });

  test('on a touch screen, a tap ticks and unticks a Format Cells checkbox', async ({ page }) => {
    await runCommand(page, 'Format Cells…');
    const dialog = page.getByRole('dialog', { name: 'Format Cells' });
    const bold = dialog.getByRole('checkbox', { name: 'Bold' });
    await bold.tap();
    await expect(bold).toBeChecked();
    // Its words tick it too.
    await dialog.getByText('Italic', { exact: true }).tap();
    await expect(dialog.getByRole('checkbox', { name: 'Italic' })).toBeChecked();
    await bold.tap();
    await expect(bold).not.toBeChecked();
  });

  test('on a touch screen, two fingers spread on the grid zoom the sheet, not the page', async ({ page }) => {
    test.skip(!isChromium(page), CHROMIUM_TOUCH);
    const zoom = page.getByTitle('Zoom');
    await expect(zoom).toHaveText('100%');
    const mid = await cellAt(page, 1, 4);
    const cdp = await page.context().newCDPSession(page);
    const fingers = (spread: number) => [
      { x: mid.x - spread, y: mid.y, id: 0 },
      { x: mid.x + spread, y: mid.y, id: 1 },
    ];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(20) });
    for (const spread of [30, 40, 50, 60])
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(spread) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await expect(zoom).toHaveText('300%');
    expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
    // Neither finger tapped a cell or held one for its menu.
    await expect(page.getByRole('textbox', { name: 'Cell reference' })).toHaveValue('A1');
    await expect(page.getByRole('menu')).toBeHidden();
    // The cell between the fingers stayed under them.
    await page.touchscreen.tap(mid.x, mid.y);
    await expect(page.getByRole('textbox', { name: 'Cell reference' })).toHaveValue('B5');
  });

  test("Safari's gesture events zoom once: the grid's own touches already did, elsewhere they zoom", async ({
    page,
  }) => {
    const zoom = page.getByTitle('Zoom');
    await expect(zoom).toHaveText('100%');
    const gesture = (target: Locator, scale: number) =>
      target.evaluate((el, scale) => {
        for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
          const e = new Event(type, { bubbles: true, cancelable: true });
          Object.defineProperty(e, 'scale', { value: type === 'gesturestart' ? 1 : scale });
          el.dispatchEvent(e);
        }
      }, scale);
    await gesture(page.locator('.cs-grid-scroller'), 2);
    await expect(zoom).toHaveText('100%');
    await gesture(page.getByRole('toolbar', { name: 'Commands' }), 2);
    await expect(zoom).toHaveText('200%');
  });

  test('text follows the reader’s text size, and touch fields stay at least 16 px', async ({ page }) => {
    const fontSize = (target: Locator) => target.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    const field = page.getByRole('textbox', { name: 'Cell reference' });
    const tab = page.getByRole('tab').first();
    const before = await fontSize(tab);
    await page.evaluate(() => (document.documentElement.style.fontSize = '20px'));
    expect(await fontSize(tab)).toBeCloseTo(before * 1.25, 1);
    expect(await fontSize(field)).toBe(20);
    await page.evaluate(() => (document.documentElement.style.fontSize = '12px'));
    expect(await fontSize(field)).toBe(16);
  });

  test('on a touch screen fields are 16 px, and no shortcut hints show', async ({ page }) => {
    const fontSize = (target: Locator) => target.evaluate((el) => getComputedStyle(el).fontSize);
    expect(await fontSize(page.getByRole('textbox', { name: 'Cell reference' }))).toBe('16px');
    await runCommand(page, 'Find…');
    const field = page.getByRole('dialog').getByRole('textbox').first();
    expect(await fontSize(field)).toBe('16px');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+KeyK');
    const palette = page.locator('.cs-palette');
    await palette.getByRole('combobox').fill('Bold');
    await expect(palette.getByRole('option', { name: /Bold/ }).first()).toBeVisible();
    await expect(palette.locator('.cs-kbd').first()).toBeHidden();
  });

  test('on a phone, a header names the workbook and opens the File sheet; the ribbon steps aside', async ({
    page,
  }) => {
    await expect(page.getByRole('tablist', { name: 'Ribbon' })).toHaveCount(0);
    const title = page.getByRole('button', { name: /^budget\.ods.*: File$/ });
    expect((await box(title)).height).toBeGreaterThanOrEqual(44);
    await title.tap();
    const sheet = page.getByRole('menu', { name: 'File' });
    await expectSheet(page, sheet);
    for (const name of ['New', 'Open…', 'Save', 'Settings…'])
      await expect(sheet.getByRole('menuitem', { name, exact: true })).toBeVisible();
    // Escape closes it, and so does a tap outside, which doesn't also select a cell.
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(title).toBeFocused();
    await title.tap();
    await expectSheet(page, sheet);
    // Above the sheet, which reaches up past the middle of the screen.
    const top = (await box(sheet)).y;
    await page.touchscreen.tap(300, top / 2);
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Cell reference' })).toHaveValue('A1');
    await title.tap();
    await sheet.getByRole('menuitem', { name: 'Settings…' }).tap();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('dialog', { name: /Settings/ })).toBeVisible();
  });

  test('on a phone, a tap on the cells or beside the File sheet leaves no click waiting to swallow the next tap', async ({
    page,
  }) => {
    // iOS holds back the click of a tap that redraws the page, and the held click eats the next tap
    // elsewhere. Both act as the finger lifts, so they cancel the rest of the tap.
    const lifts = () => page.evaluate(() => (window as unknown as { lifts: boolean[] }).lifts.splice(0));
    await page.evaluate(() => {
      const w = window as unknown as { lifts: boolean[]; watch: (el: Element) => void };
      w.lifts = [];
      w.watch = (el) =>
        el.addEventListener('touchend', (e) => queueMicrotask(() => w.lifts.push(e.defaultPrevented)));
      w.watch(document.querySelector('.cs-grid-scroller')!);
    });
    const c3 = await cellAt(page, 2, 2);
    await page.touchscreen.tap(c3.x, c3.y);
    await expect(page.getByRole('textbox', { name: 'Cell reference' })).toHaveValue('C3');
    expect(await lifts()).toEqual([true]);
    const title = page.getByRole('button', { name: /^budget\.ods.*: File$/ });
    await title.tap();
    const sheet = page.getByRole('menu', { name: 'File' });
    await expect(sheet).toBeVisible();
    await page
      .locator('.cs-scrim')
      .evaluate((el) => (window as unknown as { watch: (el: Element) => void }).watch(el));
    await page.touchscreen.tap(300, (await box(sheet)).y / 2);
    await expect(sheet).toBeHidden();
    expect(await lifts()).toEqual([true]);
    await expect(page.getByRole('textbox', { name: 'Cell reference' })).toHaveValue('C3');
  });

  test('on a phone, Rename… in the File sheet renames the workbook in a dialog', async ({ page }) => {
    await page.getByRole('button', { name: /^budget\.ods.*: File$/ }).tap();
    await page.getByRole('menu', { name: 'File' }).getByRole('menuitem', { name: 'Rename…' }).tap();
    const dialog = page.getByRole('dialog', { name: 'Rename Workbook' });
    const name = dialog.getByRole('textbox', { name: 'Name' });
    await expect(name).toHaveValue('budget');
    expect((await box(name)).height).toBeGreaterThanOrEqual(16);
    await name.fill('Phone budget');
    await dialog.getByRole('button', { name: 'OK' }).tap();
    await expect(page.getByRole('button', { name: /^Phone budget\.ods.*: File$/ })).toBeVisible();
    expect(existsSync(path.join(DATA, 'Phone budget.ods'))).toBe(true);
  });

  test('on a phone, the bottom toolbar formats the selection and ⋯ opens every command', async ({ page }) => {
    const bar = page.getByRole('toolbar', { name: 'Commands' });
    const barBox = await box(bar);
    const tabs = await box(page.getByRole('tab', { name: 'Sheet1' }));
    expect(barBox.y + barBox.height).toBeLessThanOrEqual(tabs.y + 1);
    const bold = bar.getByRole('button', { name: 'Bold' });
    expect((await box(bold)).height).toBeGreaterThanOrEqual(44);
    await expect(bold).toHaveAttribute('aria-pressed', 'false');
    await bold.tap();
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    await bar.getByRole('button', { name: 'Undo' }).tap();
    await expect(bold).toHaveAttribute('aria-pressed', 'false');
    // The row scrolls sideways to reach the rest.
    const last = bar.getByRole('button', { name: 'Format Cells…' });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await bar.getByRole('button', { name: 'All Commands' }).tap();
    await expect(page.getByRole('dialog', { name: 'Command menu' })).toBeVisible();
  });

  test('on a phone, a tap selects on lift, a drag scrolls without selecting, and a double tap edits', async ({
    page,
  }) => {
    test.skip(!isChromium(page), CHROMIUM_TOUCH);
    const nameBox = page.getByRole('textbox', { name: 'Cell reference' });
    const b3 = await cellAt(page, 1, 2);
    await page.touchscreen.tap(b3.x, b3.y);
    await expect(nameBox).toHaveValue('B3');

    const scroller = page.locator('.cs-grid-scroller');
    await swipeUp(page, await cellAt(page, 2, 10), 300);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(nameBox).toHaveValue('B3');

    await scroller.evaluate((el) => (el.scrollTop = 0));
    await page.touchscreen.tap(b3.x, b3.y);
    await page.touchscreen.tap(b3.x + 6, b3.y + 4);
    await expect(page.locator('.cs-grid-editor')).toBeFocused();
    await expect(nameBox).toHaveValue('B3');
  });

  test('on a phone, the Name Box shows a whole column as B:B, which Go To takes back, and ends a long name in …', async ({
    page,
  }) => {
    const nameBox = page.getByRole('textbox', { name: 'Cell reference' });
    const main = await box(page.getByRole('main'));
    await page.touchscreen.tap(main.x + 46 + columnWidth(page) * 1.5, main.y + 11);
    await expect(nameBox).toHaveValue('B:B');
    await nameBox.tap();
    await nameBox.fill('2:3');
    await page.keyboard.press('Enter');
    await expect(nameBox).toHaveValue('2:3');
    expect(await nameBox.evaluate((el) => getComputedStyle(el).textOverflow)).toBe('ellipsis');
  });

  test('on a phone, menus end with what removes, the command field sits by the thumb, and Settings speaks touch', async ({
    page,
  }) => {
    // What removes or clears is last in a held cell's and a held header's menu.
    await hold(page, await cellAt(page, 1, 2));
    const cellMenu = page.getByRole('menu', { name: 'Cell actions' });
    await expect(cellMenu.getByRole('menuitem').last()).toHaveText(/Clear All/);
    await page.keyboard.press('Escape');
    await expect(cellMenu).toBeHidden();

    // The command menu's field is at the foot of its sheet, under the commands, and names no computer.
    await page.keyboard.press('ControlOrMeta+KeyK');
    const commands = page.getByRole('dialog', { name: 'Command menu' });
    const field = commands.getByRole('combobox');
    await expect(field).toBeFocused();
    await page.keyboard.type('Open from');
    await expect(commands.getByRole('option', { name: /Open from This Device/ })).toBeVisible();
    await expect(commands).not.toContainText('This Computer');
    const list = await box(commands.getByRole('listbox'));
    const f = await box(field);
    expect(f.y).toBeGreaterThanOrEqual(list.y + list.height - 1);
    expect(f.y + f.height).toBeGreaterThan(PHONE.height - 120);
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/command-menu.png` });
    await page.keyboard.press('Escape');

    // Settings offers no layout a phone ignores, and no key to press.
    await runCommand(page, 'Settings…');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect(settings.getByRole('combobox', { name: 'App appearance' })).toBeVisible();
    await expect(settings.getByRole('combobox', { name: 'Layout' })).toHaveCount(0);
    await expect(settings).not.toContainText('⌘');
    await page.keyboard.press('Escape');

    // Replace All is quiet, set apart from Find Next, and waits for something to replace.
    await runCommand(page, 'Find and Replace…');
    const find = page.getByRole('dialog', { name: 'Find and Replace' });
    const replaceAll = find.getByRole('button', { name: 'Replace All' });
    await expect(replaceAll).toBeDisabled();
    await expect(replaceAll).toHaveClass(/\bquiet\b/);
    await page.keyboard.type('Rent');
    await expect(replaceAll).toBeEnabled();
  });

  test('on a phone, ✓ in the formula bar finishes typing in a text box and keeps the box selected', async ({
    page,
  }) => {
    await runCommand(page, 'Text Box');
    const text = page.getByRole('textbox', { name: 'Text box text' });
    await expect(text).toBeFocused();
    await page.keyboard.type('Note');
    const done = page.getByRole('button', { name: 'Done', exact: true });
    expect((await box(done)).width).toBeGreaterThanOrEqual(44);
    await done.tap();
    await expect(text).toBeHidden();
    await expect(done).toBeHidden();
    await expect(page.locator('.cs-object[data-object="Text Box 1"]')).toHaveClass(/cs-object-selected/);
    await expect(page.locator('.cs-object[data-object="Text Box 1"]')).toContainText('Note');
  });

  test('on a touch screen, a tap on the sheet tab already showing opens its menu', async ({ page }) => {
    const tab = page.getByRole('tab', { name: 'Sheet1' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await tab.tap();
    const menu = page.getByRole('menu', { name: 'Sheet actions' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Rename/ })).toBeVisible();
  });

  test('on a touch screen, ✕ and ✓ end an edit in the cell or the bar, leaving the same cell active', async ({
    page,
  }) => {
    const nameBox = page.getByRole('textbox', { name: 'Cell reference' });
    const contents = page.getByRole('textbox', { name: 'Cell contents' });
    const editor = page.locator('.cs-grid-editor');
    const cancel = page.getByRole('button', { name: 'Cancel Edit' });
    const enter = page.getByRole('button', { name: 'Enter', exact: true });
    await expect(cancel).toBeHidden();
    const c5 = await cellAt(page, 2, 4);
    await page.touchscreen.tap(c5.x, c5.y);
    await expect(nameBox).toHaveValue('C5');
    const before = await contents.inputValue();

    // In the cell's own editor: ✕ puts the cell back, ✓ keeps what was typed.
    await page.keyboard.type('41');
    await expect(editor).toBeFocused();
    expect((await box(cancel)).width).toBeGreaterThanOrEqual(44);
    await cancel.tap();
    await expect(editor).toBeHidden();
    await expect(contents).toHaveValue(before);
    await expect(cancel).toBeHidden();
    await page.keyboard.type('42');
    await enter.tap();
    await expect(editor).toBeHidden();
    await expect(nameBox).toHaveValue('C5');
    await expect(contents).toHaveValue('42');

    // In the bar: the same two buttons.
    await contents.tap();
    await contents.fill('43');
    await cancel.tap();
    await expect(contents).toHaveValue('42');
    await contents.tap();
    await contents.fill('44');
    await enter.tap();
    await expect(contents).not.toBeFocused();
    await expect(nameBox).toHaveValue('C5');
    await expect(contents).toHaveValue('44');
    await expect(cancel).toBeHidden();
  });

  test('on a phone, ✓ on a formula that can’t be read keeps the edit open, says what’s missing, and the notice clears the keys', async ({
    page,
  }) => {
    const editor = page.locator('.cs-grid-editor');
    const contents = page.getByRole('textbox', { name: 'Cell contents' });
    const enter = page.getByRole('button', { name: 'Enter', exact: true });
    const notice = page.locator('.cs-toast');
    const overlaps = async (a: Locator, b: Locator) => {
      const [p, q] = [await box(a), await box(b)];
      return p.y < q.y + q.height && q.y < p.y + p.height && p.x < q.x + q.width && q.x < p.x + p.width;
    };
    const keyboard = await fakeKeyboard(page);
    // With no keyboard (a hardware one), then with one docked.
    for (const [row, covered] of [
      [4, 0],
      [5, 300],
    ] as const) {
      const cell = await cellAt(page, 2, row);
      await page.touchscreen.tap(cell.x, cell.y);
      await expect(page.getByRole('textbox', { name: 'Cell reference' })).toHaveValue(`C${row + 1}`);
      await keyboard(covered);
      await page.keyboard.type('=1+*2');
      await enter.tap();
      await expect(editor).toBeFocused();
      await expect(editor).toHaveValue('=1+*2');
      // The caret waits where the value is missing, before the '*'.
      expect(await editor.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(3);
      await expect(page.getByRole('alert')).toContainText("A value is missing before '*'.");
      await expect(page.getByRole('alert')).not.toContainText(/Unexpected|star/);
      await expect(notice).toBeVisible();
      if (process.env.LOOK)
        await page.screenshot({ path: `${process.env.LOOK}/formula-trouble-${covered}.png` });
      for (const chrome of [
        page.locator('.cs-phone-toolbar'),
        page.locator('.cs-formula-keys'),
        enter,
        editor,
      ])
        if (await chrome.isVisible()) expect(await overlaps(notice, chrome)).toBe(false);
      // Fixed, it goes in.
      await page.keyboard.press('Delete');
      await enter.tap();
      await expect(editor).toBeHidden();
      await expect(contents).toHaveValue('=1+2');
      await keyboard(0);
    }
  });

  test('on a phone, function names come in finger-sized rows that stay on screen, and a tap inserts one', async ({
    page,
  }) => {
    const editor = page.locator('.cs-grid-editor');
    const list = page.getByRole('listbox', { name: 'Functions' });
    const assist = page.locator('.cs-grid-assist');
    // Column D, the last that shows, where the names would spill off the right edge.
    const d6 = await cellAt(page, 3, 5);
    await page.touchscreen.tap(d6.x, d6.y);
    await page.keyboard.type('=SU');
    await expect(list).toBeVisible();
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/suggest.png` });
    const shown = await box(assist);
    expect(shown.x).toBeGreaterThanOrEqual(0);
    expect(shown.x + shown.width).toBeLessThanOrEqual(PHONE.width);
    expect(shown.y + shown.height).toBeLessThanOrEqual(PHONE.height);
    expect((await box(list.getByRole('option').first())).height).toBeGreaterThanOrEqual(44);
    await expect(assist).toContainText('Tap a name to insert it');
    await expect(assist).not.toContainText('Tab to insert');
    await list.getByRole('option', { name: 'SUM', exact: true }).tap();
    await expect(editor).toHaveValue('=SUM(');
    await expect(editor).toBeFocused();
  });

  test('on a touch screen, formula keys above the keyboard type into the cell and move the caret', async ({
    page,
  }) => {
    const keyboard = await fakeKeyboard(page);
    const editor = page.locator('.cs-grid-editor');
    const strip = page.getByRole('toolbar', { name: 'Formula Keys' });
    const press = (name: string) => strip.getByRole('button', { name, exact: true }).tap();
    const c5 = await cellAt(page, 2, 4);
    await page.touchscreen.tap(c5.x, c5.y);
    await keyboard(300);
    // Only while a cell is typed into.
    await expect(strip).toBeHidden();
    await page.keyboard.type('=SUM');
    await expect(strip).toBeVisible();
    await expect(page.locator('.cs-phone-toolbar')).toBeHidden();
    expect((await box(strip.getByRole('button', { name: 'Colon' }))).height).toBeGreaterThanOrEqual(44);
    await press('Open Bracket');
    await page.keyboard.type('A1');
    await press('Colon');
    await page.keyboard.type('A3');
    await press('Close Bracket');
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('=SUM(A1:A3)');
    // The caret keys stay in reach at the end of the strip.
    await press('Caret Left');
    await press('Caret Left');
    expect(await editor.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(9);
    await press('Caret Right');
    expect(await editor.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(10);
    await page.getByRole('button', { name: 'Enter', exact: true }).tap();
    await expect(editor).toBeHidden();
    await expect(strip).toBeHidden();

    // The formula bar gets them too.
    const contents = page.getByRole('textbox', { name: 'Cell contents' });
    await contents.tap();
    await contents.fill('2');
    await press('Times');
    await expect(contents).toBeFocused();
    await expect(contents).toHaveValue('2*');
  });

  test('on a phone, a chart’s panel takes the lower half with the chart above it, and Done puts it away', async ({
    page,
  }) => {
    await runCommand(page, 'Chart');
    const panel = page.getByRole('complementary', { name: 'Chart data' });
    await expect(panel).toBeVisible();
    const sheet = await box(panel);
    expect(sheet.width).toBeGreaterThan(PHONE.width - 20);
    const chart = page.locator('.cs-object-selected');
    const main = await box(page.getByRole('main'));
    await expect
      .poll(async () => {
        const c = await box(chart);
        return c.y >= main.y - 1 && c.y + c.height <= sheet.y + 1;
      })
      .toBe(true);
    const done = page.getByRole('button', { name: 'Done' });
    expect((await box(done)).height).toBeGreaterThanOrEqual(44);
    await done.tap();
    await expect(panel).toBeHidden();
    // The chart stays selected, and Chart Data brings its panel back.
    await expect(chart).toBeVisible();
    await runCommand(page, 'Chart Data');
    await expect(panel).toBeVisible();

    // On its side the panel stands at the grid's right, the chart beside it.
    await page.setViewportSize({ width: PHONE.height, height: PHONE.width });
    await expect.poll(async () => (await box(panel)).x).toBeGreaterThan(PHONE.height / 2);
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/side-chart.png` });
  });

  test('on a touch screen, a finger drags the selection’s corner handles, the fill square and a column’s border', async ({
    page,
  }) => {
    test.skip(!isChromium(page), CHROMIUM_TOUCH);
    const nameBox = page.getByRole('textbox', { name: 'Cell reference' });
    const contents = page.getByRole('textbox', { name: 'Cell contents' });
    const scroller = page.locator('.cs-grid-scroller');
    const b8 = await cellAt(page, 1, 7);
    await page.touchscreen.tap(b8.x, b8.y);
    await expect(nameBox).toHaveValue('B8');

    // The bottom-right handle grows the range, without scrolling the grid.
    await slide(page, await cornerOf(page, 1, 7), await cornerOf(page, 2, 9));
    await expect(nameBox).toHaveValue('B8:C10');
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0);
    // The top-left one moves the other corner.
    const b8Box = await cellAt(page, 1, 7);
    await slide(page, { x: b8Box.x - 41, y: b8Box.y - 13 }, { x: b8Box.x - 41, y: b8Box.y + 13 });
    await expect(nameBox).toHaveValue('B9:C10');

    // The fill square, out past the corner, copies a cell down.
    const a12 = await cellAt(page, 0, 11);
    await page.touchscreen.tap(a12.x, a12.y);
    await page.keyboard.type('7');
    await page.getByRole('button', { name: 'Enter', exact: true }).tap();
    await expect(nameBox).toHaveValue('A12');
    const corner = await cornerOf(page, 0, 11);
    await slide(
      page,
      { x: corner.x + 22, y: corner.y + 22 },
      { x: corner.x + 22, y: corner.y + 22 + 2 * rowHeight(page) },
    );
    const a14 = await cellAt(page, 0, 13);
    await page.touchscreen.tap(a14.x, a14.y);
    await expect(nameBox).toHaveValue('A14');
    await expect(contents).toHaveValue('7');

    // Column B's border in the header widens it: what was C1's middle is now in B.
    const main = await box(page.getByRole('main'));
    const border = { x: main.x + 46 + columnWidth(page) * 2, y: main.y + 11 };
    await slide(page, border, { x: border.x + 60, y: border.y });
    const c1 = await cellAt(page, 2, 0);
    await page.touchscreen.tap(c1.x, c1.y);
    await expect(nameBox).toHaveValue('B1');
  });

  test('on a touch screen, a tap, a quick entry and a tap on the same cell is not a double tap', async ({
    page,
  }) => {
    const nameBox = page.getByRole('textbox', { name: 'Cell reference' });
    const c12 = await cellAt(page, 2, 11);
    const enter = page.getByRole('button', { name: 'Enter', exact: true });
    await page.touchscreen.tap(c12.x, c12.y);
    await page.keyboard.type('J');
    await enter.tap();
    await page.touchscreen.tap(c12.x, c12.y);
    await expect(nameBox).toHaveValue('C12');
    await expect(page.locator('.cs-grid-editor')).toBeHidden();
  });

  test('on a touch screen, the fill square dragged by a finger continues a series', async ({ page }) => {
    test.skip(!isChromium(page), CHROMIUM_TOUCH);
    const nameBox = page.getByRole('textbox', { name: 'Cell reference' });
    const contents = page.getByRole('textbox', { name: 'Cell contents' });
    const c12 = await cellAt(page, 2, 11);
    await page.touchscreen.tap(c12.x, c12.y);
    await page.keyboard.type('Jan');
    await page.getByRole('button', { name: 'Enter', exact: true }).tap();
    await page.touchscreen.tap(c12.x, c12.y);
    await expect(nameBox).toHaveValue('C12');
    const corner = await cornerOf(page, 2, 11);
    await slide(
      page,
      { x: corner.x + 22, y: corner.y + 22 },
      { x: corner.x + 22, y: corner.y + 22 + 2 * rowHeight(page) },
    );
    const c14 = await cellAt(page, 2, 13);
    await page.touchscreen.tap(c14.x, c14.y);
    await expect(nameBox).toHaveValue('C14');
    await expect(contents).toHaveValue('Mar');
  });

  test('on a phone, a held cell offers Comment…, whose sheet has finger-sized controls and a 16 px box', async ({
    page,
  }) => {
    await hold(page, await cellAt(page, 1, 14));
    const menu = page.getByRole('menu');
    await expectSheet(page, menu);
    await menu.getByRole('menuitem', { name: 'Comment…' }).tap();
    const dialog = page.getByRole('dialog', { name: 'New Comment' });
    await expectSheet(page, dialog);
    expect(await smallTargets(dialog)).toEqual([]);
    expect(await dialog.getByRole('textbox').evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px');
    await dialog.getByRole('textbox').fill('Ask Ann');
    await dialog.getByRole('button', { name: 'Save' }).tap();
    await expect(dialog).toBeHidden();
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/phone-comment.png` });
    // With no hover on a phone, the held cell's menu reads it back and deletes it.
    await hold(page, await cellAt(page, 1, 14));
    await expect(menu.getByRole('menuitem', { name: 'Delete Comment' })).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Comment…' }).tap();
    await expect(page.getByRole('dialog', { name: 'Edit Comment' }).getByRole('textbox')).toHaveValue(
      'Ask Ann',
    );
  });

  test('on a phone, keys typed while a dialog is open never edit the cell behind it', async ({ page }) => {
    await hold(page, await cellAt(page, 1, 14));
    await page.getByRole('menu').getByRole('menuitem', { name: 'Comment…' }).tap();
    const dialog = page.getByRole('dialog', { name: 'New Comment' });
    await expect(dialog).toBeVisible();
    // iOS can leave the focus behind the dialog (it ignores a field's autofocus, and dismissing the
    // keyboard drops it): the dialog takes it back.
    await page.getByRole('grid', { name: 'Spreadsheet' }).evaluate((el: HTMLElement) => el.focus());
    await page.keyboard.type('Ann');
    await expect(page.locator('.cs-grid-editor')).toBeHidden();
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
    await dialog.getByRole('button', { name: 'Cancel' }).tap();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.cs-grid-editor')).toBeHidden();
  });

  test('on a phone, a conditional formatting rule gives its value box and format list room to read', async ({
    page,
  }) => {
    await runCommand(page, 'Conditional Formatting…');
    const dialog = page.getByRole('dialog', { name: /Conditional Formatting/ });
    await dialog.getByRole('button', { name: 'Add rule' }).tap();
    expect(await smallTargets(dialog)).toEqual([]);
    const value = await box(dialog.getByRole('textbox', { name: 'Rule 1 value' }));
    const format = dialog.getByRole('combobox', { name: 'Rule 1 format' });
    // The value box is wide enough for its hint, and the format list for "Light red fill, dark red text".
    expect(value.width).toBeGreaterThanOrEqual(150);
    expect(await format.evaluate((el: HTMLSelectElement) => el.offsetWidth)).toBeGreaterThanOrEqual(220);
    const condition = dialog.getByRole('combobox', { name: 'Rule 1 condition' });
    await condition.selectOption({ label: 'Cell value is between' });
    // Two values share a line, each still wide enough for its hint.
    for (const name of ['Rule 1 value', 'Rule 1 second value'])
      expect((await box(dialog.getByRole('textbox', { name }))).width).toBeGreaterThanOrEqual(120);
    const sheet = await box(dialog);
    for (const control of await dialog.locator('input, select, button').all()) {
      const b = await box(control);
      expect(b.x + b.width).toBeLessThanOrEqual(sheet.x + sheet.width);
    }
  });

  test('on a phone, a long function hint wraps inside the screen instead of running off it', async ({
    page,
  }) => {
    const b6 = await cellAt(page, 1, 5);
    await page.touchscreen.tap(b6.x, b6.y);
    await page.keyboard.type('=XLOOKUP("a",');
    const hint = page.locator('.cs-grid-hint');
    await expect(hint).toContainText('[search_mode]');
    const b = await box(hint);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(PHONE.width);
    // None of it is cut off by the hint's own box.
    expect(await hint.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });

  test('on a phone, the recovery question after a crash docks to the bottom with finger-sized buttons', async ({
    page,
    context,
  }) => {
    const b2 = await cellAt(page, 1, 1);
    await page.touchscreen.tap(b2.x, b2.y);
    await page.keyboard.type('999');
    await page.getByRole('button', { name: 'Enter', exact: true }).tap();
    await page.clock.runFor(4_000);
    await page.close({ runBeforeUnload: false });
    const next = await context.newPage();
    await next.clock.install({ time: NOW });
    await openApp(next);
    const ask = next.getByRole('dialog', { name: 'Recover unsaved work?' });
    await expect(ask).toBeVisible();
    await expectSheet(next, ask);
    expect(await smallTargets(ask)).toEqual([]);
    expect(await smallText(next)).toEqual([]);
    if (process.env.LOOK) await next.screenshot({ path: `${process.env.LOOK}/phone-recover.png` });
    await ask.getByRole('button', { name: 'Recover' }).tap();
    await expect(ask).toBeHidden();
  });

  test('on a touch screen, a finger that lifts where it landed on a handle is still a tap', async ({
    page,
  }) => {
    const nameBox = page.getByRole('textbox', { name: 'Cell reference' });
    const b3 = await cellAt(page, 1, 2);
    await page.touchscreen.tap(b3.x, b3.y);
    const corner = await cornerOf(page, 1, 2);
    await page.touchscreen.tap(corner.x - 4, corner.y - 4);
    await expect(nameBox).toHaveValue('B3');
    await page.touchscreen.tap(corner.x + 4, corner.y + 4);
    await expect(nameBox).toHaveValue('C4');
  });

  test('on a phone, a tap points at a cell while a formula is typed', async ({ page }) => {
    const a1 = await cellAt(page, 0, 0);
    await page.touchscreen.tap(a1.x, a1.y);
    await page.keyboard.type('=');
    const editor = page.locator('.cs-grid-editor');
    await expect(editor).toBeFocused();
    const c4 = await cellAt(page, 2, 3);
    await page.touchscreen.tap(c4.x, c4.y);
    await expect(editor).toHaveValue('=C4');
    await expect(editor).toBeFocused();
  });

  test('on a phone, a held cell or header opens its menu as a bottom sheet, picking nothing as the finger lifts', async ({
    page,
  }) => {
    const nameBox = page.getByRole('textbox', { name: 'Cell reference' });
    await hold(page, await cellAt(page, 3, 4));
    await expect(nameBox).toHaveValue('D5');
    const menu = page.getByRole('menu', { name: 'Cell actions' });
    await expect(menu).toBeVisible();
    await expectSheet(page, menu);
    // No item is marked, and the lift picked none.
    await expect(menu.locator(':focus')).toHaveCount(0);
    expect((await box(menu.getByRole('menuitem', { name: 'Copy' }))).height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    const main = await box(page.getByRole('main'));
    await hold(page, { x: main.x + 46 + columnWidth(page) * 2.5, y: main.y + 11 });
    await expect(nameBox).toHaveValue('C:C');
    await expect(menu.getByRole('menuitem', { name: 'Column Width…' })).toBeVisible();
  });

  test('on a phone, Back closes the top layer instead of leaving the app', async ({ page }) => {
    const back = () => page.evaluate(() => history.back());
    const title = page.getByRole('button', { name: /: File$/ });
    await title.tap();
    await page.getByRole('menu', { name: 'File' }).getByRole('menuitem', { name: 'Settings…' }).tap();
    const settings = page.getByRole('dialog', { name: /Settings/ });
    await expect(settings).toBeVisible();
    await back();
    await expect(settings).toBeHidden();

    await hold(page, await cellAt(page, 1, 1));
    const menu = page.getByRole('menu', { name: 'Cell actions' });
    await expect(menu).toBeVisible();
    await back();
    await expect(menu).toBeHidden();

    // A layer closed some other way gives its history entry back, so Back still finds the next one.
    await title.tap();
    await page.keyboard.press('Escape');
    await title.tap();
    await back();
    await expect(page.getByRole('menu', { name: 'File' })).toBeHidden();
    await expect(page).toHaveTitle('budget.ods — Cellestra');
  });

  test('on a phone on its side, the header and bottom toolbar stay, so the grid keeps its room', async ({
    page,
  }) => {
    await page.setViewportSize({ width: PHONE.height, height: PHONE.width });
    await expect(page.getByRole('tablist', { name: 'Ribbon' })).toHaveCount(0);
    await expect(
      page.getByRole('toolbar', { name: 'Commands' }).getByRole('button', { name: 'Bold' }),
    ).toBeVisible();
    expect((await box(page.getByRole('main'))).height).toBeGreaterThan(PHONE.width / 2);
  });

  test('on a phone on its side, the name shares the formula bar row, and typing leaves the grid the rest', async ({
    page,
  }) => {
    await page.setViewportSize({ width: PHONE.height, height: PHONE.width });
    const header = await box(page.locator('.cs-phone-header'));
    const bar = await box(page.locator('.cs-formula-bar'));
    expect(Math.round(header.y)).toBe(Math.round(bar.y));
    expect(bar.x).toBeGreaterThanOrEqual(header.x + header.width - 1);
    const rows = (await box(page.getByRole('main'))).height;
    const c3 = await cellAt(page, 2, 2);
    await page.touchscreen.tap(c3.x, c3.y);
    await page.keyboard.type('4');
    await expect(page.locator('.cs-grid-editor')).toBeFocused();
    await expect(page.getByRole('toolbar', { name: 'Commands' })).toBeHidden();
    await expect(page.getByRole('tab', { name: 'Sheet1' })).toBeHidden();
    // The formula keys take the toolbar's place under the formula bar; the grid gains the sheet tabs' height.
    await expect.poll(async () => (await box(page.getByRole('main'))).height).toBeGreaterThan(rows);
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/side-typing.png` });
  });

  test('on a phone, the command menu spans the screen, with rows big enough for a finger', async ({
    page,
  }) => {
    await page.getByRole('toolbar', { name: 'Commands' }).getByRole('button', { name: 'All Commands' }).tap();
    const menu = page.getByRole('dialog', { name: 'Command menu' });
    const b = await box(menu);
    expect(b.y + b.height, 'it sits at the bottom, by the thumb').toBe(PHONE.height);
    expect(b.width).toBe(PHONE.width);
    await menu.getByRole('combobox').fill('Bold');
    expect((await box(menu.getByRole('option').first())).height).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => history.back());
    await expect(menu).toBeHidden();
  });

  test('on a phone, one tap opens a file, and Find and Replace keeps each button on one line', async ({
    page,
  }) => {
    // beforeEach opened budget.ods with one tap (openFile on a touch screen).
    await expect(page).toHaveTitle('budget.ods — Cellestra');
    await runCommand(page, 'Find and Replace…');
    const dialog = page.getByRole('dialog', { name: 'Find and Replace' });
    for (const name of ['Close', 'Replace All', 'Replace', 'Previous', 'Find Next']) {
      const b = await box(dialog.getByRole('button', { name, exact: true }));
      expect(b.height, name).toBeGreaterThanOrEqual(44);
      expect(b.height, name).toBeLessThan(60);
      expect(b.x + b.width, name).toBeLessThanOrEqual(PHONE.width);
    }
  });

  test('on a touch screen, a tap beside a filter arrow opens its filter', async ({ page }) => {
    await runCommand(page, 'AutoFilter');
    const arrow = await cellAt(page, 0, 0);
    const main = await box(page.getByRole('main'));
    // The arrow is drawn at the cell's right edge; tap 12 px left of its left edge.
    const right = main.x + 46 + columnWidth(page);
    await page.touchscreen.tap(right - 2 - 14 - 12, arrow.y);
    await expect(page.locator('.cs-filter-popup')).toBeVisible();
  });

  test('on a phone, a filter opens as a sheet along the bottom, with rows a finger tall', async ({
    page,
  }) => {
    await runCommand(page, 'AutoFilter');
    const arrow = await cellAt(page, 0, 0);
    const main = await box(page.getByRole('main'));
    await page.touchscreen.tap(main.x + 46 + columnWidth(page) - 10, arrow.y);
    const sheet = page.locator('.cs-filter-popup');
    await expect(sheet).toBeVisible();
    const b = await box(sheet);
    expect(b.x).toBe(0);
    expect(b.width).toBe(PHONE.width);
    expect(Math.round(b.y + b.height)).toBe(PHONE.height);
    const row = await box(sheet.locator('.cs-filter-list .cs-check').first());
    expect(row.height).toBeGreaterThanOrEqual(44);
    expect((await box(sheet.getByPlaceholder('Search values'))).height).toBeGreaterThanOrEqual(44);
    const apply = await box(sheet.getByRole('button', { name: 'Apply' }));
    expect(apply.y).toBeGreaterThan(row.y);
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/phone-filter.png` });
  });

  test('on a touch screen, a drag from beside a filter arrow takes the selection handle there', async ({
    page,
  }) => {
    test.skip(!isChromium(page), CHROMIUM_TOUCH);
    const nameBox = page.getByRole('textbox', { name: 'Cell reference' });
    await runCommand(page, 'AutoFilter');
    const a1 = await cellAt(page, 0, 0);
    await page.touchscreen.tap(a1.x - 20, a1.y);
    await expect(nameBox).toHaveValue('A1');
    await slide(page, await cornerOf(page, 0, 0), await cornerOf(page, 1, 2));
    await expect(nameBox).toHaveValue('A1:B3');
    await expect(page.locator('.cs-filter-popup')).toBeHidden();
  });

  test("on a phone, the formula fields don't autocorrect, capitalise or curl quotes", async ({ page }) => {
    const fields = [
      page.getByLabel('Cell reference'),
      page.getByLabel('Cell contents'),
      page.locator('.cs-grid-editor'),
    ];
    for (const field of fields) {
      await expect(field).toHaveAttribute('autocorrect', 'off');
      await expect(field).toHaveAttribute('autocapitalize', 'off');
      await expect(field).toHaveAttribute('spellcheck', 'false');
    }
  });

  test("on a phone, the command menu's search doesn't autocorrect or capitalise command names", async ({
    page,
  }) => {
    await page.getByRole('toolbar', { name: 'Commands' }).getByRole('button', { name: 'All Commands' }).tap();
    const search = page.getByRole('dialog', { name: 'Command menu' }).getByRole('combobox');
    await expect(search).toHaveAttribute('autocorrect', 'off');
    await expect(search).toHaveAttribute('autocapitalize', 'off');
    await expect(search).toHaveAttribute('spellcheck', 'false');
  });

  test('on a phone, text is big enough to read at arm’s length, on the screen and every kind of menu', async ({
    page,
  }) => {
    await expectReadableText(page, true);
  });

  test('while the on-screen keyboard is up, the app fits above it and the sheet tabs step aside', async ({
    page,
  }) => {
    const keyboard = await fakeKeyboard(page);
    const tabs = page.getByRole('tab', { name: 'Sheet1' });
    await expect(tabs).toBeVisible();
    await keyboard(300);
    await expect(tabs).toBeHidden();
    await expect
      .poll(async () => {
        const b = await box(page.locator('.cs-app'));
        return b.y + b.height;
      })
      .toBe(PHONE.height - 300);
    await keyboard(0);
    await expect(tabs).toBeVisible();
  });

  test('the keyboard is seen when iOS shrinks the window with it, and the app follows the page iOS scrolls', async ({
    page,
  }) => {
    // As an iPhone does when a cell low on the screen is double-tapped: the keyboard covers 369 px, `innerHeight`
    // shrinks by only 299 of them, and the page scrolls 299 px to bring the cell editor into view.
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      const full = innerHeight;
      Object.defineProperty(viewport, 'height', { get: () => full - 369 });
      Object.defineProperty(viewport, 'pageTop', { get: () => 299 });
      Object.defineProperty(window, 'innerHeight', { get: () => full - 299 });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect(page.getByRole('tab', { name: 'Sheet1' })).toBeHidden();
    const app = page.locator('.cs-app');
    await expect.poll(async () => (await box(app)).y).toBe(299);
    expect((await box(app)).height).toBe(PHONE.height - 369);
  });

  test('while the on-screen keyboard is up, no gap is kept for the home indicator it covers', async ({
    page,
  }) => {
    // A phone's home indicator takes 34 pt at the bottom; the test browser has none, so it is given one.
    await page.addStyleTag({ content: ':root { --cs-safe-bottom: 34px; }' });
    const keyboard = await fakeKeyboard(page);
    const padding = () => page.locator('.cs-app').evaluate((el) => getComputedStyle(el).paddingBottom);
    expect(await padding()).toBe('34px');
    await keyboard(300);
    await expect.poll(padding).toBe('0px');
    await keyboard(0);
    await expect.poll(padding).toBe('34px');
  });

  test('while the on-screen keyboard is up, a dialog sheet fits above it, its top on screen', async ({
    page,
  }) => {
    const keyboard = await fakeKeyboard(page);
    await runCommand(page, 'Save As…');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await keyboard(380);
    await expect.poll(async () => (await box(dialog)).y).toBeGreaterThanOrEqual(0);
    const b = await box(dialog);
    expect(b.y + b.height).toBeLessThanOrEqual(PHONE.height - 380 + 1);
    // The file list gives up its room, not the name being typed.
    const field = await box(dialog.getByRole('textbox', { name: 'File name' }));
    const body = await box(dialog.locator('.cs-body'));
    expect(field.y).toBeGreaterThanOrEqual(body.y);
    expect(field.y + field.height).toBeLessThanOrEqual(body.y + body.height + 1);
  });

  test('turning the device resizes the app even when iOS tells only the window', async ({ page }) => {
    const app = page.locator('.cs-app');
    expect((await box(app)).height).toBe(PHONE.height);
    // On an iPad turned upright, iOS fires the window's resize and not always the visual viewport's.
    await page.evaluate(() => {
      Object.defineProperty(window.visualViewport!, 'height', { get: () => 600 });
      dispatchEvent(new Event('resize'));
    });
    await expect.poll(async () => (await box(app)).height).toBe(600);
  });

  test('while a cell low on the screen is typed into, the keyboard coming up keeps the cell in view', async ({
    page,
  }) => {
    const keyboard = await fakeKeyboard(page);
    const editor = page.locator('.cs-grid-editor');
    const c15 = await cellAt(page, 2, 14);
    await page.touchscreen.tap(c15.x, c15.y);
    await expect(page.getByRole('textbox', { name: 'Cell reference' })).toHaveValue('C15');
    await page.keyboard.type('7');
    await expect(editor).toBeFocused();
    await keyboard(380);
    await expect
      .poll(async () => {
        const b = await box(editor);
        return b.y + b.height;
      })
      .toBeLessThanOrEqual(PHONE.height - 380);
    const b = await box(editor);
    expect(b.y).toBeGreaterThanOrEqual((await box(page.getByRole('main'))).y);
    await expect(editor).toHaveValue('7');
  });
});

// Objects with a finger (PRD §6.9): a tap selects, a long press opens the object's menu, the handles answer a finger.
test.describe('Phones and iPads', () => {
  test.use({ viewport: IPAD_MINI, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await openApp(page);
    await openFile(page, 'objects.ods');
  });

  test('on an iPad, every target in the dialogs and the chart panel is a finger wide and tall', async ({
    page,
  }) => {
    const found: string[] = [];
    const look = async (what: string, layer: Locator) => {
      await expect(layer).toBeVisible();
      for (const small of await smallTargets(layer)) found.push(`${what}: ${small}`);
    };
    await runCommand(page, 'Open…');
    const open = page.getByRole('dialog', { name: 'Open' });
    await expect(open.getByText('objects.ods')).toBeVisible();
    await look('Open', open);
    // A tap on a file opens it: no Open button waits, greyed out, for a selection a finger never makes.
    await expect(open.getByRole('button', { name: 'Open', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await runCommand(page, 'Tab Colour…');
    await look('Tab Colour', page.getByRole('dialog', { name: /Tab Colou?r/ }));
    await page.keyboard.press('Escape');
    await runCommand(page, 'Find and Replace…');
    const find = page.getByRole('dialog', { name: /Find/ });
    await expect(find).toBeVisible();
    await page.keyboard.type('a');
    await page.keyboard.press('Enter');
    await look('Find', find);
    await page.keyboard.press('Escape');
    await runCommand(page, 'Settings…');
    await look('Settings', page.getByRole('dialog', { name: 'Settings' }));
    await page.keyboard.press('Escape');
    await runCommand(page, 'Format Cells…');
    await look('Format Cells', page.getByRole('dialog', { name: 'Format Cells' }));
    await page.keyboard.press('Escape');
    await runCommand(page, 'Sort…');
    await look('Custom Sort', page.getByRole('dialog', { name: 'Custom Sort' }));
    await page.keyboard.press('Escape');
    await runCommand(page, 'Comment…');
    await look('Comment', page.getByRole('dialog', { name: 'New Comment' }));
    await page.keyboard.press('Escape');
    await runCommand(page, 'Conditional Formatting…');
    await look('Conditional Formatting', page.getByRole('dialog', { name: /Conditional Formatting/ }));
    await page.keyboard.press('Escape');
    await runCommand(page, 'Insert Function…');
    await look('Insert Function', page.getByRole('dialog', { name: /function/i }));
    await page.keyboard.press('Escape');
    await page.locator('.cs-object[data-object="Sales chart"]').tap();
    const panel = page.getByRole('complementary', { name: 'Chart data' });
    await panel.locator('.cs-chart-series-toggle').first().tap();
    await look('Chart data', panel);
    expect(found).toEqual([]);
  });

  test('on an iPad, a tapped chart scrolls clear of the panel that opens beside it', async ({ page }) => {
    const chart = page.locator('.cs-object[data-object="Sales chart"]');
    await chart.tap();
    const panel = page.getByRole('complementary', { name: 'Chart data' });
    await expect(panel).toBeVisible();
    const right = (await box(panel)).x;
    // Where the cells start, right of the row numbers.
    const left = (await box(page.getByRole('main'))).x + 46;
    // The chart's left edge shows, and it fills the room the panel leaves: all of it, or all the room there is.
    await expect
      .poll(async () => {
        const c = await box(chart);
        const shown = Math.min(c.x + c.width, right) - c.x;
        return c.x >= left - 1 && shown >= 0.9 * Math.min(c.width, right - left);
      })
      .toBe(true);
    expect(await page.locator('.cs-doc-state').textContent(), 'a tap edits nothing').not.toBe('Edited');
    const panes = page.locator('.cs-objects-pane');
    const scrolled = await panes.evaluateAll(
      (els) => els.filter((el) => el.scrollLeft || el.scrollTop).length,
    );
    expect(scrolled, 'objects stay on their cells').toBe(0);
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/ipad-chart.png` });
  });

  test('on an iPad, a tap selects a chart and a long press opens its menu', async ({ page }) => {
    const chart = page.locator('.cs-object[data-object="Sales chart"]');
    await chart.tap();
    await expect(chart).toHaveClass(/cs-object-selected/);
    await expect(page.getByRole('textbox', { name: 'Cell reference' })).toHaveValue('Sales chart');
    const handle = chart.locator('.cs-object-handle').first();
    const reach = await handle.evaluate((el) => {
      const before = getComputedStyle(el, '::before');
      return Math.min(parseFloat(before.width), parseFloat(before.height));
    });
    expect(reach).toBeGreaterThanOrEqual(44);
    // The chart panel now sits at the right: hold the part of the chart left of it.
    const b = (await chart.boundingBox())!;
    await hold(page, { x: b.x + 30, y: b.y + b.height / 2 });
    const menu = page.getByRole('menu', { name: 'Object actions' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Duplicate' })).toBeEnabled();
  });
});
