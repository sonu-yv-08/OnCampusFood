import { Client, Account, ID, OAuthProvider } from 'https://cdn.jsdelivr.net/npm/appwrite@16.0.2/+esm';

const COOKIE_CONSENT_KEY = 'ocf_cookie_consent_v1';
function isNativeApp() {
  try {
    if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
      return true;
    }
    const proto = window.location.protocol;
    if (proto === 'capacitor:' || proto === 'ionic:' || proto === 'file:') return true;
    const host = window.location.hostname;
    if ((host === 'localhost' || host === '127.0.0.1') && !window.location.port) return true;
  } catch {}
  return false;
}
const APP_WEB_ORIGIN = isNativeApp() ? 'https://oncampusfood.me' : window.location.origin;
const API_BASE = isNativeApp()
  ? 'https://oncampusfood.me/api'
  : ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? 'http://localhost:5000/api'
      : '/api');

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
  const redirectUrl = `${APP_WEB_ORIGIN}/index.html?verifyEmail=1&email=${encodeURIComponent(cleanEmail)}`;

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

let activeVerifyLinkPromise = null;

export async function completeEmailLinkFromUrl(customParams = null) {
  const params = customParams instanceof URLSearchParams
    ? customParams
    : new URLSearchParams(window.location.search);
  const isVerifyFlow = params.get('verifyEmail') === '1';
  const userId = (params.get('userId') || params.get('uid') || '').trim();
  const secret = (params.get('secret') || params.get('token') || '').trim();
  const emailFromUrl = String(params.get('email') || '').trim().toLowerCase();

  if (!isVerifyFlow || !userId || !secret) {
    return { completed: false, emailVerified: false, email: emailFromUrl };
  }

  if (activeVerifyLinkPromise) return activeVerifyLinkPromise;

  activeVerifyLinkPromise = (async () => {
    const account = await getAppwriteAccount();
    try {
      // Avoid burning the single-use token if this browser is already verified for the same email
      try {
        const existingMe = await account.get();
        const existingEmail = String(existingMe?.email || '').trim().toLowerCase();
        if (existingEmail && (!emailFromUrl || existingEmail === emailFromUrl) && existingMe?.emailVerification === true) {
          const jwtToken = await createSafeJwt(account);
          return {
            completed: true,
            uid: existingMe?.$id || userId,
            email: existingEmail,
            name: existingMe?.name || '',
            emailVerified: true,
            appwriteJwt: jwtToken
          };
        }
      } catch {}

      try {
        await account.updateMagicURLSession(userId, secret);
      } catch (firstErr) {
        const msg = `${String(firstErr?.type || '')} ${String(firstErr?.message || '')}`.toLowerCase();
        if (msg.includes('session') && (msg.includes('active') || msg.includes('prohibited') || msg.includes('already'))) {
          try { await account.deleteSession('current'); } catch {}
          await account.updateMagicURLSession(userId, secret);
        } else {
          throw firstErr;
        }
      }

      const me = await account.get();
      const resolvedEmail = String(me?.email || emailFromUrl).trim().toLowerCase();
      const isVerified = Boolean(resolvedEmail && me?.emailVerification === true);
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
      throw normalizeAuthError(err, 'Could not verify email link. If you requested a new link, open the newest email.');
    } finally {
      activeVerifyLinkPromise = null;
    }
  })();

  return activeVerifyLinkPromise;
}

export async function checkAppwriteEmailVerified(expectedEmail = '') {
  const cleanExpected = String(expectedEmail || '').trim().toLowerCase();
  const account = await getAppwriteAccount();
  try {
    const me = await account.get();
    const actualEmail = String(me?.email || '').trim().toLowerCase();
    const matchesEmail = !cleanExpected || actualEmail === cleanExpected;
    const isVerified = Boolean(matchesEmail && me?.emailVerification === true);

    const jwtToken = isVerified ? await createSafeJwt(account) : '';

    return {
      verified: isVerified,
      uid: isVerified ? (me?.$id || '') : '',
      email: actualEmail,
      emailVerified: isVerified,
      appwriteJwt: jwtToken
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
  const redirectUrl = `${APP_WEB_ORIGIN}/index.html?resetPassword=1&email=${encodeURIComponent(cleanEmail)}`;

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

export async function handleGoogleOAuthCallback(customParams = null) {
  const isCustom = Boolean(customParams);
  const params = customParams instanceof URLSearchParams
    ? customParams
    : new URLSearchParams(window.location.search);
  const oauthStatus = String(params.get('oauth') || '').trim();
  const oauthError = params.get('error') || params.get('message') || '';
  const userId = String(params.get('userId') || '').trim();
  const secret = String(params.get('secret') || '').trim();

  if (!isCustom && ['google', 'google_token', 'failed', 'app_failed'].includes(oauthStatus)) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  if (oauthStatus === 'failed' || oauthStatus === 'app_failed') {
    throw new Error(
      oauthError
        ? `Google Sign-In failed: ${decodeURIComponent(oauthError)}`
        : 'Google Sign-In was cancelled or failed. Please try again.'
    );
  }

  // App-initiated Google Sign-In finished in system browser -> hand token back to native app
  if (oauthStatus === 'app_google' && userId && secret) {
    return { handoffToApp: true, userId, secret };
  }

  if (oauthStatus !== 'google' && oauthStatus !== 'google_token') return null;

  const account = await getAppwriteAccount();

  // Modern token-based OAuth callback (no third-party cookies required!)
  if (userId && secret) {
    try {
      await account.createSession(userId, secret);
    } catch (firstErr) {
      const msg = `${String(firstErr?.type || '')} ${String(firstErr?.message || '')}`.toLowerCase();
      if (msg.includes('session') && (msg.includes('active') || msg.includes('prohibited') || msg.includes('already'))) {
        try { await account.deleteSession('current'); } catch {}
        await account.createSession(userId, secret);
      } else {
        throw normalizeAuthError(firstErr, 'Could not complete Google Sign-In session.');
      }
    }
  }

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
  const cfg = await loadAppwriteConfig();
  const baseEndpoint = String(cfg.endpoint || 'https://sgp.cloud.appwrite.io/v1').trim().replace(/\/+$/, '');
  const projectId = String(cfg.projectId || '').trim();
  if (!projectId) {
    throw new Error('Appwrite project configuration is missing.');
  }

  const native = isNativeApp();
  const successUrl = native
    ? 'https://oncampusfood.me/index.html?oauth=app_google'
    : `${APP_WEB_ORIGIN}/index.html?oauth=google_token`;
  const failureUrl = native
    ? 'https://oncampusfood.me/index.html?oauth=app_failed'
    : `${APP_WEB_ORIGIN}/index.html?oauth=failed`;

  const tokenOAuthUrl =
    `${baseEndpoint}/account/tokens/oauth2/google` +
    `?project=${encodeURIComponent(projectId)}` +
    `&success=${encodeURIComponent(successUrl)}` +
    `&failure=${encodeURIComponent(failureUrl)}`;

  if (native) {
    // Open in system Chrome browser so Google never rejects WebView with 403: disallowed_useragent
    try {
      if (window.AndroidAuth && typeof window.AndroidAuth.openExternalUrl === 'function') {
        const opened = window.AndroidAuth.openExternalUrl(tokenOAuthUrl);
        if (opened) return { launchedExternal: true };
      }
    } catch {}
    try {
      const w = window.open(tokenOAuthUrl, '_system');
      if (w) return { launchedExternal: true };
    } catch {}
    window.location.href = tokenOAuthUrl;
    return { launchedExternal: true };
  }

  try {
    window.location.href = tokenOAuthUrl;
    return { redirecting: true };
  } catch (err) {
    throw normalizeAuthError(err, 'Could not start Google Sign-In.');
  }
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