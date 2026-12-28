### Added
- **The base for a Home made of cards you move yourself,** not visible to anybody yet: where the cards stand and make room for each other, snapping, sizes, remove and undo, on any phone from 320 wide. The rules are the approved prototype's, and the format is in `docs/HOME-WIDGETS.md`.
- **Home remembers its cards for each account on the phone.** Another account has its own, logging out keeps them, and deleting the account removes them. Cards from a newer version of the app are kept, not thrown away.
- **The new Home draws its cards where the layout has them:** friends, start a workout, your centre, a short tip, days since last, your split, Explore and steps. Still not visible to anybody.
- **Two ways for the new Home to begin:** Standard, or your friends and the rest up to you. It is only how the cards are first put there: any of them can go, and one that is removed never comes back by itself.
- **A picture of either Home** for the first start to show, drawn with the real cards.
- **Training now on the new Home:** the friends who are training, with gym and minutes on the card, each with a cheer. It is only there when somebody is, and a cheer that could not be sent can be tried again on the button.
- **The start card on the new Home knows the workout in progress,** running or paused, and goes back to it instead of offering another.
- **Editing the new Home:** hold a card and all of them can be removed, get another size, or another look. What was removed can be undone, and "Add widget" shows every card as it will look. A card is moved by holding it for a moment and dragging; a swipe that begins on a card scrolls the page. A tap on a small card opens what it is about, and back is Home again.
- **"Edit Home" in the settings,** for whoever has the new Home: all the cards are marked at once, without having to know that they can be held.
- **The steps card on the new Home says what is wrong when it has no steps to show,** and one tap on it does something about it: gives access, opens Health Connect, the settings or the store. Health Connect that is too old is told from one that is missing.
- **Estimated 1RM can be on the new Home several times,** each with its own exercise, like My record.
- **Short tips on the new Home,** one at a time and at most one new a day. Closing one is not the same as removing the card.
- **On the new Home a friend who is training has a dot on the face,** and comes first.
- **Larger text on the phone makes the cards on the new Home taller,** up to 1.3 times. Above that the text in the cards stays as it is.
- **A way back from the new Home.** Home is the old page for everybody until the launch. After it, the old one is shown to whoever chooses it, to everybody when the server says so, and to a phone where the new one fails: at once when it cannot be drawn, and after two starts in a row that never got through.
- **One card that fails no longer has to take Home with it:** a quiet card of the same size stands in its place.

### Changed
- **Friends training now are in order of name.**

### Fixed
- **The days card on the new Home names the last workout in the app's language,** also to a screen reader: "Overkrop", not "Upperbody".
- **The exercise list for a small card says that it is fetching the exercises** instead of standing blank until they are there.
- **The arrow on the steps card stays on the card** when the numbers are large: the word "steps" and the zone's name give way first.
- **A forgotten workout no longer says "Training now" all day.** A friend leaves the list after six hours of training, or six hours after the workout last changed.
