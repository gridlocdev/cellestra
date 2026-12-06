// Sheets, the grid and how it looks.
import type { Locator, Page } from '@playwright/test';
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
    await runCommand(page, 'New Sheet');
    await expect(page.getByRole('tab', { name: 'Sheet2', selected: true })).toBeVisible();
    await enter(page, 'A1', 'On the second sheet');
    await save(page);
    expect(readCell('budget.ods', 'Sheet2.A1')).toBe('On the second sheet');
    expect(readCell('budget.ods', 'Sheet1.A1'), 'the first sheet is untouched').toBe('Month');
  });

  test('a click on a sheet tab shows that sheet', async ({ page }) => {
    await runCommand(page, 'New Sheet');
    await page.getByRole('tab', { name: 'Sheet1' }).click();
    await goTo(page, 'A1');
    await expect(contents(page)).toHaveValue('Month');
  });

  test('the sheet tabs fill the footer up to the status text, and the active tab stays in view', async ({
    page,
  }) => {
    for (let i = 0; i < 16; i++) await runCommand(page, 'New Sheet');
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

  test('clicking tabs never draws a focus box; the keyboard still does', async ({ page }) => {
    await runCommand(page, 'New Sheet');
    await runCommand(page, 'New Sheet');
    const strip = page.getByRole('tablist', { name: 'Sheets' });
    /** Names of the tabs with an outline drawn. */
    const outlined = () =>
      strip
        .getByRole('tab')
        .evaluateAll((tabs) =>
          tabs.filter((t) => getComputedStyle(t).outlineStyle !== 'none').map((t) => t.textContent),
        );
    const box = (await strip.getByRole('tab', { name: 'Sheet1' }).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    expect(await outlined(), 'while the mouse is down').toEqual([]);
    await page.mouse.up();
    await expect(strip.getByRole('tab', { name: 'Sheet1', selected: true })).toBeVisible();
    expect(await outlined(), 'after the click').toEqual([]);

    await strip.getByRole('tab', { name: 'Sheet1' }).click();
    await page.keyboard.press('F6'); // from the grid to the sheet tabs
    await page.keyboard.press('ArrowRight');
    await expect(strip.getByRole('tab', { name: 'Sheet2', selected: true })).toBeFocused();
    expect(await outlined(), 'from the keyboard').toEqual(['Sheet2']);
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

test.describe('Sheet groups', () => {
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await openApp(page);
    await openFile(page, 'budget.ods');
    // Sheet1 to Sheet4.
    for (let i = 0; i < 3; i++) await runCommand(page, 'New Sheet');
  });

  /** Group Sheet2 to Sheet3 as Q1 from Sheet2's tab menu. */
  async function groupQ1(page: Page): Promise<void> {
    await page.getByRole('tab', { name: 'Sheet2' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Group Sheets…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Group Sheets' });
    await expect(dialog.getByLabel('Name')).toHaveValue('Group 1');
    await dialog.getByLabel('Name').fill('Q1');
    await dialog.getByLabel('To').selectOption({ label: 'Sheet3' });
    await dialog.getByRole('radio', { name: 'Teal' }).check();
    await dialog.getByRole('button', { name: 'OK' }).click();
    await expect(dialog).toBeHidden();
  }

  test('a group shows as one tab whose sheets open in a list above it, and is saved', async ({ page }) => {
    await groupQ1(page);
    await expect(page.getByRole('tab', { name: 'Sheet2' })).toHaveCount(0);
    const group = page.getByRole('tab', { name: 'Q1, group of 2 sheets' });
    await expect(group).toHaveAttribute('aria-haspopup', 'listbox');
    await expect(group).toHaveAttribute('aria-expanded', 'false');

    await group.click();
    const list = page.getByRole('listbox', { name: 'Sheets in Q1' });
    await expect(list.getByRole('option')).toHaveText(['Sheet2', 'Sheet3']);
    const ringed = await list
      .getByRole('option')
      .evaluateAll((rows) => rows.filter((r) => getComputedStyle(r).outlineStyle !== 'none').length);
    expect(ringed, 'a list opened with the mouse draws no focus box').toBe(0);
    const [listBox, tabBox] = [await list.boundingBox(), await group.boundingBox()];
    expect(listBox!.y + listBox!.height, 'the list opens upwards').toBeLessThanOrEqual(tabBox!.y);
    await list.getByRole('option', { name: 'Sheet3' }).click();
    await expect(list).toBeHidden();
    await expect(
      page.getByRole('tab', { name: 'Q1, group of 2 sheets, Sheet3 showing', selected: true }),
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Q1' })).toContainText('Q1 · Sheet3');

    await save(page);
    expect(readSheets('budget.ods')).toMatch(/Sheet2\t.*group: Q1/);
    expect(readSheets('budget.ods')).toMatch(/Sheet3\t.*group: Q1/);
  });

  test('the group list works from the keyboard', async ({ page }) => {
    await groupQ1(page);
    await page.getByRole('tab', { name: 'Sheet1' }).click();
    await page.getByRole('tab', { name: 'Sheet1' }).focus();
    await page.keyboard.press('ArrowRight');
    const group = page.getByRole('tab', { name: 'Q1, group of 2 sheets, Sheet2 showing' });
    await expect(group).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(group).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('option', { name: 'Sheet2' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: 'Sheet3' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox')).toBeHidden();
    await expect(page.getByRole('tab', { name: 'Q1, group of 2 sheets, Sheet3 showing' })).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.getByRole('option', { name: 'Sheet3' })).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByRole('button', { name: 'New Sheet in Group' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toBeHidden();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Sheet4', selected: true })).toBeFocused();
  });

  test('Group Sheets explains why OK is off', async ({ page }) => {
    await groupQ1(page);
    await page.getByRole('tab', { name: 'Sheet4' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Group Sheets…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Group Sheets' });
    const ok = dialog.getByRole('button', { name: 'OK' });
    await dialog.getByLabel('Name').fill('q1');
    await expect(ok).toBeDisabled();
    await expect(dialog.getByRole('status')).toHaveText("A group named 'Q1' already exists.");
    await dialog.getByLabel('Name').fill('');
    await expect(dialog.getByRole('status')).toHaveText('A group needs a name.');
    await dialog.getByLabel('Name').fill('Q2');
    await dialog.getByLabel('From').selectOption({ index: 2 });
    await expect(dialog.getByRole('status')).toHaveText("'Sheet3' is already in group 'Q1'.");
    await dialog.getByLabel('From').selectOption({ label: 'Sheet4' });
    await expect(ok).toBeEnabled();
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('tab', { name: 'Q2, group of 1 sheet' })).toBeVisible();
  });

  test('list rows and the group tab have menus to reorder, edit, remove and ungroup', async ({ page }) => {
    await groupQ1(page);
    const group = page.getByRole('tab', { name: 'Q1' });
    await group.click();
    const rows = page.getByRole('listbox', { name: 'Sheets in Q1' }).getByRole('option');
    await page.getByRole('option', { name: 'Sheet2' }).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Move Up' })).toBeDisabled();
    await page.getByRole('menuitem', { name: 'Move Down' }).click();
    await expect(rows).toHaveText(['Sheet3', 'Sheet2']);

    await page.getByRole('option', { name: 'Sheet3' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Remove from Group' }).click();
    await expect(rows).toHaveText(['Sheet2']);
    await expect(page.getByRole('tab', { name: 'Sheet3' })).toBeVisible();

    await group.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Edit Group…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit Group: Q1' });
    await dialog.getByLabel('Name').fill('Inputs');
    await dialog.getByRole('button', { name: 'OK' }).click();
    await expect(page.getByRole('tab', { name: 'Inputs, group of 1 sheet' })).toBeVisible();

    await page.getByRole('tab', { name: 'Inputs' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Ungroup' }).click();
    await expect(page.getByRole('tab', { name: /group of/ })).toHaveCount(0);
    await expect(page.getByRole('tablist', { name: 'Sheets' }).getByRole('tab')).toHaveText([
      'Sheet1',
      'Sheet2',
      'Sheet3',
      'Sheet4',
    ]);

    await runCommand(page, 'Undo');
    await expect(page.getByRole('tab', { name: 'Inputs, group of 1 sheet' })).toBeVisible();
  });

  test('New Sheet in Group puts a new sheet at the end of the group and shows it', async ({ page }) => {
    await groupQ1(page);
    await page.getByRole('tab', { name: 'Q1' }).click();
    await page.getByRole('button', { name: 'New Sheet in Group' }).click();
    await expect(
      page.getByRole('tab', { name: 'Q1, group of 3 sheets, Sheet5 showing', selected: true }),
    ).toBeVisible();
  });

  /** The strip's tabs in order, a group tab by its group's name. */
  const strip = (page: Page) =>
    page
      .getByRole('tablist', { name: 'Sheets' })
      .getByRole('tab')
      .evaluateAll((tabs) => tabs.map((t) => t.getAttribute('aria-label')?.split(',')[0] ?? t.textContent));
  /** A point `fraction` of the way across a tab, half way down. */
  const across = async (tab: Locator, fraction: number) => {
    const box = (await tab.boundingBox())!;
    return { x: box.width * fraction, y: box.height / 2 };
  };

  test('a tab drags along the strip with a green marker, and Undo puts it back', async ({ page }) => {
    await groupQ1(page);
    const sheet4 = page.getByRole('tab', { name: 'Sheet4' });
    const group = page.getByRole('tab', { name: 'Q1' });
    await sheet4.hover();
    await page.mouse.down();
    const at = await across(group, 0.1);
    const box = (await group.boundingBox())!;
    await page.mouse.move(box.x + at.x + 4, box.y + at.y, { steps: 4 });
    await page.mouse.move(box.x + at.x, box.y + at.y, { steps: 2 });
    await expect(sheet4, 'the grabbed tab dims').toHaveClass(/cs-dragging/);
    const marker = page.locator('.cs-tabs > .cs-drop-marker');
    await expect(marker).toBeVisible();
    expect(await marker.evaluate((m) => getComputedStyle(m).backgroundColor)).toBe('rgb(31, 157, 85)');
    const markerBox = (await marker.boundingBox())!;
    expect(Math.abs(markerBox.x + 1 - box.x), 'the marker sits just left of the group tab').toBeLessThan(3);
    await page.mouse.up();
    await expect.poll(() => strip(page)).toEqual(['Sheet1', 'Sheet4', 'Q1']);
    await expect(marker).toHaveCount(0);

    await runCommand(page, 'Undo');
    await expect.poll(() => strip(page)).toEqual(['Sheet1', 'Q1', 'Sheet4']);
    await group.click();
    await expect(page.getByRole('listbox', { name: 'Sheets in Q1' }).getByRole('option')).toHaveText([
      'Sheet2',
      'Sheet3',
    ]);
  });

  test('dragging the group tab moves the whole run', async ({ page }) => {
    await groupQ1(page);
    const group = page.getByRole('tab', { name: 'Q1' });
    const sheet4 = page.getByRole('tab', { name: 'Sheet4' });
    await group.dragTo(sheet4, { targetPosition: await across(sheet4, 0.9) });
    await expect.poll(() => strip(page)).toEqual(['Sheet1', 'Sheet4', 'Q1']);
    await group.click();
    await expect(page.getByRole('listbox', { name: 'Sheets in Q1' }).getByRole('option')).toHaveText([
      'Sheet2',
      'Sheet3',
    ]);
  });

  test('a tab dropped on the group tab joins the end of the group', async ({ page }) => {
    await groupQ1(page);
    const group = page.getByRole('tab', { name: 'Q1' });
    await page
      .getByRole('tab', { name: 'Sheet1' })
      .dragTo(group, { targetPosition: await across(group, 0.5) });
    await expect(page.getByRole('tab', { name: 'Q1, group of 3 sheets' })).toBeVisible();
    await expect.poll(() => strip(page)).toEqual(['Q1', 'Sheet4']);
    await group.click();
    await expect(page.getByRole('listbox', { name: 'Sheets in Q1' }).getByRole('option')).toHaveText([
      'Sheet2',
      'Sheet3',
      'Sheet1',
    ]);
  });

  test('rows drag to reorder within the list, and out onto the strip to leave the group', async ({
    page,
  }) => {
    await groupQ1(page);
    const group = page.getByRole('tab', { name: 'Q1' });
    await group.click();
    const list = page.getByRole('listbox', { name: 'Sheets in Q1' });
    const row = (name: string) => list.getByRole('option', { name });
    await page.keyboard.press('ArrowDown');
    await expect(row('Sheet3')).toBeFocused();
    await row('Sheet3').dragTo(row('Sheet2'), { targetPosition: { x: 20, y: 3 } });
    await expect(list.getByRole('option')).toHaveText(['Sheet3', 'Sheet2']);
    // The keyboard stays on the row that moved.
    await expect(row('Sheet3')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(row('Sheet2')).toBeFocused();

    const sheet1 = page.getByRole('tab', { name: 'Sheet1' });
    await row('Sheet2').dragTo(sheet1, { targetPosition: await across(sheet1, 0.1) });
    await expect(list).toBeHidden();
    await expect.poll(() => strip(page)).toEqual(['Sheet2', 'Sheet1', 'Q1', 'Sheet4']);
    await expect(page.getByRole('grid', { name: 'Spreadsheet' })).toBeFocused();
    await expect(page.getByRole('tab', { name: 'Q1, group of 1 sheet' })).toBeVisible();

    await runCommand(page, 'Undo');
    await runCommand(page, 'Undo');
    await expect.poll(() => strip(page)).toEqual(['Sheet1', 'Q1', 'Sheet4']);
  });

  test('New Sheet in Group lists the groups and adds a sheet to the one picked', async ({ page }) => {
    await groupQ1(page);
    await page.getByRole('tab', { name: 'Sheet4' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Group Sheets…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Group Sheets' });
    await dialog.getByLabel('Name').fill('Q2');
    await dialog.getByRole('button', { name: 'OK' }).click();

    await runCommand(page, 'New Sheet in Group…');
    const picker = page.getByRole('dialog', { name: 'New sheet in group' });
    await expect(picker.getByRole('option')).toHaveText(['Q12 sheets', 'Q21 sheet']);
    await page.keyboard.type('q1');
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();
    await expect(
      page.getByRole('tab', { name: 'Q1, group of 3 sheets, Sheet5 showing', selected: true }),
    ).toBeVisible();
  });

  test('with Ask for a name on, adding a sheet asks for its name first, in a group too', async ({ page }) => {
    await groupQ1(page);
    await runCommand(page, 'Settings…');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByLabel('Ask for a name for each new sheet').check();
    await settings.getByRole('button', { name: 'Done' }).click();

    await page.getByRole('button', { name: 'New Sheet', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New Sheet' });
    const name = dialog.getByLabel('Name');
    await expect(name).toHaveValue('Sheet5');
    await expect(name).toBeFocused();
    await name.fill('sheet1');
    await expect(dialog.getByRole('button', { name: 'Add' })).toBeDisabled();
    await expect(dialog.getByRole('status')).toHaveText("A worksheet named 'sheet1' already exists.");
    await name.fill('Budget');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', { name: 'Budget', selected: true })).toBeVisible();

    await runCommand(page, 'New Sheet in Group…');
    await page.keyboard.press('Enter');
    const inGroup = page.getByRole('dialog', { name: 'New Sheet in Q1' });
    await inGroup.getByLabel('Name').fill('April');
    await inGroup.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('tab', { name: 'Q1, group of 2 sheets' })).toBeVisible();
    await page.getByRole('tab', { name: 'Q1' }).click();
    await page.getByRole('button', { name: 'New Sheet in Group' }).click();
    await inGroup.getByLabel('Name').fill('April');
    await inGroup.getByRole('button', { name: 'Add' }).click();
    await expect(
      page.getByRole('tab', { name: 'Q1, group of 3 sheets, April showing', selected: true }),
    ).toBeVisible();
  });

  test('Go to sheet shows each sheet’s group and finds a sheet by it', async ({ page }) => {
    await groupQ1(page);
    await page.keyboard.press('ControlOrMeta+Shift+KeyP');
    const picker = page.getByRole('dialog', { name: 'Go to sheet' });
    await page.keyboard.type('q1');
    await expect(picker.getByRole('option')).toHaveText(['Sheet2Q1', 'Sheet3Q1']);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', { name: 'Q1, group of 2 sheets, Sheet3 showing' })).toBeVisible();
  });
});

test.describe('Appearance', () => {
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await openApp(page);
    await openFile(page, 'budget.ods');
  });

  test('in dark mode the black text colour swatch and well keep a visible edge', async ({ page }) => {
    await runCommand(page, 'Settings…');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByLabel('App appearance').selectOption('dark');
    await settings.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Text color' }).click();
    const edge = await page
      .locator('.rb-swatch')
      .first()
      .evaluate((b) => getComputedStyle(b).borderTopColor);
    // White at 40% over the dark popover; black at 15% was lost against it.
    const visible = (color: string) => {
      const [r, g, b, a = 1] = color.match(/[\d.]+/g)!.map(Number);
      return Math.min(r!, g!, b!) * a;
    };
    expect(visible(edge)).toBeGreaterThan(80);
    // The same in Format Cells, whose Text color well starts black.
    await page.keyboard.press('Escape');
    await runCommand(page, 'Format Cells…');
    const well = await page
      .getByRole('dialog', { name: 'Format Cells' })
      .getByLabel('Text color')
      .evaluate((b) => getComputedStyle(b).borderTopColor);
    expect(visible(well)).toBeGreaterThan(80);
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
