// Sheets, the grid and how it looks.
import {
  contents,
  enter,
  expect,
  goTo,
  openApp,
  openFile,
  readCell,
  readSheets,
  runCommand,
  save,
  test,
} from './fixtures.ts';

test.describe('Sheets and the grid', () => {
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await openApp(page);
    await openFile(page, 'budget.ods');
  });

  test('a new sheet is saved in the file with what was typed on it', async ({ page }) => {
    await runCommand(page, 'Insert Sheet');
    await expect(page.getByRole('tab', { name: 'Sheet2', selected: true })).toBeVisible();
    await enter(page, 'A1', 'On the second sheet');
    await save(page);
    expect(readCell('budget.ods', 'Sheet2.A1')).toBe('On the second sheet');
    expect(readCell('budget.ods', 'Sheet1.A1'), 'the first sheet is untouched').toBe('Month');
  });

  test('a click on a sheet tab shows that sheet', async ({ page }) => {
    await runCommand(page, 'Insert Sheet');
    await page.getByRole('tab', { name: 'Sheet1' }).click();
    await goTo(page, 'A1');
    await expect(contents(page)).toHaveValue('Month');
  });

  test('the sheet tabs fill the footer up to the status text, and the active tab stays in view', async ({
    page,
  }) => {
    for (let i = 0; i < 16; i++) await runCommand(page, 'Insert Sheet');
    await enter(page, 'A1', 'Quarterly totals');
    const strip = page.getByRole('tablist', { name: 'Sheets' });
    const status = page.getByText('Edited cell A1');
    const [tabs, text] = [await strip.boundingBox(), await status.boundingBox()];
    expect(text!.x - (tabs!.x + tabs!.width), 'no gap between the tabs and the status text').toBeLessThan(24);
    await expect(page.getByRole('tab', { name: 'Sheet17', selected: true })).toBeInViewport({ ratio: 1 });
    const active = await page.getByRole('tab', { name: 'Sheet17' }).boundingBox();
    expect(active!.x + active!.width).toBeLessThanOrEqual(tabs!.x + tabs!.width + 1);
  });

  test('a tab colour set from the tab menu shows under the name, is saved and undoes', async ({ page }) => {
    const tab = page.getByRole('tab', { name: 'Sheet1' });
    await tab.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Tab Colour…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tab Colour: Sheet1' });
    await expect(dialog.getByRole('radio', { name: 'No Colour' })).toBeChecked();
    await dialog.getByRole('radio', { name: 'Teal' }).check();
    await dialog.getByRole('button', { name: 'OK' }).click();
    await expect(tab.locator('.cs-tab-color')).toHaveCSS('background-color', 'rgb(18, 165, 148)');
    await save(page);
    expect(readSheets('budget.ods')).toContain('#12A594');

    await runCommand(page, 'Undo');
    await expect(tab.locator('.cs-tab-color')).toHaveCount(0);
  });

  test('the status bar sums the selection', async ({ page }) => {
    await goTo(page, 'B2:C3');
    await expect(page.getByText('Sum 2,995')).toBeVisible();
  });

  test('looks right in light and dark', async ({ page }) => {
    await goTo(page, 'D2');
    await expect(page).toHaveScreenshot('budget-light.png');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page).toHaveScreenshot('budget-dark.png');
  });
});

test.describe('Appearance', () => {
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await openApp(page);
    await openFile(page, 'budget.ods');
  });

  test('the cell grid can stay light while the app around it is dark', async ({ page }) => {
    await runCommand(page, 'Settings…');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByLabel('App appearance').selectOption('dark');
    await settings.getByLabel('Cell grid').selectOption('light');
    await settings.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    // The blank cells far from the data draw in the light canvas colour.
    const corner = await page.locator('.cs-grid-canvas').evaluate((c: HTMLCanvasElement) => {
      const px = c.getContext('2d')!.getImageData(c.width - 40, c.height - 20, 1, 1).data;
      return [px[0], px[1], px[2]];
    });
    expect(corner).toEqual([255, 255, 255]);
    // The row and column headers stay dark, so the window wraps round the cells.
    const header = await page.locator('.cs-grid-canvas').evaluate((c: HTMLCanvasElement) => {
      const px = c.getContext('2d')!.getImageData(2, c.height - 20, 1, 1).data;
      return [px[0], px[1], px[2]];
    });
    expect(header).toEqual([0x2a, 0x2a, 0x2a]);
    // So does the cell editor.
    await goTo(page, 'H20');
    await page.keyboard.press('F2');
    await expect(page.locator('.cs-grid-editor')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  });
});
