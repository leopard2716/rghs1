alter table public.workspace_members
  add column maintenance_enabled boolean not null default false;

-- Evaluate current roles on every check, including after a promotion to admin.
create function public.workspace_member_in_maintenance(
  p_user uuid, p_slug text default null, p_workspace uuid default null
) returns boolean language sql stable security invoker set search_path = public, pg_temp as $$
  select exists (
    select 1 from workspace_members m
    join workspaces w on w.id = m.workspace_id
    where m.auth_user_id = p_user and m.deleted_at is null and m.maintenance_enabled
      and (w.slug = p_slug or w.id = p_workspace)
      and not exists (
        select 1 from workspace_member_roles mr
        join workspace_roles r on r.workspace_id = mr.workspace_id and r.id = mr.role_id
        where mr.workspace_id = m.workspace_id and mr.member_id = m.id
          and r.key = 'admin' and r.deleted_at is null
      )
  );
$$;
revoke all on function public.workspace_member_in_maintenance(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.workspace_member_in_maintenance(uuid,text,uuid) to service_role;

-- Keep direct workspace reads and realtime policies in sync with the API.
create or replace function public.is_workspace_member(target_workspace_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.workspace_members wm
    join public.workspaces w on w.id = wm.workspace_id
    where wm.workspace_id = target_workspace_id
      and wm.auth_user_id = (select auth.uid())
      and wm.status = 'active' and wm.deleted_at is null and w.deleted_at is null
      and (not wm.maintenance_enabled or public.is_workspace_admin(target_workspace_id))
  );
$$;
