-- Settings the app reads from the server, so something can be turned off for
-- everybody without a new version. The first one is which Home people get.
-- Not run yet.
--
-- Run after nothing: it stands alone.
--
-- What it makes: public.app_setting, one row for each setting. Everybody signed
-- in can read it; nobody can write to it from the app. It holds nothing about
-- anybody.
--
-- What it changes when it is run: nothing people can see. The row 'home' starts as
-- 'auto', which means "what the app's own version says". The app keeps the last
-- answer on the phone, never waits for it, and works without this table.
--
-- Afterwards, in the SQL editor:
--   everybody back to the old Home, from the next time they open the app twice
--   (the first start fetches the answer, the next one follows it):
--     update public.app_setting set value = 'old' where key = 'home';
--   the app decides for itself again:
--     update public.app_setting set value = 'auto' where key = 'home';
--   the new Home for everybody, only in a version built to ask for it
--   (SHOP_RELEASE = "server" in src/Utils/homeChoice.js):
--     update public.app_setting set value = 'new' where key = 'home';
--
-- To undo the whole file: drop table public.app_setting;
--
-- Safe to run twice: a value that has been changed since is left alone.
begin;

create table if not exists public.app_setting (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now(),
  constraint app_setting_home_valid
    check (key <> 'home' or value in ('auto', 'old', 'new'))
);

comment on table public.app_setting is
  'Settings the app reads at start. Read by everybody signed in, written only in the SQL editor.';

alter table public.app_setting enable row level security;

revoke all on table public.app_setting from public, anon, authenticated;
grant select on table public.app_setting to authenticated;

drop policy if exists app_setting_read on public.app_setting;
create policy app_setting_read
  on public.app_setting
  for select
  to authenticated
  using (true);

insert into public.app_setting (key, value)
values ('home', 'auto')
on conflict (key) do nothing;

commit;
