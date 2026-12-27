### Added
- **A test build can save the phone's own training database before it touches it.** Its first screen copies the database files as they are, before anything opens them, and saves or shares them as one zip file; the same card is in Settings and on the login page. It works without network and without a login, only reads, and never uploads, and FitVen sends and fetches nothing but a sign-in until the person taps Start sync. Off in store builds: only the `internal-test` EAS profile turns it on.
- **A test of a phone whose database started over.** A workout made offline on such a phone gets rows of its own in the cloud, and the old workouts with the same local numbers stay byte for byte as they were - also after a restart, a lost answer and a delete, and when an older build has already damaged the database.

### Fixed
- **Starting the app no longer uploads exercises it has renumbered.** A gap in a workout's exercise order was closed at start-up and sent to the cloud, along with the number of sets the phone happened to have. When the gap was there because the workout was not whole on the phone, that wrote a wrong count over a cloud row nothing was wrong with.
