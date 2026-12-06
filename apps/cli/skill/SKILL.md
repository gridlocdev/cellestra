---
name: cellestra
description: >-
  Create, edit, inspect, and verify OpenDocument spreadsheets (.ods) headlessly with the `cellestra` command-line tool — a real spreadsheet engine, no GUI needed. Use this whenever a task involves building a spreadsheet or workbook from data, filling cells or formulas, styling a sheet (bold headers, number formats, column widths, frozen rows), adding charts, sorting, tables, data validation, converting CSV ⇄ .ods, checking a workbook for formula errors, or diffing two .ods files — and whenever someone mentions .ods, Cellestra, "spreadsheet", or "workbook". Covers the build → check → read-back loop, the `apply` batch document, the `--json` reply shapes, and the gotchas (--in-place, addressing, quoting formulas, dates and locale).
---

# Working with `.ods` spreadsheets through `cellestra`

`cellestra` is the command-line face of the Cellestra spreadsheet editor: the same engine as the app, with no GUI and no network, so what it computes is exactly what the app would show. Use it to **create** workbooks from a script and to **verify** them without opening anything. This skill is about doing that fast and accurately. The tool's own complete reference is `cellestra man` (one page — read it once); `cellestra schema apply` and `cellestra schema report` print the two JSON contracts on their own.

## Prerequisite

`cellestra` must be on `PATH` — check with `cellestra --version` or `cellestra man | head`. If it is missing, tell the user: it is the CLI in the Cellestra repository (`apps/cli`), put on `PATH` by building it and linking its package globally, and this skill itself can be (re)installed from the tool with `cellestra skill --install`. Do not try to build it from source unless you are inside that repository and were asked to.

## The loop: build → check → read back

**Always pass `--json`.** Every reply becomes one JSON document with the same cell shape, and a write's report includes **every error cell now in the workbook** — you learn about a `#NAME?` in the same reply that wrote it, not on a later inspection. A user error under `--json` is `{"ok": false, "error": "…"}` on stdout with exit 1 (exit 2 when the command line itself is wrong: an unknown option or command, a missing argument), so there is nothing to parse on stderr.

```bash
cellestra new book.ods --sheets "Budget,Notes" --json           # refuses to overwrite an existing file
cellestra apply book.ods ops.json --in-place --json               # ⇐ the build step, see below
cellestra validate book.ods --json                                # exit 1 on any error cell / circular ref
cellestra lint book.ods --json                                    # mistakes that aren't errors (see below)
cellestra cat book.ods --sheet Budget --json                      # rows (display strings) + cells (typed, with style)
cellestra get book.ods Budget.D5 GrandTotal Budget.B2:B4 --json   # one cell, a name, a range — several at once
cellestra trace book.ods Budget.D5 --depth 0                      # what a formula reads; --dependents: who reads it
cellestra diff before.ods after.ods --styles --json               # exit 1 if they differ: values, comments, structure, formatting
```

Check `errors` in the apply report (or run `validate`) after **every** write; run **`lint`** before you say a sheet is done — it catches what an agent gets wrong most: a number or date stored as text, a `SUM` that stops one row short of the data, a formula that breaks its column's pattern, a value that violates a validation rule, a table header that isn't text. Then `cat --json` the range: the `display` string is exactly what a person opening the file sees, and every cell's `style` object (only non-default keys: `bold`, `fill`, `align`, `format`, `border`, …) lets you confirm formatting. `sheets --json` confirms widths, heights, frozen panes, merges, tables, and validation rules.

A **named range or table name is an address** anywhere a range or cell is expected (`cat --range Spend`, `stats GrandTotal`, `{"op":"sort","range":"Orders",…}`).

## Building a sheet: `apply` — one document, one save

Do not `set` cells one at a time. One `apply` is one process, one load, one recalculation, one atomic save, and it fails as a whole: the first bad op aborts the batch and nothing is written. The document is `{"ops": [...]}` or a bare array; ops run in order. Addresses are `Sheet.B2` and `Sheet.A1:C10`; without a sheet they mean the op's `"sheet"` if given, else the active/first sheet. Spans are `"3:5"` (rows) and `"B:D"` (columns). Colors are `#RRGGBB`; sizes are points.

```json
{
  "ops": [
    {
      "op": "set",
      "at": "Budget.A1",
      "values": [
        ["Month", "Rent", "Food", "Total"],
        ["2026-01-01", 1500, 420, "=B2+C2"],
        ["2026-02-01", 1500, 465, "=B3+C3"],
        ["2026-03-01", 1500, 390, "=B4+C4"]
      ]
    },
    { "op": "set", "cell": "Budget.A5", "value": "Total" },
    { "op": "set", "cell": "Budget.D5", "value": "=SUM(D2:D4)" },
    {
      "op": "style",
      "range": "Budget.A1:D1",
      "bold": true,
      "fill": "#EEEEEE",
      "align": "center",
      "border": "thin"
    },
    { "op": "style", "range": "Budget.B2:D5", "format": "#,##0.00" },
    { "op": "style", "range": "Budget.A2:A4", "format": "MMM YYYY" },
    { "op": "style", "range": "Budget.A5:D5", "bold": true },
    { "op": "width", "sheet": "Budget", "columns": "A:D", "width": 90 },
    { "op": "freeze", "sheet": "Budget", "rows": 1 },
    { "op": "table", "range": "Budget.A1:D4", "name": "Spend" },
    { "op": "name", "name": "GrandTotal", "range": "Budget.D5" },
    { "op": "chart", "type": "column", "title": "Monthly spend", "from": "Budget.A1:C4", "yTitle": "USD" }
  ]
}
```

Value typing in `set`: a JSON **number** or **bool** is stored as that type; a **string** is parsed exactly as if typed into the app — `"=…"` is a formula, `"1,234.5"` / `"12%"` / `"2026-01-31"` become numbers (a typed date also gets a date format), anything else is text; `null` clears the cell. Formulas go in as plain strings — no shell quoting problems, because the document is a file or stdin (`cat ops.json | cellestra apply book.ods - --in-place --json`).

Every op (`cellestra schema apply` is the authoritative list with every field): `set`, `clear`, `style` (`bold`/`italic`/`underline`/`strikethrough`, `font`, `size`, `color`, `fill`, `align`, `valign`, `wrap`, `rotation`, number `format`, `border`/`borderColor`, `checkbox` for a TRUE/FALSE tick box that LibreOffice shows too), `conditional` (rules like `{"when":">","value":100,"format":"light-red"}`; `add` to append), `page-setup` (paper, orientation, margins, scale or fit-to-pages, gridlines, headers, centring, page order), `width`, `height`, `freeze`, `merge`/`unmerge`, `hide`/`show`, `copy`/`move` (relative references shift on a copy, like the app's paste), `fill` (the fill handle: a series such as 1, 2 or Jan or Item 1 or a date runs on, anything else repeats; `copy` to always repeat), `paint` (format painter), `filter` (hide rows by SUMIF-style conditions or allowed values; `clear` to show all), `add-sheet` (`at`, `ifMissing`)/`rename-sheet`/ `delete-sheet`/`duplicate-sheet`/`move-sheet`, `sheet-color` (`#RRGGBB`, a named colour such as `teal`, or `none`), `group` (`name`, `from`, `to`, `color`: gathers side-by-side sheets under one name)/`ungroup`/`edit-group`/`group-add` (moves the sheet to the end of the group)/`group-remove` (moves it just past the group)/`move-group` (`before`), `settings` (locale, calc, activeSheet), `insert-rows`/`delete-rows`/`insert-cols`/`delete-cols`, `sort`, `remove-duplicates`, `split` (text to columns), `table` (`replace`)/ `table-options` (banded rows, header column, resize)/`table-remove`/`rename-table` (charts bound to the table follow), `validation` (list, or whole/decimal/date/text-length with an operator and bounds; `remove`), `name`/`unname`, `hyperlink`, `comment` (`cell`, `text`; null removes it)/`comment-remove` (`range`), `object-move` (`at`, `x`, `y`)/`object-resize` (`size`)/`object-order` (`to`: front, forward, backward, back)/`object-remove` for charts, pictures, text frames and shapes by `name`, `chart`/`chart-update`/`chart-remove` (the chart floats on `sheet`, default the data's sheet, at `at` (the cell under its top-left corner) with `size` `WxH` in px (default 480x288), beside the data when `at` is left out; `name` names it, and `chart-update`/`chart-remove` find it by `sheet` and `name`; `from` takes a range or a table name; a table binds the chart, so it follows the table as rows are added; `aggregate` sum/average/count/min/max combines rows that repeat a category), `textbox`/`textbox-update`/`textbox-remove` (`text`, a paragraph per line, or rich `box` JSON as `textbox show --json` prints it; `sheet`, `at`, `size` in px (default 192x96, taller when the text needs it; a size you give is kept), `name`; formatting for all its text: `bold`/`italic`/`underline`/`strikethrough`, `font`, `fontSize`, `color`, `align`, `bullets`, and the box's `fill`/`border` (theme, none or `#RRGGBB`) and `valign`; update and remove find the box by `sheet` and `name`). Re-running a batch is safe when you use `ifMissing`/`replace`. `--dry-run` applies in memory and returns the same report (changed cells, errors) without writing — use it to test a batch of formulas against a real file.

Every op also exists as a verb for one-off use (`style`, `width`, `height`, `freeze`, `clear`, `copy`, `move`, `fill`, `paint`, `filter`, `settings`, `duplicate-sheet`, `move-sheet`, `sheet-color`, `group`, `ungroup`, `table …`, `rename-table`, `data-validation …`, `chart` (`--sheet`, `--at`, `--size WxH`, `--name` place it; left out, it goes beside its data), `charts update|remove`, `textbox add|update|remove`, `objects move|resize|order|remove`, `comment set|remove`, `conditional`, `page-setup`); `cellestra man` lists them all with their options.

To print: `cellestra print book.ods out.pdf --sheet Data` lays the sheet out with its page setup, exactly as the app's Export PDF does (`--range` for part of it; `.html` or `-` writes printable HTML instead). PDF needs a Chromium-family browser (Chrome, Edge, Brave…, or `CELLESTRA_BROWSER`).

For a grid of data you already have as CSV: `cellestra put book.ods Data.B3 --from grid.csv` drops it at a cell (fields parse like typing, so `=…` formulas land as formulas, `5%` is 0.05 shown as a percent, `$1,249.50` keeps its currency format, and a formula's result takes its inputs' format, so `=B2*C2` of a price shows as money) and widens columns to show it; `cellestra import data.csv --into book.ods --sheet Data` replaces a whole sheet (creating the workbook, with just that sheet, if absent) and fits its columns to the data. `cellestra convert a.csv b.ods` / `convert b.ods c.csv` converts whole files, and `convert book.xlsx book.ods` turns an Excel workbook into an .ods. Every read command also reads .xlsx and .xlsm (what was left out goes to stderr), but nothing writes .xlsx: save the result as .ods.

## Reading what is there

- `sheets --json` / `info --json` — sheet names, used ranges, frozen panes, tables, named ranges, locale.
- `cat --json` — `rows` (display strings for the bounding grid) and `cells` (populated cells only, typed, with `formula`/`error`/`format` when present). Narrow with `--range A1:D20`, `--sheet`.
- `find book.ods "VLOOKUP" --in formulas --json` — where a formula or value is used (exit 1 if none); `find book.ods "2025" --replace "2026" --in-place` rewrites text and formulas (`--regex` with `$1`).
- `stats book.ods Budget.D2:D4 --json` — count, blanks, a type histogram, distinct, sum, average, median, stdev, min, max: run it on a column _before_ writing formulas over it.
- `trace book.ods Budget.D5 --depth 0` — the formula's inputs as a tree (a range is one node); `--dependents` for what would break if you changed the cell.
- `objects list book.ods` — every chart, picture, text frame and shape on each sheet with its name, kind, cell, offset and size; `objects move|resize|order|remove` change them.
- `comment list book.ods --json` — every comment with its cell, author, date and text; `get --json` shows a cell's `comment`, and `diff` reports comments that changed.
- `textbox show book.ods --name Notes` — a text box's text; `--json` adds its paragraphs, runs and formats, fill, border, valign, cell and size.
- `charts list|show book.ods` — every chart's sheet, name, type, title, and series references as JSON (a chart bound to a table shows the table and its columns under `table`).
- `functions SUMIFS --json` (signature and arguments); `eval "=ROUND(355/113, 4)" --json` — try a formula with no file at all; `cat --both` prints `=A1*2 → 20` so source and result read together.

## Gotchas that cost time

- **Nothing overwrites without `--in-place` (`-i`) or `-o <file>`** — every writing verb, `apply` and the sheet verbs included. The refusal is a clean exit-1 message; add the flag. `new` refuses to overwrite an existing file at all.
- **`--json` cannot combine with `-o -`** (both want stdout). Write to a file.
- **A typed date or time widens its column** when the column is at its default width and too narrow to show it, as in the app; a column you gave a width keeps it.
- **Addresses come back sheet-qualified** (`Budget.D5`) even when you wrote `D5`.
- **Formulas on the shell**: `cellestra set book.ods B2 '=IF(A1>0,"yes","no")' -i` — single-quote the whole thing. For more than one or two, use an `apply` document instead.
- **Dates**: give ISO strings (`"2026-01-31"`) and set a date `format` on the range (`"YYYY-MM-DD"`, `"MMM YYYY"`, `"DD/MM/YYYY"`); a raw serial number in `display` means the format is missing.
- **Locale**: pass `--locale en-US` when parsing `"1,234.5"`-style input or when output must match across machines; otherwise the document's locale, else the system's, decides separators.
- **Charts**: pie/doughnut take one series; scatter needs `xValues`; bubble also `bubbleSizes`; `stacking` only on column/bar/area. The op rejects anything else with a clear message.
- **`errors` is workbook-wide**: an apply report lists every error cell in the file, not just the ones you touched — a pre-existing `#REF!` elsewhere is still worth telling the user about.
- **Editing someone else's file is safe**: charts, pivots, images, and anything else the tool does not model round-trip verbatim through an edit. `diff` before/after to prove it.
