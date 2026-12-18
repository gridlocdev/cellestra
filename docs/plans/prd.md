# Cellestra — Product Requirements

> **Name:** "Cellestra" — from *cell* + *orchestra*, pronounced **CELL-estra**. (A spreadsheet is a lot of little cells playing together in tune.)
>
> **Status:** Draft / pre-v1. This document changes slowly. It describes *what* I'm building and *why*, not *how*. The "how" lives in `architecture.md`.

---

## 1. The problem

I'd like to edit spreadsheets on my Mac, but the current options each have something I don't like:

- **Microsoft Excel** requires a paid subscription, and I don't really use spreadsheets often enough to justify the cost.
- **LibreOffice Calc** works and is fully featured, I found the interface to feel too dated and heavy for me. Some features I was used to from Microsoft Office were explicit non-goals, when I switch between the two programs it can be jarring to have them behave differently for the same task.
- **OnlyOffice** is polished, but the developers bundle some cloud sync and AI stuff to help support the product that I personally don't need.
- **Apple Numbers** looks nice, but is built around a different mental model than a classic spreadsheet; lots of clicking, and editing the grid feels indirect.

I couldn't find a **modern-looking, offline, keyboard-focused** desktop app on macOS whose *first-class* file format is `.ods` and whose editing feels fast and direct.

Cellestra is the app I want: a clean, keyboard-friendly spreadsheet editor for `.ods` files, built from scratch so I control the experience and the software supply chain.

## 2. Who it's for

I'm building this for myself: a technically comfortable Mac owner who

- regularly opens, edits, and saves `.ods` files (my own, or files exchanged with LibreOffice users),
- cares about how my tools look and feel, and finds the current options frustrating,
- values a small, auditable dependency footprint and no questionable origins, and
- wants normal spreadsheet power (formulas, formatting, multiple sheets) without the bloat of a full office suite.

It is deliberately **not** built for large enterprises, heavy financial modelers who need pivot tables and macros, or people who live entirely in cloud spreadsheets. If it's useful to anyone with similar needs, great — but it's scoped to mine.

## 3. What success looks like

Cellestra v1 is a success if I can:

1. Double-click an `.ods` file and have it open quickly and correctly.
2. Read and edit it comfortably with the keyboard, the way a spreadsheet "should" feel.
3. Use everyday formulas and formatting without surprises.
4. Save the file back to `.ods` and have **LibreOffice open it without complaints or data loss**.

If I open a Cellestra-saved file in LibreOffice and notice nothing wrong, the bar is cleared.

### Concrete success criteria

- **Round-trip safety:** open → save → open in LibreOffice loses no data, formulas, or formatting that v1 supports, and preserves unsupported content per §8.
- **Speed (measured on Apple Silicon):** a 10,000-filled-cell sheet opens in **under 500 ms**; scrolling and selection stay at **60 fps**; a full recalculation of 10,000 dependent cells completes in **under 100 ms**.
- **Correctness:** every v1 function (§8.2) returns the same result LibreOffice would for the same inputs; this is covered by tests.
- **Feel:** core editing (move, type, edit, copy, paste, fill) is fully keyboard-driven and matches spreadsheet muscle memory.
- **Trust:** the dependency list is short and explainable (see `architecture.md` for the exact set); nothing in the supply chain is a mystery.

## 4. Core features (v1)

### Files
- Open and save `.ods` files.
- Import and export **CSV** (precise format in §8.4).
- Open **`.xlsx`** as a new `.ods` workbook (§8.19).
- Recent-files list.
- Rename the open workbook (§6.1).
- Safe round-tripping (preserve content Cellestra doesn't model — see §8.1).

### The grid
- Multiple worksheets per workbook, with tabs to switch, add, rename, reorder, and delete.
- Fast scrolling over large sheets — vertical with the scroll wheel/trackpad, **horizontal with ⇧ + scroll wheel** (or a two-finger horizontal swipe on a trackpad).
- Resize rows and columns; insert and delete rows and columns.
- **Hide and unhide** rows and columns.
- **Merge and unmerge cells.**
- Freeze panes (keep header rows/columns visible while scrolling).
- Select cells, ranges, whole rows, whole columns.
- **Zoom** in/out of the sheet view (50%–400%).

### Editing
- Type directly into a cell; edit in place or in the formula bar.
- A **Name Box** that shows the active cell and lets the user jump to any cell or named range.
- Full keyboard navigation (arrows, Tab, Enter, Home/End, page keys, jump-to-edge).
- Cut / copy / paste, plus **Paste Special** (values only, formats only, formulas only).
- Clipboard interop with other apps as tab-separated text.
- **Fill handle** plus **Fill Down / Fill Right** (copy-fill; see §8.15).
- **AutoSum** and a **Format Painter** for copying formatting.
- **Insert hyperlinks** into cells (web/file links).
- **Undo / redo** for every edit (scope defined in §8.5).
- Find & Replace.

### Formulas
- A formula bar and in-cell formula entry starting with `=`.
- An **Insert Function** picker and **autocomplete with argument hints** while typing.
- **A formula that can't be read isn't entered.** Enter, Tab or ✓ on a formula that doesn't parse (`=1+*2`, `=SUM(1`) leaves the edit open with the caret where the problem is, and a notice says in plain words what is missing ("A value is missing before '*'.") and to fix the formula or cancel the edit. The cell keeps what it had until then. A formula that parses but names an unknown function or name is entered, shows `#NAME?`, and the notice says which name.
- The function library in §8.2.
- Cell and range references, including **absolute vs relative** (`$A$1` vs `A1`).
- **References across sheets** (`Sheet2.A1`) and **names**: a name holds a range (`Prices` = `Data.C3:C9`) or a value or formula (`TaxRate` = `0.2`, a named expression, saved as `table:named-expression`). A named expression works wherever its value does, may use other names (a name that ends up using itself is `#REF!`), and its references follow structural edits like a formula's.
- Automatic recalculation when inputs change, plus a manual "recalculate now" and an automatic/manual calculation toggle.
- Clear error values (`#DIV/0!`, `#REF!`, `#VALUE!`, `#NAME?`, `#N/A`, `#NUM!` for a result too large for a number, and `#NULL!` when typed or loaded) with readable explanations.
- References update correctly when you copy/fill formulas or insert/delete rows and columns.

### Data
- **Sort** a range or table by one or more columns (**multi-level** "then by"), ascending/descending, with a header-aware option (§8.11).
- **Filter** rows with per-column **AutoFilter** dropdowns — filter by value or by condition; filtered-out rows are **hidden, not deleted** (§8.12).
- **Tables (⌘T)** — turn a range into a named, **auto-expanding** table with a themed header band and built-in filter headers (banded rows are an opt-in toggle); the table grows/shrinks as data is added or removed at its edges (§8.10).
- **Data validation** — restrict what a cell accepts (dropdown **pick lists**, number/date/text-length rules) with optional input and error messages (§8.13).
- **Remove duplicates** from a selection, and **Text to Columns** to split delimited text across columns (§8.14).

### Formatting
- Number formats (currency, percentage, decimals, dates) that respect locale per §8.3, with one-click toggles and increase/decrease-decimals.
- Font family, size, bold/italic/underline/strikethrough, text color.
- Cell background fills and borders.
- Text alignment (horizontal and vertical) and wrapping.
- **Clean Up Sheet / Clean Up Workbook** — one command that reads what the sheet holds and formats it accordingly: a styled, frozen header row, one inferred number format per column, alignment back to the type-driven default, columns fitted to their contents, plus the two safe data tidies (stray whitespace, numbers stored as text). One undo step (§8.17).

### Objects on a sheet
- **Charts** float over a sheet beside the data they plot, update as it changes, and edit in a side panel (§8.18).
- **Text boxes** float over a sheet and hold formatted text: bold, italic, underline, strikethrough, font, size and colour per character; alignment and bullets per paragraph; a fill and a border per box (§8.22).
- Both are **objects on a sheet** (§8.21): selected, moved, resized, copied, layered and deleted the same way, anchored to a cell so they move with inserted rows and columns, and saved as ordinary ODF frames that LibreOffice opens.

## 5. Key user flows

### Open and read
1. User double-clicks an `.ods` file (or uses File → Open).
2. The file loads; the first sheet appears immediately showing the **cached values stored in the file** (so display is instant). A background recalculation then runs unless calculation mode is Manual (§8.6).
3. User scrolls, clicks around, switches sheets.

### Edit a value
1. User clicks a cell (or arrows to it) and starts typing.
2. The cell enters edit mode; user types and presses Enter.
3. The value is stored, any dependent formulas recalculate, and the display updates.

### Enter a formula
1. User types `=` to start a formula.
2. User references cells/ranges (by typing or clicking) and confirms with Enter.
3. Cellestra parses it, computes the result, and shows it; the formula bar shows the formula when the cell is selected.

### Copy, paste, fill
1. User selects a range and copies.
2. User pastes elsewhere; relative references shift appropriately, absolute ones don't.
3. Alternatively, user drags the fill handle, or uses Fill Down / Fill Right.

### Format cells
1. User selects a range and uses the command bar (or Format menu / Format Cells dialog).
2. User changes number format, font, color, borders, alignment.
3. Changes apply immediately and are saved into the `.ods` styles on save.

### Sort, filter, and make a table
1. User selects a range of data with a header row and presses **⌘T** (or Data ▸ Table) to make it a table — the header band and filter headers appear, and the table is named.
2. User clicks a column's filter dropdown to show only matching rows, and/or opens **Sort** to order by one or more columns.
3. As the user types new rows just below the table, it **auto-expands** to include them; sort/filter state is remembered and re-applied.

### Save
1. User saves (⌘S).
2. Cellestra writes a valid `.ods` file that LibreOffice opens cleanly — tables persist as `.ods` database ranges, filters and sort state included (§8.10–§8.12).

---

## 6. User interface

Cellestra keeps its chrome **compact and contextual**. It opens to the grid, the formula bar, the status bar, and a single **adaptive command bar** — one row of icon tools, not a multi-tab ribbon. Commands are reached through three surfaces that complement each other:

- The **native macOS menu bar** (top of the screen) — the *complete* list of commands, the way every good Mac app works.
- A **Command Menu** (⌘K) — a keyboard-first, type-to-find launcher for *any* command, modeled on VS Code's. The command bar's "Search commands…" affordance opens it (§6.7).
- The in-window **adaptive command bar** — one task-grouped row (Edit · Text · Align · Numbers · Insert · Data). Each group shows its 2–3 most-used tools as icons and tucks the rest into a **drawer** behind a chevron (progressive disclosure). Tools are **context-aware** — disabled when they don't apply, lit when their toggle is on — and the whole bar **collapses to a slim handle** to give the grid more room (its state is remembered between sessions).

Everything reachable in the command bar is also reachable in the menu bar, the Command Menu, and by keyboard. No surface is the only path to anything.

> **On the command bar vs. the "minimalist by default" principle (heuristic #8):** the bar earns its always-present row by being Google-compact at rest and Excel-rich on demand — one row of context-relevant icons, with depth in the drawers rather than in extra tabs or vertical chrome. It's flat, monochrome line icons, generous spacing, and no 2007-era ribbon. Charts (a v1 non-goal, §9) will later get their own context — a workbook object that takes the place of a sheet tab — without the bar growing tabs.

### 6.1 Window layout (top to bottom)

1. **Title bar** — unified with the window in the macOS style; shows the file name with its save state muted beside it: "Not saved" while the workbook has no file (new, or named but never saved), then "Edited" or "Saved" with the time of the save ("Saved 10:42"). It is the only place the save state shows. The window title puts • before the name while there are unsaved changes. **Clicking the name renames the workbook** in place, as **File ▸ Rename…** does: the field selects the name without its extension, which stays (changing format is Save As's job); Enter or leaving the field renames, Escape keeps the old name, and a name with `/ \ : * ? " < > |`, a line break, or a leading or trailing dot is refused with the reason. A saved file is renamed on disk in its own folder, and unsaved edits stay unsaved; Cellestra refuses when another file already has the name or LibreOffice has the file open (its lock file), and never replaces a file. Where Cellestra can't reach the file (a browser upload, or Safari and Firefox), the workbook takes the new name for its next save: it becomes untitled, the original file is left as it was, and a notice says so. Every rename's notice says what happened to the file and whether the workbook is saved, so a new name is never mistaken for a save: “Renamed the file to X” (adding “Your changes aren't saved yet.” while there are some), “Named the workbook X. It isn't saved yet: Save puts it in a file.” for a workbook that has never been saved, and for a file the browser can't rename, that the file stays as it is and Save makes a new one. In the ribbon layout on macOS, the ribbon's tabs sit in the title bar, centred in the space between the file name and the command search; when the window is too narrow for all three (under 64rem), the tabs take a row of their own below it.
2. **Adaptive command bar** — one always-present row of task-grouped icon tools (§6.3), with overflow drawers and a collapse handle. A new window opens with it expanded; the last collapsed/expanded state is remembered between sessions.
3. **Formula bar row** —
   - **Name Box** (far left): shows the active cell reference (e.g. `B7`), a range (`B2:D9`), whole columns as `B:D` and whole rows as `2:5`; typing any of these or a named range here and pressing Enter jumps there. A name too long for the box ends in `…`.
   - **Cancel (✕)** and **Accept (✓)** buttons, and an **Insert Function (`fx`)** button.
   - **Formula input**: a wide field showing the active cell's formula or value, editable directly.
4. **Grid** — column headers (A, B, C…), row headers (1, 2, 3…), the cell area, frozen panes where set, and scrollbars. The active cell has a bold outline with a fill handle at its corner. Header labels scale with the zoom. Dragging a column's right border (or a row's bottom border) resizes it — the cursor changes to the resize handle on hover; double-clicking a column border autofits it. The inline editor matches the cell's display — fill, text colour, bold/italic, alignment, and underline/strikethrough (drawn on a thin overlay above the editor) — so editing looks the same as the drawn cell, and a formatting command applied mid-edit (Bold, a colour, an alignment, underline…) re-skins the text being typed at once. **Right-clicking** opens a context menu of icon+label commands: on a cell, cut/copy/paste, insert rows/columns, clear contents/formatting/all, **Merge Cells**, and Format Cells… (acting on the cell under the cursor or the selection); on a **column or row header**, it selects that column/row and offers the commands that act on a whole line — cut/copy/paste, Insert and **Delete Columns/Rows**, **Move Columns Left/Right** or **Move Rows Up/Down**, **Column Width…** / **Row Height…**, **Auto-fit Columns** (columns only), **Hide** and **Unhide**, clear contents/formatting, and Format Cells…. A toggle command shows its state in the menu as a checkbox, so Merge Cells reads as ticked while the active cell is already inside a merge. The header menus deliberately omit anything that reads the selection *as data* (Sort, Filter): a header selects the entire line, and sorting a million rows is not what the click meant.
5. **Sheet tab strip** (bottom-left) — one tab per worksheet and a **＋** to add. Tabs **drag to reorder**: while dragging, the cursor becomes a move cursor, the grabbed tab dims, and a green insertion marker shows where it will land. **Right-clicking a tab** activates it and offers Rename, Insert, and Delete (delete confirms, and a workbook always keeps at least one sheet). Context-menu items carry an icon and label. Tabs can be coloured, and a sheet group shows as one tab that opens its sheets in a list above it (§8.20).
6. **Status bar** (bottom) — see §6.5.

### 6.2 Menu bar

| Menu | Items (→ submenu shown indented) |
|---|---|
| **Cellestra** | About Cellestra · Settings… (⌘,) · Services · Hide (⌘H) · Hide Others (⌥⌘H) · Quit (⌘Q) |
| **File** | New (⌘N) · Open… (⌘O) · Open Recent → · Close (⌘W) · Save (⌘S) · Save As… (⇧⌘S) · Import → CSV… · Export → CSV… |
| **Edit** | Undo (⌘Z) · Redo (⇧⌘Z) · Cut (⌘X) · Copy (⌘C) · Paste (⌘V) · Paste Values (⇧⌘V) · Delete · Select All (⌘A) · Select Row (⇧Space) · Select Column (⌃Space) · Go To… (⌃G) · Find → Find… (⌘F), Find & Replace… (⌘H), Find Next (⌘G) · Fill → Down (⌘D), Right (⌘R) |
| **Insert** | Rows Above · Rows Below · Columns Left · Columns Right · Sheet · Table (⌘T) · Function… (⌃⌥F) · Named Range… · Hyperlink… |
| **Format** | Cells… (⌘1) · Number → … · Bold (⌘B), Italic (⌘I), Underline (⌘U), Strikethrough (⌘⇧X) · Alignment → Align Left/Center/Right (Horizontal), Align Top/Middle/Bottom (Vertical) · Borders → … · Merge Cells · Rows → Row Height…, Hide Rows (⌘9), Unhide Rows (⇧⌘9) · Columns → Column Width…, Hide Columns, Unhide Columns |
| **Data** | Sort… · Sort & Filter… (⇧⌘F) · Filter · Clear Filter · Remove Duplicates… · Text to Columns… · Data Validation… · Recalculate (F9) · Manual Calculation (toggle) · Named Ranges… · Import CSV… · Export CSV… |
| **View** | Command Menu… (⌘K) · Go to Sheet… (⌘⇧P) · Zoom In (⌘=) · Zoom Out (⌘-) · Actual Size (⌘0) · Gridlines · Headers · Formula Bar · Status Bar · Freeze Panes |
| **Window** | Minimize (⌘M) · Zoom · (standard macOS window items) |
| **Help** | Cellestra Help · Function Reference… |

(The app's ribbon also has a **Review** tab: Find, Clean Up and Comments, §8.24.)

**Find / Find & Replace** (⌘F / ⌘H) is a dialog: besides Find Next / Replace / Replace All, it lists **every cell whose displayed value contains the query** (address + value, updated as you type); clicking a row jumps the selection there and scrolls it into view. It does **not** stay open while you edit cells: closing it hands focus back to the grid, and the query is kept, so **Find Next** (⌘G / F3) goes on stepping through the matches without reopening it.

### 6.3 The adaptive command bar

One row, grouped by task. Each **group** shows its 2–3 most-used tools as icons (its *primary* set); a chevron opens a **drawer** with the rest, each labelled and described (recognition over recall). Every tool binds to the one `AppCommands` catalog, so the bar, the menu, and the palette can never drift apart; the menu and palette remain the complete superset, while the bar surfaces what's touched most while editing. Icons follow §6.6.

| Group | Primary (on the bar) | In the drawer | Notes |
|---|---|---|---|
| **Edit** | Undo (⌘Z) · Redo (⇧⌘Z) | Cut (⌘X) · Copy (⌘C) · Paste (⌘V) · Clear Contents | — |
| **Text** | Bold (⌘B) · Italic (⌘I) · Underline (⌘U) | Strikethrough (⌘⇧X) · Cells… (⌘1) · **Font size** stepper · **Text colour** swatches · **Cell fill** swatches | Bold/Italic/Underline/Strikethrough light up when on; size and colour preview live on hover (below) |
| **Align** | Align Left · Center · Right (Horizontal) | Align Top · Middle · Bottom (Vertical) · Wrap Text · Merge Cells | The active alignment is the lit one, on each axis |
| **Numbers** | Currency · Percent | Date | Disabled when the active cell holds text (error prevention) |
| **Insert** | Rows Above · Columns Left | Sheet · Table (⌘T) | — |
| **Data** | Sort Ascending · Sort & Filter… (⇧⌘F) | Sort Descending · Sort… · Filter · Clear Filter · Remove Duplicates… · Text to Columns… · Data Validation… | Filter lights up while a filter is active |

On the right of the bar sit a **Search commands…** affordance (opens the Command Menu, §6.7) and a **collapse** chevron.

**Behaviours that make it adaptive:**
- **Progressive disclosure** — primary tools are always one click away; the drawer holds each group's full set, labelled and described, so depth costs no extra vertical chrome until asked for.
- **Context-awareness** — tools reflect the selection: a tool that can't apply is *disabled, not hidden* (the Numbers tools grey out on text), keeping the layout stable.
- **Toggle state** — on/off tools (Bold, Wrap, a number format, Filter) render lit with an accent tint and a dot when active; the status line narrates the result (§6.5).
- **Live preview** — hovering a font size or colour swatch shows the would-be result on the selected cells without committing; nothing touches the model or the undo stack (§8.5) until you click.
- **Collapse** — the collapse chevron folds the bar to a slim handle to reclaim room for the grid; the choice persists between sessions. (There is no separate full-hide toggle.)

Tooltips on every tool carry its name, shortcut, and one-line description; drawer rows show the same. Charts are a v1 non-goal (§9); when added, they'll bring their own command-bar context rather than another tab.

### 6.4 Keyboard shortcuts (full reference)

Shortcuts use macOS modifiers (⌘ Command, ⇧ Shift, ⌥ Option, ⌃ Control). The single source of truth is the command catalog (`apps/web/src/app/commands.ts`, see `architecture.md`): the menu bar, the Command Menu, the Keyboard Shortcuts sheet (⌘/) and key handling all read it, and the tables below mirror it. Where they disagree, the catalog is right and this table needs fixing. On Windows and Linux, ⌘ and ⌃ both mean Ctrl, with one exception: Find Next is **F3** on Windows and Linux, because Ctrl+G is Go To there. Keys marked *grid* are handled by the grid itself rather than the catalog.

**Look Up a Key.** The Keyboard Shortcuts sheet has **Look Up a Key…**. While it listens, every key press is looked up in the catalog (exact match first, then the same loose match key handling uses) and shown with its command and group, and the command's row is highlighted; nothing runs. A key with no command that the grid answers (letters, arrows, Enter) says so. In the desktop app the main process also holds keys back from the menu bar, so ⌘Q and ⌘W are looked up rather than run; a browser keeps some keys (⌘W, ⌘T) for itself. Keys must never stay swallowed, so each of these ends listening: Escape (handled separately by the page and the main process), **Stop**, the window losing focus, closing the sheet, 30 s with no key, any error during a lookup, and in the main process a navigation or renderer crash. The first Escape only stops listening; the next closes the sheet.

**Files & app**
| Action | Shortcut |
|---|---|
| New / Open / Save | ⌘N / ⌘O / ⌘S |
| Save As | ⇧⌘S |
| Print | ⌘P |
| Settings | ⌘, |
| Quit (desktop app) | ⌘Q (the macOS app menu) |

**Editing**
| Action | Shortcut |
|---|---|
| Undo / Redo | ⌘Z / ⇧⌘Z (also ⌘Y) |
| Cut / Copy / Paste | ⌘X / ⌘C / ⌘V |
| Paste Values | ⇧⌘V |
| Edit active cell (*grid*) | F2, or start typing to replace it |
| Confirm & move down / up (*grid*) | Return / ⇧Return |
| Confirm & move right / left (*grid*) | Tab / ⇧Tab |
| Next row, back in the column a run of Tabs began (*grid*) | Return after Tab |
| New line inside a cell (*grid*) | ⌥Return or ⇧Return |
| Cancel edit (*grid*) | Esc |
| Fill Down / Right | ⌘D / ⌘R |
| AutoSum | ⌥= |
| Delete contents (*grid*) | Delete or ⌫ |
| Delete Rows | ⌥⌘- |
| Insert Rows Above | ⇧⌘= |
| Move Rows Up / Down (*grid*) | ⌥↑ / ⌥↓ — the selected rows swap places with the row next to them; cells, heights, formatting and every reference to them go along, and the selection follows. Refused at the sheet's edge or when it would split a merge or a table |
| Move Columns Left / Right (*grid*) | ⌥← / ⌥→ — the same for columns |
| Hide / Unhide rows | ⌘9 / ⇧⌘9 |
| Insert Today's Date / Current Time | ⌘; / ⇧⌘; |
| Insert Hyperlink | ⌥⌘K |
| Tick a checkbox cell (*grid*) | Space |

**Navigation & selection**
| Action | Shortcut |
|---|---|
| Move one cell (*grid*) | Arrow keys |
| Jump to edge of data (*grid*) | ⌘ + Arrow |
| To start of row / to A1 (*grid*) | Home (Fn ←) / ⌘Home (Fn ⌘←) |
| Page up / down (*grid*) | Page Up / Page Down (Fn ↑ / Fn ↓) |
| Extend selection (*grid*) | ⇧ + Arrow |
| Extend to edge (*grid*) | ⇧⌘ + Arrow |
| Select All (table, then sheet) | ⌘A |
| Select row / column | ⇧Space / ⌃Space |
| Collapse the selection to the active cell (*grid*) | Esc (after clearing a copy marquee) |
| Previous / next sheet | ⌃⇞ / ⌃⇟ (also ⌥⌘← / ⌥⌘→) |
| Go to Sheet (quick switcher) | ⇧⌘P |
| Go To (focus Name Box) | ⌃G |

**Formatting**
| Action | Shortcut |
|---|---|
| Bold / Italic / Underline | ⌘B / ⌘I / ⌘U |
| Strikethrough | ⇧⌘X |
| Align Left / Center / Right | ⇧⌘L / ⇧⌘E / ⇧⌘R |
| Format Cells dialog | ⌘1 |
| General / Number format | ⇧⌘6 / ⇧⌘1 |
| Currency / Percent format | ⇧⌘4 / ⇧⌘5 |
| Date / Time format | ⇧⌘3 / ⇧⌘2 |

**Data & tables**
| Action | Shortcut |
|---|---|
| Create Table | ⌘T |
| Sort & Filter… (chained pipeline dialog) | ⇧⌘F |
| Toggle Filter (AutoFilter) | — |
| Sort… (Custom Sort dialog) | — |

**Formulas & view**
| Action | Shortcut |
|---|---|
| Command Menu | ⌘K |
| New Sheet | ⇧F11 |
| Insert Function | ⌃⌥F |
| Recalculate all | F9 |
| Find / Find & Replace / Find Next | ⌘F / ⌘H / ⌘G (F3 on Windows and Linux) |
| Zoom in / out / actual size | ⌘= (also ⌘+) / ⌘- / ⌘0 |
| Show Formulas | ⌘` |
| Keyboard Shortcuts reference | ⌘/ |

### 6.5 Status bar

Left to right: a **last-action indicator** (a dot plus a short narration of the most recent action — "Selected B2", "Bold on · B2", "Font size 18 · B2" — a quick reference to what just happened; an edit is told in the past tense from its undo label and where it landed — "Pasted A1:C4", "Sorted 40 cells", "Inserted rows", "Undid Paste"); the **active cell reference**; in the middle, **live selection stats** — **Count** (number of non-empty cells in the selection), and, when at least one numeric cell is selected, **Sum** and **Average** over the numeric cells; on the right, a **calculation-mode badge** (Auto/Manual), and a **zoom percentage**. The save state ("Edited" / "Saved HH:mm" / "Not saved") shows once, beside the workbook's name (§6.1), not again here.

The **window title** is the document's file name (`Budget.ods`, or `Untitled`), prefixed with ● while there are unsaved changes, and followed by **"— Saved"** for three seconds after a save. A save with no dialog and no visible change is the one command whose whole point is that nothing happened; the badge says so without needing you to have been watching the dot. An edit within those three seconds restores the ●, which is the honest half of the pair.

### 6.6 Iconography

- **Style:** flat, **monochrome line icons** with a consistent stroke weight, no fills or gradients, ~17 px in the command bar. They adapt automatically to light/dark mode (icons inherit the themed text colour) and use an accent tint for active/toggled states.
- **States:** toggled tools (Bold, Wrap, a number format, Filter) show a clear tinted state plus an accent dot; disabled tools are dimmed, not hidden, so the layout stays stable.
- **Set:** Cellestra uses **Lucide** (ISC license, MIT-compatible) bundled as **local SVG assets** under `Assets/icons` — never fetched at runtime. Each is parsed into a stroked geometry and rendered at the right size and colour by `Controls/Icons`. On macOS a small number of menu-bar items map to **SF Symbols** where it improves native feel. No third-party brand or proprietary icons ship with the app.
- **Consistency:** every command that appears in both the command bar and a menu uses the same icon and label.

### 6.7 Command Menu and sheet switcher

Two keyboard-summoned overlays are the fast path to "do a thing" and "go somewhere" — both modeled on VS Code's palettes. Each appears as a floating, centered input with a filtered result list below it; ↑/↓ (or Tab/⇧Tab) move the highlight, stopping at the ends, Return activates it, Esc dismisses without changing anything.

**Command Menu — ⌘K (run any command).**
- Opens an input over the grid; typing **fuzzy-filters every command in the `AppCommands` catalog** by name (see `architecture.md`). The command bar's "Search commands…" affordance opens the same palette.
- Each row shows the command's **icon**, its **label**, a one-line **description**, and its **current keyboard shortcut** — so the palette doubles as searchable, in-context documentation.
- Return runs the highlighted command against the current selection, then closes the palette. Because it reads the one command catalog, it can never drift out of sync with the menu bar or command bar.

**Sheet switcher — ⌘⇧P (go to a sheet).**
- Opens a similar input whose list is the **worksheets in the current workbook**, in tab order, active sheet first.
- Typing **fuzzy-filters the sheet names**; Return switches to the highlighted sheet (Esc leaves the active sheet unchanged). With an empty query it behaves like a most-recently-used sheet switcher.
- The Command Menu takes **⌘K** (the same shortcut as the command bar's "Search commands…" box, so the two feel like one feature); the sheet switcher sits on ⌘⇧P. Both palette shortcuts are remappable in Settings (§6.4).

Neither palette is the *only* way to do anything: every command is still in the menu bar and the command bar, and sheets are still switchable from the tab strip (§6.1).

### 6.8 Appearance

Settings… holds two themes, as Excel and Numbers let a dark window frame light cells:
- **App appearance** (Match system · Light · Dark) colours the chrome: the ribbon or toolbar, formula bar, the row and column headers, sheet tabs, status bar, dialogs and menus. The headers belong to the window, as in Excel, so a dark window wraps light cells on all sides. **Toggle Dark Mode** switches this one.
- **Cell grid** (Match app · Match system · Light · Dark) colours what the document draws on: the cells, gridlines, table bands, chips, the cell editor, and the charts and text boxes on a sheet. **Match app** is the default, so the grid follows the app until it is given its own.

Both are kept per user in the browser's storage, not in the document.

### 6.9 Phones, iPads and touch screens

Everything works with a finger on a 390 px screen, without hover, right-click or a key, in a phone's browser and on an iPad. Two things decide the layout, and they are separate: the window's **size** (600 px wide or less is a phone, and so is a touch screen 500 px tall or less: a phone on its side) and the **input** (a coarse pointer, a finger, gets touch sizes at any width, so an iPad does too).

- **The phone layout.** On a phone, upright or on its side, the ribbon (or the command bar) and its Tell Me box don't show. From the top: a **header** one row tall, the formula bar, the grid, a **bottom toolbar** and the sheet tabs. On its side, where height is short, the header sits at the left of the formula bar's row, and while a cell is typed into the bottom toolbar and the sheet tabs hide, so the grid keeps its rows. The Layout setting isn't changed, so a wider window shows the ribbon again.
- **The header** shows the workbook's name, with ● while it has unsaved changes. A tap on the name opens the **File sheet**: Rename… (a dialog), New, Open…, Open Recent…, Save, Save As…, Download, Export CSV…, Export PDF…, Close, then Settings… and About Cellestra, each the catalog's command. Nothing else sits in the header: what is used often is at the bottom, by the thumb.
- **The bottom toolbar** sits above the sheet tabs. Undo and Redo stay at its left end and **⋯** (every command: the command menu) at its right end. Between them, one row that scrolls sideways holds, in this order: Bold, Italic, Underline, Strikethrough; Align Left, Center and Right, Wrap Text, Merge Cells; Currency, Percent, Date, Fewer Decimals, More Decimals; AutoSum, Insert Function…; Sort Ascending, Sort Descending, Filter; Rows Above, Columns Left; Format Cells…. Each is the catalog's command, lit when on and dimmed when it doesn't apply, as on the ribbon. A tap keeps the selection and doesn't bring up the keyboard.
- **The formula bar** on a phone keeps the Name Box, narrower (a reference fits, not a long name, which ends in `…`), and the formula input across the rest.
- **The grid with a finger.** A finger dragged across the grid scrolls it, unless it starts on a handle or a header border (below). A tap selects the cell (or a header's whole column or row) when the finger lifts without moving. A second tap on the same cell (a double tap) edits it and brings up the keyboard; nothing else does. Two taps with an entry typed and entered between them are two taps, however quick. While a formula is being typed, a tap on a cell points at it, as a click does. - **Handles for a finger.** On a touch screen the selection has a round handle on its top-left and bottom-right corners. A finger that lands within 22 px of one and moves drags that corner while the opposite one stays put, so the range grows or shrinks; the cell the handle belongs to follows the finger, not the one past the corner under it. The fill square sits 22 px out past the bottom-right corner, down and right, where a finger can tell it from the handle; dragging it fills as the mouse's fill handle does. A finger that moves from within 12 px of a column's right border or a row's bottom border in the headers resizes it. The grid doesn't scroll under any of these; a finger that lifts where it landed is a tap. Whole columns and rows have no handles. The Name Box (`A1:C4`), a header tap, Select All, and Column Width… and Row Height… on a header's menu still work.
- **Pinch zooms the sheet.** Two fingers spread or pinched on the grid change the sheet's zoom (25%–400%), as Zoom In and Zoom Out do, and the spot between the fingers stays under them; neither finger selects, edits or opens a menu. The page itself never zooms: the app sets `touch-action: pan-x pan-y`, and on iOS a pinch anywhere zooms the sheet (Safari's gesture events), so the ribbon, bars and tabs stay their size. A pinch on the grid zooms once: its touches zoom it, and the gesture events for the same pinch stop at the grid.
- **✕ and ✓ end an edit.** On a touch screen, while a cell is being edited (in the grid or in the formula bar), ✕ (Cancel Edit) and ✓ (Enter) take the place of fx in the formula bar, each 44 px wide. ✕ leaves the cell as it was, as Escape does; ✓ keeps what was typed and leaves the same cell active. Neither takes focus, so the edit stays open until one is tapped. While a text box is typed into, the bar shows one ✓ (Done) instead, which ends the typing and leaves the box selected, as Esc does.
- **Formula keys.** While a cell is being edited on a touch screen and the on-screen keyboard is up, a strip of 44 px keys sits on top of the keyboard (on a phone it takes the bottom toolbar's place): `=` `(` `)` `:` `,` `$` `"` `+` `-` `*` `/` `^` `&` `%` `<` `>`, which scroll sideways, then ← and →, which move the caret one character and always stay in reach. A key types at the caret, or over the selection, as typing on the keyboard would, so autocomplete and pointing at cells for a reference work after it. The keys take no focus, so the edit and the keyboard stay up. A split or floating keyboard on an iPad, or a hardware keyboard, leaves the page its full height, so the app can't see it: when no docked keyboard has slid up 0.7 s after the edit starts, the strip sits under the formula bar instead, and moves down onto a docked keyboard if one comes up later. The grid scrolls by the strip's height as it comes in, so the rows stay where they were on screen, unless the cell being typed into would go under it, and scrolls back by as much when the strip goes, so the first row isn't left hidden.
- **Function names with a finger.** On a touch screen the names autocomplete offers are rows 44 px tall, five showing with the rest a scroll away, and the description beside them says to tap a name, not to press Tab. The list and the argument hint stay inside the grid: they move left from its right edge, and above the cell when there is no room below it.
- **Dialogs and the chart panel with a finger.** Their fields and drop-downs, list rows (Open's files, Find's matches, Tab Colour's colours), checkbox rows (Format Cells' Bold to Wrap text and border sides, Settings, Custom Sort's header row), colour swatches, buttons however short their label (a border preset, Custom Sort's ✕, a folder), the chart panel's series headers, Pick on sheet, a series' remove button, its Labels heading and its checkboxes' labels are all at least 44 px tall and 44 px wide.
- **Notices sit at the foot of the grid**, above the toolbar, the formula keys and the sheet tabs, so they never cover a control you need to act on them.
- **A long press is a right-click.** A finger held still for half a second on a cell, a column or row header, a sheet tab, a group tab or a group list row opens the same menu a right-click does; moving 8 px first makes it a scroll. A held cell outside the selection is selected first, as with a right-click. The finger lifting doesn't press what the menu put under it. Android's own long-press event opens the same menu, once. A sheet tab's menu also opens with a tap on the tab already showing, so it needs no hold to find; a tap on another tab shows that sheet.
- **Menus and sheets.** On a phone, menus (the cell and header menus, the sheet and group menus, the File sheet) and the filter and list popovers open as sheets from the bottom across the width, dialogs dock to the bottom, and the **command menu** opens as a sheet from the bottom with its 16 px field at the foot, by the thumb, so the field sits right on the keyboard and the commands rise above it. On an iPad they open beside the finger or the control, as on the desktop. A menu opened by a finger marks no item. In every grid menu what removes or clears (Clear All, Delete Columns, Delete Rows, Delete on an object, Remove Table) comes last, after a separator, away from the items a finger reaches for most. Find and Replace's Replace All is a quiet text button set apart at the start of its row, greyed out until something matches. **Open from This Device…** names no computer, since it may be a phone. Settings shows no Layout choice on a phone, where the bottom toolbar takes the ribbon's place whichever is chosen.
- **A tap away only closes.** On a touch screen an open menu, sheet or group list has a layer behind it (dimmed on a phone, clear on an iPad): a tap on it closes the top layer and does nothing else, so it can't also select a cell or switch a sheet. It closes when the finger lifts, and only for a tap that started on it, so the long press that opened a menu doesn't close it. With a mouse a click away closes a menu as before.
- **One tap where a mouse double-clicks.** In the Open dialog on a touch screen, a tap on a file opens it, a tap on a folder goes into it and a tap on `..` goes up (Save As: a tap on a file still only fills in its name). A filter arrow or a list cell's arrow answers a finger up to 15 px past its drawn edge (about 44 px in all), the nearest arrow when two are in reach, ahead of the column border and fill handle beside it. That reach is for a tap: a finger that lands beside an arrow (not on it) and moves drags the selection handle or fill square there. In a filter or list popover every row, box and field is 44 px tall. On a phone a dialog's row of buttons wraps onto a second row rather than squeezing a label onto two lines, and every button is at least 44 px tall on a touch screen. Open has no Open button on a touch screen: a tap on a file opens it, so none is ever left selected for one.
- **Back closes the top layer.** The browser's Back, Android's Back, or the iOS swipe from the left edge closes what is open: a dialog, the command menu or sheet switcher, a menu or sheet, the group list, in that order, before it would leave the page. Closing one with its own button gives its history entry back, so Back never has dead steps.
- **The on-screen keyboard.** The app fills the part of the screen the keyboard leaves, so the formula bar and the bottom toolbar stay in view while a cell is edited. On a phone the sheet tabs hide while the keyboard is up. When the keyboard leaves less than 560 px (an iPad on its side), the sheet tabs hide too, and the ribbon folds to one row of the workbook's name, the tabs and the search: its buttons show when a tab is tapped, fold away when that tab is tapped again, and wait for a tab again the next time the keyboard comes up. The grid keeps room to show the cell or text box being typed into. Opening a dialog or a sheet doesn't bring the keyboard up by itself (§8.20's dialogs included).
- **Sizes and hints.** On a touch screen targets are at least 44 px, fields 16 px (iOS zooms into a smaller one), the cell editor, formula bar and cell reference box don't autocorrect, capitalise or swap in curly quotes (a formula stays as typed), hover styles apply only where a pointer hovers (an architecture rule keeps every `:hover` inside `@media (hover: hover)`), and no shortcut hint shows: not in menus, the command menu or the Tell Me box. Text sizes are in rem, so the app's text follows the reader's text size (the browser's or the iPad's setting); an architecture rule keeps px text sizes out of the stylesheets, and touch fields never drop under 16 px. On a touch screen, at any width, text is big enough to read at arm's length: what you read or pick (menu, sheet and list entries with the details in their rows, the command menu, dialogs, popovers) is at least 16 px, secondary text (hints, counts, status, section headers) at least 13 px, and captions under a ribbon icon at least 12 px; nothing is smaller. The grid's column letters and row numbers are 13 px at 100% and follow the zoom up to 1.3 times, so a four-digit row number fits its header; the cells keep the sheet's own fonts. On an iPad (a touch screen wider than a phone) the grid draws a quarter bigger than on a phone or a computer, read at arm's length; the zoom shown and saved in the file stays the same. The ribbon uses the sizes of iPadOS's own apps: 17 px tab names and workbook name, 16 px button labels, 13 px group captions and 22 px icons (letters drawn as icons, such as B and I, about 19 px), and the sheet tabs are 17 px and the status bar 15 px. A popover's width grows with its text and it stays on screen. The edges keep clear of the notch, the home indicator and an iPadOS window's controls (the safe-area insets), and a scroll at the end of the grid doesn't bounce the page.
- **Objects with a finger.** A tap selects a chart or text box; a finger that lands on a selected object drags it, and one that lands within 22 px of a handle resizes it (handles answer a finger 44 px across). A long press opens its menu. On a phone the chart panel takes the lower half of the grid (on its side, the grid's right) and the text box's Format panel opens as a sheet from the bottom, with the object scrolled into the rest; **Done** at the panel's foot closes it and keeps the object selected, and **Chart Data** (on the chart's menu) brings it back. While a text box is being edited, the bottom toolbar's row holds the text commands (Bold, Italic, Underline, Strikethrough, Text Colour, Align Left, Center and Right, Bullets), and the formula keys don't show.
- **The status bar** on a phone shows notices (an error, an invalid entry, a circular reference) and nothing else.
- **The ribbon on a touch screen.** Every control is at least 44 px: tabs, buttons, drop-downs, the font size box, menu rows, colour swatches and the Tell Me box, and so are the formula bar and the status bar's calculation badge. A group's stacked small buttons line up in one row and a big button lays its icon beside its label, so the ribbon is one row a finger high that scrolls sideways. On an upright iPad, which has height to spare, a group's two rows (Font's name and size over its style buttons, Alignment's two rows) stay two rows, so Home shows Clipboard, Font and Alignment without a scroll on an iPad mini. Clipboard is four icons (Paste, Cut, Copy, Format Painter), with Paste Special on the cell menu. A shadow at its left or right edge shows there is more that way (drawn by the scroll position alone, so it needs no script). Opening or starting a workbook from the File tab moves the ribbon to Home.
- **An iPad** keeps the ribbon and the desktop layout, at touch sizes, with the long press, the Back rule and the keyboard rule above. On its side or upright, in a window narrowed to 600 px or less it is a phone.

### 6.10 The iOS app

Cellestra runs on iPhone and iPad as one app (Capacitor around the same web build), installed by the owner from Xcode with their own Apple developer account; it isn't on the App Store. It has the phone and iPad layouts of §6.9, edge to edge, clear of the notch, the home indicator and an iPadOS window's controls.

- **Files live in Cellestra's own folder and in folders the user adds.** **Open…** shows the app's own Open dialog, titled *Open from Files*. It lists first the app's own folder, **Cellestra** (On My iPhone/iPad ▸ Cellestra in the Files app), which is there from the first launch with nothing to pick, then the folders the user granted, and an **Add Folder…** button that opens the iOS Files picker: iCloud Drive, another folder on the device or another provider. Picking Cellestra's own folder there adds no second entry. The dialog lists sub-folders and the spreadsheets Cellestra opens (`.ods`, `.csv`, `.tsv`, `.xlsx`, `.xlsm`), never hidden files. Added folders stay added across launches and app updates, and recent files open from them as before.
- **Saving is the desktop app's.** Save writes in place, atomically, and refuses to overwrite a file changed elsewhere since it was opened (the conflict dialog of §10.2). **Save As…** picks a folder and a name in the same dialog (*Save to Files*) and asks before replacing a file. Rename, the LibreOffice lock warning, auto-save and Excel workbooks opening as new `.ods` work as on the desktop.
- **Changes made elsewhere.** A change to the open file by another app or a sync provider is noticed while Cellestra runs and when it comes back from the background: a clean workbook reloads; unsaved edits stay and Save asks first (§10.2).
- **Going to the background.** iOS doesn't ask before it suspends or ends an app, so going to the background saves what auto-save would save and updates the recovery copy, with no question.
- **Print and Export PDF** use iOS's print sheet, and Export PDF saves where the user picks in the Files picker.
- **No windows, no menu bar.** Close (`⌘W`) starts a blank workbook as in a browser, Back (the swipe from the left edge) closes the top layer, and every command is in the ribbon, the File sheet or the command menu.

## 7. User experience principles (Jakob Nielsen's 10 heuristics)

I use Nielsen's heuristics as a checklist to keep the design honest. Each below is a *product requirement*. (Implementation is in `architecture.md`.)

1. **Visibility of system status** — the status bar always shows the active cell, selection stats, calculation mode, and a dirty indicator; a spinner/message shows while loading or recalculating.
2. **Match with the real world** — familiar `A1` references, known function names, plain-English error explanations, the conventional row/column/sheet model.
3. **User control and freedom** — multi-level **undo/redo** (§8.5); **Esc** cancels an in-progress edit; every dialog has an obvious Cancel; long open/save operations can be cancelled.
4. **Consistency and standards** — macOS conventions (⌘S, ⌘Z, menu bar) *and* spreadsheet conventions (Tab/Enter, fill handle, `=`); identical icons/labels across command bar and menus.
5. **Error prevention** — destructive-action confirmations per §8.7; number-format tools disabled on text cells; formula validated before commit so a typo doesn't silently become text.
6. **Recognition rather than recall** — the command bar's drawers pair every icon with a label and description; the Command Menu surfaces all commands by name; **function autocomplete and argument hints**; browsable Name Manager and Function Reference; disabled (not hidden) controls.
7. **Flexibility and efficiency of use** — every command reachable by mouse/menu *and* keyboard; the **Command Menu (⌘K)** and **sheet switcher (⌘⇧P)** as accelerators; remappable shortcuts; fill handle, AutoSum, keyboard-only editing; a collapsible command bar.
8. **Aesthetic and minimalist design** — clean, flat, uncluttered; one compact, context-aware command bar instead of a multi-tab ribbon; depth behind progressive disclosure (drawers and dialogs); the bar collapses to a slim handle when the grid needs the room.
9. **Help users recognize, diagnose, and recover from errors** — formula errors point at *what* and *where*; error cells show a readable reason on hover, not just `#VALUE!`.
10. **Help and documentation** — tooltips on commands, an in-app Function Reference (purpose + arguments per function), and a reachable Help link.

### Accessibility (a first-class requirement)
- All controls expose **accessibility labels and roles** for **VoiceOver**.
- The app is **fully operable from the keyboard**.
- Respects system **text-size/zoom**, **reduced-motion**, and **increased-contrast** settings; the sheet has its own zoom too.
- Clear, visible **focus indicators** on the active cell and focused controls. The browser's own focus ring is never shown: one focus colour (`--cs-focus`, light and dark) draws it everywhere, and the grid shows focus as its cell cursor.
- **Roving focus** in tab strips, the toolbar, menus and lists: the current item is app state, only it is a `Tab` stop, and focus follows it. The arrow keys along the group move it and wrap, `Home` and `End` go to the ends, and disabled items are stepped over. On the sheet tabs and ribbon tabs, moving picks the tab; in the font-size and list-entry lists it previews the choice. A menu opened from the keyboard takes focus; one opened with the mouse leaves it on the grid.
- **Regions.** `F6` and `Shift+F6` move focus between the parts of the window in document order, wrapping: the ribbon tabs (or the compact toolbar), the grid (with its objects) and the sheet tabs. Each part takes focus on its current item. From the formula bar or nowhere, `F6` goes to the next part after the focus and `Shift+F6` to the one before it. While a cell is being edited, `F6` does nothing.
- A polite **live region** announces the active cell's address and shown value on every move, and toasts are announced as status (errors as alerts).
- Modal dialogs **trap focus**: `Tab` cycles inside, `Esc` closes, and focus returns to the control that opened the dialog, such as a sheet tab or ribbon tab (the grid when that control is gone). Focus that lands behind an open dialog (iOS drops it when the on-screen keyboard goes away) moves back into the dialog, so typing never edits the sheet under it.

### UX success criteria
- A new user can open, edit, and save a file without reading any instructions.
- Every destructive action is either reversible (undo) or confirmed.
- No dead ends: there is always a visible way back or out.
- The main window never feels crowded; the command bar stays one row and collapses when not needed.
- The whole app can be driven by keyboard and read by VoiceOver.

## 8. Defaults and precise behavior

This section pins down behaviors that would otherwise be guessed at.

### 8.1 Preserving unsupported `.ods` content
On open, any element or attribute Cellestra does not model is **retained verbatim** and **written back unchanged** on save, so round-tripping never silently drops features (charts, pivot tables, etc.) that a file may contain. Cellestra never discards user data it doesn't understand; it only declines to *edit* it. If an edit makes verbatim preservation of a specific element impossible, the user's cell values, formulas, and styles still survive.

Some print and outline settings sit on rows and columns, so they are kept in the model and move with their lines when rows or columns are inserted or deleted, as in LibreOffice, though Cellestra has no command to change them. A **manual page break** before a row or column (`fo:break-before="page"` on its row or column style) is one. **Row and column groups** (Data ▸ Group and Outline: `table:table-row-group` and `table:table-column-group`, nested, with `table:display="false"` when collapsed) and the **print titles** (rows and columns repeated on every printed page: `table:table-header-rows` and `table:table-header-columns`) are the others. Inserting lines inside a group or print titles grows it, deleting some shrinks it, and deleting all of them removes it, as in LibreOffice. The rows of a collapsed group are hidden rows in Cellestra; showing them leaves the group marked collapsed.

Two parts describe the old content rather than hold data, and a save drops them: the **document signature** (`META-INF/documentsignatures.xml`, which signs the content.xml a save rewrites; LibreOffice drops it on edit too) and the **thumbnail** (`Thumbnails/thumbnail.png`, a picture of the old content).

### 8.2 The v1 function library
- **Math/stats:** SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, PRODUCT, ABS, INT, MOD, ROUND, ROUNDUP, ROUNDDOWN, POWER, SQRT, SUMIF, COUNTIF.
- **Logical:** IF, IFERROR, AND, OR, NOT, TRUE, FALSE.
- **Text:** LEFT, RIGHT, MID, LEN, LOWER, UPPER, TRIM, SUBSTITUTE, TEXT, VALUE, CONCAT (and the `&` operator).
- **Lookup:** VLOOKUP, HLOOKUP, INDEX, MATCH.
- **Date/time:** TODAY, NOW, DATE, YEAR, MONTH, DAY, WEEKDAY, NETWORKDAYS.

These are the v1 commitment. Adding functions later is expected and cheap (one registry entry + tests).

Added since v1: SUMPRODUCT, SUBTOTAL, CONCATENATE, and:
- **SUMIFS, COUNTIFS, AVERAGEIFS** (`SUMIFS(sum_range, criteria_range, criteria, …)`, `COUNTIFS(criteria_range, criteria, …)`, `AVERAGEIFS(average_range, criteria_range, criteria, …)`): a cell counts when every criteria pair matches it, each criterion read as in COUNTIF (§10). Every criteria range must be the same size as the first range, or the result is `#VALUE!`; so is a criteria range with no criterion after it. SUMIFS and AVERAGEIFS add the numbers among the matching cells (a TRUE is 1, as in SUMIF), an error among them is the result, and AVERAGEIFS with no numbers to average is `#DIV/0!`.
- **XLOOKUP** (`XLOOKUP(lookup, lookup_range, return_range, [if_not_found], [match_mode], [search_mode])`), as in Excel. `lookup_range` is one row or column; `return_range` has as many rows (or columns) and gives the matching row (or column), so `SUM(XLOOKUP(…))` adds a whole matched row and a single cell is its value. Not found is `if_not_found` when given, else `#N/A`. `match_mode` 0 (the default) matches exactly, text ignoring case and with no wildcards; −1 takes the exact match or else the largest smaller value, 1 the exact match or else the smallest larger one (the range needn't be sorted); 2 reads `*`, `?` and `~` as wildcards. `search_mode` 1 (the default) searches first to last and −1 last to first; 2 and −2 (Excel's binary searches of sorted data) search the same way as 1 and −1. Other modes, or ranges of different lengths, are `#VALUE!`. LibreOffice saves it as `COM.MICROSOFT.XLOOKUP`, which Cellestra reads and writes.

### 8.3 Locale and number formats
Number, date, and currency formatting follow the **document's locale** when the `.ods` file specifies one. The document's locale is the language and country of its default cell style (`fo:language`, `fo:country` in styles.xml, as LibreOffice writes them); a locale chosen in Cellestra (saved in settings.xml) wins over it. For a **new** document, and for any format the file leaves unspecified, Cellestra uses the **system locale**. The decimal/thousands separators and currency symbol follow the active locale.

**Two-digit years** in typed dates resolve on LibreOffice Calc's default window — **1930–2029** (`00`–`29` → 2000–2029, `30`–`99` → 1930–1999). So `3/4/30` is 1930.

**Typed times** are times, as in LibreOffice and Excel. `9:30` and `9:30:15` are times of day (the fraction of a day, formatted `h:mm` or `h:mm:ss`); minutes and seconds take two digits, so a ratio such as `16:9` stays text. `9:30 pm` or `9:30AM` takes hours 1–12 and the format `h:mm AM/PM`. Hours past 23, such as `27:15`, are a duration, formatted `[h]:mm`. A date followed by a time, with a space or a `T` (`2026-06-07 9:30`, `6/7/2026 9:30 pm`, `2026-06-07T09:30:00`), is a date and time, formatted as the date then the time. As with dates, the format is applied only to a cell whose format is still General. The text the formula bar shows for a time, date or date-time cell reads back as the same value, so editing one and pressing Enter keeps it; text that would read back as something else (a number, date or time) shows with its `'` flag so it stays text.

**Typed percents, money and thousands** are numbers that keep their look, as in Excel and LibreOffice. `5%` is 0.05 formatted `0%`, and `2.5%` is formatted `0.0%` (the decimals typed, at most four). An amount with the locale's currency symbol (`$1249.50` in en-US) is formatted as currency with two decimals, or more if typed. A number written with the locale's thousands separator (`1,234`) is formatted `#,##0`; a space separator, as in fr-FR, doesn't count, since it is too easily typed by accident. As with dates, the format is applied only to a cell whose format is still General. A CSV file's percents and amounts come in the same way (§8.4).

**Formula results take their inputs' format**, as in Excel. A formula entered into a cell whose format is still General gets the format its result has: `=D2*E2` with a currency price shows currency, `=SUM(E2:E9)` of amounts shows currency, `=A2+7` of a date shows a date, and `=TODAY()` shows a date. The format is worked out from the formula, once, when it is entered, and stamped on the cell like a typed date's, so it is saved in the file and can be changed as any other format; a cell with a format of its own keeps it. The rules:

- A reference or range gives its first cell's format, when that is currency, a percent, a date, a time or a date and time; any other format, and a constant, give none. `VLOOKUP` and `HLOOKUP` look at the column or row they return.
- `+` and `-` give the first side's format that has one, except that a date minus a date is a number of days (no format).
- `*` and `/` give currency when either side is currency (a price times a quantity or a discount), except currency divided by currency, which is a ratio (no format). Percents and dates give no format there.
- A unary `-` or `+` keeps its operand's format; `x%` is a percent.
- `SUM`, `AVERAGE`, `MIN`, `MAX`, `MEDIAN`, `ABS`, `ROUND`, `ROUNDUP`, `ROUNDDOWN`, `SUBTOTAL`, `IFERROR` and `IFNA` give the first format among their values; `IF` among its two results; `SUMIF`, `SUMIFS`, `AVERAGEIF` and `AVERAGEIFS` take their sum or average range's; `INDEX`, `VLOOKUP`, `HLOOKUP`, `XLOOKUP` and `LOOKUP` their result range's.
- `TODAY`, `DATE`, `EDATE`, `EOMONTH` and `WORKDAY` give a date, `NOW` a date and time and `TIME` a time.
- Anything else (counts, text, comparisons, other functions) gives no format.

### 8.4 CSV format
- **Encoding:** UTF-8. On import, a UTF-8 BOM is detected and stripped; other encodings are read as UTF-8 (best effort).
- **Delimiter:** comma by default; the Import/Export dialog lets the user pick comma, semicolon, or tab.
- **Quoting:** RFC 4180 — fields containing the delimiter, quotes, or newlines are wrapped in double quotes, with embedded quotes doubled.
- **Line endings:** import accepts LF or CRLF; export writes LF.
- **Values:** export writes the **displayed/computed** values (not formulas). Text is written as it is, even when it starts with `=`, `+`, `-` or `@`, as Excel, LibreOffice and Google Sheets do; import keeps such text as text and never runs it as a formula (LibreOffice's default). Import infers numbers, percents, currency amounts, dates and times (§8.3) from the active locale, each with its format; everything else is text. Opening or importing a CSV fits each column to its data, up to 400 px wide, measured on the first 2,000 rows. Identifiers that only look numeric stay text: a leading zero (`00123`), more than 15 significant digits (a 19-digit ID), and dotted version numbers (`1.2.3`; dots make a date only in a locale that writes dates with dots, and then need a two- or four-digit year). Two-digit years use the §8.3 window.

### 8.5 Undo/redo scope
Undo/redo is **session-only** (never written into the `.ods` file) and covers all document edits. History holds up to **1,000 steps**, after which the oldest are dropped. History is cleared when the document is closed. (Undo does not cover view-only state like scroll position or zoom.) An edit that changes nothing records no step and leaves the document saved: Enter in an empty cell with nothing typed, from the cell or the formula bar, on a computer or a touch screen.

### 8.6 Calculation on open
On open, cached values from the file are shown immediately. If calculation mode is **Automatic** (the default), a background recalculation runs once to confirm values; if **Manual**, cached values are kept until the user recalculates (F9).

The mode is a document setting, saved in the file's `settings.xml`. **Data → Manual Calculation** (a checked toggle) or a click on the status bar's Auto/Manual badge switches it, which marks the document modified. In Manual mode no edit recalculates — typed values, pastes, fills, sorts, and structural edits alike (inserting or deleting rows, columns or sheets, renaming a sheet, changing named ranges); formula *text* is still adjusted at once, so references stay correct, and the dependency graph stays current so F9 gives the right answer. Volatile functions wait for F9 too. Switching back to Automatic recalculates immediately.

### 8.7 Destructive-action confirmations
- **Always confirm:** deleting a worksheet that holds data or that formulas, charts or validation lists on other sheets read (the question names how many formulas will show `#REF!`; an empty, unused sheet is deleted without asking, and undo brings it back); overwriting an existing file via Save As; closing/quitting with unsaved changes (Save / Don't Save / Cancel).
- **Save in the unsaved-changes question, where the browser can only download.** Without the save picker, Save hands the workbook to the browser as a download and the close or open goes ahead. The browser can't say whether the download was kept, so the closed workbook's crash-recovery snapshot is set aside, and the next start offers it.
- **Confirm only above a threshold:** clearing or deleting a range is silent (undo covers it) **unless** it would remove data from **more than 100 non-empty cells**, in which case Cellestra asks first.
- Everything else relies on undo rather than nagging.

### 8.7a Auto-save
Supersedes the v1 non-goal in §9. A workbook **that already has a file** is written back to it after
**30 seconds of no editing** — configurable in Preferences ▸ Saving, where **0 turns it off** and anything
below 5 seconds is treated as 5.

- **Inactivity, not a heartbeat.** Each edit pushes the countdown back, so the save lands in the pause after
  a burst of work. On a large sheet that matters twice over: a mid-burst save writes half a thought to
  disk, and its serialize competes with the typing.
- **It never asks a question.** A workbook that has never been saved has nowhere to go, and Save As is a
  dialog nobody invited — so it is left alone (and §8.7's unsaved-changes prompt still catches it on the way
  out). Nor does it run while another file operation is in flight; the same guard that stops two manual
  saves overlapping stops this one racing them.
- **It is the same write as ⌘S** — serialize on the UI thread for a consistent snapshot, then the atomic
  temp-then-rename off it (§10.2) — so an unattended save is exactly as safe as a deliberate one. The title
  bar flashes "— Saved" as it does for ⌘S, which is the only way to tell it happened.
- **A failure stands it down.** A refused write pauses auto-save and reports once, rather than raising the
  same dialog every thirty seconds; the workbook stays modified, ⌘S still works, and a manual save that
  succeeds turns it back on.
- **Unsaved work survives a crash.** Auto-save can't write a workbook that has never been saved, and nothing writes unsaved edits to the file unasked, so each tab or window also keeps a *recovery copy* of its workbook (as `.ods` bytes, with its name and file) in the page's own storage (IndexedDB). It is taken 3 seconds after editing pauses, every 30 seconds while there are unsaved edits, and when the tab is hidden or closed (on iOS, when the app goes to the background, §6.10). Saving, Revert to Saved, or leaving the workbook for another (New, Open, after the unsaved-changes question) deletes it. A copy belongs to its tab while the tab is open, so another open tab never offers it.
- **The next start offers it.** A copy no open tab owns is one whose tab ended without saving: a crash, a killed process, a power cut, or a browser closed past the unsaved-changes warning. The next start asks *Recover unsaved work?* naming the workbook, with focus on **Recover**. Recover opens it as it was, still unsaved and still tied to its file, so Save writes it there (with the usual conflict check, §10.2); **Discard** deletes the copy. With several copies the newest is offered first, and the rest wait for the start after one is recovered.

### 8.8 New-workbook and cell defaults
- A new workbook has **one worksheet named `Sheet1`**.
- **Default cell style:** Helvetica Neue, 10 pt, black text, no fill, "General" number format.
- **Default alignment:** text left-aligned, numbers right-aligned, vertically bottom-aligned, no wrap.
- **Default sizing:** column width ≈ 64 px (about 8 characters at the default font); row height ≈ 20 px.
- New sheets added later are named `Sheet2`, `Sheet3`, … (next unused number).

### 8.9 Scroll-wheel and trackpad behavior
- **Vertical scroll** is the default: turning the scroll wheel (or a two-finger vertical swipe on a trackpad) scrolls the grid up and down.
- **Horizontal scroll** happens when **⇧ (Shift) is held while turning the scroll wheel** — the same wheel motion then scrolls the grid left and right. This is for mice whose wheel scrolls only one axis; on a trackpad, a two-finger horizontal swipe scrolls horizontally without any modifier.
- Scroll speed follows the system "natural scrolling" direction setting; one wheel detent moves a few rows (or columns, when shifted). Scrolling never changes the active cell or selection, and it is **not** undoable (view-only state, per §8.5).
- ⇧ + scroll affects the **grid** only; it does not interact with the ⇧-modified keyboard shortcuts, which fire on key presses rather than wheel events.

### 8.10 Tables
- **⌘T** turns the selected range into a **table**: a named region with a **header band** and a **filter header** on each column. If the selection has an obvious header row it's used; otherwise generic headers (`Column 1`, `Column 2`, …) are added.
- A table **auto-expands**: typing a value in the row directly below it (or the column directly to its right) absorbs that row/column into the table, extending the header look, banding, filters, and any whole-column formulas. Deleting edge rows/columns shrinks it.
- Tables are stored in `.ods` as a **named database range** (`table:database-range`) — the native ODF concept LibreOffice uses — so they round-trip cleanly. **Excel-style structured references (`Table[Column]`) are not supported** (§9); formulas reference table cells with ordinary A1 or named-range references.
- **A table's look is theme chrome, not cell formatting.** The grid paints the header row's band, the header column's band, the banding stripes, and the table's outline from the active theme's palette, so a table reads as a table in light *and* dark mode. Light: header row `#C6C6C6`, header column `#DCDCDC`; dark: `#3A3A3C` and `#2C2C2E`. Both headers are neutral greys in two weights — the row darker, the column lighter — because a table's headers frame data rather than compete with it, and two weights of one grey say "the row outranks the column" where two hues would only say "these are different things". The only thing written into the cells is **bold** on the header cells: real formatting, so the emphasis survives a round-trip without freezing one theme's colours into the file. A fill the user applies themselves is document data and draws over the bands.
- **The table's outline is drawn in the header band's colour**, so the frame and the header read as one piece of chrome and follow the theme together (the AutoFilter dropdown buttons take the same colour).
- **Header column** (Data ▸ Header Column, also on a table cell's context menu) designates the table's **first column** as row labels: its cells are bolded and the grid paints the lighter band under them. Alignment is left alone — a row label is text, and text already sits left under the General default (§8.8). The corner cell belongs to the header **row**, so toggling the column never restyles it, and a table that auto-expands downward carries the look onto the new row's first cell.
- **Banded rows are off by default** (Data ▸ Banded Rows toggles them per table): banding is a reading aid the user opts into, not part of what a table is. When on, alternate data rows take a **muted, translucent tint of the header band** — banding always reads as a quiet echo of the header, never a colour of its own.
- The header-column and banded-rows designations persist as `cellestra:*` **foreign attributes** on the table's `table:database-range` (ODF permits foreign attributes; LibreOffice opens the file untroubled and ignores them). They are written only when on, so a workbook that uses neither serializes to pure vocabulary ODF.
- **Names.** Create Table suggests a name from the text just above the range, else the header row's first cell, when that text makes a valid name (spaces become underscores); otherwise the next free `Table1`, `Table2`… A table name starts with a letter or underscore, holds only letters, digits and underscores, can't look like a cell reference, and is unique among the workbook's tables and named ranges, ignoring case. The Data tab's **Name** box renames the active table (one undo step); charts bound to the table (§8.18) follow the new name. The Name Box accepts a table name and selects the table, on its own sheet. The CLI renames with `rename-table` and the `rename-table` apply op.
- A sheet may hold multiple tables; tables may not overlap each other or merged regions.

### 8.11 Sorting
- Sort applies to the selected range, or the whole table when the selection is inside one. A **header row** is auto-detected (and the choice is overridable in the Sort dialog).
- **Multi-level:** the Custom Sort dialog supports a primary "Sort by" plus additional "Then by" levels; each level is a column, a key (values), and a direction (ascending/descending). Sorting is **stable** across levels.
- Sort order follows the active locale's collation; numbers, dates, and text sort in their natural orders, with empty cells last.
- Sorting **moves cell content and styles together** and adjusts formula references per §8 (the same `ReferenceAdjuster` rules). Sort is undoable.
- **The column dropdown sorts a single column** (Sort A→Z / Z→A), replacing any prior sort. Multi-level "then by" ordering lives in the Sort dialog and the Sort & Filter dialog (§8.12a), keeping the dropdown unambiguous.

### 8.12 Filtering (AutoFilter)
- **The column dropdown is single-column:** it filters one column **by value** (checklist of distinct values), and applying or clearing it **replaces** that one filter rather than stacking across columns. Multi-column filtering (and conditions like `>100` / `*text*`) lives in the Sort & Filter dialog (§8.12a), so the dropdown stays simple.
- Filtering **hides** non-matching rows (row visibility), it never deletes them; **Clear Filter** shows the rows the filter hid again. Filter state is saved in the `.ods` database range.
- **Filtered is not hidden by hand.** As in LibreOffice, a row keeps two flags: hidden by a filter and hidden by hand (§8.14). A filter sets and clears only its own, so a row the user hid stays hidden when a filter passes it and when the filter is cleared. A save writes `table:visibility="filter"` for a filtered row and `"collapse"` for one hidden by hand; a row that is both is written as filtered, as LibreOffice writes it.
- Hidden-by-filter rows behave like manually hidden rows for display and selection. `SUBTOTAL` follows Calc: 1–11 leave out filtered rows but count rows hidden by hand; 101–111 leave out both.

### 8.12a Sort & Filter (chained pipeline)
- **⇧⌘F** (and a table cell's right-click menu) opens the unified **Sort & Filter** dialog: one ordered, editable, reorderable list of steps over a data region — each step a **Sort** (column + direction) or a **Filter** (column + a comma-separated value list, or a condition like `>100` / `*text*`). It seeds from **that region's own** live sort/filter so it edits rather than replaces, and previews how many rows survive ("Showing X of N rows") without touching the sheet.
- The step list is the user's mental model of a pipeline; it **compiles** to one multi-level `SortSpec` (sort steps top→bottom = tie-break priority) plus one ANDed `FilterSpec`. The visible-row **set** depends only on the filters, the **order** only on the sort levels — the engine is not a positional pipeline. Commit is a single undo step.
- **Scope is per region.** A **table** owns its filter/sort on its own database range; a bare-range **AutoFilter** owns them at the sheet level. The dropdown and the dialog both read and write that one owner, so a dialog opened on a table shows only that table's state — never another region's. (Inside a table, sort/filter commands and the dialog target the whole table.)

### 8.13 Data validation
- A cell or range can carry a **validation rule**: a **list** (literal values or a range reference, shown as an in-cell dropdown that leaves out blank cells and repeats, trimmed and ignoring case), or a **number / date / text-length** constraint with an operator (between, ≥, =, …).
- **List cells draw as chips.** Every cell under a list rule shows its value in a rounded chip with a chevron; an empty one shows the chevron alone. Clicking the chevron, or **Choose from List** (⌘K, or the cell's right-click menu), opens the list, which shows each item as its chip. Each item can have a **colour**, picked in the Data Validation dialog from a fixed palette (or None); a newly typed item takes the first colour no other item uses, while items read from a range and items the rule already had start with none. A colour is stored as an ordinary conditional format on the rule's cells (`cell-content()="item"` → the item's fill and text colour), so LibreOffice shows it as a coloured cell. The grid draws that colour as the chip instead of the cell's background, and on a dark theme swaps it: the dark text colour, dimmed, becomes the chip and the light fill its text. Saving the rule replaces the colour rules of the items it had and has, leaves other conditional formats alone, and is one undo step with the rule; removing the rule removes its colours.
- Each rule has an optional **input message** (shown on selection) and an **error response** on invalid entry: **Stop** (reject), **Warning**, **Information** (allow with a prompt), or **None** (allow without a word: LibreOffice's rule with "Show error message" off, stored as no `table:error-message` or one with `table:display="false"`). Default is Stop.
- Rules are stored as ODF **content validations** (`table:content-validation`) and round-trip. Validation checks input only; it does not retroactively flag values already present (e.g. from import).

### 8.14 Hide/unhide and data tools
- **Hide/unhide rows & columns** set ODF row/column **visibility**; hidden lines are skipped in layout but their data and formulas are untouched. Formulas referencing hidden cells still compute.
- **Unhide reaches past the selection.** A hidden line can't be clicked, so the selection a user *can* make sits beside the lines they want back: after hiding rows 5–7 the only headers left are 4 and 8. Unhide therefore restores the hidden lines inside the selection **plus the contiguous runs of hidden lines touching its edges** — and stops at the first visible line, so it can only ever restore what the neighbouring click implies. It is **disabled, not hidden**, when nothing is in reach. Rows a filter hid belong to the filter: the reach passes through them, but Unhide reveals only rows hidden by hand (Clear Filter shows the others).
- **Hide and the size prompts refuse a whole axis.** A column header selects every row, so Hide Rows and Row Height… are **disabled** while the selection spans every row (and the mirror image for columns) — the same rule that already stops Delete Rows from wiping a sheet. Unhide has no such limit: it touches only the runs that are actually hidden, so unhiding after ⌘A costs what is hidden rather than what is selected.
- **Remove Duplicates** scans the selected range (header-aware) and deletes rows that duplicate earlier rows across the chosen columns, keeping the first occurrence. It is undoable and reports how many rows were removed.
- **Checkbox cells.** **Checkbox** turns the selected cells into checkboxes: each gets the checkbox style, and an empty one gets FALSE so it shows an unticked box (on whole rows or columns, only where the sheet has data). Space or a click on a box ticks it. On cells that are already checkboxes, Checkbox turns them back into plain cells: an unticked box (FALSE, not a formula's result) goes back to empty, so Checkbox twice leaves empty cells as they were, and a ticked box keeps TRUE, so ticks aren't lost. Other values and formulas keep their value. The command line's `"checkbox": false` does the same.
- **Text to Columns** splits the selected single-column text into multiple columns by a chosen delimiter (or fixed width), with the same quoting rules as CSV import (§8.4); it warns before overwriting non-empty cells to the right.

### 8.15 Fill handle behavior
- Dragging the fill handle, like **Fill Down / Fill Right**, performs a **copy-fill**: values and styles are copied and relative references shift per §8 (absolute `$` refs don't). The handle shows a **copy cursor** on hover, and a drag fills the **bounding box** between the source and the cursor — extending in both axes at once, so a diagonal drag fills a whole block (the source pattern tiles to cover it).
- **The fill handle continues a series** when the drag (or the handle's double-click) goes one way, down, up, right or left. Each column of the source (each row, for a drag sideways) is read on its own, in the drag's direction, and the series runs on from it; a drag up or left runs it backwards. Styles still tile from the source, as in a copy. What makes a series, as in Excel and LibreOffice:
  - **Numbers**, two or more: the straight line through them (`1, 2` → `3, 4, 5`; `10, 20` → `30`; `1, 2, 4` → the best fit, `5.33, 6.83`). One number alone is copied.
  - **Dates**, one or more: a lone date counts on by a day, a lone time by an hour. Two dates on the same day of the month a whole number of months apart count on by months (`1/31/2026, 2/28/2026` stay at month ends, as do dates on the last day of their months), else by their step in days. Date-times step by their difference.
  - **Text ending in a whole number** (`Item 1`, `Row 007`, `Week 52`): the number counts on by one, or by the step when every source cell has the same text before it; leading zeros keep their width, and the number never goes below zero.
  - **Month and weekday names**, full or short, in English or the document's locale (`Jan`, `January`, `Mon`, `Monday`): the names go round, by one or by the step between the first two, written in the source's case (`JAN`, `jan`, `Jan`). `Q1`–`Q4` go round too.
  - **Anything else** (formulas, text, booleans, a column that mixes kinds, empty cells) is copied as before, with relative references shifted.
- **Fill Down** (`⌘D`) and **Fill Right** (`⌘R`) copy, never extend a series, as in Excel. A drag that grows the selection both down and across copies too (the source tiles over the block).

### 8.16 Command-line interface (`cellestra`)

A second face on the same brain (`architecture.md` §1): the `cellestra` command makes Cellestra useful in scripts, CI, and build pipelines. It lives in `apps/cli`, uses the same packages as the app, and has **no desktop app and no network**. Because it reuses the engine, `convert` shares the serializers, `eval` shares the formula engine, and `functions` reads the same `FunctionRegistry` as the app's autocomplete — so CLI output and GUI behaviour can't drift. Cell addressing matches the app (`Sheet1.B2`, ranges `Sheet1.A1:C10`; omit the sheet for the active/first one). No args, `-h`, or `--help` shows help.

**Baseline (the genuinely useful core):**
- `convert <in> <out>` — `.ods ⇄ CSV`, both directions (`--from/--to`, `--sheet`, `--delimiter`).
- `cat <file>` — print a sheet/range (`--sheet`, `--range`, `--format`, `--formula`).
- `get <file> <cell>` — one cell's value, or its source with `--formula`.
- `set <file> <cell> <value>` — edit a cell and save (`--in-place` or `-o`).
- `recalc <file>` — refresh the file's cached values (ideal in CI).
- `sheets` / `info` — worksheet dimensions; workbook overview (sheets, named ranges, locale, cell counts).
- `eval "<formula>"` — evaluate with no file at all (pure engine).
- `validate <file>` — opens? any formula errors / `#REF!`s / circular refs? **non-zero exit on problems.**
- `lint <file>` — the mistakes that are *not* errors: numbers/dates stored as text, formulas over only empty cells, an aggregate whose range stops just short of more data, a formula that breaks its column's pattern, non-text table headers, values violating a validation rule, unused names (`--strict` fails on warnings).
- `trace <file> <cell>` — what a formula reads, or `--dependents` who reads it, to a `--depth`; a range is one node.
- `get` reads one cell, several, or a range; `set` takes any number of `cell=value` pairs. A **named range or table name is an address** wherever a range or cell is expected.

**Extras:** `new`, `import`/`export`, `put <cell> --from grid.csv` (a block at an anchor, parsed like typing, widening columns to show what it writes but never narrowing one; `import` fits a sheet's columns as opening a CSV does, and `import` into a new file makes a workbook holding just that sheet), `stats` (count, blanks, types, distinct, sum, average, median, stdev, min, max), `find` (`--regex`, `--in values|formulas`, `--replace`), `cat --both` (`=A1*2 → 20`), `diff` (**non-zero exit on differences** — values, comments, structure: sheets, layout, tables, validations, charts, names; `--styles` adds formatting), `functions` (list / describe — same metadata as the in-app reference), `add-sheet` (`--at`, `--if-missing`) / `rename-sheet` / `delete-sheet` / `duplicate-sheet` / `move-sheet` / `sheet-color` / `group` / `ungroup`, `settings` (locale, calculation mode, active sheet), `apply <file> <ops.json>` (below), `open` (hand off to the GUI), `completions <shell>` (commands, subcommands, and every option), `man` (the whole reference — every command, option, default, convention, exit code, and JSON contract — as one Markdown page generated from the live command tree, or `--json` for the tree itself), `schema apply|report` (one JSON contract's reference), `skill [--install [--dir D]]` (the agent skill for this tool — a `SKILL.md` shipped with the CLI, printed or installed into `~/.claude/skills/cellestra/` so any agent host on any machine gets instructions that match the installed version).

**`apply` — one document, one save.** `apply <file> <ops.json|-> (--in-place | -o out) [--dry-run] [--json]` takes `{"ops": [...]}` (or a bare array) of typed operations and runs them in order through the same Core builders the verbs and the GUI use: `set` (a cell, or a 2-D `values` block at an anchor; JSON numbers/bools are typed, strings parse like typing — `=…` is a formula, dates get a date format), `clear`, `style` (bold/italic/underline/strikethrough, font, size, color, fill, align, valign, wrap, number `format`, `border`), `width`, `height`, `freeze`, `merge`/`unmerge`, `hide`/`show`, `copy`/`move`/`fill`/`paint`/`filter`, `comment`/`comment-remove`, `add-sheet` (`at`, `ifMissing`)/`rename-sheet`/`delete-sheet`/`duplicate-sheet`/`move-sheet`/`sheet-color`, `group`/`ungroup`/`edit-group`/`group-add`/`group-remove`/`move-group`, `settings`, `insert-rows`/`delete-rows`/`insert-cols`/`delete-cols`, `sort`, `table` (`replace`)/`table-options`/`table-remove`/`rename-table`, `validation` (every kind; `remove`), `name`/`unname`, `hyperlink`, `chart`/`chart-update`/`chart-remove`, `textbox`/`textbox-update`, `object-move`/`object-resize`/`object-order`/`object-remove`. The standalone verbs for these are thin fronts on the ops, so a verb and its op share one implementation. The original `{"cell", "value"|"formula"}` entries still work as an implicit `set`. The first failing op aborts the batch and nothing is written; `--dry-run` applies in memory and reports (with `--json`, the same changed/errors report a real run gives) without saving. This is the verb a script or an agent builds a sheet with — a whole table, its formulas, header style, frozen row, and chart in one process — and `cellestra schema apply` prints the op reference.

**Data, structural & layout edits (desktop parity):** the operations the Data/Insert menus expose, driving the same Core builders the GUI does (all honour `--in-place`/`-o`, write atomically, and preserve unmodeled content): `sort <range> --by B,A:desc [--no-header]`, `remove-duplicates <range> [--columns A,C]`, `split <column> -d <char>` (text-to-columns), `table <range> [--name N] [--no-header]`, `data-validation <range> (--list "a,b,c" | --source <range> | --kind whole|decimal|date|text-length --op … --value … [--max …]) [--response] [--remove]`, `table … --banded/--header-column/--resize/--remove`, `rename-table <table> <new>`, `filter <range> --where "B >5" --values "C Red,Blue" | --clear`, `copy`/`move <from> <to> [--mode]`, `fill <range> [--from] [--copy]` (continues a series as the fill handle does, §8.15; `--copy` repeats the source), `paint <from> <to>`, `style <range> [--bold …]`, `width`, `height`, `freeze`, `clear`, `name add|list|remove` (named ranges), `hyperlink <cell> <url> | --remove`, `comment list|set|remove` (§8.24: `set <cell> <text>` dates the comment now in local time, `list` gives cell, author, date and text, and `get --json` carries a cell's `comment`), `insert-rows`/`delete-rows`/`insert-cols`/`delete-cols <at> [--count N]`, `hide-rows`/`show-rows`/`hide-cols`/`show-cols <lines>`, `merge <range>`/`unmerge <cell>`, and `clean-up [--sheet S] [--dry-run]` (§8.17 — whole workbook by default; `--dry-run` reports the plan on stdout and writes nothing, so it needs neither `--in-place` nor `-o`). **Charts** (Insert ▸ Chart, §8.18) come from `chart --sheet <name> [--at <cell>] [--size <W>x<H>] [--name <name>] --type <kind> (--from <range|table> | --values <range>…) [--categories|--x-values|--bubble-sizes|--names|--stacking|--aggregate|--title|--x-title|--y-title|--no-legend]`: `--from` seeds categories+series from a tabular range (header row → series names) the way the GUI seeds from a selection, or each field can be wired explicitly. `--from` a **table name** binds the chart to the table (§8.18) — first text column as categories, number columns as series (X, Y and size for a bubble) — and `charts show` prints the binding under `table`. `--aggregate sum|average|count|min|max` sets how repeated categories combine. The command accepts only the fields a given type can plot (a scatter needs `--x-values`, a bubble also `--bubble-sizes`, a pie/doughnut a single series, stacking only on column/bar/area) and the chart round-trips as an ODF embedded object — same as a GUI-made one. Without `--at` the chart is placed beside its data as Insert ▸ Chart places it. `charts list|show|update|remove` cover the rest of a chart's life, naming a chart by `--sheet` and `--name`. **Text boxes** come from `textbox add --sheet <name> --at <cell> [--size <W>x<H>] (--text <text> | --from <file.json>)` (plain text, one paragraph per line, or the rich-text JSON of §8.22), and `textbox show|update|remove`. As in the app, a box grows taller to show its text and never shrinks by itself; the CLI estimates the text's height, since it has no display. A `--size` given is kept, with a note when the text runs past its bottom edge. `objects list|move|resize|remove|order` work on any object on a sheet (§8.21), kept objects included; `objects list --json` gives each object's kind, name, anchor cell, offset and size.

**Conventions (these matter more than any single command):**
- **Pipe-friendly:** `--format table|csv|tsv|json`; read commands default to stdout; `-` means stdin/stdout.
- **`--json` on every command, one shape:** a read prints its result as JSON; an edit prints a report — `ok`, `file`, the `changed` cells with their new value/display/formula/error, `recalculated`, every `errors` cell left in the workbook, and `circular` — so a script or agent learns about the `#NAME?` it just wrote in the same reply. A cell is always spelled the same way (`cell`, typed `value`, `display`, and `formula`/`error`/`format`/`style` only when present — `style` holds only what differs from the default, in the keys the `style` op takes, so a script can confirm the formatting it wrote). `sheets`/`info --json` describe layout too: widths, heights, hidden lines, merges, tables' options, validation rules. `man --json` carries a `contract` version. A user error under `--json` is `{"ok": false, "error": "…"}` on stdout as well as the one-line stderr message.
- **Edits are explicit and safe:** nothing overwrites without `--in-place` or `-o` — every writing verb, `apply` and the sheet verbs included; all writes are **atomic** (temp file + rename, matching the app's save rule §8.7).
- **Edits preserve unmodeled content:** a `set`/`recalc` on a file with charts/pivots keeps them **verbatim** (§8.1) — covered by a test.
- **Exit codes are first-class:** `validate` and `diff` return non-zero so they slot into CI and pre-commit hooks.
- **Same engine, same rules:** evaluation, OpenFormula translation, and locale handling are identical to the app, with a `--locale` override for scripting; `recalc` matches what the GUI would show.
- **No network, ever.**

### 8.17 Clean Up

**Two commands, not one:** **Clean Up Sheet** (`format.cleanUpSheet`) and **Clean Up Workbook**
(`format.cleanUpWorkbook`). Each is a **single undoable step**, so one ⌘Z puts back everything it did.
Which scope a run covers is the user's to say, not a heuristic's — how much of a document one undo
covers is not a thing to guess. The headless face is `cellestra clean-up` (§8.16).

**What it works on.** Every **contiguous data block** on the sheet — the same "current region" Sort,
Filter, and Table act on (§8.11) — found by walking the populated cells rather than the used range. A
lone cell is not a block. Objects on the sheet stay where they are.

**Header detection** is `DataRegion.LooksLikeHeader` asked through the coercion below: a first row of
labels over a body that holds (or would hold) numbers. The plain rule is not enough for the case Clean
Up exists for — a CSV import stores every cell as text, so "the body holds something non-text" finds
nothing and every header goes unrecognized.

**What it changes, per block:**

| Move | Rule |
|---|---|
| **Header emphasis** | Bold, centred, on the same grey the light-theme table-header band uses (`Defaults.TableHeaderFillArgb` / `TableHeaderTextArgb`) — a cleaned-up block and a table look like they came from the same program. Unlike a table's band (theme chrome, §8.10), this fill is deliberately **real formatting**: writing what the sheet should look like is Clean Up's entire job. |
| **Freeze** | The **topmost** block's header row is frozen (`FrozenRows`); columns are never frozen. A second block further down does not move the pane. |
| **Number format** | One format per column, inferred from that column's values: a date code for an all-date column; `0.0…%` for percentages; `<symbol>#,##0.00` for currency; `#,##0` for whole numbers reaching 1,000; `#,##0.00…` otherwise, to the most decimals typed in the column (minimum 2, maximum 4). Whole numbers below 1,000 stay **General** — a separator there is noise. |
| **Alignment** | Body cells return to **General** — left for text, right for numbers (§8.8), the alignment that stays right when a column's contents change. Header cells are centred. |
| **Column width** | Each column is fitted to the widest thing it will hold **after** the clean-up (the planned value under the planned style), padded and clamped exactly as the header-border double-click fits it (§8.14). A **Wrap Text** cell abstains — its text was told to fold at the column's edge. |
| **Whitespace** | Leading/trailing whitespace is trimmed from text cells; a whitespace-only cell is cleared. |
| **Numbers stored as text** | Text that is a number, currency amount, percentage, or date becomes that value — read through the same `InputParser` the cell editor uses, so a cleaned-up cell and a retyped one land identically. |

**What it deliberately does not do** — these are the guarantees, and they are why it is safe to run on
a document you did not write:

- **Formulas are never rewritten.** A formula's result still votes on its column's format; the formula
  itself is untouched.
- **A chosen number format is never overwritten.** Only a still-**General** cell takes the inferred
  format. Clean Up formats what was never formatted; it does not overrule what was.
- **Coercion is all-or-nothing per column.** Text becomes numbers only when every non-empty body cell
  in the column is (or would become) numeric. One `007` among labels means the column is left alone.
- **Identifiers stay text.** A leading-zero digit run (`007`, an area code, a zip) and any digit string
  too long to survive a `double` are identifiers, not numbers, and so are a phone number written with
  a leading `+` (`+15551234567`) and a code in exponent form (`12E3`). A column containing one is not
  coerced at all.
- **No banded rows, rules, or borders.** Static fills are the only way to draw them (conditional
  formatting is a non-goal, §9), and a striped block that cannot restripe when rows are inserted is
  worse than an unstriped one.
- **It settles.** Running it a second time changes nothing and costs no undo step; so does running it
  after a save and reopen. The report says what it *did*, never what it looked at.

**Reporting.** Each run narrates one line per sheet — "Sheet1: tidied 2 cells, formatted 2 columns,
styled 1 header row, froze the header row, resized 3 columns" — in the status line in the app and on
stdout in the CLI. Most of what Clean Up does is quiet, and a user who cannot tell whether it ran will
run it again.

**Text measurement.** Fitting a column needs a font stack, and Core has none. The app supplies a
typeface-backed measurer (the same `FormattedText` the grid draws with); the CLI, which has no display,
falls back to Core's `ApproximateTextMeasurer` — a per-character estimate, so a CLI-fitted column can
sit a pixel or two off what the app would measure.

**Frozen panes persist.** Clean Up freezes a header row and the CLI then writes the file, so the freeze
had to survive a save: `FrozenRows`/`FrozenColumns` round-trip through `settings.xml`, in the `Tables`
map of a view, where LibreOffice reads them (split mode `2` = frozen; mode `1` is a movable split and
is **not** read as a freeze).

### 8.18 Charts

**Charts float on a sheet.** A chart is an object on a cell sheet (§8.21), beside the data it plots; there are no chart sheets. **Insert ▸ Chart** (also **F11** and **⌥F1**) seeds a chart from the selection, or from the current region around the active cell when one cell is selected, and places it **beside the data**: its top-left corner one column right of the block's right edge, level with the block's top row, 480 × 288 px. When any non-empty cell lies under that box, it goes one row below the block's bottom row instead, level with its left column; when cells lie under that too, it goes back to the right of the block anyway. Either way, when charts or other objects lie under the box, it moves right (or, below the block, down) past them, 16 px clear, so a new chart never lands on another object. The new chart is selected and its panel opens. A chart is saved as an ODF embedded object (`Object N/content.xml`) in a cell-anchored `draw:frame` (§8.21), so LibreOffice opens it as an ordinary chart. A chart in a file that Cellestra can read (`ChartDocument.parse` gives a definition) shows and edits like one made in Cellestra, and is written back byte for byte until it is edited; one it can't read is a kept object (§8.21).

**The panel.** Selecting a chart opens the **chart panel** at the right of the grid, the full height of the grid, 320 px wide (on a phone, a sheet from the bottom, §6.9). As it opens, the chart scrolls into the part of the grid the panel leaves: all of it, or, when it is wider than that room, its left edge and as much as fits. A finger's tap that selects a chart selects it and nothing else: the panel opening under the finger doesn't take the tap as well. It closes when the selection goes back to cells, and **Esc** from inside it returns focus to the selected chart. The grid stays usable beside it, so a range can be picked or the data edited while the chart redraws. Every change in the panel is one undoable chart edit.

**Quick aggregate.** A selected category chart whose rows merge (§ Repeated categories below) shows a small menu button at its top-right corner naming its aggregate (**Sum**, **Average**, **Count**, **Min**, **Max**); picking one changes the aggregate in one undo step, as the panel's dropdown does, so a summary can be tried several ways without leaving the sheet.

**Size.** The chart's text, markers and gaps scale with its box: at 480 px wide or more they are full size; below that they shrink in proportion to the width, down to 60% at 288 px, and stay at 60% below it. A chart is at least 120 × 80 px.

**Charts from a table.** A chart can be **bound to a named table** (§8.10) by column names instead of cell ranges: the table, the column that labels the categories (the X column of a scatter or bubble chart), and one column per series (a bubble series also names its size column). The engine turns the binding into ranges from the table's current range and header row each time it draws, so the chart:
- **follows the table as it grows or shrinks**, row or column;
- **survives a table rename** — Rename Table rewrites the bindings in the same undo step;
- **survives column moves and header renames** — a column is found by its header name first (ignoring case); when no header has the name any more, by the column the chart last resolved to, and the binding takes the new header name;
- **falls back to its stored ranges** when the table is removed.

On save the resolved plain ranges are written into the chart object as for any chart, so LibreOffice plots it; the binding rides along as `cellestra:*` foreign attributes (`source-table` and `source-categories` on `chart:chart`, `source-column` and `source-size-column` on each `chart:series`), the way a table's header-column flag does (§8.10). A file without them reads as a range chart.

**Repeated categories.** On a category chart (column, bar, line, area, pie, doughnut, radar, filled radar), rows that share a category label become **one category**, in the order each label first appears, whether the chart reads a table or ranges. The chart's **aggregate** says how their values combine: **sum** (the default), **average**, **count** (non-empty cells), **min** or **max**. Gaps are skipped, and a group with no numbers stays a gap. Labels are trimmed, so labels that differ only in leading or trailing spaces merge. A row with a blank (empty or whitespace) label and nothing in any series, such as an empty row at the bottom of a table, is left out; the other blank-label rows merge into one **(blank)** category. Scatter and bubble charts plot every row that has anything in it. Series names in the legend are unique (a repeat gets " (2)"), and a table column with a blank header is named `ColumnN`. The aggregate is saved as `cellestra:aggregate` on `chart:chart` when it isn't sum; LibreOffice, which has no such setting, plots the rows ungrouped.

**New charts from a table.** Insert ▸ Chart with the selection in a table (or on a sheet with just one table) binds the new chart to that table: its first text column labels the categories and its number columns become series, and the panel opens in Table mode. A table with no number column falls back to seeding ranges from the selection.

**The panel: Table or Range.** A segmented **Table / Range** toggle heads the chart panel. It opens on **Table** for a bound chart, and for a chart with nothing plotted yet when the workbook has a table; otherwise on **Range**.
- **Table** mode picks by name, with no typing: a **table** dropdown; an **X / Categories** dropdown (Slice labels, Spoke labels, or X values by type); a **Values** checklist of the other columns, number columns ticked when the chart is seeded. A pie or doughnut picks one column; a scatter picks X and a checklist of Y columns; a bubble picks X, Y and size. Changing the chart type keeps the columns where the new type can plot them, and picks afresh between category and X/Y types. A binding whose table is gone says so and shows its last cells.
- **Range** mode keeps the reference fields, each with a **Pick on sheet** button: it shows the field's sheet with the field's range selected and the chart panel kept open; the user drag-selects; **Enter** (or *Use selection* on the prompt bar) fills the field and returns to the chart; **Esc** (or *Cancel*) returns unchanged. A field also takes a whole column or row (`Data.A:C`, `Data.2:3`, with or without `$`): the panel and the CLI write it out as cells (`Data.A1:C1048576`, `Data.A2:XFD3`) before storing it, so the file holds plain ranges any reader understands, and plotting, checks and value previews stop at the sheet's used range.
- **Table → Range** writes the binding's current ranges into the fields. **Range → Table** works when every range is one whole column of one table's data rows (series sharing one X column for scatter and bubble); otherwise the toggle stays on Range and says why, naming the range or series at fault. An empty chart switched to Table plots the first table.
- A **Combine rows with the same label** dropdown (Add up, Average, Count, Lowest, Highest: the aggregate) shows for category charts in both modes.
- **Make a table.** When a range chart's references are single columns on one sheet whose bounding box (extended up one row when the row above is labels) overlaps no table, the panel offers **Make a Table…**: a name field filled by the table's suggested name and checked as typed, then **Create Table**. The form lists the column names the table gets, or says a `Column 1`, `Column 2`… header row is inserted when the box has no label row. It makes the box a table with a header row and binds the chart to its columns in **one undo step** (`ChartEditCommands.makeTableForChart`). Range → Table on cells that are no table opens the same form. When the ranges sit in one table but cover only part of its rows, the refusal offers **Use Whole Columns**, which binds each range to the column it sits in. A binding whose table is gone offers **Keep These Cells** (switch to Range).
- **Checks and summary.** Under the heading, one line says where the data comes from (`ChartChecks.summary`): the table and its columns, or the cells. Each range field with a problem (not a range, no such sheet, a name cell that isn't one cell, a block instead of a line, a count that doesn't match the categories or X values) shows it under the field, with `aria-invalid` and `aria-describedby` (`ChartChecks.problems`). Bound charts are checked by the binding instead. A range field with no problem shows its first three values (or the cell count past three) underneath (`ChartChecks.sample`). A chart with no series shows a hint on how to start.
- **Type picker.** The types are a radio group of pictures with roving focus (arrows, Home, End move focus; Space, Enter or a click picks, so passing over a type changes nothing). On a bound chart, types its columns can't fill (no number column; scatter needs two, bubble three) are disabled with the reason as a tooltip.
- **Series rows.** In Range mode each series folds to one line (resolved name and values range) with **aria-expanded**; a new series with no values starts open, and a series with a problem stays open. Removing a series is announced in the status bar with **Undo**, which works only while no other edit has landed.
- **Edit Data Range…** (panel button and Chart menu) starts a pick with the chart's data block selected (the bound table, else the box its ranges span, else its sheet). Enter re-plots the chart from the block picked, as **Insert ▸ Chart** seeds from a selection (a label column, a series per other column, a header row naming them), binding to the table by column name when the block takes whole columns of one, header row and every data row; part of a table plots as ranges. Type, title, stacking, legend, axis titles and aggregate stay; one undo step, announced with **Undo**. A block with nothing to plot changes nothing and says so.
- **Labels.** Axis titles (category and X/Y charts) and **Show legend** sit in a folded **Labels** group. It opens when a chart is selected with a title set or its legend hidden, and then stays open or folded as the user leaves it, so ticking Show legend inside it doesn't fold it away.
- **Chart menu.** A **Chart** command group, enabled while a chart is selected: one command per type (checked for the current type), **Show Legend**, **Edit Data Range…**, and **Swap Rows and Columns** (`ChartSwap`): on a range chart of columns or rows side by side, categories become the series' name cells and the series' name cells become the categories; swapping twice gives the ranges back (a typed series name and a series' own **Draw as** type aren't kept). It refuses, with the reason, on a bound chart, an X/Y chart, or series that aren't side by side. **F11** and **⌥F1** insert a chart.

Every change is one undoable chart edit, with the panel's usual preview-while-typing, commit-on-change behaviour.

**Hover details.** Pointing at a chart (or tapping a selected one) highlights the mark under the pointer and shows a tooltip. Column, bar, line, area and radar charts answer for the nearest category anywhere in the plot: its label and every series' value, the hovered bar emphasised and outlined, a guide line and larger markers for lines and areas; stacked charts add the total, 100% stacked charts each value's share. A pie or doughnut slice gives its value and share of the total; a scatter or bubble point within 12 px gives its series, X and Y (named by the axis titles when set) and its size. Gaps read "—". A category that merged repeated rows notes the aggregate and the row count ("Average of 3 rows"). The hit regions and tooltip text are laid out with the chart scene, so they are pure and tested.

### 8.19 Excel import (`.xlsx`)

`.ods` stays the home format: Cellestra **reads** `.xlsx` and `.xlsm` and never writes them. Opening one converts it into a new workbook.

- **Where:** Open, drag and drop, Open Recent, the desktop app's file associations and the NAS picker all accept `.xlsx` and `.xlsm`. The CLI reads them wherever it reads a workbook (`convert book.xlsx book.ods`, `cat book.xlsx`); it refuses to write to an `.xlsx` path, `--in-place` included.
- **The result is an unsaved `.ods`.** The workbook is named after the file (`Budget.xlsx` opens as `Budget.ods`) and has no file yet, so the first Save asks where to put it, and auto-save (§8.7a) waits until then. The `.xlsx` file is never written, so the workbook opens unmodified: closing it loses nothing. A notice says the file was converted and lists what was left out.
- **Brought across:** sheets in order, the active sheet; values (numbers, text, booleans, errors, rich text as plain text); formulas (below); number formats (built-in and custom codes, which share Cellestra's dialect); fonts (family, size, bold, italic, underline, strikethrough, colour), solid fills, borders, horizontal and vertical alignment, wrapping and rotation; theme and indexed colours with their tints, resolved to plain colours; row and column formats; merges; column widths and row heights; hidden rows and columns; frozen panes; hyperlinks; workbook and sheet-scoped named ranges that name one range; dropdown lists (below).
- **Dropdown lists.** A list rule (`<dataValidation type="list">`, or its `x14` form Excel uses for lists on another sheet) becomes a Cellestra list rule (§8.13) for each range it covers. Its items are typed (`"Yes,No"`), a range, or a named range that is one range. The error style (stop, warning, information) carries over; a rule that shows no error alert lets any entry through, as in Excel. The input and error messages come across. Excel files keep no chip colours, so every item starts with none, and the Data Validation dialog sets them.
- **The default font.** The workbook's own default font (Calibri 11 in Excel) becomes Cellestra's default (§8.8), so ordinary cells carry no font style. Any other font keeps its family and size. Excel's default column width (8.43 characters) and row height (15 pt) are 64 px and 20 px, Cellestra's defaults; other sizes convert at 7 px per stored width unit (Excel stores its 8.43-character default as 9.14) and 4/3 px per point.
- **Formulas.** Excel's syntax is rewritten to Cellestra's (`Sheet2!A1` → `Sheet2.A1`, the `_xlfn.` prefix dropped), and shared formulas are expanded to each cell as a copy would move them. The file's cached results are shown, then recalculated (§8.6). A formula keeps its result **as a value** instead when Cellestra can't compute it the same way: it doesn't parse (structured references such as `Table1[Total]`, external workbooks), it calls a function the registry lacks, or it is an array or data-table formula (§9). The notice counts them.
- **Dates.** Excel's 1900 date serials are Calc's from 1 March 1900 on. A workbook on the 1904 date system has 1,462 days added to every number shown as a date (not to times or durations).
- **Left out, and named in the notice:** charts, images and shapes; conditional formatting; data validation other than lists, and lists from a formula (`INDIRECT(A1)`); comments; pivot tables; tables (their cells stay); AutoFilters; macros (`.xlsm`); chart sheets and macro sheets. Hidden sheets come in visible, since Cellestra has no hidden sheets, and the notice says so.
- **Refused with a message:** a password-protected workbook or an old binary `.xls` (both are OLE files, not ZIP) and `.xlsb`. The ZIP size cap and the XML depth limit of `.ods` reading apply.

### 8.20 Tab colours and sheet groups

A workbook with many sheets can colour their tabs and gather neighbouring sheets into named groups, each shown in the tab strip as one tab that opens a list of its sheets. Neither changes the sheets' order, so 3D ranges (`Sheet1.A1:Sheet3.B5`) and every other formula mean the same thing with or without them.

**Tab colours.**
- **Tab Colour…** (right-click a tab, the Sheet menu, ⌘K) opens a dialog of nine named colours (Red, Orange, Yellow, Green, Teal, Blue, Purple, Pink, Grey) and **No Colour**, with the sheet's current one chosen. A colour read from a file that isn't one of the nine is kept, and the dialog offers it as **Current**. The tab shows its colour as a 3 px straight bar under its name, square-ended and inset from the tab's rounded corners, in every theme. Setting or clearing a colour is one undoable edit; choosing the colour it already has records nothing.
- **Saved as LibreOffice saves it:** `table:tab-color="#rrggbb"` (ODF 1.3) on the sheet's table style (`style:table-properties`). LibreOffice reads that and its older `tableooo:tab-color`, and writes only the first; Cellestra does the same. A sheet whose colour changed gets a table style of its own, copied from the one it had, so its page settings stay.
- **`.xlsx`:** `<sheetPr><tabColor>` is read (theme and indexed colours resolved as for cells, §8.19).

**Sheet groups.**
- **What a group is.** A name, an optional colour and a **run of adjacent sheets**, at least one. A sheet is in at most one group; groups don't nest. Group names are unique in the workbook (ignoring case), 1–31 characters, and may repeat a sheet's name.
- **Making one.** **Group Sheets…** (right-click a tab, the Sheet menu, ⌘K) opens a dialog: **Name** (default `Group N`), **Colour** (the nine tab colours or none), **From** and **To** (sheet selects, both starting on the right-clicked or active sheet). OK is off, with the reason under the fields, when the name is blank or taken or when a sheet in the run is already in a group. ⌘↵ submits.
- **Changing one.** Right-clicking the group tab, or a sheet in its list: **Edit Group…** (the same dialog without From and To), **Ungroup** (the sheets stay, in place), and for a sheet in the list **Remove from Group** (the sheet moves to just after the run, so the run stays whole). Each is one undoable edit.
- **In the tab strip: one tab per group.** Where the run's sheets would be, the strip shows a single **group tab**: the group's name, the number of its sheets, an up-chevron and the group's colour as its bottom band. Its sheets never appear as tabs of their own. When the active sheet is in the group, the group tab is drawn active and reads `Q1 · March`; the grid shows March.
- **The group list opens upwards.** Clicking the group tab opens a popover **above** it, anchored to its left edge: a vertical list of the group's sheets in workbook order, each with its tab colour as a swatch and the active one ticked. Clicking a sheet shows it and closes the list; so do Esc and a click outside, putting focus back on the group tab. A list taller than the space above the footer scrolls, keeping the active sheet in view. The list's last row is **New Sheet in Group**, which inserts a new sheet at the end of the run and shows it.
- **Moving.** Dragging the group tab moves the whole run. Dropping a tab on the group tab adds that sheet to the end of the run. Inside the open list, dragging a row reorders the sheet within the run; dragging a row out of the list onto the strip takes the sheet out of the group and puts it where it is dropped. The insertion marker only shows places that keep each group in one run. Each drag is one undoable edit, 3D ranges updating as for any sheet move.
- **Rename, delete and tab colour** for a grouped sheet are on its row's right-click menu in the list, the same commands as on a tab.
- **Inserting, duplicating, deleting.** A sheet inserted or duplicated next to the active sheet joins the active sheet's group when it lands inside or at the end of the run. Deleting a group's last sheet removes the group. Undo brings the group back with the sheet.
- **Next and previous sheet** (§6.4) visit every sheet in order, grouped ones included, without opening the list; the group tab shows which one is active. The sheet switcher (⌘⇧P) lists each sheet with its group's name as secondary text and finds a sheet by its group's name.
- **Saved in the file, kept by Cellestra only.** ODF has no sheet groups, so they ride as `cellestra:*` foreign attributes on each grouped `table:table`: `cellestra:group` (the name) on every sheet of the run, and `cellestra:group-color` on the run's first sheet. LibreOffice drops the attributes when it saves; the sheets and their order are untouched.
- **What LibreOffice sees.** A grouped sheet with no colour of its own is written with the group's colour as its tab colour and `cellestra:group-tinted="true"`, so LibreOffice users still see the grouping; reading such a sheet back, Cellestra clears its own colour again. If LibreOffice has saved the file, the tint stays as an ordinary tab colour.
- **Reading a damaged file.** Runs are rebuilt from `cellestra:group` in sheet order. A name that appears in two separate runs becomes two groups, the second renamed `Name (2)` (or the next free number). A tinted sheet whose tab colour no longer matches its group's keeps that colour as its own. An empty or over-long name is dropped, leaving the sheets ungrouped.
- **CLI.** `sheets` lists each sheet's group and tab colour (and `--json` adds `group`, `groupColor` and `tabColor`). `sheet-color <file> <sheet> <#rrggbb|none>`, `group <file> <name> <from> [<to>] [--color]`, `ungroup <file> <name>`, with the matching `apply` ops (§8.16) plus `edit-group`, `group-add`, `group-remove` and `move-group`.
- **Keyboard.** The group tab is one stop in the tab strip's roving focus. Enter, Space or ↑ opens the list with focus on the active sheet (else the first); ↑ and ↓ move, Home and End jump, Enter shows the sheet, Esc closes.
- **Phone and iPad.** The group tab and list rows are 44 pt targets; below 600 px the list opens as a bottom sheet instead of a popover. A long press on a tab, group tab or list row opens the same menu as a right-click; **Group Sheets…** and **Tab Colour…** open as sheets. Reordering inside the group, and taking a sheet out, are also on each row's menu (**Move Up**, **Move Down**, **Remove from Group**); an ungrouped tab's menu has **Move Left** and **Move Right** and a group tab's **Move Group Left** and **Move Group Right**, each stepping past a whole neighbouring group as one undo step, so nothing needs a touch drag. **Delete** is the last item of a sheet's menu, after a separator.
- **Screen readers.** The group tab is a tab in the Sheets tab list with `aria-haspopup="listbox"` and `aria-expanded`, read as "Q1, group of 3 sheets, March showing". The list is a listbox of its sheets.

### 8.21 Objects on a sheet

Charts (§8.18) and text boxes (§8.22) are **objects**: they float over a cell sheet's grid and are not part of any cell. Each sheet keeps its objects in a back-to-front order. Every object has a **name**, unique on its sheet (`Chart 1`, `Text Box 2`: the kind and the next free number), saved as `draw:name`, which the CLI and screen readers use.

**Anchor and size.** An object is anchored to the cell under its top-left corner, with an offset in px from that cell's corner, and has a width and height in px at 100% zoom. Its box ignores the cells under it: changing a column's width or a row's height moves the objects anchored right of or below it but never resizes them. Inserting rows or columns before the anchor moves the object with its cell. Deleting rows or columns moves an object whose anchor is deleted to the first line after the deleted ones (the last line of the sheet if none), at offset 0 on that axis; objects are never deleted with cells. Hiding rows or columns, filtering and sorting move no object. Undo puts an object back where it was.

**Saving.** An object is saved as a `draw:frame` (a chart or a text box) inside its anchor cell, LibreOffice's "To cell" anchor: `svg:x`/`svg:y` the offset, `svg:width`/`svg:height` the size, and no end cell. An end cell (`table:end-cell-address`) is LibreOffice's "To cell (resize with cell)": LibreOffice stretches the object to reach it, measured with its own row heights and column widths, which differ from Cellestra's for lines with no size in the file. So an end cell read from a file is dropped on save, and reading takes the anchor cell, `svg:x`/`svg:y` and the size and ignores the end cell, so a file whose rows were resized elsewhere keeps each object's size. A frame in `table:shapes` (anchored to the page) is read with its position turned into a cell anchor, and saved anchored to that cell.

**Kept objects.** A frame or shape Cellestra doesn't model (a picture, a drawing shape, a chart it can't read, a form control other than a checkbox) is a **kept object**. It shows as a box with a thin dashed border, an icon and its kind ("Picture", "Shape", "Chart Cellestra can't show"), and can be selected, moved, resized, copied, layered and deleted like any object. Its XML is written back as it was read, with only the anchor, position and size attributes rewritten, and the package parts it refers to (`Pictures/…`, `Object N/`) are kept while it is.

**Selecting.** A click on an object selects it: an accent outline and eight square handles (corners and edge middles), and the active cell's outline dims. Shift-click or ⌘-click adds or removes an object from the selection, on one sheet. A click on a cell, **Esc**, or switching sheets returns to the cell selection. **Tab** and **Shift+Tab** move between the sheet's objects, back to front, while one is selected. **⌘⌥⇧O** (Select Objects) selects the first object on the sheet from the grid. The Name Box shows the selected object's name, and typing an object's name there selects it.

**Moving and resizing.** Dragging a selected object moves it and dragging a handle resizes it, both live, as one undo step each. **Shift** while dragging keeps the move to one axis, or keeps the proportions on a corner handle; **⌥** snaps the edges to cell borders. The arrow keys move the selection by 1 px, Shift+arrow by 10 px, each press one undo step (presses within 1 s merge into one). Objects stay inside the sheet: x and y are never negative. Dragging an object near the grid's edge scrolls the grid.

**Commands** (all in the catalog, so in the menus, ⌘K, the context menu and `docs/controls.md`): Cut, Copy, Paste, **Duplicate** (⌘D: the copy 16 px right and down, selected), Delete (⌫ or ⌦), and **Bring to Front**, **Bring Forward**, **Send Backward**, **Send to Back** (⌘⇧], ⌘], ⌘[, ⌘⇧[). Copy puts the objects on the clipboard as Cellestra's own data, plus a PNG of a chart and plain text of a text box for other apps. Paste with objects on the clipboard pastes them at the top-left of the visible grid when the selection is cells, or 16 px right and down of the copied ones when they are still on this sheet; a pasted chart keeps its references. Copying cells never takes objects along. The right-click menu on an object holds Cut, Copy, Paste, Duplicate, Delete, the four order commands, and the object's own (a chart's Edit Data Range… and Chart Type; a text box's Edit Text and Format…). While an object is selected, grid commands that act on cells (Bold on cells, Sort, Insert Rows…) are disabled, except where the object gives them a meaning (§8.22).

**Drawing.** Objects draw above the cells, the selection and the fill handle, and below the cell editor, menus and dialogs. They scroll and zoom with the grid. An object anchored in the frozen rows or columns stays in that pane and is clipped to it; any other object is clipped to the scrolling pane. The mouse wheel or a trackpad over an object scrolls the grid. With a mouse the pointer is a move cursor over a selected object and a resize cursor over a handle.

**Accessibility.** Each object is a focusable element in the grid region, after the grid in tab order only while selected, with `role="img"` and a label for a chart ("Chart: Sales by region, column chart"), `role="group"` for a text box with its first line as its label, and its kind and name for a kept object. Selecting an object announces it; moving or resizing announces its new anchor and size when the key or pointer is released.

### 8.22 Text boxes

**Insert ▸ Text Box** with a mouse turns the pointer into a crosshair: dragging draws the box, and a click without a drag makes a 192 × 96 px box there. While the crosshair is up, the Text Box button stays pressed and a note at the top of the sheet says to drag or click, since the crosshair itself only shows once the pointer is over the cells. On a touch screen, or from the keyboard or ⌘K, it makes the default box with its top-left corner at the active cell, scrolled into view. When the box would cover cells with data or another object there, it goes beside the data around the active cell instead, as a new chart does (§8.18). Either way the box starts in **editing**, with the caret in it. **Esc** before anything is drawn cancels.

**What a text box holds.** Paragraphs of runs. A **run** is text with its own bold, italic, underline, strikethrough, font family, size (6 to 400 pt) and colour; a run with none of them set uses the box's defaults (the workbook's default font, 11 pt, the theme's text colour, as a cell does). A **paragraph** has an alignment (left, centre, right) and may be a **bullet** item. The **box** has a fill (none or a colour; default the theme's background), a border (none or a colour at 1 px; default the theme's border colour), a vertical alignment (top, middle, bottom; default top) and 8 px padding. The model is pure and lives in the engine, with `checkInvariants`: no empty runs except the one in an empty paragraph, adjacent runs with the same formatting merged, at least one paragraph.

**Editing.** A double-click on a text box, **Enter** or **F2** on a selected one, or typing a character into a selected one (which starts with that character replacing its text, as typing into a cell does) starts editing, with the caret where the click was, at the end, or after the typed character. While editing, the formatting commands (Bold ⌘B, Italic ⌘I, Underline ⌘U, Strikethrough ⌘⇧X, Font, Font Size, Text Colour, Align Left/Center/Right, **Bullets** ⌘⇧8) apply to the selected text, or to what is typed next when nothing is selected, and the ribbon shows the state at the caret. **Enter** starts a new paragraph and **Shift+Enter** a line break inside it; Tab inserts nothing (it leaves the box: Tab ends editing and selects the next object). Paste takes plain text, keeping line breaks as paragraphs; pasted HTML keeps only bold, italic, underline, strikethrough and colour. Editing ends on **Esc** (the box stays selected), a click outside the box, or a sheet switch; the whole edit is one undo step, and an edit that changes nothing records nothing. ⌘Z while editing undoes typing inside the box.

**Formatting a selected box** (not editing): the same text commands apply to all its text, and **Format…** (also on the ribbon's Text Box group while a box is selected) sets the fill, border and vertical alignment. Each change is one undo step.

**Size.** The box grows taller as its text needs, while typing and when formatting changes, and never shrinks by itself; a box resized smaller than its text clips the text at its bottom edge. Text wraps at the box's width minus the padding.

**Saving.** A text box is a `draw:frame` holding a `draw:text-box` whose paragraphs are `text:p` (in a `text:list` for bullet items) with `text:span` runs and `text:line-break`s; run and paragraph formatting go in automatic text and paragraph styles (`fo:font-weight`, `fo:font-style`, `style:text-underline-style`, `style:text-line-through-style`, `style:font-name`, `fo:font-size`, `fo:color`, `fo:text-align`), and the box's fill, border, padding and vertical alignment in its graphic style (`draw:fill`, `draw:fill-color`, `draw:stroke`, `svg:stroke-color`, `fo:padding`, `draw:textarea-vertical-align`). A **text frame** read from a file this way edits as a text box. So does a LibreOffice **rectangle with text** (`draw:custom-shape` of `draw:type="rectangle"`, which Calc's Insert ▸ Text Box makes), saved back as a `draw:custom-shape` with its geometry kept. Formatting the model doesn't hold (a hyperlink, a field, a highlight, a tab stop) is dropped when the box is edited and kept untouched until then.

### 8.23 Conditional formatting
**Format ▸ Conditional Formatting…** gives the selected cells a list of rules, checked in order; the first that holds gives the cell its format, drawn over the cell's own style (its number format, borders and alignment stay). A rule is *Cell value is* greater than, less than, at least, at most, equal to, not equal to, between or not between one or two values or formulas, or *Formula is true* (relative references are relative to the selection's top-left cell). The format is a preset: light red fill with dark red text, yellow, green, red text, or bold; a format from a file that no preset matches is kept as it is. Rules re-evaluate as the data changes. They are saved as LibreOffice saves them (`style:map` on a cell style, with the format as a named style), so LibreOffice applies them, and they come in from LibreOffice files the same way. The dialog's rules come from the active cell; OK gives them to every selected cell and is one undo step. Removing every rule removes the formatting.

### 8.24 Comments
A cell can carry a **comment** (LibreOffice's comment, Excel's note): plain text, one or more lines, with the author and date the file gave it. A small red triangle in the cell's top-right corner marks a cell that has one.

- **Reading one.** With a pointer, hovering the cell shows the comment as its tip (`Author: text`, the text alone when it has no author), after a cell error's reason when it has both. On any device, **Comment…** opens it. A screen reader hears "has a comment" with the cell's address and value.
- **Adding and editing.** **Comment…** (`⇧F2`, on the Review tab, the cell's right-click or long-press menu, and in the command menu) opens a dialog for the active cell: a text box with the comment, the author and date under it when it has them, **Cancel** and **Save**. A new comment has no author; editing one keeps its author and sets its date to now. Saving empty text removes the comment. Each save is one undo step; saving text unchanged changes nothing.
- **Removing.** **Delete Comment** (on the Review tab, the cell's menu and in the command menu, greyed out when no selected cell has one) removes the comments of every selected cell, as one undo step. **Clear All** removes them too; **Clear Contents** (Delete) keeps them, as in LibreOffice.
- **They travel with their cells.** Inserting and deleting rows and columns, sorting, moving cells and a full paste carry a cell's comment; Paste Special of values or formulas leaves the target's comment alone. A cell with only a comment is kept, and deleting rows or columns that hold one asks first, as for data.
- **In the file.** A comment is an `office:annotation` in its cell, before the cell's text, with `dc:creator`, `dc:date` and a `text:p` per line, as LibreOffice writes it. LibreOffice's "show comment" setting (`office:display`) and the box's size and place are kept; a comment Cellestra hasn't changed is written back exactly as it was read. Excel files' notes are still left out (§8.19). CSV and printing leave comments out.

## 9. Non-goals (deliberately NOT in v1)

Intentional exclusions, not oversights.

- **Printing and page layout / print-to-PDF.** (Why it's called out: users may expect it, and it's why the menu bar has no "Page Layout.")
- ~~**Autosave / crash auto-recovery.**~~ **Superseded — both are in v1** (§8.7a). A saved workbook is written back after a pause, and every workbook, saved or not, keeps a recovery copy that the next start offers after a crash. A workbook that has never been saved is still not auto-saved to a file, because it has nowhere to be written and asking where is a dialog nobody invited.
- ~~**Charts and graphs.**~~ **Superseded — charts float on cell sheets** (§8.18). Chart sheets are gone: a file that has one opens as a sheet with the chart at A1, and nothing converts it.
- **Pivot tables.**
- **Macros / scripting.**
- **Real-time collaboration / cloud sync.**
- **Other file formats as first-class citizens** — `.ods` is the home format. `.xlsx` is read but never written (§8.19); Google Sheets is out.
- **Array / spill formulas** and **iterative calculation** for intentional circular references.
- **Excel-style structured references** (`Table[Column]` syntax). Tables exist (§8.10), but `.ods` has no equivalent reference syntax, so formulas use ordinary A1/named references; adding structured refs would break the LibreOffice round-trip (§3).
- ~~**Fill-handle series extrapolation**~~ **Superseded — the fill handle continues series** (§8.15).
- ~~**Cell comments / notes**~~ **Superseded — in v1** (§8.24).
- **Cross-platform builds.** Mac first; the architecture keeps the door open but Windows/Linux are not a v1 promise.
- **Mobile / web versions.**
- ~~**Conditional formatting.**~~ **Superseded — in v1** (§8.23). Clean Up (§8.17) still infers static formatting once, on request, and draws no banded rows.

## 10. Decisions (previously open questions, now resolved)

| Question | Decision |
|---|---|
| Fidelity for unsupported `.ods` content | Preserve verbatim and write back unchanged (§8.1). |
| Exact v1 function list | The list in §8.2. |
| Locale / number-format behavior | Document locale when specified, else system locale (§8.3). |
| Icon set / SF Symbols | Lucide (local SVGs); map a few menu items to SF Symbols on macOS (§6.6). |
| Undo depth & persistence | Session-only, 1,000 steps, not saved in the file (§8.5). |
| Default UI / discovery surface | One compact, context-aware **adaptive command bar** (collapsible, §6.3) plus the **Command Menu (⌘K)** and **sheet switcher (⌘⇧P)** as the keyboard-first surfaces (§6, §6.7). |
| Sort, filter, and tables | **In v1** (§8.10–§8.12) — everyday features. Previously deferred; now core. |
| How tables map to `.ods` | Tables are native **database ranges** (`table:database-range`) with their filters, plus `cellestra:*` foreign attributes for the header-column/banded-rows flags; the table look itself is theme chrome, not saved styling; **no Excel structured references** (§8.10, §9), to protect the LibreOffice round-trip. |
| Data validation, hide/unhide, hyperlinks, remove-duplicates, text-to-columns | **In v1** (§4 Data, §8.13–§8.14). |
| Fill-handle behavior | A one-way drag continues number, date, numbered-text and name series; anything else, Fill Down/Right and two-way drags copy (§8.15). |
| Autosave | **In v1** (§8.7a): a saved workbook is written back after 30s of no editing, configurable in Preferences (0 = off). Unsaved work, including a never-saved workbook, is offered back after a crash (§8.7a). |
| CSV specifics | UTF-8, comma default, RFC 4180 quoting, exports computed values (§8.4). |

If a new ambiguity surfaces during build, resolve it here (or in `architecture.md` for technical detail) rather than guessing in code.

### 10.1 Editing-feel decisions (resolved during build)

These "everyone expects it but nobody wrote it down" behaviors were specified and built to make
editing match spreadsheet muscle memory (§3 *Feel*). Each is implemented and tested.

| Behavior | Decision |
|---|---|
| `-2^2` precedence | A prefix sign binds **tighter** than `^`, as in OpenFormula, LibreOffice Calc and Excel: `-2^2 = (-2)^2 = 4`, `2*-3^2 = 18`, `-2^-2 = 0.25`; write `-(2^2)` for `-4`. A postfix `%` binds tighter still (`-2%^2 = (-0.02)^2`). An earlier parser bound the sign looser (`-4`), which changed the value of every signed power imported from Calc (`of:=-[.B2]^2`). OpenFormula export still spells a signed base `(-2)^2` so no reader has to guess. |
| Formula size limits | At most 8,192 tokens (Calc's limit), 256 nested parentheses, calls or signs, and a tree 1,024 levels deep (a chain of `+` counts one level per operator). Past a limit the formula is a parse error, never a stack overflow. |
| Error literals | `#REF!`, `#DIV/0!`, `#N/A`, `#NAME?`, `#NULL!`, `#NUM!` and `#VALUE!` can be typed in a formula; `#REF!` is the broken-reference node a deleted row or column leaves behind, so a formula written with one parses back. OpenFormula `[#REF!]`, `[.#REF!]`, `[.A1:.#REF!]` and `[$#REF!.A1]` all import as `#REF!`. |
| Excel 2010+ functions in `.ods` | `CONCAT` (and `TEXTJOIN`, `IFS`, `SWITCH`, `MAXIFS`, `MINIFS`, `XLOOKUP`, `XMATCH`) are written `COM.MICROSOFT.CONCAT` — Calc reads the bare name as `#NAME?` — and read back without the prefix. |
| Criteria text ordering | In COUNTIF/SUMIF a text ordering (`"<b"`, `">"`) matches **text cells only**, never numbers or blanks; an empty criteria cell means `0` (matches zeros, not blanks) — both as in Calc. |
| A range on a missing sheet | Is a single `#REF!` for the function reading it (IFERROR still catches it), not a scan of a million empty cells. |
| Ranges across sheets (`Sheet1.A1:Sheet3.B2`) | They cover the sheets from the first to the last in the current tab order, so moving a sheet in or out of that stretch changes what they add up. Renaming an end sheet renames it in the formula. Deleting a sheet in the middle changes nothing; deleting an end sheet moves that end to the next sheet inward, and deleting every sheet of the range gives `#REF!`. Inserting or deleting rows or columns on one sheet leaves the range as it is, even when that sheet is in the range: Calc moves a range only when the edit covers every sheet it spans (`ScRefUpdate::Update`), and Cellestra edits one sheet at a time. Copying the formula moves the range as usual. |
| Numbers as text | Integers a double holds exactly (below 2^53) print in full; beyond that, and from 1E+15 up for non-integers, scientific with 15 significant digits (`2^60` → `1.15292150460685E+18`), as in Calc. A literal or result that overflows a double is `#NUM!`. |
| `0.1+0.2-0.3` is 0 | Binary `+` and `−` work like Calc's `rtl::math::approxAdd`/`approxSub`: when the operands would cancel within `approxEqual`, the result is exactly 0, so `=0.1+0.2-0.3=0` is TRUE. In all other cases they are plain IEEE arithmetic (`=0.1+0.2` is still 0.30000000000000004). `approxEqual` is Calc's: the tolerance is the larger of 2^-48 of the smaller value and half its 15th significant digit (`1=1+4E-15`), and two different integers a double holds exactly never match (`1E15=1E15+1` is FALSE). SUM, AVERAGE and SUMIF use Calc's compensated `KahanSum` (Neumaier, with the last value held back and snapped the same way), so `SUM(0.1,0.2,-0.3)` and `SUM(1E16,1,-1E16)` are 0 and ten `0.1`s sum to exactly 1. They also add in Calc's order, because the order can change the result: the arguments last to first, and a range column by column (`SUM(0.2,-1E16,1E16)` is 0.2). One known difference: Calc's fast path for SUM over cells on ARM builds skips the snap, so SUM over cells holding 0.1, 0.2 and −0.3 is 2.8E-17 in Calc on Apple silicon. Cellestra gives 0, which is what x86 builds of Calc keep the snap for (`KahanSum::add(const KahanSum&)` in sc/inc/kahan.hxx). |
| Rounding and binary noise | ROUND, ROUNDUP and ROUNDDOWN leave an integer alone when rounding to 0 or more places, so `ROUND(1234567890123456,0)` keeps all 16 digits (Calc's `rtl::math::round`). INT floors after rounding to 15 significant digits, like Calc's `rtl::math::approxFloor`, so `INT((0.7+0.1)*10)` is 8, not 7. |
| Leading apostrophe | Forces the rest to literal text (`'007`, `'=x`); the apostrophe is an input flag, stripped before storage and never displayed. |
| Date entry | A typed slash date (`6/7/2026`, locale day/month order) or ISO date (`2026-06-07`) coerces to a serial and stamps a date format on a still-General cell. Bounded to slash/ISO so month names and hyphenated codes stay text. A typed time (`9:30`, `9:30 pm`, `27:15`) or a date and time is read as one too (§8.3). |
| Cut vs copy | Cut is a deferred **move** consumed by its first paste (an unused cut leaves the data); copy pastes repeatedly until Esc. Both show a marching-ants marquee (green=copy, gray=cut) that an edit or Esc clears. Return pastes once and consumes the clipboard. |
| Paste shape rules | One cell fills a multi-cell selection; a block on a single cell anchors and expands; a block on an exact-multiple selection tiles; any other mismatch pastes once and warns. In-app paste carries values, formulas, and styles; external paste falls back to TSV. |
| Fill handle | Drag fills the bounding box between source and cursor (both axes); double-click fills down to the adjacent column's length. A one-way drag continues a series (§8.15); a two-way drag tiles a copy. |
| `#####` / spill | A number in the **General** format that is too wide for its column is shown shorter first, as in Excel and Calc: with fewer decimals (`3.14159265` → `3.14159`), then in scientific notation (`1234567890123` → `1.23457E+12`), the cell's value unchanged. A number that still doesn't fit, or one with any other format, shows `#####`. A typed date or time that won't fit a column at its default width widens the column, in the same undo step (§8.3), and the CLI's `set` and `apply` widen it the same way, estimating the text's width as `clean-up` does; left-aligned text overflows into empty neighbours and clips at an occupied one. Text that still doesn't fit is clipped hard (no ellipsis) and flagged with a red double-chevron at the clipped edge — right edge for left/centre text, left edge for right-aligned — à la LibreOffice Calc. |
| Selection | Cmd+A expands region → whole sheet; Cmd+click builds discontiguous ranges; status-bar Count/Sum/Average aggregate the union; F4 cycles a reference `A1 → $A$1 → A$1 → $A1`; Tab-then-Enter returns to the tab-origin column. Undo restores the selection to the edit site. **Esc** (with no marquee to cancel first) collapses a multi-cell or discontiguous selection back to a single cell at its origin — the anchor the selection grew from. |
| What "the whole sheet" is | ⌘A's second press selects a **rectangle**, 16384 × 1048576 — it never marks cells. That is how Excel and Calc hold it too (Calc's `ScMarkData` keeps a marked *range*, `aMarkRange`, and per-column arrays only for a discontiguous mark), and it is why neither draws a million rows: the fill is clipped to the viewport and the scroll extent comes from the used range, not the selection. Cellestra's grid already does both. What has to be watched is the operations *behind* the selection, because a rectangle that size turns into a hang the moment something writes one entry per position: in-place edits and styling clamp to the used range, and so now do **copy/cut** (the clipboard block and its TSV) and **paste-fill/tile** (which anchors at the top-left past the same cap). `CellRange.CellCount` is an `int` and the whole sheet overflows it to **zero**, so an unbounded loop there does not even fail loudly — it just never ends. **And what is highlighted follows what those operations do**: the wash and the lit headers cover the clamped rectangle, not the whole grid, through the same `ClipboardBlock.CopyRange` copy calls — a selection that lights every cell promises an action over every cell, and the reader has no way to learn that copy will only take the used range. A range the user actually drew is lit exactly as drawn, blanks included. |
| Editing aids | Point mode (click a cell while editing a formula to insert its reference), live reference highlighting on the grid, and column type-ahead autocomplete. Colouring tokens *inside* the editor needs a rich-text control and is deferred. |
| Column autocomplete scope | Offers from the **contiguous block** of entries directly above the cell, nearest first — a blank cell ends the list. A **table's header row** ends it too, and is never itself offered: the header is the column's *title*, not a value some earlier row put in the column, so typing `F` under a `Fruit` header completes to nothing rather than to `Fruit`. Matching is **case-sensitive**: typing a different case is a deliberate choice, so it ends the offer and stands, rather than the completion rewriting the characters you just typed. |
| Line breaks in a cell | **⇧↩** breaks the line where the caret is; **↩** still commits. A value containing a line break grows its row to show every line without needing Wrap Text turned on, and serializes as one `text:p` per line (ODF has no newline *inside* a paragraph). |
| ⇧↩ and the two editors | The cell editor and the formula bar mirror one shared text, but **⇧↩ only grows the box the caret is in.** Collapsed, the formula bar is pinned to one line, so a break typed into the cell can't push the toolbar row down over the grid; ⇧↩ *in the bar* breaks the line there (it does not commit) and expands the bar so the new line is visible. The expanded bar tops out at 8 lines and scrolls beyond that. |
| Whole-column / whole-row formatting | A format applied to an entire column lands on the **column's default cell style** (ODF `table:default-cell-style-name`), never as a style stamped onto each of its 1,048,576 cells. Cells that already carry a style of their own are transformed in place; blank ones stay blank and **inherit**, so a cell nobody has typed in yet still looks formatted and still is once you type in it. Resolution order is **cell → row → column → workbook default** (row before column because a cell sits inside its `table:table-row` in the file). Stamping the cells instead — which is what it used to do — cost ~0.9s to apply and ~1.8s to save, and grew the used range to A1:A1048576, which is what bounds Ctrl+End, auto-fit, CSV export, and the clamp protecting later whole-sheet edits. |
| Editing a wrapped cell | The inline editor wraps too: it keeps the column's width — that is what wrap means — and grows **downward**. It also **folds its lines at that width**: a text box lays its text out against the width it was *measured* with, so the editor is measured at the rectangle it is about to occupy, not at the grid's — otherwise the lines you type break in different places than the lines the cell draws, and the caret walks the wrong ones. A cell that doesn't wrap keeps growing rightward over its empty neighbours. |
| Sticky table headers | Scrolled down inside a table, the grid's column-header strip shows the **table's** column titles in place of A/B/C, and gives the letters back the moment you scroll past the table's last row or back up to its real header row. Columns the table doesn't cover keep their letters, and a headerless table lends nothing. |
| Column auto-fit | A **Wrap Text** cell gets no vote in how wide its column should be — it was told to fold at the column's edge, so measuring it flat would ask for a paragraph's width and undo the wrap. Applies to the header double-click and to **Auto-fit Columns** (Data menu), which fits the whole **table** when the active cell is in one, and the selected columns otherwise. |
| Table column width | Committing an edit inside a table **widens** that column to fit the new value — a table is a declared shape, so a value too wide for its column means the column is the wrong width. Widen-only: a width set by hand is never clawed back, and cells outside a table never resize anything. |
| Cell text colours, drawn and edited | One rule for both, or opening a cell would change which of the two you can see. The surface is the cell's own fill, else the table band under it, else the canvas. The **"automatic"** font colour — the default black, which is the app's choice rather than the document's — is resolved against *that* surface, not against the theme alone: it takes the theme's body ink, and gives way to whichever pole the surface isn't when that ink would vanish into it. This is what keeps a light-filled cell (a table header, or any fill the document chose) readable in **dark** mode, where the theme's body ink is pale. A **hyperlink** follows the same rule with one extra step before the fallback — the opposite theme's blue, so a link on a pale header still reads as a link. An **explicitly chosen** font colour is document data and is drawn as-is; only the inline editor rescues it, and only below a 3:1 contrast ratio, because overriding a merely-lowish-contrast choice would misreport what the document says. |
| Merge Cells is a toggle | Clicking a merged cell selects the **whole** merge, so "the selection is exactly one existing merged region" is what a click on merged cells looks like — and Merge Cells there **unmerges**. A selection that merely *spans* merges is a real merge of a bigger block: it **absorbs** them (unmerge each, then merge the whole) as one undoable step. Merging never overlaps an existing region, which the model refuses outright. |
| Alignment names carry their axis | "Align Center" is two commands — across the cell and down it — so every alignment command is named for its axis: **Align Left/Center/Right (Horizontal)**, **Align Top/Middle/Bottom (Vertical)**. Both axes are ordinary catalog commands, so both reach the Command Menu, the menu bar, the radial, and rebindable shortcuts; the command bar's Align drawer only lays the vertical three out, it doesn't define them. |
| Inserted rows/cols | Inherit the formatting of the line before them. |
| Extending pins the active cell | A selection has three positions, not two: the **anchor** (where the gesture started), the **extent** (the corner a drag or Shift+extension steers), and the **active cell**, which stays pinned — on the first-clicked cell for a drag — while the extent tracks the cursor, exactly as Excel and Calc hold it. Shift+arrow and ⌘⇧+arrow step **from the extent** (or the rectangle could never grow past one cell) and the viewport follows the extent, since that is the edge that just moved. The active cell always lies inside the selection; if an extension shrinks the rectangle past it, it falls back to the anchor. |
| Sheet names | Validated: non-empty, ≤31 chars, no `: \ / ? * [ ]`, no edge apostrophe; uniqueness enforced. Deleting a referenced sheet rewrites dependents to `#REF!`. |

### 10.2 File-safety decisions (resolved during build)

| Behavior | Decision |
|---|---|
| Atomic save | Write to a sibling temp file then rename over the target, so a crash mid-write never corrupts the original `.ods`. Auto-save (§8.7a) goes through this same write, so an unattended save is exactly as safe as ⌘S. |
| LibreOffice locks | Detect a `.~lock.<name>#` beside a file and warn on open (desktop, NAS and iOS; a plain browser can't see the folder). Cellestra only reads lock files: it never writes or removes one. The NAS server also refuses to save over a file that has one (423). The line is LibreOffice's five fields — ooo-user, system user, host, edit time, user URL — comma-separated, closed with `;`, with `\`, `,` and `;` escaped inside a field; the warning names the first non-empty of the first three and the edit time as written. |
| External changes | The open workbook is watched (`OpenFileWatcher` + a `FileStamp` baseline, from `shared/`). A lock only warns about another *editor*; most of what rewrites an `.ods` — a `git pull`, a sync client, a script — never takes one. Clean workbook: reload. Unsaved edits: keep them, record the conflict, narrate it in the status line, and ask at the save (Overwrite / Reload and Lose My Edits / Cancel, with Cancel the default); auto-save stands down until it is settled. **No dialog at the moment of the change** — a workbook reload is a full deserialize and recalc, and interrupting an edit for one because a sync client touched the file is worse than the problem it reports. Repeat events do not re-record: one conflict covers everything that has landed since. **NAS documents are the exception**: the server can't push a change, so the client polls the file's ETag (every 30 s, only while the tab is visible), and a change there is another person's save, not a sync client's touch. Clean workbook: ask before reloading (Reload / Keep This Version), and never while a save, another dialog or a cell edit is open (the poll reports it again next time). Unsaved edits: a warning toast only, and the save then meets the server's `If-Match` check and the conflict dialog. **A reload can be undone**: it replaces the workbook, its recalculation graph and its history at once, so it cannot be an `IEditCommand` — the step back is the whole previous session state, kept beside the history and taken by ⌘Z once the reloaded workbook’s own history runs out, which restores the earlier document *with* its undo stack. |
| Cached vs recompute | On open, cached values are shown immediately then recomputed; cells whose recompute disagrees with the file cache are counted and surfaced (a function-coverage signal), rather than silently masked. |
| Currency keeps its symbol | Money is written as a `number:currency-style` with a `number:currency-symbol`, not as a `number:number-style`. ODF carries the symbol in that one element and nowhere else, so writing the plain style dropped it: `$#,##0.00` came back as `#,##0.00` and a currency column reopened as a thousands-separated number. Reading walks the style's children in order, so a symbol that led the code still leads it and a trailing one still trails. |
| Formatting is not edited by saving | **A format the file chose and we rewrite is a document edit nobody asked for**, and every instance of it was silent — nothing failed, the document just said something slightly different next time. So each kind gets the ODF element that actually carries it: **Text** (`@`) a `number:text-style` (it used to write *nothing*, so a Text cell reopened as Automatic and its content went back to being interpreted), **Scientific** a `number:scientific-number`, **Fraction** a `number:fraction` (with its fixed `denominator-value` for `?/4`, and no `min-integer-digits` when the code has no whole part, as LibreOffice reads it), a **textual month** its `number:textual` flag (`mmmm` reopened as `mm`, i.e. "January" became "01"), **percent** its grouping, and a **row's** whole-row format its `table:default-cell-style-name`, the twin of the column attribute that was already written. The guard is a round-trip sweep over every style property, deliberately including codes Cellestra's own UI can't produce — those come from other editors and have no other protection. |
| A literal doesn't decide a format's kind | The kind is read from the pattern only: quoted text, `\`-escapes, and bracketed colour/condition/locale tokens are skipped, while `[h]`/`[mm]` (elapsed time) and `[$…]` (currency) are kept, because those *are* the pattern. `0" days"` and `0.0;[RED]-0.0` were classified as **dates** on the strength of their "d" — so the number rendered as a date, which is worse than a bad round trip. |
| One section per format | **Known gap.** A code with negative/zero/text sections (`0.0;[RED]-0.0`) keeps only the first; Cellestra models one section, and ODF spells the rest as separate styles joined by `style:map`. Reading it no longer misclassifies it, but saving still drops the extra sections. The fix, when it comes, is to keep each data style's source XML and re-emit it verbatim when the code hasn't been touched — the same "preserve what you don't model" rule §8.1 already applies to unmodeled elements. |
| Locale separator | Formula syntax stays canonical (`,` argument separator, `.` decimal) regardless of locale — locale affects display only. Typing `SUM(1;2)` in comma-decimal locales is **not** supported in v1 (a deliberate scope limit, not an oversight). |

## 11. Possible later versions (not commitments)

~~Printing/PDF~~ (landed: **Print…** and **Export Sheet as PDF…**), ~~crash auto-recovery of unsaved work~~ (landed, §8.7a), ~~conditional formatting~~ (landed, §8.23), ~~charts~~ (landed, §8.18), pictures and shapes on a sheet (today kept objects, §8.21), pivot tables, ~~`.xlsx` import~~ (landed, §8.19), ~~cell comments/notes~~ (landed, §8.24), Excel-style structured references, ~~fill-handle series~~ (landed, §8.15), more functions (~~`SUBTOTAL`/`SUMIFS`/`XLOOKUP`~~ landed, §8.2), and eventually other platforms — once the core is rock-solid.
