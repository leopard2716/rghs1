# Job Eligibility Guard

Load this directory as an unpacked Chrome extension. Open the extension from Chrome's toolbar and choose **Sign in with BigBen**. Continue in the BigBen tab with your workspace account. Sign-in is cleared when Chrome restarts.

Open a job from the BigBen tracking table. When the full description is visible, click **Check eligibility**. The request sends extracted posting text, the job title, and your selected state to BigBen, which forwards those fields to Groq. Changing the state or opening a tab uses no Groq calls. Texas is the default. Use the toolbar to change the state or floating button position.

An ineligible finding includes quoted evidence when available. Click the finding to scroll to its source. The guard shades detected application forms and leaves their controls usable for manual override. Verify unclear results before applying.

## Worker setup

Add the full Groq API key to the BigBen API Worker as the `GROQ_API_KEY` secret. From `apps/api` run `npx wrangler secret put GROQ_API_KEY --env production` and enter the key at the prompt. Use `--env dev` for the development worker. Deploy the API and portal changes before signing in. An HTTP 429 from Groq is shown as a usage limit and is never retried automatically.

The floating button appears in the configured corner of the job page, next to the Resume Generator sidebar if it is open. After updating the unpacked extension, refresh the BigBen tracking table before opening a fresh job tab.
