-- Standalone jobs have no import batch. Only applied history can block them
-- under the company cooldown rules.
create function public.resume_profile_history(w uuid, p uuid)
returns table(id uuid, company text, job_title text, applied_at timestamptz,
              rejected_at timestamptz, deleted_at timestamptz)
language sql stable security invoker set search_path = public, pg_temp as $$
  select b.id, b.company, b.job_title, b.applied_at, b.rejected_at, b.deleted_at
  from bid_records b join bid_record_profiles a
    on (a.workspace_id,a.bid_id)=(b.workspace_id,b.id)
  where b.workspace_id=w and a.profile_id=p and b.deleted_at is null and b.applied_at is not null
$$;

create function public.create_reviewed_resume_bid(
  w uuid, m uuid, p uuid, link text, market uuid, employer text, title text,
  description jsonb, document text
) returns uuid language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  opening text := job_opening_key(link);
  created uuid;
  selected_market uuid;
begin
  if opening is null or nullif(trim(document),'') is null then return null; end if;
  -- Serialize simultaneous Attach requests for the same profile and posting.
  perform pg_advisory_xact_lock(hashtextextended(w::text || p::text || opening, 0));
  perform 1 from tracking_profiles where workspace_id=w and id=p and deleted_at is null for share;
  if not found then return null; end if;
  if exists (
    select 1 from bid_records b join bid_record_profiles a
      on (a.workspace_id,a.bid_id)=(b.workspace_id,b.id)
    where b.workspace_id=w and a.profile_id=p and b.deleted_at is null
      and job_opening_key(b.job_link)=opening
  ) then return null; end if;

  select t.id into selected_market from tracking_job_markets t
  left join (
    select job_market_id, count(*) as uses from bid_records
    where workspace_id=w and created_by_member_id=m and deleted_at is null
    group by job_market_id
  ) usage on usage.job_market_id=t.id
  where t.workspace_id=w and t.deleted_at is null
    and (t.id=market or usage.uses is not null or t.market_key='us')
  order by (t.id=market) desc nulls last, usage.uses desc nulls last,
    (t.market_key='us') desc nulls last, t.id limit 1;
  if selected_market is null then return null; end if;

  insert into bid_records(workspace_id,created_by_member_id,job_market_id,company,
    job_title,job_link,job_description,bid_at,applied_at)
  values(w,m,selected_market,employer,title,link,description,now(),null)
  returning id into created;
  insert into bid_record_profiles(workspace_id,bid_id,profile_id,resume,resume_html)
  values(w,created,p,document,document);
  return created;
end;
$$;

revoke all on function public.resume_profile_history(uuid,uuid),
  public.create_reviewed_resume_bid(uuid,uuid,uuid,text,uuid,text,text,jsonb,text)
  from public, anon, authenticated;
grant execute on function public.resume_profile_history(uuid,uuid),
  public.create_reviewed_resume_bid(uuid,uuid,uuid,text,uuid,text,text,jsonb,text)
  to service_role;
