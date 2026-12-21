# MediConnect

**Doctor discovery, appointment scheduling and patient follow-up**

MediConnect is a web application for coordinating outpatient visits. A patient can find a doctor, request a time and return to the portal for instructions after the consultation. Doctors manage their own schedules. Administrators maintain the directory and user accounts without needing to read clinical information.

> Educational CSE project. Use fictional data for demonstrations. The application has not undergone a production security or healthcare privacy review.

[Role views](#role-views) · [Booking workflow](#booking-workflow) · [Medi AI](#medi-ai) · [Local setup](#local-setup) · [API reference](#api-reference) · [Tests](#tests)

## Role views

Everyone starts at the same sign-in page. The account determines which dashboard opens.

| View | How to get access | Main tasks |
| --- | --- | --- |
| Admin | Create the first administrator from the backend terminal | Set up the directory, manage accounts and configure AI |
| Doctor | Receive an account from the admin | Publish slots, review requests and document visits |
| Patient | Register from the login page | Search, book, share records and review instructions |

### Admin view

1. **Set up the directory.** Create a department and its specializations. For example, add Medicine and then Cardiology.
2. **Add a doctor.** Enter the doctor's email, registration number and specialty. Copy the temporary password before closing the dialog and deliver it privately.
3. **Manage access.** Deactivate patient or doctor accounts when necessary. Resolve open appointments before archiving a doctor. The system retains linked history and reserves the archived email and registration number.
4. **Review activity.** The activity view lists the latest 250 events. The admin dashboard excludes medical notes, uploaded records and prescriptions.
5. **Manage AI.** Use AI Settings to configure and test the optional Gemini connection.

### Doctor view

1. Sign in with the assigned email and temporary password. Choose a new password and sign in again.
2. Open **Availability** and publish future time slots. Remove unused slots when the schedule changes.
3. Review incoming requests and confirm or reject them. Open **Patients** to review visits grouped by patient.
4. During a confirmed appointment, review the patient's shared record images. Access ends on cancellation or completion unless another confirmed appointment exists with that patient.
5. Mark the visit as completed. Only the assigned doctor can write or update instructions for that completed visit.

### Patient view

1. Register and sign in. Search from **Overview** or **Find doctors** using a partial name, clinic, department or specialization.
2. Narrow the results by availability, minimum experience or maximum fee in INR. Selecting a department narrows the specialization list. **View all** keeps the filters applied to the first three results on Overview.
3. Choose a doctor and an available time. The request starts as **Pending**. Check the appointment status and in-app notifications for the doctor's response.
4. Upload a fictional record image for the consultation if needed. Reschedule an eligible future visit with the same doctor or cancel it.
5. After completion, open the visit to review the doctor's instructions when available.

## Booking workflow

```mermaid
stateDiagram-v2
    [*] --> Pending : Patient requests a slot
    Pending --> Confirmed : Doctor accepts
    Pending --> Rejected : Doctor declines
    Pending --> Cancelled : Cancel
    Confirmed --> Pending : Reschedule
    Confirmed --> Cancelled : Cancel
    Confirmed --> Completed : Finish visit
```

A pending request reserves the slot. MySQL prevents two reservations for the same slot. Rejection or cancellation releases it. Rescheduling a future pending or confirmed visit requires a new confirmation.

**Try a complete demo.** Create a fictional doctor and publish two future slots. Register a patient and request the first slot. Confirm it as the doctor, then reschedule to the second slot as the patient. Check that the status returns to Pending. Confirm again, complete the visit when eligible and add instructions. Verify that the patient can read them and the admin dashboard does not show them.

Use **Refresh** to see changes immediately. Visible dashboards also refresh about every 20 seconds when no dialog is open.

## Medi AI

Patients can use chat, AI Find Doctor, conversational booking and AI Report Analyzer. Doctors have a separate assistant. The interface includes English, Bengali and Hindi language options.

An administrator can open **AI Settings**, save a Gemini key, select **Test API Connection** and enable AI. Review the consent prompt before submitting content to Gemini. Use fictional reports and review generated summaries before relying on them. AI output cannot establish a diagnosis or replace a clinician's judgment.

See [Medi AI configuration](MEDI-AI.md) for setup and verification.

## Architecture

| Layer | Implementation |
| --- | --- |
| Browser | HTML, CSS and vanilla JavaScript dashboards in `frontend/` |
| Application | Node.js and Express serve the pages and JSON API from `backend/` |
| Access control | bcrypt, server-side sessions, role checks and CSRF tokens |
| Storage | MySQL tables defined in `database/schema.sql` and `database/ai.sql` |
| Report processing | PDF.js, Sharp and Tesseract OCR |
| Optional services | Gemini for AI features and SMTP for password recovery |

Uploaded record images are resized and stored as JPEG in MySQL. The original file is discarded. This makes the upload feature unsuitable for diagnostic imaging.

## Local setup

For an **existing installation**, open PowerShell in the repository root and run

```powershell
cd backend
npm.cmd start
```

Open the URL printed by the server. Keep your existing `.env` and database. Skip first-time setup if the database is already initialized.

## Windows setup on a new computer

Use Node.js 24 LTS (24.13 or later) or Node 25.2+, npm, MySQL Community Server 8.0 or 8.4, and optionally MySQL Workbench. Start the MySQL service in Services. Use the same local time zone for the clinic and MySQL. All appointments use the database server's local clock.

1. Open the MediConnect folder in VS Code. From PowerShell run

~~~powershell
cd backend
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
~~~

Copy the generated value to SESSION_SECRET in backend/.env. Keep this value private. Only copy the template during initial setup.

2. Open a MySQL Workbench connection as a database administrator. Run the following in a new query tab. Replace the placeholder with a unique random database password before running.

~~~sql
CREATE DATABASE mediconnect CHARACTER SET utf8mb4;
CREATE USER 'mediconnect'@'localhost' IDENTIFIED BY '<replace-with-random-password>';
GRANT SELECT, INSERT, UPDATE, DELETE ON mediconnect.* TO 'mediconnect'@'localhost';
USE mediconnect;
~~~

In that same connection, select mediconnect as the default schema, open database/schema.sql and execute the entire file once. Then execute database/ai.sql in the same schema. With the command-line MySQL client, use these commands at the mysql prompt after replacing D:/path/to/MediCare with your repository path.

~~~sql
USE mediconnect;
SOURCE D:/path/to/MediCare/database/schema.sql
SOURCE D:/path/to/MediCare/database/ai.sql
~~~

The schema creates empty tables. No accounts or clinical data are seeded.

3. Edit backend/.env. Set DB_PASSWORD to the password created above. Check DB_USER, DB_NAME, DB_HOST and DB_PORT. Use quotes around values containing #. For MySQL caching_sha2_password, run SHOW VARIABLES LIKE 'datadir' in Workbench. Set DB_PUBLIC_KEY to the trusted public_key.pem in that directory using forward slashes, for example "C:/ProgramData/MySQL/MySQL Server 8.4/Data/public_key.pem". If needed, copy just the public key to a readable location. Never use private_key.pem. A missing trusted key can cause PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED. For cloud connections, follow the deployment guide below.

4. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and SMTP_FROM for a real email account to send password reset links. Use port 587 with STARTTLS or 465 with implicit TLS. APP_URL must exactly match the browser origin without a trailing slash. Without SMTP the reset form reports that delivery is unavailable. Links expire after 15 minutes and are single-use. Other features work without SMTP.

5. From backend, create the first administrator interactively. The password is entered at a hidden prompt. Use a unique password of at least 10 characters and at most 72 UTF-8 bytes.

~~~powershell
npm.cmd run admin
npm.cmd start
~~~

Alternatively, npm.cmd start prompts for the initial administrator when the admins table is empty. The setup script refuses to create another initial administrator.

6. Open [MediConnect](http://localhost:3000) and sign in with your email and password. Express serves both the frontend and API. Live Server and opening the HTML directly bypass the backend and will not work. Keep the terminal open. Stop with Ctrl+C. Restart from backend with npm.cmd start.

For local HTTPS, set TLS_CERT and TLS_KEY to the paths of a trusted localhost certificate and its private key, change APP_URL to https://localhost:3000 and open that URL. Secure cookies are enabled with HTTPS. Plain HTTP is limited to local development on loopback. Production mode requires TLS. Sessions are HttpOnly and SameSite=Strict, with a fixed 30-minute lifetime. Password and access changes invalidate old sessions.

## API reference

All paths below are relative to /api. GET session first and keep the session cookie. Every POST requires JSON and X-CSRF-Token with the csrf value from session or the latest login response. IDs are positive JSON integers. Errors return an error string. Common responses include 400 for invalid input, 401 for missing authentication, 403 for forbidden operations, 404 for inaccessible files, 409 for conflicts, 413 for oversized bodies, 429 for throttling and 503 for missing mail configuration.

| Method and path | Access | Input or output |
|---|---|---|
| GET /session | Anyone | csrf and current user or null |
| POST /register | Public | name, email, phone, gender, dob (YYYY-MM-DD), password, confirm. Creates a patient only |
| POST /login | Public | Email and password only. Returns the database role, change and csrf |
| POST /logout | Session | Empty object. Destroys session |
| POST /logout-all | Signed in | Empty object. Revokes all sessions and outstanding password reset links for the account |
| POST /forgot | Public | email |
| POST /reset | Public | token, password, confirm |
| POST /password | Signed in, including temporary access | current, password, confirm. Sign in again |
| POST /doctors/search | Patient | Optional q (up to 150 characters), department and spec IDs, min years, max fee, availability (any, open, today, week or none). Supply doctor ID to retrieve that doctor’s current open slots. Times follow the clinic clock. |
| GET /dashboard | All authorized roles | Role-scoped user, directory, appointments, departments, specialties and relevant records, slots, notifications or logs |
| GET /files/photo/:id | Admin, patients or doctor self | Doctor ID. Returns JPEG |
| GET /files/record/:id | Patient owner or confirmed doctor | Record ID. Returns JPEG |
| POST /departments | Admin | name, optional id to edit |
| POST /departments/remove | Admin | id of unused department |
| POST /specializations | Admin | name, department, optional id to edit |
| POST /specializations/remove | Admin | id of unused specialization |
| POST /doctor | Admin creates or edits, doctor edits self | name, email, phone, gender, specialization, qualifications, registration, experience, clinic, fee, optional photo and id. Optional active on creation. Creation returns id and temporary password |
| POST /patient | Patient self or admin | id, name, phone, gender, dob, email. Patient must supply current password as current to change email |
| POST /account | Admin | id, active boolean, optional remove boolean for doctor archive |
| POST /slot | Doctor | starts in YYYY-MM-DDTHH:mm format |
| POST /slot/remove | Doctor | id of own unreserved slot |
| POST /book | Patient | slot, reason, optional appointment id to reschedule |
| POST /status | Admin, assigned doctor or patient owner | id, status. Patients can only cancel |
| POST /prescription | Assigned doctor | id of completed appointment, instructions |
| POST /record | Patient | title, note, image |
| POST /record/remove | Patient | id of owned record |

Gender accepts Female, Male, Other or Prefer not to say. Images use base64 JPEG or PNG data URLs, maximum 3 MiB and 16 megapixels. Temporary credentials only allow password replacement and sign-out before dashboard access.

## Tests

From backend, configure TEST_DB_USER and TEST_DB_PASSWORD as temporary environment variables for an isolated local MySQL user allowed to create, use and drop databases named mc_test_ followed by a random suffix. The test runner otherwise uses DB_USER and DB_PASSWORD, which normally lack schema creation privileges. Use a separate test server or account and keep elevated privileges out of the application account.

~~~powershell
npm.cmd test
~~~

The suite creates a random database, starts Express and a loopback SMTP inbox on temporary ports, exercises real HTTP requests, queries persisted data independently and drops only the generated database in a finally block. It uses synthetic accounts and does not send external mail. If forcibly interrupted, inspect leftover mc_test_ databases before cleanup.

For the optional desktop and mobile browser workflow, install Google Chrome and run from backend

~~~powershell
npm.cmd ci
$env:BROWSER_TEST = "1"
npm.cmd test
Remove-Item Env:BROWSER_TEST
~~~

Coverage includes admin setup, temporary credentials, department setup, availability, patient registration, booking, rescheduling, rejection, cancellation, completion, prescription visibility, simultaneous requests, unauthorized reads and writes, file validation, password reset and replay, expiry, login throttling and logout. External mail delivery, trusted HTTPS deployment and regulatory compliance require separate validation.


## Cloud deployment

See [GitHub and Render setup](DEPLOY.md) for cloud MySQL, data transfer and production settings.

