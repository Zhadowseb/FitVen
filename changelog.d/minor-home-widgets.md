### Added
- **The base for a Home made of cards you move yourself,** not visible to anybody yet: where the cards stand and make room for each other, snapping, sizes, remove and undo, on any phone from 320 wide. The rules are the approved prototype's, and the format is in `docs/HOME-WIDGETS.md`.
- **Home remembers its cards for each account on the phone.** Another account has its own, logging out keeps them, and deleting the account removes them. Cards from a newer version of the app are kept, not thrown away.
- **A way back from the new Home.** Home is the old page for everybody until the launch. After it, the old one is shown to whoever chooses it, to everybody when the server says so, and to a phone where the new one fails: at once when it cannot be drawn, and after two starts in a row that never got through.
- **One card that fails no longer has to take Home with it:** a quiet card of the same size stands in its place.

### Changed
- **Friends training now are in order of name,** not of who started last, so the order does not tell when somebody began.

### Fixed
- **A forgotten workout no longer says "Training now" all day.** A friend leaves the list after six hours of training, or six hours after the workout last changed.
