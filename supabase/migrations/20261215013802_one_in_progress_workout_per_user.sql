-- Keep status changes from creating two active workouts for the same user.
create unique index if not exists workouts_one_in_progress_per_user
  on public.workouts (user_id)
  where status = 'in_progress';
