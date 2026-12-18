// Every shortcut in docs/controls.md, pressed on the grid of a fixture workbook and checked by what it changed:
// the cell, the selection in the Name Box, what a screen reader hears, or the dialog or panel it opened.
import type { Page } from '@playwright/test';
import { contents, enter, expect, goTo, openApp, openFile, runCommand, test } from './fixtures.ts';

const mac = process.platform === 'darwin';

test.beforeEach(async ({ seed, page }) => {
  seed('basic');
  await openApp(page);
  await openFile(page, 'budget.ods');
});

const nameBox = (page: Page) => page.getByRole('textbox', { name: 'Cell reference' });
/** The live region a screen reader follows: "B2, 1200" for the selected cell as shown on the grid. */
const heard = (page: Page) => page.locator('[aria-live="polite"]').first();
const sheetTabs = (page: Page) => page.getByRole('tablist', { name: 'Sheets' }).getByRole('tab');

/** Go to `cell` and check what it holds. */
async function holds(page: Page, cell: string, value: string): Promise<void> {
  await goTo(page, cell);
  await expect(contents(page)).toHaveValue(value);
}

/** Go to `cell` and check what a screen reader hears for it, which is the value as the grid shows it. */
async function shows(page: Page, cell: string, text: string | RegExp): Promise<void> {
  await goTo(page, cell);
  await expect(heard(page)).toHaveText(typeof text === 'string' ? `${cell}, ${text}` : text);
}

/** Press a key with the grid focused, after selecting `range`. */
async function pressOn(page: Page, range: string, key: string): Promise<void> {
  await goTo(page, range);
  await page.keyboard.press(key);
}

test.describe('The keyboard', () => {
  test('Go to sheet and next / previous sheet', async ({ page }) => {
    await page.keyboard.press('Shift+F11');
    await expect(sheetTabs(page)).toHaveCount(2);
    await expect(sheetTabs(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Control+PageUp');
    await expect(sheetTabs(page).nth(0)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Control+PageDown');
    await expect(sheetTabs(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ControlOrMeta+Shift+KeyP');
    const menu = page.getByRole('dialog', { name: 'Go to sheet' });
    await expect(menu.getByRole('combobox')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.type('Sheet1');
    await page.keyboard.press('Enter');
    await expect(sheetTabs(page).nth(0)).toHaveAttribute('aria-selected', 'true');
  });

  test('Undo and redo', async ({ page }) => {
    await enter(page, 'H20', 'typed');
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await holds(page, 'H20', '');
    await page.keyboard.press('ControlOrMeta+Shift+KeyZ');
    await holds(page, 'H20', 'typed');
  });

  test('Select all takes the cells with data, then the whole sheet, and Esc shrinks it to a cell', async ({
    page,
  }) => {
    await pressOn(page, 'B2', 'ControlOrMeta+KeyA');
    await expect(nameBox(page)).toHaveValue(/^A1:[A-Z]\d+$/);
    await page.keyboard.press('ControlOrMeta+KeyA');
    await expect(nameBox(page)).toHaveValue(/^A1:XFD1048576$|^1:1048576$|^A:XFD$/);
    await page.keyboard.press('Escape');
    await expect(nameBox(page)).not.toHaveValue(/:/);
  });

  test('Find, Find and Replace and Find Next', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+KeyF');
    const find = page.getByRole('dialog', { name: 'Find and Replace' });
    await expect(find).toBeVisible();
    await page.keyboard.type('1200');
    await page.keyboard.press('Enter');
    await expect(nameBox(page)).toHaveValue('B2');
    await page.keyboard.press('Escape');
    await expect(find).toBeHidden();
    await page.keyboard.press(mac ? 'Meta+KeyG' : 'F3');
    await expect(nameBox(page)).toHaveValue('B3');
    await page.keyboard.press('ControlOrMeta+KeyH');
    await expect(find.getByRole('textbox', { name: /Replace/ })).toBeVisible();
  });

  test('Go to puts the cursor in the Name Box', async ({ page }) => {
    await page.keyboard.press('Control+KeyG');
    await expect(nameBox(page)).toBeFocused();
    await page.keyboard.type('C3');
    await page.keyboard.press('Enter');
    await expect(contents(page)).toHaveValue('285');
  });

  test('AutoSum sums the numbers above', async ({ page }) => {
    await pressOn(page, 'B4', 'Alt+Equal');
    await page.keyboard.press('Enter');
    await holds(page, 'B4', '=SUM(B2:B3)');
    await shows(page, 'B4', '2400');
  });

  test('Fill down and fill right', async ({ page }) => {
    await pressOn(page, 'B2:B4', 'ControlOrMeta+KeyD');
    await holds(page, 'B4', '1200');
    await pressOn(page, 'A2:B2', 'ControlOrMeta+KeyR');
    await holds(page, 'B2', 'January');
  });

  test('Insert and delete rows', async ({ page }) => {
    await pressOn(page, 'A2', 'ControlOrMeta+Shift+Equal');
    await holds(page, 'A2', '');
    await holds(page, 'A3', 'January');
    await pressOn(page, 'A2', 'ControlOrMeta+Alt+Minus');
    await holds(page, 'A2', 'January');
  });

  test('Move rows and columns', async ({ page }) => {
    await pressOn(page, 'A2', 'Alt+ArrowDown');
    await holds(page, 'A3', 'January');
    await pressOn(page, 'A3', 'Alt+ArrowUp');
    await holds(page, 'A2', 'January');
    await pressOn(page, 'A1', 'Alt+ArrowRight');
    await holds(page, 'B1', 'Month');
    await pressOn(page, 'B1', 'Alt+ArrowLeft');
    await holds(page, 'A1', 'Month');
  });

  test('Insert chart, function and hyperlink', async ({ page }) => {
    await pressOn(page, 'A1:C3', 'F11');
    await expect(page.getByRole('complementary', { name: 'Chart data' })).toBeVisible();
    await page.keyboard.press('Escape'); // back to the cells
    await pressOn(page, 'H20', 'Control+Alt+KeyF');
    await expect(page.getByRole('dialog', { name: 'Insert function' })).toBeVisible();
    await page.keyboard.press('Escape');
    await pressOn(page, 'H20', 'ControlOrMeta+Alt+KeyK');
    await expect(page.getByRole('dialog', { name: 'Hyperlink' })).toBeVisible();
  });

  test('Today’s date and the current time', async ({ page }) => {
    await pressOn(page, 'H20', 'ControlOrMeta+Semicolon');
    await page.keyboard.press('Enter');
    await shows(page, 'H20', /^H20, .*\d/);
    await pressOn(page, 'H21', 'ControlOrMeta+Shift+Semicolon');
    await page.keyboard.press('Enter');
    await shows(page, 'H21', /^H21, .*\d:\d\d/);
  });

  test('Bold, italic, underline, strikethrough and alignment light up their buttons', async ({ page }) => {
    await goTo(page, 'A1');
    for (const [key, name] of [
      ['ControlOrMeta+KeyB', 'Bold'],
      ['ControlOrMeta+KeyI', 'Italic'],
      ['ControlOrMeta+KeyU', 'Underline'],
      ['ControlOrMeta+Shift+KeyX', 'Strikethrough'],
      ['ControlOrMeta+Shift+KeyE', 'Align Center'],
      ['ControlOrMeta+Shift+KeyR', 'Align Right'],
      ['ControlOrMeta+Shift+KeyL', 'Align Left'],
    ] as const) {
      await page.keyboard.press(key);
      await expect(page.getByRole('button', { name, exact: true }), key).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }
  });

  test('Number formats', async ({ page }) => {
    await enter(page, 'H20', '0.25');
    for (const [key, text] of [
      ['ControlOrMeta+Shift+Digit5', /^H20, 25(\.0+)?%$/],
      ['ControlOrMeta+Shift+Digit4', /\$0\.25|0[.,]25 ?\$|£0\.25|€/],
      ['ControlOrMeta+Shift+Digit1', '0.25'],
      ['ControlOrMeta+Shift+Digit3', /\d{4}|\//],
      ['ControlOrMeta+Shift+Digit2', /\d:\d\d/],
      ['ControlOrMeta+Shift+Digit6', '0.25'],
    ] as const) {
      await pressOn(page, 'H20', key);
      await expect(heard(page), key).toHaveText(typeof text === 'string' ? `H20, ${text}` : text);
    }
  });

  test('Format Cells and Sort & Filter open their dialogs', async ({ page }) => {
    for (const [key, name] of [
      ['ControlOrMeta+Digit1', 'Format Cells'],
      ['ControlOrMeta+Shift+KeyF', 'Sort & Filter'],
    ] as const) {
      await pressOn(page, 'A1:D3', key);
      const dialog = page.getByRole('dialog', { name });
      await expect(dialog, key).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  });

  test('Hide and unhide rows', async ({ page }) => {
    await pressOn(page, 'A2', 'ControlOrMeta+Digit9');
    await pressOn(page, 'A1', 'ArrowDown');
    await expect(nameBox(page)).toHaveValue('A3');
    await pressOn(page, 'A1:A3', 'ControlOrMeta+Shift+Digit9');
    await pressOn(page, 'A1', 'ArrowDown');
    await expect(nameBox(page)).toHaveValue('A2');
  });

  test('Create Table makes the region a table', async ({ page }) => {
    await pressOn(page, 'B2', 'ControlOrMeta+KeyT');
    await page
      .getByRole('tablist', { name: 'Ribbon' })
      .getByRole('tab', { name: 'Data', exact: true })
      .click();
    await expect(page.getByRole('textbox', { name: 'Table name' })).toBeEnabled();
  });

  test('with manual calculation, F9 recalculates', async ({ page }) => {
    await runCommand(page, 'Manual Calculation');
    await enter(page, 'B2', '1000');
    await shows(page, 'D2', '1510');
    await page.keyboard.press('F9');
    await shows(page, 'D2', '1310');
  });

  test('Zoom in, out and back to actual size', async ({ page }) => {
    const zoom = page.getByTitle('Zoom');
    await expect(zoom).toContainText('100%');
    await page.keyboard.press('ControlOrMeta+Equal');
    await expect(zoom).not.toContainText('100%');
    await page.keyboard.press('ControlOrMeta+0');
    await expect(zoom).toContainText('100%');
    await page.keyboard.press('ControlOrMeta+Minus');
    await expect(zoom).not.toContainText('100%');
  });

  test('Show formulas shows a formula in its cell', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+Backquote');
    await page
      .getByRole('tablist', { name: 'Ribbon' })
      .getByRole('tab', { name: 'View', exact: true })
      .click();
    await expect(page.getByRole('button', { name: 'Show Formulas' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('⌘ or Ctrl + arrow jumps to the edge of the data, Shift + arrow extends', async ({ page }) => {
    await pressOn(page, 'A1', 'ControlOrMeta+ArrowDown');
    await expect(nameBox(page)).toHaveValue('A3');
    await page.keyboard.press('ControlOrMeta+ArrowRight');
    await expect(nameBox(page)).toHaveValue('D3');
    await pressOn(page, 'A1', 'Shift+ArrowDown');
    await expect(nameBox(page)).toHaveValue('A1:A2');
  });

  test('Shift+Space and Ctrl+Space select the row and the column', async ({ page }) => {
    await pressOn(page, 'B2', 'Shift+Space');
    await expect(nameBox(page)).toHaveValue('2:2');
    await pressOn(page, 'B2', 'Control+Space');
    await expect(nameBox(page)).toHaveValue('B:B');
  });

  test('Page Down, Page Up, Home and ⌘ or Ctrl + Home', async ({ page }) => {
    // How far the page has scrolled the grid: the one element on the page scrolled down.
    const scrolled = () =>
      page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].map((el) => el.scrollTop)));
    await pressOn(page, 'C3', 'PageDown');
    await expect(nameBox(page)).toHaveValue(/^C\d{2}$/);
    const down = await nameBox(page).inputValue();
    expect(await scrolled(), 'the view moves with the cursor').toBeGreaterThan(0);
    await page.keyboard.press('PageDown');
    await page.keyboard.press('PageUp');
    await expect(nameBox(page)).toHaveValue(down);
    await page.keyboard.press('PageUp');
    await expect(nameBox(page), 'down then up comes back to the same cell').toHaveValue('C3');
    await expect.poll(scrolled, { message: 'and the same view' }).toBe(0);
    await page.keyboard.press('Shift+PageDown');
    await expect(nameBox(page)).toHaveValue(`C3:${down}`);
    await page.keyboard.press('Shift+PageUp');
    await expect(nameBox(page)).toHaveValue('C3');
    await pressOn(page, 'C3', 'Home');
    await expect(nameBox(page)).toHaveValue('A3');
    await pressOn(page, 'C3', 'ControlOrMeta+Home');
    await expect(nameBox(page)).toHaveValue('A1');
  });

  test('F2 edits the cell, Delete clears the selection', async ({ page }) => {
    await pressOn(page, 'A2', 'F2');
    await page.keyboard.type(' 2026');
    await page.keyboard.press('Enter');
    await holds(page, 'A2', 'January 2026');
    await pressOn(page, 'A2:B2', 'Delete');
    await holds(page, 'A2', '');
    await holds(page, 'B2', '');
  });

  test('Space ticks a checkbox cell', async ({ page }) => {
    await goTo(page, 'H20');
    await runCommand(page, 'Checkbox');
    await pressOn(page, 'H20', 'Space');
    await expect(heard(page)).toHaveText('H20, TRUE');
    await page.keyboard.press('Space');
    await expect(heard(page)).toHaveText('H20, FALSE');
  });

  test('Checkbox twice leaves an empty cell empty, and a ticked box keeps TRUE', async ({ page }) => {
    await goTo(page, 'H20');
    await runCommand(page, 'Checkbox');
    await runCommand(page, 'Checkbox');
    await holds(page, 'H20', '');
    await runCommand(page, 'Checkbox');
    await pressOn(page, 'H20', 'Space');
    await expect(heard(page)).toHaveText('H20, TRUE');
    await runCommand(page, 'Checkbox');
    await holds(page, 'H20', 'TRUE');
  });

  test('while typing, ↑ confirms and moves up, Tab and Shift+Tab move across', async ({ page }) => {
    await goTo(page, 'H20');
    await page.keyboard.type('up');
    await page.keyboard.press('ArrowUp');
    await expect(nameBox(page)).toHaveValue('H19');
    await page.keyboard.type('right');
    await page.keyboard.press('Tab');
    await expect(nameBox(page)).toHaveValue('I19');
    await page.keyboard.type('left');
    await page.keyboard.press('Shift+Tab');
    await expect(nameBox(page)).toHaveValue('H19');
  });

  test('a new line inside the cell, and Esc cancels the edit', async ({ page }) => {
    await goTo(page, 'H20');
    await page.keyboard.type('one');
    await page.keyboard.press('Alt+Enter');
    await page.keyboard.type('two');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('three');
    await page.keyboard.press('Enter');
    await holds(page, 'H20', 'one\ntwo\nthree');
    await page.keyboard.type('gone');
    await page.keyboard.press('Escape');
    await holds(page, 'H20', 'one\ntwo\nthree');
  });

  test('a suggested function is chosen with Tab, and arrow keys point at a cell', async ({ page }) => {
    await goTo(page, 'H20');
    await page.keyboard.type('=SUM');
    await expect(page.getByRole('option', { name: /^SUM\b/ }).first()).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.type(')');
    await page.keyboard.press('Enter');
    await holds(page, 'H20', '=SUM(G20)');
  });

  test('Home and End go to the first and last item, Enter opens it', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+KeyO');
    const dialog = page.getByRole('dialog', { name: 'Open from NAS' });
    const options = dialog.getByRole('option');
    await expect(dialog.getByRole('option', { name: /budget\.ods/ })).toBeVisible();
    await options.first().focus();
    await page.keyboard.press('End');
    await expect(options.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(options.first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
  });
});
