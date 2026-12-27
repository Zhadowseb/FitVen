-- The treadmill workout type (src/Pages/WorkoutPage/WorkoutTypes/Treadmill/).
-- Not run yet.
--
-- Run after 20261026090000_ask-fitven.sql. That is the order, not a
-- dependency: it only adds a row to public.workout_type, which is live.
--
-- Why it is needed. public.workout_type_instance.workout_type is a foreign key
-- to public.workout_type(type) (20260429131030_workout-types.sql). A workout
-- the app saves as "Treadmill" cannot be uploaded until the catalog has that
-- type: the insert is refused with a foreign key error.
--
-- is_active is false on purpose. The app decides which types it offers from
-- its own code (src/Utils/workoutTypeAvailability.js: a development build
-- only, for now), and an app that is out today and reads the catalog should
-- not count a type it cannot open. Turning it on is a later, one-line update
-- the day the treadmill ships.
--
-- Run it before anybody trains on a treadmill in a development build signed
-- in to this project. It changes no existing row.
begin;

insert into public.workout_type (type, display_name, is_active)
values ('Treadmill', 'Treadmill', false)
on conflict (type) do nothing;

commit;
