create function public.delete_opened_resume_bid(w uuid, m uuid, bid uuid, link text)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  selected bid_records%rowtype;
begin
  select b.* into selected
  from bid_records b
  where b.workspace_id = w and b.created_by_member_id = m and b.id = bid
  for update;

  if not found then
    return (
      select a.target_id from audit_logs a
      where a.workspace_id = w and a.actor_member_id = m and a.target_id = bid
        and a.action = 'tracking.bid.deleted'
        and a.metadata @> '{"source":"resume_generator_open"}'::jsonb
      limit 1
    );
  end if;
  if selected.deleted_at is not null or selected.applied_at is not null
    or selected.rejected_at is not null or selected.expired_at is not null
    or (selected.imported_at at time zone 'America/Chicago')::date
       < (now() at time zone 'America/Chicago')::date
    or not coalesce(selected.job_link = link or job_opening_key(selected.job_link) = job_opening_key(link), false)
    or exists (select 1 from interview_records i where i.workspace_id = w and i.bid_id = bid)
    or exists (select 1 from job_records j where j.workspace_id = w and j.bid_id = bid)
  then return null; end if;

  delete from bid_records b where b.workspace_id = w and b.id = bid;
  insert into audit_logs (workspace_id, actor_id, actor_member_id, action, target_type, target_id, metadata)
  select w, auth_user_id, m, 'tracking.bid.deleted', 'tracking_record', bid,
         '{"source":"resume_generator_open"}'::jsonb
  from workspace_members where workspace_id = w and id = m;
  return bid;
end;
$$;

revoke all on function public.delete_opened_resume_bid(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.delete_opened_resume_bid(uuid, uuid, uuid, text) to service_role;
notify pgrst, 'reload schema';
