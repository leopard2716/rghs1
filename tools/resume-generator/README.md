# Big Ben Resume Generator 0.2.7

Run **edit-profiles.cmd → Choose resume download folder** once per installation. The selection is saved immediately. Clicking **Download PDF** also saves a copy under `<folder>/<profile>/<MM-DD-YYYY>/<company>-<job title>/<profile filename>.pdf`. The date is the generation request's Central date. In edit-profiles.cmd, select a profile, set **Resume PDF filename**, and click **Save profiles**. The default is the profile name followed by “ Resume.pdf”. Different PDF contents sharing a name receive a numbered suffix. Repeated clicks reuse a matching copy. Each tab uses its own generation record. The default folder is `backend/data/RGHS`.

Use the Windows launcher and local profile editor below. After generation, download and review the PDF. Sign in to Big Ben from the side panel and click **Attach reviewed resume**. Use the same profile name locally and in Big Ben. The server checks bidder ownership, profile assignment, posting identity, pending status and eligibility. A successful attachment appears in the bid editor. If another resume already exists, review it in the portal. Retrying the same document is safe. Demo PDFs and legacy jobs without provider information cannot be attached. Drive upload is an independent manual option.

After you submit the application on the job site, click **Mark as Applied**. This button appears after Big Ben confirms the resume attachment and records the application on that same bid. The local server and Big Ben API must both support version 0.2.4’s workflow.

If generation returns `deny`, use **Delete record from tracking portal** and confirm the deletion. Big Ben permanently deletes a single pending bid that matches the saved job URL and profile and is assigned to the connected bidder. Bids with other profiles or linked interviews or jobs require review in Big Ben.

Click **Sign in to Big Ben** in the side panel after starting Chrome. Complete the portal sign-in and MFA if prompted, then confirm the account shown in the portal. The extension keeps that connection for the current browser session, up to 24 hours. The local pairing key connects the separate Windows generator.

Click **Open** on the Big Ben Bids page, then open the extension in the job tab. Big Ben verifies the record belongs to your signed-in account before sending its details. The assigned profile is selected and locked. Records owned by another bidder and records without exactly one supported profile leave the form locked. Use **Default profile** to save your preference for ordinary job tabs, or select a profile manually in an ordinary tab. Opening a Big Ben record does not change that preference.

With the local generator connected, you can delete your pending bid from the panel before generating a resume. Confirming deletes the entire bid for the displayed ID. Big Ben protects bids linked to interviews or jobs.

If the company or job title from Big Ben is wrong, correct it in the side panel before generating. **Attach reviewed resume** saves your corrections and the resume together on the opened bid. If someone changed the same field first, reopen the bid in Big Ben to review the latest details.

To upgrade, stop the local server, replace the application files while retaining your backend/data folder, restart, and reload the extension. Generate a new document for the first attachment.

## Windows installation (Python 3.11+ and Chrome)

1. Extract the ZIP to a private local directory, not a shared cloud folder. Install Python with the Windows `py` launcher if needed.
2. Double-click `start-windows.cmd`. It creates a virtual environment, installs dependencies and Playwright Chromium, then starts the backend on `127.0.0.1:8765`. Copy the displayed local pairing key into the extension; do not send it to another user. The key changes on restart. The backend is a console application, with a separate native profile editor.
3. In Chrome, visit `chrome://extensions`, enable Developer mode, select Load unpacked, and choose the extracted `extension` directory. Repeat for each local Chrome profile if desired. Open a normal HTTPS job page, click the extension toolbar icon, sign in to Big Ben, paste the local pairing key, and click Connect.
4. Select a profile, enter company/title/JD, and click Generate resume. The current tab URL is captured automatically. The queue runs one worker; requests survive panel closure and are stored in SQLite. Download when completed. For an explicitly marked **TEST DOCUMENT — NOT A RESUME** without AI usage, start the backend with `start-demo.cmd` instead. The normal launcher uses ChatGPT. Demo generation is local.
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

## Remote resume generation with an API key

1. On the backend PC, configure profiles and the download folder with `edit-profiles.cmd`. Start your authenticated ngrok agent with `ngrok http 8765 --inspect=false`. Keep the original Host header.
2. In a separate terminal on that PC, set `OPENAI_API_KEY`, `OPENAI_MODEL` (a Responses API model available to your account), and `RGHS_REMOTE_HOST` (only the hostname from the HTTPS tunnel, without scheme or slash). Run `start-remote-api.cmd`. API usage is billed separately.
3. On the work PC, load or reload the extension, sign in to Big Ben and enter the full HTTPS tunnel URL and the launcher’s pairing key. Verify the domain before allowing access. Leave the URL blank for local use. Reconnect after a backend restart or domain change.
4. Download saves an organized copy on the backend PC under the configured folder, profile, MM-DD-YYYY and company-title subfolder. Chrome also downloads the named PDF on the work PC using its browser settings.

Use a trusted tunnel only. The tunnel handles job data, resumes and Big Ben credentials for portal actions. Keep the pairing key private and stop ngrok when finished. The API launcher uses the same queue and profiles as local mode. Finish outstanding jobs before switching modes. The separate ChatGPT eligibility checker stays local.

## Custom PDF folder on the work laptop (0.3.6)

Update and restart the home backend and reload the updated extension. In the work laptop extension, open **Settings → Choose PDF folder**. In the new tab click **Choose folder**, pick a dedicated folder such as `E:\Applications`, and allow write access. Close the tab and use **Download PDF** as usual.

Chrome saves under the selected folder using the backend profile, Central creation date, company-title folder and configured PDF name. Identical downloads reuse the existing file. Different PDFs get numbered copies. The home export still runs. To return to normal browser downloads, select **Use Chrome downloads** in the folder tab. If Chrome revokes permission, choose the folder again. Each Chrome profile has its own selection. No local Python service is needed.
