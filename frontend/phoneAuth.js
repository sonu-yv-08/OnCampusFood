import { Client, Account, ID, OAuthProvider } from 'https://cdn.jsdelivr.net/npm/appwrite@16.0.2/+esm';

const COOKIE_CONSENT_KEY = 'ocf_cookie_consent_v1';
const API_BASE = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  ? 'http://localhost:5000/api'
  : '/api';

let cachedClient = null;
let cachedAccount = null;
let cachedConfig = {
  endpoint: 'https://sgp.cloud.appwrite.io/v1',
  projectId: '6b1ee03500170d904dc6'
};

function hasAcceptedAllCookies() {
  try {
    const raw = localStorage.getItem(COOKIE_CONSENT_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw);
    return parsed?.cookies !== false;
  } catch {
    return true;
  }
}

function normalizeAuthError(err, fallbackMsg) {
  const rawMsg = String(err?.message || '').trim();
  const codeOrType = String(err?.code || err?.type || '').toLowerCase();
  const combined = `${codeOrType} ${rawMsg}`.toLowerCase();

  if (
    codeOrType.includes('409') ||
    combined.includes('user_already_exists') ||
    (combined.includes('already') && (combined.includes('exist') || combined.includes('register')))
  ) {
    return new Error('This email is already registered. Please log in to your account.');
  }

  if (
    combined.includes('invalid_credentials') ||
    combined.includes('invalid credentials') ||
    combined.includes('wrong password')
  ) {
    return new Error('Incorrect email or password. Please check and try again.');
  }

  if (combined.includes('user_not_found') || combined.includes('user not found')) {
    return new Error('No account found with this email. Please sign up first.');
  }

  if (combined.includes('rate_limit') || combined.includes('too many') || err?.code === 429) {
    return new Error('Too many requests right now. Please wait a minute and try again.');
  }

  return new Error(rawMsg || fallbackMsg);
}

async function loadAppwriteConfig() {
  try {
    const res = await fetch(`${API_BASE}/config`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.appwrite?.endpoint && data?.appwrite?.projectId) {
        const nextEndpoint = String(data.appwrite.endpoint).trim();
        const nextProjectId = String(data.appwrite.projectId).trim();
        if (nextEndpoint !== cachedConfig.endpoint || nextProjectId !== cachedConfig.projectId) {
          cachedClient = null;
          cachedAccount = null;
        }
        cachedConfig = {
          endpoint: nextEndpoint,
          projectId: nextProjectId
        };
      }
    }
  } catch {
    // Fallback to default project config
  }
  return cachedConfig;
}

export async function getAppwriteAccount() {
  if (cachedAccount) return cachedAccount;
  const cfg = await loadAppwriteConfig();
  cachedClient = new Client()
    .setEndpoint(cfg.endpoint)
    .setProject(cfg.projectId);
  cachedAccount = new Account(cachedClient);
  return cachedAccount;
}

async function createSafeJwt(account) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const jwtRes = await account.createJWT();
      if (jwtRes?.jwt) return jwtRes.jwt;
    } catch {
      await new Promise(r => setTimeout(r, 250));
    }
  }
  return '';
}

export async function sendAppwriteEmailLink(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address first.');
  }

  const account = await getAppwriteAccount();
  const redirectUrl = `${window.location.origin}/index.html?verifyEmail=1&email=${encodeURIComponent(cleanEmail)}`;

  try {
    await account.createMagicURLToken(ID.unique(), cleanEmail, redirectUrl, false);
    return {
      sent: true,
      email: cleanEmail,
      emailVerified: false,
      message: 'Verification link sent. Open your email inbox (and Spam folder) and click the link.'
    };
  } catch (err) {
    throw normalizeAuthError(err, 'Failed to send verification link.');
  }
}

export async function completeEmailLinkFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const isVerifyFlow = params.get('verifyEmail') === '1';
  const userId = (params.get('userId') || params.get('uid') || '').trim();
  const secret = (params.get('secret') || params.get('token') || '').trim();
  const emailFromUrl = String(params.get('email') || '').trim().toLowerCase();

  if (!isVerifyFlow || !userId || !secret) {
    return { completed: false, emailVerified: false, email: emailFromUrl };
  }

  const account = await getAppwriteAccount();
  try {
    await account.updateMagicURLSession(userId, secret);
    const me = await account.get();
    const resolvedEmail = String(me?.email || emailFromUrl).trim().toLowerCase();
    const isVerified = Boolean(resolvedEmail);
    const jwtToken = await createSafeJwt(account);

    return {
      completed: true,
      uid: me?.$id || userId,
      email: resolvedEmail,
      name: me?.name || '',
      emailVerified: isVerified,
      appwriteJwt: jwtToken
    };
  } catch (err) {
    throw normalizeAuthError(err, 'Could not verify email link. The link may have expired.');
  }
}

export async function checkAppwriteEmailVerified(expectedEmail = '') {
  const cleanExpected = String(expectedEmail || '').trim().toLowerCase();
  const account = await getAppwriteAccount();
  try {
    const me = await account.get();
    const actualEmail = String(me?.email || '').trim().toLowerCase();
    const matchesEmail = !cleanExpected || actualEmail === cleanExpected;
    const isVerified = Boolean(matchesEmail && me?.emailVerification === true);

    return {
      verified: isVerified,
      uid: isVerified ? (me?.$id || '') : '',
      email: actualEmail,
      emailVerified: isVerified
    };
  } catch {
    return { verified: false, uid: '', email: '', emailVerified: false };
  }
}

export async function sendAppwritePasswordResetLink(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter your registered email address.');
  }

  const account = await getAppwriteAccount();
  const redirectUrl = `${window.location.origin}/index.html?resetPassword=1&email=${encodeURIComponent(cleanEmail)}`;

  try {
    await account.createRecovery(cleanEmail, redirectUrl);
    return {
      sent: true,
      email: cleanEmail,
      message: 'Password reset link sent to your email.'
    };
  } catch (err) {
    throw normalizeAuthError(err, 'Failed to send password reset link.');
  }
}

export async function completePasswordResetFromUrl(newPassword) {
  const params = new URLSearchParams(window.location.search);
  const userId = (params.get('userId') || '').trim();
  const secret = (params.get('secret') || '').trim();
  const emailFromUrl = String(params.get('email') || '').trim().toLowerCase();

  const isResetFlow = Boolean(userId && secret);
  if (!isResetFlow) {
    return { completed: false, email: emailFromUrl };
  }

  const account = await getAppwriteAccount();
  try {
    await account.updateRecovery(userId, secret, newPassword);

    let resolvedEmail = emailFromUrl;
    let appwriteJwt = '';
    try {
      try {
        await account.deleteSession('current');
      } catch {}
      if (resolvedEmail) {
        await account.createEmailPasswordSession(resolvedEmail, newPassword);
        const me = await account.get();
        resolvedEmail = String(me?.email || resolvedEmail).trim().toLowerCase();
        appwriteJwt = await createSafeJwt(account);
      }
    } catch {}

    // Sync new password hash into backend users table if Appwrite session JWT is active
    if (resolvedEmail && appwriteJwt) {
      const syncRes = await fetch(`${API_BASE}/auth/sync-appwrite-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: resolvedEmail,
          newPassword,
          appwriteJwt
        })
      });
      if (!syncRes.ok) {
        const errData = await syncRes.json().catch(() => ({}));
        throw new Error(errData?.message || 'Password updated in Auth, but failed to sync with login server. Please try again.');
      }
    } else if (resolvedEmail) {
      throw new Error('Could not verify your session to sync the new password. Please request a new reset link.');
    }

    return { completed: true, recovered: true, email: resolvedEmail };
  } catch (err) {
    throw normalizeAuthError(err, 'Password reset link is invalid or expired.');
  }
}

export async function verifyAppwritePasswordLogin(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { verified: false, emailVerified: false };
  }

  const account = await getAppwriteAccount();

  try {
    try {
      await account.deleteSession('current');
    } catch {
      // Ignore if no active session exists
    }
    await account.createEmailPasswordSession(cleanEmail, password);
    const me = await account.get();
    const jwtToken = await createSafeJwt(account);

    return {
      verified: true,
      uid: me?.$id || '',
      email: String(me?.email || cleanEmail).trim().toLowerCase(),
      name: me?.name || '',
      emailVerified: Boolean(me?.emailVerification === true),
      appwriteJwt: jwtToken
    };
  } catch (err) {
    const normErr = normalizeAuthError(err, 'Appwrite password session not available.');
    return {
      verified: false,
      emailVerified: false,
      error: normErr.message
    };
  }
}

export async function handleGoogleOAuthCallback() {
  const params = new URLSearchParams(window.location.search);
  const oauthStatus = params.get('oauth');
  const oauthError = params.get('error') || params.get('message') || '';

  if (oauthStatus === 'google' || oauthStatus === 'failed') {
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  if (oauthStatus === 'failed') {
    throw new Error(
      oauthError
        ? `Google Sign-In failed: ${decodeURIComponent(oauthError)}`
        : 'Google Sign-In was cancelled or failed. Check Appwrite Google OAuth provider & allowed platforms.'
    );
  }

  if (oauthStatus !== 'google') return null;

  const account = await getAppwriteAccount();
  let me = null;
  try {
    me = await account.get();
  } catch (err) {
    throw normalizeAuthError(err, 'Could not read Appwrite Google session after redirect.');
  }

  const resolvedEmail = String(me?.email || '').trim().toLowerCase();
  if (!resolvedEmail) {
    throw new Error('Google account email was not returned by Appwrite.');
  }

  const jwtToken = await createSafeJwt(account);
  if (!jwtToken) {
    throw new Error('Could not generate session verification token. Please try Google Sign-In again.');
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
  const allCookies = hasAcceptedAllCookies();
  const successUrl = `${window.location.origin}/index.html?oauth=google${allCookies ? '' : '&essentialOnly=1'}`;
  const failureUrl = `${window.location.origin}/index.html?oauth=failed`;

  try {
    await account.createOAuth2Session(OAuthProvider.Google, successUrl, failureUrl);
  } catch (err) {
    throw normalizeAuthError(err, 'Could not start Google Sign-In.');
  }
  return null;
}

export async function signOutAppwriteSession() {
  const account = await getAppwriteAccount();
  try {
    await account.deleteSession('current');
  } catch {
    // Ignore if already signed out
  }
}

export function getAppwriteMeta() {
  return cachedConfig;
}

export const sendFirebaseEmailLink = sendAppwriteEmailLink;
export const checkFirebaseEmailVerified = checkAppwriteEmailVerified;
export const sendFirebasePasswordResetLink = sendAppwritePasswordResetLink;
export const verifyFirebasePasswordLogin = verifyAppwritePasswordLogin;
export const signInWithGooglePopup = signInWithGoogleOAuth;