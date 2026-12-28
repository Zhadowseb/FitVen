### Changed
- **A search for an exercise puts the likeliest first:** the exact name, then the names that start with what you wrote, then the ones that have it somewhere. "squat" is Squat before Banded Squat, also when Banded Squat is a favourite. Inside each, the order is as before. The same in the library, when adding to a workout, and in the settings for posts. The rule is `src/Utils/exerciseSearch.js`.

### Fixed
- **Ask FitVen names the workout in the app's language** when it suggests a change: "Tilføjet til Overkrop", not "Upperbody".

### Developer
- The ledger in `supabase/migrations/README.md` says that `20261016090000_popular-exercises.sql` has been run.
