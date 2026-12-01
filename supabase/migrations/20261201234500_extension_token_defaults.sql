-- The token exchange supplies these fields even when both presets are empty.
alter table public.extension_tokens
  add column if not exists default_profile_id uuid,
  add column if not exists default_job_market_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.extension_tokens'::regclass
    and contype = 'f' and confrelid = 'public.tracking_profiles'::regclass
    and (select attnum from pg_attribute where attrelid = conrelid and attname = 'default_profile_id') = any(conkey)) then
    alter table public.extension_tokens add constraint extension_tokens_default_profile_fk
      foreign key (workspace_id, default_profile_id) references public.tracking_profiles(workspace_id, id)
      on delete set null (default_profile_id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.extension_tokens'::regclass
    and contype = 'f' and confrelid = 'public.tracking_job_markets'::regclass
    and (select attnum from pg_attribute where attrelid = conrelid and attname = 'default_job_market_id') = any(conkey)) then
    alter table public.extension_tokens add constraint extension_tokens_default_market_fk
      foreign key (workspace_id, default_job_market_id) references public.tracking_job_markets(workspace_id, id)
      on delete set null (default_job_market_id);
  end if;
end $$;

notify pgrst, 'reload schema';
