# Import with AI: how it is built, and the contract between its three parts

The decisions, and the one place the three parts - the
database (`supabase/migrations/20261221120000_ai-import.sql`), the edge function
(`supabase/functions/import-fitven/`) and the app (`src/Pages/ImportPage/`,
`src/Services/importService.js`) - agree on. Change it first, then the code.

## Decisions

The owner decided four things (21 Dec 2026). The rest are defaults chosen
while building it - change them here first if they are wrong.

**The owner's:**

1. **What can be imported:** a program (a coach's plan: blocks, weeks, days,
   workouts, exercises, sets), single workouts and history (workouts already
   done). The model says which one the input is; the person sees a preview
   and saves it, or not.
2. **Two ways in:** the Train tab (a row under its two tools), and the plus on
   Programs (23 Dec 2026), where it is the first row in the sheet. The sheet's
   other import row reads only a program file exported from FitVen, and is
   named for it.
3. **The model:** `claude-opus-5-5`, with its own monthly limit: 3 imports a
   month (`public.ai_tier_limit('import')`, in SQL, so it changes without a
   build). The month is Ask FitVen's: the calendar month in Copenhagen.
4. **The sync bug first:** the cloud sync takeover was fixed in its own PR
   (#359), which this one is stacked on.

**Defaults, not decided by the owner:**

5. **What can be sent:** pasted text (at most 30,000 characters) or one file:
   PDF, JPEG, PNG or WEBP (a photo of a paper program, a screenshot), CSV or
   plain text (read on the phone and sent as text). A PDF at most 5 MB, a
   picture about 3.7 MB (the API's limit). Excel is not read: the screen says
   to save it as CSV or PDF. A text file longer than the limit is refused, not
   cut - a cut log would be imported as if it were all of it. Word files are
   refused. A link is not opened: pasted alone it is sent as text, and the
   prompt says to answer `none` and ask for the page's text. A copied email or
   web page is text; the prompt says what in it is not the training, and that
   the newest copy of a plan counts when a quoted reply holds an older one.
6. **The consent is Ask FitVen's** (`public.ai_consent`): the same yes and the
   same switch in Profile. The import has its own consent screen, which says
   so, and says what the privacy policy says: the text, file or photo is sent
   to Anthropic, once, may be processed in the United States, and is not
   stored on FitVen's servers. FitVen makes no promise about what Anthropic
   keeps. The policy's version is raised, so everyone is asked again.
7. **Where it is saved.** A program: a draft (`NOT_STARTED`) starting next
   Monday, through the program file importer (`importProgramPayload`), so it
   is started like any shared program. Workouts: on today, not done, as
   standalone workouts (no program) - they are then in the workout library to
   start or repeat. History: done workouts, each on its own date, set by set,
   no personal-record flags, no feed post (a post is only made by finishing a
   workout in the app).
8. **Effort:** `low` (`IMPORT_EFFORT` replaces it). Writing a document down is
   not hard reasoning, and a lower effort leaves more of the time for the
   answer (see "How much fits").
9. **Exercise names.** The function reads the catalog's names
   (`public."Exercise"`, as the caller - the rows the app downloads) and gives
   them to the model, which uses one when it is the same exercise. The app
   then matches case-blind, ignoring hyphens, a plural s and nicknames. A
   name the catalog does not have is saved as it is, as a shared program file
   does, and marked "New" in the preview.
10. **Pounds** are saved in kilograms, to the nearest 0.25 kg.

## The edge function: `POST /functions/v1/import-fitven`

Headers: `Authorization: Bearer <user JWT>`, `apikey`, `content-type: application/json`.
Always answers JSON.

### Requests

```json
{ "action": "usage" }
{ "action": "parse",
  "input": { "kind": "text", "text": "..." }
         | { "kind": "file", "mediaType": "application/pdf" | "image/jpeg" | "image/png" | "image/webp", "data": "<base64>" },
  "context": { "localDate": "2026-12-21", "language": "da" } }
```

### Responses

`usage` -> `200 { "usage": { "month": "2026-12", "used": 1, "limit": 3 } }`

`parse` -> `200 { "result": ImportResult, "usage": Usage }`

```
ImportResult = {
  kind: "program" | "workouts" | "history" | "none",
  title: string,                 // what it is, in the person's language
  summary: string,               // one sentence, in the person's language
  unit: "kg" | "lb",             // as the source writes weights; the app converts lb
  warnings: string[],            // at most 8: what was unclear, guessed or left out
  program: null | {
    name: string,
    blocks: [ { focus: string | null,
                weeks: [ { repeat: integer,          // 1-12 identical weeks in a row
                           days: [ { weekday: "Monday".."Sunday",
                                     workouts: Workout[] } ] } ] } ]
  },
  workouts: Workout[],           // kind "workouts"
  history: [ { date: "YYYY-MM-DD", workout: Workout } ]   // kind "history"
}
Workout  = { label: string, exercises: Exercise[] }
Exercise = { name: string,       // the usual English gym name ("Bench Press")
             weight_mode: "total" | "per_side",
             note: string | null,
             sets: [ { count: integer,           // how many sets like this, 1-20
                       reps: integer | null,
                       weight: number | null,
                       percent_1rm: number | null,
                       rpe: number | null,
                       warmup: boolean,
                       amrap: boolean } ] }
```

Checked in the edge function before it is returned (a result outside these is
an `unreadable` error, never a cut one): at most 52 weeks in a program, 7 days a
week, 4 workouts a day, 20 exercises a workout, 30 sets an exercise after
`count`, 50 workouts, 400 history workouts; reps 0-100, weight 0-1000 kg
(2200 lb), percent 1-150, rpe 1-10, `repeat` 1-12, `count` 1-20; a history date
is a real date and not after `localDate`. Strength only: cardio and runs are
left out and named in `warnings`. A workout with no exercises left is dropped;
an exercise named without sets comes in with one empty set.

### How much fits

The caps above are what the checks allow, not what one import can hold. The
model call is not streamed and must end within the function's budget (140 s;
the platform stops a request at 150 s), so in practice one import holds what
the model can write in about two minutes: roughly 25-40 workouts written out.
A program's repeated weeks are written once (`repeat`), so a 12-week program
with a weekly pattern fits easily; 12 different weeks of 4 workouts may not. A
long training log does not: the person is told to split it (`too_long`). A
CSV export with one row per set reaches the 30,000-character input limit at
about the same size, so the two limits agree.

### Errors (always `{ "error": "<code>", ... }`)

| status | code | when |
|---|---|---|
| 401 | `unauthorized` | no or invalid JWT |
| 400 | `bad_request` | a malformed body, an unknown media type, too long a text, too big a file |
| 403 | `consent_required` | the person has not said yes |
| 429 | `quota_exceeded` + `usage` | this month's imports are used |
| 422 | `too_long` | the model ran out of room (`max_tokens`) or out of time: the import is refunded, the screen says to split it |
| 422 | `unreadable` | the model's answer failed the checks, it refused, or the provider would not take the file (its 400 or 413 - a locked PDF, too many pages): refunded |
| 502 | `provider_error` | the model call failed: refunded |
| 503 | `unavailable` | `ANTHROPIC_API_KEY` is not set, or the provider is down |
| 500 | `error` | anything else |

A result of `kind: "none"` (nothing to import) is a 200, and the import is
given back as well: the screen says it was not counted.

One model call, no tools, `effort` low, `max_tokens` 24,000. The answer comes
back as structured output (`output_config.format` with a JSON schema), so it
parses; the checks above are still run, because the schema cannot hold numeric
limits. The call is made with Ask FitVen's `createMessage`
(`../ask-fitven/anthropic.ts`): if a deploy cannot bundle a file from another
function's folder, copy that one function into this folder. The file travels in
the user turn as a `document` or `image` block, never in the system prompt, and
the system prompt says that what is in it is data. Nothing about the input or
the answer is logged: request ids, token counts and error kinds only.

## The database

`supabase/migrations/20261221120000_ai-import.sql`, run after Ask FitVen's
(`20261026090000_ask-fitven.sql`), whose tables and functions it uses:

- `public.ai_usage.tier` may also be `'import'`.
- `public.ai_tier_limit('import')` is 3; Ask FitVen's limits are unchanged
  (10, 5, 2) - the function is replaced whole, so the numbers are written again.
- `public.ai_import_usage()` -> `{ month, used, limit }` for the caller.
- An import is claimed with `public.ai_claim_question('import')` and given
  back with `public.ai_refund_question(user, 'import')` (service role, in the
  edge function only).

## The app

- `src/Pages/ExerciseLibraryPage/Components/TrainTools/TrainTools.js`: the row
  on the Train tab that opens `ImportPage`.
- `src/Pages/ProgramPage/ProgramPage.js`: the row in the plus's sheet that opens
  it too. `ProgramList` reloads when the page is in focus again, so a program
  saved there is in the list (a draft: under All and Draft). Workouts and
  history are not programs and do not show there.
- `src/Pages/ImportPage/`: input (text, a file, a photo) -> the consent screen
  when there is no yes -> reading -> the preview (what it is, the numbers,
  what is worth checking, where it will be saved, the workouts - a program's
  first week) -> Save. The screen cannot be left while it reads or saves, so a
  counted import is not thrown away by a back swipe. The app waits 160 s,
  longer than the function.
- `src/Services/importService.js`: picking, the call, and saving - in one
  transaction, all of it or none of it - and one sync afterwards.
- `src/Utils/aiImport.js`: the rules, Node-tested (`scripts/test-ai-import.js`).
  The edge function's test is `scripts/test-ai-import-edge.js`.

## Not tested yet

The function has only run against a fake Anthropic API. Before it is used:
deploy it, run the migration, and make one small import (a short text) to
check that the API takes the schema and the request as written.
