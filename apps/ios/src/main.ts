/**
 * Puts the `cellestraNative` bridge in place on iOS (PRD §6.10), so the web client opens, saves, renames and
 * watches spreadsheets in folders picked in the Files picker as it does files on disk with the desktop app's
 * bridge. Calls with no meaning on iOS (the menu bar, the window's title, closing a window) do nothing.
 */
import { App } from '@capacitor/app';
import type { CellestraNative } from '@cellestra/ui';
import { documentsData } from './documents.ts';
import { pluginFiles } from './files.ts';
import { pluginPrinter } from './print.ts';

const data = documentsData(pluginFiles());
const noop = (): void => undefined;
const listen = (event: 'pause' | 'resume', fn: () => void): (() => void) => {
  const handle = event === 'pause' ? App.addListener('pause', fn) : App.addListener('resume', fn);
  return () => {
    handle.then((h) => h.remove()).catch((e: unknown) => console.warn(e));
  };
};

const { recheck, ...files } = data;

const bridge: CellestraNative = {
  ...files,
  ...pluginPrinter(),
  platform: 'ios',
  // There is no system file dialog: Open and Save As go through the app's folder dialog (`listFolder`).
  openDialog: () => Promise.resolve(null),
  saveDialog: () => Promise.resolve(null),
  // iOS has no menu bar, title bar or windows, and doesn't pass files to the app from a command line.
  setDocumentState: noop,
  setMenu: noop,
  onCommand: () => noop,
  onOpenFile: () => noop,
  // iOS never asks to close; it suspends the app. Going to the background is when Cellestra saves what it can.
  onCloseRequested: (fn) => listen('pause', fn),
  confirmClose: noop,
  cancelClose: noop,
};

// Other apps may have changed the open file while Cellestra was in the background.
listen('resume', recheck);

Object.assign(globalThis, { cellestraNative: bridge });
