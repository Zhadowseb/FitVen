// Split recognition's migration (20261227120000_ai-split.sql): five uses and
// ten attempts a month. The rules are read off the text; the live part runs
// when PGlite can be loaded, as in Ask FitVen's own SQL test.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
const migration = read("supabase/migrations/20261227120000_ai-split.sql");
const body = migration.replace(/--[^\n]*/g, "");

assert.ok(/^\s*begin;[\s\S]*commit;\s*$/.test(body), "not one transaction");
assert.ok(/alter table public\.ai_split_use enable row level security;\s*revoke all on public\.ai_split_use from public, anon, authenticated;/.test(body));
assert.ok(!/create policy|ai_tier_limit|alter table public\.ai_usage/.test(body), "Ask FitVen's own counters are touched");
assert.deepStrictEqual(
  [...body.matchAll(/grant execute on function public\.(\w+)\([^)]*\) to (\w+);/g)].map((match) => `${match[1]} ${match[2]}`).sort(),
  ["ai_split_claim authenticated", "ai_split_finish service_role", "ai_split_usage authenticated"]
);

for (const [, definition] of body.matchAll(/create or replace function([\s\S]*?)as \$\$/g)) {
  assert.ok(definition.includes("set search_path = ''"), `no search_path: ${definition.slice(0, 60)}`);
}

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

  await db.exec(/const MIMIC = `([\s\S]*?)`;/.exec(read("scripts/test-ask-fitven-sql.js"))[1]);
  await db.exec(`insert into public.profiles values ('${A}'), ('${B}')`);
  await db.exec(read("supabase/migrations/20261026090000_ask-fitven.sql"));
  await db.exec(migration);
  await db.exec(migration);

  const as = async (role, user, sql) => {
    await db.exec(`begin; set local role ${role}; select set_config('request.jwt.claims', '{"sub":"${user}","role":"${role}"}', true);`);

    try {
      const { rows } = await db.query(sql);

      await db.exec("commit");

      return rows[0]?.r;
    } catch (error) {
      await db.exec("rollback");
      throw error;
    }
  };
  const claim = (user) => as("authenticated", user, "select public.ai_split_claim() as r");
  const usage = (user) => as("authenticated", user, "select public.ai_split_usage() as r");
  const { month } = await usage(A);
  const finish = (user, cost, back) => as("service_role", user, `select public.ai_split_finish('${user}', '${month}-01', ${cost}, ${back}) as r`);

  assert.deepStrictEqual(await usage(A), { month, used: 0, limit: 5, available: true });

  // Five answers, and then no more.
  for (let used = 1; used <= 5; used += 1) {
    assert.deepStrictEqual(await claim(A), { month, used, limit: 5, available: used < 5, allowed: true });
    await finish(A, 14_000, false);
  }

  assert.deepStrictEqual(await claim(A), { month, used: 5, limit: 5, available: false, allowed: false });
  assert.strictEqual((await usage(B)).available, true, "one person's uses counted for another");

  // Ten attempts that give nothing: the uses come back, the attempts do not.
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    assert.strictEqual((await claim(B)).allowed, true);
    await finish(B, 10_000, true);
  }

  assert.deepStrictEqual(await claim(B), { month, used: 0, limit: 5, available: false, allowed: false });

  const rows = (await db.query("select user_id, used, attempts, cost::int as cost from public.ai_split_use order by user_id")).rows;

  assert.deepStrictEqual(rows, [{ user_id: A, used: 5, attempts: 5, cost: 70_000 }, { user_id: B, used: 0, attempts: 10, cost: 100_000 }]);

  for (const sql of ["select * from public.ai_split_use", `select public.ai_split_finish('${A}', public.ai_month(), 0, true)`, "select * from public.ai_split_limits()"]) {
    await assert.rejects(as("authenticated", A, sql), /permission denied/, sql);
  }
  for (const name of ["claim", "usage"]) {
    await assert.rejects(as("anon", A, `select public.ai_split_${name}()`), /permission denied/);
  }

  await db.exec(`delete from public.profiles where id = '${A}'`);
  assert.strictEqual((await db.query("select count(*)::int as n from public.ai_split_use")).rows[0].n, 1, "gone with the account");
  await db.close();
}

(async () => {
  if (PGlite) await live();
  console.log(`Split recognition SQL: ${PGlite ? "the rules, and the migration run twice after Ask FitVen's, passed." : "the rules (read as text) passed. The live part (PGlite) was skipped."}`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
