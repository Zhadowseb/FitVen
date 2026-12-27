-- The account's own word for whether it has been through the first start of the app.
-- Not run yet.
--
-- Run after 20260916140000_terms-of-use.sql. Run it just before the version that has the
-- first start comes out. Not after: until it has run, that version asks for the column
-- at every start and gets no answer it can keep. And not long before: whoever signs up
-- from then on is shown the first start when they update, also when they have used the
-- app for a while.
--
-- What it makes: profile_private.onboarding_state.
--   null      an account from before this file: never shown the first start
--   'pending' a new account: shown it, after the terms have been accepted
--   'done'    finished or skipped, on any phone
--
-- The column is added WITHOUT a default and gets one afterwards, in two statements.
-- That order is the whole point: in one statement every existing row would become
-- 'pending' too, and everybody would be shown it.
--
-- One exception, on purpose not handled here: an account that has never had a row in
-- profile_private gets its first one after this, and looks new. How many there are:
--   select count(*) from auth.users u
--   where not exists (select 1 from public.profile_private p where p.user_id = u.id);
--
-- Who can see it: the owner only, by the policies and grants the table already has. An
-- older version of the app does not know the column and leaves it alone. The app
-- works without this file: the first start is then shown to nobody.
--
-- Afterwards, this should count every row as "null" and none as 'pending':
--   select onboarding_state, count(*) from public.profile_private group by 1;
--
-- To stop showing it to new accounts, without a new version:
--   alter table public.profile_private alter column onboarding_state drop default;
--
-- Safe to run twice: a column that is there is left as it is. It gives up after five
-- seconds if the table is busy, and has then changed nothing; run it again.
begin;

set local lock_timeout = '5s';

alter table public.profile_private
  add column if not exists onboarding_state text;

alter table public.profile_private
  alter column onboarding_state set default 'pending';

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'profile_private_onboarding_state_known'
      and conrelid = 'public.profile_private'::regclass
  ) then
    alter table public.profile_private
      add constraint profile_private_onboarding_state_known
      check (onboarding_state is null or onboarding_state in ('pending', 'done'));
  end if;
end
$$;

comment on column public.profile_private.onboarding_state is
  'The first start of the app: null for an account from before it, pending until finished or skipped, then done.';

commit;
