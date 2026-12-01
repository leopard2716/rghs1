-- The worker derives workspace and member from the authenticated extension token.
create function public.resume_bid_matches(w uuid, m uuid, p uuid, link text)
returns table(id uuid, updated_at timestamptz, eligibility_version text) language sql stable set search_path = public as $$
  select b.id,b.updated_at,md5(jsonb_build_array(
    (select jsonb_agg(to_jsonb(cl) order by cl.id) from company_blacklist cl where cl.workspace_id=w),
    (select jsonb_agg(ap.profile_id order by ap.profile_id) from bid_record_profiles ap where ap.workspace_id=w and ap.bid_id=b.id),
    (select to_jsonb(r) from workspace_application_rules r where r.workspace_id=w)
  )::text) from bid_records b join bid_record_profiles a
    on (a.workspace_id,a.bid_id)=(b.workspace_id,b.id)
  join tracking_profiles tp on tp.workspace_id=w and tp.id=a.profile_id and tp.deleted_at is null
  where b.workspace_id=w and b.created_by_member_id=m and a.profile_id=p
    and job_opening_key(b.job_link)=job_opening_key(link)
    and b.deleted_at is null and b.expired_at is null and b.applied_at is null and b.rejected_at is null
    and (b.imported_at is null or (b.imported_at at time zone 'America/Chicago')::date >=
      (now() at time zone 'America/Chicago')::date)
  limit 2
$$;

create function public.attach_reviewed_resume(w uuid,m uuid,p uuid,link text,bid uuid,
  expected_updated timestamptz, expected_version text, document text)
returns boolean language plpgsql set search_path = public as $$
declare a bid_record_profiles%rowtype;
begin
  perform 1 from bid_records where workspace_id=w and id=bid for update;
  if (select array_agg(id) from resume_bid_matches(w,m,p,link)) is distinct from array[bid]
    or not exists(select 1 from resume_bid_matches(w,m,p,link) where id=bid and updated_at=expected_updated and eligibility_version=expected_version)
    or exists(select 1 from applied_opening_matches(w,array[bid]))
    or not exists(select 1 from bid_eligibility_cache where workspace_id=w and bid_id=bid and not duplicated
      and (refresh_after is null or refresh_after>now())) then return false; end if;
  select * into a from bid_record_profiles where workspace_id=w and bid_id=bid and profile_id=p for update;
  if not found then return false; end if;
  if a.resume_html=document and a.resume=document then return true; end if;
  if coalesce(a.resume_html,'')<>'' or coalesce(a.resume,'')<>'' then return false; end if;
  update bid_record_profiles set resume_html=document,resume=document where workspace_id=w and bid_id=bid and profile_id=p;
  insert into audit_logs(workspace_id,actor_id,actor_member_id,action,target_type,target_id,metadata)
    select w,auth_user_id,m,'bid.resume.attached','bid',bid,jsonb_build_object('profileId',p)
    from workspace_members where workspace_id=w and id=m;
  return true;
end $$;
revoke all on function public.resume_bid_matches(uuid,uuid,uuid,text), public.attach_reviewed_resume(uuid,uuid,uuid,text,uuid,timestamptz,text,text) from public, anon, authenticated;
grant execute on function public.resume_bid_matches(uuid,uuid,uuid,text), public.attach_reviewed_resume(uuid,uuid,uuid,text,uuid,timestamptz,text,text) to service_role;
notify pgrst,'reload schema';
