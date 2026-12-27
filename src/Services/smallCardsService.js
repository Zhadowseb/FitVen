// The numbers on Home's five small cards. What is on the phone is read once
// for all of them, however many there are; the rules are in
// @utils/smallCardNumbers, and the shapes in docs/HOME-WIDGETS.md.
//
// Followers live in the cloud. The last count is kept on this phone, by
// account, so the card has something to say without a connection.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { programRepository } from "@repository";
import {
  buildExerciseBests,
  buildStreakNumbers,
  countFreshFollowers,
} from "@utils/smallCardNumbers";
import { normalizeWorkoutRows } from "@utils/trophyRoom";
import * as socialService from "./socialService";
import * as statisticsService from "./statisticsService";

const FOLLOWERS_KEY = "fitapp.small-cards.followers";
/** The most people a card is given. */
const PEOPLE_LIMIT = 35;

const followersKey = (userId) => `${FOLLOWERS_KEY}.${userId}`;

async function partOf(name, work) {
  try {
    return await work();
  } catch (error) {
    console.warn(`Could not read ${name} for Home's small cards:`, error);

    return null;
  }
}

/**
 * -> { exercises, streak, total }, never an error. Each is null when it could
 * not be read, whatever happened to the others; smallCardContent makes a
 * card's state and data from it.
 */
export async function getSmallCardNumbers(db, { now = Date.now() } = {}) {
  const workouts = statisticsService.getCompletedWorkouts(db);

  const [exercises, streak, total] = await Promise.all([
    partOf("records", async () =>
      buildExerciseBests(await statisticsService.getCompletedStrengthSets(db), { now })
    ),
    partOf("the streak", async () => {
      const [workoutRows, sicknessRows] = await Promise.all([
        workouts,
        programRepository.getSicknessPeriods(db),
      ]);

      return buildStreakNumbers(workoutRows, sicknessRows, { now });
    }),
    partOf("the total", async () => ({ count: normalizeWorkoutRows(await workouts).length })),
  ]);

  return { exercises, streak, total };
}

const followersCard = (count, people = [], fresh = null) => ({
  state: count > 0 ? "ready" : "empty",
  data: { count, fresh, people },
});

/**
 * The last count this phone saw, for the time before the cloud answers.
 * -> { state, data }; "loading" when there is none.
 */
export async function getKeptFollowersCard(userId) {
  try {
    const kept = userId ? await AsyncStorage.getItem(followersKey(userId)) : null;
    const count = kept === null ? NaN : Number(kept);

    if (Number.isInteger(count) && count >= 0) return followersCard(count);
  } catch {
    // The same as nothing kept.
  }

  return { state: "loading", data: null };
}

/**
 * -> { state, data }, never an error. Without a connection it is the kept
 * count, with nobody's face and nobody new; "offline" only when none is kept.
 */
export async function getFollowersCard({ userId, now = Date.now() }) {
  try {
    const [{ followers }, profiles] = await Promise.all([
      socialService.getFollowCounts({ userId }),
      socialService
        .getFollowers({ userId, currentUserId: userId, limit: PEOPLE_LIMIT })
        // Without the faces there is still a number to show.
        .catch(() => []),
    ]);

    AsyncStorage.setItem(followersKey(userId), String(followers)).catch(() => {});

    return followersCard(
      followers,
      profiles.map(({ id, username, avatarUrl }) => ({
        id,
        name: username ?? null,
        avatarUrl: avatarUrl ?? null,
      })),
      countFreshFollowers(profiles, { now })
    );
  } catch {
    const kept = await getKeptFollowersCard(userId);

    return kept.data ? kept : { state: "offline", data: null };
  }
}

/** When an account is deleted, its count goes too. */
export async function forgetFollowersCard(userId) {
  if (userId) await AsyncStorage.removeItem(followersKey(userId));
}
