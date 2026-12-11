import {
  defaultJobEligibilityModel,
  jobEligibilityModels,
  jobEligibilityProviders,
  type JobEligibilityModelSettings
} from "@rghs1/domain";
import { z } from "zod";
import type { ApiBindings } from "../../app.types";
import { apiError } from "../../errors";
import type { SupabaseRestClient } from "../../infrastructure/supabase-rest.client";

export const jobEligibilitySettingsInput = z
  .object({
    provider: z.enum(jobEligibilityProviders),
    model: z.string().max(120)
  })
  .refine(
    ({ provider, model }) =>
      jobEligibilityModels[provider].some(
        (option) => option.id === model && !option.disabledReason
      ),
    { path: ["model"], message: "Choose a supported eligibility model for this provider." }
  );

const table = "workspace_job_eligibility_settings";
type ProviderBindings = Pick<ApiBindings, "GROQ_API_KEY" | "OPENROUTER_API_KEY">;

export function jobEligibilityApiKeys(env: ProviderBindings) {
  return { groq: env.GROQ_API_KEY?.trim(), openrouter: env.OPENROUTER_API_KEY?.trim() };
}

export function jobEligibilitySettingsResponse(
  settings: JobEligibilityModelSettings,
  env: ProviderBindings
) {
  const keys = jobEligibilityApiKeys(env);
  return {
    ...settings,
    configured: { groq: Boolean(keys.groq), openrouter: Boolean(keys.openrouter) }
  };
}

export async function readJobEligibilitySettings(db: SupabaseRestClient, workspaceId: string) {
  const [row] = await db.select<unknown>(table, "provider,model", {
    workspace_id: `eq.${workspaceId}`
  });
  if (!row) return defaultJobEligibilityModel;
  const parsed = jobEligibilitySettingsInput.safeParse(row);
  if (!parsed.success) {
    throw apiError(
      503,
      "The saved eligibility model is no longer available. Select another model in BigBen.",
      "eligibility_model_unavailable"
    );
  }
  return parsed.data;
}

export async function saveJobEligibilitySettings(
  db: SupabaseRestClient,
  workspaceId: string,
  settings: JobEligibilityModelSettings
) {
  await db.upsert(table, [{ workspace_id: workspaceId, ...settings }], ["workspace_id"]);
  return settings;
}
