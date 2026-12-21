import { getAuthUser } from "../../auth/supabase-auth.service";
import type { SupabaseConfig } from "../../config/env";
import { apiError } from "../../errors";
import { SupabaseRestClient } from "../../infrastructure/supabase-rest.client";

export async function requirePortalAccess(
  db: SupabaseRestClient,
  userId: string,
  scope: { p_slug: string } | { p_workspace: string }
) {
  if (await db.rpc<boolean>("workspace_member_in_maintenance", { p_user: userId, ...scope })) {
    throw apiError(
      403,
      "The site is under maintenance. Please contact your administrator.",
      "workspace_maintenance"
    );
  }
}

export async function getWorkspaceAuthUser(config: SupabaseConfig, token: string, slug: string) {
  const user = await getAuthUser(config, token);
  await requirePortalAccess(new SupabaseRestClient(config), user.id, { p_slug: slug });
  return user;
}
