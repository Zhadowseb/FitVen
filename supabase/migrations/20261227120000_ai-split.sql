-- Split recognition with AI: how many times a month a person may use it, and
-- what it cost. NOT RUN YET. The contract is docs/AI-SPLIT.md.
--
-- Run after 20261026090000_ask-fitven.sql: it uses public.ai_month() and the
-- person's yes in public.ai_consent. It has its own table and its own limit on
-- purpose. Ask FitVen's public.ai_tier_limit is also replaced by
-- 20261221120000_ai-import.sql, and two files that both replace one function
-- undo each other when they are run in the other order. This one can be run
-- before or after that.
--
-- Two limits a month (public.ai_split_limits - change the numbers there, no
-- new app build):
--   uses      an answer the person got. Given back when there was none.
--   attempts  every paid call. Never given back, so a request that fails every
--             time cannot be sent for ever.
-- The attempts are what holds the money: one call can cost at most about 0.13
-- dollars with the function's own limits (docs/AI-SPLIT.md).
--
-- One row per person per month, deleted with the account: cascade, and
-- private.purge_user_data finds every public table with a user_id. Only the
-- functions below reach it.
--
-- Idempotent, in one transaction with a lock timeout.

begin;

set local lock_timeout = '5s';

create table if not exists public.ai_split_use (
  user_id  uuid    not null references public.profiles(id) on delete cascade,
  month    date    not null,
  used     integer not null default 0 check (used >= 0),
  attempts integer not null default 0 check (attempts >= 0),
  -- Millionths of a US dollar, the provider's currency.
  cost     bigint  not null default 0 check (cost >= 0),
  primary key (user_id, month)
);

alter table public.ai_split_use enable row level security;
revoke all on public.ai_split_use from public, anon, authenticated;

create or replace function public.ai_split_limits()
returns table (uses integer, attempts integer)
language sql
immutable
set search_path = ''
as $$
  select 5, 10;
$$;

-- This month for the caller: { month, used, limit, available }.
create or replace function public.ai_split_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_month date := public.ai_month();
  v_used integer;
  v_attempts integer;
  v_limits record;
begin
  if v_user is null then
    return null;
  end if;

  select limits.uses, limits.attempts into v_limits from public.ai_split_limits() limits;
  select mine.used, mine.attempts into v_used, v_attempts
  from public.ai_split_use mine
  where mine.user_id = v_user and mine.month = v_month;

  return jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM'),
    'used', coalesce(v_used, 0),
    'limit', v_limits.uses,
    'available', coalesce(v_used, 0) < v_limits.uses and coalesce(v_attempts, 0) < v_limits.attempts
  );
end;
$$;

-- Counts one use for the caller, in one statement, so two at once cannot both
-- slip under the limit. The usage above, and { allowed }.
create or replace function public.ai_split_claim()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_limits record;
  v_allowed boolean;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;

  select limits.uses, limits.attempts into v_limits from public.ai_split_limits() limits;

  insert into public.ai_split_use as mine (user_id, month, used, attempts)
  values (v_user, public.ai_month(), 1, 1)
  on conflict (user_id, month)
  do update set used = mine.used + 1, attempts = mine.attempts + 1
    where mine.used < v_limits.uses and mine.attempts < v_limits.attempts;

  v_allowed := found;

  return public.ai_split_usage() || jsonb_build_object('allowed', v_allowed);
end;
$$;

-- After the call: what it cost, and the use given back when there was no
-- answer. The edge function only, with the service role. p_month is the month
-- the claim was made in.
create or replace function public.ai_split_finish(p_user uuid, p_month date, p_cost bigint, p_give_back boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ai_split_use mine
  set cost = mine.cost + greatest(coalesce(p_cost, 0), 0),
      used = greatest(mine.used - case when p_give_back then 1 else 0 end, 0)
  where mine.user_id = p_user and mine.month = p_month;
end;
$$;

revoke all on function public.ai_split_limits() from public, anon, authenticated;
revoke all on function public.ai_split_usage() from public, anon;
revoke all on function public.ai_split_claim() from public, anon;
revoke all on function public.ai_split_finish(uuid, date, bigint, boolean) from public, anon, authenticated;

grant execute on function public.ai_split_usage() to authenticated;
grant execute on function public.ai_split_claim() to authenticated;
grant execute on function public.ai_split_finish(uuid, date, bigint, boolean) to service_role;

commit;
