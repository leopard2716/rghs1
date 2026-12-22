-- No tracking records until the bidder confirms submission.
create table public.resume_reservations (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  profile_id uuid not null,
  member_id uuid not null,
  company text not null,
  title text not null,
  opening text not null,
  expires_at timestamptz not null,
  bid_id uuid,
  foreign key (workspace_id,profile_id) references public.tracking_profiles(workspace_id,id) on delete cascade,
  foreign key (workspace_id,member_id) references public.workspace_members(workspace_id,id) on delete cascade
);
create index resume_active on public.resume_reservations(workspace_id,profile_id,expires_at) where bid_id is null;
alter table public.resume_reservations enable row level security;
revoke all on public.resume_reservations from public,anon,authenticated;
grant all on public.resume_reservations to service_role;

-- The Worker runs RGHS's TypeScript matcher. Recheck its snapshot under a
-- profile lock before acquiring a hold or converting it to an applied bid.
create function public.resume_gate(w uuid,p uuid,m uuid,link text,employer text,title text,
  request_id uuid, operation text, expected text default null, minutes integer default 30,
  market uuid default null, description jsonb default null, document text default null)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  key text := job_opening_key(link);
  own resume_reservations%rowtype;
  snapshot jsonb;
  revision text;
  deadline timestamptz;
  created uuid;
begin
  if key is null then return '{"status":"invalid_url"}'; end if;
  perform pg_advisory_xact_lock(hashtextextended(w::text||p::text,0));
  delete from resume_reservations where workspace_id=w and profile_id=p and bid_id is null and expires_at<=now();
  select * into own from resume_reservations where id=request_id;
  if found then
    if (own.workspace_id,own.profile_id,own.member_id,own.company,own.title,own.opening)
       is distinct from (w,p,m,employer,title,key) then return '{"status":"conflict"}'; end if;
    if own.bid_id is not null then
      return jsonb_build_object('status','confirmed','bidId',own.bid_id,'appliedAt',own.expires_at);
    end if;
  end if;
  select jsonb_build_object(
    'history',coalesce((select jsonb_agg(h order by h.id) from resume_profile_history(w,p) h),'[]'),
    'opening',(select jsonb_build_object('id',b.id,'jobTitle',b.job_title,'appliedAt',b.applied_at)
      from bid_records b join bid_record_profiles a on a.workspace_id=w and a.bid_id=b.id
      where b.workspace_id=w and a.profile_id=p and b.deleted_at is null and job_opening_key(b.job_link)=key
      order by b.applied_at desc nulls last,b.id limit 1),
    'holds',coalesce((select jsonb_agg(jsonb_build_object('company',r.company,'sameOpening',r.opening=key) order by r.id)
      from resume_reservations r where r.workspace_id=w and r.profile_id=p and r.bid_id is null and r.id<>request_id),'[]'),
    'rules',(select to_jsonb(s) from workspace_application_rules s where workspace_id=w),
    'blacklist',coalesce((select jsonb_agg(c order by c.id) from company_blacklist c
      where c.workspace_id=w and (c.profile_id is null or c.profile_id=p)),'[]')
  ) into snapshot;
  revision:=md5(snapshot::text);
  if operation='read' then return snapshot||jsonb_build_object('version',revision); end if;
  if expected is distinct from revision then return '{"status":"changed"}'; end if;
  if operation='reserve' then
    deadline:=now()+make_interval(mins=>least(120,greatest(1,minutes)));
    insert into resume_reservations(id,workspace_id,profile_id,member_id,company,title,opening,expires_at)
      values(request_id,w,p,m,employer,title,key,deadline)
      on conflict(id) do update set expires_at=excluded.expires_at where own.id is not null;
    if not found then return '{"status":"conflict"}'; end if;
    return jsonb_build_object('status','applicable','expiresAt',deadline);
  end if;
  if operation='confirm' and own.id is not null then
    created:=create_reviewed_resume_bid(w,m,p,link,market,employer,title,description,document);
    if created is null then return '{"status":"conflict"}'; end if;
    update bid_records set applied_at=now() where id=created and workspace_id=w;
    update resume_reservations set bid_id=created,expires_at=now() where id=request_id;
    return jsonb_build_object('status','confirmed','bidId',created,'appliedAt',now());
  end if;
  return '{"status":"expired"}';
end $$;
revoke all on function public.resume_gate(uuid,uuid,uuid,text,text,text,uuid,text,text,integer,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.resume_gate(uuid,uuid,uuid,text,text,text,uuid,text,text,integer,uuid,jsonb,text) to service_role;
notify pgrst,'reload schema';
