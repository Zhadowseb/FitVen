# Where Things Live

A lookup table, so you open the right file instead of searching for it. Read it
after the root `AGENTS.md` and before you grep. Rules and layering live in the
`AGENTS.md` files; this file only says *where*.

`npm test` (`scripts/check-agent-docs.js`) fails when a path under `src/`,
`docs/`, `scripts/`, `supabase/`, `assets/` or `plugins/` named here does not
exist, or when a `function()` named here appears in no source file. Paths
outside those folders (`modules/`, `targets/`, `data/`) are not checked. There are no line numbers on purpose - they rot. To jump into a big
file, grep for the function (`grep -n "function name" <file>`) and read a slice
with offset and limit. Do not read a 3,000-line file from the top.

## Skip Unless The Task Is About Them

- `.claude/worktrees/` - other agents' checkouts. Full copies of this repo, so
  every search finds every file six times. Never search or edit there. Git
  ignores the folder but the Glob tool does not, so an unscoped Glob returns
  every copy: always pass a `path` (for example `src/`) to Glob and Grep.
- `data/` - gym catalog data, ~30 MB. Not app code.
- `docs/*.html`, `docs/PERFORMANCE-AUDIT-2026-08-31.md`,
  `docs/STRUKTUR-AUDIT-2026-09-05.md`, `docs/TESTPLAN-2026-09-04.md`,
  `docs/tastatur-gennemgang.md` - point-in-time reviews. History, not rules.
- `docs/*.sql`, `docs/muscle_group_assignment_rows.csv` - exports.
- `android/`, `dist/`, `node_modules/` - generated.
- `CHANGELOG.md` - read only the top: `sed -n '1,60p' CHANGELOG.md`.

## One Feature, Its Files

A feature is usually one service, one repository and one page folder, named
alike. The service and repository share function names on purpose (see the
aliasing rule in the root guide).

| Feature | Services it calls | Repository | Screens / UI |
|---|---|---|---|
| Programs, mesocycles, weeks, days | `src/Services/programService.js` (+ `src/Services/programTransferService.js` for share/import) | `src/Repository/programRepository.js` | `src/Pages/ProgramPage/`, `src/Pages/ProgramOverviewPage/`, `src/Pages/ProgramSettingsPage/`, `src/Pages/MicrocyclePage/` |
| Sickness periods | `src/Services/programService.js` | `src/Repository/programRepository.js` | `src/Pages/SicknessPage/` |
| Browse programs | none directly (see `src/Pages/ProgramsBrowsePage/`) | - | `src/Pages/ProgramsBrowsePage/` |
| Workout page shell (timer, finish, post) | `src/Services/workoutService.js`, `src/Services/weightliftingService.js`, `src/Services/runningService.js` | `src/Repository/workoutRepository.js` | `src/Pages/WorkoutPage/WorkoutPage.js`, `src/Resources/Components/StartWorkoutSheet.js` |
| Strength workout (exercises, sets) | `src/Services/weightliftingService.js`, `src/Services/workoutService.js` | `src/Repository/weightliftingRepository.js` | `src/Pages/WorkoutPage/WorkoutTypes/Resistance/` |
| Running (GPS, Bluetooth heart rate) | `src/Services/runningService.js`, `src/Services/locationService.js`, `src/Services/heartRateService.js`, `src/Services/workoutService.js` | `src/Repository/runningRepository.js`, `src/Repository/locationRepository.js` | `src/Pages/WorkoutPage/WorkoutTypes/Run/` |
| Walking (GPS also with the screen off, steps, auto pause) | `src/Services/walkTrackerService.js` (the walk being tracked, outside the screen), `src/Services/walkService.js`, `src/Services/locationService.js`, `src/Services/walkLocationTask.js` (the location task, imported by `App.js`), `src/Services/stepCounterService.js`; the rules are in `src/Utils/walkTracking.js` | `src/Repository/runningRepository.js` (one `Run` segment), `src/Repository/locationRepository.js` | `src/Pages/WorkoutPage/WorkoutTypes/Walk/` |
| Walk post in Feed (offer after Finish, payload, route trimming, card) | `src/Services/walkPostService.js`, `src/Services/socialPostService.js` (the Walk branch of `createWorkoutSummaryPostForCompletedWorkout`, `getWalkPostShareRoute`), `src/Services/workoutService.js` (`shareRoute` through the post and its retry); the rules are in `src/Utils/walkPost.js` | `social_post` (`workout_type` `Walk`) | `src/Pages/WorkoutPage/WorkoutTypes/Walk/Walk.js` (the offer), `src/Pages/FeedPage/Components/WorkoutSummaryCard/WalkSummaryBody.js`, `src/Pages/SocialPostSettingsPage/` (the route default) |
| Treadmill post in Feed (offer on the finish screen, payload, card) | `src/Services/treadmillPostService.js` (reads the steps from `Run` and the workout's clock), `src/Services/socialPostService.js` (the Treadmill branch of `createWorkoutSummaryPostForCompletedWorkout` and `buildLocalWorkoutSummaryPost`), `src/Services/workoutService.js` (`postWorkoutSummaryInBackground`); the rules are in `src/Utils/treadmillPost.js` | `social_post` (`workout_type` `Treadmill`) | `src/Pages/WorkoutPage/WorkoutTypes/Treadmill/TreadmillDone.js` (the offer), `src/Pages/FeedPage/Components/WorkoutSummaryCard/TreadmillSummaryBody.js` |
| Daily steps (Home card, Steps page, Statistics section) | `src/Services/stepsService.js` (a day from the kept number, the walks and the strength workouts), `src/Services/dailyStepsService.js` (sources into `Daily_Steps`, and the cloud), `src/Services/healthStepsService.js` (Apple Health / Health Connect), `src/Services/stepCounterService.js` (the iPhone's motion history), `src/Services/stepSensorService.js` + `modules/step-sensor` (Android's own step sensor, counted while the app is closed), `src/Services/watchWalkService.js` + `healthWorkoutsService.js` (walks started on a watch, read from Health Connect; `src/Utils/watchWalks.js`, `src/Repository/healthWalkRepository.js`, `src/Pages/StepsPage/WatchWalksCard.js`); `src/Sync/DailyStepsSync.js`; the rules are in `src/Utils/stepZones.js`, `src/Utils/dailySteps.js` and `src/Utils/dailyStepLog.js` (which source wins), `src/Utils/stepSensor.js` (readings into steps for each day) | `src/Repository/stepsRepository.js` (`Daily_Steps`, `Sensor_Steps`), `src/Repository/runningRepository.js` (`getWalkTotalsByDay`), `src/Repository/workoutRepository.js` (`getFinishedWorkoutsOfTypesBetween`) | `src/Pages/StepsPage/`, `src/Pages/HomePage/Components/StepsCard/`, `src/Pages/StatisticsPage/Components/DailyStepsCard/`, `src/Resources/Components/StepZoneBar.js`, `StepsBarChart.js` |
| Knowledge (articles under Explore, "Read the science") | `src/Services/knowledgeService.js` (which articles were opened); the rules are in `src/Utils/knowledge.js` | - | `src/Pages/KnowledgePage/`, `src/Pages/KnowledgeArticlePage/`, `src/Pages/ExplorePage/Components/KnowledgeCard.js`, `src/Resources/Components/ScienceLink.js`; the articles are bundled in `src/Resources/Knowledge/` |
| Ask FitVen (the AI chat about your own training; the contract with the cloud half is `docs/ASK-FITVEN.md`) | `src/Services/askService.js` (the function, consent, the chat kept on the phone, applying a suggestion and Undo through `weightliftingService` / `programService.getNextPlannedWorkoutByLabel`); the rules are in `src/Utils/askTiers.js` (which model), `src/Utils/askRequest.js` (what is sent), `src/Utils/askResponse.js` (what comes back, errors), `src/Utils/askSuggestion.js`, `src/Utils/askConversation.js`, `src/Utils/askPrompts.js` | `src/Repository/programRepository.js` (`getPlannedStrengthWorkoutsFrom`) | `src/Pages/AskPage/`, `src/Pages/HomePage/Components/AskBar/`, `src/Pages/ProfilePage/Components/AskFitvenSwitch.js`, `src/Resources/Components/Sparkline.js` (the line) |
| Workout library, calendar, week view | `src/Services/programService.js` | `src/Repository/programRepository.js` | `src/Pages/WorkoutLibraryPage/`, `src/Pages/WorkoutCalendarPage/`, `src/Pages/WeekPage/` |
| Workout types settings | `src/Services/socialService.js` | - | `src/Pages/WorkoutTypesSettingsPage/` |
| Exercise library | `src/Services/programService.js`, `src/Services/weightliftingService.js`, `src/Services/trainService.js`, `src/Services/splitService.js` | `src/Repository/weightliftingRepository.js`, `src/Repository/trainRepository.js` | `src/Pages/ExerciseLibraryPage/`, `src/Pages/ExerciseCatalogPage/` |
| Custom and shared exercises | `src/Services/exerciseService.js` | `src/Repository/customExerciseRepository.js` | `src/Pages/CustomExercisesPage/`, `src/Pages/MyExercisePage/` |
| Personal records | `src/Services/weightliftingService.js`, `src/Services/statisticsService.js` | `src/Repository/weightliftingRepository.js` | `src/Pages/PersonalRecordsPage/`, `src/Pages/RecordsExercisePage/` |
| Statistics | `src/Services/statisticsService.js`, `src/Services/weightliftingService.js` | - | `src/Pages/StatisticsPage/`, `src/Pages/StatisticsDetailPage/` |
| Train tab, splits | `src/Services/trainService.js`, `src/Services/splitService.js` | `src/Repository/trainRepository.js` | `src/Utils/trainLibrary.js`, `src/Utils/splitCard.js` |
| Home (Ask, training now, friends, Explore, the split fan) | `src/Services/workoutService.js`, `src/Services/splitService.js`, `src/Services/socialService.js` (`getCirclePreview`), `src/Services/cheerService.js` (`getCheerableWorkouts`), `src/Services/homeExploreService.js`, `src/Services/programService.js`, `src/Services/weightliftingService.js` (`getWorkoutMuscleSummaries`); the rules are in `src/Utils/homeSections.js` | - | `src/Pages/HomePage/` |
| Home: the new one or the old one | `src/Services/homeChoiceService.js`; the rules, and the one line to change at launch, are in `src/Utils/homeChoice.js` | - | `src/Pages/HomePage/HomeSwitch.js` (what `App.js` mounts), `src/Pages/HomePage/WidgetHome.js` (new), `src/Pages/HomePage/OldHome.js` |
| First start (new accounts only; off until the new Home is out) | `src/Services/firstStartService.js`; the rules are in `src/Utils/firstStart.js`, the account's mark in `supabase/migrations/20261229090000_first-start.sql` | - | `src/Pages/FirstStartPage/`, mounted by `App.js` in place of the navigation |
| Home widgets (the contract is `docs/HOME-WIDGETS.md`) | `src/Services/homeLayoutService.js`, `src/Services/homeTipsService.js`; the rules are in `src/Utils/homeWidgets.js` (the cards), `src/Utils/homeLayout.js` (what is kept), `src/Utils/homeStartLayouts.js` (what Home starts with), `src/Utils/homeBoard.js` (places and snapping), `src/Utils/homeEdits.js` (add, remove, undo, resize), `src/Utils/homeCards.js` (what a card is given, and which are away or hide), `src/Utils/homeCardTexts.js` (what the start and days cards say), `src/Utils/homeTraining.js` (Training now: its height, the minutes and the cheer), `src/Utils/runningWorkout.js` (the workout in progress, for the start card), `src/Utils/homeTips.js` (which tip shows), `src/Utils/homeEditing.js` (the numbers of editing), `src/Utils/calmTap.js` | - | `src/Pages/HomePage/WidgetHome.js`, `src/Pages/HomePage/useHomeData.js`, `src/Pages/HomePage/useHomeEditing.js`, `src/Pages/HomePage/Widgets/` (dragging a card is `Editing/useCardDrag.js`), `src/Pages/HomePage/HomePreview.js` (the picture in the first start), `src/Contexts/RunningWorkoutContext.js` |
| Home's small cards (My record, Estimated 1RM, Weeks in a row, Workouts in all, Followers; what a card gets is in `docs/HOME-WIDGETS.md`) | `src/Services/smallCardsService.js`; the numbers' rules are in `src/Utils/smallCardNumbers.js`, what a screen reader says in `src/Utils/smallCardLabel.js` | - | `src/Pages/HomePage/Widgets/SmallCards/` (`parts.js` and `looks/` describe a card, `SmallCard.js` draws it), `src/Pages/HomePage/Widgets/CardSettings/` (the gear, the sheet and the exercise list; `src/Utils/exerciseChoices.js`) |
| Feed and posts | `src/Services/socialPostService.js`, `src/Services/socialService.js`, `src/Services/ownWorkoutPostService.js` | - | `src/Pages/FeedPage/`, `src/Pages/CenterPostsPage/`, `src/Pages/WorkoutPostsPage/`, `src/Pages/UserPostsPage/`, `src/Pages/SocialPostSettingsPage/`, `src/Pages/ExerciseSocialPostSettingsPage/` |
| Friends, social | `src/Services/socialService.js` | - | `src/Pages/SocialPage/`, `src/Pages/SocialUserListPage/` |
| Profiles | `src/Services/socialService.js`, `src/Services/publicProfileService.js`, `src/Services/authService.js` | - | `src/Pages/ProfilePage/`, `src/Pages/EditProfilePage/`, `src/Pages/PublicProfilePage/` |
| Explore, gyms, leaderboards | `src/Services/gymService.js`, `src/Services/categoryLeaderboardService.js`, `src/Services/exerciseService.js` | - | `src/Pages/ExplorePage/`, `src/Pages/ExploreSearchPage/`, `src/Pages/GymsPage/`, `src/Pages/GymLeaderboardPage/`, `src/Pages/GymExerciseLeaderboardPage/`, `src/Pages/CategoryLeaderboardPage/`, `src/Pages/NationalExerciseLeaderboardPage/` |
| Login, register | `src/Services/authService.js` | - | `src/Pages/LoginPage/`, `src/Pages/RegisterPage/` |
| Notifications | `src/Services/notificationService.js`, `src/Services/liveWorkoutService.js` | - | `src/Pages/NotificationSettingsPage/`, `src/Pages/NotificationHistoryPage/` |
| Music | `src/Services/musicService.js` | - | `src/Pages/MusicSettingsPage/` |
| Lock-screen workout card | `src/Services/liveWorkoutService.js` | - | `src/Utils/liveWorkout.js`, `modules/live-workout/`, `targets/` |
| Dev dashboard, admin | `src/Services/adminService.js` | - | `src/Pages/DevDashboardPage/` |
| Static pages | none | - | `src/Pages/PrivacyPolicyPage/`, `src/Pages/TermsOfUsePage/`, `src/Pages/OneRepMaxCalculatorPage/`, `src/Pages/ExerciseMapPage/` |

Shared UI is in `src/Resources/` (`Components/`, `ThemedComponents/`,
`GlobalStyling/`, `Icons/`, `BodyMap/`). Translations are in
`src/Localization/`. Small pure helpers are in `src/Utils/`, named for what
they compute; most have a test in `scripts/`, named `test-<thing>.js`.

## Cloud Sync

Sync is a separate stack from the services above. Read `src/Services/AGENTS.md`
and `src/Sync/AGENTS.md` first.

- Per-table upload/download: `src/Services/cloudSync/` - one file per table
  (`programSync.js`, `mesocycleSync.js`, `microcycleSync.js`, `daySync.js`,
  `workoutTypeInstanceSync.js`, `exerciseInstanceSync.js`, `setSync.js`).
  The field lists are in `src/Services/cloudSync/cloudSyncFields.js`.
- What triggers sync: `src/Services/syncScheduler.js` and the components in
  `src/Sync/` that `App.js` mounts.
- Cloud schema and functions: `supabase/`.
- The local schema, in two places that must agree: `src/Database/schema/` and
  `src/Database/db.js`.

## The Big Files, By Section

These four files are too large to read whole. Each is ordered by topic; jump to
the topic you need.

### `src/Services/weightliftingService.js` (~5,100 lines)

Top to bottom:
1. Exercise catalog and custom exercises: `getExerciseStorage()`,
   `createCustomExercise()`
2. Personal records and history: `getPersonalRecordExerciseSummaries()`,
   `getExerciseHistoryTable()`, `getHeaviestLift()`
3. Exercise library, recents, favourites: `getExerciseLibraryEntries()`,
   `syncExerciseLibraryFromCloud()`, `setExerciseFavourite()`,
   `syncExerciseFavouritesWithCloud()`
4. Estimated sets and program muscle load: `createEstimatedSet()`,
   `getProgramWeeklyMuscleLoad()`
5. Column preferences sync: `syncExerciseColumnPreferencesWithCloud()`
6. Cloud download of strength data: `syncStrengthWorkoutDataFromCloud()`,
   `hydrateStrengthWorkoutDataForWorkout()`
7. Workout exercises (add, reorder, delete, note, columns):
   `addExerciseToWorkout()`, `reorderWorkoutExercises()`, `deleteExercise()`,
   `updateExerciseNote()`
8. Weight mode switch and undo: `switchExerciseWeightMode()`,
   `undoExerciseWeightModeSwitch()`
9. Sets (done, type, field, weight, delete): `updateStrengthSetDone()`,
   `addSetToExercise()`, `updateSetField()`, `updateSetWeights()`,
   `deleteSet()`, `saveExerciseSets()`
10. Restart and live progress: `restartStrengthWorkout()`,
    `getLiveWorkoutProgress()`

### `src/Repository/weightliftingRepository.js` (~3,000 lines)

1. Catalog and read queries for PRs and history: `getExerciseCatalogEntryByName()`,
   `getCompletedStrengthSetsForPersonalRecords()`, `getPreviousExerciseSession()`
2. Column preferences, favourites, estimated sets, RM progressions:
   `upsertExerciseColumnPreference()`, `upsertExerciseFavourite()`,
   `insertRmWeightProgression()`
3. Exercise rows: queries, create, cloud create/update, sync marks, queued
   deletes: `getExercisesByWorkout()`, `createExercise()`,
   `createExerciseFromCloud()`, `queueExerciseInstanceDeleteSync()`
4. Set rows: same shape: `createSet()`, `createSetFromCloud()`,
   `markSetForUpload()`, `queueSetDeleteSync()`
5. Derived fields and done-state roll-up: `refreshExerciseDerivedFieldsFromSets()`,
   `updateWorkoutDoneFromExercises()`
6. Set edits and personal-record flags: `updateSetField()`, `updateSetType()`,
   `updateSetPersonalRecord()`
7. Statistics and retry helpers: `getCompletedStrengthWorkoutsWithExercises()`,
   `markUnsyncedStrengthDataForRetry()`

### `src/Services/programService.js` (~2,700 lines)

1. Focus options and pickers: `getFocusPickerItems()`
2. Program lifecycle: `createProgram()`, `startProgram()`,
   `completeExpiredPrograms()`, `deleteProgram()`
3. Home and today snapshots: `getTodayProgramSnapshot()`,
   `getActiveProgramCard()`, `getTodayActivitySummary()`
4. Workout library and calendar: `getWorkoutLibrary()`, `getUsualWorkouts()`,
   `getWorkoutCalendarWorkouts()`, `getNextUnfinishedCalendarWorkout()`
5. Mesocycles: `createMesocycle()`, `addWeekToMesocycle()`, `deleteMesocycle()`
6. Microcycles (weeks): `copyMicrocycleWorkouts()`, `deleteMicrocycle()`,
   `getMicrocycleDayDetails()`
7. Sickness: `markDaySick()`, `createSicknessPeriod()`, `deleteSicknessPeriod()`
8. Creating and copying workouts: `createQuickWorkout()`, `repeatWorkoutToday()`,
   `copyWorkoutToDate()`, `deleteWorkout()`
9. Metadata getters: `getProgramMetadata()`

### `src/Repository/programRepository.js` (~3,500 lines)

Grouped by table, each group with the same shape (read, create, update-from-cloud,
mark-synced, cloud identity, queued deletes):
1. Programs: `getProgramsForCloudSync()`, `createProgramFromCloud()`,
   `queueProgramDeleteSync()`
2. Mesocycles: `getMesocyclesForCloudSync()`, `createMesocycleFromCloud()`
3. Microcycles: `getMicrocyclesForCloudSync()`, `createMicrocycleFromCloud()`
4. Program queries (overview, status, days, workouts between dates):
   `getProgramsOverview()`, `getWorkoutsBetweenDates()`, `getWorkoutLibrary()`
5. Cascading deletes by program, mesocycle and microcycle:
   `deleteWorkoutsByProgram()`, `deleteProgramById()`, `deleteMesocycleById()`
6. Days: `getDaysForCloudSync()`, `createDayFromCloud()`, `updateDaySick()`
7. Sickness periods: `createSicknessPeriod()`, `extendSicknessPeriod()`
8. Workouts: `getWorkoutsForCloudSync()`, `createWorkoutFromCloud()`,
   `createWorkout()`, `copyWorkoutIntoDay()`

Also big, but with their own structure: `src/Pages/WorkoutPage/WorkoutTypes/Run/Run.js`
(see `src/AGENTS.md`, "Surprising Placements"), `src/Database/db.js` (migrations
in order; see `src/Database/AGENTS.md`).

## Keeping This True

Add a row when you add a feature; move a `function()` if you move it. If a name
stops existing, `npm test` says which one.
