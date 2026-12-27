-- A treadmill workout's plan in the cloud: its warm-up, intervals, rests and
-- cool-down, and how far each got. Not run yet.
--
-- Run after:
--   supabase/migrations/20261220090000_a-treadmill-workout-type.sql
-- A plan points at its workout, and a treadmill workout only reaches the
-- cloud once the catalog has the type.
--
-- Why a table of its own. On the phone the plan is rows in the Run table,
-- which has never been in the cloud: a run's and a walk's rows stay on the
-- phone. The treadmill's are what a second phone, or a copy of the workout,
-- needs to run the same intervals, so they go up - as one row per workout,
-- with the rows as a list in `steps`, written whole every time the plan
-- changes (src/Services/cloudSync/treadmillPlanSync.js, the shape in
-- src/Utils/treadmillPlanSnapshot.js). Distances are kilometres with
-- decimals, which jsonb keeps as they are.
--
-- Until this has run the app sends nothing and keeps the plans marked on the
-- phone; they go up with the first push after it has.
--
-- Owner only: nobody else reads a plan. Deleting the workout deletes its plan,
-- and deleting the account deletes the workouts.

begin;

create table if not exists public.treadmill_plan (
  workout_type_instance_id bigint      primary key
                                       references public.workout_type_instance(id) on delete cascade,
  user_id                  uuid        not null references public.profiles(id) on delete cascade,
  format                   smallint    not null default 1 check (format >= 1),
  steps                    jsonb       not null default '[]'::jsonb
                                       check (jsonb_typeof(steps) = 'array'
                                              and jsonb_array_length(steps) <= 200),
  updated_at               timestamptz not null default timezone('utc', now())
);

create index if not exists treadmill_plan_user_idx
  on public.treadmill_plan (user_id);

comment on table public.treadmill_plan is
  'A treadmill workout''s plan and progress, the phone''s Run rows as a list. Owner only.';

alter table public.treadmill_plan enable row level security;

revoke all on public.treadmill_plan from anon, authenticated;
grant select, insert, update on public.treadmill_plan to authenticated;

drop policy if exists "Users can read their own treadmill plans" on public.treadmill_plan;
create policy "Users can read their own treadmill plans"
on public.treadmill_plan
for select
to authenticated
using ((select auth.uid()) = user_id);

-- A plan can only be written for one's own workout.
drop policy if exists "Users can record their own treadmill plans" on public.treadmill_plan;
create policy "Users can record their own treadmill plans"
on public.treadmill_plan
for insert
to authenticated
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1
    from public.workout_type_instance workout
    where workout.id = public.treadmill_plan.workout_type_instance_id
      and workout.user_id = (select auth.uid())
  )
);

drop policy if exists "Users can change their own treadmill plans" on public.treadmill_plan;
create policy "Users can change their own treadmill plans"
on public.treadmill_plan
for update
to authenticated
using ((select auth.uid()) = user_id)
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1
    from public.workout_type_instance workout
    where workout.id = public.treadmill_plan.workout_type_instance_id
      and workout.user_id = (select auth.uid())
  )
);

-- updated_at is the server's time, whatever the phone sent.
create or replace function public.treadmill_plan_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists treadmill_plan_touch on public.treadmill_plan;
create trigger treadmill_plan_touch
before insert or update on public.treadmill_plan
for each row execute function public.treadmill_plan_touch();

commit;
