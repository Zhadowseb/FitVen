// Compares the AI with the simple guess on the made-up histories: how often the
// number of sessions is right, and the share of workouts in the right one.
//
//   node scripts/eval-ai-split.js                what it would send and cost. Calls nothing.
//   node scripts/eval-ai-split.js --live         calls the model. COSTS MONEY.
//
//   --models claude-haiku-5-5:medium,claude-sonnet-5-6:low    model:effort, one run each
//   --sets tuning,heldOut,fresh     --limit 3 (per set)     --max-usd 2 (stops there)
//   --out <file>    every answer as JSON, to a file outside the repository
//
// The key comes from ANTHROPIC_API_KEY, or a token from ANTHROPIC_AUTH_TOKEN,
// in the terminal it is run in; it is never printed, and no .env is read. Only
// the histories in scripts/lib/ are sent, which are nobody's.
//
// Sent, checked and priced by the edge function's own files, so what is
// measured is what would run.
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const loadAppModule = require("./lib/loadAppModule");
const baseline = require("./lib/splitGuessBaseline");
const { tuning, heldOut, score, total } = require("./lib/splitHistories");
const { histories: fresh } = require("./lib/splitHistoriesFresh");

const { guessSplitGroups } = loadAppModule("src/Utils/splitGuess.js");
const { buildSplitRequest } = loadAppModule("src/Utils/splitRequest.js");
const load = (file) => import(pathToFileURL(path.join(__dirname, "../supabase/functions/split-fitven", file)).href);
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);

  return at > 0 ? process.argv[at + 1] : fallback;
};
const live = process.argv.includes("--live");
const percent = (value) => `${Math.round(value * 100)}%`;
const dollars = (millionths) => `$${(millionths / 1e6).toFixed(3)}`;

(async () => {
  const [request, answer, model] = await Promise.all(["request.ts", "answer.ts", "model.ts"].map(load));
  const runs = option("models", "claude-haiku-5-5:medium,claude-sonnet-5-6:low,claude-sonnet-5-6:medium").split(",").map((run) => {
    const [name, effort = model.DEFAULT_EFFORT] = run.split(":");

    if (!model.PRICES[name] || !model.EFFORTS.includes(effort)) throw new Error(`Unknown run: ${run}`);

    return { name, effort };
  });
  const limit = Number(option("limit", "1000"));
  const maxCost = Number(option("max-usd", "2")) * 1e6;
  const sets = Object.entries({ tuning, heldOut, fresh }).filter(([name]) => option("sets", "tuning,heldOut,fresh").split(",").includes(name));
  const cases = sets.flatMap(([set, make]) => make().slice(0, limit).map((history) => ({ set, history, built: buildSplitRequest(history.workouts) })));
  const requestFor = (entry, run) => model.buildRequest({ model: run.name, effort: run.effort, language: "en", workouts: request.parseSplit(entry.built.body).workouts });
  const asked = cases.filter((entry) => entry.built);

  if (!live) {
    // Counted roughly, at 2.5 characters a token: only the provider can count them.
    const sizes = asked.map((entry) => JSON.stringify(requestFor(entry, runs[0])).length / 2.5);
    const input = sizes.reduce((sum, size) => sum + size, 0);

    console.log(`${asked.length} histories, ${asked.length * runs.length} calls. Nothing was sent; --live sends.`);
    console.log(`About ${Math.round(input / asked.length)} tokens in per call (largest ${Math.round(Math.max(...sizes))}).`);
    for (const run of runs) {
      const cost = (output) => dollars(model.costOf(run.name, input, output * asked.length));

      console.log(`${run.name} ${run.effort}: ${cost(1500)} at 1,500 tokens out per call, ${cost(4000)} at 4,000, never over ${cost(model.MAX_OUTPUT_TOKENS)}`);
    }

    return;
  }

  const key = process.env.ANTHROPIC_API_KEY?.trim();
  const token = process.env.ANTHROPIC_AUTH_TOKEN?.trim();

  if (!key && !token) throw new Error("Set ANTHROPIC_API_KEY (or ANTHROPIC_AUTH_TOKEN) in this terminal first.");

  const fetchFn = (url, init) => {
    const { "x-api-key": _key, ...headers } = init.headers;

    return fetch(url, { ...init, headers: key ? init.headers : { ...headers, authorization: `Bearer ${token}` } });
  };
  const results = [];
  let spent = 0;

  measuring: for (const run of runs) {
    for (const entry of cases) {
      const { set, history } = entry;
      const result = { run: `${run.name} ${run.effort}`, set, id: history.id, groups: [], problem: null, inputTokens: 0, outputTokens: 0, ms: 0 };

      if (entry.built) {
        // The most the next call can cost must fit, not only what has been spent.
        if (spent + model.costOf(run.name, 30_000, model.MAX_OUTPUT_TOKENS) > maxCost) {
          console.log(`STOPPED EARLY: the next call could pass --max-usd. Below is only what was measured.`);
          break measuring;
        }

        const start = Date.now();

        try {
          const reply = await model.askForSplit({ fetchFn, apiKey: key ?? "token", timeoutMs: 90_000 }, requestFor(entry, run));
          const checked = reply.problem ? { ok: false, reason: reply.problem } : answer.checkAnswer(reply.raw, [...entry.built.idByNumber.keys()]);

          Object.assign(result, { inputTokens: reply.inputTokens, outputTokens: reply.outputTokens, problem: checked.ok ? null : checked.reason });
          result.groups = checked.ok
            ? checked.answer.sessions.map((session) => session.workouts.map((n) => entry.built.idByNumber.get(n)))
            : guessSplitGroups(history.workouts, { now: history.now }).map((group) => group.workoutIds);
        } catch (error) {
          result.problem = error.kind ?? "error";

          // A refused key or an empty account: every other call fails as well.
          if (["http_401", "http_403", "http_400", "http_404"].includes(result.problem)) throw new Error(`The provider said ${result.problem}. Spent ${dollars(spent)}.`);

          result.groups = guessSplitGroups(history.workouts, { now: history.now }).map((group) => group.workoutIds);
        }

        result.ms = Date.now() - start;
        spent += model.costOf(run.name, result.inputTokens, result.outputTokens);
      }

      results.push({ ...result, ...score(history, result.groups) });
      if (option("out")) fs.writeFileSync(option("out"), JSON.stringify(results, null, 1));
    }
  }

  const line = (label, scores) => {
    const sum = total(scores);

    return `${label.padEnd(34)} right number ${sum.countRight}/${sum.histories}, right session ${percent(sum.share)}`;
  };

  for (const [set] of sets) {
    const mine = cases.filter((entry) => entry.set === set).map((entry) => entry.history);
    const read = (guess) => mine.map((history) => score(history, guess(history.workouts, { now: history.now }).map((group) => group.workoutIds)));

    console.log(`\n${set}`);
    console.log(line("today's guess", read(baseline.guessSplitGroups)));
    console.log(line("new simple guess", read(guessSplitGroups)));
    for (const run of runs) console.log(line(`${run.name} ${run.effort}`, results.filter((result) => result.set === set && result.run === `${run.name} ${run.effort}`)));
  }

  console.log("");
  for (const run of runs) {
    const paid = results.filter((result) => result.run === `${run.name} ${run.effort}` && result.ms > 0);
    const mean = (field) => paid.reduce((sum, result) => sum + result[field], 0) / paid.length;

    console.log(
      `${run.name} ${run.effort}: ${paid.length} calls, ${Math.round(mean("inputTokens"))} tokens in and ${Math.round(mean("outputTokens"))} out per call, ` +
        `${dollars(model.costOf(run.name, mean("inputTokens"), mean("outputTokens")))} per call, ${(mean("ms") / 1000).toFixed(1)} s, ` +
        `${paid.filter((result) => result.problem).length} answers thrown away`
    );
  }
  for (const result of results.filter((entry) => !entry.countRight || entry.problem)) console.log(`  ${result.run} | ${result.set} | ${result.id} | ${result.groups.length} sessions, ${percent(result.share)} ${result.problem ?? ""}`);
  console.log(`Spent ${dollars(spent)}.`);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
