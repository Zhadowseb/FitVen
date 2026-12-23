// Import with AI's migration (supabase/migrations/20261221120000_ai-import.sql):
// three imports a month, and the cap on what they may cost.
//
// 1. Always: rules read off the text - who may call what.
// 2. When PGlite (Postgres compiled to WebAssembly) can be loaded: Ask FitVen's
//    migration and then this one, each of them twice, in a database in memory
//    with made-up people. It is not a dependency; to run it, make it
//    resolvable (`npm i --no-save @electric-sql/pglite`, or NODE_PATH).
//
// What the live part cannot show: two reservations at the very same moment.
// PGlite has one connection, so calls are run one after the other. That they
// wait for each other rests on the advisory lock, which is checked as text and
// seen to be held until the transaction ends.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
const askFitven = read("supabase/migrations/20261026090000_ask-fitven.sql");
const migration = read("supabase/migrations/20261221120000_ai-import.sql");
const body = migration.replace(/--[^\n]*/g, "");

/* ----------------------------------------------------------- the text -- */

assert.ok(/^\s*begin;[\s\S]*commit;\s*$/.test(body), "not one transaction");
assert.ok(/alter table public\.ai_import_cost enable row level security;\s*revoke all on public\.ai_import_cost from public, anon, authenticated;/.test(body));
assert.ok(!/create policy|grant [^;]* on (table )?public\.ai_import_cost/i.test(body), "somebody was let in to the amounts");

for (const name of ["ai_import_money()", "ai_import_spent(uuid, date)", "ai_import_reserve(uuid)", "ai_import_settle(uuid, bigint)"]) {
  assert.ok(body.includes(`revoke all on function public.${name} from public, anon, authenticated;`), `${name} is open`);
}

assert.deepStrictEqual(
  [...body.matchAll(/grant execute on function public\.(\w+)\([^)]*\) to (\w+);/g)].map((match) => `${match[1]} ${match[2]}`).sort(),
  ["ai_import_reserve service_role", "ai_import_settle service_role", "ai_import_usage authenticated", "ai_tier_limit authenticated"]
);

const reserveBody = /function public\.ai_import_reserve[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(body)[1];
assert.ok(
  reserveBody.indexOf("pg_advisory_xact_lock") >= 0 && reserveBody.indexOf("pg_advisory_xact_lock") < reserveBody.indexOf("ai_import_spent"),
  "the lock must be taken before the month is added up"
);

for (const [, definition] of body.matchAll(/create or replace function([\s\S]*?)as \$\$/g)) {
  assert.ok(definition.includes("set search_path = ''"), `no search_path: ${definition.slice(0, 60)}`);
}

/* ------------------------------------------------------- run for real -- */

let PGlite = null;

try {
  const from = [root, ...(process.env.NODE_PATH ?? "").split(path.delimiter).filter(Boolean)];

  ({ PGlite } = require(require.resolve("@electric-sql/pglite", { paths: from })));
} catch {
  PGlite = null;
}

const A = "aaaaaaaa-0000-0000-0000-00000000000a";
const B = "bbbbbbbb-0000-0000-0000-00000000000b";

async function live() {
  const db = new PGlite();
  // The same stand-in for the cloud's tables as Ask FitVen's own test.
  const mimic = /const MIMIC = `([\s\S]*?)`;/.exec(read("scripts/test-ask-fitven-sql.js"))[1];

  await db.exec(mimic);
  await db.exec(`insert into public.profiles values ('${A}'), ('${B}')`);
  await db.exec(askFitven);

  // Runs `sql` as somebody, and keeps what it did.
  const as = async (role, user, sql) => {
    await db.exec(`begin; set local role ${role}; select set_config('request.jwt.claims', '{"sub":"${user}","role":"${role}"}', true);`);

    try {
      const { rows } = await db.query(sql);

      await db.exec("commit");

      return rows;
    } catch (error) {
      await db.exec("rollback");
      throw error;
    }
  };
  const person = async (user, sql) => (await as("authenticated", user, sql))[0]?.r;
  const service = async (sql) => (await as("service_role", A, sql))[0]?.r;
  const refused = async (role, sql) => await assert.rejects(as(role, A, sql), /permission denied/, `${role}: ${sql}`);
  const claim = (user, tier = "import") => person(user, `select public.ai_claim_question('${tier}') as r`);
  const usage = (user) => person(user, "select public.ai_import_usage() as r");
  const refund = (user) => service(`select public.ai_refund_question('${user}', 'import') as r`);
  const reserve = (user) => service(`select public.ai_import_reserve('${user}') as r`);
  const settle = (id, cost) => service(`select public.ai_import_settle('${id}', ${cost}) as r`);
  const spent = async (user) => Number((await db.query(`select public.ai_import_spent('${user}', public.ai_month()) as r`)).rows[0].r);
  const limits = async () => {
    const found = {};

    for (const tier of ["haiku", "sonnet", "opus", "import"]) {
      found[tier] = (await db.query(`select public.ai_tier_limit('${tier}') as r`)).rows[0].r;
    }

    return found;
  };

  // Ask FitVen before and after: a person in the middle of a month, and the limits.
  await claim(A, "opus");
  const before = await person(A, "select public.ai_usage_summary() as r");
  assert.deepStrictEqual(await limits(), { haiku: 10, sonnet: 5, opus: 2, import: null });

  await db.exec(migration);
  await db.exec(migration);

  assert.deepStrictEqual(await limits(), { haiku: 10, sonnet: 5, opus: 2, import: 3 });
  assert.deepStrictEqual(await person(A, "select public.ai_usage_summary() as r"), before, "Ask FitVen's month changed");
  assert.strictEqual((await claim(A, "opus")).allowed, true);
  assert.strictEqual((await claim(A, "opus")).allowed, false, "Ask FitVen's own limit");

  // 20 kr at 7.50 kr to the dollar, and what one import reserves.
  const { cap, reserve: one } = (await db.query("select cap::int, reserve::int from public.ai_import_money()")).rows[0];
  assert.strictEqual(cap, 2_666_666);
  assert.strictEqual(one, 500_000);
  assert.ok((cap / 1e6) * 7.5 <= 20);

  // Three a month, for each person.
  const month = (await usage(A)).month;
  assert.deepStrictEqual(await usage(A), { month, used: 0, limit: 3, available: true });
  for (const expected of [true, true, true, false, false]) {
    assert.strictEqual((await claim(A)).allowed, expected);
  }
  assert.deepStrictEqual(await usage(A), { month, used: 3, limit: 3, available: false });
  assert.strictEqual((await usage(B)).available, true, "one person's imports counted for another");
  await refund(A);
  assert.deepStrictEqual(await usage(A), { month, used: 2, limit: 3, available: true });
  assert.strictEqual((await claim(A)).allowed, true);

  // Three ordinary imports settle to what they cost, well inside the cap.
  for (const cost of [70_000, 90_000, 110_000]) {
    assert.strictEqual(await settle(await reserve(B), cost), true);
  }
  assert.strictEqual(await spent(B), 270_000);

  // Settled once; a second time, or with nonsense, changes nothing.
  const id = await reserve(B);
  assert.strictEqual(await spent(B), 770_000, "a reservation is spent until it is settled");
  assert.strictEqual(await settle(id, 30_000), true);
  assert.strictEqual(await settle(id, 0), false, "settled twice");
  assert.strictEqual(await spent(B), 300_000);
  await assert.rejects(settle(id, -5), /bad cost/);
  await assert.rejects(settle(id, "null"), /bad cost/);

  // The hole the cap closes: files that fail, each given back in the count.
  // Here every call dies without saying what it cost.
  let tries = 0;
  for (; tries < 50; tries += 1) {
    assert.strictEqual((await claim(B)).allowed, true);
    const reservation = await reserve(B);
    await refund(B);
    if (!reservation) break;
  }
  assert.strictEqual(tries, 4, "300,000 spent leaves room for four reservations");
  assert.strictEqual(await spent(B), 2_300_000);
  assert.ok((await spent(B)) <= cap);
  // No import is counted, and still there is no room: that is what is said.
  assert.deepStrictEqual(await usage(B), { month, used: 0, limit: 3, available: false });

  // Up to the cap exactly, and not one millionth past it.
  await db.exec(`delete from public.ai_import_cost where user_id = '${B}'`);
  await settle(await reserve(B), cap - one);
  assert.strictEqual((await usage(B)).available, true);
  const last = await reserve(B);
  assert.ok(last);
  assert.strictEqual(await spent(B), cap);
  assert.strictEqual(await reserve(B), null);
  await settle(last, 1);
  assert.strictEqual(await reserve(B), null, "one millionth over");
  // One person's money is not another's.
  assert.ok(await reserve(A));

  // A person: no amount to read, none to write, and no way to the functions.
  for (const role of ["authenticated", "anon"]) {
    for (const sql of [
      "select * from public.ai_import_cost",
      `insert into public.ai_import_cost (user_id, month, cost) values ('${A}', current_date, 0)`,
      "update public.ai_import_cost set cost = 0",
      "delete from public.ai_import_cost",
      "select * from public.ai_import_money()",
      `select public.ai_import_spent('${A}', current_date)`,
      `select public.ai_import_reserve('${A}')`,
      `select public.ai_import_settle('${last}', 0)`,
      `select public.ai_refund_question('${A}', 'import')`,
      "update public.ai_usage set questions = 0",
      "delete from public.ai_usage",
    ]) {
      await refused(role, sql);
    }
  }
  await refused("anon", "select public.ai_import_usage()");
  assert.deepStrictEqual(Object.keys(await usage(A)).sort(), ["available", "limit", "month", "used"], "the app is told more than it should");

  // The lock is held to the end of the transaction that reserved.
  await db.exec("begin");
  await db.query(`select public.ai_import_reserve('${A}')`);
  const locks = async () => (await db.query("select count(*)::int as n from pg_locks where locktype = 'advisory'")).rows[0].n;
  assert.strictEqual(await locks(), 1, "no lock is held");
  await db.exec("rollback");
  assert.strictEqual(await locks(), 0);

  // A new month: everything is there again, and what was reserved in the old
  // one is settled in the old one.
  const over = await reserve(A);
  await db.exec("create or replace function public.ai_month() returns date language sql stable set search_path = '' as $$ select (date_trunc('month', timezone('Europe/Copenhagen', now())) + interval '1 month')::date $$;");
  assert.strictEqual(await spent(A), 0);
  const next = await usage(A);
  assert.notStrictEqual(next.month, month);
  assert.deepStrictEqual([next.used, next.available], [0, true]);
  assert.strictEqual((await usage(B)).available, true, "last month's money is still spent");
  assert.strictEqual(await settle(over, 40_000), true);
  assert.strictEqual(await spent(A), 0, "last month's import was paid for in this one");
  await refund(A);
  assert.strictEqual((await usage(A)).used, 0, "a refund over the turn of the month went below nothing");

  // Gone with the account.
  await db.exec(`delete from public.profiles where id = '${A}'`);
  assert.strictEqual((await db.query(`select count(*)::int as n from public.ai_import_cost where user_id = '${A}'`)).rows[0].n, 0);

  await db.close();
}

(async () => {
  if (PGlite) {
    await live();
    console.log("Import with AI SQL: the rules, and the migration run twice after Ask FitVen's: three a month, the cap, refunds that still cost, a new month, and nobody but the service role near the amounts.");
  } else {
    console.log("Import with AI SQL: the rules (read as text) passed. The live part (PGlite) was skipped: `npm i --no-save @electric-sql/pglite` to run it.");
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
