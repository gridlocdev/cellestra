# Print and Export PDF on Windows and Linux

On a Mac, Print and Export PDF lay the sheet out in a hidden web view of their own (`apps/desktop/src-tauri/src/print.rs`), so Export PDF writes a file directly. On Windows and Linux both open the page's print dialog instead, and a PDF is made by choosing "Save as PDF" or "Print to File" there. That works, but Export PDF doesn't write a file itself.

Nobody can try a Windows or Linux build by hand right now, so each step is checked on GitHub's Windows and Linux runners with the desktop scenarios, not by eye.

- [ ] **1. Windows.** WebView2 can write a PDF without a dialog (`ICoreWebView2_7::PrintToPdf`). Load the print HTML in a hidden web view, call it with the paper size and margins the Mac uses, and write the file atomically to the place the save dialog returns.
- [ ] **2. Linux.** WebKitGTK prints to a file without a dialog through `WebKitPrintOperation` with GTK print settings that set the output to a PDF file. Use the same paper size and margins.
- [ ] **3. Print.** Decide whether Print keeps the page's dialog on Windows and Linux, which already works, or also goes through the hidden web view as on the Mac.
- [ ] **4. Check it.** Run the desktop scenarios for Export PDF on the Windows and Linux runners, with the check workflow started by hand, and compare the PDF's page count and paper size with the Mac's for the same workbook.

Puffinote has the same plan for its notes (`docs/plans/pdf-on-windows-and-linux.md` in that repo).
