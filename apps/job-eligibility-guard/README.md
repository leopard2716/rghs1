# Job Eligibility Guard

Load this directory as an unpacked Chrome extension. Open the extension from Chrome's toolbar and choose **Sign in with BigBen**. Continue in the BigBen tab with your workspace account. Sign-in is cleared when Chrome restarts.

Open a job from the BigBen tracking table. When the full description is visible, click **Check eligibility**. The request sends extracted posting text, the job title, and your selected state to BigBen, which forwards those fields to the provider selected in **User Management → Job Eligibility Guard**. Changing the state or opening a tab uses no provider calls. Texas is the default. Use the toolbar to change the state or floating button position.

An ineligible finding includes quoted evidence when available. Click the finding to scroll to its source. The guard shades detected application forms and leaves their controls usable for manual override. Verify unclear results before applying.

## Worker setup

Set `GROQ_API_KEY` and/or `OPENROUTER_API_KEY` as secrets on the BigBen API Worker. Apply the Supabase migration and deploy the API and portal changes. Groq GPT-OSS 20B is the default until an admin saves another selection. An HTTP 429 is shown as a usage limit and is never retried automatically.

The floating button appears in the configured corner of the job page, next to the Resume Generator sidebar if it is open. After updating the unpacked extension, refresh the BigBen tracking table before opening a fresh job tab.
