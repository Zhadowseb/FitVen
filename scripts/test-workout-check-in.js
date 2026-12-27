// "Are you still training?" for a workout left running. What must hold:
// - nothing is asked before the clock has run six hours; a clock stopped
//   before them is left alone, one stopped past them is asked about too;
// - the half hour counts from when the question is shown, not from the six
//   hours, so a workout is never ended without having been asked;
// - "No", or no answer in half an hour, ends it with its clock as it was the
//   last time the app was open - never later than the question was due;
// - opening the app to find the question is not being seen;
// - "Yes" asks again six hours on;
// - the end posts nothing and drops a rest counted for hours, for every kind
//   of workout, and the dialog is mounted over every screen.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const {
  CHECK_IN_AFTER_SECONDS,
  CHECK_IN_ANSWER_SECONDS,
  checkInDueAt,
  checkInEndClock,
  checkInHours,
  checkInLength,
  checkInRecordFor,
  checkInStatus,
  checkInWords,
  markCheckInAnswered,
  markCheckInPrompted,
  markCheckInSeen,
} = loadAppModule("src/Utils/workoutCheckIn.js");

const HOUR = 3600;
const MINUTE = 60;
const START = 1_800_000_000;

assert.strictEqual(CHECK_IN_AFTER_SECONDS, 6 * HOUR);
assert.strictEqual(CHECK_IN_ANSWER_SECONDS, 30 * MINUTE);

// A workout started at START whose clock has run without a pause.
const running = (extra = {}) => ({
  workout_id: 7,
  workout_type: "Resistance",
  original_start_time: START,
  timer_start: START,
  elapsed_time: 0,
  ...extra,
});

/* ------------------------------------------------------------ the record -- */

{
  const workout = running();
  const fresh = checkInRecordFor(null, workout);

  assert.deepStrictEqual(fresh, {
    workoutId: 7,
    startedAt: START,
    lastSeenClock: null,
    askAtClock: CHECK_IN_AFTER_SECONDS,
    promptedAt: null,
  });

  const kept = checkInRecordFor({ ...fresh, lastSeenClock: 900 }, workout);
  assert.strictEqual(kept.lastSeenClock, 900, "this workout's record is kept");

  assert.strictEqual(
    checkInRecordFor({ ...fresh, lastSeenClock: 900 }, running({ workout_id: 8 })).lastSeenClock,
    null,
    "another workout's record is not"
  );
  assert.strictEqual(
    checkInRecordFor({ ...fresh, lastSeenClock: 900 }, running({ original_start_time: START + 60 })).lastSeenClock,
    null,
    "nor the record of an earlier workout with the same id on another account"
  );
  assert.strictEqual(
    checkInRecordFor({ ...fresh, lastSeenClock: 900 }, running({ original_start_time: START * 1000 })).lastSeenClock,
    900,
    "a start still stored in milliseconds is the same start"
  );
}

/* --------------------------------------------------------- when to ask -- */

{
  const workout = running();
  const record = checkInRecordFor(null, workout);

  assert.deepStrictEqual(
    checkInStatus({ workout, record, nowSeconds: START + 6 * HOUR - 60 }),
    { status: "none", askInSeconds: 60 }
  );
  assert.deepStrictEqual(checkInStatus({ workout, record, nowSeconds: START + 6 * HOUR }), {
    status: "ask",
    endsInSeconds: 30 * MINUTE,
  });

  // Banked time counts: three hours before a pause, three after.
  const resumed = running({ timer_start: START + 5 * HOUR, elapsed_time: 3 * HOUR });
  assert.strictEqual(checkInStatus({ workout: resumed, record, nowSeconds: START + 8 * HOUR }).status, "ask");
  assert.strictEqual(checkInStatus({ workout: resumed, record, nowSeconds: START + 7 * HOUR }).status, "none");

  // A clock stopped before the six hours is left alone, however long ago it
  // started, and needs no reminder.
  const pausedEarly = running({ timer_start: null, elapsed_time: 2 * HOUR });
  assert.deepStrictEqual(checkInStatus({ workout: pausedEarly, record, nowSeconds: START + 20 * HOUR }), {
    status: "none",
    askInSeconds: null,
  });

  // A clock stopped past them is asked about all the same: nobody has to have
  // stopped it (a walk reopened comes back paused with the night banked).
  const pausedLate = running({ timer_start: null, elapsed_time: 9 * HOUR });
  assert.strictEqual(checkInStatus({ workout: pausedLate, record, nowSeconds: START + 20 * HOUR }).status, "ask");

  assert.strictEqual(checkInStatus({ workout: running({ done: 1 }), record, nowSeconds: START + 9 * HOUR }).status, "none");
  assert.strictEqual(checkInStatus({ workout: null, record, nowSeconds: START }).status, "none");
}

/* ----------------------------------------- left running, opened next day -- */

{
  const workout = running();
  let record = checkInRecordFor(null, workout);

  // Seen at 1:30 into it, then the app is closed and forgotten.
  record = markCheckInSeen(record, { workout, nowSeconds: START + 90 * MINUTE });
  assert.strictEqual(record.lastSeenClock, 90 * MINUTE);

  // Opened again 20 hours in: asked - never ended unasked.
  const opened = START + 20 * HOUR;
  assert.strictEqual(checkInStatus({ workout, record, nowSeconds: opened }).status, "ask");

  // Opening the app to find the question is not being seen.
  assert.strictEqual(markCheckInSeen(record, { workout, nowSeconds: opened }), record);

  record = markCheckInPrompted(record, { nowSeconds: opened });
  assert.strictEqual(record.promptedAt, opened);
  assert.strictEqual(markCheckInPrompted(record, { nowSeconds: opened + 600 }).promptedAt, opened, "the half hour starts once");

  assert.deepStrictEqual(checkInStatus({ workout, record, nowSeconds: opened + 29 * MINUTE }), {
    status: "ask",
    endsInSeconds: MINUTE,
  });
  assert.deepStrictEqual(checkInStatus({ workout, record, nowSeconds: opened + 30 * MINUTE }), {
    status: "end",
    endClock: 90 * MINUTE,
  });

  // "No" at once: the same time.
  assert.strictEqual(checkInEndClock(record, 20 * HOUR), 90 * MINUTE);
}

/* --------------------- a walk reopened: its clock banked to now, stopped -- */

{
  let record = checkInRecordFor(null, running({ workout_type: "Walk" }));

  record = markCheckInSeen(record, { workout: running({ workout_type: "Walk" }), nowSeconds: START + 90 * MINUTE });

  // Opened 20 hours in: the walk screen banks the night and stops the clock
  // before anything is asked.
  const opened = START + 20 * HOUR;
  const banked = running({ workout_type: "Walk", timer_start: null, elapsed_time: 20 * HOUR });

  assert.strictEqual(markCheckInSeen(record, { workout: banked, nowSeconds: opened }), record, "not seen at 20 hours");
  assert.strictEqual(checkInStatus({ workout: banked, record, nowSeconds: opened }).status, "ask");

  record = markCheckInPrompted(record, { nowSeconds: opened });
  assert.deepStrictEqual(checkInStatus({ workout: banked, record, nowSeconds: opened + 30 * MINUTE }), {
    status: "end",
    endClock: 90 * MINUTE,
  });
  assert.strictEqual(checkInEndClock(record, 20 * HOUR), 90 * MINUTE, "No at once: the same");
}

{
  const service = read("src/Services/workoutCheckInService.js");

  assert.ok(
    /async function findWorkout[\s\S]*getCheckInWorkout\(db, stored\.workoutId\)/.test(service),
    "with nothing in progress, the workout asked about is looked up by its id"
  );
  assert.ok(
    /answer\(stillTraining\)[\s\S]*findWorkout\(now\)/.test(service),
    "an answer finds a stopped workout too"
  );
  assert.ok(!/markCheckInAnswered[\s\S]{0,40}isWorkoutClockRunning/.test(service), "a stopped clock is no yes");
}

/* ------------------------------------------------------ the end's clock -- */

{
  assert.strictEqual(
    checkInEndClock({ lastSeenClock: null, askAtClock: 6 * HOUR }, 9 * HOUR),
    6 * HOUR,
    "never seen - started on an older version - is the moment the question was due"
  );
  assert.strictEqual(
    checkInEndClock({ lastSeenClock: 8 * HOUR, askAtClock: 6 * HOUR }, 9 * HOUR),
    6 * HOUR,
    "never later than the question was due"
  );
  assert.strictEqual(checkInEndClock({ lastSeenClock: 2 * HOUR, askAtClock: 6 * HOUR }, HOUR), HOUR, "never past the clock");
}

/* ------------------------------------------- the app open at six hours -- */

{
  const workout = running();
  let record = checkInRecordFor(null, workout);

  // Seen every half minute while the app is in front, up to the question.
  for (let at = START; at < START + 6 * HOUR; at += 30) {
    record = markCheckInSeen(record, { workout, nowSeconds: at });
  }

  assert.strictEqual(record.lastSeenClock, 6 * HOUR - 30);

  record = markCheckInSeen(record, { workout, nowSeconds: START + 6 * HOUR + 30 });
  assert.strictEqual(record.lastSeenClock, 6 * HOUR - 30, "not past the question");

  record = markCheckInPrompted(record, { nowSeconds: START + 6 * HOUR + 30 });
  assert.deepStrictEqual(checkInStatus({ workout, record, nowSeconds: START + 6 * HOUR + 30 + 30 * MINUTE }), {
    status: "end",
    endClock: 6 * HOUR - 30,
  });
}

/* ------------------------------------------------ "Yes, still training" -- */

{
  const workout = running();
  let record = markCheckInPrompted(checkInRecordFor(null, workout), { nowSeconds: START + 6 * HOUR });

  record = markCheckInAnswered(record, { workout, nowSeconds: START + 6 * HOUR + 120 });

  assert.strictEqual(record.promptedAt, null);
  assert.strictEqual(record.lastSeenClock, 6 * HOUR + 120);
  assert.strictEqual(record.askAtClock, 12 * HOUR + 120, "asked again six hours on");
  assert.strictEqual(checkInStatus({ workout, record, nowSeconds: START + 11 * HOUR }).status, "none");
  assert.strictEqual(checkInStatus({ workout, record, nowSeconds: START + 12 * HOUR + 120 }).status, "ask");
}

/* ----------------------------------------------------------- the reminder -- */

{
  const workout = running();
  const record = checkInRecordFor(null, workout);

  assert.strictEqual(checkInDueAt({ workout, record, nowSeconds: START + 2 * HOUR }), START + 6 * HOUR);
  assert.strictEqual(
    checkInDueAt({ workout: running({ timer_start: null, elapsed_time: HOUR }), record, nowSeconds: START + 2 * HOUR }),
    null,
    "no reminder for a paused clock"
  );
  assert.strictEqual(checkInDueAt({ workout, record, nowSeconds: START + 7 * HOUR }), null, "none once it is due");
}

/* ---------------------------------------------------- the end, each kind -- */

{
  const service = read("src/Services/workoutCheckInService.js");
  const end = service.slice(
    service.indexOf("export async function endForgottenWorkout"),
    service.indexOf("function createController")
  );

  assert.ok(end.includes("createPost: false"), "nobody pressed finish: nothing is posted");
  assert.ok(!/createPost:\s*true/.test(end));
  assert.ok(end.includes("cancelRestCountUp"), "a rest counted for hours is dropped, not written");
  assert.ok(end.includes("treadmillService.endForgottenWorkout"), "the treadmill ends its own way");
  assert.ok(end.includes("finishWalk({ upToSeconds"), "the walk stops its clock at the last time seen");

  const treadmill = read("src/Services/treadmillService.js");
  const forgotten = treadmill.slice(
    treadmill.indexOf("export async function endForgottenWorkout"),
    treadmill.indexOf("export async function restartWorkout")
  );

  assert.ok(forgotten.includes("createPost: false"));
  assert.ok(!forgotten.includes("completeRunSet"), "the step that was going is not given the forgotten hours");

  const walk = read("src/Services/walkTrackerService.js");
  assert.ok(walk.includes("export async function finishWalk({ upToSeconds = null } = {})"));
}

/* --------------------------------------------------------- the app around -- */

{
  const app = read("App.js");

  assert.ok(app.includes("<WorkoutCheckIn />"), "the dialog is mounted over every screen");
  assert.ok(
    app.includes("notificationService.WORKOUT_CHECK_IN_NOTIFICATION_KIND"),
    "the reminder opens the app where it was, not the notification history"
  );

  const dialog = read("src/Resources/Components/WorkoutCheckIn/WorkoutCheckIn.js");
  assert.ok(dialog.includes("dismissOnBackdropPress={false}"), "a tap beside the dialog is no answer");

  for (const language of ["da", "de", "en", "es", "fr", "nb", "sv"]) {
    const locale = read(`src/Localization/locales/${language}/workout.js`);

    for (const key of ["channelName", "title", "notificationBody", "message", "stillTraining", "end", "ended"]) {
      assert.ok(new RegExp(`checkIn: \\{[\\s\\S]*?${key}:`).test(locale), `${language}: workout.checkIn.${key}`);
    }
  }
}

/* -------------------------------------------- the hours and time it says -- */

{
  // Asked at six hours, answered yes, asked again at twelve: the question and
  // the reminder say how long it has run, not always six.
  const first = checkInRecordFor(null, running());
  assert.strictEqual(checkInHours(first.askAtClock), 6);

  const again = markCheckInAnswered(first, { workout: running(), nowSeconds: START + 6 * HOUR + 20 * MINUTE });
  assert.strictEqual(checkInHours(again.askAtClock), 12);
  assert.strictEqual(checkInHours(10 * HOUR + 59 * MINUTE), 10, "opened only after ten hours");

  assert.deepStrictEqual(checkInLength(1 * HOUR + 12 * MINUTE + 40), { hours: 1, minutes: 12 });
  assert.deepStrictEqual(checkInLength(45 * MINUTE), { hours: 0, minutes: 45 });
  assert.deepStrictEqual(checkInLength(null), { hours: 0, minutes: 0 });

  for (const language of ["da", "de", "en", "es", "fr", "nb", "sv"]) {
    const { checkIn } = loadAppModule(`src/Localization/locales/${language}/workout.js`).default;

    assert.ok(checkIn.message.includes("{hours}") && checkIn.message.includes("{time}"), `${language}: the question`);
    assert.ok(checkIn.notificationBody.includes("{hours}"), `${language}: the reminder`);
    assert.doesNotMatch(checkIn.message + checkIn.notificationBody, /\d/, `${language}: no fixed number of hours`);
  }

  // Updated the app with a workout already past the limit: nothing noted when
  // it was last open, and nothing is noted now that the question is due. Then
  // the words must not say "as it was when you last had the app open".
  const old = running();
  const opened = START + 9 * HOUR;
  let unseen = markCheckInSeen(checkInRecordFor(null, old), { workout: old, nowSeconds: opened });
  unseen = markCheckInPrompted(unseen, { nowSeconds: opened });

  const words = checkInWords(unseen, 9 * HOUR);
  assert.deepStrictEqual(words, {
    messageKey: "messageNotSeen",
    endedKey: "endedNotSeen",
    limit: 6,
    endClock: 6 * HOUR,
  });
  assert.deepStrictEqual(
    checkInStatus({ workout: old, record: unseen, nowSeconds: opened + 30 * MINUTE }),
    { status: "end", endClock: words.endClock },
    "the time the words say is the one it ends with"
  );
  assert.strictEqual(checkInWords({ ...unseen, lastSeenClock: 90 * MINUTE }, 9 * HOUR).messageKey, "message");
  assert.strictEqual(checkInWords({ ...unseen, lastSeenClock: 0 }, 9 * HOUR).endedKey, "ended", "seen at 0 is seen");

  // Why the time is what it is comes last, so two lines would cut it off.
  assert.match(
    read("src/Resources/Components/WorkoutCheckIn/WorkoutCheckIn.js"),
    /maxLines: 0/,
    "the message after is shown in full"
  );

  const i18n = loadAppModule("src/Localization/i18n.js");

  for (const language of ["da", "de", "en", "es", "fr", "nb", "sv"]) {
    const { checkIn } = loadAppModule(`src/Localization/locales/${language}/workout.js`).default;

    for (const [key, values] of [["messageNotSeen", { hours: 9, limit: 6 }], ["endedNotSeen", { limit: 6 }]]) {
      const text = i18n.translate(`workout.checkIn.${key}`, values, language);

      assert.doesNotMatch(checkIn[key], /\d/, `${language}: ${key} has no fixed number of hours`);
      assert.ok(!checkIn[key].includes("{time}") && checkIn[key].includes("{limit}"), `${language}: ${key}: the limit`);
      assert.ok(text.includes("FitVen") && text.includes("6") && !text.includes("{"), `${language}: ${key} is filled in`);
    }
  }

  const service = read("src/Services/workoutCheckInService.js");
  assert.ok(service.includes("hours: checkInHours(getWorkoutClockSeconds(workout, now))"), "the question gets its hours");
  assert.ok(service.includes("hours: checkInHours(record.askAtClock)"), "the reminder gets its hours");

  // "No" and no answer end with the same time, which is what the words say.
  assert.match(service, /await end\(workout, record, checkInEndClock\(/, "no: the time the app was last open");
}

console.log("Workout check-in: OK");
