### Fixed
- **Deleting a workout or an exercise no longer empties an older workout.** On a
  phone where a newer workout had taken over an older one's cloud row, the older
  one's exercises and sets still lay under it in the cloud, and a delete took
  everything there. Now a delete takes only what the phone had in the workout.
  Deleting a program, a block or a week works the same way.
- **A phone no longer deletes an exercise or a set only because the cloud marked
  what it lies under.** Older versions of the app mark that way, so this also
  protects against a delete made on a phone that is not updated yet. A change
  made to such a row goes up and clears the mark.
- **A delete made on another phone now arrives** also when the exercise's
  workout has moved to another cloud row since.
