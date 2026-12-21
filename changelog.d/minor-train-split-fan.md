### Changed
- **Train shows your split as Home's fan of cards** when you have no program running. The tiles and the "Repeat …" button are gone. The session that is due is in front; drag to turn the fan, tap a card behind to bring it forward, and tap the front card to repeat that session today. Each card shows the muscles the session trains, how many exercises it has and about how long it takes. "Your split", "Suggested from your last workouts" and Edit stay above the fan. With nothing to repeat yet, it is the card that asks you to choose a split, as before.
  - Only sessions that have a workout to repeat become cards.
  - A guessed session now also carries its set count (`sessionsFromGuess`), which is where the time estimate comes from.
  - The fan moved to `src/Resources/Components/SplitFan/`, since two screens use it now.
  - The old card's texts ("Next", "Done this week", "Not yet", "Repeat {name}", "Session {number}") are gone from the Train locales.
- **The Train tab's icon is a small figure pressing a bar over its head** (`ShoulderPress`). It was a bar chart.
- `scripts/test-home-sections.js` checks that Home and Train draw the same fan, that Train's front card repeats its session, that it gets the muscles, and the new icon. `scripts/test-split-card.js` checks the guessed sessions' set count.
