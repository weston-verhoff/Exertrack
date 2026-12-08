alter table public.workouts
  add column if not exists notes text;

comment on column public.workouts.notes is
  'Free-form notes for this workout.';
