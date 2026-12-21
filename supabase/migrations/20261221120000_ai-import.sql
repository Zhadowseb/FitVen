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
-- Idempotent: drop constraint if exists, create or replace. One transaction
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

-- This month's imports for the caller: { month, used, limit }.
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
begin
  if v_user is null then
    return null;
  end if;

  return jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM'),
    'used', coalesce((select usage.questions from public.ai_usage usage
                      where usage.user_id = v_user and usage.month = v_month and usage.tier = 'import'), 0),
    'limit', public.ai_tier_limit('import')
  );
end;
$$;

revoke all on function public.ai_tier_limit(text) from public, anon;
revoke all on function public.ai_import_usage() from public, anon;

grant execute on function public.ai_tier_limit(text) to authenticated;
grant execute on function public.ai_import_usage() to authenticated;

commit;
