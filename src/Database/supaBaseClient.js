import { Platform } from "react-native";
import "react-native-url-polyfill/auto";
import "expo-sqlite/localStorage/install";
import { createClient, processLock } from '@supabase/supabase-js';

import {
  forgetLegacyPlaintextSession,
  secureSessionStorage,
} from "./secureSessionStorage";

import { watchConnection } from "../Utils/connectionEvents";
import { isRequestHeld } from "../Utils/cloudHold";
import { fetchWithTimeout } from "../Utils/fetchTimeout";
import {
  isValidUsernameBase,
  normalizeUsernameBaseInput,
} from "../Utils/socialUsername";

const supabaseUrl = 'https://tgfeedchhogerswntuvy.supabase.co';
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRnZmVlZGNoaG9nZXJzd250dXZ5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzODAwMjcsImV4cCI6MjA4OTk1NjAyN30.yKXLdHRx64c_TqY9dmZPFjG2tYRlOx_t4QDrlBc9WfQ';

// web/confirmed/index.html, served from the project's own domain. Kept in step
// with that page by npm test, the same way the password reset address is.
const EMAIL_CONFIRMED_REDIRECT = "https://fitven.dk/confirmed/";

const NETWORK_RETRYABLE_MESSAGES = [
  "Network request failed",
  "Failed to fetch",
  "NetworkError",
];

const delay = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

function isRetryableNetworkError(error) {
  const message = String(error?.message ?? error ?? "");

  return NETWORK_RETRYABLE_MESSAGES.some((candidate) =>
    message.includes(candidate)
  );
}

async function retryingFetch(input, init) {
  // Never in a store build; see Utils/cloudHold.js.
  if (isRequestHeld(input)) {
    throw new Error("Network request failed");
  }

  let latestError = null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await fetchWithTimeout(fetch, input, init);
    } catch (error) {
      latestError = error;

      // A request that timed out is tried once more, not twice: each try is
      // thirty seconds.
      const lastAttempt = error?.name === "TimeoutError" ? 1 : 2;

      if (!isRetryableNetworkError(error) || attempt >= lastAttempt) {
        throw error;
      }

      await delay(400 * (attempt + 1));
    }
  }

  throw latestError;
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: {
    fetch: watchConnection(retryingFetch),
  },
  auth: {
    ...(Platform.OS !== "web"
      ? { storage: secureSessionStorage }
      : { storage: globalThis.localStorage }),
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    lock: processLock,
  },
});

// Once, at startup. Moving the session behind the keystore achieves nothing
// while the readable copy the old version wrote is still sitting next to it.
// Native only: on web the session lives in localStorage under the same key, and
// AsyncStorage is localStorage, so this would delete the live session.
if (Platform.OS !== "web") {
  void forgetLegacyPlaintextSession();
}

export async function registerWithEmail({ email, password, usernameBase }) {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedUsernameBase = normalizeUsernameBaseInput(usernameBase);

  if (!isValidUsernameBase(normalizedUsernameBase)) {
    throw new Error(
      "Username must be 3-20 characters and use only lowercase letters, numbers or underscores."
    );
  }

  const { data, error } = await supabase.auth.signUp({
    email: normalizedEmail,
    password,
    options: {
      // Named here rather than left to the project's Site URL. That field sat
      // pointing at the old netlify.app address for a while after the pages
      // moved to fitven.dk, so every confirmation link landed on "Site not
      // found" - and somebody who has just confirmed an address and is shown a
      // 404 concludes that signing up failed. It had not: Supabase spends the
      // token and confirms the account before it redirects anywhere.
      //
      // Supabase still has to allow this address under Authentication -> URL
      // Configuration -> Redirect URLs, or it refuses it and falls back to the
      // Site URL, which is the failure this line exists to stop.
      emailRedirectTo: EMAIL_CONFIRMED_REDIRECT,
      data: {
        username_base: normalizedUsernameBase,
        username: normalizedUsernameBase,
        display_name: normalizedUsernameBase,
      },
    },
  });

  if (error) {
    throw error;
  }

  return data;
}

export async function loginWithEmail({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();

  const { data, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });

  if (error) {
    throw error;
  }

  return data;
}

export async function logout() {
  const { error } = await supabase.auth.signOut();

  if (error) {
    throw error;
  }

  // The music module keeps the track, the tokens and the settings cache in
  // module and secure-store state, none of which signing out touches. Loaded
  // on demand: this file is imported by everything, and musicService pulls in
  // the native auth modules.
  try {
    const { forgetSignedInUser } = require("../Services/musicService");

    await forgetSignedInUser();
  } catch (moduleError) {
    console.warn("Could not clear the music session:", moduleError);
  }
}

/* ------------------------------------------------ the signed-in user's id -- */

// Kept here because it is asked for on a path that runs once a second while
// somebody is training, to look up which columns they want visible.
//
// It used to be `auth.getUser()`, which is not a local read: auth-js sends
// GET /auth/v1/user and takes a process lock on the way. That is roughly 3,600
// HTTP calls per hour of training, on a code path that is otherwise entirely
// offline, competing with the token refresh for the same lock - and the fetch
// wrapper above retries each one up to three times on a bad connection.
//
// getSession() reads the stored session instead. It does not revalidate the
// token with the server, which is fine for this: the id decides which local
// preference rows to read, and everything that actually matters is enforced by
// row-level security on the server anyway.
let cachedUserId = null;
let hasCachedUserId = false;

// One subscription for the life of the process. INITIAL_SESSION fires on
// startup, so this warms itself; SIGNED_IN and SIGNED_OUT keep it honest.
supabase.auth.onAuthStateChange((_event, session) => {
  cachedUserId = session?.user?.id ?? null;
  hasCachedUserId = true;
});

/**
 * The signed-in user's id, or null. Local, and after the first call it does not
 * touch storage either.
 */
export async function getCurrentUserId() {
  if (hasCachedUserId) {
    return cachedUserId;
  }

  const { data, error } = await supabase.auth.getSession();

  if (error) {
    throw error;
  }

  // Not marked as cached: the subscription above is what makes it authoritative,
  // and it may not have fired yet.
  return data.session?.user?.id ?? null;
}
