begin;

insert into auth.users(id, email) values
  ('72000000-0000-0000-0000-000000000001', 'block-a@example.test'),
  ('72000000-0000-0000-0000-000000000002', 'block-b@example.test');

set local role authenticated;
select set_config('request.jwt.claim.sub', '72000000-0000-0000-0000-000000000001', true);

do $$
declare first_id uuid;
begin
  first_id := public.save_training_block(null, '{"name":"Base","phase":"maintenance","start_date":"2027-01-01","planned_end_date":"2027-01-28","weekly_rate_kg":0,"starting_weight_kg":80,"anchor_source":"manual"}'::jsonb);
  perform set_config('test.block_id', first_id::text, true);
  if (select count(*) from public.training_block_segments where block_id = first_id) <> 1 then
    raise exception 'Initial trajectory was not saved atomically.';
  end if;
  begin
    perform public.save_training_block(null, '{"name":"Conflict","phase":"maintenance","start_date":"2027-01-28","planned_end_date":"2027-02-03"}'::jsonb);
    raise exception 'Overlapping block accepted.';
  exception when exclusion_violation then null;
  end;
  perform public.save_training_block(null, '{"name":"Next","phase":"maintenance","start_date":"2027-01-29","planned_end_date":"2027-02-15"}'::jsonb);
  if (select count(*) from public.training_blocks) <> 2 then raise exception 'Consecutive block rejected.'; end if;
end $$;

select set_config('request.jwt.claim.sub', '72000000-0000-0000-0000-000000000002', true);
do $$
begin
  if exists(select 1 from public.training_blocks) or exists(select 1 from public.training_block_segments) then
    raise exception 'Other user can read block data.';
  end if;
  begin
    perform public.delete_training_block(current_setting('test.block_id')::uuid);
    raise exception 'Other user can delete block.';
  exception when raise_exception then
    if sqlerrm <> 'Training block not found.' then raise; end if;
  end;
end $$;

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$
begin
  begin
    perform public.save_training_block(null, '{}'::jsonb);
    raise exception 'Anonymous caller can create a block.';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
