-- Import with AI: a fourth counter next to Ask FitVen's three tiers.
--
-- The contract is docs/AI-IMPORT.md. The edge function import-fitven reads a
-- pasted text or a file with the AI provider and gives the app a preview to
-- save; this is the part the database keeps: how many imports a person has
-- made this month, and the limit.
--
-- An import is counted in public.ai_usage as the tier 'import', so the claim,
-- the refund and the month are Ask FitVen's own functions
-- (20261026090000_ask-fitven.sql, which has to have run first): the limit is
-- in public.ai_tier_limit - change the number there, no new app build - and
-- public.ai_claim_question('import') counts one and refuses past it.
--
-- And a cap in money, on top of the count: what one person's imports may cost
-- in a month (public.ai_import_money below holds the numbers). An import that
-- gave nothing is given back in the count, but the AI provider was still paid
-- for reading it - without the cap, a file that fails could be sent for ever.
--
--   Before the paid call the edge function reserves the most one import can
--   cost. After it, the reservation is set to what the call did cost. A call
--   that dies without saying what it cost keeps its reservation.
--
-- The amounts are in public.ai_import_cost, one row per paid call. Nobody but
-- the service role can reach them: the app is only told whether there is room
-- for another import (`available`), never an amount.
--
-- Idempotent: create if not exists, drop constraint if exists, create or replace. One transaction
-- with a lock timeout: a busy moment makes it give up rather than queue behind
-- a live session; run it again.

begin;

set local lock_timeout = '5s';

alter table public.ai_usage drop constraint if exists ai_usage_tier_check;
alter table public.ai_usage
  add constraint ai_usage_tier_check
  check (tier in ('haiku', 'sonnet', 'opus', 'import'));

-- Ask FitVen's limits, unchanged, and three imports a month.
create or replace function public.ai_tier_limit(p_tier text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_tier
    when 'haiku' then 10
    when 'sonnet' then 5
    when 'opus' then 2
    when 'import' then 3
  end;
$$;

/* -------------------------------------------------------------- the money -- */

-- One row per paid call, in millionths of a US dollar (the provider's
-- currency). Deleted with the account: cascade, and private.purge_user_data
-- finds every public table with a user_id.
create table if not exists public.ai_import_cost (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references public.profiles(id) on delete cascade,
  month       date        not null,
  cost        bigint      not null check (cost >= 0),
  settled_at  timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists ai_import_cost_user_month_idx
  on public.ai_import_cost (user_id, month);

alter table public.ai_import_cost enable row level security;
revoke all on public.ai_import_cost from public, anon, authenticated;

-- The two numbers, in millionths of a dollar. Change them here; no new build.
--   cap:     20 kr per person per month, at 7.50 kr to the dollar - set high on
--            purpose, so the real amount in kroner stays under 20 when the
--            dollar rises. VAT is not in it.
--            (Danmarks Nationalbank, 22 Dec 2026: 6.99 kr.)
--   reserve: the most one import can cost (cost.ts worstCaseCost: 0.494
--            dollars, 3.71 kr), rounded up. scripts/test-ai-import-edge.js
--            fails if an import can cost more than this.
create or replace function public.ai_import_money()
returns table (cap bigint, reserve bigint)
language sql
immutable
set search_path = ''
as $$
  select floor(20 / 7.50 * 1000000)::bigint, 500000::bigint;
$$;

create or replace function public.ai_import_spent(p_user uuid, p_month date)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(spent.cost), 0)::bigint
  from public.ai_import_cost spent
  where spent.user_id = p_user and spent.month = p_month;
$$;

-- Reserves the cost of one import: its id, or null when it could take the
-- month past the cap. The lock makes two at once wait for each other, so both
-- cannot see room for one.
create or replace function public.ai_import_reserve(p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month date := public.ai_month();
  v_cap bigint;
  v_reserve bigint;
  v_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai_import_cost:' || p_user::text, 0));

  select money.cap, money.reserve into v_cap, v_reserve from public.ai_import_money() money;

  if public.ai_import_spent(p_user, v_month) + v_reserve > v_cap then
    return null;
  end if;

  insert into public.ai_import_cost (user_id, month, cost)
  values (p_user, v_month, v_reserve)
  returning id into v_id;

  return v_id;
end;
$$;

-- Sets a reservation to what the call cost. Once: a second time changes
-- nothing. The row keeps the month it was reserved in.
create or replace function public.ai_import_settle(p_id uuid, p_cost bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_cost is null or p_cost < 0 then
    raise exception 'bad cost' using errcode = '22023';
  end if;

  update public.ai_import_cost
  set cost = p_cost, settled_at = now()
  where id = p_id and settled_at is null;

  return found;
end;
$$;

/* -------------------------------------------------------------- the usage -- */

-- This month's imports for the caller: { month, used, limit, available }.
-- available is false when the imports are used, or when the month's money is.
create or replace function public.ai_import_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_month date := public.ai_month();
  v_limit integer := public.ai_tier_limit('import');
  v_used integer;
  v_room boolean;
begin
  if v_user is null then
    return null;
  end if;

  v_used := coalesce((select usage.questions from public.ai_usage usage
                      where usage.user_id = v_user and usage.month = v_month and usage.tier = 'import'), 0);

  select public.ai_import_spent(v_user, v_month) + money.reserve <= money.cap
  into v_room
  from public.ai_import_money() money;

  return jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM'),
    'used', v_used,
    'limit', v_limit,
    'available', v_used < v_limit and v_room
  );
end;
$$;

revoke all on function public.ai_tier_limit(text) from public, anon;
revoke all on function public.ai_import_usage() from public, anon;
revoke all on function public.ai_import_money() from public, anon, authenticated;
revoke all on function public.ai_import_spent(uuid, date) from public, anon, authenticated;
revoke all on function public.ai_import_reserve(uuid) from public, anon, authenticated;
revoke all on function public.ai_import_settle(uuid, bigint) from public, anon, authenticated;

grant execute on function public.ai_tier_limit(text) to authenticated;
grant execute on function public.ai_import_usage() to authenticated;
-- The edge function only: a person who could settle could spend for ever.
grant execute on function public.ai_import_reserve(uuid) to service_role;
grant execute on function public.ai_import_settle(uuid, bigint) to service_role;

commit;
