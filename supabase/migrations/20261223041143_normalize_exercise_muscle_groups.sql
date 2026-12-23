-- Keep the muscle-group vocabulary canonical without changing exercise IDs or names.
create or replace function public.normalize_muscle_group(value text)
returns text
language sql
immutable
strict
set search_path = ''
as $$
  select upper(left(cleaned, 1)) || substr(cleaned, 2)
  from (
    select lower(btrim(regexp_replace(value, '[[:space:]]+', ' ', 'g'))) as cleaned
  ) normalized;
$$;

create or replace function public.normalize_exercise_muscle_group()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.target_muscle := public.normalize_muscle_group(new.target_muscle);
  return new;
end;
$$;

drop trigger if exists normalize_exercise_muscle_group on public.exercises;
create trigger normalize_exercise_muscle_group
before insert or update of target_muscle on public.exercises
for each row execute function public.normalize_exercise_muscle_group();

update public.exercises
set target_muscle = public.normalize_muscle_group(target_muscle)
where target_muscle is distinct from public.normalize_muscle_group(target_muscle);
