create function public.attach_corrected_reviewed_resume(
  w uuid, m uuid, p uuid, link text, bid uuid,
  expected_updated timestamptz, expected_version text, document text,
  corrections jsonb, company_keys text[]
)
returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  current_bid bid_records%rowtype;
  assignment bid_record_profiles%rowtype;
  next_company text := corrections #>> '{company,to}';
  next_title text := corrections #>> '{jobTitle,to}';
begin
  select * into current_bid from bid_records where workspace_id=w and id=bid for update;
  if not found then return false; end if;
  if (select array_agg(id) from resume_bid_matches(w,m,p,link)) is distinct from array[bid]
    or not exists (
      select 1 from resume_bid_matches(w,m,p,link)
      where id=bid and updated_at=expected_updated and eligibility_version=expected_version
    )
    or exists (select 1 from applied_opening_matches(w,array[bid]))
    or (next_company is not null and current_bid.company is distinct from next_company
      and current_bid.company is distinct from (corrections #>> '{company,from}'))
    or (next_title is not null and current_bid.job_title is distinct from next_title
      and current_bid.job_title is distinct from (corrections #>> '{jobTitle,from}'))
  then return false; end if;

  select * into assignment from bid_record_profiles
  where workspace_id=w and bid_id=bid and profile_id=p for update;
  if not found then return false; end if;
  if (coalesce(assignment.resume_html,'')<>'' or coalesce(assignment.resume,'')<>'')
     and (assignment.resume_html is distinct from document or assignment.resume is distinct from document)
  then return false; end if;

  next_company := coalesce(next_company,current_bid.company);
  next_title := coalesce(next_title,current_bid.job_title);
  if next_company is distinct from current_bid.company or next_title is distinct from current_bid.job_title then
    update bid_records set company=next_company, job_title=next_title, updated_at=clock_timestamp()
    where workspace_id=w and id=bid;

    delete from bid_eligibility_cache where workspace_id=w and bid_id=bid;
    if next_company is distinct from current_bid.company then
      perform invalidate_bid_eligibility(w,
        array(select profile_id from bid_record_profiles where workspace_id=w and bid_id=bid),
        company_keys
      );
    end if;

    insert into audit_logs(workspace_id,actor_id,actor_member_id,action,target_type,target_id,metadata)
    select w,auth_user_id,m,'tracking.bid.updated','tracking_record',bid,
      jsonb_build_object('companyChanged',next_company is distinct from current_bid.company,
                         'jobTitleChanged',next_title is distinct from current_bid.job_title)
    from workspace_members where workspace_id=w and id=m;
  end if;

  if assignment.resume_html is distinct from document or assignment.resume is distinct from document then
    update bid_record_profiles set resume_html=document,resume=document
    where workspace_id=w and bid_id=bid and profile_id=p;
    insert into audit_logs(workspace_id,actor_id,actor_member_id,action,target_type,target_id,metadata)
    select w,auth_user_id,m,'bid.resume.attached','bid',bid,jsonb_build_object('profileId',p)
    from workspace_members where workspace_id=w and id=m;
  end if;
  return true;
end;
$$;

revoke all on function public.attach_corrected_reviewed_resume(uuid,uuid,uuid,text,uuid,timestamptz,text,text,jsonb,text[]) from public,anon,authenticated;
grant execute on function public.attach_corrected_reviewed_resume(uuid,uuid,uuid,text,uuid,timestamptz,text,text,jsonb,text[]) to service_role;
notify pgrst,'reload schema';
