import { Client, Account, ID, OAuthProvider } from 'https://cdn.jsdelivr.net/npm/appwrite@16.0.2/+esm';

let cachedClient = null;
let cachedAccount = null;
let cachedConfig = {
  endpoint: 'https://sgp.cloud.appwrite.io/v1',
  projectId: '6b1ee03500170d904dc6'
};

async function loadAppwriteConfig() {
  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.appwrite?.endpoint && data?.appwrite?.projectId) {
        cachedConfig = {
          endpoint: String(data.appwrite.endpoint).trim(),
          projectId: String(data.appwrite.projectId).trim()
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

export async function sendAppwriteEmailLink(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Please enter a valid email address.');
  }

  const account = await getAppwriteAccount();
  const redirectUrl = `${window.location.origin}/?verifyEmail=1`;

  try {
    // Magic URL token sends the link; verification becomes true only after clicking & completing
    await account.createMagicURLToken(ID.unique(), cleanEmail, redirectUrl);
    return {
      sent: true,
      email: cleanEmail,
      emailVerified: false,
      message: 'Verification link sent. Open your email inbox and click the link.'
    };
  } catch (err) {
    throw new Error(err?.message || 'Failed to send verification link.');
  }
}

export async function completeEmailLinkFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const userId = params.get('userId') || params.get('uid');
  const secret = params.get('secret') || params.get('token');

  if (!userId || !secret) {
    return { completed: false, emailVerified: false };
  }

  const account = await getAppwriteAccount();
  try {
    await account.updateMagicURLSession(userId, secret);
    const me = await account.get();
    const isVerified = Boolean(me?.emailVerification === true);
    window.history.replaceState({}, document.title, window.location.pathname);
    return {
      completed: true,
      uid: me?.$id || userId,
      email: String(me?.email || '').trim().toLowerCase(),
      name: me?.name || '',
      emailVerified: isVerified
    };
  } catch (err) {
    throw new Error(err?.message || 'Could not verify email link.');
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
  if (!cleanEmail) {
    throw new Error('Please enter your registered email address.');
  }

  const account = await getAppwriteAccount();
  const redirectUrl = `${window.location.origin}/?resetPassword=1`;

  try {
    await account.createRecovery(cleanEmail, redirectUrl);
    return {
      sent: true,
      email: cleanEmail,
      message: 'Password reset link sent to your email.'
    };
  } catch (err) {
    throw new Error(err?.message || 'Failed to send password reset link.');
  }
}

export async function completePasswordResetFromUrl(newPassword) {
  const params = new URLSearchParams(window.location.search);
  const userId = params.get('userId');
  const secret = params.get('secret');

  if (!userId || !secret) {
    return { completed: false };
  }

  const account = await getAppwriteAccount();
  await account.updateRecovery(userId, secret, newPassword);
  window.history.replaceState({}, document.title, window.location.pathname);
  return { completed: true };
}

export async function verifyAppwritePasswordLogin(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const account = await getAppwriteAccount();

  try {
    try {
      await account.deleteSession('current');
    } catch {
      // Ignore if no active session exists
    }
    await account.createEmailPasswordSession(cleanEmail, password);
    const me = await account.get();
    return {
      verified: true,
      uid: me?.$id || '',
      email: String(me?.email || cleanEmail).trim().toLowerCase(),
      name: me?.name || '',
      emailVerified: Boolean(me?.emailVerification === true)
    };
  } catch (err) {
    throw new Error(err?.message || 'Invalid email or password.');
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
        : 'Google Sign-In was cancelled or failed. Check Appwrite Google OAuth provider & localhost platform.'
    );
  }

  if (oauthStatus !== 'google') return null;

  const account = await getAppwriteAccount();
  let me = null;
  try {
    me = await account.get();
  } catch (err) {
    throw new Error(err?.message || 'Could not read Appwrite Google session after redirect.');
  }

  const resolvedEmail = String(me?.email || '').trim().toLowerCase();
  if (!resolvedEmail) {
    throw new Error('Google account email was not returned by Appwrite.');
  }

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