# Memory with very large workbooks

The Tauri desktop app uses less memory than the Electron one for ordinary workbooks, but not for the largest. Measured on 2026-12-15 on an Apple silicon Mac with 16 GB, release builds of both versions:

| Workbook | Electron | Tauri |
| --- | --- | --- |
| New workbook | 205 MB | 117 MB |
| 100,000 cells, after saving | 514 MB, about 190 MB a minute later | 428 MB, about 200 MB a minute later |
| 1,000,000 cells, open | 480 MB | 529 MB |
| 1,000,000 cells, 40 seconds after opening | 338 MB | 524 MB |
| 1,000,000 cells, while saving | about 1.9 GB | about 6.3 GB for some 15 seconds, then back to about 630 MB |

Saving the million cells took about 7 seconds in both. Most of the extra memory is in the web view's process, not the app's own.

- [ ] **1. Find what the save holds.** Save the million-cell workbook in a release build and see which step makes the 6.3 GB: building the XML, compressing the zip, or copying the bytes to the Rust side. Safari's Web Inspector can attach to a debug build. The workbook can be made with `cellestra convert` from a generated CSV of 50,000 rows by 20 columns.
- [ ] **2. Hold less while saving.** Fix what step 1 finds. For example, build the XML in parts instead of one string, hand the bytes to Rust in pieces, or let Rust write the zip as they arrive. A save must stay atomic, and a failed save must leave the old file as it was.
- [ ] **3. Give memory back after opening.** After opening a million cells, the Electron version dropped to about 338 MB, while the web view keeps about 524 MB. Find what the open keeps alive that it no longer needs.
- [ ] **4. Keep it from coming back.** Add a desktop scenario that saves a large generated workbook and checks the web view's peak memory against a limit set from the result of step 2.
