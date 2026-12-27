# AGENTS.md

## Scope

This file applies to `src/Sync`.

## What Actually Runs

Only what `App.js` mounts. Everything here is a headless React component that
does its work in an effect, so a file in this folder that is not in the list
below never executes — no matter how complete it looks.

| Component | Mounted | What it pushes |
|---|---|---|
| `WorkoutTypeCatalogSync` | yes | the workout type catalog, cloud to local |
| `ExerciseLibrarySync` | yes | the shared exercise catalog, cloud to local; then your own custom exercises both ways (`exerciseService.syncCustomExercisesWithCloud`) |
| `SetSync` | yes | **the whole strength hierarchy**, parent first: program, block, week, day, workout type instance, exercise instance, set |
| `WorkoutTypeInstanceSync` | yes | workout-level fields |
| `PushNotificationRegistrationSync` | yes | the device's push token |
| `WorkoutMusicSync` | yes | what is playing during a live workout, to `workout_music`, every 30 s while sharing is on |
| `GymMatchSync` | yes | the centre match and the leaderboard lifts a finished workout could not complete, retried on launch and on return to the foreground |
| `AppOpenSync` | yes | when the app was last opened, on which platform and in which version, to your own `profile_private` - at most once an hour, and only once the privacy policy this build carries has been accepted |
| `DailyStepsSync` | yes | the one number a day keeps: the phone's sources (health app, motion history) are read into `Daily_Steps` for the last few days, then it meets `public.daily_steps` - the days a new phone has not seen come back, what this phone has goes up. At most every five minutes, and the upload waits for the privacy policy this build carries to have been accepted |
| `LiveWorkoutSync` | yes | nothing to the cloud: the running strength workout to the lock screen (iOS Live Activity, Android notification) through `liveWorkoutService`, and the taps on the card's buttons back into the workout |

`syncQueue.js` is not a component. It is the entry point the others go
through, and it serialises everything onto a single promise chain. Four do
not use it - `WorkoutMusicSync`, which polls a music provider,
`PushNotificationRegistrationSync`, `AppOpenSync` and `DailyStepsSync` - because they reconcile
nothing local and only write cloud rows of their own, so there is no
parent-first order for them to break. `LiveWorkoutSync` does not either: it
writes nothing to the cloud, and the set it ticks off from the lock screen goes
through `weightliftingService.updateStrengthSetDone` like a tap on the workout
screen, which queues its own upload.

Logging in does not ask about notifications. The phone's question is
`askForNotificationsOnce` in `notificationService`: at the first follow, when a
strength workout is running (`liveWorkoutService`), and from
`PushNotificationRegistrationSync` only for somebody who already follows people.
Never await it in something a person is doing.

## Rules

- Before changing sync behaviour, check the table above. If the component you
  are looking at is not in it, the code you are about to change does not run.
- There is deliberately no per-level component for program, block, week, day or
  exercise instance. `SetSync` pushes that whole hierarchy in one pass through
  `programService.pushDirtyStrengthHierarchyWithCloud`, in parent-first order.
  Five per-level components used to exist unmounted and were removed in 0.21.8;
  do not reintroduce them.
- Never call a sync function directly. Go through `syncXInBackground(db)` or
  `enqueueSync()`. Parallel sync calls break the parent-before-child ordering.
- If you add a component here, mount it in `App.js` and add a row to the table
  in the same change. `npm test` fails if the two disagree.
