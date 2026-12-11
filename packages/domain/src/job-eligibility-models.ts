export const jobEligibilityProviders = ["groq", "openrouter"] as const;
export type JobEligibilityProvider = (typeof jobEligibilityProviders)[number];

type ModelOption = { id: string; disabledReason?: string };

const promptGuardReason = "Prompt-injection classifier only";

export const jobEligibilityModels: Record<JobEligibilityProvider, readonly ModelOption[]> = {
  groq: [
    { id: "openai/gpt-oss-20b" },
    { id: "openai/gpt-oss-120b" },
    { id: "meta-llama/llama-prompt-guard-2-22m", disabledReason: promptGuardReason },
    { id: "meta-llama/llama-prompt-guard-2-86m", disabledReason: promptGuardReason }
  ],
  openrouter: [
    { id: "meta/muse-ember-1.1:free" },
    { id: "liquid/lfm-3-1.7b:free" },
    { id: "nvidia/nemotron-3.5-super-vl:free" },
    { id: "nvidia/nemotron-3.5-lightning:free" },
    { id: "google/gemma-4-26b-a4b-it:free" },
    { id: "google/gemma-4-31b-it:free" }
  ]
};

export type JobEligibilityModelSettings = {
  provider: JobEligibilityProvider;
  model: string;
};

export const defaultJobEligibilityModel: JobEligibilityModelSettings = {
  provider: "groq",
  model: "openai/gpt-oss-20b"
};
