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
-- An account that has never had a row in profile_private would get its first one after
-- this and look new. So each of them gets an empty row here, in between the two
-- statements: only the account's id and the column's own defaults. An empty row says the
-- same as no row everywhere it is read: no terms accepted, never opened, no centre, no
-- split, music not shared. They are asked for the terms exactly as before. It happens
-- only when the column is made, so running the file again does not turn accounts that
-- have signed up since into old ones. An account made just before, that has not
-- accepted the terms yet, counts as old too.
--
-- A row here needs one in profiles. Every account has had that since it was made
-- (on_auth_user_created), so none should be without. If one is, the file stops, changes
-- nothing and says how many. To look beforehand:
--   select count(*) from auth.users u
--   where not exists (select 1 from public.profiles p where p.id = u.id);
--
-- Who can see it: the owner only, by the policies and grants the table already has. An
-- older version of the app does not know the column and leaves it alone. The app
-- works without this file: the first start is then shown to nobody.
--
-- Afterwards, this should count every row as "null" and none as 'pending':
--   select onboarding_state, count(*) from public.profile_private group by 1;
-- And this, run at once, should count none (later it counts new accounts that have not
-- accepted the terms yet):
--   select count(*) from auth.users u
--   where not exists (select 1 from public.profile_private p where p.user_id = u.id);
--
-- To stop showing it to new accounts, without a new version:
--   alter table public.profile_private alter column onboarding_state drop default;
--
-- Safe to run twice: a column that is there is left as it is. It gives up after five
-- seconds if the table is busy, and has then changed nothing; run it again.
begin;

set local lock_timeout = '5s';

do $$
declare
  without_profile bigint;
begin
  if exists (
    select 1
    from pg_catalog.pg_attribute
    where attrelid = 'public.profile_private'::regclass
      and attname = 'onboarding_state'
      and not attisdropped
  ) then
    return;
  end if;

  alter table public.profile_private
    add column onboarding_state text;

  -- Everybody from before this file, also those who never had a row.
  insert into public.profile_private (user_id)
  select profile.id
  from public.profiles as profile
  on conflict (user_id) do nothing;

  select count(*)
  into without_profile
  from auth.users as account
  where not exists (
    select 1
    from public.profiles as profile
    where profile.id = account.id
  );

  if without_profile > 0 then
    raise exception 'Nothing was changed: % account(s) have no row in public.profiles, and would be taken for new ones.', without_profile;
  end if;
end
$$;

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
