import { afterEach, expect, it, vi } from "vitest";
import { checkJobEligibility, jobEligibilityInput } from "./job-eligibility";

const posting = jobEligibilityInput.parse({
  state: "NJ",
  title: "Senior Software Engineer",
  text:
    "This role is remote in Texas only. " +
    "Build and maintain production APIs and systems. ".repeat(4)
});

const pass = { outcome: "pass", reason: "The posting satisfies this rule.", quote: "" };

function mockResult(quote: string) {
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              arrangement: pass,
              location: { outcome: "fail", reason: "New Jersey is excluded.", quote },
              clearance: pass,
              discipline: pass,
              authorization: pass,
              seniority: pass
            })
          }
        }
      ]
    })
  );
  vi.stubGlobal("fetch", request);
  return request;
}

afterEach(() => vi.unstubAllGlobals());

it("sends the selected state and full posting and returns grounded blockers", async () => {
  const quote = "This role is remote in Texas only.";
  const request = mockResult(quote);
  const result = await checkJobEligibility(posting, "test-key");
  expect(result).toMatchObject({
    status: "ineligible",
    violations: [{ id: "location", evidence: quote }],
    reviews: []
  });
  const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body));
  expect(JSON.parse(body.messages[1].content)).toEqual(posting);
});

it("requires review when a reported blocker has no matching source", async () => {
  mockResult("This job requires onsite work in California.");
  await expect(checkJobEligibility(posting, "test-key")).resolves.toMatchObject({
    status: "review",
    violations: [],
    reviews: [{ id: "location", evidence: "" }]
  });
});

it("returns a quota error without retrying Groq", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", request);
  await expect(checkJobEligibility(posting, "test-key")).rejects.toMatchObject({
    status: 429,
    code: "groq_rate_limit"
  });
  expect(request).toHaveBeenCalledTimes(1);
});

it("uses the selected OpenRouter model and parses fenced assessments", async () => {
  const assessment = Object.fromEntries(
    ["arrangement", "location", "clearance", "discipline", "authorization", "seniority"].map(
      (rule) => [rule, pass]
    )
  );
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      choices: [{ message: { content: ["```json", JSON.stringify(assessment), "```"].join("\n") } }]
    })
  );
  vi.stubGlobal("fetch", request);
  const settings = { provider: "openrouter", model: "google/gemma-4-31b-it:free" } as const;

  await expect(checkJobEligibility(posting, "router-key", settings)).resolves.toMatchObject({
    ...settings,
    status: "clear"
  });
  const [url, init] = request.mock.calls[0]!;
  expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
  expect(new Headers(init?.headers).get("authorization")).toBe("Bearer router-key");
  const body = JSON.parse(String(init?.body));
  expect(body.model).toBe(settings.model);
  expect(body).not.toHaveProperty("reasoning_effort");
  expect(body.response_format).toEqual({ type: "json_object" });
  expect(body.reasoning).toEqual({ effort: "low" });
  expect(body.plugins).toEqual([{ id: "response-healing" }]);
  expect(JSON.parse(body.messages[1].content)).toEqual(posting);
});

it("does not fall back to Groq if OpenRouter is selected and its key is missing", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  await expect(
    checkJobEligibility(posting, undefined, {
      provider: "openrouter",
      model: "google/gemma-4-31b-it:free"
    })
  ).rejects.toMatchObject({ status: 503, code: "openrouter_not_configured" });
  expect(request).not.toHaveBeenCalled();
});

it.each([
  [
    { choices: [{ finish_reason: "length", message: { content: null } }] },
    "openrouter_output_limit",
    502
  ],
  [{ error: { code: 429, message: "Upstream quota exhausted" } }, "openrouter_rate_limit", 429],
  [
    { choices: [{ finish_reason: "stop", message: { content: "{}" } }] },
    "openrouter_invalid_result",
    502
  ]
])("reports unusable OpenRouter replies without retrying", async (body, code, status) => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body));
  vi.stubGlobal("fetch", request);
  await expect(
    checkJobEligibility(posting, "router-key", {
      provider: "openrouter",
      model: "google/gemma-4-31b-it:free"
    })
  ).rejects.toMatchObject({ status, code });
  expect(request).toHaveBeenCalledTimes(1);
});

it("accepts missing quotes for passes and requires evidence for failed rules", async () => {
  const passWithoutQuote = { outcome: "pass", reason: "The posting satisfies the rule." };
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                arrangement: passWithoutQuote,
                location: { outcome: "fail", reason: "The state is excluded.", quote: null },
                clearance: passWithoutQuote,
                discipline: passWithoutQuote,
                authorization: passWithoutQuote,
                seniority: passWithoutQuote
              })
            }
          }
        ]
      })
    )
  );
  await expect(
    checkJobEligibility(posting, "router-key", {
      provider: "openrouter",
      model: "google/gemma-4-31b-it:free"
    })
  ).resolves.toMatchObject({ status: "review", violations: [], reviews: [{ id: "location" }] });
});
