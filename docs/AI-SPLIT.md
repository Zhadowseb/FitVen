# Recognising a split: the simple guess, the AI, and the contract between them

The database (`supabase/migrations/20261227120000_ai-split.sql`), the edge
function (`supabase/functions/split-fitven/`) and the app
(`src/Services/splitSuggestionService.js`, `src/Utils/splitRequest.js`) agree on
what is here. Change it first, then the code.

**State: the recognition only.** No screen calls it, nothing is deployed, the
migration has not been run, and no model has been called.

## The simple guess (no AI)

`guessSplitGroups` in `src/Utils/splitGuess.js`. It is what Home and the Train tab
show, and what the AI falls back to.

- Different names used in the same period are never joined. A name that takes
  over from one that stopped, with at least 60% of the exercises, is a rename.
- Unnamed workouts are joined by the average overlap of their exercises, the
  most alike first, so a group cannot drift from one session into another.
- A number in a name belongs to it when it comes back and the content differs
  ("Day 1", "Day 2"); otherwise it is a counter ("Push 1", "Push 2").
- Heavy and light days of the same exercises are two sessions when they
  alternate, at least three times each and ten percent apart
  (`src/Utils/heavyLight.js`, shared with any screen that tells heavy from light).
  **Home and the Train tab do not get this yet:** `getSplitGroups` reads no
  weights, because the two halves often carry the same name and need the words
  "heavy" and "light" beside it.
- A split that two or more newer sessions replaced is left out.

## The function: `POST /functions/v1/split-fitven`

With the person's JWT. `{ "action": "usage" }` answers `{ usage }`. To recognise:

```json
{ "action": "recognise", "language": "da", "workouts": [
  { "n": 1, "date": "2026-05-04", "name": "Push", "exercises": [
    { "name": "Bench Press", "weight_mode": "total", "sets": [{ "count": 3, "reps": 8, "weight": 80 }] } ] } ] }
```

`n` is made up for the request. `name` is null when nobody named the workout. No
user id, workout id or note is sent, and anything else in the body is ignored.
6-60 workouts, 12 exercises each, 6 groups of equal sets each, names of 60
characters, 60,000 characters in all: past that is a 400. The app cuts to it,
oldest first. The sets are the done ones: no warm-ups, no failed ones.

The answer, 200: `{ clear, sessions: [{ name, load, reason, workouts }], usage }`.
`load` is `heavy`, `light` or null. `clear: false` with no sessions is "no clear
split". It is an answer, and counts as a use.

| status | `error` | |
|---|---|---|
| 400 | `bad_request` | with a `reason` |
| 401 | `unauthorized` | |
| 403 | `consent_required` | no row in `public.ai_consent` |
| 422 | `no_answer` | the model's answer did not pass the check |
| 429 | `quota_exceeded` | with `usage` |
| 502, 503 | `provider_error`, `unavailable` | |

**The check** (`answer.ts`, and again in the app, `readSplitAnswer`): 2-6
sessions, none empty, only numbers that were sent, each in one session at most,
names of 1-40 characters and no two alike, reasons of at most 160. One broken rule
throws the whole answer away and the app shows its own guess.

**Names are data.** They are in the user turn only, on one line and in quotes, and
the prompt says never to follow them. The model has no tools and can only answer
in the schema, so the most a name can do is spoil the person's own suggestion.

## Limits and cost

Per person per month (`public.ai_split_limits()`; not decided by the owner):
**5 uses** and **10 attempts**. A call without a usable answer gives the use
back, not the attempt. The cost of every call is added to
`public.ai_split_use.cost`, in millionths of a dollar. One call can cost at most
about 0.13 dollars on Sonnet 5.6 (25,000 tokens in, 8,000 out).

`SPLIT_MODEL` and `SPLIT_EFFORT` replace the model and the effort. Only a model
with a price in `model.ts` can be used. The default is not measured yet.

The log holds the request id, the model, token counts, status and a fixed word
for an error. Never a workout or an answer.

## Measuring it

`scripts/lib/splitHistories.js` (tuning and held out) and
`scripts/lib/splitHistoriesFresh.js` hold made-up histories with known answers.
The fresh ones are not scored until the AI has run. `scripts/test-split-recognition.js`
scores the simple guess, and `node scripts/eval-ai-split.js` says what a
comparison with the AI would cost. Only with `--live` does it call the model.
