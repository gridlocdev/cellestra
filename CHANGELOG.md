# Changelog

## Unreleased

- **Show legend no longer folds the chart panel's Labels away.** Ticking Show legend on a chart with no axis titles closed the Labels group it sits in, as if the tap had gone elsewhere. Labels now stays open or folded as you leave it.

- **Format Cells checkboxes work with a finger.** On an iPhone or iPad, tapping Bold, Italic, Underline, Strikethrough, Wrap text or Fill in Format Cells left the box empty, so the choice was lost. A tap now ticks and unticks them.

- **Every dialog fits a finger.** On a phone or iPad the checkboxes in Format Cells, Settings and Custom Sort, the colour swatches, short buttons such as the border presets and Custom Sort's ✕, the chart panel's Pick on sheet buttons and its Labels heading are now at least 44 points wide and tall, the size Apple recommends for a fingertip.

- **Tapping a chart on an iPad no longer changes it.** On an iPad or iPhone the tap that selected a chart could also land on the chart panel opening under the finger, switching the chart's type. The chart could also end up drawn a little to one side of its cells, or stay half under the panel. A tap now only selects the chart, which scrolls into the room beside its panel and stays on its cells.

- **Enter in an empty cell no longer marks the workbook unsaved.** Opening an empty cell and leaving it with nothing typed, from the cell or the formula bar, used to add an Undo step that changed nothing and a dot beside the name. It now records nothing.

- **Finishing touches for a finger.** While you type in a text box on a phone, a ✓ in the formula bar finishes it and leaves the box selected. A tap on the sheet tab that's already showing opens its menu, so Rename, Colour and Delete are a tap away without knowing to hold. The save state now shows once, beside the workbook's name with the time of the save, instead of again in the status bar.

- **Safer menus, and a command menu by your thumb.** Clear All, Delete Columns, Delete Rows, an object's Delete and Remove Table now come last in their menus, after a separator, and Replace All is a quiet button set apart from Find Next, greyed out until something matches. On a phone the command menu opens along the bottom with its search field at the foot, right on the keyboard. "Open from This Computer…" is now "Open from This Device…", and Settings no longer offers a Layout choice on a phone, where it did nothing, or tells you to press ⌘S.

- **Dialogs fit a finger.** On a touch screen the rows in Open, Find and Tab Colour, every dialog field, and the chart panel's series, Pick on sheet and remove buttons are now a finger tall. Open drops its Open button there, which a tap on a file made pointless and which was always greyed out. The Name Box shows a whole column as `B:B` and a whole row as `2:2` instead of a cut-off `B1:B104`, Go To accepts them too, and a long object name ends in `…`.

- **The iPad ribbon shows more at once.** On an upright iPad the Home tab now fits Clipboard, Font and Alignment without scrolling: Clipboard is four icons, and the font and alignment buttons keep their two rows. After New or Open on the File tab, the ribbon goes back to Home.

- **Plain words for a broken formula.** A formula that can't be read, such as `=1+*2`, no longer goes into the cell with a note in parser jargon ("Unexpected 'star'"). The edit stays open with the caret at the problem, and the note says what's missing ("A value is missing before '*'.") and to fix the formula or cancel. Notices now sit at the foot of the grid, so on a phone they no longer cover the toolbar or the formula keys. On a touch screen, function names come in finger-sized rows that stay on screen, and the hint says to tap a name rather than press Tab.

- **Filters fit a finger.** On a phone a column's filter opens as a sheet along the bottom, with rows, boxes and the search field a finger tall and Apply by your thumb; on an iPad its rows grow too. Dragging from beside a filter arrow now drags the selection handle there instead of doing nothing; a tap still opens the filter.
- **A chart stays in view beside its panel.** Tapping a chart on an iPad scrolls it clear of the Chart data panel instead of leaving it underneath. On a phone the panel takes the lower half with the chart above it (on its side, the right half), and **Done** at its foot puts it away while the chart stays selected; **Chart Data** on the chart's menu brings it back.
- **More rows on a phone on its side.** The workbook's name now sits beside the formula bar instead of on a row of its own, and while you type in a cell the bottom toolbar and sheet tabs step aside, so you see about twice as many rows. With a split, floating or hardware keyboard on an iPad, the formula keys no longer push the grid down as they appear.
- **Typing into a cell low on an iPhone screen.** Double-tapping a cell near the bottom sometimes pushed the whole app up behind the status bar and left a blank screen above the keyboard. The app now always fits above the keyboard, and the grid scrolls so the cell you're typing into stays in view. Turning an iPad from landscape to portrait no longer leaves the app at its landscape height with a blank band below it.
- **More room above the keyboard on an iPhone.** With the on-screen keyboard up, the app no longer keeps an empty strip for the home indicator the keyboard covers, so the toolbar sits right on the keyboard and the grid gets the space. Save As and Open now fit above the keyboard too: the title stays on screen and the file list shrinks, so the file name you're typing stays in view.
- **Taps no longer go missing on an iPhone or iPad.** After a tap on the cells, the next tap on a button (the file name at the top on a phone, the toolbar, a menu) sometimes did nothing, and a tap beside an open menu or sheet didn't close it, so the tap after it could pick an item by mistake. Every tap now does what it should the first time, in Safari and in the iOS app.
- **Typing on an iPad on its side.** With the on-screen keyboard up on an iPad in landscape, the grid used to shrink to nothing, so you couldn't see the cell or text box you were typing in. Now the sheet tabs step aside and the ribbon folds to one row; tap a tab to bring its buttons back while you type. New charts and text boxes no longer land on top of other charts or on your data: a chart steps past objects beside the data, and a text box goes beside the data when the active cell is taken.
- **Cellestra on iPhone and iPad.** A new iOS app runs the same spreadsheet on an iPhone or an iPad, full screen on both. Open… lists the folders you add with **Add Folder…** from the Files app (iCloud Drive, On My iPhone or iPad, or another provider), and Cellestra saves, renames and saves new files there as the desktop app does: atomically, and asking first when someone else changed the file. A change made in another app is picked up when you come back to Cellestra. Print and Export PDF use iOS's print sheet and the Files picker. You install it from Xcode with your own Apple developer account (see the development guide).
- **Fixes found by random testing.** Undoing a chart edit after saving and saving again now saves the chart as it was; a file LibreOffice saved keeps its frozen panes when it opens; clicking a chart or text box while typing in a cell enters what you typed first; and going back to a cell, from the Name Box or a command, no longer selects the object picked from it again. On a narrow screen a new chart is made small enough to show beside its panel, and an object's selection outline is the same on every side.
- **Copy a chart into other apps as a picture.** Copying a selected chart now puts a picture of it on the clipboard too, so it pastes into a document, an email or an image editor; copying a text box puts its text there. Pasting back into Cellestra still pastes the chart or the box. While you type in a text box you double-clicked, the ribbon now shows the format at the caret straight away.
- **Text boxes.** **Insert ▸ Text Box** puts a box of text over the cells: with a mouse, drag to draw it or click for a box of the standard size; from the keyboard, the command menu or a touch screen it appears at the active cell, ready to type in. `Enter` starts a new paragraph and `Shift+Enter` a new line. Bold, Italic, Underline, Strikethrough, **Text Color…**, the font and size boxes, the alignment buttons and the new **Bullets** (`⇧⌘8`) work on the selected text while you type, and on all of a box's text when the box is only selected. **Format Text Box…** sets its fill, its border and whether the text sits at the top, middle or bottom. Double-click a box, or press `Enter` or `F2`, to edit it, or start typing to replace its text; on a phone or an iPad, tap it and tap again. Pasted text keeps its lines, and pasted web text keeps only bold, italic, underline, strikethrough and colour. A box grows to fit what you type, and everything typed in one go is one undo step. A screen reader reads a text box by its first line.
- **Text boxes from LibreOffice are text boxes.** A text frame, or a rectangle with text made with Calc's Insert ▸ Text Box, now reads as a text box with its paragraphs, bullets, bold, italic, fonts, sizes, colours, fill, border and vertical alignment, and is saved back as it was until it changes. On the command line, `textbox add`, `show`, `update` and `remove` (and the `textbox` ops in `apply`) make and change them.
- **Charts sit beside their data.** **Insert ▸ Chart** (`F11` or `⌥F1`) now puts the chart on the same sheet, to the right of the data or below it, instead of on a sheet of its own. The chart is selected and its **Chart data** panel opens beside the grid, or along the bottom on a phone, so you can change the data and watch the chart redraw. Charts move, resize, copy and delete like pictures and shapes, a small chart draws its text smaller, and a chart that combines repeated rows has a list on its corner to switch between sum, average, count, smallest and largest. Chart sheets are gone: one in an older file opens as a sheet with the chart at its top-left corner. On the command line, `chart` takes `--sheet`, `--at`, `--size` and `--name`, and a new `objects` command lists, moves, resizes, layers and removes what's on a sheet.
- **Select, move and resize what's on a sheet.** Charts, pictures, text frames and shapes from a LibreOffice file now show over the grid. Click one to select it, drag it to move it, drag a handle to resize it (Shift keeps the proportions, ⌥ snaps to cell borders), nudge it with the arrow keys, and layer it with **Bring to Front**, **Send to Back** and the others. `⌘D` duplicates, `Delete` removes, `⌘C` and `⌘V` copy and paste, and the Name Box selects one by name. What Cellestra can't draw yet shows as a labelled dashed box and is saved as it was. On a phone or an iPad, tap to select, and hold a finger for the object's menu.
- **Pictures, shapes and charts from LibreOffice stay where they were.** A picture, text frame, shape or chart that LibreOffice placed on a sheet is kept with the cell it sits on when you save, and moves down or across with that cell when you insert or delete rows and columns above or left of it. One anchored to the page is kept at the same place on the sheet, now anchored to the cell under its corner. Cellestra doesn't show them yet: that comes with floating charts and text boxes.
- **New app icon.** The spreadsheet on the green tile now has a larger four-point sparkle on its top-right corner, in place of the small star.
- **Rename the workbook.** Click its name at the top left, or choose File ▸ Rename…, and type a new one; on a phone, Rename… is at the top of the File sheet. A saved file is renamed in its folder and keeps its extension. Cellestra won't take a name another file has, or rename a file LibreOffice has open. In a browser that can't rename the file, the new name is used when you next save. The notice afterwards says whether the workbook is saved, so naming a new workbook isn't mistaken for saving it. Every layout now shows the save state beside the name in muted text: Not saved, Edited or Saved.
- **Ribbon tabs in the Mac title bar.** In the desktop app on a Mac, File, Home, Insert and the other ribbon tabs now sit in the title bar between the workbook's name and the command search, which gives the sheet a row back. When the window is too narrow for all three, the tabs drop to a row of their own below it.
- **Text you can read on a phone or an iPad.** On a touch screen, menus, sheets, lists, dialogs and popovers now use 16 px text instead of 12 or 13 px, hints and the status bar 13 px, and the grid's column letters and row numbers 13 px. A filter or list popover grows with its text and no longer runs off the right edge of a phone.
- **Formula keys with a split or floating keyboard.** On an iPad with the keyboard split or floating, or with a hardware keyboard, the formula keys didn't show at all. They now sit under the formula bar, and move down onto the keyboard when it docks.
- **Pinching the grid on an iPhone or iPad zooms by as much as your fingers move.** Safari counted each pinch twice, so the sheet raced between 25% and 400%. The zoom now also keeps the spot between your fingers under them, instead of the sheet's top-left corner. The command menu's search no longer autocorrects or capitalises what you type, so a command name like `autosum` stays as typed.
- **Buttons and menus answer a tap on an iPhone or iPad.** In Safari (and every iPhone and iPad browser, which all run on WebKit), tapping ✕ and ✓, the formula keys, the phone toolbar, ribbon buttons, menu items or the dimmed area around a menu could do nothing. The touch scenarios now run in WebKit as well as Chromium.
- **Formula keys above the keyboard.** While you type in a cell on a phone or an iPad, a strip of keys on top of the on-screen keyboard types `=`, brackets, `:`, `,`, `$`, quotes and the operators, with ← and → to move the caret, so a formula like `=SUM(A1:A10)` needs no switching between keyboard pages.
- **Text follows your text size.** The app's text now grows and shrinks with the text size set in the browser or on an iPad, instead of staying at fixed pixel sizes. Fields on a touch screen still never drop below 16 px.
- **Select, fill and resize with a finger.** On a touch screen the selection has round handles on two corners: drag one to grow or shrink the range. The fill square sits just out past the corner, where a finger can drag it to fill, and a column's or row's border in the headers drags to resize. Until now a finger could only scroll.
- **Pinch to zoom the sheet, and ✕ ✓ to end an edit.** On a phone or an iPad, pinching the grid zooms the sheet instead of the whole page, so the ribbon and bars stay put. While a cell is being edited on a touch screen, ✕ and ✓ in the formula bar cancel the edit or keep it, without a keyboard's Escape or Return.
- **A ribbon for fingers on an iPad.** On a touch screen the ribbon's tabs, buttons, drop-downs, menus and colour swatches are big enough for a finger, in one row that slides sideways, and a shadow at the edge shows there's more (the cut-off ribbon on an iPad mini upright gave no sign). The formula bar and the calculation badge in the status bar are a finger tall too.
- **Open, Find and filters with a finger.** On a phone or an iPad, one tap in the Open dialog opens a file or a folder. A filter arrow opens for a finger that lands near it, not only on its few pixels. On a phone, the Find and Replace buttons wrap onto two rows instead of breaking their labels, and dialog buttons on a touch screen are tall enough for a finger.
- **A tap away from a menu only closes it.** On a phone or an iPad, tapping outside the cell menu, a sheet tab's menu, the group list or the File sheet closes it without also selecting the cell or tab underneath.
- **Move sheets without dragging.** A sheet tab's menu (right-click, or hold a finger on it) has **Move Left** and **Move Right**, and a group tab's has **Move Group Left** and **Move Group Right**; each steps past a whole group and is one undo step. **Delete** is now last on the menu, away from the everyday items.
- **Formulas stay as typed on an iPhone or iPad.** The cell editor, the formula bar and the cell reference box no longer autocorrect words, capitalise the first letter or turn straight quotes into curly ones. A tapped button or list row no longer stays highlighted after your finger lifts.
- **Back closes what's on top.** In a browser, the Back button (or Android's Back) closes the open dialog, command menu, menu or group list instead of leaving Cellestra. On a phone the command menu drops from the top of the screen, clear of the on-screen keyboard, with rows big enough for a finger.
- **The grid with a finger.** Sliding a finger across the grid scrolls it instead of selecting the cells it passes over. A tap selects a cell, a double tap starts typing in it, and a tap while you type a formula puts that cell's reference in. Hold a finger on a cell or a header for its menu, which opens along the bottom on a phone and beside your finger on an iPad; lifting the finger doesn't pick anything from it.
- **A phone layout.** On a phone the ribbon gives way to a header with the workbook's name, which opens a File sheet, and a toolbar along the bottom by your thumb: Undo and Redo, a row of formatting, number and data tools you slide sideways, and **⋯** for every command. The cell reference box is narrower so the formula gets the room. A phone held on its side keeps this layout, so the grid isn't squeezed under the ribbon.
- **Better on a touch screen.** On a phone or an iPad, every field uses text big enough that the iPhone doesn't zoom in when you tap it, a cell being typed into included. Keyboard shortcut hints are left out of the menus and the command menu. The app keeps clear of the notch and the home indicator, a scroll at the end of the grid no longer bounces the page, and while the on-screen keyboard is up the app fits in the space above it, with the sheet tabs out of the way.
- **Sheet groups on a phone and an iPad.** Hold a finger on a sheet tab, a group tab or a sheet in a group's list to open its menu, as a right-click does. Tabs, list rows and menu items are big enough for a finger. On a phone, the group list and these menus open as sheets along the bottom of the screen, dialogs sit at the bottom by your thumb and don't raise the keyboard unless typing is the point, and the status items at the foot of the window step aside so the sheet tabs get the room.
- **Insert Sheet is now New Sheet**, and the **+** button, the Insert tab's button and the group list's last row say **New Sheet** and **New Sheet in Group** to match. Big ribbon buttons with a two-line label keep their icon level with the others. Searching the command menu for "insert sheet" still finds it.
- **Name a sheet as you add it.** Turn on **Ask for a name for each new sheet** in **Settings…**, and **New Sheet** (the **+** button, `⇧F11`) and **New Sheet in Group** ask for the new sheet's name first instead of calling it `Sheet5`. It's off by default.
- **New Sheet in Group…** (the command menu and the Home tab's **Format** menu) lists the workbook's groups; pick one to add a new sheet at the end of it and switch to it.
- **Drag sheets and groups.** Drag a group tab to move all its sheets, or drop a sheet tab on a group tab to add it to the end of the group. In an open group list, drag a sheet up or down to reorder it, or out onto the tab strip to take it out of the group. A green marker shows where it will land and only offers places that keep each group together. Moving a sheet tab by dragging is now one undo step instead of clearing the undo history.
- Clicking a sheet tab, a menu item or a list entry no longer draws a focus box around the item that had the keyboard. The box shows only while you use the keyboard.
- **Cleaner sheet tabs.** Thin bars between the tabs set them apart, and the selected tab is in bold and underlined in the accent colour instead of sitting in a raised box. Tabs keep their width when they turn bold, so switching doesn't shift the strip. A coloured tab keeps its own colour underneath when selected.
- **Sheet groups in the tab strip.** Right-click a sheet tab and choose **Group Sheets…** to gather a run of neighbouring sheets under one name and colour. The run shows as one group tab with its name, how many sheets it holds and, while you're on one of them, that sheet's name (`Q1 · March`). Click it, or press `↑` on it, to open a list of its sheets above it; the list ends with **New Sheet in Group**. Right-click a sheet in the list to move it up or down, take it out of the group, or rename, colour or delete it; right-click the group tab for **Edit Group…** and **Ungroup**. **Go to Sheet…** shows each sheet's group and finds sheets by it. Each change is one undo step.
- **Sheet groups in files and on the command line.** A run of neighbouring sheets can be gathered under one name and colour with the CLI's `group` (and taken apart with `ungroup`); `apply` adds `edit-group`, `group-add`, `group-remove` and `move-group`, and `sheets` shows each sheet's group. Groups are saved in the `.ods` file, survive editing and saving in the app, and LibreOffice shows a coloured group's sheets in its colour.
- **Tab colours.** **Tab Colour…** (right-click a sheet tab, the **Format** menu on the Home tab, or the command menu) picks one of nine colours, or **No Colour**, and the tab shows it as a bar under its name. It's one undo step, is saved in the `.ods` file the way LibreOffice saves it, and comes in from LibreOffice and Excel files. The CLI's `sheet-color` sets it and `sheets` shows it.
- **Light cells in a dark window.** **Settings…** now has a **Cell grid** theme next to **App appearance** (renamed from Appearance), so the window, row and column headers included, can stay dark around light cells, cell editor and chart sheets, or the other way round. It follows the app by default.
- **`⌘Enter` (`Ctrl+Enter`) runs a dialog's main button** from any field in it, a multi-line one included: OK, Save, Apply or Create, with the same checks as a click. It also works in the filter dropdown and the chart panel's **Make a Table…** form. It never answers a question that deletes or replaces data, and those questions now start on **Cancel**.
- **Focus you can see, in one colour.** The browser's own focus ring is gone; every control shows focus in the app's focus colour, in light and dark.
- **Arrow keys in tab strips, the toolbar, menus and lists.** The arrows, `Home` and `End` move along the sheet tabs, ribbon tabs, toolbar, right-click menu, ribbon menus, font sizes, list entries and the NAS folder list, and focus moves with them.
- **`F6` moves between the parts of the window.** `F6` and `Shift+F6` (**Next Region** and **Previous Region**) jump between the ribbon tabs or compact toolbar, the grid and the sheet tabs, landing on each one's current item.
- **`Page Down` and `Page Up` work as in Excel.** The view scrolls by a page with the cursor, which keeps its place on screen, so a page down then up comes back to the same cell and view. With `Shift` they extend the selection.
- The alignment buttons show which alignment the cell has, the way **Bold** shows bold.
- Closing a dialog puts focus back on the sheet tab or ribbon tab that had it, not always on the grid.
- **Make a table from the chart panel.** A range chart whose cells could be a table offers **Make a Table…**: name it, and the cells become a table the chart plots by column name, in one undo step. **Use Whole Columns** and **Keep These Cells** give a way forward when switching between Table and Range can't go as asked.
- **The chart panel says what's wrong.** A line under the heading says where the data comes from, and a range that can't plot says why under its field.
- **Chart types as pictures.** Types the table's columns can't fill are greyed out with the reason.
- **Shorter series list.** Each series folds to one line and opens when you need its fields. Removing a series shows a notice with **Undo**.
- **Chart menu.** Each chart type, **Show Legend** and **Swap Rows and Columns** are in a new **Chart** menu and the command menu. `F11` inserts a chart sheet.
- **Edit Data Range…** re-plots a chart from one block you select on the sheet, keeping its type and look. It's in the chart panel and the **Chart** menu.
- **See what a range holds.** Each range field shows its first few values underneath, and an empty chart says how to start.
- **Clearer chart messages.** When a chart can't switch to Table mode, the message names the range or series at fault. **Make a Table…** lists the column names the table will get.
- **Whole columns in charts.** A chart range can be a whole column or row, such as `Data.A:A`; it is saved as cells so other apps read it, and the chart stops at the last used row. The CLI's chart options take them too.
- Removing a series no longer opens or folds the series after it.
- **Enter always goes straight down**, even after **Tab**, instead of back to the column where the **Tab**s started.
- **`⌘A` (`Ctrl+A`) selects the cells with data first.** The first press selects the box from the first to the last cell that holds something; pressing it again selects the whole sheet. Inside a table, the table still comes first.
- **Freeze First Column** keeps column A in view, whether or not the top row is frozen. It's on the **View** tab and in the command menu.
- **Checkbox** on whole rows or columns puts boxes only where the sheet has data, instead of across every column after a whole row was formatted.
- The axis titles and **Show legend** are together in a folded **Labels** group.
- The **Aggregate** list is now **Combine rows with the same label**, and the name cell field is **Take name from cell**.
- **Names for values.** A name can hold a value or a formula, not only a range: type `0.2` or `=B1*2` in **Named Ranges…** and `=A1*TaxRate` works. Such names from LibreOffice and Excel files now calculate instead of showing `#NAME?`, and they are saved as named expressions. Their references follow inserted rows and renamed sheets. The CLI's `name add` and the `name` apply op take `=0.2` too.
- **3D ranges are outlined while you edit a formula.** A range across sheets, such as `Sheet1.A1:Sheet3.B5`, is outlined on every sheet it covers.
- **Moving a sheet keeps 3D ranges in order.** When a sheet move puts a 3D range's last sheet before its first, the formula swaps them, as LibreOffice does.
- `INDEX` with area number 0 gives `#VALUE!`, as LibreOffice does, instead of `#REF!`.
- The sheet tabs use all the space up to the status text, and the active sheet's tab stays in view when there are more tabs than fit.
- **Look up a key.** **Keyboard Shortcuts** (`⌘/`) has **Look Up a Key…**: press any keys to see which command each one runs, with the command highlighted in the list. Keys only show what they do while it listens, so `⌘Q` and `⌘W` are safe to try in the desktop app. `Esc`, **Stop**, switching windows, closing the window or 30 seconds without a key all end it.
- **Desktop app hardening.** The packaged app can't be run as a plain Node.js program, ignores `NODE_OPTIONS` and `--inspect`, and loads only its own checked app code.
- `just install-desktop` asks to quit a running Cellestra, installs, then opens it again, instead of refusing.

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
