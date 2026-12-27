// The numbers on Home's five small cards. Read once for all of them, however
// many there are: every strength set and every finished workout, together.
// The rules are in @utils/smallCardNumbers.
//
// Followers live in the cloud. The last count is kept on this phone, by
// account, so the card has something to say without a connection.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { programRepository } from "@repository";
import { buildSmallCardNumbers } from "@utils/smallCardNumbers";
import * as socialService from "./socialService";
import * as statisticsService from "./statisticsService";

const FOLLOWERS_KEY = "fitapp.small-cards.followers";
/** The most faces any look has room for: the wall, at full width. */
const FACE_LIMIT = 24;

const followersKey = (userId) => `${FOLLOWERS_KEY}.${userId}`;

/** Records, 1RMs, the streak and the total. All of it on the phone. */
export async function getSmallCardNumbers(db, { now = Date.now() } = {}) {
  const [setRows, workoutRows, sicknessRows] = await Promise.all([
    statisticsService.getCompletedStrengthSets(db),
    statisticsService.getCompletedWorkouts(db),
    programRepository.getSicknessPeriods(db),
  ]);

  return buildSmallCardNumbers({ setRows, workoutRows, sicknessRows }, { now });
}

async function readKeptCount(userId) {
  try {
    const kept = await AsyncStorage.getItem(followersKey(userId));
    const count = kept === null ? NaN : Number(kept);

    return Number.isInteger(count) && count >= 0 ? count : null;
  } catch {
    return null;
  }
}

/**
 * -> { count, people, fresh, offline }, never an error. `people` are picture
 * addresses, newest first, null for somebody without one; only asked for with
 * `withPeople`, because just three of the looks show faces. `fresh` is null:
 * there is no rule yet for who counts as new. Offline, `count` is the last
 * one known, or null.
 */
export async function getFollowersCard({ userId, withPeople = false }) {
  if (!userId) {
    return { count: null, people: [], fresh: null, offline: true };
  }

  try {
    const [{ followers }, profiles] = await Promise.all([
      socialService.getFollowCounts({ userId }),
      withPeople
        ? socialService
            .getFollowers({ userId, currentUserId: userId, limit: FACE_LIMIT })
            // Without the faces there is still a number to show.
            .catch(() => [])
        : [],
    ]);

    AsyncStorage.setItem(followersKey(userId), String(followers)).catch(() => {});

    return {
      count: followers,
      people: profiles.map((profile) => profile.avatarUrl ?? null),
      fresh: null,
      offline: false,
    };
  } catch {
    return { count: await readKeptCount(userId), people: [], fresh: null, offline: true };
  }
}

/** For when an account is deleted: nothing of it stays on the phone. */
export async function forgetFollowersCard(userId) {
  await AsyncStorage.removeItem(followersKey(userId));
}
