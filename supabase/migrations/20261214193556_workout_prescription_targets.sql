-- Preserve each planned target when a workout enters execution mode.
-- Existing workouts retain null targets and continue to use their current set values.
alter table public.workout_sets
  add column if not exists target_reps integer,
  add column if not exists target_weight numeric,
  add column if not exists target_duration_seconds numeric,
  add column if not exists target_distance_value numeric;
