# Architecture

Cellestra is one TypeScript code base with four hosts and a command line. The browser, the NAS server's client, the desktop app and the iOS app all run the same engine and UI. The only thing that differs between them is where files come from. The `cellestra` CLI runs the same engine in Node, without the UI.

```
            ┌──────────────── apps/web (the app shell) ──────────────────────┐
            │  App · Ribbon · AppController · commands · DocumentStores      │
            └──────────────────────────────┬─────────────────────────────────┘
                                           │ imports
            ┌──────────────── packages/ui (Preact + signals) ────────────────┐
            │  Grid (canvas) · FormulaBar · SheetTabs · ⌘K · dialogs         │
            │  WorkbookSession (undo, selection, dirty) · CommandCatalog     │
            │  FileStore ─┬─ BrowserStore  (File System Access / upload)     │
            │             ├─ NasStore      (fetch /api, ETag)                │
            │             └─ NativeStore   (window.cellestraNative: desktop  │
            │                               bridge, or the iOS bridge script)│
            └──────────────────────────────┬─────────────────────────────────┘
                                           │ imports
            ┌──────────────── packages/core (pure TS) ───────────────────────┐
            │  values · model · formulas · dependencies (recalc) · editing   │
            │  data (sort/filter/tables/validation) · styling · xml          │
            │  serialization (ods, xlsx read, csv) · printing                │
            └──────────────────────────────┬─────────────────────────────────┘
                                           │
                               packages/charts (model + ODF chart XML)

 apps/web      the app shell + Vite entry; static build with relative URLs (base './')
 apps/cli      the cellestra command line; imports packages/core only
 apps/server   node:http: static client + /api/{info,roots,list,file}
 apps/desktop  a Rust program (Tauri) showing the apps/web build in the system's web view
 apps/ios      Capacitor app for iPhone and iPad: the apps/web build plus a bridge script
```

## Core (`packages/core`)

- **Values.** `CellValue` is a discriminated union (`empty | number | text | boolean | error`). Spreadsheet errors are values; evaluation never throws for them.
- **Model.** `Workbook` holds `Worksheet[]`, a `StylePool` and `DocumentSettings`.
  - A worksheet keeps its cells in one `Map<number, Cell>` keyed by `row * 16384 + col`, so there is no 2-D array and no object for each empty cell.
  - Rows and columns that differ from the defaults are kept in their own sparse maps.
  - Styles are interned: a cell stores a style id.
- **Formulas.** The pipeline is lexer → parser (AST) → evaluator. `FunctionRegistry` holds every function together with its metadata, which also drives autocomplete and help. A function's traits sit on the function itself: `volatile` (TODAY, NOW), `trapsErrors` (IFERROR) and `extraReads` (cells it reads beyond its arguments, as SUMIF does). `evaluateFormula` is the one way to evaluate a parsed formula against a workbook; the recalculation engine and the CLI both use it. `OpenFormulaTranslator` converts between the internal syntax (`SUM(A1:A3)`) and ODF's (`of:=SUM([.A1:.A3])`).
- **Dependencies.** `RecalculationEngine` covers full recalc, recalc after an edit, re-planning after a structural edit (`recordStructuralChange`), volatile functions, manual mode (where neither kind of edit evaluates anything until a full recalc), and cycle detection, which shows `#REF!`. `RecalculationEngine.apply(edit)` takes an edit's result and decides what to recalculate, manual mode included; callers don't check the mode themselves.
- **Editing.** Every model change is an edit command with apply and revert. The app and the CLI share them (for example `DataEditCommands` for tables, AutoFilter, validation and named ranges), so both make the same change. A command that won't make an edit (sorting over a merge) throws `EditRefusedError`. `EditHistory` keeps up to 1,000 of them. Structural edits rewrite formula references through `ReferenceAdjuster`.
- **Serialization.**
  - `.ods` is read and written through a small namespace-aware XML tree, so elements Cellestra doesn't model survive a round trip verbatim.
  - The `mimetype` entry is always first in the zip and stored uncompressed.
  - Cell values are read and written in `odsCellValue.ts`, and named ranges in `odsNamedExpressions.ts`.
  - CSV is RFC 4180.
- **Charts.** The chart model and its ODF XML live in `packages/charts`, which knows nothing of the engine. `ChartDataResolver` turns a chart's ranges into numbers and labels for drawing. A chart bound to a table (`ChartDefinition.source`) goes through `ChartTableBinding.materialize` first, which rebuilds its ranges from the table's current range and header names; the resolver, the ODS writer and the CLI all read charts through it, so a bound chart follows its table everywhere. Rename Table rewrites the bindings in the same edit. `ChartGrouping` then merges rows that repeat a category label by the chart's aggregate (not on scatter or bubble charts). A chart floats on its sheet as a `ChartObject` in `Worksheet.objects`; `ChartEditCommands.insert` places a new one beside its data (`chartFrameBeside`). The chart panel (`ChartPanel`, `chartPanelParts` and `ChartTableFields` in `packages/ui`) only renders; its rules (Table ↔ Range, which columns a type plots, the reference a Pick on sheet fills) are `ChartTableBinding` and `ChartFields` in core.
- **Printing and conditional formats.** `printHtml` turns a sheet and its page setup into a printable HTML document, and `conditionalFormatRules.ts` turns a cell's conditional styles into editable rules and back. Both are pure, so the app's dialogs and the CLI's `print` and `conditional` commands share them.
- **Locale.** All number, date and collation behaviour goes through `Intl`. A document's locale is a BCP-47 tag; if it has none, the host's locale is used (set through `setHostLocale` at startup).

## UI (`packages/ui`)

- **Grid.** The grid is a single `<canvas>` over a native scroller.
  - `Axis` stores only the rows and columns with non-default sizes, as prefix sums, so offsets and hit-tests are O(log n) even with a million rows.
  - `Viewport` is the geometry for one frame: frozen panes, zoom and visible bands. Rendering, hit-testing and the inline editor all use it.
  - The renderer reads the `Worksheet` directly.
  - `cellText.ts` measures cell text: the font, padding and line height the renderer, row heights and column autofit all use.
  - `navigation.ts` turns keys into grid actions and steps the active cell over hidden lines and merges; `sheetLayout.ts` holds the sheet's axes and content extent.
  - The editor is a `<textarea>` placed over the active cell, so IME works.
- **Objects.** Charts, text boxes and kept objects float over the canvas as DOM in `objects/ObjectLayer.tsx`, drawn at 100% inside `.cs-object-content` and scaled by the zoom, so a text box's point sizes are a fixed 4/3 px. A text box is edited in place by a `contenteditable` element that never edits itself: `TextBoxEditor` (`textBoxEditor.ts`) cancels every `beforeinput`, turns it into an `EditorInput` and runs it through `applyInput` (`textBoxInput.ts`, pure: typing, Enter, Shift+Enter, deletes, paste, the pending format, the editor's own undo), then redraws the DOM from the model and puts the DOM selection back. `textBoxDom.ts` maps a DOM point to a text position and back, and sanitises pasted HTML; both work on anything shaped like a DOM node, so they're tested without a browser. A composition (IME) is the one time the browser draws: its result is applied when it ends. In `apps/web`, `SheetTextBoxes` (`textBoxes.ts`) owns the edit session and turns it into one undo step with the height the text grew the box to.
- **Focus.** `roving.ts` gives tab strips, the toolbar, menus and lists roving focus: the current item lives in a signal or component state, `rovingStep` moves it, and `rovingItem` makes it the only `Tab` stop with `data-focused`; DOM focus follows. `styles.css` turns off the browser's focus ring and draws focus in `--cs-focus` (`:focus-visible` on plain controls, `[data-focused]` in a group, an inset ring in text fields). `regions.ts` marks the parts of the window `F6` cycles through with `data-region` and focuses each one's `data-focused` item.
- **State.** Signals hold the chrome state: selection, zoom, theme and a document version counter. The grid redraws whenever the version changes.
- **Commands.** `CommandCatalog` is the one list of commands. The toolbar, ⌘K, the shortcut dispatcher and the desktop menu bar all read it. Shortcuts are written once as `mod+shift+k` and formatted for each platform.
- **Files.** `FileStore` has three implementations, and the UI only ever sees the interface. Stores with their own dialogs (browser, native) are also a `FilePicker` (`pick`, `saveAs`). In `apps/web`, `DocumentStores` chooses the store for a document and the picker for Open and Save As (native, then the NAS through the app's folder dialog, then the browser).
  - Conflict detection uses an ETag (NAS) or a SHA-256 hash of the file's contents (native), so an edit that keeps the size and mtime is still caught.
  - The server can't push changes, so while a NAS document is open the client polls its ETag with `HEAD /api/file` every 30 seconds (`ChangePoller`), and not while the tab is hidden. A new ETag on a document without local edits offers to reload it; with local edits it only warns, and the save then meets the server's `If-Match` check and the usual conflict dialog.
  - The NAS store exists only in a NAS build (`VITE_CELLESTRA_NAS=1`: the Docker image, `just build-web-nas`, `just run-web`, `just preview-web`). A NAS build still shows NAS open and save only after the server answers `/api/info`. Every other build, the desktop app included, never contacts the server and shows nothing about a NAS.
  - IndexedDB keeps the recent files (including browser file handles) and a crash-recovery snapshot.

## App shell (`apps/web`)

- `App.tsx` lays out the ribbon, grid, formula bar, sheet tabs and dialogs. `AppController` owns the open document, saving, autosave and the dialogs' state. `commands.ts` builds the command catalog from the controller, and `nativeMenu.ts` sends it to the desktop menu bar.
- `DocumentLifecycle` opens, saves, auto-saves, reloads and closes the open document. The rules for saving are a table in `saveChart.ts`; the lifecycle keeps the state, runs the writes, reads and questions the table asks for, and sends their results back as events.

### The save chart

Every move the save session can make, from `toMermaid()` in `apps/web/src/app/saveChart.ts`; a test checks this drawing matches the table. An event with no arrow from the current state changes nothing. To review a change to saving, read this diagram's diff and ask what happens to the user's edits in each state. After changing the table, run `just diagram` to redraw it.

```mermaid
stateDiagram-v2
  [*] --> clean
  clean --> dirty : edit / startTimer
  clean --> copying : saveAs / pickFile
  clean --> refreshing : reload / readFile
  clean --> refreshing : refresh / readFile
  clean --> closed : close / closeWindow
  dirty --> dirty : edit / startTimer
  dirty --> saving : save / writeFile
  dirty --> saving : timer / writeFile
  dirty --> saving : saveAs / pickFile
  dirty --> reloading : reload / readFile
  dirty --> dirty : refresh / warnChanged
  dirty --> askingClose : close / askClose
  saving --> savingDirty : edit
  saving --> clean : saved
  saving --> dirty : failed / startTimer
  saving --> conflict : versionChanged / showConflict
  saving --> saving : refresh / retryLater
  saving --> saving : close / closeLater
  savingDirty --> savingDirty : edit
  savingDirty --> dirty : saved / startTimer
  savingDirty --> dirty : failed / startTimer
  savingDirty --> conflict : versionChanged / showConflict
  savingDirty --> savingDirty : refresh / retryLater
  savingDirty --> savingDirty : close / closeLater
  copying --> savingDirty : edit
  copying --> clean : saved
  copying --> clean : failed
  copying --> copying : refresh / retryLater
  copying --> copying : close / closeLater
  conflict --> saving : overwrite / writeFile
  conflict --> saving : saveAs / pickFile
  conflict --> reloading : reload / readFile
  conflict --> dirty : cancel / startTimer
  conflict --> conflict : refresh / retryLater
  conflict --> conflict : close / closeLater
  refreshing --> dirty : edit / dropRead, startTimer
  refreshing --> copying : saveAs / dropRead, pickFile
  refreshing --> refreshing : refresh / dropRead, readFile
  refreshing --> clean : readDone / takeFile
  refreshing --> clean : readFailed
  refreshing --> closed : close / dropRead, closeWindow
  reloading --> clean : readDone / replaceWithFile
  reloading --> dirty : readFailed / startTimer
  reloading --> reloading : close / closeLater
  askingClose --> saving : save / writeFile, closeLater
  askingClose --> saving : saveAs / pickFile, closeLater
  askingClose --> closed : discard / closeWindow
  askingClose --> dirty : cancel / cancelClose, startTimer
```

## CLI (`apps/cli`)

- `cellestra` reads and edits `.ods` and CSV files from the command line, for scripts, CI and agents. It runs from source with Node's type stripping and depends on `packages/core` only.
- Edits go through core's edit commands. Results are brought up to date through `RecalculationEngine.apply`, so a workbook in manual calculation keeps its old results until `cellestra recalc`. Saving follows the server's rules (atomic replace, hard links written in place, read-only files refused).
- A mistake the user can fix prints one `cellestra: <message>` line and exits 1 (2 for a bad command line). Anything else is a bug and keeps its stack trace.

## Server (`apps/server`)

- **Roots.** `CELLESTRA_ROOTS=Name=/dir;...` names the folders the server exposes.
- **Paths.** Every path is jailed to its root. This includes escapes through `..`, absolute paths, NUL bytes and symlinks.
- **Writes.**
  - Each save is atomic: temp file, then fsync, then rename, then fsync the folder so the rename is on disk too (skipped where the platform can't fsync a folder). The desktop app saves the same way.
  - `If-Match` gives optimistic concurrency (412 if the file changed). `If-None-Match: *` stops a new file from overwriting an existing one.
  - The server sends strong ETags (a hash of the bytes). `If-Match` and `If-None-Match` accept a list of tags and ignore a `W/` prefix, so a tag a proxy weakened still matches.
  - A LibreOffice `.~lock` file next to the target blocks the save (423). Overwriting after a conflict (`force=1`) skips only the `If-Match` check, never the lock; only `ignoreLock=1`, sent once the user chose Overwrite in the "open elsewhere" dialog, skips the lock.
  - Reading a file also sends the text of a LibreOffice `.~lock.<name>#` beside it, percent-encoded in an `X-Cellestra-Lock` header, so the client can say who has it open. The server never writes or removes a lock file.
  - Only `.ods`, `.csv` and `.tsv` files can be read or written, and no path segment may start with a dot.
  - Writes to one file are serialized, so the If-Match check and the rename cannot interleave. If-Match on a missing file is 412.
  - The replacement keeps the file's mode and, where permitted, its owner.
  - A file the server may not write (for example mode `0444`) is refused with 403, not replaced. The desktop app refuses it the same way.
  - A hard-linked file is written in place, because a rename would split the link. That write is not atomic: the new bytes go over the old ones, then the file is cut to length and fsynced. A crash part-way can leave a mix of new and old bytes, but never an empty file.
- **Auth.** `CELLESTRA_TOKEN` makes every `/api` call except `/api/info` need a bearer token. The server refuses to start on a non-loopback address without one, unless `CELLESTRA_NO_AUTH=1` says a reverse proxy in front authenticates. On a loopback address it runs without a token.
- **Host check.** Without a token, a request whose `Host` is not an IP literal, `localhost`, or a name in `CELLESTRA_HOSTS` gets 421. This blocks DNS rebinding.

## Desktop (`apps/desktop`)

The desktop app is a small Rust program ([Tauri](https://tauri.app)) that shows the built web client in the system's web view: WebKit on macOS and Linux, WebView2 on Windows. The web client is compiled into it, and the page can't leave it; links open in the browser. The code is in `apps/desktop/src-tauri/src`.

- **Bridge.** `bridge.js` runs in the page before its own scripts and provides exactly one object, `window.cellestraNative`. Its contract is `packages/ui/src/platform/native.ts`. The page can call only the commands listed in `main.rs`: it has no Tauri capabilities, so Tauri's own commands (files, shell, windows) are refused.
- **Files.** `documents.rs` has the page's file calls and `files.rs` the rules: atomic saves, a conflict check by a hash of the contents, renames that never replace a file. The page may only read, save, rename and watch paths the user handed over (a dialog, a file opened or dropped, the command line, or an earlier open, kept in `granted-files.json` in the profile). Reading any other spreadsheet asks the user first; writing one is refused.
- **Opening from outside.** A double-click, `open -a` or a drop on the Dock icon arrives as an event on macOS, perhaps before the page has loaded or while the app has no window, and as arguments on Windows and Linux, where a second start hands them to the first. Files wait until the page can open them.
- **Dropped files.** A web page only learns a dropped file's name. On macOS the app looks up its path on the drag clipboard, so Save goes back to the file. On Windows the web view hands the page the file itself, and on Linux Save asks where.
- **Clipboard.** On macOS the bridge reads and writes the clipboard through the app: the web view would ask with a bubble before each read, and allow a write only right after a click or a key.
- **Menus.** `menu.rs` puts the platform's standard menus around the page's catalog: the app menu (macOS, with Quit), a Window menu (Minimize, Zoom, and Bring All to Front on macOS) and, on Windows and Linux, Quit at the end of File. File › Close (`⌘W`) runs the same unsaved-changes prompt as closing the window.
- **Key lookup.** While Keyboard Shortcuts looks up keys on a Mac, `key_capture.rs` gives key presses straight to the page, past the menu bar. Escape ends it there too, as do the window losing focus and a page that loads again.
- **Title bar.** On macOS the page's top row is the title bar. Styles mark what drags the window with `--app-region`, the bridge turns a press there into a drag, and `mac.rs` keeps the traffic lights in the middle of it.
- **Closing.** The bridge answers a close request at once. If no answer arrives within 3 s, the user may force the close. `⌘Q`, Quit in the Dock and logging out all ask about unsaved changes first, and a cancelled prompt cancels the quit. When the app ends with its window, the window is hidden for a second first, so what the page stored last reaches the disk.
- **A page that dies.** When the page's process ends, the page loads again and offers the last recovery snapshot.
- **LibreOffice locks.** Opening a file also reads a `.~lock.<name>#` beside it, if there is one, and hands its text to the page, which warns who has the file open. Lock files are only read, never written or removed.
- **Watcher.** `watch.rs` watches the file's folder, so it survives atomic replaces, and changes the app made itself are ignored.
- **Printing.** On macOS `print.rs` lays the print document out in a hidden web view that runs no scripts, for the system's print dialog or a PDF. On Windows and Linux the page prints from a frame, as in a browser.
- **The old app's data.** `electron_import.rs` takes over, once, what versions up to 1.1 kept in Chromium's storage: settings, recent files and recovery snapshots. The old files are left as they are.
- **Checks.** `--headless` (or `CELLESTRA_HEADLESS=1`) runs with no window or Dock icon, on a throwaway profile unless `CELLESTRA_USER_DATA` names one. Dialogs and links are recorded instead of shown, and such a run never meets the app you have open. A debug build then also has a clipboard of its own and answers requests on stdin (`checks.rs`); `e2e/desktopApp.ts` drives it, because Playwright can't attach to the system's web view.
- **App icon.** The source is `assets/icon.svg` (a 1024 canvas on Apple's icon grid). `just icons` renders it with Inkscape into `apps/desktop/build/icon.icns`, `icon.ico` and `icon.png`. Those files are committed, so packaging doesn't need Inkscape.

## iOS (`apps/ios`)

The iOS app wraps the unchanged web build with Capacitor. Nothing in `packages/ui` or `apps/web` is built for it: a small classic script, `cellestra-ios-bridge.js`, runs before the client's module script and puts a `window.cellestraNative` in place, so the client picks its `NativeStore` as it does in the desktop app. `onIos(native)` (from `packages/ui`) is checked in the few places where the iOS app behaves like a browser rather than a desktop window.

- **Build.** `vite build` makes the bridge one IIFE file from `src/main.ts`, taking only constants and the scheduler from `packages/ui`. `scripts/assemble.mjs` copies `apps/web/dist` into `www/` and adds the bridge's `<script>` before the first module script. `cap sync ios` copies `www/` into the Xcode project in `ios/`. The web build's CSP (`script-src 'self'`) already allows the bridge.
- **Folders, not paths.** iOS has no open or save dialog for arbitrary paths. The user adds folders through the Files picker (iCloud Drive, On My iPhone, another provider) with **Add Folder…** in the app's own Open dialog, the same `NasBrowser` dialog the NAS uses. `NativeStore.capabilities.browse` is true when the bridge has `listFolder`, and `DocumentStores.primary` then sends Open and Save As through `folderPicker`, as it does for the NAS. The app's Documents folder shows in the Files app as On My iPhone › Cellestra (`UIFileSharingEnabled`); the plugin always lists it first under the key `/Cellestra`, since its path changes when the app is reinstalled or updated, and marks a picked folder that is the same folder as `own` so the dialog lists it once.
- **Swift plugins.** `ios/App/App/CellestraFilesPlugin.swift` keeps each picked folder as a security-scoped bookmark in `UserDefaults`, resolves it again at launch, and refuses any path outside a granted folder after following symlinks. It lists, reads, hashes, writes, renames and watches, through `NSFileCoordinator`, so iCloud and other providers see coordinated access. `CellestraPrintPlugin.swift` lays the print document out in an off-screen web view, prints it through iOS's print sheet, or writes its pages to a PDF that the Files picker saves where the user chooses (`UIDocumentPickerViewController(forExporting:)`). `MainViewController.swift` registers both and turns on the web view's edge swipe for Back.
- **The bridge's rules** (`src/documents.ts`) match the desktop app's. A file's version is the SHA-256 of its contents (`sha256:` plus base64url, computed in Swift), and a save checks it first and refuses on a mismatch (`CELLESTRA_CONFLICT`); a file deleted since it was read is written again. Writes go to `.<name>.<16 hex>.tmp` beside the file, are flushed, and renamed over it. A rename keeps the extension and never replaces another file (`CELLESTRA_EXISTS`) or one with a LibreOffice lock beside it (`CELLESTRA_LOCKED`). Excel workbooks are only read. All calls go through one serial queue.
- **Keys, not container paths.** A folder's path in an app's container changes when the app is reinstalled or updated, so the page knows each folder by the path it had when it was picked (its key), and the bridge maps keys to where the bookmarks resolve now. Recent files keep working after an update.
- **Changes made elsewhere.** The plugin watches the open file's folder with an `NSFilePresenter`, and the bridge looks again when the app comes back from the background (`@capacitor/app`'s `resume`). Either way it reports a change only when the file's hash differs from the last one Cellestra read, wrote or reported, so its own saves never count.
- **Going to the background.** iOS suspends the app without asking and may end it there, so `onCloseRequested` fires on `pause`: the page writes its recovery snapshot and runs auto-save, with no question.
- **No-ops.** iOS has no menu bar, window title, close handshake or command line, so `setMenu`, `setDocumentState`, `onCommand`, `onOpenFile`, `confirmClose` and `cancelClose` do nothing, and `openDialog` and `saveDialog` answer "cancelled" (the folder dialog replaces them). `captureKeys` and `setTitleBarHeight` are left out, so the Keyboard Shortcuts lookup works as in a browser. Close (`⌘W`) goes back to a blank workbook, as in a browser, and Back closes the top layer.
- **Signing.** The repository holds no Apple team, certificate or profile. `ios/debug.xcconfig` and `ios/release.xcconfig` include the git-ignored `ios/signing.local.xcconfig`, which holds `DEVELOPMENT_TEAM`; `apps/ios/test/project.test.ts` fails if a team or profile appears in the Xcode project.
- **Known gaps.** Printing and the PDF go through WebKit's print formatter with the page setup's paper and margins, not Chromium's, so they can differ slightly from the desktop app's. A file opened from another app ("Open in Cellestra") isn't supported: the app declares no document types. A granted folder can't be removed from the list yet.

## Working on it

Setup, commands and workflows are in the [development guide](development.md).
