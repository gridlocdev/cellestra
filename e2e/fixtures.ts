// Shared scenario setup. `seed('basic')` replaces .e2e-data with a copy of e2e/fixtures/basic,
// so each test starts from known files and nothing one test writes leaks into the next.
// Every page runs on a clock that starts at NOW and keeps going, so dates read the same on every run;
// `page.clock.runFor(ms)` moves it on, which checks a timer (auto-save, the NAS change check) without waiting for it.
//
// The grid draws on a canvas, so a cell is read the way a keyboard user reads it: go to it with the Name Box,
// then read the formula bar.
import { expect, test as base, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { NOW, seedData } from './server.ts';

export { expect };
export { DATA, NOW, readCell, readSheets, seedData, writeCells } from './server.ts';

export const test = base.extend<{ seed: (fixture: string) => void }>({
  page: async ({ page }, use) => {
    await page.clock.install({ time: NOW });
    await use(page);
  },
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixture names from this pattern.
  seed: async ({}, use) => {
    await use(seedData);
  },
});

/** Open the app the way a user does and wait until it has drawn: a key pressed sooner goes nowhere. */
export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('main').waitFor();
}

/**
 * Failed requests the app expects and handles, by status, method and URL. Everything else that fails is an error.
 */
const EXPECTED: readonly { status: number; method: string; url: RegExp }[] = [];

/**
 * Collect what went wrong on the page: uncaught errors, console errors and failed requests. The browser's own
 * "Failed to load resource" line names no URL, so the request is reported instead, with its URL.
 */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      errors.push(message.text());
    }
  });
  page.on('response', (response) => {
    const status = response.status();
    const method = response.request().method();
    const url = response.url();
    if (
      status >= 400 &&
      !EXPECTED.some((e) => e.status === status && e.method === method && e.url.test(url))
    ) {
      errors.push(`${status} ${method} ${url}`);
    }
  });
  return errors;
}

/**
 * Run a command from ⌘K by its name. Type the way a person does: wait until focus is in the field, then use the
 * keyboard. `fill()` right after a field appears can land before the component has set itself up, and be lost.
 */
export async function runCommand(page: Page, name: string): Promise<void> {
  await page.keyboard.press('ControlOrMeta+KeyK');
  const menu = page.getByRole('dialog', { name: 'Command menu' });
  await expect(menu.getByRole('combobox')).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
}

/**
 * Hold a finger on the middle of `target` (or on a point of the page) for a long press, then lift it. The clock moves on instead of
 * waiting. The page must be a touch screen (`hasTouch`).
 */
export async function hold(page: Page, target: Locator | { x: number; y: number }): Promise<void> {
  let point = target as { x: number; y: number };
  if ('boundingBox' in target) {
    const box = await target.boundingBox();
    if (!box) throw new Error('hold: the target is not on screen');
    point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  if (!isChromium(page)) {
    // Playwright drives a finger past a tap only in Chromium. Elsewhere (WebKit) the finger's pointer events
    // go to what is under it, which is all a long press listens to.
    await finger(page, 'pointerdown', point);
    await page.clock.runFor(600);
    await finger(page, 'pointerup', point);
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await page.clock.runFor(600);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** Whether the page runs in Chromium, the one browser where Playwright can drive touches beyond a tap. */
export function isChromium(page: Page): boolean {
  return page.context().browser()?.browserType().name() === 'chromium';
}

/** Let the page read and write the clipboard, which is the browser's own in a headless run. WebKit asks only about reading. */
export async function allowClipboard(context: BrowserContext): Promise<void> {
  const chromium = context.browser()?.browserType().name() === 'chromium';
  await context.grantPermissions(chromium ? ['clipboard-read', 'clipboard-write'] : ['clipboard-read']);
}

/** A finger's pointer event at `point`, sent to whatever is there. */
async function finger(page: Page, type: 'pointerdown' | 'pointerup', point: { x: number; y: number }) {
  await page.evaluate(
    ({ type, x, y }) => {
      const target = document.elementFromPoint(x, y);
      if (!target) throw new Error(`hold: nothing at ${x}, ${y}`);
      const down = type === 'pointerdown';
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 1,
          pointerType: 'touch',
          isPrimary: true,
          clientX: x,
          clientY: y,
          button: 0,
          buttons: down ? 1 : 0,
        }),
      );
    },
    { type, ...point },
  );
}

/**
 * Open a workbook from the E2E folder with Open… (⌘O), the way a user picks it from the NAS: a click and
 * Open, or on a touch screen one tap.
 */
export async function openFile(page: Page, name: string): Promise<void> {
  await page.keyboard.press('ControlOrMeta+KeyO');
  const dialog = page.getByRole('dialog', { name: 'Open from NAS' });
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
    await dialog.getByRole('option', { name }).tap();
  } else {
    await dialog.getByRole('option', { name }).click();
    await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  }
  await expect(dialog).toBeHidden();
  await expect(page).toHaveTitle(`${name} — Cellestra`);
}

/** Select a cell by typing its address in the Name Box, as a keyboard user does. */
export async function goTo(page: Page, cell: string): Promise<void> {
  const nameBox = page.getByRole('textbox', { name: 'Cell reference' });
  await nameBox.click();
  await expect(nameBox).toBeFocused();
  await page.keyboard.press('ControlOrMeta+KeyA');
  await page.keyboard.type(cell);
  await page.keyboard.press('Enter');
  await expect(nameBox).toHaveValue(cell);
}

/** Type into a cell and press Enter. */
export async function enter(page: Page, cell: string, text: string): Promise<void> {
  await goTo(page, cell);
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

/** The formula bar, which shows what the selected cell holds: its text, number or formula. */
export function contents(page: Page) {
  return page.getByRole('textbox', { name: 'Cell contents' });
}

/** Save with ⌘S and wait until the window says nothing is unsaved. */
export async function save(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+KeyS');
  await expect(page).not.toHaveTitle(/^• /);
}

/**
 * Controls in `layer` a finger can't reliably hit: buttons, fields, list rows and options under 44 px tall or
 * wide (PRD §6.9). A checkbox or radio inside a label counts as its label.
 */
export async function smallTargets(layer: Locator): Promise<string[]> {
  return layer.evaluate((root) => {
    const TARGETS =
      'button, input:not([type="checkbox"], [type="radio"], [type="hidden"]), select, textarea, summary, [role="option"], [role="row"], [role="menuitem"], [role="tab"], label:has(> input[type="checkbox"], > input[type="radio"])';
    const found: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>(TARGETS)) {
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.height >= 43.5 && box.width >= 43.5) continue;
      const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 24) ?? '';
      const cls = el.className ? `.${String(el.className).trim().split(/\s+/).join('.')}` : '';
      found.push(
        `${el.tagName.toLowerCase()}${cls} "${name}" is ${Math.round(box.width)}×${Math.round(box.height)}`,
      );
    }
    return found;
  });
}

/**
 * Visible text under the touch-screen floors: 16 px for reading text (menu entries, list options, rows, list items),
 * 12 px for everything else. Run it on a touch-screen page with each menu, sheet and dialog open, and expect `[]`.
 * Sizes are computed, so a `rem` that is too small counts the same as a `px`.
 */
export async function smallText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const READING = '[role^="menuitem"], [role="option"], [role="row"], [role="listitem"], li';
    const found: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const el = node.parentElement;
      if (!text || !el || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const box = el.getBoundingClientRect();
      if (box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      const floor = el.closest(READING) ? 16 : 12;
      if (size < floor) {
        const name = `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ').join('.')}` : ''}`;
        found.push(`${name} "${text.slice(0, 30)}" is ${size}px, under ${floor}px`);
      }
    }
    return found;
  });
}
