-- The language a phone shows the app in, on its push token, so that the
-- "workout started" push reaches each follower in their own language.
-- Not run yet.
--
-- Run after 20261220090000_a-treadmill-workout-type.sql. That is the order,
-- not a dependency: it only adds a column to public.push_tokens
-- (20260609112711_push-notifications.sql), which is live.
--
-- Why it is needed. The language lives only on the phone (the language
-- setting under Profile, or the phone's own when it is left on "system"), so
-- send-workout-started-notification wrote every push in English. The app now
-- sends its language with every token registration - at sign-in, on every
-- return to the foreground and when the language is changed - and
-- manage-push-token stores it here. The push function reads it with the
-- tokens, writes one push per language, and writes each follower's
-- notification history row in the language of the phone they used last.
--
-- Null means a phone that has not said: an app from before this change, or a
-- phone that has not registered since the migration. It reads English, which
-- is what every push said until now.
--
-- Run it BEFORE deploying the two functions that use it:
--   supabase functions deploy manage-push-token
--   supabase functions deploy send-workout-started-notification
-- Both still work if they reach the database first - manage-push-token
-- registers the phone without its language, and the push function asks for
-- the tokens again without the column and sends in English - but no push is
-- in anybody's language until this has run.
--
-- Safe to run twice: the column is added if it is missing, and the check only
-- if it is not there yet.
begin;

alter table public.push_tokens
  add column if not exists language text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'push_tokens_language_valid'
      and conrelid = 'public.push_tokens'::regclass
  ) then
    alter table public.push_tokens
      add constraint push_tokens_language_valid
      check (language is null or language in ('en', 'da', 'sv', 'nb', 'de', 'fr', 'es'));
  end if;
end $$;

comment on column public.push_tokens.language is
  'The language the app is shown in on this phone (en, da, sv, nb, de, fr, es), sent by the app with every registration. Null reads English.';

commit;
