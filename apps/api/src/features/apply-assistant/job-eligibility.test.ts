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
