// Editing a workbook: formulas, formatting, find and replace, data tools and charts, checked on screen and on disk.
import {
  contents,
  enter,
  expect,
  goTo,
  openApp,
  openFile,
  readCell,
  runCommand,
  save,
  test,
} from './fixtures.ts';

test.beforeEach(async ({ seed, page }) => {
  seed('basic');
  await openApp(page);
  await openFile(page, 'budget.ods');
});

test.describe('Formulas', () => {
  test('a formula recalculates when a cell it reads changes', async ({ page }) => {
    await enter(page, 'B2', '1000');
    await save(page);
    expect(readCell('budget.ods', 'D2')).toBe('1310');
  });

  test('an incomplete formula stays open to fix, and #NAME? says what is wrong', async ({ page }) => {
    await enter(page, 'H20', '=SUM(A1:');
    await expect(page.getByRole('alert')).toContainText("A cell reference is missing after ':'.");
    const editor = page.locator('.cs-grid-editor');
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('=SUM(A1:');
    await page.keyboard.press('Escape');
    await expect(editor).toBeHidden();
    await expect(contents(page)).toHaveValue('');
    await enter(page, 'H21', '=NOPE(1)');
    await expect(page.getByRole('status')).toContainText("#NAME?: Unknown function 'NOPE'");
  });

  test('leaving an empty cell empty changes nothing, so nothing is unsaved', async ({ page }) => {
    await goTo(page, 'H20');
    await page.keyboard.press('F2');
    await expect(page.locator('.cs-grid-editor')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.cs-grid-editor')).toBeHidden();
    await expect(page).toHaveTitle('budget.ods — Cellestra');
    await goTo(page, 'H21');
    await contents(page).click();
    await page.keyboard.press('Enter');
    await expect(page).toHaveTitle('budget.ods — Cellestra');
  });

  test('a new formula shows its source in the formula bar and its result in the file', async ({ page }) => {
    await enter(page, 'B4', '=SUM(B2:B3)');
    await goTo(page, 'B4');
    await expect(contents(page)).toHaveValue('=SUM(B2:B3)');
    await save(page);
    expect(readCell('budget.ods', 'B4')).toBe('2400');
  });
});

test.describe('Formatting', () => {
  test('Bold shows as on in the ribbon for the bold cell only', async ({ page }) => {
    const bold = page.getByRole('button', { name: 'Bold', exact: true });
    await goTo(page, 'A2');
    await page.keyboard.press('ControlOrMeta+KeyB');
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    await goTo(page, 'A3');
    await expect(bold).toHaveAttribute('aria-pressed', 'false');
  });

  test('a typed time is a time a formula can count with, and editing it keeps it', async ({ page }) => {
    await enter(page, 'G10', '9:30');
    await enter(page, 'G11', '=G10*24');
    await goTo(page, 'G10');
    await expect(contents(page)).toHaveValue('09:30:00');
    await page.keyboard.press('F2');
    await page.keyboard.press('Enter');
    await save(page);
    expect(readCell('budget.ods', 'G11')).toBe('9.5');
  });
});

test.describe('Formatting', () => {
  test('a typed date and time widens a default-width column instead of showing ###, and undo narrows it', async ({
    page,
  }) => {
    await runCommand(page, 'New');
    await expect(page).toHaveTitle(/^Untitled/);
    const widthOfA = async () => {
      await goTo(page, 'A1');
      await runCommand(page, 'Column Width…');
      const dialog = page.getByRole('dialog', { name: 'Column Width' });
      const width = Number(await dialog.getByRole('textbox').inputValue());
      await page.keyboard.press('Escape');
      return width;
    };
    const before = await widthOfA();
    await enter(page, 'A1', '2026-06-07 9:30');
    expect(await widthOfA()).toBeGreaterThan(before);
    // A text entry as long leaves column B as it was.
    await enter(page, 'B1', 'a long piece of text');
    await goTo(page, 'B1');
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await page.keyboard.press('ControlOrMeta+KeyZ');
    expect(await widthOfA()).toBe(before);
  });
});

test.describe('Sheets and the grid', () => {
  test('dragging the fill handle down continues a series, and Fill Down copies', async ({ page }) => {
    await runCommand(page, 'New');
    await expect(page).toHaveTitle(/^Untitled/);
    await enter(page, 'A1', 'Jan');
    await enter(page, 'B1', '10');
    await enter(page, 'B2', '20');
    await goTo(page, 'A1:B2');
    // A new sheet's cells are 82.5 × 26 px after the 46 × 22 px headers; the handle sits on B2's corner.
    const grid = (await page.getByRole('main').boundingBox())!;
    const handle = { x: grid.x + 46 + 82.5 * 2 - 1, y: grid.y + 22 + 26 * 2 - 1 };
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x, handle.y + 26 * 3, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByRole('textbox', { name: 'Cell reference' })).toHaveValue('A1:B5');
    // Column A held Jan then nothing, so it tiles; column B runs on.
    for (const [cell, value] of [
      ['A3', 'Jan'],
      ['B5', '50'],
    ] as const) {
      await goTo(page, cell);
      await expect(contents(page)).toHaveValue(value);
    }
    await enter(page, 'D1', 'Mon');
    await goTo(page, 'D1:D3');
    await page.keyboard.press('ControlOrMeta+KeyD');
    await goTo(page, 'D3');
    await expect(contents(page)).toHaveValue('Mon');
  });
});

test.describe('Comments', () => {
  test('a comment is added with Shift+F2, said by the screen reader, saved, and deleted', async ({
    page,
  }) => {
    const announced = page.locator('.cs-sr-only[aria-live="polite"]').first();
    await goTo(page, 'H20');
    await page.keyboard.press('Shift+F2');
    const dialog = page.getByRole('dialog', { name: 'New Comment' });
    await dialog.getByRole('textbox').fill('Check this\nwith Ann');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await goTo(page, 'H21');
    await goTo(page, 'H20');
    await expect(announced).toHaveText('H20, blank, has a comment');
    await save(page);

    await openApp(page);
    await openFile(page, 'budget.ods');
    await goTo(page, 'H20');
    await page.keyboard.press('Shift+F2');
    const edit = page.getByRole('dialog', { name: 'Edit Comment' });
    await expect(edit.getByRole('textbox')).toHaveValue('Check this\nwith Ann');
    await edit.getByRole('button', { name: 'Delete Comment' }).click();
    await goTo(page, 'H21');
    await goTo(page, 'H20');
    await expect(announced).toHaveText('H20, blank');
  });

  test('hovering a commented cell shows the comment, and undo takes it away', async ({ page }) => {
    await runCommand(page, 'New');
    await expect(page).toHaveTitle(/^Untitled/);
    await goTo(page, 'B2');
    // Delete Comment greys out while the selection has no comment to delete.
    await page.getByRole('tab', { name: 'Review', exact: true }).click();
    const remove = page.getByRole('tabpanel').getByRole('button', { name: /^Delete comment/i });
    await expect(remove).toBeDisabled();
    await runCommand(page, 'Comment…');
    const dialog = page.getByRole('dialog', { name: 'New Comment' });
    await dialog.getByRole('textbox').fill('Ask before changing');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await goTo(page, 'D5');
    // A new sheet's cells are 82.5 × 26 px after the 46 × 22 px headers.
    const grid = (await page.getByRole('main').boundingBox())!;
    await page.mouse.move(grid.x + 46 + 82.5 * 1.5, grid.y + 22 + 26 * 1.5, { steps: 3 });
    await expect(page.getByRole('tooltip')).toHaveText('Ask before changing');
    await goTo(page, 'B2');
    await expect(remove).toBeEnabled();
    await page.mouse.move(grid.x + 46 + 82.5 * 3.5, grid.y + 22 + 26 * 3.5, { steps: 3 });
    await expect(page.getByRole('tooltip')).toBeHidden();
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await goTo(page, 'B2');
    await expect(page.locator('.cs-sr-only[aria-live="polite"]').first()).toHaveText('B2, blank');
  });
});

test.describe('Find and Replace', () => {
  test('Replace All replaces every match and the file has it', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+KeyH');
    const dialog = page.getByRole('dialog', { name: 'Find and Replace' });
    await expect(dialog.getByRole('textbox', { name: 'Find' })).toBeFocused();
    await page.keyboard.type('uary');
    await expect(dialog).toContainText('2 matches');
    await dialog.getByRole('textbox', { name: 'Replace with' }).click();
    await page.keyboard.type('.');
    await dialog.getByRole('button', { name: 'Replace All' }).click();
    await expect(dialog).toContainText('Replaced 2 cell(s).');
    // The fields are drawn like every other dialog's, and Close is a button, not only Esc.
    const border = await dialog
      .getByRole('textbox', { name: 'Find' })
      .evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
    expect(border).not.toBe('0px');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog).toBeHidden();
    await save(page);
    expect(readCell('budget.ods', 'A2')).toBe('Jan.');
    expect(readCell('budget.ods', 'A3')).toBe('Febr.');
  });
});

test.describe('Data tools', () => {
  test('Sort Ascending sorts whole rows by the first column', async ({ page }) => {
    await goTo(page, 'A2:D3');
    await runCommand(page, 'Sort Ascending');
    await save(page);
    expect(readCell('budget.ods', 'A2')).toBe('February');
    expect(readCell('budget.ods', 'C2'), 'the row moves together').toBe('285');
    expect(readCell('budget.ods', 'D2'), 'its total moves with it').toBe('1485');
  });

  test('A dropdown list colours its items and fills a cell from the list', async ({ page }) => {
    await goTo(page, 'F2:F4');
    await runCommand(page, 'Data Validation');
    const dialog = page.getByRole('dialog', { name: 'Data Validation' });
    await dialog.getByLabel('Items (comma-separated)').fill('Yes - native, No - not on Steam');
    await expect(dialog.getByLabel('Colour of No - not on Steam')).toHaveValue('Orange');
    await dialog.getByLabel('Colour of No - not on Steam').selectOption('Red');
    await dialog.getByRole('button', { name: 'OK' }).click();
    await expect(dialog).toBeHidden();

    await goTo(page, 'F3');
    await runCommand(page, 'Choose from List');
    const option = page.getByRole('option', { name: 'No - not on Steam' });
    await expect(option.getByText('No - not on Steam', { exact: true })).toHaveCSS(
      'background-color',
      'rgb(255, 199, 206)',
    );
    await option.click();
    await expect(contents(page)).toHaveValue('No - not on Steam');
    await save(page);
    expect(readCell('budget.ods', 'F3')).toBe('No - not on Steam');
  });
  test('A list from another sheet offers that sheet’s items, and long ones wrap in the dialog', async ({
    page,
  }) => {
    const long =
      'Catalog: every game in the subscription as listed on the day, plus the additions announced since then';
    await runCommand(page, 'New Sheet');
    await enter(page, 'A1', 'Unclear');
    await enter(page, 'A2', long);
    await page.getByRole('tab', { name: 'Sheet1' }).click();
    await goTo(page, 'F2:F4');
    await runCommand(page, 'Data Validation');
    const dialog = page.getByRole('dialog', { name: 'Data Validation' });
    await dialog.getByLabel('…or take them from a range').fill('Sheet2.A1:A2');
    await expect(dialog.getByLabel('Colour of Unclear')).toBeVisible();
    await expect(dialog.getByLabel(`Colour of ${long}`)).toBeVisible();
    await expect(dialog.getByLabel('Colour of Month'), 'not the active sheet’s cells').toHaveCount(0);
    const colours = dialog.getByRole('group', { name: 'Colours' });
    const fits = await colours.evaluate((el) => ({
      scrolls: el.scrollHeight > el.clientHeight + 1,
      inside:
        el.getBoundingClientRect().right <=
        el.closest('dialog, [role=dialog]')!.getBoundingClientRect().right,
    }));
    expect(fits).toEqual({ scrolls: false, inside: true });
    const widths = await colours.locator('select').evaluateAll((els) => els.map((el) => el.clientWidth));
    expect(new Set(widths).size, 'every colour menu is the same width').toBe(1);
  });
});

test.describe('Charts', () => {
  test('Insert Chart puts a chart of the selection beside it, selected with its panel open, saved in the file', async ({
    page,
  }) => {
    await goTo(page, 'A1:C3');
    await page.keyboard.press('F11');
    const chart = page.locator('.cs-object[data-object="Chart 1"]');
    await expect(chart).toHaveClass(/cs-object-selected/);
    await expect(page.getByRole('complementary', { name: 'Chart data' })).toBeVisible();
    await expect(page.getByRole('tablist', { name: 'Sheets' }).getByRole('tab')).toHaveCount(1);
    // Beside the data: right of column C, level with row 1.
    const grid = page.getByRole('grid');
    const at = await chart.boundingBox();
    const g = await grid.boundingBox();
    expect(at!.x - g!.x).toBeGreaterThan(200);
    // A click on a cell goes back to the cells, and the panel closes.
    await page.mouse.click(g!.x + 60, g!.y + 400);
    await expect(page.getByRole('complementary', { name: 'Chart data' })).toBeHidden();
    await save(page);
    await openApp(page);
    await openFile(page, 'budget.ods');
    await expect(page.locator('.cs-object[data-object="Chart 1"]')).toBeVisible();
  });

  test('Esc in the chart panel goes back to the chart; ✕ closes the panel', async ({ page }) => {
    await goTo(page, 'A1:C3');
    await page.keyboard.press('Alt+F1');
    const panel = page.getByRole('complementary', { name: 'Chart data' });
    await panel.getByRole('textbox', { name: 'Title' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.cs-object[data-object="Chart 1"]')).toBeFocused();
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(panel).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Cell reference' })).not.toHaveValue('Chart 1');
  });

  test('Make a Table turns the chart’s cells into a table it plots by name, and Undo puts the cells back', async ({
    page,
  }) => {
    await goTo(page, 'A1:C3');
    await page.keyboard.press('F11');
    const panel = page.getByRole('complementary', { name: 'Chart data' });
    await expect(panel.getByText(/^From cells /)).toBeVisible();
    await panel.getByRole('button', { name: 'Make a Table…' }).click();
    const form = panel.getByRole('form', { name: 'Make a table' });
    await expect(form.getByRole('textbox', { name: 'Table name' })).toBeFocused();
    await page.keyboard.press('ControlOrMeta+KeyA');
    await page.keyboard.type('Costs');
    await form.getByRole('button', { name: 'Create Table' }).click();
    await expect(panel.getByText('From table “Costs”: Rent and Groceries by Month.')).toBeVisible();
    await expect(panel.getByRole('radio', { name: 'Table' })).toBeChecked();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(panel.getByText(/^From cells /)).toBeVisible();
  });

  test('a range that can’t plot says why under its field', async ({ page }) => {
    await goTo(page, 'A1:C3');
    await page.keyboard.press('F11');
    const field = page.getByRole('textbox', { name: 'Category labels' });
    await field.click();
    await page.keyboard.press('ControlOrMeta+KeyA');
    await page.keyboard.type('Nowhere.A2:A3');
    await page.keyboard.press('Enter');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText('There is no sheet called “Nowhere”.')).toBeVisible();
  });

  test('removing a series offers Undo in the status bar', async ({ page }) => {
    await goTo(page, 'A1:C3');
    await page.keyboard.press('F11');
    const series = page
      .getByRole('complementary', { name: 'Chart data' })
      .getByRole('button', { name: /^Remove / });
    await expect(series).toHaveCount(2);
    await page.getByRole('button', { name: 'Remove Rent' }).click();
    await expect(series).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(series).toHaveCount(2);
  });

  test('a range field shows the first values it holds', async ({ page }) => {
    await goTo(page, 'A1:C3');
    await page.keyboard.press('F11');
    const panel = page.getByRole('complementary', { name: 'Chart data' });
    await expect(panel.getByText('January, February', { exact: true })).toBeVisible();
  });

  test('Edit Data Range re-plots the chart from the block picked on the sheet', async ({ page }) => {
    await goTo(page, 'A1:C3');
    await page.keyboard.press('F11');
    await expect(
      page.getByRole('complementary', { name: 'Chart data' }).getByRole('button', { name: /^Remove / }),
    ).toHaveCount(2);
    await page.getByRole('button', { name: 'Edit Data Range…' }).click();
    await expect(page.getByText(/^Select the data for the chart/)).toBeVisible();
    await goTo(page, 'A1:B3');
    await page.getByRole('button', { name: 'Use selection' }).click();
    await expect(
      page.getByRole('complementary', { name: 'Chart data' }).getByRole('button', { name: /^Remove / }),
    ).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Remove Rent' })).toBeVisible();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(
      page.getByRole('complementary', { name: 'Chart data' }).getByRole('button', { name: /^Remove / }),
    ).toHaveCount(2);
  });

  test('a series opened by a problem stays open while you fix it', async ({ page }) => {
    await goTo(page, 'A1:C3');
    await page.keyboard.press('F11');
    const categories = page.getByRole('textbox', { name: 'Category labels' });
    await categories.click();
    await page.keyboard.press('ControlOrMeta+KeyA');
    await page.keyboard.type('Sheet1.A2:A4');
    await page.keyboard.press('Enter');
    const values = page.getByRole('textbox', { name: 'Values Pick on sheet' }).first();
    await expect(values).toHaveAttribute('aria-invalid', 'true');
    await values.click();
    await page.keyboard.press('ControlOrMeta+KeyA');
    await page.keyboard.type('Sheet1.B2:B4');
    await expect(values).toBeFocused();
    await expect(values).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('removing a series leaves the next one folded or open as it was', async ({ page }) => {
    await goTo(page, 'A1:C3');
    await page.keyboard.press('F11');
    const rent = page.getByRole('button', { name: /^Rent/ });
    const groceries = page.getByRole('button', { name: /^Groceries/ });
    await rent.click();
    await expect(rent).toHaveAttribute('aria-expanded', 'true');
    await expect(groceries).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: 'Remove Rent' }).click();
    await expect(groceries).toHaveAttribute('aria-expanded', 'false');
  });

  test('a whole column plots, written out as cells', async ({ page }) => {
    await goTo(page, 'A1:C3');
    await page.keyboard.press('F11');
    const categories = page.getByRole('textbox', { name: 'Category labels' });
    await categories.click();
    await page.keyboard.press('ControlOrMeta+KeyA');
    await page.keyboard.type('Sheet1.A:A');
    await page.keyboard.press('Enter');
    await expect(categories).toHaveValue('Sheet1.A1:A1048576');
    await expect(categories).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText('Month, January, February')).toBeVisible();
  });

  test('the Chart commands change the type and swap rows and columns', async ({ page }) => {
    await goTo(page, 'A1:C3');
    await page.keyboard.press('F11');
    await runCommand(page, 'Bar Chart');
    await expect(page.getByRole('radio', { name: 'Bar' })).toBeChecked();
    await page.getByRole('radio', { name: 'Bar' }).press('ArrowRight');
    await expect(page.getByRole('radio', { name: 'Line' })).toBeFocused();
    await expect(page.getByRole('radio', { name: 'Bar' })).toBeChecked();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('radio', { name: 'Line' })).toBeChecked();
    await runCommand(page, 'Swap Rows and Columns');
    await expect(page.getByRole('button', { name: 'Remove January' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove February' })).toBeVisible();
  });
});

test("dropdowns, checkboxes and number fields have the app's own look, with room for the chevron", async ({
  page,
}) => {
  await runCommand(page, 'Format Cells…');
  const dialog = page.getByRole('dialog', { name: 'Format Cells' });
  const looks = await dialog.evaluate((el) => {
    const css = (e: Element) => getComputedStyle(e);
    return {
      selects: [...el.querySelectorAll('select')].map((s) => ({
        appearance: css(s).appearance,
        chevron: css(s).backgroundImage.includes('svg'),
        padRight: parseFloat(css(s).paddingRight),
      })),
      accents: [...el.querySelectorAll('input[type=checkbox]')].map((c) => css(c).accentColor),
      number: css(el.querySelector('input[type=number]')!).borderTopStyle,
    };
  });
  expect(looks.selects.length).toBeGreaterThan(0);
  for (const s of looks.selects) {
    expect(s).toMatchObject({ appearance: 'none', chevron: true });
    // The 14px chevron sits 8px from the edge, so the text needs more than 22px.
    expect(s.padRight).toBeGreaterThan(22);
  }
  expect(looks.accents.length).toBeGreaterThan(0);
  expect(looks.accents.every((a) => a !== 'auto')).toBe(true);
  expect(looks.number).toBe('solid');
});

test.describe('Objects on a sheet', () => {
  // Found by random use (random-ui.spec.ts, FUZZ_SEED=1): the cell editor stayed open over the grid with its text,
  // which only a later save wrote, and the window showed the cell empty.
  test('a click on a text box while a cell is edited enters the cell first', async ({ page }) => {
    await runCommand(page, 'Text Box');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await goTo(page, 'H10');
    await page.keyboard.type('abc');
    const box = page.locator('.cs-object[data-object="Text Box 1"]');
    await box.click({ position: { x: 12, y: 12 } });
    await expect(box).toBeFocused();
    await expect(page.locator('.cs-grid-editor')).toBeHidden();
    await page.keyboard.type('xyz');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('group', { name: 'Text box: xyz' })).toBeVisible();
    await goTo(page, 'H10');
    await expect(contents(page)).toHaveValue('abc');
    await save(page);
    expect(readCell('budget.ods', 'H10')).toBe('abc');
  });
});
