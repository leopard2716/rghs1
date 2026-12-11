import { expect, it, vi } from "vitest";
import { defaultJobEligibilityModel, jobEligibilityModels } from "@rghs1/domain";
import { SupabaseRestClient } from "../../infrastructure/supabase-rest.client";
import {
  jobEligibilitySettingsInput,
  jobEligibilitySettingsResponse,
  readJobEligibilitySettings,
  saveJobEligibilitySettings
} from "./job-eligibility-settings";

it("accepts each generative model only for its own provider and rejects classifiers", () => {
  for (const provider of ["groq", "openrouter"] as const) {
    const otherProvider = provider === "groq" ? "openrouter" : "groq";
    for (const option of jobEligibilityModels[provider]) {
      expect(jobEligibilitySettingsInput.safeParse({ provider, model: option.id }).success).toBe(
        !option.disabledReason
      );
      expect(
        jobEligibilitySettingsInput.safeParse({ provider: otherProvider, model: option.id }).success
      ).toBe(false);
    }
  }
});

it("defaults existing workspaces and atomically saves one selection per workspace", async () => {
  const db = Object.create(SupabaseRestClient.prototype) as SupabaseRestClient;
  const select = vi.spyOn(db, "select").mockResolvedValue([]);
  const upsert = vi.spyOn(db, "upsert").mockResolvedValue([]);
  const settings = { provider: "openrouter", model: "google/gemma-4-31b-it:free" } as const;
  const table = "workspace_job_eligibility_settings";

  await expect(readJobEligibilitySettings(db, "workspace")).resolves.toEqual(
    defaultJobEligibilityModel
  );
  expect(select).toHaveBeenCalledWith(table, "provider,model", { workspace_id: "eq.workspace" });
  await saveJobEligibilitySettings(db, "workspace", settings);
  expect(upsert).toHaveBeenCalledWith(
    table,
    [{ workspace_id: "workspace", ...settings }],
    ["workspace_id"]
  );
  select.mockResolvedValue([settings]);
  await expect(readJobEligibilitySettings(db, "workspace")).resolves.toEqual(settings);
});

it("returns only key availability to the admin page", () => {
  expect(
    jobEligibilitySettingsResponse(defaultJobEligibilityModel, {
      GROQ_API_KEY: "secret-value",
      OPENROUTER_API_KEY: " "
    })
  ).toEqual({ ...defaultJobEligibilityModel, configured: { groq: true, openrouter: false } });
});
