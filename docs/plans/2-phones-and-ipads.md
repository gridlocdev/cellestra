# Phones and iPads

Implements PRD §6.9. Each slice leaves `just check` and `just e2e` green and adds its CHANGELOG line, its `docs/features.md` and `docs/controls.md` entries, and scenarios in `e2e/touch.spec.ts`. Check each with `just drive --phone`, `--ipad-mini` and `--ipad`, upright and on its side, light and dark.

- [x] **1. The page on a touch screen.** `viewport-fit=cover` and safe-area padding on the app's edges; `touch-action: manipulation` and no overscroll bounce; 16 px fields and no shortcut hints (Tell Me's ⌘K, menu keys, the command menu's shortcuts) under a coarse pointer; the app sized to the visual viewport (`frameOf`, unit-tested), with the sheet tabs hidden while the keyboard is up.
- [x] **2. The phone header and bottom toolbar.** Below 600 px: the ribbon, the command bar and Tell Me hidden; a header with the workbook's name that opens the File sheet; the bottom toolbar (Undo, Redo, the scrolling row, ⋯) from the catalog; a narrower Name Box. Waits on 1.
- [ ] **3. The grid with a finger.** A drag scrolls, a tap selects on lift, a double tap edits, a tap points while a formula is typed; a long press on a cell or header opens its menu (a sheet on a phone, beside the finger on an iPad) with no item marked, and the lifting finger doesn't pick an item. Waits on 1.
- [ ] **4. Back and the command menu.** Back closes the top layer (`BackStack`, unit-tested): dialogs, the command menu and sheet switcher, menus and sheets, the group list. The command menu opens as a sheet from the top on a phone. Waits on 2 and 3.
