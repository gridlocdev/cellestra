# Changelog

## Unreleased

### What's new

- **Comments on cells.** **Comment…** (`⇧F2`) on the Review tab or a cell's right-click menu adds a note to a cell. A red triangle marks the cell and hovering it shows the note. Comments go with their cells when you copy and move them, are kept in the `.ods` file, and comments written in LibreOffice now open instead of being dropped. **Delete Comment** greys out when the selection has none.
- **Type a time and get a time.** `9:30`, `9:30:15` and `9:30 pm` are times of day, `27:15` is a duration of 27 hours 15 minutes, and a date followed by a time (`2026-06-07 9:30`) is a date and time, each with a matching format. A ratio such as `16:9` stays text. Times in a CSV file come in as times too.
- **SUMIFS, COUNTIFS, AVERAGEIFS and XLOOKUP.** Add, count or average the rows that meet several conditions at once, and look a value up in one column and return the matching cell, or the whole matching row, from another, with a value to show when nothing matches. Workbooks from Excel and LibreOffice that use them now calculate instead of keeping their last results.
- **The fill handle continues series.** Drag it down, up or sideways from `1, 2` for `3, 4, 5`, from a date for the days after it (or from two dates a month apart for the months after), from `Item 1` for `Item 2`, or from `Jan` or `Monday` for the months or days that follow. Anything else, a single number included, is copied as before, and **Fill Down** and **Fill Right** still copy.

### Improvements

- **A much smaller desktop app.** The Mac app is about 5 MB instead of 262 MB, and takes a little over half the memory with an everyday workbook, because it uses the system's web view instead of bringing its own browser. Your settings, recent files and any work waiting to be recovered carry over. On a Mac it needs macOS 15.4 or later.
- **The command line keeps up with the app.** `cellestra fill` continues a series as the fill handle does (`1, 2` → `3`, `Jan` → `Feb`, `Item 1` → `Item 2`, dates by days or months); `--copy` repeats the source as before. `cellestra comment list`, `comment set` and `comment remove`, and the `comment` and `comment-remove` ops in `apply`, read and write comments; `get --json` shows a cell's comment and `diff` reports comments that changed.
- **Percents and money stay numbers.** Typing `5%` stores 0.05 shown as `5%`, `$1249.50` stores the amount shown as `$1,249.50`, and `1,234` keeps its thousands separator, so formulas can use them; before, they were text and gave `#VALUE!`. CSV files open the same way.
- **Formulas show their results in the right format.** A price times a quantity shows as money, the sum of a column of amounts shows as money, a date plus a number of days shows as a date, and `=TODAY()` shows a date, instead of a bare number such as `1157.8125`. This applies when a cell's format is still General, from the keyboard, AutoSum and the command line.
- **Workbooks made on the command line look like ones made in the app.** `cellestra import` fits each column to its data as opening a CSV does, and into a new file makes a workbook with just that sheet instead of an empty Sheet1 in front. `cellestra put` widens columns to show what it writes. A text box from `cellestra textbox` grows taller to show all its text instead of cutting it off.
- **Long numbers fit their column.** A number in the General format that is too wide shows fewer decimals or scientific notation (`1.23E+12`), as in Excel and LibreOffice, instead of `###`.
- **A typed date and time widens its column** when it wouldn't fit a column at its default width, so it shows at once instead of `###`. Undo puts the width back with the entry. `cellestra set` and `apply` widen the column the same way.
- **Bigger on an iPad.** The cells draw a quarter bigger on an iPad, while the zoom still reads 100% and files keep the zoom they were saved with. The ribbon, sheet tabs and status bar use the sizes of iPadOS's own apps: bigger tab names, button labels, captions and icons.
- **Open… on iPhone and iPad starts with Cellestra's own folder**, the one the Files app shows under On My iPhone or On My iPad, so a fresh install can save and open files without adding a folder first.

### Bugs fixed

- **Safari: the keyboard works as in other browsers.** A button you click has the keyboard, Tab stops on buttons, and a sheet dragged within its group's list keeps the keyboard.
- **Safari: Cut, Copy and Paste in the Edit menu work on cells** and aren't dimmed, and a copied chart's picture reaches the clipboard.
- **Safari: the last sheet tab is shown whole** instead of cut off at the edge.
- On a phone or iPad, tapping a cell, typing a short entry, tapping Enter and quickly tapping the same cell again no longer opens the cell for editing as if it were a double tap, which also kept a finger from dragging the fill square right after.
- Clicking **Text box** on the ribbon shows that it worked: the button stays pressed and a note on the sheet says to drag out the box or click for the default size. Before, the only sign was a crosshair that showed once the pointer reached the cells.
- On an iPad, finishing an entry no longer leaves the sheet scrolled down a row with row 1 hidden under the formula bar. The sheet now scrolls back when the formula keys go away.
- Clicking **Checkbox** a second time turns checkboxes back into plain cells without leaving `FALSE` behind: an unticked box goes back to an empty cell, and a ticked one keeps `TRUE`. `cellestra` `"checkbox": false` does the same.
- Typing while a dialog such as **New Comment** is open on an iPhone or iPad no longer edits the cell behind it.
- A **Conditional Formatting** rule gives each field a line of its own when space is short, so the value box shows its hint and the format list shows its whole name, such as _Light red fill, dark red text_, on a phone.
- A new comment shows the time you wrote it in your own time zone, not hours off.
- On a phone, the hint that lists a function's arguments as you type a formula wraps onto more lines instead of running off the screen, so long ones such as XLOOKUP's show every argument.
- In dark mode the black swatch under **Text color**, and the black Text color well in **Format Cells…**, have a clear edge instead of fading into the dark background.
- Editing a time or a date and time, such as one from a LibreOffice file, and pressing Enter keeps it a time instead of turning it into text.
- Editing a duration of a day or more, such as `27:15`, and pressing Enter no longer drops the whole days.
- Text that reads like a date or time, such as `'2026-06-07`, keeps its apostrophe in the formula bar, so editing it doesn't turn it into a date.

## 1.1.0

### Before you update

- **Chart sheets are gone: charts now sit on the sheet beside their data.** A chart sheet in an older file opens as an ordinary sheet with the chart at its top-left corner. `F11` and `⌥F1` insert a chart on the sheet you're on. On the command line, `chart` takes `--sheet`, `--at`, `--size` and `--name` instead of making a chart sheet.
- **Insert Sheet is now New Sheet**, on the **+** button, the Insert tab and in the command menu. Searching the command menu for "insert sheet" still finds it.

### What's new

- **Cellestra on iPhone and iPad.** A new iOS app runs the same spreadsheet full screen on an iPhone or an iPad. **Open…** lists the folders you add with **Add Folder…** from the Files app (iCloud Drive, On My iPhone or iPad, or another provider), and Cellestra saves there as the desktop app does: atomically, and asking first when someone else changed the file. Print and Export PDF use iOS's print sheet and the Files picker. You install it from Xcode with your own Apple developer account (see the development guide).
- **A layout for phones.** On a phone the ribbon gives way to a header with the workbook's name, which opens a File sheet, and a toolbar along the bottom by your thumb: Undo, Redo, a row of tools you slide sideways, and **⋯** for every command. Menus, the command menu, filters and dialogs open along the bottom of the screen, and while you type in a cell the toolbar and sheet tabs step aside so you see more rows.
- **The grid with a finger.** On a phone or an iPad a slide scrolls, a tap selects, a double tap starts typing, and holding a finger opens a cell's or a header's menu. Round handles on the selection grow it, the fill square fills, and header borders drag to resize. Pinching zooms the sheet around your fingers, and ✕ and ✓ in the formula bar cancel or keep an edit.
- **Formula keys above the keyboard.** While you type in a cell on a phone or an iPad, a strip of keys types `=`, brackets, `:`, `,`, `$`, quotes and the operators, with ← and → to move the caret. With a split, floating or hardware keyboard on an iPad it sits under the formula bar.
- **A ribbon for fingers on an iPad.** On a touch screen the ribbon's tabs, buttons, menus and swatches are big enough for a finger, in one row that slides sideways with a shadow showing there's more. Upright, the Home tab fits Clipboard, Font and Alignment without scrolling. With the keyboard up on its side, the ribbon folds to one row so you can still see the cell you're typing in.
- **Charts sit beside their data.** **Insert ▸ Chart** puts the chart on the same sheet, to the right of the data or below it, and opens its **Chart data** panel beside the grid (along the bottom on a phone) so you can change the data and watch it redraw. Charts move, resize, copy and delete like pictures, and copying one also puts a picture of it on the clipboard for other apps.
- **Text boxes.** **Insert ▸ Text Box** puts a box of text over the cells. Bold, Italic, Underline, Strikethrough, **Text Color…**, fonts, sizes, alignment and the new **Bullets** (`⇧⌘8`) work on the selected text, and **Format Text Box…** sets its fill, border and vertical alignment. Text boxes from LibreOffice open as text boxes and are saved back as they were. The CLI has `textbox add`, `show`, `update` and `remove`.
- **Select, move and resize what's on a sheet.** Charts, pictures, text frames and shapes from a LibreOffice file now show over the grid. Click to select, drag to move, drag a handle to resize (Shift keeps the proportions, ⌥ snaps to cell borders), nudge with the arrow keys and layer with **Bring to Front** and **Send to Back**. They stay with their cells when you insert or delete rows and columns. What Cellestra can't draw yet shows as a labelled dashed box and is saved as it was. The CLI's new `objects` command lists, moves, resizes, layers and removes them.
- **More from the chart panel.** **Make a Table…** turns a range chart's cells into a table the chart plots by column name. **Edit Data Range…** re-plots a chart from one block you select on the sheet, keeping its type and look. A chart range can be a whole column or row, such as `Data.A:A`.
- **Sheet groups.** Right-click a sheet tab and choose **Group Sheets…** to gather neighbouring sheets under one name and colour, shown as one tab with a list of its sheets. Drag a group tab to move all its sheets, or drop a sheet tab on it to add the sheet. Groups are saved in the `.ods` file, and the CLI has `group` and `ungroup`.
- **Tab colours.** **Tab Colour…** picks one of nine colours for a sheet tab. It's saved the way LibreOffice saves it and comes in from LibreOffice and Excel files.
- **Rename the workbook.** Click its name at the top left, or choose **File ▸ Rename…**. A saved file is renamed in its folder. Every layout shows the save state beside the name: Not saved, Edited or Saved with the time.
- **Names for values.** A name can hold a value or a formula, such as `TaxRate` = `0.2`, not only a range, so `=A1*TaxRate` works. Such names from LibreOffice and Excel files now calculate instead of showing `#NAME?`.
- **Name a sheet as you add it.** Turn on **Ask for a name for each new sheet** in **Settings…**. **New Sheet in Group…** adds a sheet at the end of a group.
- **Look up a key.** **Keyboard Shortcuts** (`⌘/`) has **Look Up a Key…**: press any keys to see which command each one runs.
- **Light cells in a dark window.** **Settings…** has a **Cell grid** theme beside **App appearance**, so the window can be dark around light cells or the other way round.
- **Freeze First Column** keeps column A in view, on the **View** tab and in the command menu.
- **Ribbon tabs in the Mac title bar.** In the desktop app on a Mac, the ribbon tabs sit in the title bar, which gives the sheet a row back.

### Improvements

- **A clearer chart panel.** A line under the heading says where the data comes from, range problems show under their field, and each range field shows its first few values. Chart types are a row of pictures, with the ones the data can't fill greyed out and the reason given. Series fold to one line, removing one offers **Undo**, and axis titles and **Show legend** sit in a folded **Labels** group. A new **Chart** menu holds the chart types, **Show Legend** and **Swap Rows and Columns**.
- **Plain words for a broken formula.** A formula that can't be read, such as `=1+*2`, keeps the edit open with the caret at the problem and a note that says what's missing ("A value is missing before '*'.").
- **Safer menus.** Clear All, Delete Columns, Delete Rows, an object's Delete, Remove Table and a sheet's Delete come last in their menus, after a separator. Replace All is set apart from Find Next and stays greyed out until something matches. Questions that delete or replace data start on **Cancel**.
- **Move sheets without dragging.** A sheet tab's menu has **Move Left** and **Move Right**, and a group tab's has **Move Group Left** and **Move Group Right**.
- **Better with a keyboard.** `⌘Enter` runs a dialog's main button from any field. `F6` and `Shift+F6` jump between the ribbon, the grid and the sheet tabs. The arrows, `Home` and `End` move along tab strips, the toolbar, menus and lists. `Page Down` and `Page Up` scroll a page and keep the cursor's place on screen. `⌘A` selects the cells with data first and the whole sheet on a second press. **Enter** always goes straight down, even after **Tab**.
- **Focus you can see, only when you need it.** Every control shows focus in the app's focus colour, only while you use the keyboard, and closing a dialog puts focus back where it was.
- **Cleaner sheet tabs.** Thin bars set the tabs apart, the selected tab is bold and underlined in the accent colour, and the tabs use all the room up to the status text.
- **Text you can read on a touch screen, and text that follows your text size.** On a phone or an iPad, menus, lists and dialogs use 16 px text, and every field is big enough that the iPhone doesn't zoom in. The app's text now grows and shrinks with the text size set in the browser or on an iPad.
- **Every dialog fits a finger.** On a phone or an iPad, rows, fields, checkboxes, colour swatches and short buttons in the dialogs and the chart panel are at least 44 points wide and tall. A tap on a file in **Open…** opens it.
- **3D ranges in formulas.** A range across sheets, such as `Sheet1.A1:Sheet3.B5`, is outlined on every sheet it covers while you edit the formula, and moving a sheet keeps its ends in order, as LibreOffice does.
- The alignment buttons show which alignment the cell has, the way **Bold** shows bold.
- **Back closes what's on top.** In a browser, Back closes the open dialog, menu or command menu instead of leaving Cellestra.
- **New app icon**, with a larger sparkle on the spreadsheet's corner.
- **Desktop app hardening.** The packaged app can't be run as a plain Node.js program, ignores `NODE_OPTIONS` and `--inspect`, and loads only its own app code.
- If you build Cellestra yourself, `just install-desktop` now asks to quit a running Cellestra, installs, then opens it again.

### Bugs fixed

- Taps on an iPhone or iPad no longer go missing: buttons, menus, the formula keys and ✕ and ✓ answer the first tap, and a tap beside an open menu only closes it.
- Format Cells checkboxes tick and untick with a finger.
- Tapping a chart on an iPad only selects it, instead of sometimes switching its type through the panel opening under the finger.
- Ticking **Show legend** no longer folds the chart panel's **Labels** group away.
- Leaving an empty cell with nothing typed no longer adds an empty Undo step or marks the workbook unsaved.
- Typing in a cell low on an iPhone screen no longer pushes the app up behind the status bar, and turning an iPad upright no longer leaves a blank band below the app.
- Pinching the grid in Safari no longer zooms twice as fast as your fingers.
- Formulas typed on an iPhone or iPad are no longer autocorrected, capitalised or given curly quotes.
- Undoing a chart edit after saving, then saving again, saves the chart as it was.
- A file LibreOffice saved keeps its frozen panes when it opens.
- **Checkbox** on whole rows or columns puts boxes only where the sheet has data.
- `INDEX` with area number 0 gives `#VALUE!`, as LibreOffice does.
- Removing a chart series no longer opens or folds the series after it.

## 1.0.0

Cellestra 1.0.0 is the first stable release. Nothing changed since 0.4.0.

## 0.4.0

### What's new

- **Open Excel workbooks.** **Open…**, drag and drop, Open Recent and the desktop app's file associations accept `.xlsx` and `.xlsm`. The file opens as a new, unsaved workbook with the same name ending in `.ods`, and the first save asks where to put it, so the Excel file is never changed. Values, formulas, number formats, fonts, fills, borders, alignment, merges, column widths, row heights, hidden rows and columns, frozen panes, named ranges and dropdown lists come across. A notice lists what was left out, such as charts, comments or conditional formatting, and formulas Cellestra can't calculate keep their last result as a value.
- **Dropdown lists look like chips.** Every cell with a list rule shows its value in a rounded, coloured chip with a chevron, and an empty one shows the chevron. Pick each item's colour in **Data Validation…**: new items get a colour of their own. Click the chevron, or run **Choose from List**, to pick an item from a list of chips. The colours are saved as conditional formats, so LibreOffice shows them as cell fills.
- **Move rows and columns with the Option key.** **⌥↑** and **⌥↓** move the selected rows one step, and **⌥←** and **⌥→** move the selected columns, trading places with their neighbour. Cells, sizes and formatting go with them, formulas follow the moved cells, and the selection moves too. Nothing moves past the edge of the sheet or splits a merge or a table.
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

- **Import CSV** fills the current sheet again, as one step you can undo, instead of replacing the open workbook. It asks first when the sheet holds more than 100 cells.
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
- **Editing is faster on big sheets.** An edit re-measures only the rows it changed, where it used to re-measure the whole sheet. On a sheet of 50,000 rows of wrapped text, that's under a millisecond instead of about 50.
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

- A styled block, or columns formatted below a header row, no longer spreads to the whole row or column when the file is reopened. A header over several formatted columns opens instantly again instead of being refused as too large.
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
- **Fraction formats.** Formats such as `# ?/?` and `?/4` show numbers as fractions, and LibreOffice's fraction formats open and save intact.
- **Accessibility.** Screen readers hear the active cell and its value as you move, plus every message the app shows. Dialogs keep keyboard focus inside them, and **Reduce motion** stops the copy marquee's animation.

### Improvements

- **Big files open with much less memory.** A sheet with a million cells now peaks at about 415 MB instead of about 1.5 GB.
- **Files keep more of what LibreOffice wrote.** Comments and shapes anchored to a cell, rich text inside cells, cell styles, currency and percentage values, and error cells all come back as they were saved.
- **The document's language counts.** Number display, sorting and Text to Columns follow the language saved in the file.
- **CSV works like other spreadsheets.** IDs with leading zeros, long numbers and version numbers such as `1.2.3` stay text on import. Text that starts with `=` is written and read as plain text.
- **Sorting and lookups match Calc more closely.** Text sorts by your language's rules, errors sort after TRUE and FALSE, criteria accept `~` to escape wildcards, and exact lookups stop at the first match.
- **Pinch and ⌘-scroll zoom the sheet**, not the whole page.
- **The Name Box jumps to named ranges.**
- **Deleting a sheet** asks first only when something would be lost, says how many formulas will show `#REF!`, and can be undone.
- **Clearing more than 100 filled cells** asks first.
- **Print** gives each row the height its content needs.
- **Tiny numbers** show in scientific notation in General format instead of as 0.
- **Times round their seconds** instead of cutting them off.
- **Undoing** a row or column insert or delete is faster on big sheets.
- **The NAS server checks an open file for changes** with a quick look at the file instead of reading it all.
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
- SUMIF recalculates when the cells it sums change.
- Sheet names with spaces or symbols are quoted correctly in formulas and in saved files.
- The sheet tab menu has a solid background.
- The NAS server refuses to replace read-only files and keeps hard links intact.
- A slow folder listing in the NAS browser no longer replaces a newer one.
- **Export PDF** asks before replacing a file.
- **Replace All** keeps text cells as text.
- A failed auto-save is reported once instead of on every try.
- Cached values are kept when you open a file in manual calculation mode.
- Text that spills in from a cell scrolled out of view is drawn.
- The first accented or IME character typed into a cell is kept.
- Hyperlinks come along when you copy, cut, paste or fill.
- **Remove Duplicates** ignores case.
- `ROUND` with negative digits, `MOD`, `SQRT` of a negative number, `INDEX` with 0, and TRUE/FALSE in criteria now give Calc's results.
- Other document types and password-protected files get a clear message instead of a broken open.

## 0.1.1

- **Downloads for macOS, Windows and Linux.** The desktop app is now on the [Releases page](https://github.com/gridlocdev/cellestra/releases/latest): a `.dmg` for Apple silicon or Intel Macs, an installer for Windows and an AppImage for Linux. You no longer need to build it from source. The apps aren't signed yet, so [Getting started](https://github.com/gridlocdev/cellestra/blob/main/docs/getting-started.md#download) explains how to open them the first time.

## 0.1.0

The first release. Cellestra is a spreadsheet editor for OpenDocument spreadsheets (`.ods`) that runs in your browser, on your NAS and on the desktop.

- **Edit LibreOffice files without breaking them.** Cellestra reads and writes `.ods` and keeps anything it doesn't understand intact, so files round-trip to LibreOffice. **Import CSV…** and **Export Sheet as CSV…** handle CSV and TSV, and **Export Sheet as PDF…** prints a sheet.
- **Formulas that match Calc.** 47 functions with LibreOffice Calc's syntax, automatic recalculation, circular-reference detection, **Insert Function…** and autocomplete as you type.
- **Formatting in one place.** **Format Cells…** covers number formats, fonts, fills, borders, alignment, wrapping and rotated text. **Conditional Formatting…** colours cells by value, and **Clean Up Sheet** formats a whole sheet to match what it holds in one undo step.
- **Data tools.** Sort, **AutoFilter**, **Create Table**, **Data Validation…**, **Remove Duplicates**, **Text to Columns…** and cell checkboxes.
- **Charts.** **Chart Sheet** charts the selected data, and the chart is saved in the `.ods` so LibreOffice opens it too.
- **Every command from the keyboard.** `⌘K` searches every command and shows its shortcut, `⌘⇧P` switches sheets, and `⌘/` lists all the shortcuts.
- **Three ways to run it.** In the browser, where nothing is uploaded; on a NAS with Docker, opening and saving files in the folders you choose; or as an Electron desktop app with native menus and file associations.
- **A command line.** The `cellestra` command converts, reads, edits, recalculates and checks `.ods` files from scripts and CI with the same engine as the app.
