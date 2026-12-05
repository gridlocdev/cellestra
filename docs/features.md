# Features

Cellestra is a spreadsheet editor for OpenDocument spreadsheets (`.ods`). It runs in the browser, on your NAS and on the desktop, all from the same code. Every command is in one catalog, so the ribbon, the menus, the command menu and the shortcuts always agree.

![Cellestra in dark mode with the Home ribbon open: a small monthly budget with bold column headings Month, Rent, Groceries, Transit and Total, amounts in dollars for January to April, and an Average row whose selected total cell shows the formula =AVERAGE(E2:E5) in the formula bar, with the grid zoomed to 160%](images/budget.webp)

## Three ways to run it

- **In the browser.** Open an `.ods`, `.csv` or `.tsv` file from your computer, edit it, and save it back. Everything happens in the page; nothing is uploaded.
- **On your NAS.** A small server shows the folders you choose, so you can open and save spreadsheets on the NAS from any browser on your network.
- **On the desktop.** An Electron app with native menus, file associations and normal Open and Save dialogs. On a Mac the ribbon's tabs sit in the title bar, between the workbook's name and the command search, and move to a row of their own when the window is too narrow.

See [Getting started](getting-started.md) for each one.

## Files

Cellestra reads and writes `.ods` and keeps anything it doesn't understand intact, so LibreOffice files survive a round trip. Pictures, text frames, shapes and charts that LibreOffice placed on a sheet are kept with the cell they sit on, and move with it when rows or columns are inserted or deleted; Cellestra doesn't show them yet. **Import CSV…** replaces the active sheet with a CSV or TSV file's data (one undo brings the sheet back); opening or importing a CSV fits its columns to the data (up to 400 px wide, measured on the first 2,000 rows), **Export Sheet as CSV…** writes the sheet out as CSV, and **Export Sheet as PDF…** and **Print…** print a sheet with the settings in **Page Setup…**. **Open Recent…** lists the files you used last. Click the workbook's name at the top left, or choose **Rename…**, to rename it: the extension stays, a saved file is renamed on disk in its folder (Cellestra won't replace another file, or rename one LibreOffice has open), and unsaved edits stay unsaved. Where the browser can't rename the file, the new name is used for the next save and the original file is left alone. **Close** (`⌘W`) asks about unsaved changes, then closes the window in the desktop app or starts a blank workbook in the browser.

When LibreOffice has a file open, it keeps a `.~lock.<name>#` file beside it. Opening that file in the desktop app or from the NAS reads the lock and warns who opened it and when, for example “Opened by Ada on 14.11.2026 10:22 in LibreOffice – your changes may conflict.” The file still opens, and Cellestra never writes or removes lock files. A plain browser can't see the folder around a file, so it can't warn.

**Open…** also opens Excel workbooks (`.xlsx` and `.xlsm`). The workbook opens as a new, unsaved file with the same name ending in `.ods` (`Budget.xlsx` becomes `Budget.ods`), and the first save asks where to put it, so the Excel file is never written. Values, formulas, number formats, fonts, fills, borders, alignment, merges, column widths, row heights, hidden rows and columns, frozen panes, named ranges and dropdown lists come across. Charts, images, comments, conditional formatting, other data validation rules, pivot tables, AutoFilters and macros are left out, and a notice lists the ones the file had. A formula that uses a function Cellestra doesn't have keeps its last result as a plain value, and hidden sheets are shown.

While a file from the NAS is open, Cellestra checks every 30 seconds whether someone else saved it (only while the tab is visible). If you have no unsaved changes it offers to reload the file. If you do, it warns you, and saving then asks whether to overwrite their version, save a copy or reload.

## Formulas

Formulas have 47 functions, automatic recalculation and circular-reference detection. The formula syntax matches LibreOffice Calc. **Insert Function…** picks a function, autocomplete suggests names and arguments as you type, and **Recalculate** (F9) recalculates everything. **Manual Calculation** (or a click on the Auto/Manual badge in the status bar) stops formulas recalculating after each edit until you press F9, which helps in a slow workbook; the mode is saved with the file, and switching back to automatic recalculates at once. **Show Formulas** shows the formulas in place of their results, and **Named Ranges…** names a cell or range, or a value such as `TaxRate` = `0.2` that formulas can use (`=A1*TaxRate`).

## Formatting

Number formats (general, number, currency, percent, date, time, scientific and text), fonts, fills, borders, alignment, wrapping and merges. **Format Cells…** has every option in one dialog, **Conditional Formatting…** colours cells by their values, and **Format Painter** copies formatting from one cell to others.

**Clean Up Sheet** and **Clean Up Workbook** read what the sheet holds and format it to match: a styled, frozen header row, a number format per column, alignment by type, columns fitted to their contents, and trimmed whitespace and numbers stored as text. It is one undo step.

## Find and Replace

**Find…** (`⌘F`) and **Find and Replace…** (`⌘H`) search the sheet's shown values and formulas, ignoring case. The dialog lists every match with its cell address and text; click one to go there. **Find Next** and **Previous** step through the matches, **Replace** replaces the match at the active cell and moves on to the next, and **Replace All** replaces every match in one undo step. Text stays text when it is replaced, so `007` doesn't turn into `7`.

## Data tools

- **Sort Ascending**, **Sort Descending** and **Custom Sort…** sort a range by one or more columns, and **Sort & Filter…** chains sorts and filters in one dialog.
- **AutoFilter** adds a filter dropdown to each column. Filtered-out rows are hidden, not deleted.
- **Create Table** turns a range into a named table with a header band and filter buttons. The name comes from the text just above the range or its first header cell when that makes a valid name (`Monthly sales` becomes `Monthly_sales`), otherwise `Table1`, `Table2`… The **Name** box in the Data tab's Table group shows the table the cursor is in and renames it, and typing a table's name in the Name Box selects the table.
- **Data Validation…** limits what a cell accepts, for example a dropdown list or a number range. A list read from cells skips blank cells and repeats.
- **Dropdown lists show as coloured chips.** Each item can have its own colour, picked in Data Validation. Click a cell's chevron, or use **Choose from List**, to pick an item. LibreOffice shows the colours as cell fills.
- **Remove Duplicates** and **Text to Columns…** tidy imported data.

## Charts

**Insert ▸ Chart** (`F11` or `⌥F1`) charts the selected data, or the block of data around the active cell, and puts the chart on the same sheet beside the data: to its right, or below it when the right is taken. The new chart is selected and its **Chart data** panel opens beside the grid (along the bottom on a phone), so you can change it while you look at the data. Edit a cell the chart plots and it redraws at once. With the selection in a table, the chart plots the table: its first text column labels the categories and its number columns are the series. A chart is an object on the sheet, so it moves, resizes, layers, copies and deletes like the others (see [Objects on a sheet](#objects-on-a-sheet)); a small chart draws its text smaller so it still fits. Charts are saved in the `.ods` file, so LibreOffice opens them too. A chart sheet from an older file opens as a sheet with the chart at its top-left corner.

![A floating column chart, Sales by quarter, beside the small table of North and South sales it plots, selected, with its Chart data panel open on the right of the grid showing the title, the chart types with Column picked, and the cells it plots](images/chart.webp)

A chart can plot a table by its column names instead of cell ranges. It then follows the table: rows added at the bottom show up in the chart, and renaming the table or a column header doesn't break it. Removing the table leaves the chart on the cells it last plotted.

Rows that repeat a category label, such as several sales for one region, show as one bar or slice. The chart adds them up by default; it can show their average, count, smallest or largest value instead. Empty rows are left out, and rows with a blank label share one "(blank)" category. Scatter and bubble charts plot every row that has data. While such a chart is selected, a small list on its corner switches how the rows combine, without opening the panel.

Hovering a chart shows what is under the pointer. On a column, bar, line, area or radar chart that is the category nearest the pointer with every series' value there (the hovered bar in bold, a stack's total, and each share on a 100% chart); on a pie or doughnut the slice's value and share; on a scatter or bubble chart the nearest point's X, Y and size. A category that merged repeated rows says so, for example "Sum of 3 rows". On a touch screen, tap to see it.

The panel shows while one chart is selected and closes with its **✕** or a click on a cell; `Esc` in the panel goes back to the chart. It opens with a **Table / Range** switch. In Table mode you pick a table and tick the columns to plot. In Range mode you type cell ranges, or press the pick button beside a field, select the cells on the sheet and press Enter (Esc goes back without changing anything). A whole column or row, such as `Data.A:A` or `Data.2:2`, is written out as cells (`Data.A1:A1048576`) so other spreadsheet apps read it too; the chart plots it only down to the last used row.

A line under the panel's heading says where the chart's data comes from, such as "From table “Sales”: Sales and Cost by Region" or "From cells Data.A2:C7". A range that can't plot says why under its field, for example when it names a sheet that doesn't exist or has fewer values than there are category labels. A range that can plot shows its first few values under the field, such as "January, February", so you can see you picked the right cells. A chart with nothing plotted yet says how to start.

When a range chart's cells could be a table, the panel offers **Make a Table…**. It asks for the table's name, filled in from the labels above the data, and lists the column names the table will get (or says a header row is added when the data has none), then makes the cells a table and plots its columns by name, all as one undo step. Choosing **Table** for cells that aren't a table yet opens the same form. When the ranges sit in a table but cover only some of its rows, **Use Whole Columns** plots the whole columns instead. A chart whose table was removed offers **Keep These Cells** to go on plotting the cells it last showed.

The chart type is a row of pictures; arrow keys move between them, and Space or Enter picks one. A type the table's columns can't fill, such as bubble with fewer than three number columns, is greyed out and its tooltip says why. Each series in Range mode folds to one line with its name and values range, and opens to show its fields; a series with a problem stays open. **Remove** on a series shows a notice with **Undo**. The axis titles and **Show legend** sit in a folded **Labels** group.

**Edit Data Range…** in the panel and the **Chart** menu re-plots the chart from one block of cells: it shows the chart's data selected on its sheet, you select the block (labels in the first column, a series in each other column) and press Enter. The chart keeps its type, title and look, and plots a table by column name when you pick whole columns of it, header included. **Undo** puts the old data back.

The **Chart** menu and the command menu have each chart type, **Show Legend**, **Edit Data Range…** and **Swap Rows and Columns**, which turns the series into categories and the categories into series. `F11` inserts a chart of the selection.

## Objects on a sheet

Charts, text boxes, pictures and shapes sit over the grid as **objects**, each tied to the cell under its top-left corner, so it moves with that cell when rows or columns are inserted or deleted above or left of it. Click an object to select it (the cells' selection dims), Shift-click or ⌘-click to add or remove one, and click a cell to go back to the cells. Drag an object to move it, or one of its eight handles to resize it; Shift keeps a move to one direction and a corner's resize to the same proportions, and ⌥ snaps the edges to cell borders. Dragging near the edge of the grid scrolls it. The arrow keys nudge the selection 1 px (Shift: 10 px), and a run of nudges undoes in one step. `Tab` moves between objects, `Delete` removes them, `⌘D` duplicates them, `⌘C`, `⌘X` and `⌘V` copy, cut and paste them (a copied chart also goes on the clipboard as a picture, and a text box as its text, for pasting into other apps), and **Bring to Front**, **Bring Forward**, **Send Backward** and **Send to Back** layer them. **Select Objects** (`⌥⇧⌘O`) selects the sheet's first object, and typing an object's name in the Name Box selects it, which then shows the object's name. While objects are selected, commands that change cells are greyed out. Pictures and shapes Cellestra can't draw yet show as a labelled dashed box you can still move, resize, layer and delete; they are saved as LibreOffice wrote them. On a touch screen, sliding a finger over an object scrolls the grid, a tap selects it, a held finger opens its menu, and the handles are round and big enough for a finger.

## Text boxes

**Insert ▸ Text Box** puts a box of text over the cells. With a mouse the pointer turns into a crosshair: drag to draw the box, or click for a 192 × 96 px one there (`Esc` cancels). From the command menu, the keyboard or a touch screen, the box appears at the active cell. Either way you are typing in it at once. `Enter` starts a new paragraph and `Shift+Enter` a new line in the same one; `Esc` stops typing and leaves the box selected, `Tab` moves on to the next object, and a click outside or another sheet ends the edit too. Everything typed in one go undoes in one step, and `⌘Z` while typing undoes inside the box. Double-click a text box to type where you clicked, press `Enter` or `F2` on a selected one to type at the end, or just start typing to replace its text, as in a cell. **Bold**, **Italic**, **Underline**, **Strikethrough**, the font, size and **Text Color…**, the three alignments and **Bullets** (`⇧⌘8`) apply to the selected text, or to what you type next when nothing is selected, and the ribbon shows the format at the caret; with the box selected but not being typed in, they apply to all its text. **Format Text Box…** (on the ribbon's Text box group and the box's right-click menu, with **Edit Text**) sets its fill, its border and whether the text sits at the top, middle or bottom. Paste keeps line breaks as paragraphs and keeps only bold, italic, underline, strikethrough and colour from a web page. The box grows taller as its text needs and never shrinks by itself. Text boxes are saved in the `.ods` file as LibreOffice's text boxes, and text frames and LibreOffice text boxes in a file edit the same way. On a phone, a tap selects a text box and a second tap types in it; while it is being typed in, the bottom toolbar holds its text commands and **Format Text Box…**, which opens as a sheet from the bottom.

![A text box over the cells beside a trip budget, being typed in: a blue bold heading, Lisbon trip, over three bullet items, with the bold words March 1 selected and the ribbon's Bold and Bullets buttons on](images/text-box.webp)

## Sheets and the grid

A workbook has any number of sheets: **New Sheet**, **Rename Sheet…**, **Duplicate Sheet** and **Delete Sheet** manage them, **Tab Colour…** marks a sheet's tab with one of nine colours (kept in the file, and read from LibreOffice and Excel files), and **Go to Sheet…** jumps to one by name. With **Ask for a name for each new sheet** on in **Settings…**, a new sheet asks for its name first instead of being called `Sheet5`. **Freeze Panes** keeps header rows and columns in view, **Freeze First Column** keeps column A in view and leaves any frozen rows frozen, rows and columns can be hidden, resized and fitted with **Autofit Columns**, and **Zoom In** and **Zoom Out** change the view. Scrolled down inside a table, the column headers show the table's column titles in place of A, B, C. Text cut off by a filled neighbour (or its own merged cell) shows a small red chevron at the edge where it is cut.

The status bar under the grid narrates the last edit ("Pasted A1:C4", "Inserted rows", "Undid Sort"), sums the selection, and shows the calculation mode (Auto or Manual), the zoom, and when the file was last saved ("Saved 14:05", or "Edited" once it has changed since).

## Sheet groups

A **sheet group** gathers neighbouring sheets under one name and colour; the tab strip shows each group as one group tab that opens a list of its sheets upwards. **Group Sheets…** (on a tab's right-click menu, the Home tab's **Format** menu and the command menu) makes one, and **Edit Group…**, **Ungroup** and **Remove Sheet from Group** change it; the list's **New Sheet in Group** row, or **New Sheet in Group…** in the command menu (which asks which group), adds a new sheet at the end, and a row's right-click menu moves its sheet up or down within the group. Dragging works too: drag a group tab to move the whole group, drop a tab on a group tab to add it, drag a row within the list to reorder it, or out onto the strip to take it out of the group. A green marker shows where it will land, only between groups, never inside one. **Go to Sheet…** shows each sheet's group and finds sheets by it. A tab's menu also has **Move Left** and **Move Right**, and a group tab's **Move Group Left** and **Move Group Right**, which step past a whole group, so nothing needs dragging. On a phone or iPad, hold a finger on a tab, a group tab or a sheet in the list for the same menu as a right-click; on a phone the list, the menus and dialogs open as sheets from the bottom of the screen. The command line's `group` and `ungroup` do the same in files.

## Phones and iPads

Cellestra works with a finger on a phone or an iPad. On a touch screen, buttons and menu rows are big enough for a finger, menus, lists and dialogs use larger text you can read at arm's length, fields don't make the iPhone zoom in, and keyboard shortcut hints are left out. Text grows and shrinks with the text size set in the browser or on the iPad. While you type in a cell, a row of formula keys (`=`, brackets, `:`, operators and caret arrows) sits on top of the on-screen keyboard, or under the formula bar when the iPad's keyboard is split, floating or a hardware one, so a formula needs no trips to the keyboard's symbol pages. While the on-screen keyboard is up, the app fits in the space above it and the sheet tabs step aside. A tap away from an open menu, sheet or group list closes it and does nothing else, so it can't also select a cell. In the Open dialog one tap opens a file, and a filter arrow answers a finger that lands beside it. On an iPad the ribbon is one row of finger-sized buttons that slides sideways, with a shadow at the edge where there is more. Round handles on the selection's corners grow or shrink it with a finger, the fill square out past the corner fills, and a header border drags to resize. On a phone a selected chart's panel rises from the bottom of the screen, with the chart scrolled into view above it. Pinching the grid zooms the sheet about the spot between your fingers, not the page, and while you edit a cell ✕ and ✓ in the formula bar cancel or keep what you typed.

With a finger, sliding across the grid scrolls it, a tap selects a cell or a header, a double tap starts typing in the cell, and while a formula is being typed a tap puts that cell's reference into it. Hold a finger on a cell or a header for the menu a right-click opens: on a phone it rises from the bottom of the screen, and on an iPad it opens beside your finger.

On a phone, the ribbon gives way to a header and a toolbar along the bottom. Tap the workbook's name in the header for the File sheet: New, Open…, Save, Download, Export, Close, Settings… and About. The bottom toolbar keeps Undo and Redo at its left end and **⋯** (every command) at its right; between them, a row you slide sideways holds bold, italic, alignment, number formats, AutoSum, sorting, the filter, inserting rows and columns, and Format Cells….

Back (the browser's button, or Android's) closes whatever is open on top, a dialog, the command menu, a menu or a group's list, instead of leaving the app. On a phone the command menu drops from the top of the screen, so the on-screen keyboard doesn't cover what you type.

## Appearance

The app and the cell grid each have their own theme in **Settings…** (`⌘,`): **App appearance** for the window around the sheet, row and column headers included, and **Cell grid** for the cells themselves. Keep the window dark and the cells light, as in Excel, or let the grid match the app, which it does by default.

## The keyboard

Every command can be reached from the keyboard. `⌘K` opens the command menu, which searches every command and shows its shortcut, and `⌘⇧P` switches sheets. **Keyboard Shortcuts** (`⌘/`) lists them all in the app, and **Look Up a Key…** there tells you what any key does. In a dialog, `⌘Enter` runs its main button from any field. See [Controls](controls.md) for the full list.

## Accessibility

A screen reader such as VoiceOver hears the active cell's address and what it shows each time the selection moves (`B7, 1,234.50`, or `B7, blank`), with the selected range when there is one, and hears each message the app pops up at the bottom. In a dialog, `Tab` and `⇧Tab` cycle through its controls without leaving it, `Esc` closes it, and focus goes back to where it was before the dialog opened. Focus is always drawn in the app's own focus colour, in light and dark. In the sheet tabs, ribbon tabs, toolbar, menus and lists the arrow keys move the current item and the focus with it, and `F6` and `Shift+F6` jump between the ribbon (or toolbar), the grid and the sheet tabs. With **Reduce motion** on in the system settings, the dashed border around copied cells stands still and nothing in the app animates or scrolls smoothly.

## Command line

The `cellestra` command reads and edits `.ods` files from scripts and CI with the same engine as the app: convert to and from CSV, convert `.xlsx` to `.ods`, read and set cells, recalculate, check a workbook for formula errors, compare two workbooks, and more. See [Development](development.md#the-cellestra-cli) for how to run it.
