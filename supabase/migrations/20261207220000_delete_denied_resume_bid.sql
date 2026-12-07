create function public.delete_denied_resume_bid(w uuid, m uuid, p uuid, link text, request_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  matches uuid[];
  target_bid uuid;
begin
  -- Serialize retries for the same generation, including a lost success response.
  perform pg_advisory_xact_lock(hashtextextended(w::text || m::text || request_id::text, 0));
  select a.target_id into target_bid
  from audit_logs a
  where a.workspace_id = w and a.actor_member_id = m
    and a.action = 'tracking.bid.deleted'
    and a.metadata @> jsonb_build_object('deniedGenerationId', request_id);
  if found then return target_bid; end if;

  select array_agg(id) into matches from resume_bid_matches(w, m, p, link);
  if cardinality(matches) is distinct from 1 then return null; end if;
  target_bid := matches[1];

  perform 1 from bid_records b where b.workspace_id = w and b.id = target_bid for update;
  if not found then return null; end if;
  if (select array_agg(id) from resume_bid_matches(w, m, p, link)) is distinct from array[target_bid]
    or exists (
      select 1 from bid_record_profiles a
      where a.workspace_id = w and a.bid_id = target_bid and a.profile_id <> p
    )
    or exists (
      select 1 from interview_records i where i.workspace_id = w and i.bid_id = target_bid
    )
    or exists (
      select 1 from job_records j where j.workspace_id = w and j.bid_id = target_bid
    )
  then return null; end if;

  delete from bid_records b where b.workspace_id = w and b.id = target_bid;
  insert into audit_logs (workspace_id, actor_id, actor_member_id, action, target_type, target_id, metadata)
  select w, auth_user_id, m, 'tracking.bid.deleted', 'tracking_record', target_bid,
    jsonb_build_object('deniedGenerationId', request_id, 'profileId', p)
  from workspace_members where workspace_id = w and id = m;
  return target_bid;
end;
$$;

revoke all on function public.delete_denied_resume_bid(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.delete_denied_resume_bid(uuid, uuid, uuid, text, uuid) to service_role;
notify pgrst, 'reload schema';
