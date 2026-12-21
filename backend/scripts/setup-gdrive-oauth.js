'use strict';

/**
 * Interactive one-time OAuth 2.0 helper for OnCampusFood's DEDICATED Google account.
 *
 * Security guarantees:
 *  - Forces Google account chooser (prompt=select_account consent).
 *  - Requests ONLY least-privilege scope: https://www.googleapis.com/auth/drive.file
 *  - Never scans, lists, reads, or uploads any Drive files.
 *  - Binds loopback callback server strictly to 127.0.0.1.
 *  - Prints GDRIVE_UPLOAD_APPROVED=false so you MUST verify the account email before enabling uploads.
 *
 * Run from repo root:
 *   node backend/scripts/setup-gdrive-oauth.js
 */
const http = require('http');
const crypto = require('crypto');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const { GDRIVE_SCOPES } = require('../src/gdrive/config');

async function main() {
  const clientId = String(process.env.GDRIVE_OAUTH_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GDRIVE_OAUTH_CLIENT_SECRET || '').trim();
  const redirectUri = String(process.env.GDRIVE_OAUTH_REDIRECT_URI || 'http://127.0.0.1:53682/callback').trim();

  if (!clientId || !clientSecret) {
    console.error('Missing GDRIVE_OAUTH_CLIENT_ID or GDRIVE_OAUTH_CLIENT_SECRET in backend/.env.');
    console.error('Create an OAuth 2.0 Client ID (Desktop or Web with redirect URI) in Google Cloud Console first.');
    process.exit(1);
  }

  let parsedRedirect;
  try {
    parsedRedirect = new URL(redirectUri);
  } catch {
    console.error('Invalid GDRIVE_OAUTH_REDIRECT_URI:', redirectUri);
    process.exit(1);
  }

  if (parsedRedirect.hostname !== '127.0.0.1' && parsedRedirect.hostname !== 'localhost') {
    console.error('For security, this CLI script only listens on a loopback redirect URI (127.0.0.1 or localhost).');
    process.exit(1);
  }

  const { OAuth2Client } = require('google-auth-library');
  const { drive } = require('@googleapis/drive');

  const oauth2Client = new OAuth2Client(clientId, clientSecret, redirectUri);
  const csrfState = crypto.randomBytes(24).toString('hex');

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'select_account consent',
    scope: [...GDRIVE_SCOPES],
    include_granted_scopes: false,
    state: csrfState
  });

  console.log('\n=== OnCampusFood Dedicated Google Drive OAuth Setup ===');
  console.log('Scope requested (least privilege):', GDRIVE_SCOPES.join(', '));
  console.log('IMPORTANT: Do NOT choose your personal Gmail unless intended.');
  console.log('Select ONLY the dedicated OnCampusFood business Google account.\n');
  console.log('1) Open this URL manually in your browser (incognito recommended):\n');
  console.log(authUrl);
  console.log('\n2) Waiting for callback on', redirectUri, '...\n');

  const port = Number(parsedRedirect.port) || 53682;
  const host = parsedRedirect.hostname === 'localhost' ? '127.0.0.1' : parsedRedirect.hostname;

  await new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', `http://${host}:${port}`);
        if (reqUrl.pathname !== parsedRedirect.pathname) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }

        const errParam = reqUrl.searchParams.get('error');
        if (errParam) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Authorization declined or failed. You may close this window.');
          server.close();
          return reject(new Error(`OAuth returned error: ${errParam}`));
        }

        const state = reqUrl.searchParams.get('state') || '';
        const code = reqUrl.searchParams.get('code') || '';
        if (!state || state !== csrfState || !code) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Invalid state or missing authorization code.');
          server.close();
          return reject(new Error('CSRF state mismatch or missing authorization code.'));
        }

        const { tokens } = await oauth2Client.getToken(code);
        if (!tokens.refresh_token) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('No refresh token received. Revoke prior access and retry with prompt=select_account consent.');
          server.close();
          return reject(new Error('Google did not return a refresh_token. Ensure prompt=consent and retry.'));
        }

        oauth2Client.setCredentials(tokens);
        const driveApi = drive({ version: 'v3', auth: oauth2Client });
        const about = await driveApi.about.get({
          fields: 'user(emailAddress,displayName),storageQuota(limit,usage)'
        });

        const email = String(about?.data?.user?.emailAddress || '').trim().toLowerCase();
        const displayName = String(about?.data?.user?.displayName || '').trim();
        const limitBytes = about?.data?.storageQuota?.limit;
        const usageBytes = about?.data?.storageQuota?.usage;

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`
          <html><body style="font-family:sans-serif;padding:32px;max-width:560px;margin:auto;">
            <h2>Authorization Captured</h2>
            <p>Authorized Google account: <strong>${email.replace(/[<>&"]/g, '')}</strong></p>
            <p>No files were read or uploaded. Return to your terminal to verify this email before enabling uploads.</p>
          </body></html>
        `);

        console.log('------------------------------------------------------------');
        console.log('AUTHORIZED GOOGLE ACCOUNT:', email, displayName ? `(${displayName})` : '');
        if (limitBytes !== undefined) {
          console.log('Storage Quota:', `${Math.round((Number(usageBytes) || 0) / 1024 / 1024)} MB used / ${Math.round(Number(limitBytes) / 1024 / 1024)} MB total`);
        }
        console.log('------------------------------------------------------------');
        console.log('\nAdd these securely to backend/.env (or your Render/secrets manager):');
        console.log('NOTE: Keep GDRIVE_UPLOAD_APPROVED=false until you confirm the email above!\n');
        console.log(`GDRIVE_ALLOWED_EMAIL=${email}`);
        console.log(`GDRIVE_REFRESH_TOKEN=${tokens.refresh_token}`);
        console.log('GDRIVE_UPLOAD_APPROVED=false');
        console.log('\nGenerate a strong 32-byte encryption key with:');
        console.log('node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
        console.log('\nAfter confirming the email above is your dedicated OnCampusFood account, set:');
        console.log('GDRIVE_ENABLED=true');
        console.log('GDRIVE_UPLOAD_APPROVED=true');
        console.log('');

        server.close();
        resolve();
      } catch (err) {
        server.close();
        reject(err);
      }
    });

    server.on('error', reject);
    server.listen(port, host);
  });
}

main().catch((err) => {
  console.error('OAuth setup failed:', err?.message || err);
  process.exit(1);
});
