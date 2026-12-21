# OnCampusFood — Google Drive Secure Backup, Reports & Document Guide

## 1. Architecture Overview

```text
OnCampusFood Frontend (admin.html + admin-backups.js)
        │  Authorization: Bearer <admin-jwt> (strict dual-check)
        ▼
Existing Node.js / Express Backend (backend/server.js)
        ├── /api/auth, /api/food, /api/orders   (unchanged)
        └── /api/admin/*                        (new backend/src/gdrive/)
                ├── Existing Appwrite Database (oncampusfood_DB)
                │     ├── Existing tables: users, food_items, orders, admin_seller_chats
                │     └── Additive metadata tables: backup_logs, audit_logs,
                │         system_error_logs, seller_documents, settlements
                └── Official Google Drive API v3 (drive.file scope only)
                      └── Dedicated OnCampusFood Google Account
                            └── OnCampusFood_Business_Vault/
                                  ├── Backups/Daily/
                                  ├── Backups/Weekly/
                                  ├── Reports/Payments/
                                  ├── Reports/Analytics/
                                  ├── Reports/Monitoring/
                                  ├── SellerDocuments/
                                  └── AuditLogs/
```

Google Drive is strictly **secondary storage**. Appwrite remains the primary database. **No public Drive links are ever created.**

---

## 2. Dedicated Google Account Setup (Manual Authorization Required)

> **CRITICAL:** Do NOT authorize your personal Gmail unless you intend it to own OnCampusFood backups. Create or sign into a **separate, dedicated Google account** for OnCampusFood before running OAuth setup.

1. Sign into Google Cloud Console **with the dedicated OnCampusFood account** (or create a dedicated project for OnCampusFood).
2. Enable **Google Drive API** (`drive.googleapis.com`).
3. Configure **OAuth Consent Screen**:
   - Add scope: `https://www.googleapis.com/auth/drive.file` (least privilege — app can ONLY access files/folders it creates).
   - **Important:** Publish the OAuth app status to **In production** (otherwise Google expires refresh tokens every **7 days** in *Testing* mode).
4. Create **OAuth 2.0 Client ID** (Application type: **Web application** or **Desktop app**).
   - Add authorized redirect URI: `http://127.0.0.1:53682/callback`.
5. Put `GDRIVE_OAUTH_CLIENT_ID` and `GDRIVE_OAUTH_CLIENT_SECRET` into `backend/.env` (never commit `.env`).
6. Run the interactive authorization helper (opens NO browser automatically; forces `prompt=select_account consent`):
   ```bash
   node backend/scripts/setup-gdrive-oauth.js
   ```
7. Open the printed URL in an **incognito window**, select the **dedicated OnCampusFood Google account**, approve `drive.file`, and check the exact email printed in your terminal.
8. Save the printed `GDRIVE_REFRESH_TOKEN` and `GDRIVE_ALLOWED_EMAIL` in `backend/.env` (or Render Environment Variables), **keeping `GDRIVE_UPLOAD_APPROVED=false` first**.
9. Generate an AES-256-GCM encryption key (store securely offline as well — **losing this key makes encrypted backups unrecoverable!**):
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Set `BACKUP_ENCRYPTION_KEY=<64-hex>` and `BACKUP_ENCRYPTION_KEY_ID=v1`.
10. Open the Admin Panel → **Drive Backups**, click **Verify Live Connection**, confirm the displayed **Authorized Account** email matches your dedicated business account, and ONLY THEN set:
    ```env
    GDRIVE_ENABLED=true
    GDRIVE_UPLOAD_APPROVED=true
    ```

---

## 3. Additive Appwrite Metadata Tables

Preview without modifying Appwrite:
```bash
node backend/scripts/setup-backup-tables.js --dry-run
```

Create the 5 private additive tables (`permissions: []`, zero edits to existing tables):
```bash
node backend/scripts/setup-backup-tables.js
```

Tables created:
- `backup_logs`
- `audit_logs`
- `system_error_logs`
- `seller_documents`
- `settlements`

Ensure `APPWRITE_API_KEY` includes scopes: `databases.read`, `tables.read`, `tables.write`, `rows.read`, `rows.write`, `users.read`, `files.read`.

---

## 4. Database Backup Strategy & Caveats

- **Dynamic discovery:** Calls `tablesDB.listTables(DATABASE_ID)` so current tables (`users`, `food_items`, `orders`, `admin_seller_chats`, plus the 5 new tables) AND any future tables (`reviews`, `coupons`, `payments`, `order_items`) are backed up automatically.
- **Uncapped pagination:** Cursor-paginates every table completely (`Query.limit(100)` + `Query.cursorAfter`), preserving `$id`, `$createdAt`, `$updatedAt`, and `$permissions`, and verifies `fetchedCount === reportedTotal`.
- **Encryption & integrity:** `gzip` → `AES-256-GCM` with AAD-bound JSON header (`OCFBK1` format) → local roundtrip self-verification → Drive upload → Google-returned `sha256Checksum`/`md5Checksum` + byte-size verification → separate sidecar `.manifest.json` (no PII).
- **Retention:** Default `14` daily backups (`Backups/Daily`), `8` weekly archives (`Backups/Weekly`), always retaining at least 1 valid newest archive.
- **Important Appwrite Cloud caveat:** Logical exports cannot read/clone raw Appwrite Auth password hashes, MFA secrets, or active sessions. Full raw database engine snapshots require **Appwrite Cloud Pro ($25/mo+) or Enterprise** (`ENABLE_APPWRITE_NATIVE_BACKUPS=true`).

---

## 5. Production Deployment (Render + GitHub Actions Free Cron)

Render Free tier sleeps after inactivity and has an ephemeral filesystem. Do **not** rely solely on in-process `setInterval` timers.

1. Add all required variables from `backend/.env.example` into **Render → Environment** (never commit `.env`).
   - Keep `BACKUP_CRON_ENABLED=false` on Render Free.
   - Generate `BACKUP_TRIGGER_SECRET` (64-hex random string).
2. In your GitHub repository → **Settings → Secrets and variables → Actions**, add:
   - `OCF_BACKUP_TRIGGER_URL`: `https://oncampusfood.me/api/admin/backups/scheduled-trigger`
   - `OCF_BACKUP_TRIGGER_SECRET`: exact same secret set on Render.
3. The included workflow `.github/workflows/scheduled-backup.yml` runs daily at **20:30 UTC (02:00 IST)** and triggers a `weekly` archive every Sunday using timing-safe HMAC-SHA256 signing with a ±5 minute replay window.
4. Test manually once using **GitHub → Actions → OnCampusFood Scheduled Backup → Run workflow**.

---

## 6. Backup Restoration Guide

1. **Download Archive:** Log into `admin.html` as a designated Admin → **Drive Backups** → click **Download** on the target backup (proxied server-side; no public Drive URLs).
2. **Verify Offline (Safe, Zero DB Writes):**
   ```bash
   node backend/scripts/verify-restore.js --file ./oncampusfood_daily_YYYYMMDDTHHMMSSZ.ocfbk
   ```
   Confirm `Backup Integrity Verification PASSED` and every table prints `[HASH OK]`.
3. **Optional Inspection:**
   ```bash
   node backend/scripts/verify-restore.js --file ./backup.ocfbk --export-json ./inspected.json
   ```
   Delete `./inspected.json` immediately after review.
4. **Restore Into a SEPARATE Recovery Database (Recommended First):**
   The script enforces a safety lock refusing to overwrite the active `APPWRITE_DATABASE_ID`.
   ```bash
   node backend/scripts/verify-restore.js \
     --file ./backup.ocfbk \
     --restore-to-target-database recovery_db_20261220 \
     --confirm-restore
   ```
5. **Verify & Cut Over:**
   - Spot-check row counts, sample `users`, `food_items`, `orders`, and `settlements` in Appwrite Console.
   - Wait for Appwrite index creation if needed, then switch `APPWRITE_DATABASE_ID` in Render only after verifying data integrity.
   - Note: For Appwrite Auth users, inform users to use password reset if restoring solely from a logical export (unless you also have an Appwrite native Pro/Enterprise snapshot).

---

## 7. Key Rotation Procedure

1. Generate a new 64-hex key (`v2`).
2. Move old `v1` key to `BACKUP_PREVIOUS_KEYS=v1:<old-64-hex>`.
3. Set `BACKUP_ENCRYPTION_KEY=<new-64-hex>` and `BACKUP_ENCRYPTION_KEY_ID=v2`.
4. New backups encrypt with `v2`; older `v1` backups remain verifiable/restorable.
5. Remove `v1` from `BACKUP_PREVIOUS_KEYS` only after all `v1` backups expire past retention.
