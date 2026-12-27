// Made-up histories for comparing the AI with the simple guess, written after
// the guess was finished (scripts/eval-ai-split.js).
//
// DO NOT SCORE THESE BEFORE THE AI HAS RUN, and never tune the guess or the
// prompt to them: they are the one honest measure left. The tests only check
// that they are well formed. They are meant to look less like the generator's
// own plans: an order that shifts, exercises swapped for a similar one,
// sessions left half done, and habits splitHistories.js does not have.
const { build, ex, extras, light, session } = require("./splitHistories");

const TWO = [1, 4];
const THREE = [0, 2, 5];
const FOUR = [0, 1, 3, 5];
const none = () => null;
const swap = (name, base, swaps) => ex(name, base, { swaps });
const lifts = (names, base = 30) => names.map((name) => ex(name, base));

const UPPER = [
  swap("Bench Press", 82.5, ["Dumbbell Bench Press", "Machine Chest Press"]),
  swap("Barbell Row", 70, ["Dumbbell Row", "Chest Supported Row"]),
  swap("Overhead Press", 45, ["Dumbbell Shoulder Press"]),
  swap("Lat Pulldown", 60, ["Pull-Up"]),
];
const LOWER = [swap("Squat", 105, ["Hack Squat", "Leg Press"]), swap("Romanian Deadlift", 85, ["Deadlift"]), swap("Leg Curl", 40, ["Seated Leg Curl"]), ex("Calf Raise", 60)];
const firm = (list) => list.map((entry) => ({ ...entry, swaps: [] }));
const PUSH = [ex("Bench Press", 80), ex("Dumbbell Shoulder Press", 24, { mode: "per_side" }), ex("Cable Fly", 15), ...extras([["Lateral Raise", 10], ["Triceps Pushdown", 30]])];
const PULL = [ex("Pull-Up", 0), ex("Seated Row", 65), ex("Hammer Curl", 14, { mode: "per_side" }), ...extras([["Face Pull", 20], ["Shrug", 70]])];
const LEGS = [ex("Squat", 110), ex("Leg Press", 180), ex("Leg Curl", 40), ...extras([["Calf Raise", 60], ["Hip Thrust", 90]])];
const WITH = {
  "Bench Press": ["Dumbbell Row", "Dip"], Squat: ["Leg Curl", "Leg Press"],
  "Overhead Press": ["Pull-Up", "Lateral Raise"], Deadlift: ["Back Extension", "Lunge"],
};

// The last exercises of some workouts were never done.
const halfDone = (workout, { index }) =>
  index % 4 === 2 ? { ...workout, exercises: workout.exercises.slice(0, 2) } : workout;
const volumeBlock = (workout, { week }) =>
  week < 4 ? workout : {
    ...workout,
    exercises: workout.exercises.map((entry) => ({
      ...entry, sets: entry.sets.map((set) => ({ count: 4, reps: set.reps + 5, weight: Math.round((set.weight * 0.75) / 2.5) * 2.5 })),
    })),
  };

const histories = () => [71, 72].flatMap((seed) => [
  build("ppl in a new order every week", {
    sessions: [session("push", null, PUSH), session("pull", null, PULL), session("legs", null, LEGS)], days: THREE, seed,
    plan: (i, week) => [["push", "pull", "legs"], ["legs", "push", "pull"], ["pull", "push", "legs"], ["push", "legs", "pull"]][(week * 3 + seed) % 4][i % 3],
  }),
  build("upper/lower, everything swapped for something similar", { sessions: [session("upper", null, UPPER), session("lower", null, LOWER)], plan: ["upper", "lower"], days: FOUR, seed }),
  build("upper/lower, some left half done", { sessions: [session("upper", null, firm(UPPER)), session("lower", null, firm(LOWER))], plan: ["upper", "lower"], days: FOUR, seed, edit: halfDone }),
  build("squat heavy, light, medium, the rest the same", {
    sessions: [["heavy", 1, 4], ["light", 0.7, 10], ["medium", 0.85, 7]].map(([key, factor, reps]) =>
      session(key, null, [light(ex("Squat", 130, { grow: 0.005 }), factor, reps), ex("Bench Press", 80), ex("Barbell Row", 70)])),
    plan: ["heavy", "light", "medium"], days: THREE, seed,
  }),
  build("a strength and a volume day of upper and of lower", {
    sessions: [
      session("us", null, [...firm(UPPER).map((entry) => ({ ...entry, reps: 5 })), ex("Weighted Dip", 20)]),
      session("ls", null, [...firm(LOWER).slice(0, 3).map((entry) => ({ ...entry, reps: 5 })), ex("Front Squat", 80)]),
      session("uv", null, [...firm(UPPER).map((entry) => light(entry, 0.72)), ex("Lateral Raise", 10)]),
      session("lv", null, [...firm(LOWER).slice(0, 3).map((entry) => light(entry, 0.72)), ex("Leg Extension", 45)]),
    ], plan: ["us", "ls", "uv", "lv"], days: FOUR, seed,
  }),
  build("the same warm-up routine every day", {
    sessions: [["Bench Press", 90], ["Squat", 120], ["Overhead Press", 55], ["Deadlift", 150]].map(([name, base]) =>
      session(name, null, [...lifts(["Band Pull-Apart", "Back Extension", "Plank"], 0), ex(name, base, { reps: 5, sets: 5 }), ...extras([[`Paused ${name}`, base * 0.7]])])),
    plan: ["Bench Press", "Squat", "Overhead Press", "Deadlift"], days: FOUR, seed,
  }),
  build("always chest on Monday, anything after that", {
    sessions: [
      session("chest", null, lifts(["Bench Press", "Incline Bench Press", "Cable Fly"], 60)),
      session("any", null, [], { pick: (next) => lifts(["Squat", "Leg Press", "Barbell Row", "Pull-Up", "Hammer Curl", "Lateral Raise", "Shrug", "Hip Thrust", "Lunge", "Face Pull", "Deadlift", "Dip"]).sort(() => next() - 0.5).slice(0, 4) }),
    ], plan: ["chest", "any", "any"], days: THREE, seed, truth: none,
  }),
  build("four lifts in a four week wave", {
    sessions: [["Bench Press", 100], ["Squat", 140], ["Overhead Press", 60], ["Deadlift", 170]].map(([name, base]) => session(name, null, [ex(name, base, { reps: 5 }), ...lifts(WITH[name])])),
    plan: ["Bench Press", "Squat", "Overhead Press", "Deadlift"], days: FOUR, seed, adjust: ({ week }) => [0.7, 0.8, 0.9, 0.55][week % 4],
  }),
  build("one session under two languages at once", {
    sessions: [session("push", (n) => (n % 3 === 0 ? "Skub" : "Push"), PUSH), session("pull", (n) => (n % 3 === 1 ? "Træk" : "Pull"), PULL), session("legs", (n) => (n % 2 ? "Ben" : "Legs"), LEGS)],
    plan: ["push", "pull", "legs"], days: FOUR, seed,
  }),
  build("names with typing errors", {
    sessions: [session("push", (n) => ["Push", "push day", "Puhs", "PUSH!"][n % 4], PUSH), session("pull", (n) => ["Pull", "pull day", "Pul"][n % 3], PULL), session("legs", (n) => ["Legs", "leg day", "Lges"][n % 3], LEGS)],
    plan: ["push", "pull", "legs"], days: FOUR, seed,
  }),
  build("named now and then", {
    sessions: [session("cb", (n) => (n % 2 ? "Chest and back" : null), lifts(["Bench Press", "Barbell Row", "Incline Bench Press", "Pull-Up"], 65)), session("sa", (n) => (n % 3 ? null : "Arms"), lifts(["Overhead Press", "Lateral Raise", "Skullcrusher", "Hammer Curl"], 25)), session("legs", null, LEGS)],
    plan: ["cb", "sa", "legs"], days: FOUR, seed,
  }),
  build("full body, only the bench goes up and down", {
    sessions: ["heavy", "light"].map((key) => session(key, "Fullbody", [key === "light" ? light(ex("Bench Press", 95), 0.78, 10) : ex("Bench Press", 95, { reps: 4 }), ex("Squat", 100), ex("Seated Row", 65), ...extras([["Hammer Curl", 14], ["Calf Raise", 60]])])),
    plan: ["heavy", "light"], days: TWO, seed,
  }),
  build("A and B share half", {
    sessions: [session("a", null, lifts(["Squat", "Bench Press", "Barbell Row", "Dip", "Hammer Curl", "Plank"], 50)), session("b", null, lifts(["Squat", "Bench Press", "Barbell Row", "Deadlift", "Pull-Up", "Lateral Raise"], 50))],
    plan: ["a", "b"], days: THREE, seed,
  }),
  build("a break, then lighter for a while", { sessions: [session("upper", null, firm(UPPER)), session("lower", null, firm(LOWER))], plan: ["upper", "lower"], days: FOUR, seed, skip: [3, 4], adjust: ({ week }) => (week === 5 ? 0.8 : week === 6 ? 0.9 : 1) }),
  build("upper/lower and an arm day on Saturdays", {
    sessions: [session("upper", null, firm(UPPER)), session("lower", null, firm(LOWER)), session("arms", null, lifts(["Skullcrusher", "Hammer Curl", "Cable Curl"], 20))],
    plan: ["upper", "lower", "arms"], days: THREE, seed,
  }),
  build("a strength block, then a volume block", { sessions: [session("upper", null, firm(UPPER)), session("lower", null, firm(LOWER))], plan: ["upper", "lower"], days: FOUR, seed, edit: volumeBlock }),
]);

module.exports = { histories };
