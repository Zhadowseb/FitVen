// The first start's column in the database (supabase/migrations/20261229090000_first-start.sql):
// nobody from before it may ever look new, also not somebody who never had a row in
// profile_private, and whoever signs up after it must.
//
// The order of the file is always read as text. With PGlite (Postgres compiled to
// WebAssembly) the file is also RUN, on top of the real migrations that make the profile
// tables, each account acting under its own row level security. That is not the real
// project: auth.users is a copy with the few columns those files read. Without PGlite it
// says that part was skipped (`npm i --no-save @electric-sql/pglite`, or NODE_PATH).

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const folder = path.resolve(__dirname, "../supabase/migrations");
const read = (name) => fs.readFileSync(path.join(folder, name), "utf8").replace(/\r\n/g, "\n");
const NAME = "20261229090000_first-start.sql";
const migration = read(NAME);

/* --------------------------------------------------------------- read as text -- */

const code = migration.replace(/--.*$/gm, "");
const at = (pattern) => {
  const found = code.search(pattern);

  assert.ok(found >= 0, `missing: ${pattern}`);
  return found;
};
const added = at(/add column onboarding_state text;/);
const filled = at(/insert into public\.profile_private \(user_id\)/);
const defaulted = at(/alter column onboarding_state set default 'pending';/);

assert.ok(added < filled && filled < defaulted, "added, then the old accounts, then the default");
assert.ok(/on conflict \(user_id\) do nothing;/.test(code));
assert.ok(!/\b(update|delete from|truncate|drop)\b/i.test(code), "no existing row is touched");

/* ----------------------------------------------------------------- run for real -- */

function findPGlite() {
  const paths = [process.cwd(), ...(process.env.NODE_PATH ?? "").split(path.delimiter).filter(Boolean)];

  try {
    return require(require.resolve("@electric-sql/pglite", { paths })).PGlite;
  } catch {
    return null;
  }
}

const id = (letter) => `${letter.repeat(8)}-0000-0000-0000-000000000000`;
const OLD = id("a");
const NO_ROW = id("b");
const NEW = id("c");
const NO_PROFILE = id("d");

const AUTH = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}', created_at timestamptz not null default now());
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.me', true), '')::uuid
$$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create table public.gym (id bigint primary key);
create schema private;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid, bucket_id text, name text, owner uuid);
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
`;

/** The project as it is right before the file: the real tables and every later column. */
async function before(PGlite) {
  const db = new PGlite();

  await db.exec(AUTH);
  for (const name of ["20260424004053_social-search.sql", "20260628211540_profile-birthdate.sql"]) {
    await db.exec(read(name));
  }

  for (const name of fs.readdirSync(folder).filter((file) => file.endsWith(".sql") && file < NAME).sort()) {
    const sql = read(name).replace(/--.*$/gm, "");

    for (const [statement] of sql.matchAll(/alter table public\.profile_private\s+add column[^;]*;/g)) {
      await db.exec(statement);
    }
  }

  for (const user of [OLD, NO_ROW]) {
    await db.query("insert into auth.users (id, email) values ($1, $2)", [user, `${user}@example.com`]);
  }

  await db.exec(`insert into public.profile_private (user_id, terms_version, privacy_policy_version, share_music_with_friends, home_gym_id)
    select '${OLD}', '1', '1', true, null`);
  return db;
}

const one = async (db, sql) => (await db.query(sql)).rows[0];
const rowOf = (db, user) => one(db, `select * from public.profile_private where user_id = '${user}'`);

/** What the app does when the terms are accepted, as the account itself. */
async function accept(db, user) {
  await db.exec(`
    begin;
    set local role authenticated;
    set local test.me = '${user}';
    insert into public.profile_private (user_id, terms_version, privacy_policy_version) values ('${user}', '2', '2')
    on conflict (user_id) do update set terms_version = excluded.terms_version, privacy_policy_version = excluded.privacy_policy_version;
    commit;`);
}

async function live(PGlite) {
  let db = await before(PGlite);
  const oldRow = await rowOf(db, OLD);

  assert.equal(await rowOf(db, NO_ROW), undefined, "an account without a row to begin with");
  await db.exec(migration);

  assert.deepEqual(await rowOf(db, OLD), { ...oldRow, onboarding_state: null }, "an existing row is as it was");

  // The empty row says what no row says: every column empty, or the default a reader
  // falls back on without a row.
  const { user_id: _id, updated_at: _at, ...empty } = await rowOf(db, NO_ROW);

  assert.deepEqual(
    Object.entries(empty).filter(([, value]) => value !== null && value !== false),
    [["max_heart_rate_source", "auto"]]
  );
  assert.equal(
    Number((await one(db, `select count(*) from auth.users u where not exists (select 1 from public.profile_private p where p.user_id = u.id)`)).count),
    0
  );

  // Signs up after it, before the file is run once more.
  await db.query("insert into auth.users (id, email) values ($1, 'new@example.com')", [NEW]);
  await db.exec(migration);
  assert.equal(await rowOf(db, NEW), undefined, "run again, it does not make a new account an old one");

  for (const user of [OLD, NO_ROW, NEW]) await accept(db, user);
  assert.equal((await rowOf(db, OLD)).onboarding_state, null);
  assert.equal((await rowOf(db, NO_ROW)).onboarding_state, null, "still old after the terms");
  assert.equal((await rowOf(db, NEW)).onboarding_state, "pending");
  await assert.rejects(db.exec(`update public.profile_private set onboarding_state = 'other'`));

  // An account without a profile cannot have a row. Nothing happens until that is solved.
  db = await before(PGlite);
  await db.query("insert into auth.users (id) values ($1)", [NO_PROFILE]);
  await db.query("delete from public.profiles where id = $1", [NO_PROFILE]);
  await assert.rejects(db.exec(migration), /1 account\(s\) have no row in public\.profiles/);
  await db.exec("rollback");
  assert.ok(!("onboarding_state" in (await rowOf(db, OLD))));
  assert.equal(await rowOf(db, NO_ROW), undefined);
}

(async () => {
  const PGlite = findPGlite();

  if (!PGlite) {
    console.log("First start SQL: the order of the file passed. Running it (PGlite) was skipped.");
    return;
  }

  await live(PGlite);
  console.log("First start SQL: read, and run on a Postgres of its own: passed.");
})().catch((error) => {
  console.error(error.query ? `${error.message}\n${error.where ?? ""}` : error);
  process.exit(1);
});
