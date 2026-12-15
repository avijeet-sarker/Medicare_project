# MediConnect – A Smart Healthcare and Doctor Appointment Management System

Educational CSE project using HTML, CSS, vanilla JavaScript, Express and MySQL. Use synthetic information only. This project has not undergone production security or healthcare privacy review.

See [Medi AI setup, feature checks, migration and file list](MEDI-AI.md) for the optional Gemini integration.

## Quick start on the configured Windows computer

Open PowerShell and run

~~~powershell
cd D:\projects\doctor\MediConnect\backend
npm.cmd start
~~~

When editing the backend, use `npm.cmd run dev` instead of `npm.cmd start` to reload server code automatically. With normal startup, press Ctrl+C in the running server terminal and run `npm.cmd start` again after backend changes.

On the first run, enter your administrator email, optional name and a password twice. The terminal hides the password. Wait for the URL, then open http://localhost:3000 and sign in with your email and password. On later runs use the same command. The local configuration is already in backend/.env. Keep it private and do not overwrite it. Configure SMTP separately for password recovery.

This computer uses an isolated MySQL instance in %LOCALAPPDATA%\MediConnect on loopback port 33892. LOCAL_MYSQL=1 enables automatic startup with the app. MySQL remains running after Express exits. To stop this private server manually in PowerShell as the same Windows user, use

~~~powershell
$local = "$env:LOCALAPPDATA\MediConnect"
$env:MYSQL_PWD = [Net.NetworkCredential]::new('', (Get-Content "$local\root.dpapi" | ConvertTo-SecureString)).Password
try {
  & "$local\mysql\bin\mysqladmin.exe" --no-defaults --host=127.0.0.1 --port=33892 -uroot shutdown
} finally {
  Remove-Item Env:MYSQL_PWD
}
~~~

## Windows setup on a new computer

Use Node.js 24 LTS (24.13 or later) or Node 25.2+, npm, MySQL Community Server 8.0 or 8.4, and optionally MySQL Workbench. Start the MySQL service in Services. Use the same local time zone for the clinic and MySQL. All appointments use the database server's local clock.

1. Open the MediConnect folder in VS Code. From PowerShell run

~~~powershell
cd D:\projects\doctor\MediConnect\backend
npm.cmd ci
Copy-Item .env.example .env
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

In that same connection, select mediconnect as the default schema, open database/schema.sql and execute the entire file once. Then execute database/ai.sql in the same schema. With the command-line MySQL client, use these commands at the mysql prompt instead of opening the file in Workbench.

~~~sql
USE mediconnect;
SOURCE D:/projects/doctor/MediConnect/database/schema.sql
SOURCE D:/projects/doctor/MediConnect/database/ai.sql
~~~

The schema creates empty tables. No accounts or clinical data are seeded.

3. Edit backend/.env. Set DB_PASSWORD to the password created above. Check DB_USER, DB_NAME, DB_HOST and DB_PORT. Use quotes around values containing #. For MySQL caching_sha2_password, run SHOW VARIABLES LIKE 'datadir' in Workbench. Set DB_PUBLIC_KEY to the trusted public_key.pem in that directory using forward slashes, for example "C:/ProgramData/MySQL/MySQL Server 8.4/Data/public_key.pem". If needed, copy just the public key to a readable location. Never use private_key.pem. A missing trusted key can cause PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED. The application accepts local DB connections only.

4. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and SMTP_FROM for a real email account to send password reset links. Use port 587 with STARTTLS or 465 with implicit TLS. APP_URL must exactly match the browser origin without a trailing slash. Without SMTP the reset form reports that delivery is unavailable. Links expire after 15 minutes and are single-use. Other features work without SMTP.

5. From backend, create the first administrator interactively. The password is entered at a hidden prompt. Use a unique password of at least 10 characters and at most 72 UTF-8 bytes.

~~~powershell
npm.cmd run admin
npm.cmd start
~~~

Alternatively, npm.cmd start prompts for the initial administrator when the admins table is empty. The setup script refuses to create another initial administrator.

6. Open [MediConnect](http://localhost:3000) and sign in with your email and password. Express serves both the frontend and API. Live Server and opening the HTML directly bypass the backend and will not work. Keep the terminal open. Stop with Ctrl+C. Restart from backend with npm.cmd start.

For local HTTPS, set TLS_CERT and TLS_KEY to the paths of a trusted localhost certificate and its private key, change APP_URL to https://localhost:3000 and open that URL. Secure cookies are enabled with HTTPS. Plain HTTP is limited to local development on loopback. Production mode requires TLS. Sessions are HttpOnly and SameSite=Strict, with a fixed 30-minute lifetime. Password and access changes invalidate old sessions.

## Using the portal

- Admin creates a department and specialization first, then adds a doctor under Doctors. Copy the one-time temporary password before closing the dialog and deliver it privately. Credentials and personal information do not belong in Git.
- Doctors sign in, replace the temporary password, sign in again and publish future slots under Availability. The administrator controls their verified email, registration number and specialty.
- Patients register on the login page. Search on Overview or Find doctors by partial name, clinic, department or specialization. Combine filters with availability, minimum experience and maximum fee. Selecting a department narrows the specialization choices. Overview previews the first three matches. Use View all to retain filters in the full directory. Select an available time to request an appointment. Fees are in Indian rupees.
- Pending requests may become Confirmed, Rejected or Cancelled. Confirmed visits may become Completed or Cancelled. Rescheduling a future open visit with the same doctor returns it to Pending. Cancelled and rejected times become available again. A database uniqueness constraint enforces one reservation per slot.
- Only the assigned doctor can write or update instructions for a completed visit. Uploaded images are visible to the patient and doctors with a currently confirmed appointment for that patient. Access closes on cancellation or completion unless another confirmed appointment exists. Images are decoded, resized and stored as JPEG in MySQL. The original file is not retained. This is unsuitable for diagnostic imaging.
- Admin can deactivate patients or doctors and archive doctors after resolving open appointments. Archiving retains linked history and reserves the email and registration number. The admin dashboard excludes medical notes, records and prescriptions. The activity view shows the latest 250 entries.
- Use Refresh for immediate updates. Visible dashboards also poll about every 20 seconds outside modals. Notifications appear inside the portal.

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
