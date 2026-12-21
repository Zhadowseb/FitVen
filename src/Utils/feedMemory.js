// The first page of the feed, remembered per signed-in user while the app
// runs. The Feed tab is mounted from nothing every time it is opened (the tabs
// keep the stack at [Home, that tab]), so without this every visit started on
// an empty screen and waited for the cloud. With it, the posts from a moment
// ago are on screen at once and the fresh ones replace them when they arrive.
//
// Only in memory, on purpose. The posts are other people's, some of them for
// followers only, and a phone can change hands between accounts: nothing is
// written to disk, each user only ever gets their own page back, and a sign-in
// or sign-out forgets them all (Contexts/AuthContext.js).
//
// The authors' avatars on a remembered post are signed URLs that stop working
// an hour after they were made, and Services/avatarUrls.js hands out one it
// made up to 45 minutes ago. A page is therefore not handed back once it is a
// quarter of an hour old, so every avatar on it still loads; the screen then
// loads as it does the first time. A block forgets every page at once
// (socialService.blockUser), so a blocked person's posts are not shown again.

export const FEED_MEMORY_MAX_AGE_MS = 15 * 60 * 1000;

const rememberedByUserId = new Map();

/**
 * Keeps the first `pageSize` posts for `userId`. An empty list forgets what
 * was there: the empty feed's card depends on more than the posts, so it is
 * worked out again rather than remembered.
 */
export function rememberFeed(userId, posts, { pageSize = null, now = Date.now() } = {}) {
  if (!userId) {
    return;
  }

  if (!Array.isArray(posts) || posts.length === 0) {
    rememberedByUserId.delete(userId);
    return;
  }

  rememberedByUserId.set(userId, {
    posts: pageSize ? posts.slice(0, pageSize) : posts.slice(),
    savedAt: now,
  });
}

/** The posts remembered for `userId`, or null when there are none to show. */
export function recallFeed(userId, { now = Date.now() } = {}) {
  if (!userId) {
    return null;
  }

  const entry = rememberedByUserId.get(userId);

  if (!entry) {
    return null;
  }

  if (now - entry.savedAt > FEED_MEMORY_MAX_AGE_MS) {
    rememberedByUserId.delete(userId);
    return null;
  }

  return entry.posts;
}

/** Forgets every remembered feed. Called when the signed-in user changes. */
export function forgetFeeds() {
  rememberedByUserId.clear();
}
