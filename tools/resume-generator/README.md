# Big Ben Resume Generator 0.4.0

## RGHS eligibility for jobs opened outside Big Ben

Deploy the RGHS1 database migration `20261214120000_resume_reservations.sql` first, then deploy the API with the new `/v1/workspaces/:slug/apply-assistant/resume-eligibility` route. Upgrade the local backend and extension together. Older standalone generations lack a reservation and must be regenerated. Keep existing local data and credentials.

1. Open the job posting, connect to the local backend and sign in to Big Ben. Select the profile and enter the company and title. Click **Check eligibility**. RGHS checks earlier records, the opening URL, company cooldowns and blacklist entries for that profile. Only **Applicable** unlocks the description. Changing the company, title or profile requires a fresh check.
2. Enter the description and click **Generate resume**. The server checks again and reserves the opening and matching company for that profile. A competing request must recheck. The default hold lasts 30 minutes. Set `RGHS_RESERVATION_MINUTES` to an integer from 1 to 120 before starting the local server to change it. Abandoned or failed attempts expire automatically. Retrying a failed generation checks again.
3. Review the PDF and submit on the employer site while the hold is active. If the hold expires, click **Check eligibility** again before applying. The extension cannot control submissions made outside it.
4. After submission click **Confirm application and save bid**. RGHS checks again and records the reviewed resume and applied bid together. The default market is the token’s market, then the most used active market, then US. If RGHS blocks confirmation after an external submission, review the earlier record with the tracking team before attempting any further submission.

## Running multiple backends

Start the same launcher in two PowerShell windows. Paste each window’s complete pairing key into a different Chrome profile. The extension selects the port automatically and shows it after connecting. Windows in the same Chrome profile share extension session storage. After restarting a backend, pair again with its fresh key. Use the same key in that profile’s Job Eligibility Guard if installed.

Each port has a separate worker and persistent queue. Port 8765 keeps the original queue, and other ports use `queue-<port>.sqlite3`. To resume existing jobs, reconnect to the same port. Profiles, AI credentials, logs and export settings are shared within an installation. For fully separate files and accounts, use separate installations or set `RGHS_DATA` to a different directory in each shell before configuring and starting the generator.

Run **edit-profiles.cmd → Choose resume download folder** once per installation. The selection is saved immediately. Clicking **Download PDF** also saves a copy under `<folder>/<profile>/<MM-DD-YYYY>/<company>-<job title>/<profile filename>.pdf`. The date is the generation request's Central date. In edit-profiles.cmd, select a profile, set **Resume PDF filename**, and click **Save profiles**. The default is the profile name followed by “ Resume.pdf”. Different PDF contents sharing a name receive a numbered suffix. Repeated clicks reuse a matching copy. Each tab uses its own generation record. The default folder is `backend/data/RGHS`.

For a pending bid opened from Big Ben, use the Windows launcher and local profile editor below. After generation, download and review the PDF. Sign in to Big Ben from the side panel and click **Attach reviewed resume**. Use the same profile name locally and in Big Ben. The server checks bidder ownership, profile assignment, posting identity, pending status and eligibility. A successful attachment appears in the bid editor. If another resume already exists, review it in the portal. Retrying the same document is safe. Demo PDFs and legacy jobs without provider information cannot be attached. Drive upload is an independent manual option.

After you submit the application on the job site, click **Mark as Applied**. This button appears after Big Ben confirms the resume attachment and records the application on that same bid. The local server and Big Ben API must both support version 0.2.4’s workflow.

Click **Sign in to Big Ben** in the side panel after starting Chrome. Complete the portal sign-in and MFA if prompted, then confirm the account shown in the portal. The extension keeps that connection for the current browser session, up to 24 hours. The local pairing key connects the separate Windows generator.

Click **Open** on the Big Ben Bids page, then open the extension in the job tab. Big Ben verifies the record belongs to your signed-in account before sending its details. The assigned profile is selected and locked. Records owned by another bidder and records without exactly one supported profile leave the form locked. Use **Default profile** to save your preference for ordinary job tabs, or select a profile manually in an ordinary tab. Opening a Big Ben record does not change that preference.

With the local generator connected, you can delete your pending bid from the panel before generating a resume. Confirming deletes the entire bid for the displayed ID. Big Ben protects bids linked to interviews or jobs.

If the company or job title from Big Ben is wrong, correct it in the side panel before generating. **Attach reviewed resume** saves your corrections and the resume together on the opened bid. If someone changed the same field first, reopen the bid in Big Ben to review the latest details.

To upgrade, stop the local server, replace the application files while retaining your backend/data folder, restart, and reload the extension. Generate a new document for the first attachment.

## Windows installation (Python 3.11+ and Chrome)

1. Extract the ZIP to a private local directory, not a shared cloud folder. Install Python with the Windows `py` launcher if needed.
2. Double-click `start-windows.cmd`. It creates a virtual environment, installs dependencies and Playwright Chromium, then starts the backend on `127.0.0.1:8765` or the next available port. Copy the displayed local pairing key into the extension; do not send it to another user. The key changes on restart. The backend is a console application, with a separate native profile editor.
3. In Chrome, visit `chrome://extensions`, enable Developer mode, select Load unpacked, and choose the extracted `extension` directory. Repeat for each local Chrome profile if desired. Open a normal HTTPS job page, click the extension toolbar icon, sign in to Big Ben, paste the local pairing key, and click Connect.
4. Select a profile, enter company and title, check eligibility, enter the description and click Generate resume. The current tab URL is captured automatically. The queue runs one worker; requests survive panel closure and are stored in SQLite. Download when completed. For an explicitly marked **TEST DOCUMENT — NOT A RESUME** without AI usage, start the backend with `start-demo.cmd` instead. The normal launcher uses ChatGPT. Demo generation is local.
5. Use `edit-profiles.cmd` to save static prompts and style guides locally. Each profile requires both fields for real AI generation. Candidate facts must be accurate and authorized. Review generated content before using it.

Local output: `backend/data/RGHS/[profile]/[MM-DD-YYYY]/[company-role]/[request UUID].pdf` (Central Time). The date is fixed when a job is queued. The `data` directory contains sensitive JDs, prompts, HTML and PDFs; keep it private and back it up selectively. Only OAuth credentials are encrypted with DPAPI; the local database and documents are not encrypted by the app. Use Windows file permissions and disk encryption. Do not run two backend instances against the same data directory. Chrome drafts are stored in session storage, not sent to job sites.

## Experimental local ChatGPT Plus provider (not live-tested)

Use only if eligible and after consent. Run `signin-chatgpt.cmd` (it installs its own dependencies), complete the official browser OAuth flow, and review granted ChatGPT plan usage. It prints the eligible model catalog. It uses PKCE, nonce/state checks, verified OpenAI ID token, granted scopes, a stable host ID, DPAPI-protected credentials, refresh and streamed Responses API completion. No API key, cookies, private web endpoints or conversation automation are used. This preview supports one local ChatGPT registration. The local sign-in and model catalog have not been tested on Windows or with real OpenAI credentials. The `clear-local` command removes local credentials only; use ChatGPT Settings to revoke remote access.

The normal `start-windows.cmd` launcher now starts ChatGPT mode with monitoring enabled and defaults to `gpt-6.2-sol`. It honors an explicitly set `OPENAI_MODEL`. If you prefer manual startup, stop the server, open Command Prompt in `backend`, and run:

```bat
set RGHS_AI_MODE=chatgpt
set OPENAI_MODEL=REPLACE_WITH_A_MODEL_SLUG_FROM_THE_CATALOG
.venv\Scripts\python.exe server.py
```

Use the new pairing key. The UI reports the active mode; do not expose this service remotely. Manage usage in ChatGPT Settings. Plan limits apply across eligible apps. The service does not store long prompts on OpenAI; each request contains the local static prompt, styling guide and JD. No paid API fallback is automatic. A separate explicit `RGHS_AI_MODE=api` mode uses `OPENAI_API_KEY` and `OPENAI_MODEL` from the local process environment and incurs API charges. Neither live provider was exercised in the container. A failed generation can be retried; already saved HTML is reused for PDF retries.

Official references:

- https://developers.openai.com/siwc/token-sharing-open-source/sign-in
- https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference
- https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt

Remotely hosted applications require approval; keep local usage separate until the deployment is authorized. A loopback bind is not a substitute for production-grade security.

## Optional manual Google Drive preview (not live-tested)

Create a Google Cloud desktop OAuth client with Drive API enabled. Download the client JSON to a private location. The separate command uses the `drive.file` scope and writes into `RGHS-preview`, not the real production RGHS tree. Review the PDF first. Example, from `backend`:

```bat
.venv\Scripts\python.exe drive_upload.py --client "C:\private\google-client.json" --pdf "C:\path\to\reviewed.pdf" --profile Noah --company "Example Co" --title "Engineer"
```

The default is private. Add `--share` only if the candidate has authorized link access; the script prompts for explicit confirmation and only shares the file, not its parent folder. It returns Drive file ID and available view/download URLs. The folder and file lookup is designed to reject ambiguous matches and reuse a matching content hash. This is a manual staging adapter, not wired into the queue; no live Google test was possible. Drive credentials are protected by DPAPI.

## Application answers and chat

1. Open the updated extension and use **Settings** to sign in to Big Ben, connect the local generator, and save your **Application instructions**. The prompt is saved in this Chrome profile for your Big Ben account. Resume prompts and styles remain separate.
2. On the job application tab, open the extension from the Chrome toolbar and select **Application → Scan fields**. If Chrome asks for access, click **Allow site access** for the current application site. The scanner looks for empty required fields, including wrapped native fields, radio groups, supported Yes/No button groups, and ARIA dropdowns. Required uploads, multi-selects, and dropdowns whose choices are unavailable appear as fields to complete on the application page. Uncheck questions you want to skip, then select **Get answers from GPT**. GPT receives the questions and choices as user content and the saved prompt as its instructions.
3. Edit or deselect any suggestions and click **Fill reviewed answers**. Review the completed fields on the page and submit the application yourself. If the extension cannot reach a form or the field is custom, use **Chat**.
4. In **Chat**, paste a question or screenshot into the composer. Drop files into the message box or use **+** to attach images, PDFs, text, or Word documents. You can remove any attachment before sending. Chat and field drafting run separately from the resume queue. Chats stay in the open side panel and are separate for each tab. Images and documents are sent to the configured AI provider when you click **Send**. The model must support the attachment type.

## Job eligibility checks

The separate Job Eligibility Guard extension pairs with this local generator using the same console pairing key. Keep the generator running in ChatGPT mode and follow the [Eligibility Guard setup](../../apps/job-eligibility-guard/README.md). Eligibility requests use the existing ChatGPT authorization and model, and run separately from the resume queue. Check results are held briefly in local memory.

## ChatGPT proxy (Windows)

Stop the backend. Run edit-proxy.cmd or open ChatGPT proxy in edit-profiles.cmd.
Enter the HTTP proxy hostname or IPv4 address and port separately. Enter optional
Basic credentials as plain text in the fields (no URL encoding). Save and restart
start-windows.cmd under the same Windows account. Clear proxy and restart to
restore the original system/environment defaults. If settings cannot be read,
use edit-proxy.cmd to replace or clear them. Settings are stored in the data
folder as proxy.dpapi, encrypted for the current Windows user.

All profiles share one HTTP proxy with CONNECT for HTTPS. Only backend
ChatGPT signing key lookup, token exchange and refresh, model listing and generation (including
OpenAI API key mode) use the saved proxy. The extension connects directly
to 127.0.0.1:8765. The BigBen portal and staging client connect directly to their APIs.
Browser sign-in, Drive and installer downloads retain their normal networking.
Use a trusted proxy. Do not expose port 8765.
