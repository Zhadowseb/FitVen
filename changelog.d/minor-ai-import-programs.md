### Added
- **Import with AI from Programs.** The plus on Programs now has it as its first row: a PDF, a CSV, a copied email or a photo becomes a program. The row on the Train tab is still there.

### Changed
- **"Import program" on Programs is now "Import FitVen file".** It only reads a program file exported from FitVen, and with two import rows in the same sheet the name has to say so.
- **The AI import is told what a copied email or web page holds.** Signatures, menus and teasers are left out, the newest plan counts when a quoted reply holds an older one, and a link on its own is answered with "copy the text on the page" - links are not opened. Takes effect when the function `import-fitven` is deployed.
