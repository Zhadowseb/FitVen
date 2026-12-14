// A workout post that is sent again: where it lands in the feed, and whether
// the note just typed reaches a post that is kept as it is
// (src/Utils/postRepost.js). Both used to go wrong without a word: a deleted
// post posted again came back at its old date, weeks down the feed, and a
// kept post dropped the new note while Home said "posted".

const assert = require("assert");
const loadAppModule = require("./lib/loadAppModule");

const { createdAtForRepost, noteForKeptPost } = loadAppModule("src/Utils/postRepost.js");

const now = "2026-12-14T12:00:00.000Z";

/* ---------------------------------------------------------- created_at -- */

assert.strictEqual(createdAtForRepost(null, now), null, "a new post gets the database's own created_at");
assert.strictEqual(createdAtForRepost(undefined, now), null);
assert.strictEqual(
  createdAtForRepost({ id: 1, deleted_at: null, created_at: "2026-11-01T08:00:00.000Z" }, now),
  null,
  "a post that is out keeps its place in the feed"
);
assert.strictEqual(
  createdAtForRepost({ id: 1, deleted_at: "2026-11-02T08:00:00.000Z", created_at: "2026-11-01T08:00:00.000Z" }, now),
  now,
  "a deleted post that is posted again starts now"
);

/* ---------------------------------------------------------- kept note -- */

const kept = { id: 1, body: "Heavy day", deleted_at: null };

assert.strictEqual(noteForKeptPost(kept, null), null, "no note given: the post keeps its own");
assert.strictEqual(noteForKeptPost(kept, undefined), null);
assert.strictEqual(noteForKeptPost(kept, "Heavy day"), null, "the same note: nothing to write");
assert.strictEqual(noteForKeptPost(kept, "  Heavy day \n"), null, "compared trimmed, as it is stored");
assert.strictEqual(noteForKeptPost(kept, " New PR! "), "New PR!", "a new note goes on the kept post, trimmed");
assert.strictEqual(noteForKeptPost(kept, ""), null, "a blank note leaves the kept one alone: nothing was typed");
assert.strictEqual(noteForKeptPost(kept, "   "), null);
assert.strictEqual(noteForKeptPost({ id: 2, body: null }, ""), null, "no note on either side: nothing to write");
assert.strictEqual(noteForKeptPost({ id: 2 }, "First words"), "First words");

console.log(
  "Post sent again: a deleted post starts now and one that is out keeps its place; a kept post takes the new note."
);
