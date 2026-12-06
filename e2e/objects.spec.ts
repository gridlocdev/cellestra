// Objects on a sheet (PRD §8.21): selecting, moving, resizing, layering, the clipboard and the keyboard,
// on objects.ods, a file LibreOffice made with a chart, a text frame, a picture and a shape.
import type { Locator, Page } from '@playwright/test';
import { expect, openApp, openFile, runCommand, save, test } from './fixtures.ts';

const nameBox = (page: Page) => page.getByRole('textbox', { name: 'Cell reference' });
const object = (page: Page, name: string) => page.locator(`.cs-object[data-object="${name}"]`);
const chart = (page: Page) => object(page, 'Sales chart');

async function box(target: Locator) {
  const b = await target.boundingBox();
  if (!b) throw new Error('not on screen');
  return b;
}

/** The objects back to front, as the layer draws them. */
async function order(page: Page): Promise<string[]> {
  return page
    .locator('.cs-object')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['object']!));
}

test.describe('Objects on a sheet', () => {
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await openApp(page);
    await openFile(page, 'objects.ods');
  });

  test('a file’s chart, text box, picture and shape show over the grid, labelled for a screen reader', async ({
    page,
  }) => {
    await expect(page.getByRole('img', { name: 'Chart: Sales, column chart' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Text box: Hello world' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Picture: Logo' })).toBeVisible();
    expect(await order(page)).toEqual(['Box', 'Sales chart', 'Note', 'Logo']);
  });

  test('a click selects an object, the Name Box names it, and Esc goes back to the cells', async ({
    page,
  }) => {
    await chart(page).click();
    await expect(chart(page)).toBeFocused();
    await expect(nameBox(page)).toHaveValue('Sales chart');
    await expect(chart(page)).toHaveClass(/cs-object-selected/);
    await page.keyboard.press('Escape');
    await expect(nameBox(page)).toHaveValue('A1');
    await expect(chart(page)).not.toHaveClass(/cs-object-selected/);
  });

  test('the chart panel’s Labels stay open while Show legend is ticked inside them', async ({ page }) => {
    await chart(page).click();
    const panel = page.getByRole('complementary', { name: 'Chart data' });
    // The file's chart hides its legend, so Labels opens to show it.
    const labels = panel.locator('details.cs-chart-more');
    await expect(labels).toHaveAttribute('open', '');
    const legend = panel.getByRole('checkbox', { name: 'Show legend' });
    await legend.click();
    await expect(legend).toBeChecked();
    await expect(labels).toHaveAttribute('open', '');
    // Folded by hand, it stays folded through an edit.
    await labels.locator('summary').click();
    await expect(labels).not.toHaveAttribute('open', '');
    await panel.getByRole('textbox', { name: 'Title' }).fill('Sales by region');
    await panel.getByRole('textbox', { name: 'Title' }).press('Enter');
    await expect(labels).not.toHaveAttribute('open', '');
  });

  test('a click on a cell takes the selection back from an object', async ({ page }) => {
    await chart(page).click();
    const grid = await box(page.getByRole('grid'));
    await page.mouse.click(grid.x + 100, grid.y + 400);
    await expect(chart(page)).not.toHaveClass(/cs-object-selected/);
  });

  test('dragging moves an object as one undo step', async ({ page }) => {
    const before = await box(chart(page));
    await page.mouse.move(before.x + 40, before.y + 40);
    await page.mouse.down();
    await page.mouse.move(before.x + 80, before.y + 100, { steps: 5 });
    await page.mouse.up();
    const after = await box(chart(page));
    expect(Math.round(after.x - before.x)).toBe(40);
    expect(Math.round(after.y - before.y)).toBe(60);
    await page.keyboard.press('ControlOrMeta+KeyZ');
    const undone = await box(chart(page));
    expect(Math.round(undone.x)).toBe(Math.round(before.x));
    expect(Math.round(undone.y)).toBe(Math.round(before.y));
  });

  test('a corner handle resizes, Shift keeping the proportions', async ({ page }) => {
    await chart(page).click();
    const before = await box(chart(page));
    const handle = chart(page).locator('.cs-object-handle').nth(4); // se
    const h = await box(handle);
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.keyboard.down('Shift');
    await page.mouse.move(h.x + h.width / 2 + 100, h.y + h.height / 2 + 10, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    const after = await box(chart(page));
    expect(Math.round(after.x)).toBe(Math.round(before.x));
    expect(after.width).toBeGreaterThan(before.width + 90);
    expect(after.width / after.height).toBeCloseTo(before.width / before.height, 1);
  });

  test('arrow keys nudge the selection, and a run of presses undoes in one step', async ({ page }) => {
    await chart(page).click();
    const before = await box(chart(page));
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    const after = await box(chart(page));
    const z = (await box(chart(page))).width / 393.07; // drawn size per px at this zoom
    expect(after.x - before.x).toBeGreaterThan(2 * z);
    expect(after.y - before.y).toBeGreaterThan(9 * z);
    await page.keyboard.press('ControlOrMeta+KeyZ');
    const undone = await box(chart(page));
    expect(Math.round(undone.x)).toBe(Math.round(before.x));
    expect(Math.round(undone.y)).toBe(Math.round(before.y));
    // The cell cursor stayed where it was.
    await page.keyboard.press('Escape');
    await expect(nameBox(page)).toHaveValue('A1');
  });

  test('Tab moves between objects back to front; Delete removes one and undo brings it back', async ({
    page,
  }) => {
    await runCommand(page, 'Select Objects');
    await expect(nameBox(page)).toHaveValue('Box');
    await page.keyboard.press('Tab');
    await expect(nameBox(page)).toHaveValue('Sales chart');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(nameBox(page)).toHaveValue('Logo');
    await page.keyboard.press('Delete');
    expect(await order(page)).toEqual(['Box', 'Sales chart', 'Note']);
    await page.keyboard.press('ControlOrMeta+KeyZ');
    expect(await order(page)).toEqual(['Box', 'Sales chart', 'Note', 'Logo']);
  });

  test('the Name Box selects an object by name', async ({ page }) => {
    await nameBox(page).click();
    await page.keyboard.press('ControlOrMeta+KeyA');
    await page.keyboard.type('note');
    await page.keyboard.press('Enter');
    await expect(object(page, 'Note')).toBeFocused();
    await expect(nameBox(page)).toHaveValue('Note');
  });

  test('⌘D duplicates, the order commands layer, and grid commands wait while an object is selected', async ({
    page,
  }) => {
    await chart(page).click();
    await page.keyboard.press('ControlOrMeta+KeyD');
    await expect(nameBox(page)).toHaveValue('Chart 1');
    expect(await order(page)).toEqual(['Box', 'Sales chart', 'Note', 'Logo', 'Chart 1']);
    await page.keyboard.press('ControlOrMeta+Shift+BracketLeft');
    expect(await order(page)).toEqual(['Chart 1', 'Box', 'Sales chart', 'Note', 'Logo']);
    await page.keyboard.press('ControlOrMeta+BracketRight');
    expect(await order(page)).toEqual(['Box', 'Chart 1', 'Sales chart', 'Note', 'Logo']);
    await page.keyboard.press('ControlOrMeta+KeyK');
    const menu = page.getByRole('dialog', { name: 'Command menu' });
    await expect(menu.getByRole('combobox')).toBeFocused();
    await page.keyboard.type('Bold');
    await expect(menu.getByRole('option', { name: /^Bold/ })).toHaveAttribute('aria-disabled', 'true');
  });

  test('copy and paste make a copy beside the original', async ({ page }) => {
    await chart(page).click();
    await page.keyboard.press('ControlOrMeta+KeyC');
    await page.keyboard.press('ControlOrMeta+KeyV');
    await expect(nameBox(page)).toHaveValue('Chart 1');
    const a = await box(chart(page));
    const b = await box(object(page, 'Chart 1'));
    expect(b.x).toBeGreaterThan(a.x);
    expect(b.y).toBeGreaterThan(a.y);
  });

  test('copy puts a PNG of a chart, at its size, on the clipboard beside its name for other apps', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await chart(page).click();
    const size = await box(chart(page));
    await page.keyboard.press('ControlOrMeta+KeyC');
    const read = () =>
      page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        if (!item?.types.includes('image/png')) return null;
        const image = await createImageBitmap(await item.getType('image/png'));
        const text = await (await item.getType('text/plain')).text();
        return { width: image.width, height: image.height, ratio: window.devicePixelRatio, text };
      });
    await expect.poll(read).not.toBeNull();
    const png = (await read())!;
    expect(png.text).toBe('Sales chart');
    // As big as the chart looks at 100% zoom, the zoom this file opens at.
    await expect(page.getByTitle('Zoom')).toContainText('100%');
    expect(Math.abs(png.width - size.width * png.ratio)).toBeLessThanOrEqual(png.ratio * 1.5);
    expect(Math.abs(png.height - size.height * png.ratio)).toBeLessThanOrEqual(png.ratio * 1.5);
    // Our own paste still knows the chart by the text beside the picture.
    await page.keyboard.press('ControlOrMeta+KeyV');
    await expect(nameBox(page)).toHaveValue('Chart 1');
  });

  test('copy puts a text box’s text on the clipboard, and paste still pastes the box', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const note = page.getByRole('group', { name: 'Text box: Hello world' });
    await note.click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('ControlOrMeta+KeyC');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Hello world');
    await page.keyboard.press('ControlOrMeta+KeyV');
    await expect(page.getByRole('group', { name: 'Text box: Hello world' })).toHaveCount(2);
  });

  test('right-click opens the object’s menu', async ({ page }) => {
    await chart(page).click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Object actions' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Bring to Front' }).click();
    expect((await order(page)).at(-1)).toBe('Sales chart');
  });

  test('a moved object is saved where it was put', async ({ page }) => {
    await chart(page).click();
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowDown');
    const moved = await box(chart(page));
    await save(page);
    await openFile(page, 'objects.ods');
    const reopened = await box(chart(page));
    expect(Math.abs(reopened.y - moved.y)).toBeLessThan(1);
  });
});
