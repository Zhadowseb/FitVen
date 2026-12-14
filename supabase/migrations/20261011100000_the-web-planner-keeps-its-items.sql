-- A shared store for the marketing planner on the website's developer panel.
--
-- Run after 20261001080000_the-admin-guard-runs-as-its-caller.sql, which this
-- depends on: every policy here trusts is_admin, and until that file ran any
-- signed-in account could make itself admin. Nothing else is needed; what this
-- does depend on is already live: private.is_admin() as
-- 20260921220000_dev-dashboard.sql left it, with the grant that 20260921200000
-- is the bug report for.
--
-- The planner (posts, campaigns, releases, the library, the week plan and a few
-- settings) lives on the developer panel of the website, and it has kept
-- everything in the browser's localStorage. That is one browser on one
-- machine: another computer, a cleared cache or a private window and the plan
-- is gone. The panel signs in with an ordinary app account and talks to
-- PostgREST as `authenticated`, so this gives it a table in the app's own
-- Supabase, and nothing about the app itself changes - no screen, service,
-- repository or sync reads it.
--
-- What it adds:
--
--   * public.web_planner_items - one row per thing in the planner. `kind` says
--     which of the six it is (post, campaign, release, library, week,
--     setting) and `data` holds the item itself as one jsonb object, so the
--     website can change what an item looks like without a migration. `id` is
--     text and the client makes it, which is what lets an import of the
--     browser's old data run twice without duplicates: the second run
--     finds the same ids. It is capped at 80 characters, and `data` at 64 KB
--     and to an object, so a bug on the website cannot fill the table with
--     something that is not a planner item.
--   * an index on `kind`, because every screen reads one kind at a time.
--   * a trigger that sets `updated_at` on every update, so the client cannot
--     forget to and cannot lie about it.
--
-- Admin-only, in every direction. The planner is the developer's working
-- notes about what to post and release, not something any user should read, so
-- all four policies - select, insert, update, delete - are `to authenticated`
-- and ask nothing but `private.is_admin()`. Nothing is given to `anon`:
-- Supabase's default privileges hand every new table in public to anon as
-- well, so the grants are revoked from both roles first and `authenticated` is
-- given back exactly what it uses.
--
-- That only holds if the guard can be called. A policy expression is evaluated
-- as the querying user, and `security definer` governs what the function body
-- may read, not who may call it, so `private.is_admin()` has to be executable
-- by `authenticated` or every query against this table fails with "permission
-- denied for function" - which 20260921200000 was for a different function.
-- It is, since 20260921220000, and this file does not touch it. A guard that
-- cannot be called is a guard that has to fail closed, and this one used to
-- fail open once (20261001080000), so the test beside it
-- (scripts/test-web-planner-items.js) reads this file for RLS, for anon
-- getting nothing, for every policy asking private.is_admin(), and for the
-- trigger.
--
-- The trigger function lives in `private` and runs as its caller (security
-- invoker), like private.reject_self_appointed_admin. It reads nothing but the
-- row it is handed, so it needs no rights of its own, and it names nothing in
-- `private`: `authenticated` has no USAGE on that schema, and a body that looks
-- a name up there fails with "permission denied for schema private" the way
-- 20260906091500 describes. `set search_path = ''` and pg_catalog.now() keep it
-- from resolving anything else.
--
-- Safe to run twice: the table, the index and the function are created only if
-- missing or replaced, and the trigger and every policy are dropped before
-- they are made again. A second run changes nothing and keeps the rows.
--
-- Checks to run after it, in the SQL editor (see the end of the file).

begin;

/* ------------------------------------------------------------- the table -- */

create table if not exists public.web_planner_items (
  id text not null,
  kind text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint web_planner_items_pkey primary key (id),
  constraint web_planner_items_id_length check (char_length(id) between 1 and 80),
  constraint web_planner_items_kind_known check (
    kind in ('post', 'campaign', 'release', 'library', 'week', 'setting')
  ),
  constraint web_planner_items_data_is_an_object check (jsonb_typeof(data) = 'object'),
  constraint web_planner_items_data_is_small check (octet_length(data::text) <= 65536)
);

comment on table public.web_planner_items is
  'The marketing planner on the website''s developer panel: one row per post, campaign, release, library entry, week plan or setting. id is made by the client so an import can be run again; data is the item as one jsonb object, at most 64 KB. Admin-only: every policy asks private.is_admin(), and anon gets nothing.';

create index if not exists web_planner_items_kind_idx
  on public.web_planner_items (kind);

/* ---------------------------------------------------------- updated_at -- */

create or replace function private.web_planner_items_touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists web_planner_items_touch_updated_at on public.web_planner_items;
create trigger web_planner_items_touch_updated_at
before update on public.web_planner_items
for each row
execute function private.web_planner_items_touch_updated_at();

/* ------------------------------------------------- who may touch the rows -- */

alter table public.web_planner_items enable row level security;

-- Supabase's default privileges hand every new table to anon as well; this
-- takes that back, then gives authenticated what the panel uses. The policies
-- below are what keep that to the admin.
revoke all on table public.web_planner_items from anon, authenticated;
grant select, insert, update, delete on table public.web_planner_items to authenticated;

drop policy if exists "Only an admin reads the planner items" on public.web_planner_items;
create policy "Only an admin reads the planner items"
on public.web_planner_items
for select
to authenticated
using (private.is_admin());

drop policy if exists "Only an admin adds planner items" on public.web_planner_items;
create policy "Only an admin adds planner items"
on public.web_planner_items
for insert
to authenticated
with check (private.is_admin());

drop policy if exists "Only an admin changes planner items" on public.web_planner_items;
create policy "Only an admin changes planner items"
on public.web_planner_items
for update
to authenticated
using (private.is_admin())
with check (private.is_admin());

drop policy if exists "Only an admin removes planner items" on public.web_planner_items;
create policy "Only an admin removes planner items"
on public.web_planner_items
for delete
to authenticated
using (private.is_admin());

commit;

-- After running it, in the SQL editor:
--
-- RLS on, four policies, and nothing for anon - true, 4, false:
--
--   select (select relrowsecurity from pg_class where oid = 'public.web_planner_items'::regclass),
--          (select count(*) from pg_policies where schemaname = 'public' and tablename = 'web_planner_items'),
--          has_table_privilege('anon', 'public.web_planner_items', 'SELECT');
--
-- The guard can be called by the role the panel signs in as - true:
--
--   select has_function_privilege('authenticated', 'private.is_admin()', 'EXECUTE');
--
-- The trigger runs as its caller and is on the table - false (prosecdef), 1:
--
--   select (select prosecdef from pg_proc where oid = 'private.web_planner_items_touch_updated_at()'::regprocedure),
--          (select count(*) from pg_trigger
--            where tgrelid = 'public.web_planner_items'::regclass
--              and tgname = 'web_planner_items_touch_updated_at');
--
-- Only the developer's own account should be able to use the table:
--
--   select user_id from public.profile_private where is_admin;

notify pgrst, 'reload schema';
