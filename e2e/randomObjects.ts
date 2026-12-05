// The object half of random use (random-ui.spec.ts): charts and text boxes inserted, selected, dragged, resized,
// nudged, duplicated, deleted, layered, typed into and formatted, the way a person does it with a mouse and keys,
// and what the window shows of them for the check after a reload.
import type { Page } from '@playwright/test';
import { expect } from './fixtures.ts';
import type { Random } from './randomOps.ts';

/** The keys that mean something to a selected object or a text box being edited. */
const OBJECT_KEYS = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Shift+ArrowLeft',
  'Shift+ArrowDown',
  'Tab',
  'Shift+Tab',
  'Escape',
  'Enter',
  'F2',
  'Delete',
  'Backspace',
  'ControlOrMeta+KeyD',
  'ControlOrMeta+BracketRight',
  'ControlOrMeta+BracketLeft',
  'ControlOrMeta+Shift+BracketRight',
  'ControlOrMeta+Shift+BracketLeft',
  'ControlOrMeta+KeyZ',
  'ControlOrMeta+Shift+KeyZ',
  'ControlOrMeta+KeyS',
];

/** What typing into a text box presses besides letters: new paragraphs, line breaks, formatting, selections. */
const TEXT_KEYS = [
  'Enter',
  'Shift+Enter',
  'Backspace',
  'Delete',
  'Shift+ArrowLeft',
  'Shift+ArrowRight',
  'ArrowLeft',
  'ArrowUp',
  'Home',
  'End',
  'ControlOrMeta+KeyB',
  'ControlOrMeta+KeyI',
  'ControlOrMeta+KeyU',
  'ControlOrMeta+Shift+Digit8',
  'ControlOrMeta+KeyA',
  'ControlOrMeta+KeyZ',
  'ControlOrMeta+Shift+KeyZ',
];

/** The ⌘K entries that work on objects, run by clicking the entry with exactly this title. */
const OBJECT_COMMANDS = [
  'Chart',
  'Text Box',
  'Select Objects',
  'Duplicate',
  'Delete Object',
  'Bring to Front',
  'Bring Forward',
  'Send Backward',
  'Send to Back',
  'Edit Text',
  'Bold',
  'Italic',
  'Underline',
  'Bullets',
  'Center',
  'Align Right',
  'Align Left',
];

interface ShownObject {
  readonly name: string;
  /** A text box, which the layer labels a group (a chart or a picture is an image). */
  readonly textBox: boolean;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The objects on screen, back to front, with their boxes in page px. */
async function onScreen(page: Page): Promise<ShownObject[]> {
  return page.locator('.cs-object').evaluateAll((els) =>
    els.flatMap((el) => {
      const r = el.getBoundingClientRect();
      // Only what a pointer can reach: inside the window and not hidden behind a dialog or the headers.
      const x = r.left + Math.min(r.width / 2, 12);
      const y = r.top + Math.min(r.height / 2, 12);
      if (r.width < 4 || r.height < 4 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return [];
      if (!el.contains(document.elementFromPoint(x, y))) return [];
      const name = (el as HTMLElement).dataset['object']!;
      return [{ name, textBox: el.getAttribute('role') === 'group', x, y, width: r.width, height: r.height }];
    }),
  );
}

/** Open ⌘K, type `title` (the menu lists only some entries until then) and click the entry with that title, if it is enabled. */
async function command(page: Page, title: string): Promise<string> {
  await page.keyboard.press('ControlOrMeta+KeyK');
  const menu = page.getByRole('dialog', { name: 'Command menu' });
  const opened = await menu
    .getByRole('combobox')
    .waitFor({ timeout: 1000 })
    .then(
      () => true,
      () => false,
    );
  if (!opened) return `command menu did not open for ${title}`;
  await page.keyboard.type(title);
  const index = await menu
    .getByRole('option')
    .evaluateAll(
      (items, wanted) =>
        items.findIndex(
          (item) =>
            (item.querySelector(':scope > span:not([class])') ?? item).textContent?.trim() === wanted &&
            item.getAttribute('aria-disabled') !== 'true',
        ),
      title,
    );
  if (index < 0) {
    await page.keyboard.press('Escape');
    return `no enabled ${title}`;
  }
  const clicked = await menu
    .getByRole('option')
    .nth(index)
    .click({ timeout: 1000 })
    .then(
      () => true,
      () => false,
    );
  return clicked ? `command ${title}` : `command menu was replaced before ${title}`;
}

/** A drag from `from` by `dx`, `dy`, in a few moves as a hand makes it. */
async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
  await page.mouse.up();
}

/** Text a person types into a box, with the keys that make paragraphs, line breaks and formatting. */
async function typeInBox(page: Page, random: Random): Promise<string> {
  const done: string[] = [];
  for (let i = 1 + random.int(5); i > 0; i--) {
    if (random.chance(0.5)) {
      const text = random.text(6).replace(/[\r\n\t]/g, ' ');
      await page.keyboard.type(text);
      done.push(JSON.stringify(text));
    } else {
      const key = random.pick(TEXT_KEYS);
      await page.keyboard.press(key);
      done.push(key);
    }
  }
  return done.join(' ');
}

/** One random thing done to the objects on the sheet. Returns what was done, for the failure log. */
export async function randomObjectAction(page: Page, random: Random): Promise<string> {
  // A person closes a dialog before working on the sheet behind it.
  if ((await page.locator('[role=dialog], [role=alertdialog]').count()) > 0) {
    await page.keyboard.press('Escape');
    return 'Escape, to get to the sheet';
  }
  const shown = await onScreen(page);
  const target = shown.length > 0 ? random.pick(shown) : null;
  switch (random.int(10)) {
    case 0:
      return command(page, random.pick(['Chart', 'Text Box']));
    case 1: {
      // Insert ▸ Text Box with the mouse: drag out a box, or click for the default one.
      const grid = await page.getByRole('grid', { name: 'Spreadsheet' }).boundingBox();
      const opened = await command(page, 'Text Box');
      const draw = page.locator('.cs-objects-draw');
      if (!grid || (await draw.count()) === 0) return opened;
      const at = { x: grid.x + 80 + random.int(300), y: grid.y + 40 + random.int(200) };
      if (random.chance(0.5)) await page.mouse.click(at.x, at.y);
      else await drag(page, at, 20 + random.int(200), 10 + random.int(120));
      return `${opened}, drawn at ${at.x},${at.y}`;
    }
    case 2: {
      if (!target) return command(page, 'Select Objects');
      // Shift-click adds the object to the selection, or takes it out.
      const shift = random.chance(0.2);
      if (shift) await page.keyboard.down('Shift');
      await page.mouse.click(target.x, target.y);
      if (shift) await page.keyboard.up('Shift');
      return `${shift ? 'Shift+' : ''}click ${target.name}`;
    }
    case 3: {
      if (!target) return 'no object to drag';
      const dx = random.int(240) - 120;
      const dy = random.int(160) - 80;
      await drag(page, target, dx, dy);
      return `drag ${target.name} by ${dx},${dy}`;
    }
    case 4: {
      if (!target) return 'no object to resize';
      await page.mouse.click(target.x, target.y);
      const handles = page.locator(`.cs-object[data-object="${target.name}"] .cs-object-handle`);
      const count = await handles.count();
      if (count === 0) return `${target.name} shows no handles`;
      const h = await handles.nth(random.int(count)).boundingBox();
      if (!h) return `${target.name}'s handle is off screen`;
      const dx = random.int(200) - 100;
      const dy = random.int(160) - 80;
      if (random.chance(0.3)) await page.keyboard.down('Shift');
      await drag(page, { x: h.x + h.width / 2, y: h.y + h.height / 2 }, dx, dy);
      await page.keyboard.up('Shift');
      return `resize ${target.name} by ${dx},${dy}`;
    }
    case 5: {
      // Type into a text box: Enter on a selected one, a double-click, or straight on if one is being edited.
      const boxes = shown.filter((o) => o.textBox);
      const editing = await page.getByRole('textbox', { name: 'Text box text' }).count();
      let how = 'typing on';
      if (!editing && boxes.length > 0) {
        const box = random.pick(boxes);
        if (random.chance(0.5)) {
          await page.mouse.dblclick(box.x, box.y);
          how = `double-click ${box.name}`;
        } else {
          await page.mouse.click(box.x, box.y);
          await page.keyboard.press(random.pick(['Enter', 'F2']));
          how = `edit ${box.name}`;
        }
      }
      return `${how}: ${await typeInBox(page, random)}`;
    }
    case 6:
    case 7: {
      const key = random.pick(OBJECT_KEYS);
      await page.keyboard.press(key);
      return `key ${key}`;
    }
    default:
      return command(page, random.pick(OBJECT_COMMANDS));
  }
}

/** Each object the window shows on the current sheet: its name, label, text and frame, back to front. */
export async function shownObjects(page: Page): Promise<{ name: string; label: string; text: string }[]> {
  return page.locator('.cs-object').evaluateAll((els) =>
    els.map((el) => ({
      name: (el as HTMLElement).dataset['object'] ?? '',
      label: el.getAttribute('aria-label') ?? '',
      text: [...el.querySelectorAll('.cs-tb-p')].map((p) => (p as HTMLElement).innerText).join('¶'),
    })),
  );
}

/** Each object's size in sheet px, from the content box the layer scales. */
export async function objectSizes(page: Page): Promise<number[]> {
  return page
    .locator('.cs-object-content')
    .evaluateAll((els) =>
      els.flatMap((el) => [
        parseFloat((el as HTMLElement).style.width),
        parseFloat((el as HTMLElement).style.height),
      ]),
    );
}

/** Whether two lists of sizes match within the 0.001 cm a file keeps. */
export function expectSameSizes(after: number[], before: number[]): void {
  expect(after.length, 'as many objects').toBe(before.length);
  for (const [i, value] of before.entries())
    expect(Math.abs(after[i]! - value), `object ${Math.floor(i / 2)}'s size`).toBeLessThan(0.05);
}

/** Object names on the page that appear twice, which the layer would mix up. */
export async function duplicateObjectNames(page: Page): Promise<string[]> {
  const names = await page
    .locator('.cs-object')
    .evaluateAll((els) => els.map((el) => ((el as HTMLElement).dataset['object'] ?? '').toLowerCase()));
  return names.filter((name, i) => names.indexOf(name) !== i);
}
