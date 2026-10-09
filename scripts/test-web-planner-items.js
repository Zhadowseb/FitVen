// The admin-only table behind the website's marketing planner: what its
// header promises has to hold in its SQL, since nothing runs it here.
//
// The guards that matter are the ones that fail quietly. A table without RLS
// is open to every signed-in account (and, with the default grants, to anon),
// a policy that does not ask private.is_admin() lets everybody in, and a
// trigger that is gone leaves updated_at as the client wrote it. None of them
// raises an error anywhere; the panel works, for everybody.

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const FILE = "20261011090000_the-web-planner-keeps-its-items.sql";

// With the line endings of every checkout: a Windows one turns LF into CRLF.
// And without the comments: the header talks about anon, private.is_admin()
// and security invoker at length, and a check that reads the prose would pass
// on the explanation of a thing the SQL does not do.
const sql = fs
  .readFileSync(path.join(__dirname, "../supabase/migrations", FILE), "utf8")
  .replace(/\r\n/g, "\n")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n")
  .map((line) => line.replace(/--.*$/, ""))
  .join("\n");

const squash = (text) => text.replace(/\s+/g, " ").trim();

const TABLE = "public.web_planner_items";
const statements = sql.split(";").map(squash).filter(Boolean);

// The table ----------------------------------------------------------------

const create = statements.find((statement) =>
  /^create table if not exists public\.web_planner_items\b/i.test(statement)
);
assert.ok(create, "creates public.web_planner_items, only if it is missing");
assert.ok(/\bid text not null\b/i.test(create) && /primary key \(id\)/i.test(create), "id is the text primary key");
assert.ok(/char_length\(id\) between 1 and 80/i.test(create), "an id is 1 to 80 characters");
assert.ok(
  /kind in \('post', 'campaign', 'release', 'library', 'week', 'setting'\)/i.test(create) &&
    /\bkind text not null\b/i.test(create),
  "kind is one of the six, and never null"
);
assert.ok(/\bdata jsonb not null\b/i.test(create), "data is jsonb and never null");
assert.ok(/jsonb_typeof\(data\) = 'object'/i.test(create), "data is a jsonb object");
assert.ok(/octet_length\(data::text\) <= 65536/i.test(create), "data is at most 64 KB");
assert.ok(/\bcreated_at timestamptz not null default now\(\)/i.test(create), "created_at defaults to now()");
assert.ok(/\bupdated_at timestamptz not null default now\(\)/i.test(create), "updated_at defaults to now()");
assert.ok(
  statements.some((statement) => /^create index if not exists \S+ on public\.web_planner_items \(kind\)$/i.test(statement)),
  "an index on (kind)"
);

// Row level security -------------------------------------------------------

assert.ok(
  statements.some((statement) => /^alter table public\.web_planner_items enable row level security$/i.test(statement)),
  "row level security is switched on - without it every signed-in account reads the planner"
);
assert.ok(
  !/disable row level security|no force row level security/i.test(sql),
  "row level security is never switched off again"
);

// Nothing for anon ---------------------------------------------------------

const grants = statements.filter((statement) => /^(grant|revoke)\b/i.test(statement));
const forTable = grants.filter((statement) => statement.includes(TABLE));

assert.ok(
  forTable.some((statement) => /^revoke all on table public\.web_planner_items from anon, authenticated$/i.test(statement)),
  "everything is revoked from anon and authenticated first - Supabase grants a new table to anon by default"
);
assert.ok(
  forTable.some((statement) =>
    /^grant select, insert, update, delete on table public\.web_planner_items to authenticated$/i.test(statement)
  ),
  "authenticated gets select, insert, update and delete, and nothing else"
);

const grantedToAnon = grants.filter((statement) => /^grant\b/i.test(statement) && /\banon\b|\bpublic\s*$|\bto public\b/i.test(statement));
assert.deepStrictEqual(grantedToAnon, [], "nothing is granted to anon, or to public, which anon belongs to");
assert.ok(
  !statements.some((statement) => /^create policy\b/i.test(statement) && /\b(anon|public)\b(?!\.)/i.test(statement.replace(/public\.web_planner_items/gi, ""))),
  "no policy is for anon or public"
);

// The policies -------------------------------------------------------------

const policies = statements
  .filter((statement) => /^create policy\b/i.test(statement))
  .map((statement) => {
    const parsed = statement.match(
      /^create policy ("[^"]+"|\S+) on (\S+) for (\w+) to (.+?)(?: using \((.*?)\))?(?: with check \((.*?)\))?$/i
    );
    assert.ok(parsed, `a policy this test can read: ${statement}`);
    const [, name, table, command, roles, using, check] = parsed;
    return { name, table, command: command.toLowerCase(), roles, using, check };
  });

assert.strictEqual(policies.length, 4, "four policies");
assert.deepStrictEqual(
  policies.map((policy) => policy.command).sort(),
  ["delete", "insert", "select", "update"],
  "one policy each for select, insert, update and delete"
);

for (const policy of policies) {
  assert.strictEqual(policy.table, TABLE, `${policy.name} is on ${TABLE}`);
  assert.strictEqual(policy.roles, "authenticated", `${policy.name} is to authenticated, and only that`);

  // Every expression the policy has is the guard, and nothing but the guard:
  // `private.is_admin() or true` would be a policy that lets everybody in.
  const expressions = [policy.using, policy.check].filter((expression) => expression !== undefined);
  assert.ok(expressions.length > 0, `${policy.name} has a using or a with check`);

  for (const expression of expressions) {
    assert.strictEqual(expression, "private.is_admin()", `${policy.name} asks private.is_admin() and nothing else`);
  }

  if (policy.command === "select" || policy.command === "delete") {
    assert.strictEqual(policy.using, "private.is_admin()", `${policy.name} has using (private.is_admin())`);
  }
  if (policy.command === "insert") {
    assert.strictEqual(policy.check, "private.is_admin()", `${policy.name} has with check (private.is_admin())`);
  }
  if (policy.command === "update") {
    assert.strictEqual(policy.using, "private.is_admin()", `${policy.name} has using (private.is_admin())`);
    assert.strictEqual(policy.check, "private.is_admin()", `${policy.name} has with check (private.is_admin())`);
  }
}

// Each one is dropped before it is made, so the file can be run twice.
for (const policy of policies) {
  assert.ok(
    statements.some(
      (statement) => statement.toLowerCase() === `drop policy if exists ${policy.name} on ${TABLE}`.toLowerCase()
    ),
    `${policy.name} is dropped if it exists before it is created`
  );
}

// The trigger --------------------------------------------------------------

const trigger = statements.find((statement) => /^create trigger\b/i.test(statement));
assert.ok(trigger, "creates a trigger");

const triggerParts = trigger.match(
  /^create trigger (\S+) before update on public\.web_planner_items for each row execute function (private\.\w+)\(\)$/i
);
assert.ok(triggerParts, "a before update, for each row trigger on public.web_planner_items");
assert.ok(
  statements.some((statement) => statement.toLowerCase() === `drop trigger if exists ${triggerParts[1]} on ${TABLE}`.toLowerCase()),
  "the trigger is dropped if it exists before it is created"
);

const functionName = triggerParts[2];
const definition = new RegExp(
  `create or replace function ${functionName.replace(".", "\\.")}\\s*\\(\\s*\\)([\\s\\S]*?)\\$\\$([\\s\\S]*?)\\$\\$`,
  "i"
).exec(sql);
assert.ok(definition, `${functionName} is defined in this file`);

const [, header, body] = definition;
assert.ok(/returns trigger/i.test(header), `${functionName} returns trigger`);
assert.ok(
  /security\s+invoker/i.test(header) && !/security\s+definer/i.test(header),
  `${functionName} runs as its caller - a security definer one would run with the owner's rights for a job that needs none`
);
assert.ok(/set search_path\s*=\s*''/i.test(header), `${functionName} has set search_path = ''`);
assert.ok(/new\.updated_at\s*:?=\s*(pg_catalog\.)?now\(\)/i.test(body), `${functionName} sets new.updated_at to now()`);
assert.ok(/return new\b/i.test(body), `${functionName} returns the row`);
assert.ok(
  !/\bprivate\./i.test(body),
  `${functionName} names nothing in private - authenticated has no USAGE on that schema, and a body that looks a name up there fails`
);

// Safe to run twice, and the last word is to PostgREST ---------------------

assert.ok(/^begin;$/m.test(sql) && /^commit;$/m.test(sql), "one transaction");
assert.ok(
  !/^(?!.*if not exists).*\bcreate table\b/im.test(sql) && !/^(?!.*if not exists).*\bcreate index\b/im.test(sql),
  "the table and the index are created only if missing"
);
assert.ok(
  !/\bdrop table\b|\btruncate\b|\bdelete from\b/i.test(sql),
  "a second run keeps the rows - nothing here drops, empties or deletes"
);
assert.strictEqual(
  statements[statements.length - 1].toLowerCase(),
  "notify pgrst, 'reload schema'",
  "the last statement tells PostgREST to reload its schema"
);

console.log(
  `Web planner items (${FILE}): RLS on, nothing for anon, four policies that all ask private.is_admin(), an invoker trigger for updated_at, safe to run twice.`
);
