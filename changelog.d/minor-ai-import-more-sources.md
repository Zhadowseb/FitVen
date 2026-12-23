### Added
- **Import with AI reads Word files, Excel files and links.** Choose a .docx or .xlsx, or paste the address of a page on its own: FitVen opens it, reads the text and tables, and the preview says which page it was. Public Google Docs and Sheets work too. A page that needs a login, or a file in an older format, gets a message that says what to do, and the import is not counted.

### Changed
- **Import with AI uses Claude Sonnet 5.6, and has a cap on what it may cost.** Three imports a month as before, and at most 20 kr per person per month, imports that were given back included. When either is used up the app says that new ones come on the 1st. The privacy policy says that a link is opened by FitVen's server and that the cost is kept. Takes effect when the migration `20261221120000_ai-import.sql` is run and the function `import-fitven` is deployed.
