# Import with AI: how it is built, and the contract between its three parts

The decisions, and the one place the three parts - the
database (`supabase/migrations/20261221120000_ai-import.sql`), the edge function
(`supabase/functions/import-fitven/`) and the app (`src/Pages/ImportPage/`,
`src/Services/importService.js`) - agree on. Change it first, then the code.

## Decisions

The owner decided these (21-23 Dec 2026). The rest are defaults chosen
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
3. **The model:** Claude Sonnet 5.6, `claude-sonnet-5-6` (23 Dec 2026; it was
   Opus 5.5).
   **Two limits, per person per calendar month** (Ask FitVen's month, in
   Copenhagen), both kept by the database:
   - **3 imports**, of any kind (`public.ai_tier_limit('import')`).
   - **20 kr** of what they cost FitVen (`public.ai_import_money()`). See "The
     cap in kroner".
   Both are in SQL, so they change without a build.
4. **The sync bug first:** the cloud sync takeover was fixed in its own PR
   (#359), which this one is stacked on.
5. **More to import from** (23 Dec 2026): web links, Word files and Excel files.

**Defaults, not decided by the owner:**

6. **What can be sent:** see "What can be read" for the list and the limits.
   What is too long is refused, never cut - a cut log would be imported as if
   it were all of it. A copied email or web page is text; the prompt says what
   in it is not the training, and that the newest copy of a plan counts when a
   quoted reply holds an older one.
7. **The consent is Ask FitVen's** (`public.ai_consent`): the same yes and the
   same switch in Profile. The import has its own consent screen, which says
   so, and says what the privacy policy says: the text, file, photo or page is
   sent to Anthropic, may be processed in the United States, and is not
   stored on FitVen's servers. FitVen makes no promise about what Anthropic
   keeps. With a link, the page's own site sees a visit from our server. The
   policy's version is raised once for all of this, so everyone is asked again
   one time.
8. **Where it is saved.** A program: a draft (`NOT_STARTED`) starting next
   Monday, through the program file importer (`importProgramPayload`), so it
   is started like any shared program. Workouts: on today, not done, as
   standalone workouts (no program) - they are then in the workout library to
   start or repeat. History: done workouts, each on its own date, set by set,
   no personal-record flags, no feed post (a post is only made by finishing a
   workout in the app).
9. **Effort:** `low` (`IMPORT_EFFORT` replaces it), chosen again for Sonnet 5.6,
   whose own default is `medium`. Writing a document down is not hard
   reasoning; thinking cannot be turned off on this model, is billed as output
   and comes out of the two minutes the answer is written in. Not measured: if
   programs come back with mistakes, `medium` is the first thing to try, and
   the reservation still covers it (`max_tokens` holds thinking too).
10. **Exercise names.** The function reads the catalog's names
   (`public."Exercise"`, as the caller - the rows the app downloads) and gives
   them to the model, which uses one when it is the same exercise. The app
   then matches case-blind, ignoring hyphens, a plural s and nicknames. A
   name the catalog does not have is saved as it is, as a shared program file
   does, and marked "New" in the preview.
11. **Pounds** are saved in kilograms, to the nearest 0.25 kg.

## What can be read

| | how | limit |
|---|---|---|
| pasted text | as it is | 30,000 characters |
| CSV, plain text | read on the phone, sent as text | 30,000 characters |
| PDF | by the model | 5 MB, and the token limit below |
| JPEG, PNG, WEBP | by the model | about 3.7 MB (the API's limit) |
| Word: `.docx`, `.docm` | text taken out in the function (`office.ts`) | 5 MB, 60,000 characters of text |
| Excel: `.xlsx`, `.xlsm` | the same | the same |
| a link: an address pasted on its own | opened by the function (`link.ts`) | a page 3 MB and 60,000 characters; a file as above |

Refused, with what to do instead: `.xls`, `.xlsb`, `.ods`, `.numbers` (save as
.xlsx, CSV or PDF), `.doc`, `.odt`, `.rtf`, `.pages` (save as .docx or PDF), a
file with a password, and anything else.

**Word and Excel** are zips of XML. They are read with the platform's own
`DecompressionStream` and about 900 lines here (`zip.ts`, `xml.ts`,
`office.ts`, `cellformat.ts`): no library to keep up to date, and nothing new
in the app. Table rows become `a | b | c`. From a workbook: the visible sheets
by name, cells as the sheet shows them (dates, `75%`, `82.5 kg`), a formula as
its last calculated value - or `[formula without a value]` when the file has
none. Merged cells hold their text in the first one only, and the prompt says
so. A hidden sheet is named and left out. A rep range Excel took for a date
(`8-10` -> `8 Oct`) is written as it is shown, and the prompt knows. Not read:
pictures inside the file, comments, headers, footers and charts. Macros are
never looked at.

A hostile file: at most 12 MB is unpacked, counted as it comes out and not as
the file says; at most 2,000 entries; encrypted and 64-bit zips are refused; a
DOCTYPE is refused, and there is no code that opens an entity.

**A link.** Text around an address makes it a text, and that link is not
opened. The rules are at the top of `link.ts`: https only (the app turns http
into https), no IP addresses or local names, every address of the name must be
public, at most 4 redirects and each one checked again, 15 seconds in all, no
cookies or anything about the person. A public Google document or sheet is read
through Google's own export address. A page that wants a login, turns us away
or shows nothing without its scripts is a message and never worked around.
Neither the address nor its host is logged.

What is left of the risk: `fetch` looks the name up again by itself, so a name
that changes in between is not caught by the check. The certificate check of
https is what stands there.

## The cap in kroner

20 kr per person per month, on what the AI provider really charges:

1. Before the paid call the request's tokens are counted by the provider (free).
   Over 120,000 is `too_long`.
2. `ai_import_reserve` reserves the most one import can cost, 0.50 dollars
   (3.75 kr): 120,000 tokens in with a margin and 24,000 out, thinking
   included. No room for it under the cap: no call, and the import is given
   back in the count.
3. The call. `ai_import_settle` sets the reservation to the real cost, from the
   answer's `usage`.

**An import that is given back still cost money**, so it stays in the cap. A
call that ends without a `usage` (out of time, a broken connection, a 500)
keeps its whole reservation. One that was turned away before it ran (4xx, 503,
529) cost nothing. The person is told that the month's imports are used and
that new ones come on the 1st - never an amount.

The prices are in `cost.ts` and nowhere else; the cap, the reservation and the
exchange rate are in `ai_import_money()`. 7.50 kr to the dollar is set high on
purpose. VAT is not in it. `IMPORT_MODEL` takes only a model with a price in
`cost.ts`; a dearer one needs a bigger reservation first, and the test fails
until it has one. There is no fallback model: a refusal is a message.

What it costs, at 7.50 kr (worked out from the prices, not measured):

| | tokens in / out | kr |
|---|---|---|
| a short program | 9,000 / 3,000 | 0.36 |
| a long program in Excel | 25,000 / 12,000 | 1.28 |
| the most one can cost | 127,000 / 24,000 | 3.71 |

So three of the longest fit (about 11 kr). A call that runs out of time keeps
its 3.75 kr, so five of those use the month up, though each was given back in
the count. If that turns out to happen to people, reserve from the counted
tokens instead of the most there can be.

Not limited: attempts that fail before the paid call (a page that will not
open, a file that is too long). They cost nothing but the function's time.

## The edge function: `POST /functions/v1/import-fitven`

Headers: `Authorization: Bearer <user JWT>`, `apikey`, `content-type: application/json`.
Always answers JSON.

### Requests

```json
{ "action": "usage" }
{ "action": "parse",
  "input": { "kind": "text", "text": "..." }
         | { "kind": "link", "url": "https://..." }
         | { "kind": "file", "mediaType": "application/pdf" | "image/jpeg" | "image/png" | "image/webp"
             | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
             | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "data": "<base64>" },
  "context": { "localDate": "2026-12-21", "language": "da" } }
```

### Responses

`usage` -> `200 { "usage": { "month": "2026-12", "used": 1, "limit": 3, "available": true } }`
- `available` is false when the imports or the month's kroner are used up. The
app shows either as none left.

`parse` -> `200 { "result": ImportResult, "usage": Usage, "source"?: "example.com/program" }`
- `source` is the page that was read, for a link, without its query.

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
| 429 | `quota_exceeded` + `usage` | this month's imports, or the kroner for them, are used |
| 422 | `too_long` | the model ran out of room (`max_tokens`) or out of time: the import is refunded, the screen says to split it |
| 422 | `unreadable` | the model's answer failed the checks, it refused, or the file could not be read (the provider's 400 or 413 - a locked PDF, too many pages): refunded |
| 422 | `file_type` | not a file it can read: an older format, a password, something else behind a link |
| 422 | `link_refused` | an address that is not opened: not https, an IP address, a local name, a private network |
| 422 | `link_login` | the page wants a login or turned us away (401, 402, 403, 407, 429, 451) |
| 422 | `link_empty` | no text on the page without its scripts |
| 422 | `link_failed` | not found, down, too slow, too many redirects |
| 422 | `link_too_long` | more than one import can hold |
| 502 | `provider_error` | the model call failed, or its answer would not fit the schema (`schema_enforcement_failed`): refunded |
| 503 | `unavailable` | `ANTHROPIC_API_KEY` is not set, or the provider is down |
| 500 | `error` | anything else |

Opening the page, unpacking the file and counting the tokens come before the
import is counted, so when one of those fails - or the platform ends the
function in the middle of it - there is nothing to give back.

A result of `kind: "none"` (nothing to import) is a 200, and the import is
given back as well: the screen says it was not counted.

One paid model call, no tools, `effort` low, `max_tokens` 24,000. The answer comes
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
- `public.ai_import_usage()` -> `{ month, used, limit, available }` for the caller.
- `public.ai_import_cost`: a row per paid call, in millionths of a dollar. No
  person can read or write it. `ai_import_reserve(user)` and
  `ai_import_settle(id, cost)` are the service role's; a reservation is settled
  once, in the month it was made in. A lock makes two at once wait.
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
- `src/Pages/ImportPage/`: input (text or a link, a file, a photo) -> the consent screen
  when there is no yes -> reading -> the preview (what it is, the numbers,
  what is worth checking, where it will be saved, the workouts - a program's
  first week) -> Save. The screen cannot be left while it reads or saves, so a
  counted import is not thrown away by a back swipe. The app waits 160 s,
  longer than the function.
- `src/Services/importService.js`: picking, the call, and saving - in one
  transaction, all of it or none of it - and one sync afterwards.
- `src/Utils/aiImport.js`: the rules, Node-tested (`scripts/test-ai-import.js`).
  The edge function's tests are `scripts/test-ai-import-edge.js` (the flow and
  the cost) and `scripts/test-ai-import-sources.js` (files, pages, hostile
  ones); the migration's is `scripts/test-ai-import-sql.js`.

## Not tested yet

The function has only run in Node, against a fake Anthropic API and fake pages.
Before it is used: run the migration, deploy the function, and

1. import a short text - it checks that the API takes the schema and the
   request, and what `usage` says;
2. import a link. **This is the one to watch:** the function looks the name up
   with `Deno.resolveDns`, and it is not confirmed that Supabase's runtime has
   it. If it does not, every link answers "couldn't be opened" (`link_dns` in
   the log) and nothing unsafe is opened; everything else still works;
3. import a real Word file and a real workbook, and look at the processor time
   in the function's log: the platform stops at 2 seconds.
