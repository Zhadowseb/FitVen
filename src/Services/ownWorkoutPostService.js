import { ensureOwnProfile } from "./socialService";
import { getGymsByIds } from "./gymService";
import {
  buildLocalWorkoutSummaryPost,
  getHiddenWorkoutSummaryExerciseIds,
  getOwnPostedWorkoutSummaries,
  getWalkPostShareRoute,
} from "./socialPostService";

const SUPPORTED_WORKOUT_TYPES = ["Resistance", "Walk", "Treadmill"];

/**
 * Every completed workout the user owns, rendered as a post whether or not it
 * was ever published. The payload is built from the local database, so the
 * cards look the same as in the feed and work offline; only the posted flag
 * needs the cloud.
 */
// SPM-8: this used to stop at 20 without saying so, so the page read "4 of 20
// posted" beside a Train tab reporting 50 completed workouts, and a user
// looking for a particular older workout to share had no way to tell why it
// was not there. The page renders through a FlatList, so the whole list costs
// what is on screen.
export async function getOwnWorkoutPosts(db, { user, limit = null } = {}) {
  if (!user?.id) {
    return [];
  }

  const parsedLimit = Number(limit);
  const normalizedLimit =
    Number.isFinite(parsedLimit) && parsedLimit > 0
      ? Math.trunc(parsedLimit)
      : null;
  const placeholders = SUPPORTED_WORKOUT_TYPES.map(() => "?").join(", ");
  const workouts = await db.getAllAsync(
    `SELECT
        w.workout_id,
        w.cloud_workout_type_instance_id,
        w.workout_type,
        w.label,
        w.elapsed_time,
        w.done,
        w.gym_id,
        d.date,
        COALESCE(
          NULLIF(w.label, w.workout_type),
          NULLIF(wt.display_name, ''),
          w.label,
          w.workout_type
        ) AS workout_label,
        CASE
          WHEN d.date LIKE '__.__.____'
          THEN substr(d.date, 7, 4) || '-' || substr(d.date, 4, 2) || '-' || substr(d.date, 1, 2)
          ELSE d.date
        END AS performed_date_sort
     FROM Workout_Type_Instance w
     JOIN Day d ON d.day_id = w.day_id
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
     WHERE w.done = 1
       AND w.workout_type IN (${placeholders})
       AND COALESCE(w.deleted_at, '') = ''
       AND COALESCE(d.deleted_at, '') = ''
     ORDER BY performed_date_sort DESC, w.workout_id DESC
     ${normalizedLimit === null ? "" : "LIMIT ?"};`,
    normalizedLimit === null
      ? [...SUPPORTED_WORKOUT_TYPES]
      : [...SUPPORTED_WORKOUT_TYPES, normalizedLimit]
  );

  if (!workouts?.length) {
    return [];
  }

  const results = await Promise.allSettled([
    ensureOwnProfile(user),
    getOwnPostedWorkoutSummaries({ user }),
    getHiddenWorkoutSummaryExerciseIds({ user }),
    // What a walk's card would carry, by the person's own default.
    getWalkPostShareRoute({ user }),
    // Where each workout was done, for the line on its card. The centre is on
    // the phone's own workout; only its name has to come from the cloud.
    getGymsByIds(workouts.map((workout) => workout.gym_id).filter(Boolean)),
  ]);
  for (const result of results) {
    if (result.status === "rejected") {
      console.warn("Could not read own post state:", result.reason);
    }
  }
  const profile = results[0].status === "fulfilled" ? results[0].value : null;
  const postStatusKnown = results[1].status === "fulfilled";
  const publishedByCloudId = postStatusKnown ? results[1].value : new Map();
  const hiddenExerciseIds = results[2].status === "fulfilled" ? results[2].value : [];
  const walkShareRoute = results[3].status === "fulfilled" ? results[3].value : true;
  const gymsById = results[4].status === "fulfilled" ? results[4].value : new Map();

  const author = {
    id: user.id,
    displayName: profile?.displayName ?? "You",
    username: profile?.username ?? null,
    avatarUrl: profile?.avatarUrl ?? null,
  };

  const posts = [];

  for (const workout of workouts) {
    try {
      const gym = gymsById.get(Number(workout.gym_id)) ?? null;
      const post = await buildLocalWorkoutSummaryPost(db, {
        workout,
        author,
        hiddenExerciseIds,
        postStatusKnown,
        walkShareRoute,
        publishedPost:
          publishedByCloudId.get(Number(workout.cloud_workout_type_instance_id)) ?? null,
      });

      // A walk this phone has no record of has no card.
      if (!post) {
        continue;
      }

      posts.push({
        ...post,
        gym: gym ? { id: gym.id, shortName: gym.shortName, city: gym.city } : null,
      });
    } catch (error) {
      console.warn("Could not build a local workout post:", error);
    }
  }

  return posts;
}

