// Text boxes (PRD §8.22): inserting one, typing in it, formatting its text and the box, undo, the clipboard,
// growing to fit, saving, and the same on a phone with a finger.
import type { Locator, Page } from '@playwright/test';
import { expect, openApp, openFile, runCommand, save, test } from './fixtures.ts';

const nameBox = (page: Page) => page.getByRole('textbox', { name: 'Cell reference' });
const object = (page: Page, name: string) => page.locator(`.cs-object[data-object="${name}"]`);
/** The text being typed in: the edited box's `contenteditable`. */
const editing = (page: Page) => page.getByRole('textbox', { name: 'Text box text' });
/** A text box's paragraphs' text, as drawn. */
const paragraphs = (target: Locator) =>
  target.locator('.cs-tb-p').evaluateAll((ps) =>
    ps.map((p) =>
      [...p.querySelectorAll('span > *, span')]
        .flatMap((n) => (n.nodeName === 'SPAN' ? [...n.childNodes] : []))
        .map((n) => (n.nodeName === 'BR' ? '\n' : (n.textContent ?? '')))
        .join(''),
    ),
  );

async function box(target: Locator) {
  const b = await target.boundingBox();
  if (!b) throw new Error('not on screen');
  return b;
}

/** Paste `data` into the text being edited, as the clipboard would. Chromium builds the event's DataTransfer. */
async function paste(page: Page, data: Record<string, string>): Promise<void> {
  await editing(page).evaluate((el, items) => {
    const transfer = new DataTransfer();
    for (const [type, value] of Object.entries(items)) transfer.setData(type, value);
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
    );
  }, data);
}

test.describe('Text boxes', () => {
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await openApp(page);
  });

  test('Insert ▸ Text Box from ⌘K types paragraphs and line breaks, Esc keeps it selected, undo takes the typing back in one step', async ({
    page,
  }) => {
    await openFile(page, 'empty.ods');
    await runCommand(page, 'Text Box');
    await expect(editing(page)).toBeFocused();
    await expect(nameBox(page)).toHaveValue('Text Box 1');
    await page.keyboard.type('First');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Second');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('still second');
    const tb = object(page, 'Text Box 1');
    expect(await paragraphs(tb)).toEqual(['First', 'Second\nstill second']);
    // ⌘Z while editing undoes typing inside the box.
    await page.keyboard.press('ControlOrMeta+KeyZ');
    expect(await paragraphs(tb)).toEqual(['First', 'Second\n']);
    await page.keyboard.press('ControlOrMeta+Shift+KeyZ');
    await page.keyboard.press('Escape');
    await expect(editing(page)).toHaveCount(0);
    await expect(tb).toBeFocused();
    await expect(tb).toHaveClass(/cs-object-selected/);
    await expect(page.getByRole('group', { name: 'Text box: First' })).toBeVisible();
    // The whole edit is one undo step; the next takes the box away.
    await page.keyboard.press('ControlOrMeta+KeyZ');
    expect(await paragraphs(tb)).toEqual(['']);
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect(tb).toHaveCount(0);
  });

  test('bold a word, the ribbon shows it at the caret, and save and reopen keep the text and its formatting', async ({
    page,
  }) => {
    await openFile(page, 'empty.ods');
    await runCommand(page, 'Text Box');
    await page.keyboard.type('Hello world');
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('ControlOrMeta+KeyB');
    const bold = page.getByRole('button', { name: 'Bold' });
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    // The first press collapses the selection to its start, the second moves into "Hello ".
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(bold).toHaveAttribute('aria-pressed', 'false');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    // With only a caret, the format applies to what is typed next.
    await page.keyboard.press('ControlOrMeta+KeyB');
    await expect(bold).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('ControlOrMeta+KeyI');
    await page.keyboard.type('!');
    await page.keyboard.press('Escape');
    const tb = object(page, 'Text Box 1');
    await expect(tb.locator('span[style*="font-weight: 700"]')).toHaveText('world');
    await expect(tb.locator('span[style*="italic"]')).toHaveText('!');
    await save(page);
    await openApp(page);
    await openFile(page, 'empty.ods');
    const reopened = object(page, 'Text Box 1');
    await expect(reopened.locator('span[style*="font-weight: 700"]')).toHaveText('world');
    await expect(reopened.locator('span[style*="italic"]')).toHaveText('!');
    expect(await paragraphs(reopened)).toEqual(['Hello world!']);
  });

  test('with a mouse, Text Box draws with a crosshair, a click makes the default box, and Esc cancels', async ({
    page,
  }) => {
    await openFile(page, 'empty.ods');
    const insert = async () => {
      await page.getByRole('tab', { name: 'Insert' }).click();
      await page.getByRole('button', { name: 'Text Box', exact: true }).click();
    };
    await insert();
    const draw = page.locator('.cs-objects-draw');
    await expect(draw).toBeFocused();
    // The pointer is still on the ribbon, where no crosshair shows: the button stays pressed and
    // the sheet says what to do.
    const button = page.getByRole('button', { name: 'Text Box', exact: true });
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    const hint = page.getByText('Drag on the sheet to draw a text box');
    await expect(hint).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(draw).toHaveCount(0);
    await expect(hint).toBeHidden();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.cs-object')).toHaveCount(0);

    await insert();
    const grid = await box(page.getByRole('grid'));
    await page.mouse.move(grid.x + 300, grid.y + 100);
    await page.mouse.down();
    await page.mouse.move(grid.x + 500, grid.y + 250, { steps: 5 });
    await page.mouse.up();
    await expect(editing(page)).toBeFocused();
    const drawn = await box(object(page, 'Text Box 1'));
    expect(Math.round(drawn.width)).toBe(200);
    expect(Math.round(drawn.height)).toBe(150);
    await page.keyboard.type('Drawn');
    await page.keyboard.press('Escape');

    await insert();
    await page.mouse.click(grid.x + 300, grid.y + 400);
    await expect(editing(page)).toBeFocused();
    const clicked = await box(object(page, 'Text Box 2'));
    const z = clicked.width / 192;
    expect(clicked.height / z).toBeCloseTo(96, 0);
  });

  test('editing a selected box shows the format at the caret in the ribbon', async ({ page }) => {
    await openFile(page, 'empty.ods');
    await runCommand(page, 'Text Box');
    await page.keyboard.type('Hello world');
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('ControlOrMeta+KeyB');
    await page.keyboard.press('Escape');
    const bold = page.getByRole('button', { name: 'Bold' });
    // The selected box's text is not all bold.
    await expect(bold).toHaveAttribute('aria-pressed', 'false');
    // Enter edits the same box with the caret at the start, in "Hello"; then it moves into the bold "world".
    await page.keyboard.press('Enter');
    await expect(editing(page)).toBeFocused();
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
    await expect(bold).toHaveAttribute('aria-pressed', 'false');
  });

  test('a double-click edits where it lands, a click outside ends the edit, Tab moves on, and an edit that changes nothing records nothing', async ({
    page,
  }) => {
    await openFile(page, 'objects.ods');
    const note = object(page, 'Note');
    // Enter on a selected box edits it; leaving it unchanged records nothing, so the file stays clean.
    await note.click({ position: { x: 12, y: 12 } });
    await page.keyboard.press('Enter');
    await expect(editing(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveTitle(/^• /);
    // Tab ends editing and selects the next object.
    await page.keyboard.press('F2');
    await page.keyboard.press('Tab');
    await expect(editing(page)).toHaveCount(0);
    await expect(nameBox(page)).toHaveValue('Logo');
    // Double-click just after "Hello".
    const hello = await note
      .locator('.cs-tb-p span')
      .first()
      .evaluate((span) => {
        const range = document.createRange();
        range.setStart(span.firstChild!, 0);
        range.setEnd(span.firstChild!, 5);
        const r = range.getBoundingClientRect();
        return { x: r.right, y: r.top + r.height / 2 };
      });
    await page.mouse.dblclick(hello.x, hello.y);
    await expect(editing(page)).toBeFocused();
    await page.keyboard.type(',');
    expect(await paragraphs(note)).toEqual(['Hello, world']);
    // A click on a cell ends the edit and selects the cell.
    const grid = await box(page.getByRole('grid'));
    await page.mouse.click(grid.x + 100, grid.y + 400);
    await expect(editing(page)).toHaveCount(0);
    await expect(note).not.toHaveClass(/cs-object-selected/);
    expect(await paragraphs(note)).toEqual(['Hello, world']);
    // The whole edit is one undo step.
    await page.keyboard.press('ControlOrMeta+KeyZ');
    expect(await paragraphs(note)).toEqual(['Hello world']);
    // Typing into a selected box replaces its text, as typing into a cell does.
    await note.click({ position: { x: 12, y: 12 } });
    await page.keyboard.type('New');
    await page.keyboard.press('Escape');
    expect(await paragraphs(note)).toEqual(['New']);
  });

  test('formatting a selected box applies to all its text in one step, and Format Text Box… sets its fill', async ({
    page,
  }) => {
    await openFile(page, 'objects.ods');
    const note = object(page, 'Note');
    await note.click({ position: { x: 12, y: 12 } });
    await page.keyboard.press('ControlOrMeta+KeyB');
    await expect(note.locator('span[style*="font-weight: 700"]')).toHaveText('Hello world');
    await runCommand(page, 'Center');
    await expect(note.locator('.cs-tb-p')).toHaveCSS('text-align', 'center');
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect(note.locator('.cs-tb-p')).toHaveCSS('text-align', 'left');
    await expect(note.locator('span[style*="font-weight: 700"]')).toHaveText('Hello world');

    await note.click({ button: 'right', position: { x: 12, y: 12 } });
    await page.getByRole('menuitem', { name: 'Format Text Box…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Format Text Box: Note' });
    await dialog.getByLabel('Fill', { exact: true }).selectOption('color');
    await dialog.getByLabel('Fill colour').fill('#ff8800');
    await dialog.getByLabel('Text sits').selectOption('bottom');
    await dialog.getByRole('button', { name: 'OK' }).click();
    await expect(dialog).toBeHidden();
    await expect(note.locator('.cs-tb')).toHaveCSS('background-color', 'rgb(255, 136, 0)');
    await expect(note.locator('.cs-tb')).toHaveClass(/cs-tb-bottom/);
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect(note.locator('.cs-tb')).not.toHaveCSS('background-color', 'rgb(255, 136, 0)');
  });

  test('paste keeps line breaks as paragraphs and only safe formatting from HTML, and the box grows to fit', async ({
    page,
  }) => {
    await openFile(page, 'empty.ods');
    await runCommand(page, 'Text Box');
    const tb = object(page, 'Text Box 1');
    const before = await box(tb);
    await paste(page, { 'text/plain': 'one\r\ntwo\nthree' });
    expect(await paragraphs(tb)).toEqual(['one', 'two', 'three']);
    await page.keyboard.press('Enter');
    await paste(page, {
      'text/html':
        '<p><b>Bold</b> <span style="color: rgb(255, 0, 0); font-size: 40px">red</span><img src="x.png" onerror="window.pwned=1"><script>window.pwned=1</script></p>',
      'text/plain': 'Bold red',
    });
    await expect(tb.locator('img, script')).toHaveCount(0);
    await expect(tb.locator('span[style*="font-weight: 700"]')).toHaveText('Bold');
    await expect(tb.locator('span[style*="color"]')).toHaveText('red');
    expect(await page.evaluate(() => 'pwned' in window)).toBe(false);
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter');
    await page.keyboard.type('last');
    const grown = await box(tb);
    expect(grown.height).toBeGreaterThan(before.height);
    await page.keyboard.press('Escape');
    expect((await box(tb)).height).toBeCloseTo(grown.height, 0);
    // The text and the growth are one undo step.
    await page.keyboard.press('ControlOrMeta+KeyZ');
    expect((await box(tb)).height).toBeCloseTo(before.height, 0);
    expect(await paragraphs(tb)).toEqual(['']);
  });
});

test.describe('Text boxes', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ seed, page }) => {
    seed('basic');
    await openApp(page);
  });

  test('on a phone, ⋯ inserts a text box, the toolbar holds its text commands, and Format… is a bottom sheet', async ({
    page,
  }) => {
    await openFile(page, 'empty.ods');
    const bar = page.getByRole('toolbar', { name: 'Commands' });
    await bar.getByRole('button', { name: 'All Commands' }).tap();
    const menu = page.getByRole('dialog', { name: 'Command menu' });
    await page.keyboard.type('Text Box');
    await menu
      .getByRole('option', { name: /^Text Box/ })
      .first()
      .tap();
    await expect(editing(page)).toBeFocused();
    await page.keyboard.type('Hi');
    const bold = bar.getByRole('button', { name: 'Bold' });
    expect((await box(bold)).height).toBeGreaterThanOrEqual(44);
    await bold.tap();
    await expect(editing(page)).toBeFocused();
    await page.keyboard.type(' there');
    const tb = object(page, 'Text Box 1');
    await expect(tb.locator('span[style*="font-weight: 700"]')).toHaveText(' there');
    await bar.getByRole('button', { name: 'Bullets' }).tap();
    await expect(tb.locator('.cs-tb-bullet')).toHaveCount(1);
    // The cell commands step aside while a text box is edited.
    await expect(bar.getByRole('button', { name: 'Merge Cells' })).toHaveCount(0);

    await bar.getByRole('button', { name: 'Format Text Box…' }).tap();
    const dialog = page.getByRole('dialog', { name: 'Format Text Box: Text Box 1' });
    const sheet = await box(dialog);
    expect(Math.round(sheet.y + sheet.height)).toBe(844);
    await dialog.getByLabel('Border', { exact: true }).selectOption('none');
    await dialog.getByRole('button', { name: 'Done' }).tap();
    await expect(dialog).toBeHidden();
    await expect(tb).toHaveClass(/cs-object-selected/);
    await expect(tb.locator('.cs-tb')).toHaveCSS('border-top-style', 'none');
  });
});
