// Drives the desktop app for the checks. The app is a native program around the system's web view, which
// Playwright can't attach to, so a debug build answers requests on its stdin (apps/desktop/src-tauri/src/checks.rs).
import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const BINARY = fileURLToPath(
  new URL(
    `../apps/desktop/src-tauri/target/debug/cellestra${process.platform === 'win32' ? '.exe' : ''}`,
    import.meta.url,
  ),
);

/** What a headless run would have shown (`HeadlessLog` in main.rs). */
export interface HeadlessLog {
  readonly opened_links: readonly string[];
  readonly dialogs: readonly string[];
  /** Files that would have gone into the system's recent documents. */
  readonly recent: readonly string[];
  /** What the mouse did on the title bar: 'drag' or 'double-click'. */
  readonly title_bar: readonly string[];
}

/** One menu of the menu bar, with its items' labels. */
export interface MenuInfo {
  readonly menu: string;
  readonly items: readonly string[];
}

export interface WindowInfo {
  readonly visible: boolean;
  readonly title: string;
  readonly width: number;
  readonly height: number;
  /** macOS only: the traffic lights, and what the system's window knows of the file. */
  readonly lights: {
    /** How far down the middle of the close button is. */
    readonly middle: number;
    readonly left: number;
    readonly edited: boolean;
    readonly file: string;
  };
}

interface Waiting {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

export class DesktopApp {
  readonly process: ChildProcess;
  stderr = '';
  readonly exited: Promise<number | null>;
  readonly #waiting = new Map<number, Waiting>();
  #next = 1;

  constructor(env: NodeJS.ProcessEnv, args: readonly string[] = [], cwd?: string) {
    this.process = spawn(BINARY, args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    this.process.stderr!.on('data', (chunk: Buffer) => (this.stderr += chunk.toString()));
    createInterface({ input: this.process.stdout! }).on('line', (line) => {
      const reply = JSON.parse(line) as { id: number; value?: unknown; error?: string };
      const waiting = this.#waiting.get(reply.id);
      this.#waiting.delete(reply.id);
      if (reply.error !== undefined) waiting?.reject(new Error(reply.error));
      else waiting?.resolve(reply.value);
    });
    this.exited = new Promise((resolve) => {
      this.process.once('exit', (code) => {
        for (const w of this.#waiting.values())
          w.reject(new Error(`The app quit (${code}).\n${this.stderr}`));
        this.#waiting.clear();
        resolve(code);
      });
    });
  }

  request(op: string, arg = ''): Promise<unknown> {
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.process.stdin!.write(`${JSON.stringify({ id, op, arg })}\n`);
    });
  }

  /** Runs `fn` in the page with `arg`, waiting for a promise it returns. */
  async evaluate<A, R>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> {
    const slot = `check${this.#next}`;
    await this.request(
      'eval',
      `globalThis.${slot} = null; Promise.resolve().then(() => (${fn.toString()})(${JSON.stringify(arg) ?? ''}))
        .then((value) => ({ value }), (e) => ({ error: String(e) })).then((r) => { globalThis.${slot} = r; }); true`,
    );
    for (;;) {
      const done = (await this.request('eval', `globalThis.${slot}`)) as { value: R; error?: string } | null;
      if (done?.error !== undefined) throw new Error(done.error);
      if (done) return done.value;
      await wait(20);
    }
  }

  /** Clicks the middle of an element with the real mouse events of the system (macOS only). */
  async click(selector: string): Promise<void> {
    const middle = await this.evaluate((s) => {
      const box = document.querySelector(s)!.getBoundingClientRect();
      return `${box.x + box.width / 2},${box.y + box.height / 2}`;
    }, selector);
    await this.request('mouse', middle);
  }

  /** Presses ⌘ and a key the way macOS does: the page first, then the menu bar. `code` is the key's number. */
  command = (code: number, letter: string) => this.request('key', `${code},${letter}`);
  /** The same without ⌘. */
  press = (code: number, letter: string) => this.request('key', `${code},${letter},plain`);

  /** Chooses Cut, Copy or Paste in the Edit menu, as soon as the item is enabled (macOS only). */
  async edit(item: 'cut' | 'copy' | 'paste'): Promise<void> {
    for (let tries = 0; tries < 50; tries++) {
      if (await this.request('edit', item)) return;
      await wait(100);
    }
    throw new Error(`${item} stays dimmed`);
  }

  /** Puts `text` in a field the way typing does. */
  fill = (selector: string, text: string) =>
    this.evaluate(
      async ([s, value]) => {
        document.querySelector<HTMLElement>(s!)!.focus();
        document.execCommand('selectAll');
        document.execCommand('insertText', false, value);
        await new Promise((resolve) => setTimeout(resolve, 60));
      },
      [selector, text],
    );

  async #enter(field: string, text: string): Promise<void> {
    await this.fill(field, text);
    await this.evaluate(async (s) => {
      const init = { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true };
      document.querySelector(s)!.dispatchEvent(new KeyboardEvent('keydown', init));
      await new Promise((resolve) => setTimeout(resolve, 60));
    }, field);
  }

  /** Selects a cell or a range by its address. */
  goTo = (cell: string) => this.#enter('[aria-label="Cell reference"]', cell);

  /** Types into a cell through the formula bar. */
  async enterCell(cell: string, text: string): Promise<void> {
    await this.goTo(cell);
    await this.#enter('[aria-label="Cell contents"]', text);
  }

  window = () => this.request('window') as Promise<WindowInfo>;
  log = () => this.request('log') as Promise<HeadlessLog>;
  menu = () => this.request('menu') as Promise<readonly MenuInfo[]>;
  /** How many times a page has loaded. */
  loads = () => this.request('loads') as Promise<number>;
  hasWindow = () => this.request('has-window') as Promise<boolean>;
  /** Whether a menu item is ticked; null when there is no such item (yet). */
  checked = (command: string) => this.request('checked', command) as Promise<boolean | null>;
  clickMenu = (command: string) => this.request('click', command);
  /** The answer for the next dialog: a path for a file dialog, 'yes' for a question. */
  answer = (with_: string) => this.request('answer', with_);
  /** The run's own clipboard. */
  clipboard = () => this.request('clipboard') as Promise<{ text: string; picture: boolean }>;
  setClipboard = (text: string) => this.request('set-clipboard', text);

  /** Closes the window as the user does. */
  closeWindow = () => this.request('close');
}
