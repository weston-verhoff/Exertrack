create table public.template_groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  archived_at timestamptz,
  sort_order bigint not null,
  constraint template_groups_name_check check (
    name = btrim(name) and char_length(name) between 1 and 100
  )
);

create index template_groups_user_status_order_idx
  on public.template_groups (user_id, archived_at, sort_order, id);

alter table public.templates
  add column group_id uuid references public.template_groups(id) on delete set null;

create index templates_user_group_order_idx
  on public.templates (user_id, group_id, sort_order, id);

alter table public.template_groups enable row level security;

revoke all on table public.template_groups from public, anon, authenticated;
grant select, insert, update, delete on table public.template_groups to authenticated;
grant all on table public.template_groups to service_role;

create policy "Users can read own template groups"
  on public.template_groups for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users can create own template groups"
  on public.template_groups for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "Users can update own template groups"
  on public.template_groups for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users can delete own template groups"
  on public.template_groups for delete to authenticated
  using (user_id = (select auth.uid()));

-- Deferred checks allow a whole group and its members to change status in one transaction.
create function public.check_template_group_member()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  member record;
  parent_group record;
begin
  select user_id, group_id, archived_at into member
  from public.templates where id = new.id;
  if not found or member.group_id is null then return null; end if;

  select user_id, archived_at into parent_group
  from public.template_groups where id = member.group_id;
  if not found then
    raise exception 'Template group not found.';
  end if;
  if parent_group.user_id is distinct from member.user_id
    or (parent_group.archived_at is null) is distinct from (member.archived_at is null)
  then
    raise exception 'Template and group must share an owner and archive status.';
  end if;
  return null;
end;
$$;

create constraint trigger template_group_member_check
  after insert or update of group_id, archived_at, user_id on public.templates
  deferrable initially deferred
  for each row execute function public.check_template_group_member();

create function public.check_template_group_status()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.templates as template
    join public.template_groups as parent_group on parent_group.id = template.group_id
    where parent_group.id = new.id
      and (
        template.user_id is distinct from parent_group.user_id
        or (template.archived_at is null) is distinct from (parent_group.archived_at is null)
      )
  ) then
    raise exception 'Template and group must share an owner and archive status.';
  end if;
  return null;
end;
$$;

create constraint trigger template_group_status_check
  after update of archived_at, user_id on public.template_groups
  deferrable initially deferred
  for each row execute function public.check_template_group_status();

create function public.save_template_group(
  target_group_id uuid,
  group_name text,
  selected_template_ids uuid[],
  target_archived boolean
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  saved_group_id uuid := target_group_id;
  existing_group public.template_groups%rowtype;
  valid_count integer;
begin
  if current_user_id is null then raise exception 'Authentication is required.'; end if;
  if group_name is null or btrim(group_name) = '' or char_length(btrim(group_name)) > 100 then
    raise exception 'Group name must be between 1 and 100 characters.';
  end if;
  selected_template_ids := coalesce(selected_template_ids, '{}'::uuid[]);
  if cardinality(selected_template_ids) <> (
    select count(distinct id) from unnest(selected_template_ids) as selected(id)
  ) or array_position(selected_template_ids, null) is not null then
    raise exception 'Select each template only once.';
  end if;

  if target_group_id is null then
    if cardinality(selected_template_ids) = 0 then
      raise exception 'Select at least one template to create a group.';
    end if;
  else
    select * into existing_group from public.template_groups
    where id = target_group_id and user_id = current_user_id for update;
    if not found then raise exception 'Group not found.'; end if;
    if (existing_group.archived_at is not null) is distinct from target_archived then
      raise exception 'Group status changed. Reload and try again.';
    end if;
  end if;

  perform 1 from public.templates
  where id = any(selected_template_ids) and user_id = current_user_id for update;
  select count(*) into valid_count from public.templates
  where id = any(selected_template_ids)
    and user_id = current_user_id
    and (archived_at is not null) = target_archived
    and (group_id is null or group_id = target_group_id);
  if valid_count <> cardinality(selected_template_ids) then
    raise exception 'Selected templates must be ungrouped and in the same view.';
  end if;

  if target_group_id is null then
    insert into public.template_groups (user_id, name, archived_at, sort_order)
    values (
      current_user_id,
      btrim(group_name),
      case when target_archived then now() else null end,
      (
        select coalesce(max(sort_order), 0) + 1024
        from public.template_groups
        where user_id = current_user_id
          and (archived_at is not null) = target_archived
      )
    ) returning id into saved_group_id;
  else
    update public.template_groups set name = btrim(group_name)
    where id = target_group_id and user_id = current_user_id;
  end if;

  with removed as (
    select id, row_number() over (order by sort_order, id) as position
    from public.templates
    where group_id = saved_group_id
      and user_id = current_user_id
      and not (id = any(selected_template_ids))
  ), base as (
    select coalesce(max(sort_order), 0) as position
    from public.templates
    where user_id = current_user_id
      and group_id is null
      and (archived_at is not null) = target_archived
  )
  update public.templates as template
  set group_id = null, sort_order = base.position + removed.position * 1024
  from removed cross join base
  where template.id = removed.id;

  update public.templates as template
  set group_id = saved_group_id, sort_order = selected.position * 1024
  from unnest(selected_template_ids) with ordinality as selected(id, position)
  where template.id = selected.id and template.user_id = current_user_id;

  return saved_group_id;
end;
$$;

create function public.delete_template_group(target_group_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  existing_group public.template_groups%rowtype;
begin
  if current_user_id is null then raise exception 'Authentication is required.'; end if;
  select * into existing_group from public.template_groups
  where id = target_group_id and user_id = current_user_id for update;
  if not found then raise exception 'Group not found.'; end if;

  with removed as (
    select id, row_number() over (order by sort_order, id) as position
    from public.templates
    where group_id = target_group_id and user_id = current_user_id
  ), base as (
    select coalesce(max(sort_order), 0) as position
    from public.templates
    where user_id = current_user_id
      and group_id is null
      and (archived_at is not null) = (existing_group.archived_at is not null)
  )
  update public.templates as template
  set group_id = null, sort_order = base.position + removed.position * 1024
  from removed cross join base
  where template.id = removed.id;

  delete from public.template_groups
  where id = target_group_id and user_id = current_user_id;
end;
$$;

create function public.set_template_group_archived(target_group_id uuid, target_archived boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  existing_group public.template_groups%rowtype;
  next_position bigint;
  next_archived_at timestamptz;
begin
  if current_user_id is null then raise exception 'Authentication is required.'; end if;
  select * into existing_group from public.template_groups
  where id = target_group_id and user_id = current_user_id for update;
  if not found then raise exception 'Group not found.'; end if;
  if (existing_group.archived_at is not null) = target_archived then return; end if;

  select coalesce(max(sort_order), 0) + 1024 into next_position
  from public.template_groups
  where user_id = current_user_id
    and (archived_at is not null) = target_archived;
  next_archived_at := case when target_archived then now() else null end;

  update public.template_groups
  set archived_at = next_archived_at, sort_order = next_position
  where id = target_group_id and user_id = current_user_id;
  update public.templates
  set archived_at = next_archived_at
  where group_id = target_group_id and user_id = current_user_id;
end;
$$;

create function public.reorder_template_groups(
  target_archived boolean,
  ordered_group_ids uuid[]
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  expected_count integer;
begin
  if current_user_id is null then raise exception 'Authentication is required.'; end if;
  ordered_group_ids := coalesce(ordered_group_ids, '{}'::uuid[]);
  select count(*) into expected_count from public.template_groups
  where user_id = current_user_id and (archived_at is not null) = target_archived;
  if cardinality(ordered_group_ids) <> expected_count
    or array_position(ordered_group_ids, null) is not null
    or (select count(distinct id) from unnest(ordered_group_ids) as requested(id)) <> expected_count
    or exists (
      select 1 from unnest(ordered_group_ids) as requested(id)
      left join public.template_groups as parent_group
        on parent_group.id = requested.id
        and parent_group.user_id = current_user_id
        and (parent_group.archived_at is not null) = target_archived
      where parent_group.id is null
    )
  then raise exception 'The order must include every group in this view exactly once.';
  end if;

  update public.template_groups as parent_group
  set sort_order = requested.position * 1024
  from unnest(ordered_group_ids) with ordinality as requested(id, position)
  where parent_group.id = requested.id and parent_group.user_id = current_user_id;
end;
$$;

create function public.reorder_template_scope(
  target_group_id uuid,
  target_archived boolean,
  ordered_template_ids uuid[]
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  expected_count integer;
begin
  if current_user_id is null then raise exception 'Authentication is required.'; end if;
  ordered_template_ids := coalesce(ordered_template_ids, '{}'::uuid[]);
  if target_group_id is not null and not exists (
    select 1 from public.template_groups
    where id = target_group_id and user_id = current_user_id
      and (archived_at is not null) = target_archived
  ) then raise exception 'Group not found in this view.';
  end if;

  select count(*) into expected_count from public.templates
  where user_id = current_user_id
    and group_id is not distinct from target_group_id
    and (archived_at is not null) = target_archived;
  if cardinality(ordered_template_ids) <> expected_count
    or array_position(ordered_template_ids, null) is not null
    or (select count(distinct id) from unnest(ordered_template_ids) as requested(id)) <> expected_count
    or exists (
      select 1 from unnest(ordered_template_ids) as requested(id)
      left join public.templates as template
        on template.id = requested.id
        and template.user_id = current_user_id
        and template.group_id is not distinct from target_group_id
        and (template.archived_at is not null) = target_archived
      where template.id is null
    )
  then raise exception 'The order must include every template in this section exactly once.';
  end if;

  update public.templates as template
  set sort_order = requested.position * 1024
  from unnest(ordered_template_ids) with ordinality as requested(id, position)
  where template.id = requested.id and template.user_id = current_user_id;
end;
$$;

revoke all on function public.save_template_group(uuid, text, uuid[], boolean) from public, anon;
revoke all on function public.delete_template_group(uuid) from public, anon;
revoke all on function public.set_template_group_archived(uuid, boolean) from public, anon;
revoke all on function public.reorder_template_groups(boolean, uuid[]) from public, anon;
revoke all on function public.reorder_template_scope(uuid, boolean, uuid[]) from public, anon;

grant execute on function public.save_template_group(uuid, text, uuid[], boolean) to authenticated, service_role;
grant execute on function public.delete_template_group(uuid) to authenticated, service_role;
grant execute on function public.set_template_group_archived(uuid, boolean) to authenticated, service_role;
grant execute on function public.reorder_template_groups(boolean, uuid[]) to authenticated, service_role;
grant execute on function public.reorder_template_scope(uuid, boolean, uuid[]) to authenticated, service_role;
