import {
  jobEligibilityModels,
  jobEligibilityProviders,
  type JobEligibilityModelSettings,
  type JobEligibilityProvider
} from "@rghs1/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { errorMessage } from "../../../errors";
import type { AuthSession } from "../../../services/auth.service";
import { jobEligibilitySettings } from "../../../services/tracking.service";

const names = { groq: "Groq", openrouter: "OpenRouter" };

export function JobEligibilitySettingsForm({
  session,
  slug
}: {
  session: AuthSession;
  slug: string;
}) {
  const client = useQueryClient();
  const queryKey = ["job-eligibility-settings", slug, session.user.id];
  const query = useQuery({
    queryKey,
    queryFn: () => jobEligibilitySettings(session, slug)
  });
  const [draft, setDraft] = useState<JobEligibilityModelSettings | null>(null);
  const save = useMutation({
    mutationFn: (settings: JobEligibilityModelSettings) =>
      jobEligibilitySettings(session, slug, settings),
    onSuccess: (settings) => {
      client.setQueryData(queryKey, settings);
      setDraft(null);
    }
  });
  const selected = draft ?? query.data;
  const error = query.error ?? save.error;

  return (
    <section className="panel">
      <h3>Job Eligibility Guard</h3>
      <p>Choose the provider and model used for eligibility checks across BigBen.</p>
      {selected && query.data ? (
        <form
          className="modal-form"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({ provider: selected.provider, model: selected.model });
          }}
        >
          <label>
            API provider
            <select
              value={selected.provider}
              disabled={save.isPending}
              onChange={(event) => {
                const provider = event.target.value as JobEligibilityProvider;
                const model =
                  query.data?.provider === provider
                    ? query.data.model
                    : jobEligibilityModels[provider].find((option) => !option.disabledReason)!.id;
                save.reset();
                setDraft({ provider, model });
              }}
            >
              {jobEligibilityProviders.map((provider) => (
                <option key={provider} value={provider}>
                  {names[provider]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Eligibility model
            <select
              value={selected.model}
              disabled={save.isPending}
              onChange={(event) => {
                save.reset();
                setDraft({ provider: selected.provider, model: event.target.value });
              }}
            >
              {jobEligibilityModels[selected.provider].map((option) => (
                <option key={option.id} value={option.id} disabled={Boolean(option.disabledReason)}>
                  {option.id}
                  {option.disabledReason ? ` (${option.disabledReason})` : ""}
                </option>
              ))}
            </select>
          </label>
          {!query.data.configured[selected.provider] ? (
            <p role="status">
              Add the {names[selected.provider]} API key to the BigBen API Worker to run checks with
              this provider.
            </p>
          ) : null}
          <button className="primary-action" type="submit" disabled={save.isPending || !draft}>
            {save.isPending ? "Saving…" : "Save eligibility model"}
          </button>
          {save.isSuccess ? <p role="status">Eligibility model saved.</p> : null}
        </form>
      ) : query.isPending ? (
        <p>Loading eligibility settings…</p>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {errorMessage(error)}
        </p>
      ) : null}
    </section>
  );
}
