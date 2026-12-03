/** What Back closes in Cellestra (PRD §6.9), top layer first. */
import type { AppController } from './controller.ts';

/** The layers open over the sheet, top first: each is open when its signal says so. */
const LAYERS: readonly { open(app: AppController): boolean; close(app: AppController): void }[] = [
  { open: (a) => a.dialog.value !== null, close: (a) => (a.dialog.value = null) },
  { open: (a) => a.paletteOpen.value, close: (a) => (a.paletteOpen.value = false) },
  { open: (a) => a.sheetPickerOpen.value, close: (a) => (a.sheetPickerOpen.value = false) },
  { open: (a) => a.groupPickerOpen.value, close: (a) => (a.groupPickerOpen.value = false) },
  { open: (a) => a.recentOpen.value, close: (a) => (a.recentOpen.value = false) },
  { open: (a) => a.fileSheetOpen.value, close: (a) => (a.fileSheetOpen.value = false) },
  { open: (a) => a.contextMenu.value !== null, close: (a) => (a.contextMenu.value = null) },
  { open: (a) => a.tabMenu.value !== null, close: (a) => (a.tabMenu.value = null) },
  { open: (a) => a.groupListOpen.value !== null, close: (a) => (a.groupListOpen.value = null) },
];

/** How many layers are open. */
export function openLayers(app: AppController): number {
  return LAYERS.filter((l) => l.open(app)).length;
}

/** Close the top layer, Back having taken it. */
export function closeTopLayer(app: AppController): void {
  LAYERS.find((l) => l.open(app))?.close(app);
}
