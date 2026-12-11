create table public.workspace_job_eligibility_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  provider text not null check (provider in ('groq', 'openrouter')),
  model text not null check (char_length(model) between 1 and 120)
);

alter table public.workspace_job_eligibility_settings enable row level security;
revoke all on public.workspace_job_eligibility_settings from anon, authenticated;
grant select, insert, update on public.workspace_job_eligibility_settings to service_role;
