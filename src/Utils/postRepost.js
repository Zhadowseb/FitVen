// What a workout post that is sent again takes from the post already out, and
// what it takes from the new one. socialPostService applies these when a
// workout's summary is posted (createWorkoutSummaryPostForCompletedWorkout);
// they are pure so the rules can be tested without Supabase.

/**
 * The created_at to send with the post, or null to leave it alone.
 *
 * The feed is ordered by created_at and the card says how long ago from it,
 * and an upsert onto a row that exists keeps the row's created_at. A post that
 * had been deleted (deleted_at set: "Delete" on Your posts) and was posted
 * again came back at its old date - weeks down the feed, so it looked as if
 * Post had done nothing. A deleted post that is posted again is a new post,
 * and starts now. A post that is out stays where it is: sending it again is
 * an update. A row that does not exist yet gets the database's own default.
 */
export function createdAtForRepost(existingPost, now) {
  return existingPost && existingPost.deleted_at ? now : null;
}

/**
 * The note to write on a post that is kept as it is.
 *
 * A post that is out is kept, payload and all, when this phone would send a
 * poorer one (fewer exercises or top sets). The note somebody just typed on the
 * share sheet used to be dropped with it, while Home said "posted". Null when
 * there is nothing to write: no note was given, it is blank, or it is the one
 * the post already has. A blank note leaves the old one alone: the share sheet
 * always starts empty, so blank means nothing was typed, and the kept post
 * kept its note before this too. Otherwise the note, trimmed.
 */
export function noteForKeptPost(existingPost, note) {
  if (note === null || note === undefined) {
    return null;
  }

  const next = String(note).trim();

  return next === "" || next === String(existingPost?.body ?? "") ? null : next;
}
