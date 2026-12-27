### Changed
- **Train shows your split as Home's fan of cards** when you have no program running. The tiles and the "Repeat …" button are gone. The session that is due is in front; drag to turn the fan, tap a card behind to bring it forward, and tap the front card to repeat that session today. Each card shows a body with the session's muscles coloured, and how many exercises and sets it has. "Your split", "Suggested from your last workouts" and Edit stay above the fan. With nothing to repeat yet, it is the card that asks you to choose a split, as before.
  - Only sessions that have a workout to repeat become cards.
  - A guessed session now also carries its set count (`sessionsFromGuess`), which the card shows.
  - The fan moved to `src/Resources/Components/SplitFan/`, since two screens use it now.
  - The old card's texts ("Next", "Done this week", "Not yet", "Repeat {name}", "Session {number}") are gone from the Train locales.
- **The fan's cards say "6 exercises, 24 sets"**, on Home and on Train.
- **The Train tab's icon is a small figure pressing a bar over its head** (`ShoulderPress`). It was a bar chart.
- `scripts/test-home-sections.js` checks that Home and Train draw the same fan, that Train's front card repeats its session, that it gets the muscles, and the new icon. `scripts/test-split-card.js` checks the guessed sessions' set count.
- **A long workout name takes two lines on the fan's cards**, in front and behind, instead of ending in "…". It breaks between words, where the two lines come out most alike (`cardNameLines` in `src/Utils/homeSections.js`), and the text shrinks if a line is still too wide.
