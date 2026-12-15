# Medi AI configuration and verification

## Existing Windows installation

The local migration has already run. Do not rerun the base schema or administrator setup. Leave all existing environment values intact.

1. Open [Google AI Studio](https://aistudio.google.com/apikey), sign in and create an API key for a project with the Gemini API enabled. Review [key management](https://ai.google.dev/gemini-api/docs/api-key) and the provider's data handling terms. Keep the key private.
2. Sign in as administrator and open **AI Settings**. Paste your private Gemini key and select **Save key**, then **Test API Connection**. The fixed test contains no patient data. A successful test changes Not Configured to Connected. No source edits or restart are required. Use **Enable AI** if disabled.

Each installation uses one Gemini credential. Only the admin who saved it can replace, remove, test or switch it. Disable pauses new AI operations without clearing the key or individual preferences. Connected means the last test for this key and model succeeded. Replacements require another test. Removing a key clears the active database value. Revoke it separately in Google AI Studio and protect old backups. Never enter a key into chat.

The server encrypts the key using AES-256-GCM and a separate random master key generated at first save in %LOCALAPPDATA%\.mediconnect-secrets\gemini-v1.key (home directory on other platforms). Keep that file private to the service account and back it up separately. A deployment may supply AI_ENCRYPTION_KEY as a secret containing 32 random bytes encoded as base64 instead. Losing or changing the master key requires re-entering the Gemini key. No Gemini key is loaded from .env. Only use loopback HTTP for local development. Use HTTPS and suppress request-body logging and analytics on any hosted installation.

For client delivery distribute clean source and schema files only. Exclude .env, machine secrets, uploaded files, logs, node_modules and all database exports. Use a fresh database and have the client enter their own key.

~~~dotenv
AI_PROVIDER=gemini
GEMINI_MODEL=gemini-3.6-flash
AI_DAILY_LIMIT=100
~~~

3. From PowerShell, stop the existing Express process before starting a new one. Use Ctrl+C if running in your terminal. If a background instance is using port 3000, inspect the listener and stop only a verified MediConnect process. Leave MySQL running.

~~~powershell
cd D:\projects\doctor\MediConnect\backend
npm.cmd ci
npm.cmd start
~~~

The dependencies are already installed on this computer. Skip npm.cmd ci for a normal restart. Use http://localhost:3000. For development, npm.cmd run dev watches backend source files. Restart manually after editing environment variables.

## Database migration on another computer

Use the setup in README.md for a fresh installation. On an existing installation use **only** database/ai.sql with the existing database selected in MySQL Workbench. Alternatively, in the MySQL client connected with a migration account run

~~~sql
USE mediconnect;
SOURCE D:/projects/doctor/MediConnect/database/ai.sql
~~~

The migration creates ai_settings, ai_usage, ai_connection, ai_consent and ai_notes if missing. It inserts default feature settings only once. Existing tables and credentials stay intact. Keep CREATE privileges out of the application account.

## Feature checks

Use synthetic information only. The free or paid provider's data policies must be evaluated before any real patient use. Chat history stays in the current page's memory and recent turns are shared only on submission with consent. Provider calls use the backend [Gemini generateContent endpoint](https://ai.google.dev/api/generate-content) and the [Gemini 3.6 Flash model](https://ai.google.dev/gemini-api/docs/models/gemini-3.6-flash). Only Gemini is implemented. To add another provider implement the same JSON request and usage contract in backend/services/ai.js, register it and update readiness checks.

1. **Medi AI**. Open the floating button. Consent and ask how to find a doctor in English, Bengali and Hindi. Try clearing and minimizing the conversation. With an empty key expect a configuration message. Replies and medical advice are fallible. A limited local warning screen covers some urgent phrases. It is not a triage or emergency service. [Emergency warning signs](https://medlineplus.gov/ency/article/001927.htm).
2. **AI Find Doctor**. Sign in as a patient. Describe a synthetic symptom and answer any follow-up. Compare returned doctor cards to Find doctors and the database. A missing specialty should produce an empty state. Names, photos and openings in the cards come from MySQL. Only 60 doctors are shown per search. Always check the displayed clinic date and time.
3. **AI Report Analyzer**. Drop a synthetic file up to 3 MiB, four PDF pages or a JPEG/PNG up to 16 megapixels. Select the report language before extraction. Try a line like "Sample 123 mg/dL 80 - 100". The local parser flags a result outside a printed two-sided numeric interval. It does not infer normal ranges. Check every value manually. Complex tables, handwriting, mixed-script pages, inequalities, scans with poor contrast and partially searchable PDFs may be misread or omitted. Preview is limited to 80 lines of 250 characters. No original report is written to disk. Only the reviewed text goes to Gemini after explicit consent. Choose summary language, explain and download a locally rendered image-based PDF. Keep downloads private. This workflow is separate from the existing Medical records archive.
4. **AI Assistant**. Confirm an appointment. In the patient's AI Report Analyzer allow doctor assistance for that visit. The assigned doctor can select the patient in AI Assistant, review sources, optionally select a shared image for OCR and authorize sending clinical text. The server limits context to 15 visits with that doctor and 12 shared record descriptions, with one optional OCR scan. Text fields may be shortened. Basic redaction cannot guarantee anonymity. Verify against originals, edit the note and approve explicitly. Only the approved note and source identifiers are saved. Retrieve it via Appointments → Approved note. Revocation stops future assistant requests. A completed or cancelled visit closes access to the shared history. Approved notes remain accessible to their author. No prescription is written by AI.
5. **Booking**. As a patient ask to book a listed specialty tomorrow evening. Choose a returned time and check the fee, clinic time and reason. Going back must not book. Confirm to create a Pending request. Verify both dashboards. Ask to reschedule or cancel and confirm separately. The chat also offers direct Browse slots, Reschedule and Cancel visit controls without a key. The server enforces role and availability and the unique reservation constraint prevents concurrent duplicates. Refresh to see changes immediately.
6. **AI Management**. As administrator toggle each feature, select allowed languages and save. Check counts after a real call. Status displays key configuration and last request outcome, not a live connectivity test. Counts measure outbound attempts, including failures, by database date. Token totals use available provider metadata, not a billing estimate. Chat-based appointment interpretation is counted under chat or find. Local extraction and rejected requests before dispatch are excluded. Error categories exclude user text and identifiers. Default cap is 100 external calls per day, 20 interactive requests per IP per minute, six local extraction requests per IP per minute. Gemini timeout is 35 seconds. One isolated local scan at a time is allowed for up to 48 seconds.

## API additions

Use the existing session and CSRF flow for all POST operations. Paths below start with /api/ai.

| Method and path | Access | Purpose |
|---|---|---|
| POST /connection | Admin owner | save, remove, switch or test. Eight attempts per admin per minute. No secret returned |
| GET /config | Public | Enabled features, languages, configuration flag |
| GET and POST /management | Admin | Usage, outcomes, enabled features and languages |
| POST /chat | Public session | text, history, optional language, consent |
| POST /find | Patient | Same input, symptoms and specialty suggestions |
| POST /availability | Patient | Optional specialization, date, from and to |
| POST /extract | Patient | Local extraction from file data URL and language |
| POST /report | Patient | Reviewed lines, language and consent |
| GET and POST /consent | Patient | List or grant/revoke permission by appointment id and granted |
| GET /history/:id | Assigned doctor | Source timeline for a confirmed appointment |
| POST /assistant | Assigned doctor | Appointment id, optional record ID, language and consent |
| POST /notes | Assigned doctor | Appointment id, approved true and body |

AI booking controls use existing POST /api/book and POST /api/status with channel medi-ai and confirmed true. The model has no direct access to SQL or booking operations.

## Changed files

New files
- MEDI-AI.md
- database/ai.sql
- backend/routes/ai.js
- backend/services/ai.js, report.js, scan.js
- frontend/css/ai.css
- frontend/js/ai.js, ai-tools.js, summary-pdf.js
- tests/report.js

Updated files
- README.md
- backend/.env (private, ignored), .env.example, package.json, package-lock.json, server.js
- backend/controllers/dashboard.js, backend/routes/actions.js
- frontend/css/style.css, frontend/js/auth.js, frontend/js/dashboard.js
- tests/workflow.js, tests/browser.js

## Automated checks

Run node ../tests/report.js from backend for a synthetic PDF and printed range tests. For the full suite use the isolated MySQL test-account instructions in README.md and run

~~~powershell
$env:BROWSER_TEST = "1"
npm.cmd test
Remove-Item Env:BROWSER_TEST
~~~

Tests use random temporary credentials and simulate the Gemini transport for connection and quota checks and use an isolated random test database. They do not verify model quality, live provider quota behavior, real patient suitability or external AI transmission. Use the manual checks above with synthetic inputs after configuring your own key.
