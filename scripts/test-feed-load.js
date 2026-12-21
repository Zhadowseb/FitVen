// How the Feed tab loads, and why it no longer takes seconds.
//
// "Hvorfor tager det så lang tid at loade feed siden?" Three things, each
// pinned here:
//
// 1. The tab is mounted from nothing on every visit and drew a title over an
//    empty screen until the cloud answered. It now starts from the page it
//    showed last (Utils/feedMemory.js), and draws placeholder cards the first
//    time.
// 2. The first post waited for up to five requests in a row: the viewer's
//    profile, the posts, their likes, the authors' avatars, the posts'
//    centres. The profile is now asked alongside the posts and once per user,
//    and likes, avatars and centres all at the same time.
// 3. The screen still loaded half of Home - today's workout, the week, the
//    programme, the friends strip, the unread count, the music - on every
//    visit, and drew none of it.
//
// Also: a token refresh hands the screen a new user object for the same
// person, and the feed loaded again from scratch every time it did.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

/* ------------------------------------------------------ the memory -- */

{
  const memory = loadAppModule("src/Utils/feedMemory.js");
  const posts = Array.from({ length: 9 }, (_, index) => ({ id: index + 1 }));
  const now = 1_000_000;

  assert.equal(memory.recallFeed("ana", { now }), null, "nothing is remembered before a load");

  memory.rememberFeed("ana", posts, { pageSize: 6, now });
  assert.deepEqual(
    memory.recallFeed("ana", { now }).map((post) => post.id),
    [1, 2, 3, 4, 5, 6],
    "only the first page is kept: a refresh replaces the list with one page anyway"
  );
  assert.equal(memory.recallFeed("bo", { now }), null, "one user's feed is never handed to another");
  assert.equal(memory.recallFeed(null, { now }), null);

  posts.push({ id: 99 });
  assert.equal(memory.recallFeed("ana", { now }).length, 6, "the list kept is a copy, not the screen's");

  assert.equal(
    memory.recallFeed("ana", { now: now + memory.FEED_MEMORY_MAX_AGE_MS }).length,
    6,
    "a page within the age limit is shown"
  );
  assert.equal(
    memory.recallFeed("ana", { now: now + memory.FEED_MEMORY_MAX_AGE_MS + 1 }),
    null,
    "a page old enough for its avatar links to have lapsed is not"
  );
  // An avatar link lasts an hour and avatarUrls.js hands out one up to 45
  // minutes old, so a remembered page must go within the 15 minutes left.
  const avatars = read("src/Services/avatarUrls.js");
  const linkSeconds = Number(/const SIGNED_URL_TTL_SECONDS = (\d+) \* (\d+);/.exec(avatars).slice(1).reduce((a, b) => a * b));
  const reuseMinutesLeft = Number(/SIGNED_URL_TTL_SECONDS - (\d+) \* 60/.exec(avatars)[1]);
  assert.equal(linkSeconds, 3600, "the avatar links' lifetime changed: check FEED_MEMORY_MAX_AGE_MS");
  assert.ok(
    memory.FEED_MEMORY_MAX_AGE_MS <= reuseMinutesLeft * 60 * 1000,
    "a remembered page can outlive the avatar links on it"
  );

  memory.rememberFeed("ana", posts, { now });
  memory.rememberFeed("ana", [], { now });
  assert.equal(memory.recallFeed("ana", { now }), null, "an empty feed is worked out again, not remembered");

  memory.rememberFeed("ana", posts, { now });
  memory.rememberFeed("bo", posts, { now });
  memory.forgetFeeds();
  assert.equal(memory.recallFeed("ana", { now }), null);
  assert.equal(memory.recallFeed("bo", { now }), null, "a change of account forgets every feed");

  const social = read("src/Services/socialService.js");
  const block = social.slice(social.indexOf("export async function blockUser"));
  assert.ok(
    /forgetFeeds\(\);\s*\}/.test(block.slice(0, block.indexOf("/* ----"))),
    "a block must forget the remembered feeds, or the blocked person's posts show again"
  );

  const auth = read("src/Contexts/AuthContext.js");
  assert.ok(
    /forgetFeeds\(\)/.test(auth.slice(auth.indexOf("const userId = session?.user?.id"))),
    "AuthContext no longer forgets the remembered feeds when the signed-in user changes"
  );
}

/* ----------------------------------------- the requests, in parallel -- */

function loadService(dependencies) {
  const source = read("src/Services/socialPostService.js")
    .replace(/^import[\s\S]*?;\r?\n/gm, "")
    .replace(/\bexport /g, "");
  const context = vm.createContext({
    console: { error() {}, warn() {}, info() {}, log() {} },
    Promise,
    setTimeout,
    clearTimeout,
    ...dependencies,
  });

  vm.runInContext(source, context, { filename: "socialPostService.js" });

  return context;
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });

  return { promise, resolve, reject };
}

const flush = async () => {
  for (let index = 0; index < 5; index += 1) {
    await new Promise((done) => setImmediate(done));
  }
};

// A stand-in for the Supabase query builder. Every awaited query becomes an
// entry in `requests`, open until the test answers it, so the test can see
// what was asked at the same time.
function fakeSupabase(requests) {
  return {
    from(table) {
      const query = { table, select: null, filters: [] };
      const builder = {
        select(fields) {
          query.select = String(fields).replace(/\s+/g, " ").trim();
          return builder;
        },
        then(onFulfilled, onRejected) {
          const answer = deferred();
          requests.push({ ...query, answer });
          return answer.promise.then(onFulfilled, onRejected);
        },
      };

      for (const method of ["eq", "is", "in", "neq", "order", "range", "limit"]) {
        builder[method] = (...args) => {
          query.filters.push([method, ...args]);
          return builder;
        };
      }

      return builder;
    },
  };
}

const kindOf = (request) => {
  if (request.table === "social_post_like") return "likes";
  if (request.table === "social_post" && request.select.startsWith("id, gym:")) return "gyms";
  if (request.table === "social_post") return "posts";
  return request.table;
};

async function feedScenario() {
  const requests = [];
  const profileChecks = [];
  const avatarSignings = [];
  let profileFails = false;

  const service = loadService({
    supabase: fakeSupabase(requests),
    ensureOwnProfile: async (user) => {
      profileChecks.push(user.id);
      if (profileFails) throw new Error("profile check failed");
      return { id: user.id };
    },
    attachAvatarUrls: (authors) => {
      const signing = deferred();
      avatarSignings.push({ authors, signing });
      return signing.promise.then(() => {
        for (const author of authors) author.avatarUrl = `signed:${author.avatarPath}`;
        return authors;
      });
    },
    t: (key) => key,
    AsyncStorage: {},
    getCurrentUserId: async () => "ana",
    normalizeElapsedDurationSeconds: (value) => value,
    formatOptionalNumber: (value) => value,
    TOTAL: "total",
    convertWeight: (value) => value,
    totalLoadSql: () => "",
    weightModeOf: () => "total",
    walkPostService: {},
  });

  const ana = { id: "ana", email: "ana@example.test" };
  const rows = [
    { id: 11, author_id: "bo", post_type: "workout_summary", author: { id: "bo", username: "bo", avatar_path: "bo/avatar" } },
    { id: 12, author_id: "cy", post_type: "workout_summary", author: { id: "cy", username: "cy", avatar_path: "cy/avatar" } },
  ];

  /* The first page. */
  const firstPage = service.getWorkoutSummaryFeed({ user: ana, limit: 2 });
  await flush();

  assert.deepEqual(requests.map(kindOf), ["posts"], "the posts are asked for first");
  assert.deepEqual(profileChecks, ["ana"], "the profile is checked alongside the posts, not before them");

  requests[0].answer.resolve({ data: rows, error: null });
  await flush();

  const followUps = requests.slice(1);
  assert.deepEqual(
    followUps.map(kindOf).sort(),
    ["gyms", "likes"],
    "likes and centres are asked for together, as soon as the posts are in"
  );
  assert.equal(avatarSignings.length, 1, "the avatars are signed at the same time as well");
  assert.deepEqual(
    avatarSignings[0].authors.map((author) => author.avatarPath),
    ["bo/avatar", "cy/avatar"]
  );

  followUps.find((request) => kindOf(request) === "likes").answer.resolve({
    data: [{ post_id: 11, user_id: "ana" }, { post_id: 11, user_id: "cy" }],
    error: null,
  });
  followUps.find((request) => kindOf(request) === "gyms").answer.resolve({
    data: [{ id: 12, gym: { id: 4, short_name: "Valby", city: "København" } }],
    error: null,
  });
  avatarSignings[0].signing.resolve();

  const posts = await firstPage;
  assert.deepEqual(posts.map((post) => post.id), [11, 12], "the posts keep their order");
  assert.equal(posts[0].likeCount, 2);
  assert.equal(posts[0].isLiked, true);
  assert.equal(posts[1].likeCount, 0);
  assert.equal(posts[1].isLiked, false);
  assert.equal(posts[0].author.avatarUrl, "signed:bo/avatar", "the signed avatar is on the card's author");
  assert.equal(posts[1].author.avatarUrl, "signed:cy/avatar");
  assert.equal(posts[0].gym, null, "a post without a centre says so");
  assert.equal(posts[1].gym?.id, 4, "a post's centre is on it");

  /* The next page, or the next visit: the profile is not asked about again. */
  requests.length = 0;
  avatarSignings.length = 0;
  const secondPage = service.getWorkoutSummaryFeed({ user: ana, limit: 2, offset: 2 });
  await flush();
  assert.deepEqual(profileChecks, ["ana"], "a profile known to exist is not checked on every page");
  requests[0].answer.resolve({ data: [], error: null });
  assert.deepEqual([...(await secondPage)], [], "an empty page asks for nothing more");
  assert.equal(requests.length, 1);
  assert.equal(avatarSignings.length, 0);

  /* Likes that cannot be read fail the page, as they always did. */
  requests.length = 0;
  const brokenLikes = service.getWorkoutSummaryFeed({ user: ana, limit: 2 });
  await flush();
  requests[0].answer.resolve({ data: rows, error: null });
  await flush();
  requests.find((request) => kindOf(request) === "likes").answer.resolve({
    data: null,
    error: { message: "likes are down" },
  });
  requests.find((request) => kindOf(request) === "gyms").answer.resolve({ data: [], error: null });
  avatarSignings[0].signing.resolve();
  await assert.rejects(brokenLikes);

  /* Centres that cannot be read leave the centre off, and the posts show. */
  requests.length = 0;
  avatarSignings.length = 0;
  const brokenGyms = service.getWorkoutSummaryFeed({ user: ana, limit: 2 });
  await flush();
  requests[0].answer.resolve({ data: rows, error: null });
  await flush();
  requests.find((request) => kindOf(request) === "likes").answer.resolve({ data: [], error: null });
  requests.find((request) => kindOf(request) === "gyms").answer.resolve({
    data: null,
    error: { message: "temporarily unavailable", code: "XX000" },
  });
  avatarSignings[0].signing.resolve();
  const withoutGyms = await brokenGyms;
  assert.equal(withoutGyms.length, 2);
  assert.equal(withoutGyms[0].gym, undefined);

  /* A profile check that fails fails the page, and is tried again next time. */
  requests.length = 0;
  avatarSignings.length = 0;
  profileFails = true;
  const bo = { id: "bo" };
  // Rejects as soon as the check does, before the posts are in.
  const failedProfile = assert.rejects(
    service.getWorkoutSummaryFeed({ user: bo, limit: 2 }),
    /profile check failed/
  );
  await flush();
  requests[0].answer.resolve({ data: [], error: null });
  await failedProfile;

  profileFails = false;
  requests.length = 0;
  const retried = service.getWorkoutSummaryFeed({ user: bo, limit: 2 });
  await flush();
  requests[0].answer.resolve({ data: [], error: null });
  await retried;
  assert.deepEqual(
    profileChecks.filter((id) => id === "bo"),
    ["bo", "bo"],
    "a failed profile check is not remembered as a good one"
  );
}

/* -------------------------------------------------- the screen itself -- */

function screenChecks() {
  const feed = read("src/Pages/FeedPage/FeedPage.js");

  for (const leftover of [
    "musicService",
    "programService",
    "notificationService",
    "gymService",
    "weightliftingService",
    "loadHomeSnapshot",
    "loadCirclePreview",
    "getCirclePreview",
    "getUnreadNotificationCount",
  ]) {
    assert.ok(!feed.includes(leftover), `FeedPage loads Home's ${leftover} again, and draws none of it`);
  }

  const focus = feed.slice(feed.indexOf("useFocusEffect("));
  assert.ok(
    /useFocusEffect\(\s*useCallback\(\(\) => \{\s*loadWorkoutSummaryFeed\(\{ reset: true \}\);\s*\}, \[loadWorkoutSummaryFeed\]\)/.test(
      focus
    ),
    "opening the tab should load the feed and nothing else"
  );

  const loader = feed.slice(
    feed.indexOf("const loadWorkoutSummaryFeed = useCallback("),
    feed.indexOf("const loadWorkoutSummaryFeedRef")
  );
  assert.ok(
    /\}, \[db, resetWorkoutSummaryFeed, userId\]\);/.test(loader),
    "the loader must depend on who is signed in, not on the user object a token refresh replaces"
  );
  assert.ok(/userRef\.current/.test(loader), "the loader reads the latest user through the ref");
  assert.ok(
    loader.indexOf("feedTrustedRef.current = true") < loader.indexOf("setWorkoutSummaryPosts("),
    "a page is marked worth remembering before it is put on screen"
  );

  assert.ok(
    /useState\(\(\) => recallFeed\(/.test(feed),
    "the screen should start from the page it showed last"
  );
  assert.ok(
    /if \(feedTrustedRef\.current\) \{\s*rememberFeed\(userId, workoutSummaryPosts/.test(feed),
    "only a page that loaded is remembered - not the empty list a failed refresh leaves"
  );
  assert.ok(
    /ListEmptyComponent=\{\s*showFeedSkeleton \? FeedSkeleton : renderWorkoutSummaryEmpty\s*\}/.test(feed),
    "an empty list shows placeholder posts until there is something true to show"
  );
  assert.ok(
    /const showFeedSkeleton =\s*!hasLoadedWorkoutSummaryFeed \|\|\s*\(!workoutSummaryFeedFailed && followsNobody === null\);/.test(
      feed
    ),
    "the placeholders wait for the first page and, for an empty feed, for the follow answer - " +
      "but not after a failed load, which the header reports"
  );
  assert.ok(
    /socialService\s*\.followsAnyone\(\{ userId \}\)/.test(feed),
    "the empty card asks whether you follow anyone in one row, not through Home's friends strip"
  );
  assert.ok(
    /\}, \[feedCameBackEmpty, feedLoadCount, userId\]\);/.test(feed) &&
      /feedTrustedRef\.current = true;\s*setFeedLoadCount\(/.test(loader),
    "an empty feed asks about follows again after every refresh, not once per visit"
  );

  const social = read("src/Services/socialService.js");
  const followsAnyone = social.slice(social.indexOf("export async function followsAnyone"));
  assert.ok(/\.limit\(1\)/.test(followsAnyone.slice(0, 600)), "one follow row is enough to know");
}

(async () => {
  await feedScenario();
  screenChecks();
  console.log("Feed load: the memory, the parallel requests and the screen are all as intended.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
