### Fixed
- **Deleting an exercise no longer brings an old workout's exercises into the
  one you are in.** On a phone whose database had started over, a new workout
  could take over an old workout's cloud row. The local-id guard stops new
  ones; this covers workouts already taken over. Opening one skips exercises the
  phone has under another workout, and a sync no longer moves them.
- **Changing or deleting an old workout, exercise or set no longer changes or
  deletes a newer one** that had taken over its cloud row. The old one gets a
  cloud row of its own the next time it is changed.
- **Quick start no longer brings old weights along.** Where a newer exercise had
  taken over an old one's cloud row, the old sets were fetched into the workout
  being repeated and copied from there.
- **A delete made on another phone no longer removes an older record** whose
  cloud row the deleted one had taken over.
