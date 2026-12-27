import { createClient } from "npm:@supabase/supabase-js@2";

import {
  DEFAULT_LANGUAGE,
  groupTokensByLanguage,
  isMissingColumnError,
  languageByRecipient,
  workoutStartedText,
  type Language,
} from "./message.ts";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_BATCH_SIZE = 100;
const WEBHOOK_SECRET_HEADER = "x-fitven-webhook-secret";
const ACTIVITY_CHANNEL_ID = "activity";
// The reply buttons ("💪 Good workout!") the app registers under this name.
// See supabase/migrations/20261012090000_cheers-from-a-notification.sql.
const CHEER_CATEGORY_ID = "workout_started";
// A workout label reaches every follower's lock screen, so it is capped short
// enough that it cannot carry a sentence and a link, and stripped to a charset
// that cannot form a URL.
const MAX_WORKOUT_LABEL_LENGTH = 40;
const WORKOUT_LABEL_ALLOWED = /[^\p{L}\p{N} .,'&\/+-]/gu;
// Per actor, per hour. A real user starts a handful of workouts a day.
const MAX_EVENTS_PER_HOUR = 12;

type JsonRecord = Record<string, unknown>;

type WorkoutRecord = {
  id?: number | string | null;
  sync_id?: string | null;
  local_workout_type_instance_id?: number | string | null;
  user_id?: string | null;
  workout_type?: string | null;
  label?: string | null;
  done?: boolean | number | string | null;
  is_active?: boolean | number | string | null;
  is_deleting?: boolean | number | string | null;
  timer_start?: string | null;
  deleted_at?: string | null;
  // Set by the server, never by the client: the id of the stored row this
  // notification was matched to, and whether the text can be trusted.
  verified_row_id?: string | null;
  verified_source?: "database" | "client" | null;
};

type DatabaseWebhookPayload = {
  source?: string;
  type?: string;
  table?: string;
  schema?: string;
  record?: WorkoutRecord | null;
  old_record?: WorkoutRecord | null;
  force?: boolean;
  started_at?: number | string | null;
  actor_expo_push_token?: string | null;
};

type PushTokenRow = {
  id: string;
  user_id: string;
  expo_push_token: string;
  // Not there before 20261220110000_push-token-language.sql has run; see
  // selectRecipientPushTokens.
  language?: string | null;
  last_seen_at?: string | null;
};

type NotificationPreferenceRow = {
  user_id: string;
  workout_start_mode: string;
};

type WorkoutStartNotificationSourceRow = {
  user_id: string;
};

type NotificationEventRow = {
  id: string;
};

type RequestAuth =
  | {
      kind: "webhook";
      userId?: never;
    }
  | {
      kind: "user";
      userId: string;
    };

type ExpoTicket = {
  status?: "ok" | "error";
  id?: string;
  message?: string;
  details?: {
    error?: string;
    [key: string]: unknown;
  };
};

type ExpoPushResponse = {
  data?: ExpoTicket | ExpoTicket[];
  errors?: JsonRecord[];
};

const jsonHeaders = {
  "Content-Type": "application/json",
};

const WORKOUT_START_NOTIFICATION_MODES = {
  NONE: "none",
  FOLLOWING: "following",
  CUSTOM: "custom",
} as const;

function jsonResponse(body: JsonRecord, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: jsonHeaders,
  });
}

function requireEnv(name: string) {
  const value = Deno.env.get(name);

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function normalizeBoolean(value: unknown) {
  return value === true || value === 1 || value === "1" || value === "true";
}

function hasValue(value: unknown) {
  return value !== null && value !== undefined && String(value).trim() !== "";
}

function normalizeText(value: unknown) {
  if (!hasValue(value)) {
    return null;
  }

  return String(value).trim();
}

function isWorkoutLive(workout: WorkoutRecord | null | undefined) {
  if (!workout) {
    return false;
  }

  return (
    !normalizeBoolean(workout.done) &&
    !normalizeBoolean(workout.is_deleting) &&
    !hasValue(workout.deleted_at) &&
    (normalizeBoolean(workout.is_active) || hasValue(workout.timer_start))
  );
}

function isWorkoutStartedPayload(payload: DatabaseWebhookPayload) {
  if (payload.force === true) {
    return true;
  }

  const isSupportedEvent =
    payload.type === "INSERT" || payload.type === "UPDATE";

  return (
    isSupportedEvent &&
    payload.schema === "public" &&
    payload.table === "workout_type_instance" &&
    !isWorkoutLive(payload.old_record) &&
    isWorkoutLive(payload.record)
  );
}

function sanitizeWorkoutLabel(value: unknown) {
  if (typeof value !== "string") {
    return "";
  }

  return value
    .replace(WORKOUT_LABEL_ALLOWED, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_WORKOUT_LABEL_LENGTH)
    .trim();
}

// The catalog is the server's own list, so a type that is not in it cannot
// reach a notification.
async function findKnownWorkoutType(
  supabase: ReturnType<typeof createClient>,
  value: unknown
) {
  const candidate = sanitizeWorkoutLabel(value);

  if (!candidate) {
    return null;
  }

  const { data } = await supabase
    .from("workout_type")
    .select("type")
    .eq("type", candidate)
    .limit(1)
    .maybeSingle<{ type: string | null }>();

  return normalizeText(data?.type);
}

// The row the caller says they started, as the database has it - and only if it
// belongs to the caller. This is what replaces trusting `force`.
async function findOwnStoredWorkout(
  supabase: ReturnType<typeof createClient>,
  record: WorkoutRecord,
  userId: string
) {
  const syncId = normalizeText(record.sync_id);
  const rowId = normalizeText(record.id);

  for (const [column, value] of [
    ["sync_id", syncId],
    ["id", rowId],
  ] as const) {
    if (!value) {
      continue;
    }

    const { data } = await supabase
      .from("workout_type_instance")
      .select(
        "id, sync_id, user_id, workout_type, label, done, is_active, is_deleting, timer_start, deleted_at"
      )
      .eq(column, value)
      .eq("user_id", userId)
      .limit(1)
      .maybeSingle<WorkoutRecord>();

    if (data) {
      return data;
    }
  }

  return null;
}

function getWorkoutLabel(workout: WorkoutRecord) {
  const label = sanitizeWorkoutLabel(workout.label);
  const workoutType = sanitizeWorkoutLabel(workout.workout_type);

  if (label && label.toLowerCase() !== workoutType.toLowerCase()) {
    return label;
  }

  return workoutType || "Workout";
}

// Both entry points have to arrive at the same key for the same workout, or the
// start is announced twice: the app calls this function the moment the timer
// starts, and the database webhook calls it again when that row reaches the
// cloud minutes later. Three key shapes used to be in play - the stored row id,
// an actor-namespaced sync_id and a bare sync_id - and none of them collided,
// so every workout sent two pushes to every follower.
//
// sync_id is the one identity both paths hold: the client generates it and the
// webhook reads it back off the row. The row id only exists once the workout
// has synced, so it cannot be the shared key.
//
// The actor prefix stays. It is what stops a caller from registering a key in
// somebody else's name to suppress their notification, and it costs nothing
// here because actorId is trusted on both paths - the authenticated caller on
// the client path, the row's own user_id on the webhook path.
function getWorkoutEventKey(workout: WorkoutRecord, actorId: string) {
  const identity =
    normalizeText(workout.sync_id) ??
    normalizeText(workout.verified_row_id) ??
    normalizeText(workout.id);

  if (!identity) {
    return null;
  }

  return `workout_started:${actorId}:${identity}`;
}

function getWorkoutSourceId(workout: WorkoutRecord) {
  return (
    normalizeText(workout.id) ??
    normalizeText(workout.sync_id) ??
    normalizeText(workout.local_workout_type_instance_id)
  );
}

// Null when the athlete has no name to show: each language has its own word
// for "someone" (./message.ts).
function getDisplayName(profile: JsonRecord | null | undefined) {
  const displayName =
    typeof profile?.display_name === "string" ? profile.display_name.trim() : "";
  const username =
    typeof profile?.username === "string" ? profile.username.trim() : "";

  return displayName || username || null;
}

function chunkArray<T>(items: T[], size: number) {
  const chunks: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

function getExpoTickets(responseBody: ExpoPushResponse) {
  if (Array.isArray(responseBody.data)) {
    return responseBody.data;
  }

  if (responseBody.data) {
    return [responseBody.data];
  }

  return [];
}

function getInvalidTokenIds(tokens: PushTokenRow[], tickets: ExpoTicket[]) {
  return tickets
    .map((ticket, index) =>
      ticket.status === "error" &&
      ticket.details?.error === "DeviceNotRegistered"
        ? tokens[index]?.id ?? null
        : null
    )
    .filter((tokenId): tokenId is string => Boolean(tokenId));
}

// Compares in constant time, so a caller cannot learn the secret one character
// at a time from how long the comparison takes.
function secretsMatch(expected: string, received: string) {
  const expectedBytes = new TextEncoder().encode(expected);
  const receivedBytes = new TextEncoder().encode(received);
  let mismatch = expectedBytes.length ^ receivedBytes.length;

  for (let index = 0; index < expectedBytes.length; index += 1) {
    mismatch |= expectedBytes[index] ^ (receivedBytes[index] ?? 0);
  }

  return mismatch === 0;
}

function validateWebhookSecret(req: Request) {
  const expectedSecret = Deno.env.get("FITVEN_NOTIFICATION_WEBHOOK_SECRET");
  const receivedSecret = req.headers.get(WEBHOOK_SECRET_HEADER);

  return Boolean(
    expectedSecret && receivedSecret && secretsMatch(expectedSecret, receivedSecret)
  );
}

function getBearerToken(req: Request) {
  const authorization = req.headers.get("Authorization") ?? "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);

  return match?.[1]?.trim() || null;
}

async function authenticateRequest(
  req: Request,
  supabase: ReturnType<typeof createClient>
): Promise<RequestAuth | null> {
  if (validateWebhookSecret(req)) {
    return { kind: "webhook" };
  }

  const token = getBearerToken(req);

  if (!token) {
    return null;
  }

  const { data, error } = await supabase.auth.getUser(token);
  const userId = data?.user?.id;

  if (error || !userId) {
    return null;
  }

  return { kind: "user", userId };
}

// A client call used to be taken at its word: `force: true` skipped every
// check, and the notification text came straight out of the caller's JSON.
// Now the row is looked up in the database first.
//
// The workout may not have reached the cloud yet - the client notifies as soon
// as the timer starts, and the sync runs on its own schedule - so a missing row
// is not an error. It just means nothing in the payload can be trusted for the
// text: the free-text label is dropped and only a workout type that exists in
// the catalog survives.
async function normalizeClientPayload(
  supabase: ReturnType<typeof createClient>,
  payload: DatabaseWebhookPayload,
  userId: string
): Promise<DatabaseWebhookPayload> {
  const record = payload.record ?? {};
  // started_at may arrive as a number; the column is text.
  const timerStart =
    normalizeText(record.timer_start) ??
    normalizeText(payload.started_at) ??
    new Date().toISOString();
  const stored = await findOwnStoredWorkout(supabase, record, userId);

  const verified: WorkoutRecord = stored
    ? {
        workout_type: stored.workout_type ?? null,
        label: stored.label ?? null,
        // The stored sync_id, not the one the caller sent. They are normally
        // the same, but the dedupe key is built from this and the webhook will
        // build its key from the stored value - so a caller sending a real row
        // id under a wrong sync_id must not get a second key out of it.
        sync_id: normalizeText(stored.sync_id),
        verified_row_id: normalizeText(stored.id),
        verified_source: "database",
      }
    : {
        workout_type: await findKnownWorkoutType(supabase, record.workout_type),
        label: null,
        verified_row_id: null,
        verified_source: "client",
      };

  return {
    ...payload,
    source: "client",
    type: payload.type ?? "CLIENT_WORKOUT_START",
    schema: payload.schema ?? "public",
    table: payload.table ?? "workout_type_instance",
    force: true,
    old_record: null,
    record: {
      ...record,
      ...verified,
      user_id: userId,
      done: false,
      is_active: true,
      is_deleting: false,
      deleted_at: null,
      timer_start: timerStart,
    },
  };
}

// Stops one account from turning the function into a push cannon aimed at its
// own followers. Workout starts only: the table also holds the events other
// things write in the same person's name - a like, a lift sent for
// verification - and counting those refused a workout-start push to somebody
// who had liked a dozen posts in the hour.
async function isOverEventRateLimit(
  supabase: ReturnType<typeof createClient>,
  actorId: string
) {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error } = await supabase
    .from("notification_events")
    .select("id", { count: "exact", head: true })
    .eq("actor_id", actorId)
    .eq("event_type", "workout_started")
    .gte("created_at", since);

  if (error) {
    // Fail open rather than lose a legitimate notification; the cap is a
    // brake on abuse, not an authorisation check.
    console.warn("Rate limit lookup failed:", error);
    return false;
  }

  return (count ?? 0) >= MAX_EVENTS_PER_HOUR;
}

function getEventPayload(payload: DatabaseWebhookPayload): JsonRecord {
  const { actor_expo_push_token: actorExpoPushToken, ...safePayload } = payload;

  if (!actorExpoPushToken) {
    return safePayload as JsonRecord;
  }

  return {
    ...safePayload,
    actor_expo_push_token_present: true,
  } as JsonRecord;
}

// The athlete's "When someone cheers you on" switch: true unless they turned
// it off. Anything but a clear answer is false, so a workout is never pushed
// with reply buttons that cannot work.
async function readCheersSwitch(
  supabase: ReturnType<typeof createClient>,
  athleteId: string
) {
  const { data, error } = await supabase
    .from("notification_preferences")
    .select("cheer_notifications")
    .eq("user_id", athleteId)
    .maybeSingle<{ cheer_notifications: boolean | null }>();

  if (error) {
    console.warn("Cheers switch lookup failed:", error);
    return false;
  }

  return data?.cheer_notifications !== false;
}

// The followers' phones, with the language each one registered its token in
// and when it was last seen. The language column comes with
// 20261220110000_push-token-language.sql. A deploy that runs ahead of that
// migration must not stop every push, so a select refused for that one column
// is asked again without it, and every phone then reads English - as every
// push did before.
async function selectRecipientPushTokens(
  supabase: ReturnType<typeof createClient>,
  recipientIds: string[]
) {
  const withLanguage = await supabase
    .from("push_tokens")
    .select("id, user_id, expo_push_token, language, last_seen_at")
    .in("user_id", recipientIds)
    .eq("enabled", true);

  if (withLanguage.error && isMissingColumnError(withLanguage.error, "language")) {
    console.warn(
      "push_tokens.language is missing; sending in English until 20261220110000_push-token-language.sql has run."
    );

    return await supabase
      .from("push_tokens")
      .select("id, user_id, expo_push_token, last_seen_at")
      .in("user_id", recipientIds)
      .eq("enabled", true);
  }

  return withLanguage;
}

async function sendExpoPushes(tokens: PushTokenRow[], message: JsonRecord) {
  const expoAccessToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  const responses: ExpoPushResponse[] = [];
  const invalidTokenIds: string[] = [];

  for (const tokenBatch of chunkArray(tokens, EXPO_BATCH_SIZE)) {
    const pushMessages = tokenBatch.map((token) => ({
      ...message,
      to: token.expo_push_token,
    }));
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Accept-Encoding": "gzip, deflate",
      "Content-Type": "application/json",
    };

    if (expoAccessToken) {
      headers.Authorization = `Bearer ${expoAccessToken}`;
    }

    const response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(pushMessages),
    });
    const responseBody = (await response.json()) as ExpoPushResponse;

    responses.push(responseBody);

    if (!response.ok || responseBody.errors?.length) {
      throw new Error(
        `Expo push request failed: ${JSON.stringify(responseBody)}`
      );
    }

    invalidTokenIds.push(
      ...getInvalidTokenIds(tokenBatch, getExpoTickets(responseBody))
    );
  }

  return { responses, invalidTokenIds };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = requireEnv("SUPABASE_URL");
  const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const requestAuth = await authenticateRequest(req, supabase);

  if (!requestAuth) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  let payload: DatabaseWebhookPayload;

  try {
    payload = (await req.json()) as DatabaseWebhookPayload;
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  if (requestAuth.kind === "user") {
    payload = await normalizeClientPayload(
      supabase,
      payload,
      requestAuth.userId
    );
  }

  if (!isWorkoutStartedPayload(payload)) {
    return jsonResponse({
      skipped: true,
      reason: "not_workout_start",
    });
  }

  const workout = payload.record;
  const actorId = workout?.user_id;
  const workoutId = workout ? getWorkoutSourceId(workout) : null;
  const eventKey =
    workout && actorId ? getWorkoutEventKey(workout, actorId) : null;

  if (!workout || !actorId || !workoutId || !eventKey) {
    return jsonResponse(
      {
        skipped: true,
        reason: "missing_workout_identity",
      },
      400
    );
  }

  if (await isOverEventRateLimit(supabase, actorId)) {
    return jsonResponse(
      {
        skipped: true,
        reason: "rate_limited",
      },
      429
    );
  }

  const { data: event, error: eventError } = await supabase
    .from("notification_events")
    .insert({
      event_key: eventKey,
      event_type: "workout_started",
      actor_id: actorId,
      source_table: "workout_type_instance",
      source_id: String(workoutId),
      status: "processing",
      payload: getEventPayload(payload),
    })
    .select("id")
    .single<NotificationEventRow>();

  if (eventError) {
    if (eventError.code === "23505") {
      return jsonResponse({
        skipped: true,
        reason: "duplicate_event",
        eventKey,
      });
    }

    throw eventError;
  }

  try {
    const { data: actorProfile, error: profileError } = await supabase
      .from("profiles")
      .select("display_name, username")
      .eq("id", actorId)
      .maybeSingle<JsonRecord>();

    if (profileError) {
      throw profileError;
    }

    const { data: follows, error: followsError } = await supabase
      .from("user_follows")
      .select("follower_id")
      .eq("following_id", actorId);

    if (followsError) {
      throw followsError;
    }

    const recipientIds = [
      ...new Set(
        (follows ?? [])
          .map((follow) => follow.follower_id)
          .filter((recipientId) => recipientId && recipientId !== actorId)
      ),
    ];

    if (!recipientIds.length) {
      await supabase
        .from("notification_events")
        .update({
          status: "skipped",
          recipient_count: 0,
          sent_at: new Date().toISOString(),
        })
        .eq("id", event.id);

      return jsonResponse({
        skipped: true,
        reason: "no_followers",
        eventKey,
      });
    }

    const [
      { data: preferences, error: preferencesError },
      { data: customSources, error: customSourcesError },
    ] = await Promise.all([
      supabase
        .from("notification_preferences")
        .select("user_id, workout_start_mode")
        .in("user_id", recipientIds),
      supabase
        .from("workout_start_notification_sources")
        .select("user_id")
        .in("user_id", recipientIds)
        .eq("source_user_id", actorId),
    ]);

    if (preferencesError) {
      throw preferencesError;
    }

    if (customSourcesError) {
      throw customSourcesError;
    }

    const workoutStartModeByUserId = new Map(
      ((preferences ?? []) as NotificationPreferenceRow[]).map((preference) => [
        preference.user_id,
        preference.workout_start_mode,
      ])
    );
    const customRecipientIds = new Set(
      ((customSources ?? []) as WorkoutStartNotificationSourceRow[]).map(
        (source) => source.user_id
      )
    );
    const filteredRecipientIds = recipientIds.filter((recipientId) => {
      const mode =
        workoutStartModeByUserId.get(recipientId) ??
        WORKOUT_START_NOTIFICATION_MODES.FOLLOWING;

      if (mode === WORKOUT_START_NOTIFICATION_MODES.NONE) {
        return false;
      }

      if (mode === WORKOUT_START_NOTIFICATION_MODES.CUSTOM) {
        return customRecipientIds.has(recipientId);
      }

      return true;
    });

    if (!filteredRecipientIds.length) {
      await supabase
        .from("notification_events")
        .update({
          status: "skipped",
          recipient_count: 0,
          sent_at: new Date().toISOString(),
        })
        .eq("id", event.id);

      return jsonResponse({
        skipped: true,
        reason: "filtered_by_preferences",
        eventKey,
      });
    }

    const actorName = getDisplayName(actorProfile);
    const workoutLabel = getWorkoutLabel(workout);
    // The words, once per language that needs them. The history page draws
    // the same row on the device from data.workoutLabel and data.workoutType
    // (src/Utils/notificationHistory.js), so these are made from exactly
    // those two, and come out the same.
    const textByLanguage = new Map<Language, { title: string; body: string }>();
    const textFor = (language: Language) => {
      if (!textByLanguage.has(language)) {
        textByLanguage.set(
          language,
          workoutStartedText(language, {
            label: workoutLabel,
            type: workout.workout_type ?? null,
            actorName,
          })
        );
      }

      return textByLanguage.get(language)!;
    };
    // Reply buttons only if the athlete can receive the cheers: one decision
    // per workout, because it is their setting. Not knowing - the column is
    // not there yet, the lookup failed - means no buttons.
    const athleteTakesCheers = await readCheersSwitch(supabase, actorId);
    const message = {
      sound: "default",
      priority: "high",
      ttl: 3600,
      channelId: ACTIVITY_CHANNEL_ID,
      ...(athleteTakesCheers ? { categoryId: CHEER_CATEGORY_ID } : {}),
      data: {
        type: "workout_started",
        actorId,
        // The name the push says, for a history row whose reader can no
        // longer see the athlete's profile.
        actorName,
        // The workout's notification event: what a cheer is sent against.
        eventId: event.id,
        // Whether the athlete takes cheers. The inbox row keeps it, so the
        // history page offers its replies only where a cheer would arrive.
        cheers: athleteTakesCheers,
        workoutId: String(workoutId),
        workoutSyncId: workout.sync_id ?? null,
        localWorkoutId: workout.local_workout_type_instance_id ?? null,
        workoutType: workout.workout_type ?? null,
        workoutLabel,
      },
    };

    // The phones are read before the history rows are written, because a
    // row is in its reader's language and that is known from their phones.
    const [
      { data: pushTokens, error: tokensError },
      { data: actorTokens, error: actorTokensError },
    ] = await Promise.all([
      selectRecipientPushTokens(supabase, filteredRecipientIds),
      supabase
        .from("push_tokens")
        .select("id, user_id, expo_push_token")
        .eq("user_id", actorId)
        .eq("enabled", true),
    ]);

    const registeredTokens = (tokensError ? [] : pushTokens ?? []) as PushTokenRow[];
    const recipientLanguages = languageByRecipient(registeredTokens);

    // Written even when the phones could not be read - then in English - so
    // the history keeps the start whatever happens to the push.
    const { error: inboxError } = await supabase
      .from("notification_inbox")
      .upsert(
        filteredRecipientIds.map((recipientId) => {
          const text = textFor(
            recipientLanguages.get(recipientId) ?? DEFAULT_LANGUAGE
          );

          return {
            user_id: recipientId,
            actor_id: actorId,
            event_id: event.id,
            event_type: "workout_started",
            title: text.title,
            body: text.body,
            data: message.data,
          };
        }),
        {
          onConflict: "user_id,event_id",
          ignoreDuplicates: true,
        }
      );

    if (inboxError) {
      throw inboxError;
    }

    if (tokensError) {
      throw tokensError;
    }

    if (actorTokensError) {
      throw actorTokensError;
    }

    const actorPushTokens = new Set(
      ((actorTokens ?? []) as PushTokenRow[])
        .map((token) => token.expo_push_token)
    );
    const directActorPushToken = normalizeText(payload.actor_expo_push_token);

    if (directActorPushToken) {
      actorPushTokens.add(directActorPushToken);
    }

    const addedRecipientTokens = new Set<string>();
    const tokens = registeredTokens.filter((token) => {
      if (
        token.user_id === actorId ||
        actorPushTokens.has(token.expo_push_token) ||
        addedRecipientTokens.has(token.expo_push_token)
      ) {
        return false;
      }

      addedRecipientTokens.add(token.expo_push_token);
      return true;
    });

    if (!tokens.length) {
      await supabase
        .from("notification_events")
        .update({
          status: "sent",
          recipient_count: filteredRecipientIds.length,
          sent_at: new Date().toISOString(),
        })
        .eq("id", event.id);

      return jsonResponse({
        sent: true,
        reason: "no_push_tokens",
        eventKey,
        inboxRecipientCount: filteredRecipientIds.length,
        pushRecipientCount: 0,
      });
    }

    // One send per language, each phone in the language it registered with.
    const responses: ExpoPushResponse[] = [];
    const invalidTokenIds: string[] = [];
    const tokenCountByLanguage: Record<string, number> = {};

    for (const [language, languageTokens] of groupTokensByLanguage(tokens)) {
      const sent = await sendExpoPushes(languageTokens, {
        ...message,
        ...textFor(language),
      });

      responses.push(...sent.responses);
      invalidTokenIds.push(...sent.invalidTokenIds);
      tokenCountByLanguage[language] = languageTokens.length;
    }

    if (invalidTokenIds.length) {
      await supabase
        .from("push_tokens")
        .update({
          enabled: false,
          updated_at: new Date().toISOString(),
        })
        .in("id", invalidTokenIds);
    }

    await supabase
      .from("notification_events")
      .update({
        status: "sent",
        recipient_count: filteredRecipientIds.length,
        expo_response: responses as unknown as JsonRecord,
        sent_at: new Date().toISOString(),
      })
      .eq("id", event.id);

    return jsonResponse({
      sent: true,
      eventKey,
      inboxRecipientCount: filteredRecipientIds.length,
      pushRecipientCount: tokens.length,
      pushRecipientCountByLanguage: tokenCountByLanguage,
      invalidTokenCount: invalidTokenIds.length,
    });
  } catch (error) {
    await supabase
      .from("notification_events")
      .update({
        status: "failed",
        error_message:
          error instanceof Error ? error.message : JSON.stringify(error),
      })
      .eq("id", event.id);

    throw error;
  }
});
