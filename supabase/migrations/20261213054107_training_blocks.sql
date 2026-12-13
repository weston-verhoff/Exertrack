create extension if not exists btree_gist;

create table public.training_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 120),
  phase text not null check (phase in ('fat_loss', 'maintenance', 'mass_gaining')),
  start_date date not null,
  planned_end_date date not null,
  effective_end_date date,
  template_snapshots jsonb not null default '[]'::jsonb check (jsonb_typeof(template_snapshots) = 'array'),
  priority_muscles text[] not null default '{}',
  planning_notes text not null default '',
  retrospective_notes text not null default '',
  weekly_rate_kg numeric(8, 4),
  starting_weight_kg numeric(8, 3) check (starting_weight_kg > 0),
  anchor_source text check (anchor_source in ('manual', 'ema')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (planned_end_date >= start_date),
  check (effective_end_date is null or effective_end_date between start_date and planned_end_date),
  check ((starting_weight_kg is null) = (anchor_source is null)),
  check (weekly_rate_kg is null or (phase = 'fat_loss' and weekly_rate_kg <= 0) or (phase = 'mass_gaining' and weekly_rate_kg >= 0) or (phase = 'maintenance' and weekly_rate_kg = 0)),
  constraint training_blocks_no_overlap exclude using gist (
    user_id with =,
    daterange(start_date, coalesce(effective_end_date, planned_end_date) + 1, '[)') with &&
  )
);

create index training_blocks_user_dates_idx on public.training_blocks(user_id, start_date, planned_end_date);

create table public.training_block_segments (
  id uuid primary key default gen_random_uuid(),
  block_id uuid not null references public.training_blocks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  anchor_date date not null,
  anchor_weight_kg numeric(8, 3) not null check (anchor_weight_kg > 0),
  rate_kg_per_week numeric(8, 4) not null,
  end_date date not null,
  superseded_at timestamptz,
  created_at timestamptz not null default now(),
  check (end_date >= anchor_date)
);
create index training_block_segments_timeline_idx on public.training_block_segments(block_id, anchor_date, created_at);

create function public.check_training_block_segment_owner() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.training_blocks where id = new.block_id and user_id = new.user_id) then
    raise exception 'Training block and trajectory must have the same owner.';
  end if;
  return new;
end;
$$;
create trigger training_block_segment_owner before insert or update on public.training_block_segments
for each row execute function public.check_training_block_segment_owner();

alter table public.training_blocks enable row level security;
alter table public.training_block_segments enable row level security;
revoke all on public.training_blocks, public.training_block_segments from public, anon, authenticated;
grant select on public.training_blocks, public.training_block_segments to authenticated;
grant all on public.training_blocks, public.training_block_segments to service_role;
create policy "Read own training blocks" on public.training_blocks for select to authenticated using (user_id = (select auth.uid()));
create policy "Read own trajectory segments" on public.training_block_segments for select to authenticated using (user_id = (select auth.uid()));

-- The RPC is the only authenticated write path. It saves a block and its initial
-- trajectory in one transaction, so a failed validation leaves neither behind.
create function public.save_training_block(target_id uuid, payload jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := (select auth.uid());
  saved_id uuid;
  existing public.training_blocks%rowtype;
  start_on date := (payload->>'start_date')::date;
  end_on date := (payload->>'planned_end_date')::date;
  phase_value text := payload->>'phase';
  rate_value numeric := nullif(payload->>'weekly_rate_kg', '')::numeric;
  weight_value numeric := nullif(payload->>'starting_weight_kg', '')::numeric;
  anchor_value text := payload->>'anchor_source';
  snapshot jsonb;
begin
  if owner_id is null then raise exception 'Authentication required.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 0));
  if start_on is null or end_on is null or end_on < start_on then raise exception 'Choose a valid date range.'; end if;
  if phase_value not in ('fat_loss', 'maintenance', 'mass_gaining') then raise exception 'Choose a phase type.'; end if;
  if (weight_value is null) is distinct from (anchor_value is null) then raise exception 'Starting weight and anchor source must be provided together.'; end if;
  for snapshot in select value from jsonb_array_elements(coalesce(payload->'template_snapshots', '[]'::jsonb)) loop
    if nullif(snapshot->>'name', '') is null then raise exception 'Template names are required.'; end if;
    if snapshot ? 'id' and exists (select 1 from public.templates where id = (snapshot->>'id')::uuid and user_id <> owner_id) then
      raise exception 'Cannot associate another user''s template.';
    end if;
  end loop;
  if target_id is not null then
    select * into existing from public.training_blocks where id = target_id and user_id = owner_id for update;
    if not found then raise exception 'Training block not found.'; end if;
    update public.training_blocks set
      name = btrim(payload->>'name'), phase = phase_value, start_date = start_on,
      planned_end_date = end_on, template_snapshots = coalesce(payload->'template_snapshots', '[]'::jsonb),
      priority_muscles = coalesce(array(select jsonb_array_elements_text(payload->'priority_muscles')), '{}'),
      planning_notes = coalesce(payload->>'planning_notes', ''),
      retrospective_notes = coalesce(payload->>'retrospective_notes', ''),
      weekly_rate_kg = rate_value,
      starting_weight_kg = weight_value,
      anchor_source = anchor_value,
      updated_at = now()
    where id = target_id returning id into saved_id;
    -- Rate changes are prospective. Continue from the previous plan today.
    if rate_value is distinct from existing.weekly_rate_kg and existing.starting_weight_kg is not null and (payload->>'effective_on')::date between start_on and end_on then
      perform public.change_training_block_rate(saved_id, rate_value, (payload->>'effective_on')::date);
    end if;
    if exists (select 1 from public.training_block_segments where block_id = saved_id and anchor_date > end_on) then
      raise exception 'The end date cannot precede a trajectory adjustment.';
    end if;
    if weight_value is null and existing.starting_weight_kg is not null then
      delete from public.training_block_segments where block_id = saved_id;
    else
      update public.training_block_segments set anchor_weight_kg = weight_value
        where block_id = saved_id and anchor_date = existing.start_date and weight_value is distinct from existing.starting_weight_kg;
      update public.training_block_segments set anchor_date = start_on
        where block_id = saved_id and anchor_date = existing.start_date and start_on is distinct from existing.start_date;
    end if;
    update public.training_block_segments set end_date = coalesce(existing.effective_end_date, end_on)
      where block_id = saved_id and end_date = existing.planned_end_date and anchor_date <= end_on;
    if existing.starting_weight_kg is null and weight_value is not null and rate_value is not null then
      insert into public.training_block_segments(block_id, user_id, anchor_date, anchor_weight_kg, rate_kg_per_week, end_date)
      values (saved_id, owner_id, start_on, weight_value, rate_value, end_on);
    elsif weight_value is not null and rate_value is not null and not exists
      (select 1 from public.training_block_segments where block_id = saved_id and superseded_at is null)
    then
      insert into public.training_block_segments(block_id, user_id, anchor_date, anchor_weight_kg, rate_kg_per_week, end_date)
      values (saved_id, owner_id, start_on, weight_value, rate_value, coalesce(existing.effective_end_date, end_on));
    end if;
  else
    insert into public.training_blocks (user_id, name, phase, start_date, planned_end_date, template_snapshots,
      priority_muscles, planning_notes, retrospective_notes, weekly_rate_kg, starting_weight_kg, anchor_source)
    values (owner_id, btrim(payload->>'name'), phase_value, start_on, end_on,
      coalesce(payload->'template_snapshots', '[]'::jsonb),
      coalesce(array(select jsonb_array_elements_text(payload->'priority_muscles')), '{}'),
      coalesce(payload->>'planning_notes', ''), coalesce(payload->>'retrospective_notes', ''), rate_value, weight_value, anchor_value)
    returning id into saved_id;
    if weight_value is not null and rate_value is not null then
      insert into public.training_block_segments (block_id, user_id, anchor_date, anchor_weight_kg, rate_kg_per_week, end_date)
      values (saved_id, owner_id, start_on, weight_value, rate_value, end_on);
    end if;
  end if;
  return saved_id;
end;
$$;

create function public.change_training_block_rate(target_id uuid, new_rate numeric, effective_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := (select auth.uid());
  target public.training_blocks%rowtype;
  previous public.training_block_segments%rowtype;
  continuing_weight numeric;
begin
  select * into target from public.training_blocks where id = target_id and user_id = owner_id for update;
  if not found then raise exception 'Training block not found.'; end if;
  if effective_on < target.start_date or effective_on > coalesce(target.effective_end_date, target.planned_end_date) then return; end if;
  select * into previous from public.training_block_segments where block_id = target_id and anchor_date <= effective_on and superseded_at is null
    order by anchor_date desc, created_at desc limit 1 for update;
  if not found then
    if new_rate is not null and target.starting_weight_kg is not null then
      insert into public.training_block_segments(block_id, user_id, anchor_date, anchor_weight_kg, rate_kg_per_week, end_date)
      values (target_id, owner_id, effective_on, target.starting_weight_kg, new_rate, coalesce(target.effective_end_date, target.planned_end_date));
    end if;
    return;
  end if;
  continuing_weight := previous.anchor_weight_kg + previous.rate_kg_per_week * (effective_on - previous.anchor_date) / 7;
  update public.training_block_segments set end_date = effective_on - 1 where id = previous.id and previous.anchor_date < effective_on;
  if previous.anchor_date = effective_on then update public.training_block_segments set superseded_at = now() where id = previous.id; end if;
  if new_rate is null then return; end if;
  insert into public.training_block_segments(block_id, user_id, anchor_date, anchor_weight_kg, rate_kg_per_week, end_date)
  values (target_id, owner_id, effective_on, continuing_weight, new_rate, coalesce(target.effective_end_date, target.planned_end_date));
end;
$$;

create function public.reset_training_block_trajectory(target_id uuid, anchor_weight numeric, effective_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := (select auth.uid());
  target public.training_blocks%rowtype;
begin
  select * into target from public.training_blocks where id = target_id and user_id = owner_id for update;
  if not found then raise exception 'Training block not found.'; end if;
  if anchor_weight is null or anchor_weight <= 0 or target.weekly_rate_kg is null or effective_on < target.start_date
    or effective_on > coalesce(target.effective_end_date, target.planned_end_date)
    or effective_on not between current_date - 1 and current_date + 1 then
    raise exception 'A valid anchor, rate, and active date are required.';
  end if;
  update public.training_block_segments set superseded_at = now() where block_id = target_id and anchor_date = effective_on and superseded_at is null;
  update public.training_block_segments set end_date = effective_on - 1
    where block_id = target_id and anchor_date < effective_on and end_date >= effective_on and superseded_at is null;
  insert into public.training_block_segments(block_id, user_id, anchor_date, anchor_weight_kg, rate_kg_per_week, end_date)
  values (target_id, owner_id, effective_on, anchor_weight, target.weekly_rate_kg, target.planned_end_date);
end;
$$;

create function public.end_training_block_early(target_id uuid, effective_on date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.training_blocks set effective_end_date = effective_on, updated_at = now()
  where id = target_id and user_id = (select auth.uid()) and start_date <= effective_on and planned_end_date > effective_on
    and effective_end_date is null and effective_on between current_date - 1 and current_date + 1;
  if not found then raise exception 'Active training block not found.'; end if;
  update public.training_block_segments set end_date = effective_on where block_id = target_id and end_date > effective_on;
end;
$$;

create function public.finalize_training_block_anchor(target_id uuid, anchor_weight numeric, effective_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare target public.training_blocks%rowtype;
begin
  select * into target from public.training_blocks where id = target_id and user_id = (select auth.uid()) for update;
  if not found then raise exception 'Training block not found.'; end if;
  if target.starting_weight_kg is not null then return; end if;
  if effective_on < target.start_date or effective_on > current_date + 1 or anchor_weight is null or anchor_weight <= 0 then raise exception 'An eligible starting weight is required.'; end if;
  update public.training_blocks set starting_weight_kg = anchor_weight, anchor_source = 'ema', updated_at = now() where id = target_id;
  if target.weekly_rate_kg is not null then
    insert into public.training_block_segments(block_id, user_id, anchor_date, anchor_weight_kg, rate_kg_per_week, end_date)
    values (target_id, target.user_id, target.start_date, anchor_weight, target.weekly_rate_kg, coalesce(target.effective_end_date, target.planned_end_date));
  end if;
end;
$$;

create function public.delete_training_block(target_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.training_blocks where id = target_id and user_id = (select auth.uid());
  if not found then raise exception 'Training block not found.'; end if;
end;
$$;

revoke all on function public.save_training_block(uuid, jsonb), public.change_training_block_rate(uuid, numeric, date), public.reset_training_block_trajectory(uuid, numeric, date), public.end_training_block_early(uuid, date), public.finalize_training_block_anchor(uuid, numeric, date), public.delete_training_block(uuid) from public, anon;
grant execute on function public.save_training_block(uuid, jsonb), public.reset_training_block_trajectory(uuid, numeric, date), public.end_training_block_early(uuid, date), public.finalize_training_block_anchor(uuid, numeric, date), public.delete_training_block(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
