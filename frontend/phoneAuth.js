import { Client, Account, ID, OAuthProvider } from 'https://cdn.jsdelivr.net/npm/appwrite@16.0.2/+esm';

const isLocalHost =
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1';

const API_URL = isLocalHost ? 'http://localhost:5000/api' : '/api';

let accountInstance = null;
let cachedConfig = null;

async function getAppwriteAccount() {
  if (accountInstance) return accountInstance;

  const res = await fetch(`${API_URL}/auth/appwrite-config`);
  if (!res.ok) {
    throw new Error('Could not load Appwrite config from server.');
  }
  const cfg = await res.json();
  if (!cfg.endpoint || !cfg.projectId) {
    throw new Error('Appwrite environment variables are missing on server.');
  }

  cachedConfig = cfg;
  const client = new Client()
    .setEndpoint(cfg.endpoint)
    .setProject(cfg.projectId);

  accountInstance = new Account(client);
  return accountInstance;
}

async function ensureAppwriteSession(account, email, password) {
  try {
    return await account.get();
  } catch {
    if (!email || !password || password.length < 6) return null;
    try {
      await account.createEmailPasswordSession(email, password);
      return await account.get();
    } catch (loginErr) {
      if (loginErr?.code === 401) {
        try {
          await account.create(ID.unique(), email, password);
          await account.createEmailPasswordSession(email, password);
          return await account.get();
        } catch (signupErr) {
          if (signupErr?.code === 409) {
            await account.createEmailPasswordSession(email, password);
            return await account.get();
          }
          throw signupErr;
        }
      }
      throw loginErr;
    }
  }
}

export async function sendAppwriteEmailLink(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const pass = String(password || '');

  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid Email Address first!');
  }
  if (pass.length < 6) {
    throw new Error('Password must be at least 6 characters to send verification link!');
  }

  const account = await getAppwriteAccount();
  const sessionUser = await ensureAppwriteSession(account, cleanEmail, pass);
  const redirectUrl = `${window.location.origin}/?verifyEmail=1&email=${encodeURIComponent(cleanEmail)}`;

  await account.createVerification(redirectUrl);

  return {
    uid: sessionUser?.$id || '',
    emailVerified: Boolean(sessionUser?.emailVerification)
  };
}

export async function checkAppwriteEmailVerified(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const pass = String(password || '');
  const account = await getAppwriteAccount();

  const params = new URLSearchParams(window.location.search);
  const userIdFromUrl = params.get('userId');
  const secretFromUrl = params.get('secret');
  const emailFromUrl = String(params.get('email') || cleanEmail || '').trim().toLowerCase();

  let verifiedNow = false;
  if (userIdFromUrl && secretFromUrl) {
    try {
      await account.updateVerification(userIdFromUrl, secretFromUrl);
      verifiedNow = true;
    } catch (verErr) {
      if (String(verErr?.message || '').toLowerCase().includes('already verified')) {
        verifiedNow = true;
      }
    }
  }

  try {
    if (pass.length >= 6 && cleanEmail) {
      await account.createEmailPasswordSession(cleanEmail, pass).catch(() => {});
    }
    const me = await account.get();
    const isVerified = Boolean(me?.emailVerification) || verifiedNow;
    const targetEmail = String(me?.email || emailFromUrl || '').trim().toLowerCase();

    if (isVerified && targetEmail) {
      await fetch(`${API_URL}/auth/sync-email-verified`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail })
      }).catch(() => {});
    }

    return {
      uid: me?.$id || userIdFromUrl || '',
      email: targetEmail,
      emailVerified: isVerified
    };
  } catch {
    if (verifiedNow && emailFromUrl) {
      await fetch(`${API_URL}/auth/sync-email-verified`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailFromUrl })
      }).catch(() => {});
    }
    return {
      uid: userIdFromUrl || '',
      email: emailFromUrl,
      emailVerified: verifiedNow
    };
  }
}

export async function sendAppwritePasswordResetLink(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter your registered Email Address first!');
  }

  const account = await getAppwriteAccount();
  const recoveryUrl = `${window.location.origin}/?resetPassword=1&email=${encodeURIComponent(cleanEmail)}`;
  await account.createRecovery(cleanEmail, recoveryUrl);
  return true;
}

export async function completeAppwritePasswordRecovery(newPassword, explicitEmail = '') {
  const params = new URLSearchParams(window.location.search);
  const userId = params.get('userId');
  const secret = params.get('secret');
  const email = String(explicitEmail || params.get('email') || '').trim().toLowerCase();

  if (!userId || !secret) {
    return { recovered: false, email: '' };
  }

  const account = await getAppwriteAccount();
  await account.updateRecovery(userId, secret, newPassword, newPassword);

  if (email) {
    await fetch(`${API_URL}/auth/sync-password-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, newPassword })
    }).catch(() => {});
  }

  return { recovered: true, email };
}

export async function verifyAppwritePasswordLogin(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const pass = String(password || '');
  if (!cleanEmail || pass.length < 6) {
    return { verified: false, uid: '', emailVerified: false };
  }

  try {
    const account = await getAppwriteAccount();
    try {
      await account.createEmailPasswordSession(cleanEmail, pass);
    } catch (sessErr) {
      if (!String(sessErr?.message || '').toLowerCase().includes('session is active')) {
        throw sessErr;
      }
    }
    const me = await account.get();
    return {
      verified: true,
      uid: me?.$id || '',
      emailVerified: Boolean(me?.emailVerification)
    };
  } catch {
    return { verified: false, uid: '', emailVerified: false };
  }
}

export async function handleGoogleOAuthCallback() {
  const params = new URLSearchParams(window.location.search);
  const oauthStatus = params.get('oauth');
  if (oauthStatus !== 'google') return null;

  const account = await getAppwriteAccount();
  let me = null;
  try {
    me = await account.get();
  } catch {
    return null;
  }

  const resolvedEmail = String(me?.email || '').trim().toLowerCase();
  if (!resolvedEmail) return null;

  let jwtToken = '';
  try {
    const jwtRes = await account.createJWT();
    jwtToken = jwtRes?.jwt || '';
  } catch {
    jwtToken = '';
  }

  return {
    uid: me.$id,
    name: me.name || resolvedEmail.split('@')[0],
    email: resolvedEmail,
    emailVerified: true,
    appwriteJwt: jwtToken
  };
}

export async function signInWithGoogleOAuth() {
  const account = await getAppwriteAccount();
  const successUrl = `${window.location.origin}/?oauth=google`;
  const failureUrl = `${window.location.origin}/?oauth=failed`;

  account.createOAuth2Session(OAuthProvider.Google, successUrl, failureUrl);
  return null;
}

export const sendFirebaseEmailLink = sendAppwriteEmailLink;
export const checkFirebaseEmailVerified = checkAppwriteEmailVerified;
export const sendFirebasePasswordResetLink = sendAppwritePasswordResetLink;
export const verifyFirebasePasswordLogin = verifyAppwritePasswordLogin;
export const signInWithGooglePopup = signInWithGoogleOAuth;
export function getAppwriteMeta() {
  return cachedConfig;
}