# Changelog

## 2.0.0

### Before you update

- **The Mac app now needs macOS 15.4 or later.** Version 1.1.0 ran on macOS 13 and later. If your Mac has an older macOS, stay on [1.1.0](https://github.com/gridlocdev/cellestra/releases/tag/v1.1.0).
- **On Windows, uninstall the old version before you install this one.** The new installer doesn't replace it, so you would end up with two copies of Cellestra. Uninstalling the old one keeps your settings and files.
- **Windows and Linux use the system's web view.** On Windows that is WebView2, which the installer downloads if you don't have it. On Linux it is WebKitGTK 4.1, and the AppImage needs a system at least as new as Ubuntu 22.04.
- **On Windows and Linux, Export Sheet as PDF… opens the print dialog.** Choose **Save as PDF** or **Print to File** there. On a Mac it still writes the file directly.
- **On Linux, Save asks where to put a file you opened by dropping it on the window.** Open it with **Open…** instead to save straight back to it.
- **Saving a very large workbook takes more memory on a Mac.** With a million cells, a save briefly uses about 6 GB, where 1.1.0 used about 2 GB. Everyday workbooks use less memory than before.
- **`cellestra fill` now continues a series.** A source of `1, 2` fills on with `3`, and `Jan` with `Feb`. If a script relies on the source being repeated, add `--copy`, or `"copy": true` to a `fill` in `apply`.
- **If you build the desktop app yourself, you now need Rust** 1.94 or newer and [what Tauri needs on your system](https://tauri.app/start/prerequisites/).

### What's new

- **Comments on cells.** **Comment…** (`⇧F2`) on the Review tab or a cell's right-click menu adds a note to a cell. A red triangle marks the cell, and hovering it shows the note. Comments go with their cells when you copy and move them, are kept in the `.ods` file, and comments written in LibreOffice now open instead of being dropped.
- **Type a time and get a time.** `9:30`, `9:30:15` and `9:30 pm` are times of day, `27:15` is a duration of 27 hours 15 minutes, and a date followed by a time (`2026-06-07 9:30`) is a date and time, each with a matching format. A ratio such as `16:9` stays text. Times in a CSV file come in as times too.
- **SUMIFS, COUNTIFS, AVERAGEIFS and XLOOKUP.** Add, count or average the rows that meet several conditions at once. XLOOKUP looks a value up in one column and returns the matching cell, or the whole matching row, from another, with a value to show when nothing matches. Workbooks from Excel and LibreOffice that use these functions now calculate instead of keeping their last results.
- **The fill handle continues series.** Drag it down, up or sideways from `1, 2` for `3, 4, 5`, from a date for the days after it (or from two dates a month apart for the months after), from `Item 1` for `Item 2`, or from `Jan` or `Monday` for the months or days that follow. Anything else, a single number included, is copied as before, and **Fill Down** and **Fill Right** still copy.
- **Comments from the command line.** `cellestra comment list`, `comment set` and `comment remove`, and the `comment` and `comment-remove` ops in `apply`, read and write comments. `get --json` shows a cell's comment, and `diff` reports comments that changed.

### Improvements

- **A much smaller desktop app.** The Mac app is about 5 MB instead of 262 MB, and takes a little over half the memory with an everyday workbook, because it uses the system's web view instead of bringing its own browser. Your settings, recent files and any work waiting to be recovered carry over.
- **Percents and money stay numbers.** Typing `5%` stores 0.05 shown as `5%`, `$1249.50` stores the amount shown as `$1,249.50`, and `1,234` keeps its thousands separator, so formulas can use them. Before, they were text and gave `#VALUE!`. CSV files open the same way.
- **Formulas show their results in the right format.** A price times a quantity shows as money, the sum of a column of amounts shows as money, a date plus a number of days shows as a date, and `=TODAY()` shows a date, instead of a bare number such as `1157.8125`. This applies when a cell's format is still General, from the keyboard, AutoSum and the command line.
- **Long numbers fit their column.** A number in the General format that is too wide shows fewer decimals or scientific notation (`1.23E+12`), as in Excel and LibreOffice, instead of `###`.
- **A typed date and time widens its column** when it wouldn't fit a column at its default width, so it shows at once instead of `###`. Undo puts the width back with the entry. `cellestra set` and `apply` widen the column the same way.
- **Workbooks made on the command line look like ones made in the app.** `cellestra import` fits each column to its data, and into a new file it makes a workbook with just that sheet instead of an empty Sheet1 in front. `cellestra put` widens columns to show what it writes. A text box from `cellestra textbox` grows taller to show all its text instead of cutting it off.
- **Bigger on an iPad.** The cells draw a quarter bigger on an iPad, while the zoom still reads 100% and files keep the zoom they were saved with. The ribbon, sheet tabs and status bar use the sizes of iPadOS's own apps, with bigger tab names, button labels, captions and icons.
- **Open… in the iPhone and iPad app starts with Cellestra's own folder**, the one the Files app shows under On My iPhone or On My iPad, so a fresh install can save and open files without adding a folder first. The app isn't on the App Store: you install it from Xcode with your own Apple developer account ([how to build it](https://github.com/gridlocdev/cellestra/blob/v2.0.0/docs/development.md#the-ios-app)).

### Bugs fixed

- In Safari, the keyboard works as in other browsers. A button you click has the keyboard, Tab stops on buttons, and a sheet dragged within its group's list keeps the keyboard.
- In Safari, **Cut**, **Copy** and **Paste** in the Edit menu work on cells and aren't dimmed, and a copied chart's picture reaches the clipboard.
- In Safari, the last sheet tab is shown whole instead of cut off at the edge.
- Editing a time or a date and time, such as one from a LibreOffice file, and pressing Enter keeps it a time instead of turning it into text.
- Editing a duration of a day or more from a LibreOffice file and pressing Enter no longer drops the whole days.
- Text that reads like a date, such as `'2026-06-07`, keeps its apostrophe in the formula bar, so editing it doesn't turn it into a date.
- Clicking **Checkbox** a second time turns checkboxes back into plain cells without leaving `FALSE` behind. An unticked box goes back to an empty cell, and a ticked one keeps `TRUE`. `"checkbox": false` on the command line does the same.
- Clicking **Text box** on the ribbon shows that it worked: the button stays pressed, and a note on the sheet says to drag out the box or click for the default size. Before, the only sign was a crosshair that showed once the pointer reached the cells.
- On a phone or iPad, tapping a cell, typing a short entry, tapping Enter and quickly tapping the same cell again no longer opens the cell for editing as if it were a double tap.
- On an iPad, finishing an entry no longer leaves the sheet scrolled down a row with row 1 hidden under the formula bar.
- On an iPhone or iPad, typing while a dialog is open no longer edits the cell behind it.
- On a phone, a **Conditional Formatting** rule gives each field a line of its own, so the value box shows its hint and the format list shows its whole name.
- On a phone, the hint that lists a function's arguments as you type a formula wraps onto more lines instead of running off the screen.
- In dark mode, the black swatch under **Text color** and the black Text color well in **Format Cells…** have a clear edge instead of fading into the background.

## 1.1.0

### Before you update

- **Chart sheets are gone: charts now sit on the sheet beside their data.** A chart sheet in an older file opens as an ordinary sheet with the chart at its top-left corner.
- **`cellestra chart` places the chart on a sheet.** If you make charts from the command line, use `--sheet`, `--at`, `--size` and `--name`.
- **Enter and `⌘A` work differently.** **Enter** always goes straight down, even after **Tab**, instead of back to the column where you started. `⌘A` selects the cells with data first, and the whole sheet on a second press.

### What's new

- **Charts beside their data.** **Insert ▸ Chart** (`F11` or `⌥F1`) puts a chart on the same sheet as its data and opens the **Chart data** panel next to it, so you can change the data and watch it redraw. Copying a chart also puts a picture of it on the clipboard for other apps.
- **Text boxes.** **Insert ▸ Text Box** puts formatted text over the cells, with fonts, colours, alignment and **Bullets** (`⇧⌘8`). **Format Text Box…** sets the fill, border and vertical alignment. Text boxes from LibreOffice can be edited too.
- **Move and resize what's on a sheet.** Charts, text boxes, pictures and shapes show over the grid: drag to move, drag a handle to resize, nudge with the arrow keys, and layer with **Bring to Front** and **Send to Back**. Pictures and shapes show as a labelled dashed box for now, and are saved as they were.
- **A layout for phones.** The ribbon gives way to a header, where the workbook's name opens a File sheet, and a toolbar along the bottom with **⋯** for every command. Menus and dialogs open from the bottom of the screen.
- **The grid with a finger.** On a phone or an iPad, slide to scroll, tap to select, double tap to type, and hold for a cell's menu. Round handles grow the selection, header borders resize and a pinch zooms the sheet. A row of formula keys (`=`, brackets, `$`, operators and arrows) shows while you type, and the iPad's ribbon is one sliding row of finger-sized buttons.
- **An iPhone and iPad app you build yourself.** It opens and saves spreadsheets in the folders you add from the Files app. It isn't on the App Store: you install it from Xcode with your own Apple developer account ([how to build it](https://github.com/gridlocdev/cellestra/blob/v1.1.0/docs/development.md#the-ios-app)).
- **More from the chart panel.** **Make a Table…** turns a chart's cells into a table it plots by column name, and **Edit Data Range…** re-plots it from a block you select. A range can be a whole column, such as `Data.A:A`. The panel says where the data comes from and what's wrong with a range, and greys out chart types the data can't fill.
- **Sheet groups.** Right-click a sheet tab and choose **Group Sheets…** to gather neighbouring sheets under one named, coloured tab. Drag the group tab to move them all, or drop a sheet on it to add one.
- **Tab colours.** **Tab Colour…** gives a sheet tab one of nine colours, and colours in LibreOffice and Excel files show too.
- **Names for values.** A name can hold a value or a formula, such as `TaxRate` = `0.2`, so `=A1*TaxRate` works. Names like this in LibreOffice and Excel files now calculate instead of showing `#NAME?`.
- **Rename the workbook.** Click its name at the top left, or choose **File ▸ Rename…**. Beside the name you see whether it's Not saved, Edited or Saved.
- **Light cells in a dark window.** **Settings…** has a **Cell grid** theme beside **App appearance**.
- **Freeze First Column** keeps column A in view and leaves frozen rows as they are.
- **Look up a key.** **Look Up a Key…** in **Keyboard Shortcuts** (`⌘/`) shows which command any keys run.
- **Name sheets as you add them.** Turn on **Ask for a name for each new sheet** in **Settings…**.
- **Command line:** `textbox`, `objects`, `group`, `ungroup` and `sheet-color` do the same work in files.

### Improvements

- **Plain words for a broken formula.** A formula that can't be read, such as `=1+*2`, stays open with the caret at the problem and a note on what's missing.
- **Harder to delete by accident.** Delete and clear commands come last in their menus, and questions that delete or replace data start on **Cancel**.
- **Better with a keyboard.** `⌘Enter` runs a dialog's main button from any field, `F6` jumps between the ribbon, the grid and the sheet tabs, and the arrow keys move along tabs, menus and lists. **Page Up** after **Page Down** brings you back to the same cell. The focus outline shows only while you use the keyboard.
- **Clearer sheet tabs.** The selected tab is bold and underlined, bars separate the others, and **Move Left** and **Move Right** in a tab's menu reorder sheets without dragging.
- **Insert Sheet is now called New Sheet.** Searching the command menu for "insert sheet" still finds it.
- **Ranges across sheets**, such as `Sheet1.A1:Sheet3.B5`, are outlined on every sheet they cover while you edit the formula, and stay in order when you move a sheet.
- **Text follows your text size** from the browser or the iPad.
- **Back closes what's on top** in a browser, such as a dialog or a menu, instead of leaving Cellestra.
- **Ribbon tabs in the Mac title bar** give the sheet a row back in the desktop app.
- **Alignment buttons show the cell's alignment**, and every command on the ribbon and in the right-click menu has its own icon.
- **New app icon**, with a larger sparkle.
- **A more locked-down desktop app.** It can't be run as a plain Node.js program and loads only its own code.
- If you build Cellestra yourself, `just install-desktop` asks to quit a running copy, installs, then opens it again.

### Bugs fixed

- The unsaved-changes question starts on **Save**, so pressing **Enter** no longer throws your changes away.
- A file saved by LibreOffice keeps its frozen panes when it opens.
- Undoing a chart edit after saving, then saving again, saves the chart as it was.
- Ribbon buttons, menus and the **Format Cells…** checkboxes answer a tap on an iPhone or iPad.
- Formulas typed on an iPhone or iPad are no longer autocorrected, capitalised or given curly quotes.
- Leaving an empty cell with nothing typed no longer adds an Undo step or marks the workbook unsaved.
- **Checkbox** on whole rows or columns adds boxes only where the sheet has data.
- **Esc** closes a menu even when you press it the moment the menu opens.
- **Find and Replace** has a **Close** button.
- **Open from NAS** says it's loading instead of "No spreadsheets here", and the arrow keys work in its list straight away.
- `INDEX` with area number 0 gives `#VALUE!`, as in LibreOffice.

## 1.0.0

Cellestra 1.0.0 is the first stable release. Only the version number changed since 0.4.0, so the app works the same.

## 0.4.0

### What's new

- **Open Excel workbooks.** **Open…**, drag and drop, Open Recent and the desktop app's file associations accept `.xlsx` and `.xlsm`. The file opens as a new, unsaved workbook with the same name ending in `.ods`, and the first save asks where to put it, so the Excel file is never changed. Values, formulas, number formats, fonts, fills, borders, alignment, merges, column widths, row heights, hidden rows and columns, frozen panes, named ranges and dropdown lists come across. A notice lists what was left out, such as charts, comments or conditional formatting, and formulas Cellestra can't calculate keep their last result as a value.
- **Dropdown lists look like chips.** Every cell with a list rule shows its value in a rounded, coloured chip with a chevron, and an empty one shows the chevron. Pick each item's colour in **Data Validation…**: new items get a colour of their own. Click the chevron, or run **Choose from List**, to pick an item from a list of chips. The colours are saved as conditional formats, so LibreOffice shows them as cell fills.
- **Move rows and columns with the Option key (Alt on Windows and Linux).** **⌥↑** and **⌥↓** move the selected rows one step, and **⌥←** and **⌥→** move the selected columns, trading places with their neighbour. Cells, sizes and formatting go with them, formulas follow the moved cells, and the selection moves too. Nothing moves past the edge of the sheet or splits a merge or a table.
- **CLI reads `.xlsx`.** Every command that reads a workbook reads `.xlsx` and `.xlsm` too, and prints what was left out on stderr. `convert book.xlsx book.ods` converts one. Writing to an `.xlsx` (`--in-place`, `-o`, or `convert` to `.xlsx`) is refused, and the file stays as it was.

### Improvements

- **Shortcuts and typing stay in the dialog that's open.** ⌘K and the other shortcuts no longer open behind Settings, **Go to Sheet** or **Open Recent**. A dialog's first field takes focus as it opens, so what you type straight away goes into it instead of the cell behind. Picking a function in **Insert Function** leaves you typing in the cell.
- **Tab and Shift+Tab move the highlight** in the command menu and **Go to Sheet**, like the arrow keys.
- **Saving is steadier.** Closing the window while a save runs waits for it to finish, then closes or asks. Auto-save waits while the close question is open. ⌘S with nothing unsaved writes nothing. **Revert** stops if you type while it reads the file, as a refresh does.
- **Screen readers can step through list popups.** The command menu, **Go to Sheet**, **Open Recent**, **Insert Function** and the **Open from NAS** file list each have a name, and their rows are options.
- If you run the NAS server yourself, it reads its port from `CELLESTRA_PORT`. `PORT` still works when that isn't set.

### Bugs fixed

- **A dropdown list taken from another sheet offers that sheet's items.** It used to read the same cells on the sheet you were on, in the dropdown, in **Data Validation…** and when checking what you typed.
- A date you type keeps the same format after you save and reopen the file.
- A resized empty row at the bottom of a sheet keeps its height after a save.
- A very large number in a date-formatted cell, such as 1000000000, no longer disappears when the file is saved and reopened.
- **Fill Down**, **Format Painter** and **Chart Sheet** on whole columns or the whole sheet no longer freeze the app: they stop at the cells in use.
- **⌘Z** with a dialog open no longer brings old typing back into the formula bar.
- After **Revert to Saved**, the next start no longer offers to recover the changes you dropped.
- Opening or saving on a NAS that has stopped answering gives up after 20 seconds instead of waiting forever.
- A failed save in the desktop app or on the NAS server is reported instead of being passed over for the next one.

## 0.3.0

### Before you update

- **If you use the CLI on a workbook set to manual calculation,** commands that change cells now leave formula results alone, as the app does. Run `cellestra recalc` to update them.

### What's new

- **Charts can work from a table.** A chart sheet's panel has a **Table** / **Range** switch. In **Table** mode you pick the table, the column for the categories and the columns to plot from lists of column names, with no typing. The chart grows when the table grows, and keeps working when you rename the table or a column. **Insert Chart Sheet** with the cursor in a table starts a chart that plots its number columns.
- **Pick a range on the sheet.** In **Range** mode, the ⌖ button next to each range opens the data sheet so you can drag over the cells, then **Enter** brings you back to the chart.
- **Repeated categories are combined.** Column, bar, line, area, pie and radar charts show a label that appears on several rows once, adding up its values. The **Aggregate** list switches to Average, Count, Smallest or Largest. LibreOffice still shows every row.
- **Hover over a chart to read it.** A tooltip shows the category, slice or point under the pointer with its values, the total and share where they apply, and how many rows a combined category holds.
- **Tables have names you can see and change.** A new table is named after the text above it or its first header. Rename it in the **Name** field on the table's ribbon tab, or type a table's name in the Name Box to select it.
- **Opening a CSV fits the columns** to their contents (up to 400 pixels wide), without marking the file as changed.
- **CLI:** `rename-table`, a table name in `chart --from`, `--aggregate` for charts, and `remove-duplicates` and `split` in `apply` files.

### Improvements

- **Autofit matches what the grid shows,** using the grid's own font and padding, so fitted columns are no longer a little too wide.
- **Large clears and sheet deletes ask in Cellestra's own dialog** instead of the browser's box.
- **The desktop menu stays in step** with the layout, the collapsed ribbon, the format painter and the find text.
- **Charts leave out empty rows,** and blank labels share one "(blank)" category. Series without a name are called "Series 1", "Series 2" and so on.
- **List dropdowns skip blank items** and show each item once.
- **The CLI reports a refused edit in one line** instead of a stack trace.

### Bugs fixed

- **Import CSV** fills the current sheet, as one step you can undo, instead of replacing the open workbook. It asks first when the sheet holds more than 100 cells.
- Duplicating a chart sheet no longer makes the copy overwrite the original's chart when you save.
- Date and time formats that carry a locale tag, such as `[$-409]h:mm AM/PM`, are no longer treated as currency.
- `cellestra open` opens the installed app instead of a blank Electron window.
- `cellestra rename-sheet` updates the formulas that name the sheet.
- Replacing a validation rule from the CLI keeps the old rule on the cells outside the new range.
- `cellestra import` into an existing sheet clears its old column widths, merges and other layout.
- `cellestra chart --from` works with sheet names that contain spaces.
- A CLI save over a hard-linked file no longer empties it first, and a read-only file is refused.

## 0.2.3

### Improvements

- **More of a LibreOffice file survives a save.** Row and column groups (and whether they're collapsed), rows and columns repeated on every printed page, manual page breaks, workbook structure protection, and macros bound to document events are all kept. Groups, breaks and print titles move with their rows and columns when you insert or delete.
- **Filtered rows and rows you hid are kept apart.** Clearing a filter no longer shows rows you hid by hand, **Unhide** shows only the rows you hid, and a save tells LibreOffice which is which. SUBTOTAL 1–11 skips filtered rows, and 101–111 also skips rows you hid, as in Calc.
- **Editing is faster on big sheets.** An edit re-measures only the rows it changed, where it used to re-measure the whole sheet.
- **Moving around is smoother in the desktop app.** The menu bar is no longer rebuilt on every arrow key, and it no longer closes an open menu when nothing in it changed.

### Bugs fixed

- Dates in a column formatted as dates are saved as dates, not as plain numbers, and CSV export writes them as the grid shows them.
- ROUND keeps large whole numbers exact, and INT gives the same result as Calc for sums like `INT((0.7+0.1)*10)`.
- `VALUE` with an impossible date, such as `9999-12-40`, gives #VALUE! instead of stopping the recalculation.

## 0.2.2

### Improvements

- **Large edits and undo use less memory.** Clearing, sorting or filling checkboxes over whole columns keeps only the cells that hold something for undo, and a very large paste or fill no longer runs out of stack.
- **Files that only look changed aren't reloaded.** When a sync client or a script touches the open file without changing it, your document and its undo history stay. A real change that arrives while a dialog, a cell edit or a save is open is reloaded once that's over.
- **Print Selection on whole columns or rows** prints only the part that holds something, not thousands of empty pages.

### Bugs fixed

- A styled block, or columns formatted below a header row, no longer spreads to the whole row or column when the file is reopened.
- Closing the window, quitting, or opening another file while you're typing in a cell keeps what you typed.
- Text pasted from another app without tabs goes in as lines in one column, instead of being split at its commas.
- **Overwrite** after a conflict on the NAS still warns when LibreOffice has the file open.
- In a browser that can only download, **Save** in the unsaved-changes question also keeps a recovery copy, which the next start offers, in case the download wasn't kept.
- Undo and redo no longer lose a step when it fails partway.
- Undo brings back a deleted sheet even when its name came from a file and wouldn't be allowed if you typed it.
- A formula calling a function Cellestra doesn't have keeps the value LibreOffice saved, instead of showing `#NAME?`.
- Cut and paste, and a full copy and paste, keep a cell's comment and its mixed text formatting.
- Applying conditional formatting keeps the rules from the file that the dialog can't show.
- Files that repeat cells or merged cells millions of times are refused with a clear message instead of using up all the memory.

## 0.2.1

### What's new

- **Ranges across sheets.** `=SUM(Sheet1.A1:Sheet3.B2)` adds up the same area on every sheet from Sheet1 to Sheet3. COUNT, AVERAGE, MIN, MAX and the other totals read them too.
- **SUBTOTAL.** It totals a range but leaves out rows a filter hid and other subtotals inside it, so a grand total doesn't count twice. Functions 101–111 also leave out rows you hid. Results update as soon as you hide, show or filter rows.
- **SUMPRODUCT** multiplies matching cells of two or more ranges and adds up the products.
- **INDEX picks an area.** Its fourth argument chooses one range from a list joined with `~`, such as `=INDEX((A1:B4~D1:E4), 2, 1, 2)`.
- **A space between two ranges is their overlap**, as in Calc: `=SUM(A1:C5 B4:D8)`.
- **Autofit several columns at once.** Double-click the edge of a selected column's header to fit every selected column to its contents.
- **A None alert for validation rules.** A rule with the **None** response accepts any entry without a word, like a LibreOffice rule with its error message switched off.

### Improvements

- The status line names whole columns and rows as `B:C` and `2:4`, and says which columns an autofit changed.

### Bugs fixed

- Double-clicking a column header's edge autofits in Chrome, Edge and Safari.
- Validation rules whose error message is switched off in LibreOffice no longer reject entries, and a save keeps the message off.
- TRUE and FALSE cells count as 1 and 0 in SUM, COUNT, AVERAGE, MIN, MAX and PRODUCT, as in Calc.
- Formulas that point at another sheet keep pointing at it when LibreOffice copies the cell to a different sheet.

## 0.2.0

### Before you update

- **The NAS server needs a token on your network.** When the server listens on anything other than localhost, as the Docker image does, it now refuses to start without `CELLESTRA_TOKEN`. Set a token in your container settings, or set `CELLESTRA_NO_AUTH=1` if you really want it open to everyone on the network.
- **Find Next is F3 on Windows and Linux.** **Ctrl+G** is now **Go To**. On a Mac, Find Next stays **⌘G**.

### What's new

- **A status bar.** It shows what you just did ("Pasted A1:C4", "Undid Sort"), when the file was last saved, and whether calculation is automatic or manual. Click the badge to switch.
- **Manual calculation.** Turn on **Manual calculation** in the Formulas tab to stop recalculating after each change, including row and column inserts. Press **F9** to bring every result up to date.
- **Find and Replace, one at a time.** **Replace** changes the current match and moves on, and a list shows every match so you can click straight to it.
- **Faster keyboard selection and moves.** **⇧Space** selects rows, **⌃Space** selects columns, **⌃G** goes to a cell or named range, **Esc** shrinks a selection back to one cell, and after a run of **Tab**, **Enter** goes back to the column you started in.
- **Sticky table headers.** When you scroll down inside a table, the column headers show the table's titles.
- **Close.** **File › Close** (⌘W on desktop) closes the document and asks about unsaved changes first. The desktop app has a **Window** menu, and **Quit** in the File menu on Windows and Linux.
- **LibreOffice warnings.** Opening a file that someone has open in LibreOffice says who and since when, on desktop and on the NAS.
- **Outside changes on the NAS.** If someone else saves the file you have open, Cellestra offers to reload it, or warns you before your next save if you have edits of your own.
- **More formula syntax.** Join ranges with `~`, take their overlap with `!`, and write arrays inline, such as `=SUM({1,2;3,4})`. `CONCATENATE` is new.
- **Cut-off text is marked.** Text cut short by a filled neighbour or its own cell shows a small red chevron at the edge where it stops.
- **Fraction formats.** Formats such as `# ?/?` and `?/4` show numbers as fractions, and LibreOffice's fraction formats open and save intact.
- **Accessibility.** Screen readers hear the active cell and its value as you move, plus every message the app shows. Dialogs keep keyboard focus inside them, and **Reduce motion** stops the copy marquee's animation.

### Improvements

- **Big files open with much less memory.** A sheet with a million cells now peaks at about 415 MB, less than a third of what it took before.
- **Files keep more of what LibreOffice wrote.** Comments and shapes anchored to a cell, rich text inside cells, cell styles, currency and percentage values, and error cells all come back as they were saved.
- **The document's language counts.** Number display, sorting and Text to Columns follow the language saved in the file.
- **CSV works like other spreadsheets.** IDs with leading zeros, long numbers and version numbers such as `1.2.3` stay text on import.
- **Sorting and lookups match Calc more closely.** Text sorts by your language's rules, errors sort after TRUE and FALSE, criteria accept `~` to escape wildcards, and exact lookups stop at the first match.
- **Pinch and ⌘-scroll zoom the sheet**, not the whole page.
- **The Name Box jumps to named ranges.**
- **Deleting a sheet** asks first only when something would be lost, says how many formulas will show `#REF!`, and can be undone.
- **Clearing more than 100 filled cells** asks first.
- **Print** gives each row the height its content needs.
- **Tiny numbers** show in scientific notation in General format instead of as 0.
- **Times round their seconds** instead of cutting them off.
- **Row and column inserts and deletes** no longer copy the whole sheet for undo, which saves a lot of memory on big sheets.
- **A range where one value is needed**, such as `=A1:A3*2`, uses the cell in the formula's own row or column, as in Calc.
- If you use the `cellestra` command line: edits saved to `.csv` or `.tsv` files are written as text, `.tsv` uses tabs, and usage errors exit with code 2.

### Bugs fixed

- A cut in one document no longer moves cells when you paste in another.
- Edits typed while a slow file opens are no longer lost.
- Save As and Export work while an auto-save is running.
- Saving in the browser no longer overwrites a file another app saved since you opened it.
- Saving on desktop notices outside edits even when the file's date didn't change.
- The formula bar writes only what you typed, into the cell you were editing.
- Saving a CSV document saves its own sheet, not whichever sheet is active.
- The cell editor stays open when the window loses focus.
- **⇧⌘=** inserts rows instead of zooming in.
- Desktop Save As keeps the right file extension.
- Pasting past the last row or column is refused with a message, instead of losing cells.
- Formulas Cellestra can't read keep their last value.
- A formula that adds up a range across several sheets shows `#VALUE!` instead of a wrong total, and is saved back as it was.
- A LibreOffice chart in the first cell of an otherwise empty sheet is saved as it was, instead of being redrawn as a Cellestra chart.
- SUMIF recalculates when the cells it sums change.
- Sheet names with spaces or symbols are quoted correctly in formulas and in saved files.
- The sheet tab menu has a solid background.
- The NAS server and the desktop app refuse to replace read-only files, and a crash while saving a hard-linked file no longer leaves it empty.
- Saving to the NAS works through a proxy that changes the server's `ETag` headers.
- A slow folder listing in the NAS browser no longer replaces a newer one.
- **Export PDF** asks before replacing a file.
- **Replace All** keeps text cells as text.
- An auto-save that fails says why, once, and waits for you to save instead of trying again on every pause.
- Clearing the auto-save interval in Settings keeps the current interval instead of turning auto-save off.
- Cellestra opens in a browser that blocks site storage, instead of showing a blank page.
- **AutoSum** with the whole sheet selected no longer freezes the app.
- **Clean Up Sheet** keeps phone numbers and codes such as `12E3` as text.
- Font, size and colour controls and **Export Sheet as CSV…** are switched off on a chart sheet, where they changed or exported something else.
- Cached values are kept when you open a file in manual calculation mode.
- Text that spills in from a cell scrolled out of view is drawn.
- The first accented or IME character typed into a cell is kept.
- Hyperlinks come along when you copy, cut, paste or fill.
- **Remove Duplicates** ignores case.
- `ROUND` with negative digits, `MOD`, `SQRT` of a negative number, `INDEX` with 0, and TRUE/FALSE in criteria now give Calc's results.
- Other document types and password-protected files get a clear message instead of a broken open.

## 0.1.1

### What's new

- **Downloads for macOS, Windows and Linux.** The desktop app now comes ready to install: a `.dmg` for Apple silicon or Intel Macs, an installer for Windows and an AppImage for Linux. You no longer need to build it from source.

## 0.1.0

The first release of Cellestra, a spreadsheet editor for OpenDocument spreadsheets (`.ods`) that runs in your browser, on your NAS and on the desktop.

### What's new

- **Edit LibreOffice files without breaking them.** Cellestra reads and writes `.ods` and keeps anything it doesn't understand intact, so files round-trip to LibreOffice. **Import CSV…** and **Export Sheet as CSV…** handle CSV and TSV, and **Export Sheet as PDF…** prints a sheet.
- **Formulas that match Calc.** 47 functions with LibreOffice Calc's syntax, automatic recalculation, circular-reference detection, **Insert Function…** and autocomplete as you type.
- **Formatting in one place.** **Format Cells…** covers number formats, fonts, fills, borders, alignment, wrapping and rotated text. **Conditional Formatting…** colours cells by value, and **Clean Up Sheet** formats a whole sheet to match what it holds in one undo step.
- **Data tools.** Sort, **AutoFilter**, **Create Table**, **Data Validation…**, **Remove Duplicates**, **Text to Columns…** and cell checkboxes.
- **Charts.** **Chart Sheet** charts the selected data, and the chart is saved in the `.ods` so LibreOffice opens it too.
- **Every command from the keyboard.** `⌘K` searches every command and shows its shortcut, `⌘⇧P` switches sheets, and `⌘/` lists all the shortcuts.
- **Three ways to run it.** In the browser, where nothing is uploaded; on a NAS with Docker, opening and saving files in the folders you choose; or as an Electron desktop app with native menus and file associations.
- **A command line.** The `cellestra` command converts, reads, edits, recalculates and checks `.ods` files from scripts and CI with the same engine as the app.
