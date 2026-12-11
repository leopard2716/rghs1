# Job Eligibility Guard

1. Update the local Windows Resume Generator from `tools/resume-generator` and keep its existing `backend/data` folder. Start it with `start-windows.cmd`. If you have not authorized ChatGPT on this computer, run `signin-chatgpt.cmd` first.
2. Load or reload this directory in Chrome as an unpacked extension. In its toolbar popup, choose **Sign in with BigBen**. Paste the current local pairing key shown in the Resume Generator console and select **Connect local generator**.
3. Refresh the BigBen tracking table and open a new job tab. With the full posting visible, click **Check eligibility**. The local generator uses the same ChatGPT account and model as resume generation. The posting text, title, and selected state are sent to ChatGPT.

Opening tabs and changing states do not start checks. Texas is the default state. Use the toolbar popup to change it or move the floating button. BigBen sign-in and local pairing are kept for the Chrome session. Restarting the local generator rotates its pairing key.

An ineligible finding includes a quote when the evidence matches the posting. Click it to scroll to the source. The guard shades detected application forms and leaves the controls usable for manual override. Verify unclear results before applying.
