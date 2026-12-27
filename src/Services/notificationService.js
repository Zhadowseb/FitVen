import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { subscribeToLanguage, t } from "@localization";

import { supabase } from "../Database/supaBaseClient";
import { attachAvatarUrls } from "./avatarUrls";
import {
  CHEER_CUSTOM_ACTION_ID,
  CHEER_PRESETS,
  WORKOUT_STARTED_CATEGORY_ID,
} from "../Utils/cheers";

const PUSH_TOKENS_TABLE = "push_tokens";
const NOTIFICATION_PREFERENCES_TABLE = "notification_preferences";
const WORKOUT_START_NOTIFICATION_SOURCES_TABLE =
  "workout_start_notification_sources";
const NOTIFICATION_INBOX_TABLE = "notification_inbox";
const POST_LIKE_NOTIFICATIONS_COLUMN = "post_like_notifications";
const CHEER_NOTIFICATIONS_COLUMN = "cheer_notifications";
const ACTIVITY_NOTIFICATION_CHANNEL_ID = "activity";
const MANAGE_PUSH_TOKEN_FUNCTION = "manage-push-token";
const SEND_WORKOUT_STARTED_NOTIFICATION_FUNCTION =
  "send-workout-started-notification";
const NOTIFICATION_SETUP_MESSAGE =
  "Push notifications are not set up in Supabase yet. Run supabase/migrations/20260609112711_push-notifications.sql in the Supabase SQL editor first.";
const NOTIFICATION_HISTORY_SETUP_MESSAGE =
  "Notification history is not set up in Supabase yet. Run supabase/migrations/20260610205948_notification-history.sql in the Supabase SQL editor first.";
const NOTIFICATION_HISTORY_SELECT_FIELDS = `
  id,
  event_id,
  event_type,
  title,
  body,
  data,
  read_at,
  created_at,
  actor:profiles!notification_inbox_actor_id_fkey(
    id,
    username,
    display_name,
    avatar_path,
    updated_at
  )
`;

export const WORKOUT_START_NOTIFICATION_MODES = {
  NONE: "none",
  FOLLOWING: "following",
  CUSTOM: "custom",
};

export const DEFAULT_WORKOUT_START_NOTIFICATION_MODE =
  WORKOUT_START_NOTIFICATION_MODES.FOLLOWING;

const WORKOUT_START_NOTIFICATION_MODE_VALUES = new Set(
  Object.values(WORKOUT_START_NOTIFICATION_MODES)
);

const IOS_GRANTED_STATUSES = new Set(
  [
    Notifications.IosAuthorizationStatus?.AUTHORIZED,
    Notifications.IosAuthorizationStatus?.PROVISIONAL,
    Notifications.IosAuthorizationStatus?.EPHEMERAL,
  ].filter((status) => status !== undefined && status !== null)
);

// The rest-is-over reminder is scheduled for a phone that is away: with the
// app in front, the workout screen already shows the rest running out.
export const REST_FINISHED_NOTIFICATION_KIND = "restFinished";
const REST_NOTIFICATION_CHANNEL_ID = "rest_timer";

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    if (notification?.request?.content?.data?.kind === REST_FINISHED_NOTIFICATION_KIND) {
      return {
        shouldPlaySound: false,
        shouldSetBadge: false,
        shouldShowBanner: false,
        shouldShowList: false,
      };
    }

    return {
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    };
  },
});

// The reply buttons under a workout-started push: three ready-made cheers and
// one to write. The push names this category (categoryId, set by
// send-workout-started-notification when the athlete takes cheers); the
// buttons' words are fixed when the category is registered, so it is
// registered again when the language changes.
//
// Whether a button may run without opening the app is the one thing the
// installed expo-notifications cannot promise: with opensAppToForeground
// false and the app killed, the response listener is never called
// (Notifications.types.d.ts). So the buttons open the app, which then sends
// the cheer and says so (App.js, cheerService.handleCheerResponse). Flip this
// to false once a real iPhone and Android phone have shown a cheer sent from a
// killed app without it.
const CHEER_ACTIONS_OPEN_APP = true;

export async function registerWorkoutStartedCategory() {
  if (typeof Notifications.setNotificationCategoryAsync !== "function") {
    return;
  }

  const options = { opensAppToForeground: CHEER_ACTIONS_OPEN_APP };

  try {
    await Notifications.setNotificationCategoryAsync(WORKOUT_STARTED_CATEGORY_ID, [
      ...CHEER_PRESETS.map((preset) => ({
        identifier: preset.actionId,
        buttonTitle: t(preset.labelKey),
        options,
      })),
      {
        identifier: CHEER_CUSTOM_ACTION_ID,
        buttonTitle: t("cheers.writeMessage"),
        textInput: {
          submitButtonTitle: t("cheers.send"),
          placeholder: t("cheers.placeholder"),
        },
        options,
      },
    ]);
  } catch (error) {
    console.warn("Could not register the cheer buttons:", error);
  }
}

void registerWorkoutStartedCategory();
subscribeToLanguage(() => {
  void registerWorkoutStartedCategory();
});

function getProjectId() {
  return (
    Constants?.expoConfig?.extra?.eas?.projectId ??
    Constants?.easConfig?.projectId ??
    null
  );
}

function isPermissionGranted(permissionResponse) {
  if (permissionResponse?.status === "granted") {
    return true;
  }

  const iosStatus = permissionResponse?.ios?.status;
  return IOS_GRANTED_STATUSES.has(iosStatus);
}

function isPushTokenSetupError(error) {
  const message = String(error?.message ?? error ?? "").toLowerCase();

  return (
    message.includes(PUSH_TOKENS_TABLE) ||
    message.includes(NOTIFICATION_PREFERENCES_TABLE) ||
    message.includes(WORKOUT_START_NOTIFICATION_SOURCES_TABLE) ||
    (message.includes("relation") && message.includes("does not exist"))
  );
}

function normalizeNotificationError(error) {
  const message = String(error?.message ?? error ?? "").toLowerCase();

  if (message.includes(NOTIFICATION_INBOX_TABLE)) {
    return new Error(NOTIFICATION_HISTORY_SETUP_MESSAGE);
  }

  if (isPushTokenSetupError(error)) {
    return new Error(NOTIFICATION_SETUP_MESSAGE);
  }

  return error;
}

function normalizeOptionalText(value) {
  if (value === null || value === undefined) {
    return null;
  }

  const normalized = String(value).trim();
  return normalized || null;
}

function normalizeFunctionError(error, functionName) {
  const message = String(error?.message ?? error ?? "");

  if (
    message.toLowerCase().includes("function") &&
    message.toLowerCase().includes("not found")
  ) {
    return new Error(
      t("errors.notifications.functionNotDeployed", { name: functionName })
    );
  }

  return error;
}

// FunctionsHttpError only reports "non-2xx status code". The function puts the
// real reason in the response body, so read it before giving up on it.
async function describeFunctionError(error, functionName) {
  const normalized = normalizeFunctionError(error, functionName);
  const response = error?.context;

  if (typeof response?.text !== "function") {
    return normalized;
  }

  try {
    const body = (await response.text())?.trim();

    if (!body) {
      return normalized;
    }

    return new Error(
      t("errors.notifications.functionFailed", {
        name: functionName,
        status: response.status ?? "error",
        body: body.slice(0, 300),
      })
    );
  } catch {
    return normalized;
  }
}

function mapNotificationHistoryRow(row) {
  const actor = Array.isArray(row?.actor) ? row.actor[0] : row?.actor;
  const data =
    row?.data && typeof row.data === "object" && !Array.isArray(row.data)
      ? row.data
      : {};

  return {
    id: row.id,
    eventId: row.event_id ?? null,
    eventType: row.event_type,
    title: row.title,
    body: row.body,
    data,
    readAt: row.read_at ?? null,
    createdAt: row.created_at ?? null,
    actor: actor
      ? {
          id: actor.id,
          username: actor.username ?? null,
          displayName:
            actor.display_name ?? actor.username ?? "FitVen athlete",
          avatarPath: actor.avatar_path ?? null,
          avatarUpdatedAt: actor.updated_at ?? null,
          avatarUrl: null,
        }
      : null,
  };
}

async function ensureAndroidNotificationChannel() {
  if (Platform.OS !== "android") {
    return;
  }

  await Notifications.setNotificationChannelAsync(
    ACTIVITY_NOTIFICATION_CHANNEL_ID,
    {
      name: "Activity",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#36D399",
    }
  );
}

let restChannelReady = false;

async function ensureRestNotificationChannel() {
  if (Platform.OS !== "android" || restChannelReady) {
    return;
  }

  await Notifications.setNotificationChannelAsync(REST_NOTIFICATION_CHANNEL_ID, {
    name: t("liveWorkout.restChannelName"),
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 300, 150, 300],
    lightColor: "#F7742E",
  });
  restChannelReady = true;
}

/**
 * A sound and a buzz when the rest is over, at `endsAt` (Unix seconds) - so a
 * phone face down on a bench still says so. Delivered by the system even if
 * the app has been suspended by then. Never asks for permission: without it,
 * there is simply no reminder. Returns the id to cancel it by, or null.
 */
export async function scheduleRestFinishedNotification({ endsAt, workoutId = null }) {
  const existingPermission = await Notifications.getPermissionsAsync();

  if (!isPermissionGranted(existingPermission)) {
    return null;
  }

  await ensureRestNotificationChannel();

  return Notifications.scheduleNotificationAsync({
    content: {
      title: t("liveWorkout.restFinishedTitle"),
      body: t("liveWorkout.restFinishedBody"),
      sound: "default",
      data: { kind: REST_FINISHED_NOTIFICATION_KIND, workoutId },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: new Date(endsAt * 1000),
      channelId: REST_NOTIFICATION_CHANNEL_ID,
    },
  });
}

export async function cancelScheduledNotification(notificationId) {
  if (!notificationId) {
    return;
  }

  await Notifications.cancelScheduledNotificationAsync(notificationId);
}

// Whether the phone's question about notifications may be put now. By itself
// the app asks once per installation (askForNotificationsOnce); somebody
// switching notifications on is asked again, for as long as the phone will
// still show it.
//
// iPhone knows by itself: undetermined until it has been answered. Android
// does not. On 13 and up the status is "denied" both before the first question
// and after a no, so the activity channel is what tells them apart: it is made
// right before the question (as every earlier version did), stays until the
// app is uninstalled, and is not part of a backup. So never make that channel
// without asking or having permission.
async function mayAskForNotifications(permission, askedByUser) {
  if (Platform.OS !== "android") {
    return permission?.status === "undetermined";
  }

  const channel = await Notifications.getNotificationChannelAsync(
    ACTIVITY_NOTIFICATION_CHANNEL_ID
  );

  return !channel || (askedByUser && permission?.canAskAgain !== false);
}

async function putNotificationQuestion(before) {
  await ensureAndroidNotificationChannel();

  const granted = isPermissionGranted(await Notifications.requestPermissionsAsync());

  return {
    granted,
    // Android answers no by itself when it has stopped asking, or when only the
    // app's own switch in the phone's settings is off.
    mustOpenSettings:
      !granted && (before?.canAskAgain === false || before?.granted === true),
  };
}

let questionInFlight = null;

// -> { granted, mustOpenSettings }: `mustOpenSettings` is that nothing was asked and
// only the phone's own settings can change it. One question at a time: a second
// caller while it is up gets its answer rather than a question of its own.
async function askForNotificationPermission({ askedByUser }) {
  if (questionInFlight) {
    return questionInFlight;
  }

  const permission = await Notifications.getPermissionsAsync();

  if (isPermissionGranted(permission)) {
    await ensureAndroidNotificationChannel();
    return { granted: true, mustOpenSettings: false };
  }

  const mayAsk = await mayAskForNotifications(permission, askedByUser);

  // Put by somebody else while this one was looking.
  if (questionInFlight) {
    return questionInFlight;
  }

  if (!mayAsk) {
    return { granted: false, mustOpenSettings: true };
  }

  questionInFlight = putNotificationQuestion(permission).finally(() => {
    questionInFlight = null;
  });

  return questionInFlight;
}

/** Whether this phone may show FitVen's notifications. Never asks. */
export async function hasNotificationPermission() {
  return isPermissionGranted(await getNotificationPermission());
}

/** Whether the app may still ask by itself: this phone has never been asked. */
export async function canAskForNotificationsOnce() {
  if (Platform.OS === "web") {
    return false;
  }

  const permission = await Notifications.getPermissionsAsync();

  return !isPermissionGranted(permission) && mayAskForNotifications(permission, false);
}

/**
 * The phone's question, by itself: at the first follow, at the start of the first
 * strength workout, or at login for somebody who already follows people - whichever
 * comes first, and only once per installation. After a yes the phone is registered.
 *
 * It answers when the person has, which may be never: do not await it in anything
 * they are doing. -> whether notifications are allowed. Never throws.
 */
export async function askForNotificationsOnce() {
  if (Platform.OS === "web") {
    return false;
  }

  try {
    if (await hasNotificationPermission()) {
      return true;
    }

    const { granted } = await askForNotificationPermission({ askedByUser: false });

    if (granted) {
      const { data } = await supabase.auth.getSession();

      registerPushTokenForUser({ user: data?.session?.user }).catch((error) => {
        // Tried again the next time the app comes to the front.
        console.warn("Push token registration failed after a yes:", error);
      });
    }

    return granted;
  } catch (error) {
    console.warn("Could not ask about notifications:", error);
    return false;
  }
}

/**
 * The phone's question for somebody who has just switched on something that needs it.
 * -> { granted, mustOpenSettings }. With `mustOpenSettings` the phone will not ask, and
 * the way on is its own settings. Never throws.
 */
export async function askForNotificationsAgain() {
  if (Platform.OS === "web") {
    return { granted: false, mustOpenSettings: false, reason: "unsupported_platform" };
  }

  try {
    return await askForNotificationPermission({ askedByUser: true });
  } catch (error) {
    console.warn("Could not ask about notifications:", error);
    return { granted: false, mustOpenSettings: false };
  }
}

async function getNotificationPermission() {
  if (Platform.OS === "web") {
    return null;
  }

  return Notifications.getPermissionsAsync();
}

async function getExpoPushToken(devicePushToken = null) {
  const projectId = getProjectId();

  if (!projectId) {
    throw new Error(t("errors.notifications.projectIdMissing"));
  }

  const tokenResult = await Notifications.getExpoPushTokenAsync({
    projectId,
    ...(devicePushToken ? { devicePushToken } : {}),
  });

  return tokenResult.data;
}

async function getExpoPushTokenIfPermissionGranted() {
  if (Platform.OS === "web") {
    return null;
  }

  try {
    const permission = await getNotificationPermission();

    if (!isPermissionGranted(permission)) {
      return null;
    }

    return await getExpoPushToken();
  } catch {
    return null;
  }
}

async function hasActiveSupabaseSession() {
  const { data, error } = await supabase.auth.getSession();

  if (error) {
    throw error;
  }

  return Boolean(data?.session?.access_token);
}

async function fetchUserPushTokens(userId) {
  const { data, error } = await supabase
    .from(PUSH_TOKENS_TABLE)
    .select("id, enabled, platform, last_seen_at, updated_at")
    .eq("user_id", userId);

  if (error) {
    throw normalizeNotificationError(error);
  }

  return data ?? [];
}

async function fetchNotificationPreference(userId) {
  const { data, error } = await supabase
    .from(NOTIFICATION_PREFERENCES_TABLE)
    .select("workout_start_mode")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw normalizeNotificationError(error);
  }

  return data ?? null;
}

async function fetchWorkoutStartNotificationSourceIds(userId) {
  const { data, error } = await supabase
    .from(WORKOUT_START_NOTIFICATION_SOURCES_TABLE)
    .select("source_user_id")
    .eq("user_id", userId);

  if (error) {
    throw normalizeNotificationError(error);
  }

  return (data ?? []).map((row) => row.source_user_id).filter(Boolean);
}

function normalizeWorkoutStartNotificationMode(mode) {
  return WORKOUT_START_NOTIFICATION_MODE_VALUES.has(mode)
    ? mode
    : DEFAULT_WORKOUT_START_NOTIFICATION_MODE;
}

function mapPushNotificationSettings({
  permission,
  pushTokens,
  preference,
  sourceUserIds,
}) {
  const supported = Platform.OS !== "web";
  const permissionGranted = supported ? isPermissionGranted(permission) : false;
  const enabledDeviceCount = pushTokens.filter((pushToken) =>
    Boolean(pushToken.enabled)
  ).length;
  const workoutStartMode = normalizeWorkoutStartNotificationMode(
    preference?.workout_start_mode
  );

  return {
    supported,
    permissionStatus: supported ? permission?.status ?? "unknown" : "web",
    permissionGranted,
    enabled:
      supported &&
      permissionGranted &&
      enabledDeviceCount > 0 &&
      workoutStartMode !== WORKOUT_START_NOTIFICATION_MODES.NONE,
    registeredDeviceCount: pushTokens.length,
    enabledDeviceCount,
    workoutStartMode,
    selectedSourceIds: sourceUserIds,
  };
}

export function addPushTokenListener(listener) {
  if (Platform.OS === "web") {
    return null;
  }

  return Notifications.addPushTokenListener(listener);
}

export function addNotificationReceivedListener(listener) {
  if (Platform.OS === "web") {
    return null;
  }

  return Notifications.addNotificationReceivedListener(listener);
}

export function addNotificationResponseReceivedListener(listener) {
  if (Platform.OS === "web") {
    return null;
  }

  return Notifications.addNotificationResponseReceivedListener(listener);
}

export function getLastNotificationResponse() {
  if (Platform.OS === "web") {
    return null;
  }

  try {
    return Notifications.getLastNotificationResponse();
  } catch {
    return null;
  }
}

export function clearLastNotificationResponse() {
  if (Platform.OS === "web") {
    return;
  }

  try {
    Notifications.clearLastNotificationResponse?.();
  } catch {
    // Ignore unsupported native notification response cleanup.
  }
}

/**
 * Registers this phone for the user's pushes, if it may show them. Asks nothing,
 * except with `askedByUser`: they have just switched notifications on, so the
 * phone's question may be put, also after a no.
 */
export async function registerPushTokenForUser({
  user,
  devicePushToken = null,
  askedByUser = false,
} = {}) {
  if (!user?.id) {
    return { skipped: true, reason: "signed_out" };
  }

  if (Platform.OS === "web") {
    return { skipped: true, reason: "unsupported_platform" };
  }

  const { granted, mustOpenSettings } = askedByUser
    ? await askForNotificationPermission({ askedByUser })
    : { granted: await hasNotificationPermission(), mustOpenSettings: false };

  if (!granted) {
    return { skipped: true, reason: "permission_denied", mustOpenSettings };
  }

  await ensureAndroidNotificationChannel();

  const expoPushToken = await getExpoPushToken(devicePushToken);
  const { data, error } = await supabase.functions.invoke(
    MANAGE_PUSH_TOKEN_FUNCTION,
    {
      body: {
        action: "register",
        expoPushToken,
        platform: Platform.OS,
      },
    }
  );

  if (error) {
    throw await describeFunctionError(error, MANAGE_PUSH_TOKEN_FUNCTION);
  }

  // The function stores the row but leaves it switched off when another account
  // is still active on this device's push token. Nothing used to read that
  // back, so the settings screen reported a saved choice while this device was
  // registered to receive nothing.
  return {
    skipped: false,
    tokenId: data?.tokenId ?? null,
    expoPushToken: data?.expoPushToken ?? expoPushToken,
    enabled: data?.enabled !== false,
    blockedByActiveOwner: data?.blockedByActiveOwner === true,
  };
}

export async function disableCurrentPushTokenForUser({ user } = {}) {
  if (!user?.id) {
    return { skipped: true, reason: "signed_out" };
  }

  if (Platform.OS === "web") {
    return { skipped: true, reason: "unsupported_platform" };
  }

  const permission = await getNotificationPermission();

  if (!isPermissionGranted(permission)) {
    return { skipped: true, reason: "permission_denied" };
  }

  const expoPushToken = await getExpoPushToken();
  const { data, error } = await supabase.functions.invoke(
    MANAGE_PUSH_TOKEN_FUNCTION,
    {
      body: {
        action: "disable",
        expoPushToken,
      },
    }
  );

  if (error) {
    throw await describeFunctionError(error, MANAGE_PUSH_TOKEN_FUNCTION);
  }

  return {
    skipped: false,
    expoPushToken: data?.expoPushToken ?? expoPushToken,
  };
}

export async function notifyWorkoutStarted({ workout, startedAt } = {}) {
  if (!workout) {
    return { skipped: true, reason: "missing_workout" };
  }

  const hasSession = await hasActiveSupabaseSession();

  if (!hasSession) {
    return { skipped: true, reason: "signed_out" };
  }

  const syncId = normalizeOptionalText(workout.sync_id);
  const cloudWorkoutId =
    workout.cloud_workout_type_instance_id ?? workout.cloud_id ?? null;
  const localWorkoutId =
    workout.workout_id ??
    workout.local_workout_type_instance_id ??
    workout.id ??
    null;
  const workoutIdentity = syncId ?? cloudWorkoutId ?? localWorkoutId;

  if (!workoutIdentity) {
    return { skipped: true, reason: "missing_workout_identity" };
  }

  const record = {
    id: cloudWorkoutId ?? workoutIdentity,
    sync_id: syncId,
    local_workout_type_instance_id: localWorkoutId,
    workout_type: workout.workout_type ?? null,
    label: workout.label ?? null,
    date: workout.date ?? null,
    done: false,
    is_active: true,
    is_deleting: false,
    deleted_at: null,
    original_start_time: workout.original_start_time ?? startedAt ?? null,
    timer_start: workout.timer_start ?? startedAt ?? null,
    elapsed_time: workout.elapsed_time ?? null,
  };
  const actorExpoPushToken = await getExpoPushTokenIfPermissionGranted();

  const { data, error } = await supabase.functions.invoke(
    SEND_WORKOUT_STARTED_NOTIFICATION_FUNCTION,
    {
      body: {
        source: "client",
        force: true,
        record,
        started_at: startedAt ?? null,
        actor_expo_push_token: actorExpoPushToken,
      },
    }
  );

  if (error) {
    throw normalizeFunctionError(
      error,
      SEND_WORKOUT_STARTED_NOTIFICATION_FUNCTION
    );
  }

  return data ?? { sent: false };
}

export async function getPushNotificationSettings({ user } = {}) {
  if (!user?.id) {
    throw new Error(t("notifications.errors.signInToLoadSettings"));
  }

  const [permission, pushTokens, preference, sourceUserIds] = await Promise.all([
    getNotificationPermission(),
    fetchUserPushTokens(user.id),
    fetchNotificationPreference(user.id),
    fetchWorkoutStartNotificationSourceIds(user.id),
  ]);

  return mapPushNotificationSettings({
    permission,
    pushTokens,
    preference,
    sourceUserIds,
  });
}

/**
 * On or off, for the Notifications tile on Profile. The same `enabled` the
 * settings screen works from - permission granted, this device registered, a
 * mode other than none or likes switched on - without the list of chosen
 * people behind it, which the tile does not show.
 */
export async function getPushNotificationsEnabled({ user } = {}) {
  if (!user?.id) {
    return false;
  }

  const [permission, pushTokens, preference, postLikes] = await Promise.all([
    getNotificationPermission(),
    fetchUserPushTokens(user.id),
    fetchNotificationPreference(user.id),
    getPostLikeNotificationSetting({ user }).catch(() => ({
      enabled: false,
      available: false,
    })),
  ]);
  const settings = mapPushNotificationSettings({
    permission,
    pushTokens,
    preference,
    sourceUserIds: [],
  });

  // Workout starts switched off, likes still on: the tile reads on, because
  // a like still reaches this device.
  return (
    settings.enabled ||
    (settings.supported &&
      settings.permissionGranted &&
      settings.enabledDeviceCount > 0 &&
      postLikes.available &&
      postLikes.enabled)
  );
}

export async function setPushNotificationsEnabled({
  user,
  enabled,
} = {}) {
  if (!user?.id) {
    throw new Error(t("notifications.errors.signInToUpdateSettings"));
  }

  return setWorkoutStartNotificationMode({
    user,
    mode: enabled
      ? WORKOUT_START_NOTIFICATION_MODES.FOLLOWING
      : WORKOUT_START_NOTIFICATION_MODES.NONE,
  });
}

/**
 * This phone, for somebody who has switched something on that arrives as a push: asks
 * if it may show them, and registers it. -> { skipped, reason, mustOpenSettings }; the
 * choice itself is saved apart from this, so nothing here undoes it. Never throws.
 */
export async function turnOnNotificationsHere({ user } = {}) {
  try {
    const result = await registerPushTokenForUser({ user, askedByUser: true });

    return result.blockedByActiveOwner
      ? { skipped: true, reason: "blocked_by_active_owner" }
      : result;
  } catch (error) {
    console.warn("Push token registration failed while saving a setting:", error);
    return { skipped: true, reason: "registration_failed" };
  }
}

export async function setWorkoutStartNotificationMode({
  user,
  mode,
} = {}) {
  if (!user?.id) {
    throw new Error(t("notifications.errors.signInToUpdateSettings"));
  }

  const nextMode = normalizeWorkoutStartNotificationMode(mode);
  const now = new Date().toISOString();
  const { error } = await supabase.from(NOTIFICATION_PREFERENCES_TABLE).upsert(
    {
      user_id: user.id,
      workout_start_mode: nextMode,
      updated_at: now,
    },
    { onConflict: "user_id" }
  );

  if (error) {
    throw normalizeNotificationError(error);
  }

  if (nextMode !== WORKOUT_START_NOTIFICATION_MODES.NONE) {
    // The preference above is already saved. Registering this device is a
    // separate step, and letting its failure escape rolled the choice back in
    // the UI while the database kept the new mode - so the screen jumped back
    // to the old option on every visit.
    const { skipped, reason, mustOpenSettings } = await turnOnNotificationsHere({ user });

    if (skipped) {
      return {
        ...(await getPushNotificationSettings({ user })),
        skipped,
        reason,
        mustOpenSettings,
      };
    }
  }

  return getPushNotificationSettings({ user });
}

// A column a read names that the database does not have yet: 42703 from
// Postgres, PGRST204 from PostgREST.
const MISSING_COLUMN_CODES = new Set(["42703", "PGRST204"]);

// That column, and only that one: another missing column is a real fault and
// must not read as "the migration has not run". A word match, the way
// isMissingRestCountedColumnError and isMissingSplitEntriesColumnError read
// theirs.
function isMissingNotificationColumn(error, column) {
  const message = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`;

  return (
    MISSING_COLUMN_CODES.has(String(error?.code ?? "")) &&
    new RegExp(`\\b${column}\\b`).test(message)
  );
}

function isMissingPostLikeColumn(error) {
  return isMissingNotificationColumn(error, POST_LIKE_NOTIFICATIONS_COLUMN);
}

function isMissingCheerColumn(error) {
  return isMissingNotificationColumn(error, CHEER_NOTIFICATIONS_COLUMN);
}

/**
 * Whether a like on one of your posts tells you, in the history and as a
 * push. On unless you switch it off. Read on its own, never in
 * fetchNotificationPreference's select: before
 * supabase/migrations/20261009090000_a-like-notifies-the-poster.sql has run
 * the column does not exist, and PostgREST refuses a select that names it -
 * which would take the whole settings screen down with it. Then the switch
 * reads on and `available` false, and no like tells anybody anyway.
 */
export async function getPostLikeNotificationSetting({ user } = {}) {
  if (!user?.id) {
    return { enabled: true, available: false };
  }

  const { data, error } = await supabase
    .from(NOTIFICATION_PREFERENCES_TABLE)
    .select(POST_LIKE_NOTIFICATIONS_COLUMN)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    if (isMissingPostLikeColumn(error)) {
      return { enabled: true, available: false };
    }

    throw normalizeNotificationError(error);
  }

  return { enabled: data?.[POST_LIKE_NOTIFICATIONS_COLUMN] !== false, available: true };
}

export async function setPostLikeNotificationsEnabled({ user, enabled } = {}) {
  if (!user?.id) {
    throw new Error(t("notifications.errors.signInToUpdateSettings"));
  }

  // Only this column: a row that exists keeps its workout-start mode, and a
  // new one gets the table's default for it.
  const { error } = await supabase.from(NOTIFICATION_PREFERENCES_TABLE).upsert(
    {
      user_id: user.id,
      [POST_LIKE_NOTIFICATIONS_COLUMN]: enabled === true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );

  if (error) {
    if (isMissingPostLikeColumn(error)) {
      return { enabled: true, available: false };
    }

    throw normalizeNotificationError(error);
  }

  return getPostLikeNotificationSetting({ user });
}

/**
 * Whether a friend cheering you on tells you, in the history and as a push -
 * and whether your workout notifications carry the reply buttons at all. On
 * unless you switch it off. Read on its own for the reason
 * getPostLikeNotificationSetting is: before
 * supabase/migrations/20261012090000_cheers-from-a-notification.sql has run the
 * column does not exist, and a select that names it would take the whole
 * settings screen down.
 */
export async function getCheerNotificationSetting({ user } = {}) {
  if (!user?.id) {
    return { enabled: true, available: false };
  }

  const { data, error } = await supabase
    .from(NOTIFICATION_PREFERENCES_TABLE)
    .select(CHEER_NOTIFICATIONS_COLUMN)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    if (isMissingCheerColumn(error)) {
      return { enabled: true, available: false };
    }

    throw normalizeNotificationError(error);
  }

  return { enabled: data?.[CHEER_NOTIFICATIONS_COLUMN] !== false, available: true };
}

export async function setCheerNotificationsEnabled({ user, enabled } = {}) {
  if (!user?.id) {
    throw new Error(t("notifications.errors.signInToUpdateSettings"));
  }

  const { error } = await supabase.from(NOTIFICATION_PREFERENCES_TABLE).upsert(
    {
      user_id: user.id,
      [CHEER_NOTIFICATIONS_COLUMN]: enabled === true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );

  if (error) {
    if (isMissingCheerColumn(error)) {
      return { enabled: true, available: false };
    }

    throw normalizeNotificationError(error);
  }

  return getCheerNotificationSetting({ user });
}

export async function setWorkoutStartNotificationSources({
  user,
  sourceUserIds,
} = {}) {
  if (!user?.id) {
    throw new Error(t("notifications.errors.signInToUpdateSettings"));
  }

  const uniqueSourceUserIds = [...new Set(sourceUserIds ?? [])].filter(
    (sourceUserId) => sourceUserId && sourceUserId !== user.id
  );
  const { error: deleteError } = await supabase
    .from(WORKOUT_START_NOTIFICATION_SOURCES_TABLE)
    .delete()
    .eq("user_id", user.id);

  if (deleteError) {
    throw normalizeNotificationError(deleteError);
  }

  if (uniqueSourceUserIds.length) {
    const now = new Date().toISOString();
    const { error: insertError } = await supabase
      .from(WORKOUT_START_NOTIFICATION_SOURCES_TABLE)
      .insert(
        uniqueSourceUserIds.map((sourceUserId) => ({
          user_id: user.id,
          source_user_id: sourceUserId,
          created_at: now,
        }))
      );

    if (insertError) {
      throw normalizeNotificationError(insertError);
    }
  }

  return getPushNotificationSettings({ user });
}

export async function getNotificationHistory({ user, limit = 50 } = {}) {
  if (!user?.id) {
    throw new Error(t("notifications.errors.signInToLoad"));
  }

  const normalizedLimit = Math.min(Math.max(Math.trunc(Number(limit)) || 50, 1), 100);
  const { data, error } = await supabase
    .from(NOTIFICATION_INBOX_TABLE)
    .select(NOTIFICATION_HISTORY_SELECT_FIELDS)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(normalizedLimit);

  if (error) {
    throw normalizeNotificationError(error);
  }

  return attachAvatarUrls(
    (data ?? []).map(mapNotificationHistoryRow),
    (notification) => notification.actor
  );
}

export async function getUnreadNotificationCount({ user } = {}) {
  if (!user?.id) {
    return 0;
  }

  const { count, error } = await supabase
    .from(NOTIFICATION_INBOX_TABLE)
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .is("read_at", null);

  if (error) {
    throw normalizeNotificationError(error);
  }

  return count ?? 0;
}

export async function markAllNotificationHistoryRead({ user } = {}) {
  if (!user?.id) {
    return;
  }

  const { error } = await supabase
    .from(NOTIFICATION_INBOX_TABLE)
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .is("read_at", null);

  if (error) {
    throw normalizeNotificationError(error);
  }
}
