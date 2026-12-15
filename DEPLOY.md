# Medicare on GitHub and Render

Use synthetic demo data only. The app has no healthcare compliance assessment. Nothing in these instructions syncs local and cloud databases. Run commands in PowerShell from D:\projects\doctor\MediConnect. Keep the entire folder as the repository root.

## 1. Prepare the cloud database

Create a [TiDB Cloud Starter MySQL-compatible instance](https://docs.pingcap.com/tidbcloud/create-tidb-cluster-serverless/) with spending limit 0. Use Connect to get the DNS hostname, port (typically 4000), full prefixed username and trusted CA path. Use a separate schema owner for imports and a dedicated runtime user with SELECT, INSERT, UPDATE and DELETE on mediconnect.*. Use the provider's access controls. TiDB speaks the MySQL protocol but is a different engine. Test booking, cancellation, concurrent slot reservations, AI settings and file retrieval before relying on it. For exact MySQL behavior use MySQL 8 on an Oracle Cloud Always Free compute VM if available, with verified TLS, backups and restricted network access.

Use the MySQL 8 client. Replace placeholders privately and enter credentials at the hidden prompt.

~~~powershell
$bin = "$env:LOCALAPPDATA\MediConnect\mysql\bin"
$cloud = @('--no-defaults','--host=CLOUD_HOST','--port=4000','--user=PREFIX.USER','--ssl-mode=VERIFY_IDENTITY','--ssl-ca=C:/private/ca.pem','-p')
& "$bin\mysql.exe" @cloud
~~~

In that cloud connection only, create a new empty database. Stop if it already exists.

~~~sql
CREATE DATABASE mediconnect CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE mediconnect;
SOURCE database/schema.sql
SOURCE database/ai.sql
SHOW TABLES;
~~~

Expect 19 tables. Stop on any import error. Never run schema.sql against your existing local database.

### Optional copy of existing accounts and records

Skip this section for a fresh demo. For a copy, first take a private full backup, pause local edits and ensure the local MySQL service is running. Check that both schemas match. Use the actual local port, user and database from backend/.env. These examples assume the documented local defaults. Run once into a new cloud schema before starting Render. Keep exports outside Git. The data export includes password hashes, records and uploaded blobs. It excludes sessions, reset links and the two preseeded AI tables. The local database is unchanged. Reconfigure AI preferences and Gemini in the cloud. Keep the original encryption secret privately with your full backup.

~~~powershell
$dir = New-Item -ItemType Directory -Path "$env:LOCALAPPDATA\MedicareBackup-$(Get-Date -Format yyyyMMddHHmmss)"
$opts = @('--no-defaults','--host=127.0.0.1','--port=33892','--user=LOCAL_USER','-p','--single-transaction','--no-tablespaces','--set-gtid-purged=OFF','--hex-blob','--skip-add-drop-table')
& "$bin\mysqldump.exe" @opts "--result-file=$dir/full.sql" mediconnect
if ($LASTEXITCODE) { throw 'Backup failed' }
& "$bin\mysqldump.exe" @opts --no-create-info --skip-add-locks --skip-disable-keys --complete-insert --ignore-table=mediconnect.sessions --ignore-table=mediconnect.password_reset_tokens --ignore-table=mediconnect.ai_settings --ignore-table=mediconnect.ai_connection "--result-file=$dir/records.sql" mediconnect
if ($LASTEXITCODE) { throw 'Export failed' }
Push-Location $dir
try { & "$bin\mysql.exe" @cloud --database=mediconnect --execute="source records.sql" } finally { Pop-Location }
~~~

Compare row counts for all copied tables and verify account login and future appointments. Check the next generated IDs exceed imported IDs. If import fails, stop and investigate before retrying into a separate empty schema. Do not deploy against a partial copy.

## 2. Publish only when ready

Create an empty private GitHub repository. Review the staged filenames before committing. The push below publishes to that private repository.

~~~powershell
git add .gitignore backend frontend database tests README.md MEDI-AI.md DEPLOY.md
git diff --cached --name-only
git commit -m "Prepare Medicare for Render"
git remote add origin https://github.com/YOUR_ACCOUNT/YOUR_REPO.git
git push -u origin main
~~~

## 3. Render settings

New > Web Service > GitHub repository. Branch main, runtime Node, free instance, region near the database, root directory blank. Set health check path /healthz. No static site, persistent disk or separate frontend build is needed.

- Build command is `npm --prefix backend ci --omit=dev --include=optional`
- Start command is `npm --prefix backend start`

Set the following in Environment before deployment. Never paste local .env wholesale.

| Variable | Value |
|---|---|
| NODE_ENV | production |
| NODE_VERSION | 24.x |
| DB_HOST, DB_PORT, DB_USER, DB_PASSWORD | Cloud DNS name, port, full runtime username and its secret |
| DB_NAME | mediconnect |
| DB_TIME_ZONE | +05:30 for India, or match the original clinic offset |
| DB_SSL_CA | Omit for public trust roots. For private CAs use a Render secret file and set /etc/secrets/ca.pem |
| SESSION_SECRET | Generate a fresh random secret of at least 32 characters |
| AI_ENCRYPTION_KEY | Independent stable 32 random bytes encoded as base64 |
| AI_PROVIDER, AI_DAILY_LIMIT | gemini and 100 |
| GEMINI_MODEL | A model ID supported by the Gemini project. Defaults to gemini-3.6-flash |
| ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME | Only when admins is empty. Use a unique random password of 16–72 ASCII characters. Name optional. |

Generate the AI encryption value directly into the clipboard on a trusted machine with clipboard sync disabled. Paste into Render, store securely and clear the clipboard. Never rotate it without a credential migration.

~~~powershell
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" | Set-Clipboard
~~~

Leave PORT, APP_URL, LOCAL_MYSQL, DB_PUBLIC_KEY, TRUST_PROXY, TLS_KEY and TLS_CERT unset. Render provides PORT, RENDER and RENDER_EXTERNAL_URL. For a custom domain set APP_URL to its exact HTTPS origin without a trailing slash. Use only that origin. The server trusts one proxy hop on Render. Avoid exposing a proxy-configured listener directly.

After sign-in remove all ADMIN_ variables and redeploy. Existing administrators are never replaced. In the admin Gemini connection panel save the API key over HTTPS and test it. The key stays encrypted in MySQL. Production never creates an ephemeral local master key.

Check /healthz, /api/session, login, role permissions and a mobile booking. Health checks confirm process liveness after startup, not continuous database availability. Free services sleep after idle time. OCR/PDF processing may exceed free memory. Password reset remains unavailable without SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and SMTP_FROM. Render Free blocks ports 25, 465 and 587. Use a provider offering STARTTLS on an accessible alternative port and test delivery.

References include [Render environment](https://render.com/docs/environment-variables), [free service limits](https://render.com/docs/free), [SMTP restrictions](https://render.com/changelog/free-web-services-will-no-longer-allow-outbound-traffic-to-smtp-ports) and [TiDB connection settings](https://docs.pingcap.com/tidbcloud/select-cluster-tier/).
