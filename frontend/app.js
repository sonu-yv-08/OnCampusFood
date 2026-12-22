import { Storage } from 'https://cdn.jsdelivr.net/npm/appwrite@16.0.2/+esm';
import { getExactProductImage } from './productImages.js';
import { COLLEGES, COLLEGE_EMAIL_DOMAINS, isEmailAllowedForCollege, getCollegeEmailHint, getMatchingCollegesForEmail, getDetectedCollegeForEmail, isGmailEmail, isAllowedEmailDomain } from './colleges.js';
const ADMIN_SUPPORT_EMAIL = 'oncampusfood14@gmail.com';
const COLLEGE_APPROVAL_SHORT_MSG = 'Wait for admin confirmation of your college proof, or mail admin to get approval for shopping and selling products here.';
const ONLY_COLLEGE_OR_GMAIL_MSG = 'Only official college email IDs or @gmail.com addresses are accepted.';
const FRIENDLY_ERROR_MSG = 'Oops! Something went wrong. Please try again or try after sometime.';

function safeReadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

const FALLBACK_COLLEGES = [
  'SRM University-AP',
  'VIT-AP University',
  'KL University',
  'Andhra University',
  'JNTUK Kakinada',
  'IIT Bombay'
];
const FALLBACK_DEFAULT_COLLEGE = '';

const COOKIE_CONSENT_KEY = 'ocf_cookie_consent_v1';
const VERIFIED_EMAIL_BROADCAST_KEY = 'ocf_verified_signup_event';
const SIGNUP_DRAFT_KEY = 'ocf_signup_draft_v1';
const RECENT_LIVE_ORDERS_KEY = 'ocf_recent_live_orders_v1';
const PROFILE_PHOTO_BUCKET_ID = 'profile-photos';
const PRODUCT_PHOTO_BUCKET_ID = 'profile-photos'; // Change to 'product-photos' if you created a separate bucket

// Public GitHub Release APK direct download link (browser-only Download App button)
const APK_DOWNLOAD_URL = 'https://github.com/sonu-yv-08/oncampusfood-app-releases/releases/download/v1.0.0/oncampusfood-app.apk';
// Repo stays private until 5 Jan 2027 (IST) — button auto-activates at launch without redeploying
const APK_PUBLIC_AT_ISO = '2027-01-05T00:00:00+05:30';
const APK_PUBLIC_AT_MS = Date.parse(APK_PUBLIC_AT_ISO);
const IS_APK_DOWNLOAD_PLACEHOLDER = /YOUR_GITHUB_USERNAME|YOUR_APK_REPO/i.test(APK_DOWNLOAD_URL);

const TERMINAL_ORDER_STATUSES = new Set([
  'Delivered',
  'Closed',
  'Closed by Seller',
  'Rejected by Seller',
  'Cancelled by Customer'
]);

let DEFAULT_COLLEGE = FALLBACK_DEFAULT_COLLEGE;
let getSelectedCollege = (fb = FALLBACK_DEFAULT_COLLEGE) => {
  try {
    const saved = localStorage.getItem('ocf_selected_college');
    if (saved !== null) return saved;
  } catch {
    // Ignore storage access errors
  }
  return fb;
};
let setSelectedCollege = (val) => {
  const clean = String(val || '').trim();
  try {
    localStorage.setItem('ocf_selected_college', clean);
  } catch {}
  return clean;
};
let renderCollegeSelectOptions = (selectEl, selectedVal = FALLBACK_DEFAULT_COLLEGE) => {
  if (!selectEl) return;
  const current = String(selectedVal || '').trim();
  const list = Array.from(new Set([...FALLBACK_COLLEGES, current].filter(Boolean)));
  const placeholderOption = `<option value="">Select College</option>`;
  const collegeOptions = list
    .map(c => `<option value="${String(c).replace(/"/g, '&quot;')}">${String(c).replace(/</g, '&lt;')}</option>`)
    .join('');
  selectEl.innerHTML = placeholderOption + collegeOptions;
  selectEl.value = current && list.includes(current) ? current : '';
};

let renderOrdersCollectionHtmlMod = null;
let openOrdersStatusViewMod = null;
let closeOrdersStatusViewMod = null;

let sendAppwriteEmailLink = async () => {
  throw new Error(FRIENDLY_ERROR_MSG);
};
let completeAppwriteEmailLinkFromUrl = async () => ({ completed: false, emailVerified: false });
let checkAppwriteEmailVerified = async () => ({ emailVerified: false });
let sendAppwritePasswordResetLink = async () => {
  throw new Error(FRIENDLY_ERROR_MSG);
};
let completeAppwritePasswordRecovery = async () => ({ recovered: false, email: '' });
let verifyAppwritePasswordLogin = async () => ({ verified: false, emailVerified: false });
let signInWithGoogleOAuth = async () => {
  throw new Error(FRIENDLY_ERROR_MSG);
};
let handleGoogleOAuthCallback = async () => null;
let signOutAppwriteSession = async () => {};
let getAppwriteAccountFn = null;
let getAppwriteMetaFn = () => ({
  endpoint: 'https://sgp.cloud.appwrite.io/v1',
  projectId: '6b1ee03500170d904dc6'
});

try {
  const ordersViewMod = await import('./orderView.js');
  if (typeof ordersViewMod.renderOrdersCollectionHtml === 'function') {
    renderOrdersCollectionHtmlMod = ordersViewMod.renderOrdersCollectionHtml;
  }
  if (typeof ordersViewMod.openOrdersStatusView === 'function') {
    openOrdersStatusViewMod = ordersViewMod.openOrdersStatusView;
  }
  if (typeof ordersViewMod.closeOrdersStatusView === 'function') {
    closeOrdersStatusViewMod = ordersViewMod.closeOrdersStatusView;
  }
} catch (err) {
  console.warn('orderView.js fallback active:', err?.message || err);
}

try {
  const collegesMod = await import('./colleges.js');
  if (typeof collegesMod.DEFAULT_COLLEGE === 'string') DEFAULT_COLLEGE = collegesMod.DEFAULT_COLLEGE;
  if (typeof collegesMod.getSelectedCollege === 'function') getSelectedCollege = collegesMod.getSelectedCollege;
  if (typeof collegesMod.setSelectedCollege === 'function') setSelectedCollege = collegesMod.setSelectedCollege;
  if (typeof collegesMod.renderCollegeSelectOptions === 'function') renderCollegeSelectOptions = collegesMod.renderCollegeSelectOptions;
} catch (err) {
  console.warn('colleges.js fallback active:', err?.message || err);
}

try {
  const authMod = await import('./phoneAuth.js');
  if (typeof authMod.sendAppwriteEmailLink === 'function') sendAppwriteEmailLink = authMod.sendAppwriteEmailLink;
  else if (typeof authMod.sendFirebaseEmailLink === 'function') sendAppwriteEmailLink = authMod.sendFirebaseEmailLink;

  if (typeof authMod.completeEmailLinkFromUrl === 'function') {
    completeAppwriteEmailLinkFromUrl = authMod.completeEmailLinkFromUrl;
  }

  if (typeof authMod.checkAppwriteEmailVerified === 'function') checkAppwriteEmailVerified = authMod.checkAppwriteEmailVerified;
  else if (typeof authMod.checkFirebaseEmailVerified === 'function') checkAppwriteEmailVerified = authMod.checkFirebaseEmailVerified;

  if (typeof authMod.sendAppwritePasswordResetLink === 'function') sendAppwritePasswordResetLink = authMod.sendAppwritePasswordResetLink;
  else if (typeof authMod.sendFirebasePasswordResetLink === 'function') sendAppwritePasswordResetLink = authMod.sendFirebasePasswordResetLink;

  if (typeof authMod.completeAppwritePasswordRecovery === 'function') {
    completeAppwritePasswordRecovery = authMod.completeAppwritePasswordRecovery;
  } else if (typeof authMod.completePasswordResetFromUrl === 'function') {
    completeAppwritePasswordRecovery = async (newPassword, emailFromUrl = '') => {
      const res = await authMod.completePasswordResetFromUrl(newPassword);
      return { recovered: Boolean(res?.completed || res?.recovered), email: res?.email || emailFromUrl };
    };
  }

  if (typeof authMod.verifyAppwritePasswordLogin === 'function') verifyAppwritePasswordLogin = authMod.verifyAppwritePasswordLogin;
  else if (typeof authMod.verifyFirebasePasswordLogin === 'function') verifyAppwritePasswordLogin = authMod.verifyFirebasePasswordLogin;

  if (typeof authMod.signInWithGoogleOAuth === 'function') signInWithGoogleOAuth = authMod.signInWithGoogleOAuth;
  else if (typeof authMod.signInWithGooglePopup === 'function') signInWithGoogleOAuth = authMod.signInWithGooglePopup;

  if (typeof authMod.handleGoogleOAuthCallback === 'function') {
    handleGoogleOAuthCallback = authMod.handleGoogleOAuthCallback;
  }

  if (typeof authMod.signOutAppwriteSession === 'function') {
    signOutAppwriteSession = authMod.signOutAppwriteSession;
  }

  if (typeof authMod.getAppwriteAccount === 'function') {
    getAppwriteAccountFn = authMod.getAppwriteAccount;
  }

  if (typeof authMod.getAppwriteMeta === 'function') {
    getAppwriteMetaFn = authMod.getAppwriteMeta;
  }
} catch (err) {
  console.warn('phoneAuth.js fallback active:', err?.message || err);
}

let cachedStorage = null;

async function getAppwriteStorage() {
  if (cachedStorage) return cachedStorage;
  if (typeof getAppwriteAccountFn === 'function') {
    await getAppwriteAccountFn();
  }
  const { Client } = await import('https://cdn.jsdelivr.net/npm/appwrite@16.0.2/+esm');
  const meta = getAppwriteMetaFn() || {
    endpoint: 'https://sgp.cloud.appwrite.io/v1',
    projectId: '6b1ee03500170d904dc6'
  };
  const client = new Client()
    .setEndpoint(meta.endpoint)
    .setProject(meta.projectId);
  cachedStorage = new Storage(client);
  return cachedStorage;
}

async function dataUrlToFile(dataUrl, fileName = 'profile-avatar.jpg') {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const mime = blob.type || 'image/jpeg';
  return new File([blob], fileName, { type: mime });
}

async function uploadProfilePhotoToAppwriteBucket(dataUrlOrUrl, uid = 'user') {
  const clean = String(dataUrlOrUrl || '').trim();
  if (!clean) return '';
  if (!clean.startsWith('data:image/')) {
    return clean;
  }

  try {
    const storage = await getAppwriteStorage();
    const safeUid = String(uid || 'user').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'user';
    const fileId = `${safeUid}_${Date.now()}`.slice(0, 36);
    const fileObj = await dataUrlToFile(clean, `profile_${safeUid}.jpg`);
    const created = await storage.createFile(PROFILE_PHOTO_BUCKET_ID, fileId, fileObj);
    const meta = getAppwriteMetaFn() || {
      endpoint: 'https://sgp.cloud.appwrite.io/v1',
      projectId: '6b1ee03500170d904dc6'
    };
    return `${meta.endpoint}/storage/buckets/${PROFILE_PHOTO_BUCKET_ID}/files/${created.$id}/view?project=${meta.projectId}`;
  } catch (err) {
    console.warn('Appwrite bucket upload fallback to cropped image:', err?.message || err);
    return clean;
  }
}

async function uploadProductPhotoToAppwriteBucket(dataUrlOrUrl, sellerId = 'seller') {
  const clean = String(dataUrlOrUrl || '').trim();
  if (!clean) return '';
  if (!clean.startsWith('data:image/')) {
    return clean;
  }

  const storage = await getAppwriteStorage();
  const safeId = String(sellerId || 'seller').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 18) || 'seller';
  const fileId = `prod_${safeId}_${Date.now()}`.slice(0, 36);
  const fileObj = await dataUrlToFile(clean, `${fileId}.jpg`);
  const created = await storage.createFile(PRODUCT_PHOTO_BUCKET_ID, fileId, fileObj);
  const meta = getAppwriteMetaFn() || {
    endpoint: 'https://sgp.cloud.appwrite.io/v1',
    projectId: '6b1ee03500170d904dc6'
  };
  return `${meta.endpoint}/storage/buckets/${PRODUCT_PHOTO_BUCKET_ID}/files/${created.$id}/view?project=${meta.projectId}`;
}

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

const isLocalHost =
  !isNativeApp() &&
  (window.location.hostname === 'localhost' ||
   window.location.hostname === '127.0.0.1');

const API_URL = isNativeApp()
  ? 'https://oncampusfood.me/api'
  : (isLocalHost ? 'http://localhost:5000/api' : '/api');

const TWO_MIN_MS = 2 * 60 * 1000;
const DELIVERED_GRACE_MS = 2 * 60 * 1000;
const MAX_OLD_ORDERS = 10;
const ORDERS_POLL_MS = 20000;

const ORDER_TRACK_STEPS = [
  { key: 'confirmed', label: 'Order Confirmed' },
  { key: 'prepare', label: 'Prepare' },
  { key: 'on_the_way', label: 'On the Way' },
  { key: 'delivered', label: 'Delivered' }
];

export const SELLER_CATEGORIES = [
  'Snacks',
  'Biscuits',
  'Meals',
  'Beverages',
  'Marketplace'
];

const IMG_POOL = {
  kurkure: './products/kurkure-masala-munch.jpg',
  chips: 'https://images.unsplash.com/photo-1613919113640-25732ec5e61f?auto=format&fit=crop&w=600&q=80',
  nachos: 'https://images.unsplash.com/photo-1621447504864-d8686e12698c?auto=format&fit=crop&w=600&q=80',
  fries: 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=600&q=80',
  samosa: 'https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=600&q=80',
  momos: 'https://images.unsplash.com/photo-1534422298391-e4f8c172dddb?auto=format&fit=crop&w=600&q=80',
  sandwich: 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=600&q=80',
  burger: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=600&q=80',
  chocolate: 'https://images.unsplash.com/photo-1499636136210-6f4ee915583e?auto=format&fit=crop&w=600&q=80',
  brownie: 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=600&q=80',
  biscuit: 'https://images.unsplash.com/photo-1558961363-fa8fdf82db35?auto=format&fit=crop&w=600&q=80',
  cookie: 'https://images.unsplash.com/photo-1590080875515-8a3a8dc5735e?auto=format&fit=crop&w=600&q=80',
  coldDrink: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?auto=format&fit=crop&w=600&q=80',
  coldCoffee: 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=600&q=80',
  shake: 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=600&q=80',
  soda: 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=600&q=80',
  chai: 'https://images.unsplash.com/photo-1561336313-0bd5e0b27ec8?auto=format&fit=crop&w=600&q=80',
  noodles: 'https://images.unsplash.com/photo-1612929633738-8fe44f7ec841?auto=format&fit=crop&w=600&q=80',
  maggiBowl: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=600&q=80',
  roll: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?auto=format&fit=crop&w=600&q=80',
  friedRice: 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=600&q=80',
  curryMeal: 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=600&q=80',
  dosa: 'https://images.unsplash.com/photo-1668236543090-82eba5ee5976?auto=format&fit=crop&w=600&q=80',
  idli: 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?auto=format&fit=crop&w=600&q=80',
  omelette: 'https://images.unsplash.com/photo-1525351484163-7529414342d8?auto=format&fit=crop&w=600&q=80',
  pizza: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=600&q=80',
  marketplace: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=600&q=80'
};

function renderFriendlyErrorUI(containerIdOrEl, onRetry) {
  if (typeof window.showFriendlyErrorInElement === 'function') {
    window.showFriendlyErrorInElement(containerIdOrEl, onRetry);
    return;
  }
  const container = typeof containerIdOrEl === 'string'
    ? document.getElementById(containerIdOrEl)
    : containerIdOrEl;
  if (!container) return;
  container.innerHTML = `
    <div style="background:#fff;border:2px solid #16a34a;border-radius:16px;padding:24px;text-align:center;max-width:360px;margin:16px auto;box-shadow:0 8px 24px rgba(0,0,0,0.08);">
      <div style="font-size:2.2rem;margin-bottom:8px;">😅</div>
      <div style="font-weight:800;font-size:1.15rem;color:#111827;margin-bottom:4px;">Oops! Something went wrong</div>
      <div style="font-size:0.9rem;color:#4b5563;margin-bottom:16px;">Please try again</div>
      <button type="button" class="ocf-inline-retry" style="background:#ea580c;color:#fff;border:none;border-radius:999px;padding:10px 22px;font-weight:700;cursor:pointer;">Try again</button>
    </div>
  `;
  const btn = container.querySelector('.ocf-inline-retry');
  if (btn) {
    btn.addEventListener('click', () => {
      if (typeof onRetry === 'function') onRetry();
      else window.location.reload();
    });
  }
}

function acceptAllCookiesAndCache() {
  try {
    localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify({
      accepted: true,
      cookies: true,
      localStorageCache: true,
      timestamp: Date.now()
    }));
  } catch {}
  document.getElementById('ocf-cookie-consent-modal')?.remove();
}

function declineOptionalCookies() {
  try {
    localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify({
      accepted: true,
      cookies: false,
      localStorageCache: true,
      timestamp: Date.now()
    }));
  } catch {}
  document.getElementById('ocf-cookie-consent-modal')?.remove();
}

const CURRENT_APP_VERSION = '1.0.0';
const APP_APPLIED_VERSION_KEY = 'ocf_app_applied_version_v1';

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

async function applyInAppUpdate(latest, btn, note) {
  btn.disabled = true;
  btn.textContent = 'Updating...';
  try {
    if ('caches' in window && typeof window.caches.keys === 'function') {
      const keys = await window.caches.keys();
      await Promise.all(keys.map(k => window.caches.delete(k)));
    }
    if (navigator.serviceWorker && typeof navigator.serviceWorker.getRegistrations === 'function') {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.update().catch(() => {})));
    }
    localStorage.setItem(APP_APPLIED_VERSION_KEY, latest);
  } catch {}
  if (note) {
    note.textContent = `Updated to v${latest}. Reloading...`;
    note.classList.remove('hidden');
  }
  btn.textContent = 'Updated!';
  setTimeout(() => {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('ocf_v', latest);
    window.location.replace(nextUrl.toString());
  }, 450);
}

async function checkForAppUpdateIfNative() {
  // Strictly APK / native app only — never show on the web version
  if (!isNativeApp()) return;

  const banner = document.getElementById('app-update-banner');
  const btn = document.getElementById('app-update-btn');
  const note = document.getElementById('app-update-note');
  if (!banner || !btn) return;

  try {
    const res = await fetch(`${API_URL}/app-version`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    const latest = String(data?.latestVersion || '').trim();
    const rawUrl = String(data?.updateUrl || '').trim();
    const notes = String(data?.releaseNotes || '').trim();
    const inAppReload = data?.inAppReload !== false;

    let appliedVersion = CURRENT_APP_VERSION;
    try {
      const stored = String(localStorage.getItem(APP_APPLIED_VERSION_KEY) || '').trim();
      if (stored && compareSemver(stored, appliedVersion) > 0) {
        appliedVersion = stored;
      }
    } catch {}

    if (!latest || compareSemver(latest, appliedVersion) <= 0) {
      banner.classList.add('hidden');
      return;
    }

    btn.disabled = false;
    btn.textContent = `Update App (v${latest})`;

    if (inAppReload || !rawUrl) {
      // Update right inside the app without leaving it
      btn.onclick = () => applyInAppUpdate(latest, btn, note);
    } else {
      // External APK / Play Store binary update only when explicitly configured
      let safeUrl = 'https://oncampusfood.me/';
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          safeUrl = parsed.toString();
        }
      } catch {}
      btn.onclick = () => {
        window.location.href = safeUrl;
      };
    }

    if (note && notes) {
      note.textContent = notes;
      note.classList.remove('hidden');
    } else if (note) {
      note.textContent = '';
      note.classList.add('hidden');
    }

    banner.classList.remove('hidden');
  } catch {
    // Stay silently hidden if offline or server unreachable
  }
}

function showCookieConsentPopupIfNeeded() {
  if (isNativeApp()) return;
  try {
    if (localStorage.getItem(COOKIE_CONSENT_KEY)) return;
  } catch {}

  if (document.getElementById('ocf-cookie-consent-modal')) return;

  const box = document.createElement('div');
  box.id = 'ocf-cookie-consent-modal';
  box.className = 'ocf-cookie-banner';
  box.style.cssText = '';

  box.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:8px;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
        <strong>Cookies &amp; Cache</strong>
      </div>
      <p style="margin:0;">
        We use cookies and local cache to keep your session, college, and cart working smoothly. Read our <a href="./privacy.html">Privacy Policy</a> and <a href="./terms.html">Terms</a>.
      </p>
      <div style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap; margin-top:2px;">
        <button type="button" id="ocf-decline-cookies-btn" style="cursor:pointer;">
          Essential Only
        </button>
        <button type="button" id="ocf-accept-all-cookies-btn" style="cursor:pointer;">
          Accept All Cookies
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(box);
  document.getElementById('ocf-accept-all-cookies-btn')?.addEventListener('click', acceptAllCookiesAndCache);
  document.getElementById('ocf-decline-cookies-btn')?.addEventListener('click', declineOptionalCookies);
}

function getEyeIconSvg(visible) {
  if (visible) {
    return `
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
        <line x1="1" y1="1" x2="23" y2="23"></line>
      </svg>
    `;
  }
  return `
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
      <circle cx="12" cy="12" r="3"></circle>
    </svg>
  `;
}

function attachPasswordToggle(inputEl, wrapEl) {
  if (!inputEl || !wrapEl || inputEl._passToggleAttached) return;
  inputEl._passToggleAttached = true;

  wrapEl.classList.add('has-pass-toggle');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'pass-toggle-btn';
  btn.setAttribute('aria-label', 'Show password');
  btn.setAttribute('title', 'Show password');
  btn.innerHTML = getEyeIconSvg(false);

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const isNowVisible = inputEl.type === 'password';
    inputEl.type = isNowVisible ? 'text' : 'password';
    btn.innerHTML = getEyeIconSvg(isNowVisible);
    btn.setAttribute('aria-label', isNowVisible ? 'Hide password' : 'Show password');
    btn.setAttribute('title', isNowVisible ? 'Hide password' : 'Show password');
  });

  wrapEl.appendChild(btn);
}

function decorateDeliveryPhoneField() {
  const phoneInput = document.getElementById('delivery-phone');
  if (!phoneInput || !phoneInput.parentNode) return;
  phoneInput.required = true;

  let wrap = phoneInput.parentNode.classList?.contains('delivery-phone-wrap') ? phoneInput.parentNode : null;
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'delivery-phone-wrap';
    phoneInput.parentNode.insertBefore(wrap, phoneInput);
    wrap.appendChild(phoneInput);
  }

  if (!wrap.querySelector('.delivery-phone-star')) {
    const star = document.createElement('span');
    star.className = 'delivery-phone-star';
    star.setAttribute('aria-hidden', 'true');
    star.innerText = '*';
    wrap.appendChild(star);
  }

  if (!phoneInput._phoneSyncBound) {
    phoneInput._phoneSyncBound = true;
    phoneInput.addEventListener('input', () => {
      const cleaned = normalizeIndianPhone(phoneInput.value);
      if (cleaned && currentUser && !getProfilePhoneNumber(currentUser)) {
        currentUser.phone = cleaned;
        currentUser.whatsappNumber = cleaned;
        try { localStorage.setItem('hb_user', JSON.stringify(currentUser)); } catch {}
      }
    });
  }
}

function decorateRequiredFieldStars() {
  decorateDeliveryPhoneField();

  const starSpecs = [
    { id: 'auth-name', isPassword: false },
    { id: 'auth-phone', isPassword: false },
    { id: 'auth-role', isPassword: false },
    { id: 'auth-tower', isPassword: false },
    { id: 'auth-room', isPassword: false },
    { id: 'auth-shop', isPassword: false },
    { id: 'auth-email', isPassword: false },
    { id: 'auth-password', isPassword: true },
    { id: 'req-shop-name', isPassword: false },
    { id: 'req-seller-phone', isPassword: false }
  ];

  starSpecs.forEach((spec) => {
    const el = document.getElementById(spec.id);
    if (!el || !el.parentNode) return;
    if (el.closest('.profile-input-field')) return;

    let wrap = el.parentNode.classList?.contains('auth-req-input-wrap') ? el.parentNode : null;
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'auth-req-input-wrap';
      el.parentNode.insertBefore(wrap, el);
      wrap.appendChild(el);
    }

    if (!wrap.querySelector('.auth-req-star')) {
      const star = document.createElement('span');
      star.className = 'auth-req-star';
      star.setAttribute('aria-hidden', 'true');
      star.dataset.forField = spec.id;
      star.innerText = '*';
      wrap.appendChild(star);
    }

    if (spec.isPassword) {
      attachPasswordToggle(el, wrap);
    }
  });

  document.querySelectorAll('.profile-input-field .auth-req-star').forEach((s) => s.remove());

  ['profile-name', 'profile-phone', 'profile-college'].forEach((id) => {
    const lbl = document.querySelector(`label[for="${id}"]`);
    if (lbl && !lbl.querySelector('.req-star')) {
      const s = document.createElement('span');
      s.className = 'req-star';
      s.innerText = '*';
      lbl.appendChild(s);
    }
  });
}

function syncAuthFieldStarVisibility() {
  const role = document.getElementById('auth-role')?.value || 'customer';
  const showMap = {
    'auth-name': authMode === 'register',
    'auth-phone': authMode === 'register',
    'auth-role': authMode === 'register',
    'auth-tower': authMode === 'register' && role === 'customer',
    'auth-room': authMode === 'register' && role === 'customer',
    'auth-shop': authMode === 'register' && role === 'seller',
    'auth-email': true,
    'auth-password': authMode === 'login' || authMode === 'register',
    'req-shop-name': true,
    'req-seller-phone': true
  };

  document.querySelectorAll('.auth-req-star').forEach((star) => {
    const fieldId = star.dataset.forField;
    star.classList.toggle('hidden', !showMap[fieldId]);
  });

  const termsSpan = document.querySelector('#terms-agree-wrap > span');
  if (termsSpan && !termsSpan.querySelector('.req-star')) {
    const s = document.createElement('span');
    s.className = 'req-star';
    s.innerText = '*';
    termsSpan.appendChild(s);
  }
}

function isMobileBrowser() {
  if (isNativeApp()) return false;
  try {
    return /android|iphone|ipad|ipod/i.test(String(navigator.userAgent || ''));
  } catch {
    return false;
  }
}

function getPendingSignupDraft() {
  try {
    const raw = localStorage.getItem(SIGNUP_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function isAwaitingSignupVerification() {
  const draft = getPendingSignupDraft();
  if (!draft?.awaitingVerification || !draft?.email) return false;
  return (Date.now() - Number(draft.updatedAt || 0)) < 60 * 60 * 1000;
}

function saveSignupDraftFields(overrides = {}) {
  try {
    const prev = getPendingSignupDraft() || {};
    const draft = {
      name: document.getElementById('auth-name')?.value ?? prev.name ?? '',
      phone: document.getElementById('auth-phone')?.value ?? prev.phone ?? '',
      role: document.getElementById('auth-role')?.value ?? prev.role ?? 'customer',
      tower: document.getElementById('auth-tower')?.value ?? prev.tower ?? '',
      room: document.getElementById('auth-room')?.value ?? prev.room ?? '',
      shop: document.getElementById('auth-shop')?.value ?? prev.shop ?? '',
      email: document.getElementById('auth-email')?.value ?? prev.email ?? '',
      agreedToTerms: document.getElementById('auth-terms-agree')
        ? Boolean(document.getElementById('auth-terms-agree')?.checked)
        : Boolean(prev.agreedToTerms),
      awaitingVerification: typeof overrides.awaitingVerification === 'boolean'
        ? overrides.awaitingVerification
        : Boolean(prev.awaitingVerification),
      updatedAt: Date.now()
    };
    localStorage.setItem(SIGNUP_DRAFT_KEY, JSON.stringify(draft));
  } catch {}
}

function restoreSignupDraftFields(overrideEmail = '') {
  try {
    const raw = localStorage.getItem(SIGNUP_DRAFT_KEY);
    if (!raw) return;
    const draft = JSON.parse(raw);
    if (!draft || typeof draft !== 'object') return;

    const setFieldValue = (id, val) => {
      const el = document.getElementById(id);
      if (el && typeof val === 'string' && val.length > 0) {
        el.value = val;
      }
    };

    setFieldValue('auth-name', draft.name);
    setFieldValue('auth-phone', draft.phone);
    if (draft.role) {
      const roleEl = document.getElementById('auth-role');
      if (roleEl) roleEl.value = draft.role;
      toggleRoleFields();
    }
    setFieldValue('auth-tower', draft.tower);
    setFieldValue('auth-room', draft.room);
    setFieldValue('auth-shop', draft.shop);

    const emailEl = document.getElementById('auth-email');
    if (emailEl) {
      const targetEmail = String(overrideEmail || draft.email || '').trim();
      if (targetEmail) {
        emailEl.value = targetEmail;
      }
    }

    const termsCb = document.getElementById('auth-terms-agree');
    if (termsCb && typeof draft.agreedToTerms === 'boolean') {
      termsCb.checked = draft.agreedToTerms;
    }
  } catch {}
}

function clearSignupDraftFields() {
  try {
    localStorage.removeItem(SIGNUP_DRAFT_KEY);
  } catch {}
}

function bindSignupDraftAutoSave() {
  const fieldIds = [
    'auth-name',
    'auth-phone',
    'auth-role',
    'auth-tower',
    'auth-room',
    'auth-shop',
    'auth-email',
    'auth-terms-agree'
  ];

  fieldIds.forEach((id) => {
    const el = document.getElementById(id);
    if (!el || el._draftBound) return;
    el._draftBound = true;
    el.addEventListener('input', () => {
      if (authMode === 'register') saveSignupDraftFields();
    });
    el.addEventListener('change', () => {
      if (authMode === 'register') saveSignupDraftFields();
    });
  });
}

function redirectToLoginForExistingEmail(email, customMsg = '') {
  const cleanEmail = String(email || '').trim().toLowerCase();
  clearSignupDraftFields();
  try { localStorage.removeItem(VERIFIED_EMAIL_BROADCAST_KEY); } catch {}
  openAuthModal('login', { preserveEmail: true });
  const emailEl = document.getElementById('auth-email');
  if (emailEl && cleanEmail) {
    emailEl.value = cleanEmail;
  }
  showQuotaOrAuthNotice(
    customMsg || 'This email is already registered. Please log in to your account.',
    false,
    false
  );
}

async function isEmailAlreadyRegisteredOnBackend(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return false;
  try {
    const res = await fetch(`${API_URL}/auth/check-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail })
    });
    if (res.status === 404) return false;
    const { ok, data } = await parseJsonSafe(res);
    if (ok && (data?.exists === true || data?.registered === true || data?.alreadyRegistered === true)) {
      return true;
    }
    const msg = String(data?.message || '').toLowerCase();
    return msg.includes('already') && (msg.includes('exist') || msg.includes('register'));
  } catch {
    return false;
  }
}

function isQuotaLimitResponse(status, msg = '') {
  const m = String(msg || '').toLowerCase();
  return status === 503 || status === 429 || m.includes('resource_exhausted') || m.includes('quota exceeded') || m.includes('rate limit');
}

function formatSpecificAuthOrAppError(rawMessage = '', fallback = FRIENDLY_ERROR_MSG) {
  const msg = String(rawMessage || '').trim();
  if (!msg) return fallback;

  const lower = msg.toLowerCase();
  if (lower.includes('already') && (lower.includes('exist') || lower.includes('register'))) {
    return 'This email is already registered. Please log in to your account.';
  }
  if (lower.includes('google sign-in') || lower.includes('uses google')) {
    return 'This account uses Google Sign-In. Click "Continue with Google" or reset your password first.';
  }
  if (lower.includes('incorrect password') || lower.includes('wrong password')) {
    return 'Incorrect password! Please check your password and try again.';
  }
  if (
    lower.includes('invalid credentials') ||
    lower.includes('invalid email or password') ||
    lower.includes('invalid email ya password')
  ) {
    return 'Incorrect email or password. Please check and try again.';
  }
  if (lower.includes('user not found') || lower.includes('no account') || lower.includes('not registered')) {
    return 'No account found with this email. Please sign up first!';
  }
  if (lower.includes('valid email')) {
    return 'Please enter a valid email address.';
  }
  if (lower.includes('password') && (lower.includes('6') || lower.includes('short') || lower.includes('length'))) {
    return 'Password must be at least 6 characters long.';
  }
  if (lower.includes('phone') || lower.includes('mobile')) {
    return 'Please enter a valid 10-digit Indian mobile number.';
  }
  if (lower.includes('terms')) {
    return 'Please agree to the Terms & Privacy Policy before creating your account.';
  }
  if (lower.includes('verify') && lower.includes('email')) {
    return 'Please click the verification link sent to your email first.';
  }
  if (lower.includes('expired') || lower.includes('invalid token') || lower.includes('secret')) {
    return 'Verification or reset link has expired. Please request a new link.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('network')) {
    return 'Network issue — check your connection and try again.';
  }
  if (lower.includes('rate limit') || lower.includes('too many') || lower.includes('quota')) {
    return 'Too many attempts right now. Please wait a minute and try again.';
  }

  return msg;
}

function showQuotaOrAuthNotice(message, isQuota = false, isSuccess = false) {
  const cleanMsg = isSuccess
    ? String(message || '').trim()
    : isQuota
      ? 'Too many attempts right now. Please wait a minute and try again.'
      : formatSpecificAuthOrAppError(message, FRIENDLY_ERROR_MSG);
  if (!cleanMsg) return;

  const authModal = document.getElementById('auth-modal');
  if (authModal && !authModal.classList.contains('hidden')) {
    let modalNotice = document.getElementById('auth-inline-notice');
    if (!modalNotice) {
      modalNotice = document.createElement('div');
      modalNotice.id = 'auth-inline-notice';
      const formEl = document.getElementById('auth-form');
      if (formEl) {
        formEl.prepend(modalNotice);
      }
    }
    modalNotice.style.cssText = [
      'margin:4px 0 8px',
      'padding:0',
      'background:transparent',
      'border:none',
      'box-shadow:none',
      'font-size:0.84rem',
      'font-weight:600',
      'line-height:1.4',
      `color:${isSuccess ? '#15803d' : '#dc2626'}`
    ].join(';');
    modalNotice.innerText = isSuccess ? cleanMsg : `⚠ ${cleanMsg}`;
  }

  let banner = document.getElementById('ocf-nonblocking-notice');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'ocf-nonblocking-notice';
    document.body.appendChild(banner);
  }
  banner.style.cssText = [
    'position:fixed',
    'top:14px',
    'left:50%',
    'transform:translateX(-50%)',
    'max-width:min(92vw, 560px)',
    'padding:8px 16px',
    'background:rgba(255, 255, 255, 0.84)',
    'backdrop-filter:blur(8px)',
    '-webkit-backdrop-filter:blur(8px)',
    'border:1px solid rgba(255, 255, 255, 0.65)',
    'border-radius:12px',
    'box-shadow:0 6px 20px rgba(28, 23, 20, 0.1)',
    'font-size:0.86rem',
    'font-weight:700',
    'line-height:1.4',
    'text-align:center',
    'pointer-events:none',
    'z-index:260',
    'transition:opacity 0.2s ease',
    `color:${isSuccess ? '#15803d' : '#dc2626'}`
  ].join(';');
  banner.innerText = isSuccess ? cleanMsg : `⚠ ${cleanMsg}`;
  banner.style.opacity = '1';

  clearTimeout(banner._timer);
  banner._timer = setTimeout(() => {
    banner.style.opacity = '0';
  }, isSuccess || isQuota ? 6500 : 4500);
}

function showLinkActionStatusModal({ title, badgeText, message, actionLabel, onAction, deepLinkUrl = '', deepLinkLabel = 'Open OnCampusFood App' }) {
  document.getElementById('ocf-link-status-modal')?.remove();

  const modal = document.createElement('div');
  modal.id = 'ocf-link-status-modal';
  modal.className = 'modal';
  modal.style.zIndex = '220';
  const safeDeepLink = deepLinkUrl && deepLinkUrl.startsWith('oncampusfood://') ? escapeHtml(deepLinkUrl) : '';
  modal.innerHTML = `
    <div class="modal-card center" style="max-width:410px;">
      <button type="button" class="close-btn" id="ocf-link-modal-close" aria-label="Close">✕</button>
      <div style="display:inline-flex; align-items:center; gap:6px; padding:5px 12px; border-radius:999px; background:var(--forest-tint); color:var(--forest); font-size:0.78rem; font-weight:800; margin-bottom:10px;">
        <span>✓</span>
        <span>${escapeHtml(badgeText)}</span>
      </div>
      <h3 style="margin-bottom:8px;">${escapeHtml(title)}</h3>
      <p style="font-size:0.9rem; color:var(--ink-secondary); line-height:1.5; margin-bottom:16px;">
        ${escapeHtml(message)}
      </p>
      ${safeDeepLink ? `<a href="${safeDeepLink}" id="ocf-link-modal-app-btn" class="btn-primary full" style="display:inline-flex; align-items:center; justify-content:center; text-decoration:none; margin-bottom:10px;">${escapeHtml(deepLinkLabel)}</a>` : ''}
      <button type="button" id="ocf-link-modal-cta" class="${safeDeepLink ? 'btn-outline' : 'btn-primary'} full">${escapeHtml(actionLabel)}</button>
    </div>
  `;

  document.body.appendChild(modal);

  const closeAndRun = () => {
    modal.remove();
    if (typeof onAction === 'function') onAction();
  };

  document.getElementById('ocf-link-modal-close')?.addEventListener('click', closeAndRun);
  document.getElementById('ocf-link-modal-cta')?.addEventListener('click', closeAndRun);
}

function showNewPasswordModal(emailFromUrl = '') {
  document.getElementById('ocf-new-password-modal')?.remove();

  const modal = document.createElement('div');
  modal.id = 'ocf-new-password-modal';
  modal.className = 'modal';
  modal.style.zIndex = '220';
  modal.innerHTML = `
    <div class="modal-card" style="max-width:410px;">
      <button type="button" class="close-btn" id="ocf-reset-pass-close" aria-label="Close">✕</button>
      <h3>Set New Password</h3>
      <p class="muted" style="margin-bottom:10px;">
        ${emailFromUrl ? `Create a new password for ${escapeHtml(emailFromUrl)}.` : 'Enter your new password below.'}
      </p>
      <form id="ocf-new-password-form">
        <div class="auth-req-input-wrap" id="reset-pass-wrap-1">
          <input type="password" id="ocf-reset-pass-input" minlength="6" placeholder="New Password (min 6 characters)" required />
          <span class="auth-req-star" aria-hidden="true">*</span>
        </div>
        <div class="auth-req-input-wrap" id="reset-pass-wrap-2">
          <input type="password" id="ocf-reset-pass-confirm" minlength="6" placeholder="Confirm New Password" required />
          <span class="auth-req-star" aria-hidden="true">*</span>
        </div>
        <button type="submit" id="ocf-reset-pass-submit" class="btn-primary full">Update Password</button>
      </form>
    </div>
  `;

  document.body.appendChild(modal);
  attachPasswordToggle(document.getElementById('ocf-reset-pass-input'), document.getElementById('reset-pass-wrap-1'));
  attachPasswordToggle(document.getElementById('ocf-reset-pass-confirm'), document.getElementById('reset-pass-wrap-2'));

  document.getElementById('ocf-reset-pass-close')?.addEventListener('click', () => {
    window.history.replaceState({}, '', './index.html');
    modal.remove();
  });

  document.getElementById('ocf-new-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p1 = document.getElementById('ocf-reset-pass-input')?.value.trim() || '';
    const p2 = document.getElementById('ocf-reset-pass-confirm')?.value.trim() || '';
    const btn = document.getElementById('ocf-reset-pass-submit');

    if (p1.length < 6) {
      return showQuotaOrAuthNotice('Password must be at least 6 characters long.', false);
    }
    if (p1 !== p2) {
      return showQuotaOrAuthNotice('New password and confirm password do not match.', false);
    }

    if (btn) {
      btn.disabled = true;
      btn.innerText = 'Updating Password...';
    }

    try {
      const resetParams = new URLSearchParams(window.location.search);
      const resetUserId = (resetParams.get('userId') || '').trim();
      const resetSecret = (resetParams.get('secret') || '').trim();
      let result = null;

      if (!resetUserId && resetSecret) {
        // Backend JWT password reset flow
        const res = await fetch(`${API_URL}/auth/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ secret: resetSecret, newPassword: p1 })
        });
        const { ok, data } = await parseJsonSafe(res);
        if (!ok) {
          throw new Error(data?.message || 'Password reset link is invalid or expired.');
        }
        result = { recovered: true, email: emailFromUrl };
      } else {
        result = await completeAppwritePasswordRecovery(p1, emailFromUrl);
      }

      window.history.replaceState({}, '', './index.html');
      modal.remove();

      if (result?.recovered) {
        showLinkActionStatusModal({
          title: 'Password Reset Complete',
          badgeText: 'Password Updated',
          message: 'Password reset! Go to the login page and enjoy your cravings by logging in.',
          actionLabel: 'Go to Login Page',
          onAction: () => {
            openAuthModal('login');
            const loginEmailInput = document.getElementById('auth-email');
            if (loginEmailInput && (result.email || emailFromUrl)) {
              loginEmailInput.value = result.email || emailFromUrl;
            }
          }
        });
      } else {
        showQuotaOrAuthNotice('Could not complete password reset. Please request a new link.', false);
      }
    } catch (err) {
      window.history.replaceState({}, '', './index.html');
      modal.remove();
      showQuotaOrAuthNotice(err?.message || 'Could not complete password reset.', false);
    }
  });
}

function getAuthHeaders(includeJson = true) {
  const headers = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  const token = localStorage.getItem('hb_token');
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function normalizeIndianPhone(rawPhone = '') {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  let normalized = '';
  if (digits.length === 10) {
    normalized = digits;
  } else if (digits.length === 12 && digits.startsWith('91')) {
    normalized = digits.slice(2);
  } else if (digits.length > 10 && digits.startsWith('0')) {
    normalized = digits.slice(-10);
  }
  if (!/^[6-9]\d{9}$/.test(normalized) || /^(\d)\1{9}$/.test(normalized)) {
    return '';
  }
  return normalized;
}

function normalizeWhatsappNumber(rawPhone = '') {
  const valid10 = normalizeIndianPhone(rawPhone);
  if (valid10) return `91${valid10}`;
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  if (digits.length > 10 && digits.startsWith('0')) return `91${digits.slice(-10)}`;
  return digits.length >= 10 ? digits : '';
}

function getProfilePhoneNumber(user = currentUser) {
  if (!user || typeof user !== 'object') return '';
  return normalizeIndianPhone(user.phone || user.whatsappNumber || user.mobile || '');
}

function syncDeliveryPhoneFromProfile(force = false) {
  decorateDeliveryPhoneField();
  const phoneInput = document.getElementById('delivery-phone');
  if (!phoneInput) return;
  const profilePhone = getProfilePhoneNumber(currentUser);
  if (force || !String(phoneInput.value || '').trim()) {
    phoneInput.value = profilePhone;
  }
}

function getValidatedOrderPhone() {
  decorateDeliveryPhoneField();
  const phoneInput = document.getElementById('delivery-phone');
  const typedPhone = String(phoneInput?.value || '').trim();
  const profilePhone = getProfilePhoneNumber(currentUser);
  const candidate = typedPhone || profilePhone;
  const validPhone = normalizeIndianPhone(candidate);

  if (!validPhone) {
    if (phoneInput) {
      phoneInput.required = true;
      phoneInput.focus();
    }
    showQuotaOrAuthNotice('Please enter a valid 10-digit Indian mobile number for delivery.', false);
    return '';
  }

  if (phoneInput && !typedPhone) {
    phoneInput.value = validPhone;
  }
  return validPhone;
}

function resolveOrderPhoneForWhatsapp(order) {
  // Customer clicking "Chat on WhatsApp" must ALWAYS redirect to the SELLER's WhatsApp number
  const itemSellerRaw = Array.isArray(order?.items)
    ? (order.items.find(i => i?.sellerWhatsapp || i?.sellerPhone)?.sellerWhatsapp ||
       order.items.find(i => i?.sellerPhone)?.sellerPhone || '')
    : '';

  const sellerIds = Array.isArray(order?.sellerIds) ? order.sellerIds.map(String) : [];
  if (order?.sellerId) sellerIds.unshift(String(order.sellerId));
  const catalogMatch = Array.isArray(allFood)
    ? allFood.find(f =>
        f &&
        sellerIds.includes(String(f.sellerId || '')) &&
        (f.sellerWhatsapp || f.sellerPhone)
      )
    : null;

  const sellerPhoneRaw =
    order?.sellerWhatsapp ||
    order?.sellerPhone ||
    itemSellerRaw ||
    catalogMatch?.sellerWhatsapp ||
    catalogMatch?.sellerPhone ||
    '';

  return normalizeWhatsappNumber(sellerPhoneRaw);
}

function resolveWhatsappUrlForOrder(order) {
  const waNum = resolveOrderPhoneForWhatsapp(order);
  if (!waNum) return '';
  const shortId = String(getOrderId(order)).slice(-5).toUpperCase();
  const shopName = String(
    order?.items?.find(i => i?.shopName)?.shopName || 'Seller'
  ).trim();
  const text = encodeURIComponent(
    `Hello ${shopName}, regarding my OnCampusFood Order #${shortId}.`
  );
  return `https://api.whatsapp.com/send?phone=${waNum}&text=${text}`;
}

function openWhatsappForOrder(orderId) {
  const order =
    latestOrdersCache.find(o => String(getOrderId(o)) === String(orderId)) || { _id: orderId };
  const url = resolveWhatsappUrlForOrder(order);
  if (!url) {
    showQuotaOrAuthNotice('Seller WhatsApp number is not available for this order yet.', false);
    return;
  }

  const popup = window.open(url, '_blank', 'noopener,noreferrer');
  if (!popup || popup.closed || typeof popup.closed === 'undefined') {
    window.location.href = url;
  }
}

function isKurkureItem(name = '') {
  const n = String(name || '').toLowerCase();
  return (
    n.includes('kurkure') ||
    n.includes('kurekure') ||
    n.includes('bhujia') ||
    n.includes('namkeen') ||
    n.includes('moong dal')
  );
}

function normalizeCategoryName(category = '', hasCustomUpload = false, isCustomProduct = false) {
  if (hasCustomUpload || isCustomProduct) {
    return 'Marketplace';
  }
  const clean = String(category || '').trim();
  if (!clean || clean.toLowerCase() === 'late night' || clean.toLowerCase() === 'other') {
    return 'Marketplace';
  }
  const matched = SELLER_CATEGORIES.find(c => c.toLowerCase() === clean.toLowerCase());
  return matched || 'Marketplace';
}

function getItemCollege(item = {}, isSellerAdded = false) {
  const explicit = String(item?.college || item?.campus || '').trim();
  if (explicit) return explicit;
  return isSellerAdded ? getSelectedCollege() : DEFAULT_COLLEGE;
}

function getFallbackImageByName(name = '', category = '') {
  const n = String(name || '').toLowerCase();
  if (isKurkureItem(n)) return IMG_POOL.kurkure;
  if (n.includes('lay') || n.includes('chip') || n.includes('uncle chipps')) return IMG_POOL.chips;
  if (n.includes('nachos') || n.includes('doritos') || n.includes('mad angles') || n.includes('bingo')) return IMG_POOL.nachos;
  if (n.includes('fries') || n.includes('breadstick')) return IMG_POOL.fries;
  if (n.includes('samosa') || n.includes('bhature') || n.includes('chole')) return IMG_POOL.samosa;
  if (n.includes('momo')) return IMG_POOL.momos;
  if (n.includes('sandwich')) return IMG_POOL.sandwich;
  if (n.includes('burger')) return IMG_POOL.burger;
  if (n.includes('brownie')) return IMG_POOL.brownie;
  if (
    n.includes('dairy milk') ||
    n.includes('kitkat') ||
    n.includes('snickers') ||
    n.includes('chocolate bar') ||
    n.includes('silk')
  ) {
    return IMG_POOL.chocolate;
  }
  if (
    n.includes('oreo') ||
    n.includes('bourbon') ||
    n.includes('hide & seek') ||
    n.includes('dark fantasy') ||
    n.includes('jim jam')
  ) {
    return IMG_POOL.biscuit;
  }
  if (
    n.includes('biscuit') ||
    n.includes('cookie') ||
    n.includes('parle-g') ||
    n.includes('good day') ||
    n.includes('monaco') ||
    n.includes('marie') ||
    n.includes('little hearts')
  ) {
    return IMG_POOL.cookie;
  }
  if (n.includes('cold coffee') || n.includes('kool') || n.includes('milk')) return IMG_POOL.coldCoffee;
  if (n.includes('shake')) return IMG_POOL.shake;
  if (n.includes('soda') || n.includes('lime')) return IMG_POOL.soda;
  if (n.includes('chai') || n.includes('tea')) return IMG_POOL.chai;
  if (
    n.includes('sting') ||
    n.includes('cola') ||
    n.includes('sprite') ||
    n.includes('red bull') ||
    n.includes('drink') ||
    n.includes('can')
  ) {
    return IMG_POOL.coldDrink;
  }
  if (n.includes('maggi') || n.includes('noodle') || n.includes('yippee')) {
    return n.includes('bowl') ? IMG_POOL.maggiBowl : IMG_POOL.noodles;
  }
  if (n.includes('roll') || n.includes('wrap')) return IMG_POOL.roll;
  if (n.includes('fried rice') || n.includes('rice')) return IMG_POOL.friedRice;
  if (n.includes('dosa')) return IMG_POOL.dosa;
  if (n.includes('idli')) return IMG_POOL.idli;
  if (n.includes('omelette') || n.includes('egg')) return IMG_POOL.omelette;
  if (n.includes('pizza')) return IMG_POOL.pizza;
  if (n.includes('paneer') || n.includes('masala') || n.includes('meal') || n.includes('bowl')) {
    return IMG_POOL.curryMeal;
  }

  if (category === 'Biscuits') return IMG_POOL.biscuit;
  if (category === 'Beverages') return IMG_POOL.coldDrink;
  if (category === 'Marketplace') return IMG_POOL.marketplace;
  if (category === 'Meals') return IMG_POOL.curryMeal;
  return IMG_POOL.chips;
}

let openverseCache = safeReadJson('hb_openverse_cache', {});

function buildSearchQuery(name = '', category = '') {
  const cleanName = String(name || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(75g|50g|250ml|300ml|2 pcs|3 pcs|8 pcs|7"|2 eggs|pack|combo|special|family)\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const lower = cleanName.toLowerCase();
  if (isKurkureItem(lower)) return '';
  if (lower.includes("lay's") || lower.includes('lays') || lower.includes('chips') || lower.includes('uncle chipps')) {
    return 'potato chips';
  }
  if (lower.includes('bingo') || lower.includes('mad angles') || lower.includes('doritos')) {
    return 'nachos chips';
  }
  if (
    lower.includes('oreo') ||
    lower.includes('biscuit') ||
    lower.includes('parle') ||
    lower.includes('good day') ||
    lower.includes('bourbon') ||
    lower.includes('hide & seek') ||
    lower.includes('dark fantasy') ||
    lower.includes('jim jam') ||
    lower.includes('monaco') ||
    lower.includes('marie') ||
    lower.includes('little hearts')
  ) {
    return `${cleanName} cookies biscuits`;
  }
  if (lower.includes('cold coffee')) return 'iced cold coffee';
  if (lower.includes('sting') || lower.includes('cola') || lower.includes('sprite') || lower.includes('red bull')) {
    return 'cold drink soda';
  }
  if (lower.includes('maggi') || lower.includes('noodle') || lower.includes('yippee')) {
    return 'instant noodles';
  }
  if (lower.includes('roll')) return 'wrap roll food';
  if (lower.includes('samosa')) return 'samosa snack';
  if (lower.includes('momo')) return 'dumplings momos';
  if (lower.includes('burger')) return 'burger';
  if (lower.includes('sandwich')) return 'sandwich';
  if (lower.includes('pizza')) return 'pizza';
  if (lower.includes('dosa')) return 'dosa';
  if (lower.includes('idli')) return 'idli';
  if (lower.includes('chai')) return 'masala chai tea';
  if (lower.includes('shake')) return 'milkshake';
  if (lower.includes('brownie')) return 'chocolate brownie';
  if (lower.includes('omelette')) return 'omelette egg';

  return `${cleanName} ${category}`.trim();
}

function resolveProductImage(name = '', category = '', explicitImage = '') {
  const n = String(name || '').toLowerCase();
  const cleanExplicit = String(explicitImage || '').trim();

  // Preserve custom photos uploaded directly by sellers
  if (cleanExplicit.startsWith('data:image/') || cleanExplicit.includes('/storage/buckets/')) {
    return cleanExplicit;
  }

  // Use exact local/Appwrite product image when available (leaves others on Openverse / IMG_POOL)
  const exactImg = getExactProductImage(name);
  if (exactImg) {
    return exactImg;
  }

  if (isKurkureItem(n)) {
    return IMG_POOL.kurkure;
  }
  const isWrongChipsFallback = cleanExplicit.includes('photo-1613919113640-25732ec5e61f');
  const isChipsItem = n.includes("lay's") || n.includes('lays') || n.includes('chip') || n.includes('uncle chipps');

  if (
    cleanExplicit &&
    !(isWrongChipsFallback && !isChipsItem) &&
    (cleanExplicit.startsWith('data:image/') ||
      cleanExplicit.startsWith('http') ||
      cleanExplicit.startsWith('/'))
  ) {
    return cleanExplicit;
  }
  const query = buildSearchQuery(name, category);
  if (query && openverseCache[query]) {
    return openverseCache[query];
  }
  return getFallbackImageByName(name, category);
}

async function hydrateVisibleOpenverseImages(items) {
  if (!Array.isArray(items) || !items.length) return;
  let anyUpdated = false;
  for (const item of items) {
    if (!item) continue;
    const normCat = normalizeCategoryName(item.category);
    const resolvedUrl = resolveProductImage(item.name, normCat, item.image);
    if (resolvedUrl && item.image !== resolvedUrl) {
      item.image = resolvedUrl;
      anyUpdated = true;
    }
  }
  if (anyUpdated) {
    applyFoodFilters(false);
  }
}

let uploadedDishPhotoDataUrl = '';

function syncSellerCategorySelect() {
  const selectEl = document.getElementById('product-category') || document.getElementById('food-category');
  if (!selectEl) return;
  const currentVal = selectEl.value;
  selectEl.innerHTML = SELLER_CATEGORIES.map(cat => {
    const label = cat === 'Snacks'
      ? 'Chips & Snacks'
      : cat === 'Beverages'
        ? 'Coffee & Drinks'
        : cat;
    return `<option value="${cat}">${label}</option>`;
  }).join('');

  if (uploadedDishPhotoDataUrl) {
    selectEl.value = 'Marketplace';
  } else if (SELLER_CATEGORIES.includes(currentVal)) {
    selectEl.value = currentVal;
  } else {
    selectEl.value = 'Snacks';
  }

  syncSellerPhotoRequirement();
}

function syncSellerPhotoRequirement() {
  const selectEl = document.getElementById('product-category') || document.getElementById('food-category');
  const photoInput = document.getElementById('dish-photo-input') || document.getElementById('product-photo-input');
  if (!selectEl || !photoInput) return;
  const isMarketplace = String(selectEl.value || '').trim().toLowerCase() === 'marketplace';
  photoInput.required = isMarketplace;
}

function onSellerPhotoInputChange(e) {
  const file = e?.target?.files?.[0];
  if (!file || !file.type.startsWith('image/')) return;
  if (file.size > 2 * 1024 * 1024) {
    showQuotaOrAuthNotice('Image size must be 2 MB or less.', false);
    e.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    uploadedDishPhotoDataUrl = typeof reader.result === 'string' ? reader.result : '';
    const previewImg = document.getElementById('dish-photo-preview') || document.getElementById('product-photo-preview');
    const previewWrap = document.getElementById('dish-preview-wrap') || document.getElementById('product-preview-wrap');
    if (previewImg && uploadedDishPhotoDataUrl) previewImg.src = uploadedDishPhotoDataUrl;
    if (previewWrap) previewWrap.classList.remove('hidden');
    syncSellerCategorySelect();
  };
  reader.readAsDataURL(file);
}

async function prepareSellerProductSubmission(rawProduct = {}) {
  const cleanName = String(rawProduct.name || rawProduct.title || '').trim();
  const numPrice = Number(rawProduct.price);
  const rawCategory = String(rawProduct.category || '').trim();
  const finalCollege = String(rawProduct.college || getSelectedCollege() || '').trim();
  const uploadedPhoto = String(uploadedDishPhotoDataUrl || '').trim();
  const providedImage = String(rawProduct.image || '').trim();

  if (!cleanName) {
    throw new Error('Please enter a product name.');
  }
  if (!Number.isFinite(numPrice) || numPrice <= 0) {
    throw new Error('Please enter a valid price greater than ₹0.');
  }
  if (!rawCategory) {
    throw new Error('Please select a product category.');
  }
  if (!finalCollege) {
    throw new Error('Please select a college before adding a product.');
  }

  const isMarketplace =
    rawCategory.toLowerCase() === 'marketplace' ||
    Boolean(rawProduct.isCustom || rawProduct.isCustomProduct);

  if (isMarketplace && !uploadedPhoto && !providedImage) {
    throw new Error('Please upload a photo for Marketplace items.');
  }

  const normalizedCategory = normalizeCategoryName(
    rawCategory,
    Boolean(uploadedPhoto),
    isMarketplace
  );

  let finalImage = providedImage || getFallbackImageByName(cleanName, normalizedCategory);
  if (uploadedPhoto) {
    finalImage = await uploadProductPhotoToAppwriteBucket(uploadedPhoto, getUserId(currentUser));
  } else if (providedImage && providedImage.startsWith('data:image/')) {
    finalImage = await uploadProductPhotoToAppwriteBucket(providedImage, getUserId(currentUser));
  }

  return {
    ...rawProduct,
    name: cleanName,
    price: numPrice,
    category: normalizedCategory,
    college: finalCollege,
    image: finalImage
  };
}

let currentUser = safeReadJson('hb_user', null);
if (currentUser && !localStorage.getItem('hb_token')) {
  currentUser = null;
  try { localStorage.removeItem('hb_user'); } catch {}
}
let activeCollege = getSelectedCollege(DEFAULT_COLLEGE);

function isUnapprovedGmailUser(user = currentUser) {
  if (!user || String(user.role || '').toLowerCase() === 'admin') return false;
  const matches = getMatchingCollegesForEmail(user.email || '');
  if (matches.length > 0) return false;
  const approvedFlag = user.collegeApproved === true || String(user.collegeApproved).toLowerCase() === 'true';
  return !(approvedFlag && String(user.college || '').trim());
}

function buildCollegeProofMailto(user = currentUser, requestedCol = '') {
  const name = String(user?.name || 'Student').trim();
  const email = String(user?.email || '').trim();
  const col = String(requestedCol || user?.requestedCollege || user?.college || '').trim() || 'My College';
  const subject = `College Approval Request - ${col}`;
  const body = `Hi OnCampusFood Admin,\n\nPlease approve my Gmail account for shopping and selling.\nName: ${name}\nEmail: ${email}\nCollege: ${col}\n\nI have attached my college proof / ID card.\n`;
  return `mailto:${ADMIN_SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function getUserCollegeLockInfo(user = currentUser) {
  if (!user || user.role === 'admin') {
    return { locked: false, college: '', allowedColleges: [], approvedByAdmin: false, collegeApproved: true };
  }
  const matches = getMatchingCollegesForEmail(user.email || '');
  if (matches.length === 1) {
    return { locked: true, college: matches[0], allowedColleges: matches, approvedByAdmin: false, collegeApproved: true };
  }
  if (matches.length > 1) {
    return { locked: false, college: String(user.college || '').trim(), allowedColleges: matches, approvedByAdmin: false, collegeApproved: true };
  }
  const approvedFlag = user.collegeApproved === true || String(user.collegeApproved).toLowerCase() === 'true';
  const cleanCol = String(user.college || '').trim();
  if ((approvedFlag || user.collegeLocked === true) && cleanCol) {
    return { locked: true, college: cleanCol, allowedColleges: [cleanCol], approvedByAdmin: true, collegeApproved: true };
  }
  return { locked: false, college: '', allowedColleges: [], approvedByAdmin: false, collegeApproved: false };
}

function enforceLockedCollegeFromUser(user = currentUser) {
  const info = getUserCollegeLockInfo(user);
  if (info.locked && info.college) {
    if (user) {
      user.college = info.college;
      user.collegeLocked = true;
      user.collegeApproved = true;
      user.collegeApprovedByAdmin = Boolean(info.approvedByAdmin);
      if (!info.approvedByAdmin) {
        user.detectedCollege = info.college;
      }
      user.allowedColleges = info.allowedColleges;
      try { localStorage.setItem('hb_user', JSON.stringify(user)); } catch {}
    }
    activeCollege = setSelectedCollege(info.college);
    return info.college;
  }
  return '';
}

function renderCollegeApprovalBanner() {
  const existing = document.getElementById('ocf-college-approval-banner');
  if (!isUnapprovedGmailUser(currentUser)) {
    if (existing) existing.remove();
    return;
  }
  const navbar = document.querySelector('.navbar');
  let banner = existing;
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'ocf-college-approval-banner';
    banner.setAttribute('role', 'status');
    banner.style.cssText = [
      'max-width:1180px',
      'margin:8px auto 0',
      'padding:10px 14px',
      'border-radius:12px',
      'border:1px solid rgba(234, 88, 12, 0.28)',
      'background:rgba(255, 247, 237, 0.94)',
      'color:#9a3412',
      'font-size:0.82rem',
      'font-weight:600',
      'line-height:1.4',
      'display:flex',
      'align-items:center',
      'justify-content:space-between',
      'gap:10px',
      'flex-wrap:wrap',
      'box-sizing:border-box'
    ].join(';');
    if (navbar && navbar.parentNode) {
      navbar.parentNode.insertBefore(banner, navbar.nextSibling);
    } else {
      document.body.prepend(banner);
    }
  }
  const status = String(currentUser?.collegeRequestStatus || '').toLowerCase();
  const pending = currentUser?.collegeRequestPending === true || status === 'pending';
  const reqCol = String(currentUser?.requestedCollege || '').trim();
  const mailHref = buildCollegeProofMailto(currentUser, reqCol);
  let textHtml = '';
  if (pending && reqCol) {
    textHtml = `<span>⏳ Pending for <strong>${escapeHtml(reqCol)}</strong>: ${escapeHtml(COLLEGE_APPROVAL_SHORT_MSG)}</span>`;
  } else if (status === 'rejected' && reqCol) {
    textHtml = `<span>⚠ Request for <strong>${escapeHtml(reqCol)}</strong> was rejected. Pick your college again or mail admin with proof.</span>`;
  } else {
    textHtml = `<span>Select your college from the top dropdown. ${escapeHtml(COLLEGE_APPROVAL_SHORT_MSG)}</span>`;
  }
  banner.innerHTML = `${textHtml}<a href="${escapeHtml(mailHref)}" style="display:inline-flex;align-items:center;padding:5px 11px;border-radius:999px;background:#e8481d;color:#fff;text-decoration:none;font-size:0.78rem;font-weight:700;white-space:nowrap;">Mail Admin</a>`;
}

async function submitCollegeApprovalRequest(collegeName) {
  const cleanCol = String(collegeName || '').trim();
  if (!cleanCol || !currentUser) return false;
  const uid = getUserId(currentUser);
  if (!uid) return false;
  try {
    const res = await fetch(`${API_URL}/auth/request-college/${encodeURIComponent(uid)}`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ college: cleanCol })
    });
    const { ok, status, data } = await parseJsonSafe(res);
    if (!ok) {
      showQuotaOrAuthNotice(data?.message || FRIENDLY_ERROR_MSG, isQuotaLimitResponse(status, data?.message));
      return false;
    }
    if (data?.user) {
      currentUser = { ...currentUser, ...data.user };
      try { localStorage.setItem('hb_user', JSON.stringify(currentUser)); } catch {}
    } else {
      currentUser = {
        ...currentUser,
        college: '',
        collegeApproved: false,
        collegeRequestPending: true,
        collegeRequestStatus: 'pending',
        requestedCollege: cleanCol
      };
      try { localStorage.setItem('hb_user', JSON.stringify(currentUser)); } catch {}
    }
    syncCollegeDropdownUI();
    renderCollegeApprovalBanner();
    showQuotaOrAuthNotice(data?.message || COLLEGE_APPROVAL_SHORT_MSG, false, true);
    return true;
  } catch (err) {
    showQuotaOrAuthNotice(err?.message || FRIENDLY_ERROR_MSG, false);
    return false;
  }
}

enforceLockedCollegeFromUser(currentUser);
let allFood = [];
let activeCategory = 'All';
let cart = [];
let authMode = 'login';
let pendingTotal = 0;
let visibleLimit = 36;
let latestOrdersCache = [];

const VERIFY_RESEND_COOLDOWN_SEC = 40;
const VERIFY_COOLDOWN_STORAGE_KEY = 'ocf_verify_resend_until_v1';
let isSignupEmailVerified = false;
let verifiedSignupUid = '';
let verifiedSignupEmail = '';
let verifiedSignupProof = '';
let verifyPollTimer = null;
let verifyCooldownTimer = null;

let lastBackPressAt = 0;
let allowBrowserExit = false;

let customerProfilePhotoDataUrl = currentUser?.profilePhoto || '';
let sellerApplyPhotoDataUrl = '';
let activeCameraStream = null;
let onLiveCameraCapturedCallback = null;

let pendingCropSourceDataUrl = '';
let cropZoom = 1;
let cropOffsetX = 0;
let cropOffsetY = 0;
let isDraggingCrop = false;
let dragStartX = 0;
let dragStartY = 0;

let orderChats = safeReadJson('hb_order_chats', {});
let orderStartTimes = safeReadJson('hb_order_starts', {});
let orderDeliveredTimes = safeReadJson('hb_order_delivered_at', {});

function saveLocalState() {
  localStorage.setItem('hb_order_chats', JSON.stringify(orderChats));
  localStorage.setItem('hb_order_starts', JSON.stringify(orderStartTimes));
  localStorage.setItem('hb_order_delivered_at', JSON.stringify(orderDeliveredTimes));
}

function getOrderId(order) {
  return String(order?._id || order?.$id || order?.id || '').trim();
}

function normalizeOrderRecord(order = {}) {
  const oid = getOrderId(order) || `ord_${Date.now()}`;
  const rawStatus = String(order?.orderStatus || order?.status || '').trim();
  const normalizedStatus = rawStatus || 'Pending Seller Approval';
  const normalizedItems = Array.isArray(order?.items)
    ? order.items
    : (Array.isArray(order?.orderItems) ? order.orderItems : []);
  const normalizedAmount = Number.isFinite(Number(order?.totalAmount))
    ? Number(order.totalAmount)
    : normalizedItems.reduce((s, i) => s + (Number(i?.price) || 0) * (Number(i?.quantity) || 1), 0);

  return {
    ...order,
    _id: oid,
    customerId: String(order?.customerId || order?.userId || getUserId(currentUser) || ''),
    customerName: String(order?.customerName || currentUser?.name || 'Student'),
    customerPhone: String(order?.customerPhone || order?.phone || ''),
    college: String(order?.college || getSelectedCollege(activeCollege) || ''),
    deliveryAddress: String(order?.deliveryAddress || ''),
    items: normalizedItems,
    totalAmount: normalizedAmount,
    paymentMethod: order?.paymentMethod || 'COD',
    utrNumber: order?.utrNumber || null,
    paymentStatus: order?.paymentStatus || (order?.paymentMethod === 'UPI_QR' ? 'UTR Submitted' : 'COD Pending'),
    orderStatus: normalizedStatus,
    placedAt: Number(order?.placedAt) || Date.parse(order?.createdAt || '') || Date.now()
  };
}

function getStoredRecentLiveOrders(uid = '') {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_LIVE_ORDERS_KEY)) || [];
    if (!Array.isArray(raw)) return [];
    return raw
      .map(normalizeOrderRecord)
      .filter(o => {
        if (uid && o.customerId && String(o.customerId) !== String(uid)) return false;
        return isOrderCurrentlyLive(o);
      })
      .slice(0, MAX_OLD_ORDERS);
  } catch {
    return [];
  }
}

function persistRecentLiveOrders(ordersList = []) {
  try {
    const liveOnly = (Array.isArray(ordersList) ? ordersList : [])
      .map(normalizeOrderRecord)
      .filter(isOrderCurrentlyLive)
      .slice(0, MAX_OLD_ORDERS);
    localStorage.setItem(RECENT_LIVE_ORDERS_KEY, JSON.stringify(liveOnly));
  } catch {}
}

function getUserId(user) {
  return user?.id || user?._id || user?.$id || '';
}

function isSellerRequestPendingForUser(user) {
  if (!user || user.role !== 'customer') return false;
  if (user.sellerRequestPending === true || String(user.sellerRequestStatus || '').toLowerCase() === 'pending') {
    return true;
  }
  try {
    const uid = getUserId(user);
    const emailKey = String(user.email || '').trim().toLowerCase();
    const mapRaw = localStorage.getItem('ocf_pending_seller_requests');
    if (mapRaw) {
      const map = JSON.parse(mapRaw);
      if ((uid && map[uid]) || (emailKey && map[emailKey])) return true;
    }
  } catch {}
  return false;
}

function markSellerRequestPendingForUser(user, shopName = '', phone = '') {
  if (!user) return;
  user.role = 'customer';
  user.sellerRequestPending = true;
  user.sellerRequestStatus = 'pending';
  if (shopName) user.shopName = shopName;
  if (phone) user.phone = phone;
  try {
    localStorage.setItem('hb_user', JSON.stringify(user));
    const uid = getUserId(user);
    const emailKey = String(user.email || '').trim().toLowerCase();
    const map = JSON.parse(localStorage.getItem('ocf_pending_seller_requests') || '{}');
    if (uid) map[uid] = true;
    if (emailKey) map[emailKey] = true;
    localStorage.setItem('ocf_pending_seller_requests', JSON.stringify(map));
  } catch {}
}

function applyUserRoleUpdate(nextUser = {}) {
  if (!currentUser) return;
  const nextRole = nextUser.role === 'seller' || nextUser.role === 'admin' || nextUser.role === 'customer'
    ? nextUser.role
    : 'customer';

  currentUser = {
    ...currentUser,
    ...nextUser,
    role: nextRole,
    sellerRequestPending: nextRole === 'customer' ? false : Boolean(nextUser.sellerRequestPending),
    sellerRequestStatus: nextRole === 'customer' ? 'none' : (nextUser.sellerRequestStatus || 'approved')
  };

  try {
    localStorage.setItem('hb_user', JSON.stringify(currentUser));
    const uid = getUserId(currentUser);
    const emailKey = String(currentUser.email || '').trim().toLowerCase();
    const map = JSON.parse(localStorage.getItem('ocf_pending_seller_requests') || '{}');
    if (nextRole === 'customer') {
      if (uid) delete map[uid];
      if (emailKey) delete map[emailKey];
      localStorage.setItem('ocf_pending_seller_requests', JSON.stringify(map));
    }
  } catch {}

  if (nextRole === 'seller') {
    window.location.replace('./seller.html');
    return;
  }
  if (nextRole === 'admin') {
    window.location.replace('./admin.html');
    return;
  }

  updateUIByRole();
  applyFoodFilters(true);
}

async function demoteSellerToCustomer(userId) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return;

  const endpoints = [
    `${API_URL}/auth/set-role/${encodeURIComponent(cleanId)}`,
    `${API_URL}/auth/users/${encodeURIComponent(cleanId)}/role`,
    `${API_URL}/auth/role/${encodeURIComponent(cleanId)}`
  ];

  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          role: 'customer',
          sellerRequestPending: false,
          sellerRequestStatus: 'none'
        })
      });
      if (res.ok) {
        if (currentUser && String(getUserId(currentUser)) === cleanId) {
          applyUserRoleUpdate({ role: 'customer' });
        }
        showQuotaOrAuthNotice('Seller converted back to normal customer.', false, true);
        return true;
      }
    } catch {}
  }

  showQuotaOrAuthNotice('Could not update user role right now. Please try again.', false);
  return false;
}

function isOwnShopItem(item) {
  if (!currentUser || currentUser.role !== 'seller' || !item) return false;

  const userId = String(getUserId(currentUser) || '').trim().toLowerCase();
  const itemSellerId = String(item.sellerId || '').trim().toLowerCase();
  const userShop = String(currentUser.shopName || '').trim().toLowerCase();
  const itemShop = String(item.shopName || '').trim().toLowerCase();

  if (userId && itemSellerId && userId === itemSellerId) return true;
  if (userShop && itemShop && userShop === itemShop) return true;
  return false;
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeJsArg(str = '') {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r?\n/g, ' ');
}

function sanitizeMediaUrl(rawUrl = '', fallback = '') {
  const clean = String(rawUrl || '').trim();
  if (!clean) return fallback;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(clean)) {
    return clean;
  }
  if ((clean.startsWith('/') && !clean.startsWith('//')) || clean.startsWith('./')) {
    return clean;
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return clean;
  } catch {}
  return fallback;
}

function stopLiveCameraStream() {
  if (activeCameraStream) {
    activeCameraStream.getTracks().forEach(track => track.stop());
    activeCameraStream = null;
  }
}

function ensureLiveCameraModal() {
  let modal = document.getElementById('live-camera-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'live-camera-modal';
    modal.className = 'modal hidden';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:420px;">
        <button type="button" class="close-btn" onclick="closeLiveCameraModal()">✕</button>
        <h3>Take Photo (Optional)</h3>
        <p class="muted" style="font-size:0.82rem; margin-bottom:10px;">Capture a photo with your camera if you want, or cancel to skip.</p>
        <video id="live-cam-video" autoplay muted playsinline style="width:100%; aspect-ratio:4/3; max-height:340px; border-radius:12px; background:#111; object-fit:cover; object-position:center;"></video>
        <div id="live-cam-status" style="margin-top:8px; font-size:0.82rem; font-weight:600; color:#dc2626; min-height:18px; text-align:center;"></div>
        <div style="display:flex; gap:10px; margin-top:12px;">
          <button type="button" id="live-cam-snap-btn" class="btn-primary full" onclick="captureLiveCameraFrame()">Capture Photo</button>
          <button type="button" class="btn-outline" onclick="closeLiveCameraModal()">Cancel</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  }
  return modal;
}

let activeCameraFacingMode = 'user';

async function openLiveCameraCapture(onCapture, facingMode = 'user') {
  onLiveCameraCapturedCallback = onCapture;
  activeCameraFacingMode = facingMode;
  stopLiveCameraStream();

  const modal = ensureLiveCameraModal();
  modal.classList.remove('hidden');

  const videoEl = document.getElementById('live-cam-video');
  if (videoEl) {
    // Mirror live preview for front camera so posing feels natural; captured photo stays normal (un-mirrored)
    videoEl.style.transform = facingMode === 'user' ? 'scaleX(-1)' : 'none';
    videoEl.muted = true;
    videoEl.setAttribute('playsinline', '');
  }

  const statusEl = document.getElementById('live-cam-status');
  const snapBtn = document.getElementById('live-cam-snap-btn');
  if (statusEl) {
    statusEl.style.color = '#57534e';
    statusEl.innerText = 'Starting live camera...';
  }
  if (snapBtn) snapBtn.disabled = true;

  if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
    try {
      try {
        activeCameraStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 960 }
          },
          audio: false
        });
      } catch {
        activeCameraStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode },
          audio: false
        });
      }
      if (videoEl) {
        videoEl.srcObject = activeCameraStream;
        await videoEl.play?.().catch(() => {});
      }
      if (statusEl) statusEl.innerText = 'Frame your photo and tap Capture.';
      if (snapBtn) snapBtn.disabled = false;
      return;
    } catch {
      // Camera unavailable or permission denied; photo is optional
    }
  }

  if (statusEl) {
    statusEl.style.color = '#dc2626';
    statusEl.innerText = 'Could not access camera. You can upload a photo from your device or skip it.';
  }
  showQuotaOrAuthNotice(
    'Camera unavailable. You can upload a photo instead or continue without a photo.',
    false
  );
}

async function captureLiveCameraFrame() {
  const videoEl = document.getElementById('live-cam-video');
  const statusEl = document.getElementById('live-cam-status');
  const snapBtn = document.getElementById('live-cam-snap-btn');
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
    return showQuotaOrAuthNotice('Camera feed is not ready yet. Allow camera access and try again.', false);
  }
  const srcW = videoEl.videoWidth;
  const srcH = videoEl.videoHeight;
  const maxDim = 720;
  let outW = srcW;
  let outH = srcH;
  if (outW > maxDim || outH > maxDim) {
    if (outW > outH) {
      outH = Math.round((outH * maxDim) / outW);
      outW = maxDim;
    } else {
      outW = Math.round((outW * maxDim) / outH);
      outH = maxDim;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  // Draw raw un-mirrored frame so saved photo matches a normal camera photo (not flipped)
  ctx.drawImage(videoEl, 0, 0, srcW, srcH, 0, 0, outW, outH);

  if (statusEl) statusEl.innerText = '';
  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  const cb = onLiveCameraCapturedCallback;
  closeLiveCameraModal();
  if (typeof cb === 'function') {
    cb(dataUrl, 'Photo Added');
  }
}

function closeLiveCameraModal() {
  stopLiveCameraStream();
  onLiveCameraCapturedCallback = null;
  const modal = document.getElementById('live-camera-modal');
  if (modal) modal.classList.add('hidden');
}

function ensureProfileCropperModal() {
  let modal = document.getElementById('profile-crop-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'profile-crop-modal';
    modal.className = 'modal hidden';
    modal.style.zIndex = '170';
    modal.innerHTML = `
      <div class="modal-card profile-crop-card">
        <button type="button" class="close-btn" onclick="closeProfileCropperModal()">✕</button>
        <h3>Crop & Resize Photo</h3>
        <p class="muted" style="font-size:0.82rem; margin-bottom:10px;">Drag photo to position and use slider to zoom/resize.</p>

        <div id="profile-crop-stage" class="profile-crop-stage">
          <img id="profile-crop-source-img" src="" alt="Crop Preview" draggable="false" />
          <div class="profile-crop-circle-guide"></div>
        </div>

        <label for="profile-crop-zoom" class="field-label" style="margin-top:12px;">Zoom / Resize</label>
        <div class="profile-crop-zoom-row">
          <span class="muted">1x</span>
          <input type="range" id="profile-crop-zoom" min="1" max="3" step="0.02" value="1" oninput="handleCropZoomChange(this.value)" />
          <span class="muted">3x</span>
        </div>

        <div class="profile-crop-actions">
          <button type="button" class="btn-outline" onclick="closeProfileCropperModal()">Cancel</button>
          <button type="button" class="btn-primary" onclick="applyProfilePhotoCrop()">Apply Crop</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    bindProfileCropInteractions();
  }
  return modal;
}

function getCropBaseScale(img, stageSize = 240) {
  if (!img || !img.naturalWidth || !img.naturalHeight) return 1;
  return Math.min(stageSize / img.naturalWidth, stageSize / img.naturalHeight);
}

function getMaxCropPan(zoom = cropZoom) {
  const stage = document.getElementById('profile-crop-stage');
  const img = document.getElementById('profile-crop-source-img');
  const stageSize = stage?.clientWidth || 240;
  if (!img || !img.naturalWidth || !img.naturalHeight) return 80 * zoom;
  const baseScale = getCropBaseScale(img, stageSize);
  const renderedW = img.naturalWidth * baseScale * zoom;
  const renderedH = img.naturalHeight * baseScale * zoom;
  return Math.max(40, Math.max(renderedW, renderedH) * 0.5);
}

function updateCropTransformDom() {
  const img = document.getElementById('profile-crop-source-img');
  const stage = document.getElementById('profile-crop-stage');
  if (!img) return;
  const stageSize = stage?.clientWidth || 240;
  const baseScale = getCropBaseScale(img, stageSize);
  const finalScale = baseScale * cropZoom;
  img.style.width = `${img.naturalWidth || stageSize}px`;
  img.style.height = `${img.naturalHeight || stageSize}px`;
  img.style.transform = `translate(calc(-50% + ${cropOffsetX}px), calc(-50% + ${cropOffsetY}px)) scale(${finalScale})`;
}

function bindProfileCropInteractions() {
  const stage = document.getElementById('profile-crop-stage');
  if (!stage) return;

  stage.addEventListener('pointerdown', (e) => {
    isDraggingCrop = true;
    dragStartX = e.clientX - cropOffsetX;
    dragStartY = e.clientY - cropOffsetY;
    stage.setPointerCapture?.(e.pointerId);
  });

  stage.addEventListener('pointermove', (e) => {
    if (!isDraggingCrop) return;
    const maxPan = getMaxCropPan(cropZoom);
    const nextX = e.clientX - dragStartX;
    const nextY = e.clientY - dragStartY;
    cropOffsetX = Math.max(-maxPan, Math.min(maxPan, nextX));
    cropOffsetY = Math.max(-maxPan, Math.min(maxPan, nextY));
    updateCropTransformDom();
  });

  const stopDrag = () => {
    isDraggingCrop = false;
  };
  stage.addEventListener('pointerup', stopDrag);
  stage.addEventListener('pointercancel', stopDrag);
}

function handleCropZoomChange(val) {
  cropZoom = Math.max(1, Math.min(3, Number(val) || 1));
  const maxPan = getMaxCropPan(cropZoom);
  cropOffsetX = Math.max(-maxPan, Math.min(maxPan, cropOffsetX));
  cropOffsetY = Math.max(-maxPan, Math.min(maxPan, cropOffsetY));
  updateCropTransformDom();
}

function openProfileCropperModal(dataUrl) {
  pendingCropSourceDataUrl = dataUrl;
  cropZoom = 1;
  cropOffsetX = 0;
  cropOffsetY = 0;

  const modal = ensureProfileCropperModal();
  const img = document.getElementById('profile-crop-source-img');
  const zoomSlider = document.getElementById('profile-crop-zoom');
  if (img) {
    img.onload = () => updateCropTransformDom();
    img.src = dataUrl;
  }
  if (zoomSlider) zoomSlider.value = '1';
  modal.classList.remove('hidden');
  requestAnimationFrame(() => updateCropTransformDom());
}

function closeProfileCropperModal() {
  isDraggingCrop = false;
  pendingCropSourceDataUrl = '';
  const inputEl = document.getElementById('profile-photo-file');
  if (inputEl) inputEl.value = '';
  const modal = document.getElementById('profile-crop-modal');
  if (modal) modal.classList.add('hidden');
}

function applyProfilePhotoCrop() {
  const img = document.getElementById('profile-crop-source-img');
  const stage = document.getElementById('profile-crop-stage');
  if (!img || !img.naturalWidth || !img.naturalHeight || !stage) {
    closeProfileCropperModal();
    return;
  }

  const outSize = 320;
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d');

  const stageSize = stage.clientWidth || 240;
  const scaleToOut = outSize / stageSize;

  const baseScale = getCropBaseScale(img, stageSize);
  const drawW = img.naturalWidth * baseScale * cropZoom * scaleToOut;
  const drawH = img.naturalHeight * baseScale * cropZoom * scaleToOut;
  const centerX = (outSize / 2) + (cropOffsetX * scaleToOut);
  const centerY = (outSize / 2) + (cropOffsetY * scaleToOut);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outSize, outSize);
  ctx.drawImage(img, centerX - (drawW / 2), centerY - (drawH / 2), drawW, drawH);

  customerProfilePhotoDataUrl = canvas.toDataURL('image/jpeg', 0.85);
  syncProfileModalAvatarAndRole(currentUser?.role || 'customer');
  closeProfileCropperModal();
}

function isSellerPhotoLocked() {
  return false;
}

function syncProfileModalAvatarAndRole(role = 'customer') {
  const previewImg = document.getElementById('profile-photo-preview');
  const placeholderEl = document.getElementById('profile-avatar-placeholder');
  const labelEl = document.getElementById('profile-photo-label');
  const roleChip = document.getElementById('profile-role-chip');
  const verifiedBadge = document.getElementById('profile-email-verified-badge');

  const hasPhoto = Boolean(customerProfilePhotoDataUrl);
  if (previewImg) {
    previewImg.src = hasPhoto ? customerProfilePhotoDataUrl : '';
    previewImg.classList.toggle('hidden', !hasPhoto);
  }
  if (placeholderEl) {
    placeholderEl.classList.toggle('hidden', hasPhoto);
  }
  if (labelEl) {
    labelEl.onclick = null;
    labelEl.innerHTML = `
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
        <polyline points="17 8 12 3 7 8"></polyline>
        <line x1="12" y1="3" x2="12" y2="15"></line>
      </svg>
      <span>${hasPhoto ? 'Change Photo' : 'Upload Photo'}</span>
    `;
  }
  const badgeEditEl = document.querySelector('.profile-avatar-edit-badge');
  if (badgeEditEl) {
    badgeEditEl.classList.remove('hidden');
    badgeEditEl.onclick = null;
  }
  if (roleChip) {
    roleChip.innerText = String(role || 'customer').toUpperCase();
  }
  if (verifiedBadge) {
    const isVer = currentUser?.isEmailVerified !== false;
    verifiedBadge.innerText = isVer ? '✓ Verified' : 'Unverified';
  }
}

function handleCustomerProfilePhotoSelect(event) {
  const file = event?.target?.files?.[0];
  if (!file || !file.type.startsWith('image/')) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    const srcUrl = typeof e.target?.result === 'string' ? e.target.result : '';
    if (!srcUrl) return;
    const probeImg = new Image();
    probeImg.onload = () => {
      const maxSourceDim = 1100;
      let { width, height } = probeImg;
      if (width > maxSourceDim || height > maxSourceDim) {
        if (width > height) {
          height = Math.round((height * maxSourceDim) / width);
          width = maxSourceDim;
        } else {
          width = Math.round((width * maxSourceDim) / height);
          height = maxSourceDim;
        }
      }
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      c.getContext('2d').drawImage(probeImg, 0, 0, width, height);
      openProfileCropperModal(c.toDataURL('image/jpeg', 0.88));
    };
    probeImg.src = srcUrl;
  };
  reader.readAsDataURL(file);
}

function clearCustomerProfilePhoto() {
  customerProfilePhotoDataUrl = '';
  const inputEl = document.getElementById('profile-photo-file');
  if (inputEl) inputEl.value = '';
  syncProfileModalAvatarAndRole(currentUser?.role || 'customer');
}

function openSellerApplyLiveCamera() {
  openLiveCameraCapture((dataUrl, label) => {
    sellerApplyPhotoDataUrl = dataUrl;
    const lbl = document.getElementById('req-seller-cam-label');
    if (lbl) lbl.innerText = label || 'Photo Added';
    const img = document.getElementById('req-seller-preview-img');
    const wrap = document.getElementById('req-seller-preview-wrap');
    if (img) img.src = sellerApplyPhotoDataUrl;
    if (wrap) wrap.classList.remove('hidden');
  }, 'user');
}

function handleSellerApplyPhotoSelect(event) {
  const file = event?.target?.files?.[0];
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const srcUrl = typeof e.target?.result === 'string' ? e.target.result : '';
    if (!srcUrl) return;
    const probeImg = new Image();
    probeImg.onload = () => {
      const maxDim = 720;
      let { width, height } = probeImg;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      c.getContext('2d').drawImage(probeImg, 0, 0, width, height);
      sellerApplyPhotoDataUrl = c.toDataURL('image/jpeg', 0.85);
      const lbl = document.getElementById('req-seller-cam-label');
      if (lbl) lbl.innerText = 'Photo Added';
      const img = document.getElementById('req-seller-preview-img');
      const wrap = document.getElementById('req-seller-preview-wrap');
      if (img) img.src = sellerApplyPhotoDataUrl;
      if (wrap) wrap.classList.remove('hidden');
    };
    probeImg.src = srcUrl;
  };
  reader.readAsDataURL(file);
}

function clearSellerApplyPhoto() {
  sellerApplyPhotoDataUrl = '';
  const inputEl = document.getElementById('req-seller-photo-file');
  if (inputEl) inputEl.value = '';
  const lbl = document.getElementById('req-seller-cam-label');
  if (lbl) lbl.innerText = 'Seller Photo (Optional)';
  const wrap = document.getElementById('req-seller-preview-wrap');
  if (wrap) wrap.classList.add('hidden');
}

const ACTIVE_LIVE_COLLEGE = 'SRM University-AP';
const UNAVAILABLE_COLLEGE_MSG = 'Available Soon — Want your campus live next? Mail our admin team to request early access.';

function isCollegeLive(collegeName) {
  return String(collegeName || '').trim() === ACTIVE_LIVE_COLLEGE;
}

function showCollegeSoonNotice(collegeName = '') {
  const safeName = escapeHtml(collegeName || 'This campus');
  const subtitleText = 'Want your campus live next? Mail our admin team to request early access.';

  const oldInlineNotice = document.getElementById('college-picker-notice');
  if (oldInlineNotice) oldInlineNotice.remove();

  let toast = document.getElementById('college-soon-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'college-soon-toast';
    toast.className = 'college-soon-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
  }
  toast.innerHTML = `
    <div class="college-soon-toast-body">
      <div class="college-soon-toast-head">
        <span class="college-soon-toast-title">${safeName}</span>
        <span class="nav-college-soon-badge">Available Soon</span>
      </div>
      <p class="college-soon-toast-sub">${subtitleText}</p>
    </div>
    <button type="button" class="college-soon-toast-close" aria-label="Close notice">&times;</button>
  `;
  const closeBtn = toast.querySelector('.college-soon-toast-close');
  if (closeBtn) {
    closeBtn.onclick = (e) => {
      e.stopPropagation();
      toast.classList.remove('show');
      clearTimeout(toast._hideTimer);
    };
  }
  // Force reflow so repeat taps replay the entrance smoothly
  toast.classList.remove('show');
  void toast.offsetWidth;
  toast.classList.add('show');
  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 4200);
}

function renderCollegePickerList(query = '') {
  const listEl = document.getElementById('college-picker-list');
  if (!listEl) return;
  const lockInfo = getUserCollegeLockInfo(currentUser);
  if (lockInfo.locked && lockInfo.college) {
    const dom = (COLLEGE_EMAIL_DOMAINS[lockInfo.college] || [])[0] || '';
    listEl.innerHTML = `<div class="nav-college-option active is-locked" aria-selected="true" aria-disabled="true">
      <span class="nav-college-opt-row">
        <span class="nav-college-opt-name">🔒 ${escapeHtml(lockInfo.college)}</span>
        <span class="nav-college-lock-badge">Locked to Email</span>
      </span>
      ${dom ? `<span class="nav-college-opt-domain">@${escapeHtml(dom)}</span>` : ''}
    </div>`;
    return;
  }
  const sourceColleges = lockInfo.allowedColleges.length > 1 ? lockInfo.allowedColleges : COLLEGES;
  const q = String(query || '').trim().toLowerCase();
  const matches = q
    ? sourceColleges.filter(c => {
        if (c.toLowerCase().includes(q)) return true;
        const ds = COLLEGE_EMAIL_DOMAINS[c] || [];
        return ds.some(d => d.toLowerCase().includes(q));
      })
    : sourceColleges;

  if (!matches.length) {
    listEl.innerHTML = `<div class="nav-college-empty">No college found for "${escapeHtml(query)}"</div>`;
    return;
  }

  const showReset = lockInfo.allowedColleges.length <= 1 && (!q || 'select college'.includes(q) || 'all colleges'.includes(q));
  const resetHtml = showReset
    ? `<button type="button" class="nav-college-option${!activeCollege ? ' active' : ''}" role="option" aria-selected="${!activeCollege}" onclick="selectCollegeFromPicker('')">
      <span class="nav-college-opt-name">Select College</span>
      <span class="nav-college-opt-domain">All campuses</span>
    </button>`
    : '';

  listEl.innerHTML = resetHtml + matches.map(c => {
    const isGmailPendingUser = isUnapprovedGmailUser(currentUser);
    const isAllowedForUser = lockInfo.allowedColleges.length > 1 || isGmailPendingUser;
    const live = isAllowedForUser || isCollegeLive(c);
    const isPendingThis = isGmailPendingUser && String(currentUser?.requestedCollege || '').toLowerCase() === c.toLowerCase() && (currentUser?.collegeRequestPending || String(currentUser?.collegeRequestStatus || '').toLowerCase() === 'pending');
    const isSelected = isGmailPendingUser ? isPendingThis : (live && c === activeCollege);
    const dom = (COLLEGE_EMAIL_DOMAINS[c] || [])[0] || '';
    const safeJs = escapeHtml(c.replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
    if (isGmailPendingUser) {
      const badgeTxt = isPendingThis ? 'Pending' : 'Request';
      return `<button type="button" class="nav-college-option${isSelected ? ' active' : ''}" role="option" aria-selected="${isSelected}" onclick="selectCollegeFromPicker('${safeJs}')">
        <span class="nav-college-opt-row">
          <span class="nav-college-opt-name">${escapeHtml(c)}</span>
          <span class="nav-college-soon-badge">${badgeTxt}</span>
        </span>
        ${dom ? `<span class="nav-college-opt-domain">@${escapeHtml(dom)}</span>` : ''}
      </button>`;
    }
    if (!live) {
      return `<button type="button" class="nav-college-option unavailable" role="option" aria-selected="false" aria-disabled="true" onclick="selectCollegeFromPicker('${safeJs}')">
        <span class="nav-college-opt-row">
          <span class="nav-college-opt-name">${escapeHtml(c)}</span>
          <span class="nav-college-soon-badge">Available Soon</span>
        </span>
        ${dom ? `<span class="nav-college-opt-domain">@${escapeHtml(dom)}</span>` : ''}
      </button>`;
    }
    return `<button type="button" class="nav-college-option${isSelected ? ' active' : ''}" role="option" aria-selected="${isSelected}" onclick="selectCollegeFromPicker('${safeJs}')">
      <span class="nav-college-opt-name">${escapeHtml(c)}</span>
      ${dom ? `<span class="nav-college-opt-domain">@${escapeHtml(dom)}</span>` : ''}
    </button>`;
  }).join('');
}

function positionCollegePickerPanel() {
  const panel = document.getElementById('college-picker-panel');
  const btn = document.getElementById('college-picker-btn');
  if (!panel || !btn) return;
  if (window.innerWidth <= 640) {
    const rect = btn.getBoundingClientRect();
    const topPx = Math.max(12, Math.min(Math.round(rect.bottom + 8), Math.round(window.innerHeight * 0.45)));
    panel.style.setProperty('--college-panel-top', `${topPx}px`);
  } else {
    panel.style.removeProperty('--college-panel-top');
  }
}

function toggleCollegePicker(event) {
  if (event) event.stopPropagation();
  const lockInfo = getUserCollegeLockInfo(currentUser);
  if (lockInfo.locked && lockInfo.college) {
    closeCollegePicker();
    showQuotaOrAuthNotice(`Your college is locked to ${lockInfo.college} based on your college email ID.`, false, true);
    return;
  }
  const panel = document.getElementById('college-picker-panel');
  const btn = document.getElementById('college-picker-btn');
  const searchEl = document.getElementById('college-search-input');
  if (!panel) return;
  const willOpen = panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !willOpen);
  if (btn) btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  if (willOpen) {
    const noticeEl = document.getElementById('college-picker-notice');
    if (noticeEl) noticeEl.classList.add('hidden');
    positionCollegePickerPanel();
    if (searchEl) searchEl.value = '';
    renderCollegePickerList('');
    if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
      setTimeout(() => searchEl?.focus(), 20);
    }
  }
}

function closeCollegePicker() {
  const panel = document.getElementById('college-picker-panel');
  const btn = document.getElementById('college-picker-btn');
  const noticeEl = document.getElementById('college-picker-notice');
  if (noticeEl) noticeEl.classList.add('hidden');
  if (panel) panel.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function selectCollegeFromPicker(college) {
  const lockInfo = getUserCollegeLockInfo(currentUser);
  if (lockInfo.locked && lockInfo.college) {
    closeCollegePicker();
    showQuotaOrAuthNotice(
      lockInfo.approvedByAdmin
        ? `Your college is locked to your admin-approved campus (${lockInfo.college}).`
        : `Your college is locked to ${lockInfo.college} based on your college email ID.`,
      false,
      true
    );
    return;
  }
  if (isUnapprovedGmailUser(currentUser)) {
    closeCollegePicker();
    if (college) submitCollegeApprovalRequest(college);
    return;
  }
  if (lockInfo.allowedColleges.length > 1) {
    if (!college || !lockInfo.allowedColleges.some(c => c.toLowerCase() === String(college).toLowerCase())) {
      showQuotaOrAuthNotice(`Your email ID only allows: ${lockInfo.allowedColleges.join(' or ')}.`, false);
      return;
    }
  } else if (college && !isCollegeLive(college)) {
    showCollegeSoonNotice(college);
    return;
  }
  closeCollegePicker();
  const label = document.getElementById('college-picker-label');
  if (label) label.innerText = college || 'Select College';
  handleCollegeChange(college);
}

if (!window.__ocfCollegePickerDocBound) {
  window.__ocfCollegePickerDocBound = true;
  document.addEventListener('click', (e) => {
    const wrap = document.getElementById('college-picker-wrap');
    if (wrap && !wrap.contains(e.target)) closeCollegePicker();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeCollegePicker();
  });
  window.addEventListener('resize', () => {
    const panel = document.getElementById('college-picker-panel');
    if (panel && !panel.classList.contains('hidden')) positionCollegePickerPanel();
  });
}

function handleCollegeSearch(query = '') {
  const sel = document.getElementById('college-selector');
  if (!sel) return;
  renderCollegeSelectOptions(sel, activeCollege, query);
}

function syncCollegeDropdownUI() {
  const lockInfo = getUserCollegeLockInfo(currentUser);
  if (lockInfo.locked && lockInfo.college) {
    activeCollege = setSelectedCollege(lockInfo.college);
  }
  const sel = document.getElementById('college-selector');
  const pickerBtn = document.getElementById('college-picker-btn');
  const pickerLbl = document.getElementById('college-picker-label');
  const caret = pickerBtn?.querySelector('.nav-college-caret');
  if (sel) {
    renderCollegeSelectOptions(sel, activeCollege);
    sel.disabled = Boolean(lockInfo.locked && lockInfo.college);
  }
  if (pickerLbl) {
    if (lockInfo.locked && lockInfo.college) {
      pickerLbl.innerText = `🔒 ${lockInfo.college}`;
    } else if (isUnapprovedGmailUser(currentUser) && currentUser?.collegeRequestPending && currentUser?.requestedCollege) {
      pickerLbl.innerText = `⏳ ${currentUser.requestedCollege}`;
    } else {
      pickerLbl.innerText = activeCollege || 'Select College';
    }
  }
  if (pickerBtn) {
    const isLocked = Boolean(lockInfo.locked && lockInfo.college);
    pickerBtn.disabled = isLocked;
    pickerBtn.classList.toggle('is-college-locked', isLocked);
    pickerBtn.setAttribute('aria-disabled', isLocked ? 'true' : 'false');
    pickerBtn.title = isLocked
      ? `Auto-locked to ${lockInfo.college} from your college email ID (non-changeable)`
      : 'Select College';
    if (isLocked) closeCollegePicker();
  }
  if (caret) {
    caret.classList.toggle('hidden', Boolean(lockInfo.locked && lockInfo.college));
  }
}

function handleCollegeChange(newCollege) {
  const lockInfo = getUserCollegeLockInfo(currentUser);
  if (lockInfo.locked && lockInfo.college) {
    activeCollege = setSelectedCollege(lockInfo.college);
    syncCollegeDropdownUI();
    showQuotaOrAuthNotice(`Your college is locked to ${lockInfo.college} based on your college email ID.`, false, true);
    return;
  }
  if (isUnapprovedGmailUser(currentUser)) {
    if (newCollege) submitCollegeApprovalRequest(newCollege);
    syncCollegeDropdownUI();
    return;
  }
  if (lockInfo.allowedColleges.length > 1) {
    if (!newCollege || !lockInfo.allowedColleges.some(c => c.toLowerCase() === String(newCollege).toLowerCase())) {
      syncCollegeDropdownUI();
      showQuotaOrAuthNotice(`Your email ID only allows: ${lockInfo.allowedColleges.join(' or ')}.`, false);
      return;
    }
  } else if (newCollege && !isCollegeLive(newCollege)) {
    showCollegeSoonNotice(newCollege);
    syncCollegeDropdownUI();
    return;
  }
  activeCollege = setSelectedCollege(newCollege);
  syncCollegeDropdownUI();

  if (cart.length > 0) {
    cart = [];
    renderCart();
  }

  visibleLimit = 36;
  applyFoodFilters(true);
}

function isPasswordFacilityAllowedForUser(user = currentUser) {
  const role = String(user?.role || '').trim().toLowerCase();
  return role === 'customer' || role === 'seller';
}

function validateProfilePasswordLive() {
  if (!isPasswordFacilityAllowedForUser(currentUser)) return true;

  const p1El = document.getElementById('profile-new-password');
  const p2El = document.getElementById('profile-confirm-password');
  const errEl = document.getElementById('profile-password-error');
  if (!p1El || !p2El || !errEl) return true;

  const p1 = p1El.value;
  const p2 = p2El.value;

  if (!p1 && !p2) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
    return true;
  }

  if (p1.length > 0 && p1.length < 6) {
    errEl.textContent = 'Password must be at least 6 characters long.';
    errEl.classList.remove('hidden');
    return false;
  }

  if (p2.length > 0 && p1 !== p2) {
    errEl.textContent = 'Passwords do not match.';
    errEl.classList.remove('hidden');
    return false;
  }

  if (p2.length === 0 && p1.length >= 6) {
    errEl.textContent = 'Please confirm your password.';
    errEl.classList.remove('hidden');
    return false;
  }

  errEl.textContent = '';
  errEl.classList.add('hidden');
  return true;
}

function ensureProfilePasswordFields() {
  const formEl = document.getElementById('profile-edit-form') || document.getElementById('profile-form');
  const saveBtn = document.getElementById('save-profile-btn');
  if (!formEl || !saveBtn) return;

  let section = document.getElementById('profile-password-section');
  if (!isPasswordFacilityAllowedForUser(currentUser)) {
    if (section) section.classList.add('hidden');
    return;
  }

  if (!section) {
    section = document.createElement('div');
    section.id = 'profile-password-section';
    section.style.cssText = 'margin-top:12px; padding-top:12px; border-top:1px solid rgba(0,0,0,0.08);';
    section.innerHTML = `
      <label id="profile-pass-heading" for="profile-new-password" class="field-label" style="display:flex; align-items:center; justify-content:space-between;">
        <span>Create Password (for Email Login)</span>
        <span id="profile-pass-badge" style="font-size:0.72rem; font-weight:700; color:#ea580c;">Optional</span>
      </label>
      <p id="profile-pass-hint" class="muted" style="font-size:0.78rem; margin:2px 0 8px;">
        Signed in with Google? Set a password here so you can also log in directly using your email and password.
      </p>
      <div class="profile-input-field" id="profile-pass-wrap-1" style="margin-bottom:8px;">
        <input type="password" id="profile-new-password" minlength="6" autocomplete="new-password" placeholder="Create Password (min 6 characters)" />
      </div>
      <div class="profile-input-field" id="profile-pass-wrap-2">
        <input type="password" id="profile-confirm-password" minlength="6" autocomplete="new-password" placeholder="Confirm Password" />
      </div>
      <small id="profile-password-error" class="hidden" style="display:block; margin-top:6px; color:#dc2626; font-size:0.8rem; font-weight:600;"></small>
    `;
    formEl.insertBefore(section, saveBtn);
  } else {
    section.classList.remove('hidden');
    if (!document.getElementById('profile-password-error')) {
      const errEl = document.createElement('small');
      errEl.id = 'profile-password-error';
      errEl.className = 'hidden';
      errEl.style.cssText = 'display:block; margin-top:6px; color:#dc2626; font-size:0.8rem; font-weight:600;';
      const wrap2 = document.getElementById('profile-pass-wrap-2') || document.getElementById('profile-confirm-password')?.parentNode;
      if (wrap2 && wrap2.parentNode) {
        wrap2.parentNode.insertBefore(errEl, wrap2.nextSibling);
      } else {
        section.appendChild(errEl);
      }
    }
  }

  const p1 = document.getElementById('profile-new-password');
  const p2 = document.getElementById('profile-confirm-password');

  attachPasswordToggle(p1, document.getElementById('profile-pass-wrap-1') || p1?.parentNode);
  attachPasswordToggle(p2, document.getElementById('profile-pass-wrap-2') || p2?.parentNode);

  if (p1 && !p1._livePassBound) {
    p1._livePassBound = true;
    p1.addEventListener('input', validateProfilePasswordLive);
    p1.addEventListener('blur', validateProfilePasswordLive);
  }
  if (p2 && !p2._livePassBound) {
    p2._livePassBound = true;
    p2.addEventListener('input', validateProfilePasswordLive);
    p2.addEventListener('blur', validateProfilePasswordLive);
  }

  const heading = document.getElementById('profile-pass-heading')?.querySelector('span');
  const badge = document.getElementById('profile-pass-badge');
  const hint = document.getElementById('profile-pass-hint');
  const errEl = document.getElementById('profile-password-error');

  if (p1) p1.value = '';
  if (p2) p2.value = '';
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }

  const isGoogleOnly = String(currentUser?.authProvider || '').includes('google') && !currentUser?.hasPassword;
  if (heading) {
    heading.innerText = isGoogleOnly ? 'Create Password (Enable Email Login)' : 'Change / Set Password';
  }
  if (badge) {
    badge.innerText = isGoogleOnly ? 'Recommended' : 'Optional';
    badge.style.color = isGoogleOnly ? '#16a34a' : '#ea580c';
  }
  if (hint) {
    hint.innerText = isGoogleOnly
      ? 'You signed in with Google. Set a password here so you can log in with email & password anytime.'
      : 'Leave blank to keep your current password, or enter a new password (min 6 characters).';
  }
}

function openProfileModal() {
  if (!currentUser) return openAuthModal('login');
  decorateRequiredFieldStars();
  syncAuthFieldStarVisibility();
  const modal = document.getElementById('profile-modal');
  if (!modal) return;

  customerProfilePhotoDataUrl = currentUser.profilePhoto || '';
  const lockInfo = getUserCollegeLockInfo(currentUser);
  const userCollege = lockInfo.locked && lockInfo.college
    ? lockInfo.college
    : getSelectedCollege(currentUser.college || activeCollege);
  const role = currentUser.role || 'customer';

  document.getElementById('profile-name').value = currentUser.name || '';
  const emailEl = document.getElementById('profile-email');
  if (emailEl) {
    emailEl.setAttribute('autocomplete', 'username');
    emailEl.value = currentUser.email || '';
  }
  document.getElementById('profile-role').value = role.toUpperCase();
  document.getElementById('profile-phone').value = getProfilePhoneNumber(currentUser);
  const profileCollegeEl = document.getElementById('profile-college');
  const profileCollegeLbl = document.querySelector('label[for="profile-college"]');
  if (profileCollegeEl) {
    if (lockInfo.locked && lockInfo.college) {
      profileCollegeEl.innerHTML = `<option value="${escapeHtml(lockInfo.college)}">🔒 ${escapeHtml(lockInfo.college)}</option>`;
      profileCollegeEl.value = lockInfo.college;
      profileCollegeEl.disabled = true;
      profileCollegeEl.title = `Auto-locked to ${lockInfo.college} based on your college email ID (non-changeable)`;
      if (profileCollegeLbl) profileCollegeLbl.innerText = `College (Locked to ${lockInfo.college})`;
    } else if (lockInfo.allowedColleges.length > 1) {
      const chosen = lockInfo.allowedColleges.find(c => c.toLowerCase() === String(userCollege || '').toLowerCase()) || lockInfo.allowedColleges[0];
      profileCollegeEl.innerHTML = lockInfo.allowedColleges
        .map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
        .join('');
      profileCollegeEl.value = chosen;
      profileCollegeEl.disabled = false;
      profileCollegeEl.title = 'Choose from campuses matching your official email domain';
      if (profileCollegeLbl) profileCollegeLbl.innerText = 'College (Matching your email domain)';
    } else if (isUnapprovedGmailUser(currentUser)) {
      const reqCol = String(currentUser?.requestedCollege || '').trim();
      const pending = currentUser?.collegeRequestPending === true || String(currentUser?.collegeRequestStatus || '').toLowerCase() === 'pending';
      renderCollegeSelectOptions(profileCollegeEl, reqCol || userCollege);
      profileCollegeEl.disabled = false;
      profileCollegeEl.title = 'Select your college to send an approval request to admin.';
      if (profileCollegeLbl) {
        profileCollegeLbl.innerText = pending && reqCol
          ? `College (Pending Approval: ${reqCol})`
          : (String(currentUser?.collegeRequestStatus || '').toLowerCase() === 'rejected'
            ? 'College (Previous request rejected — pick again)'
            : 'College (Admin Approval Required)');
      }
    } else {
      renderCollegeSelectOptions(profileCollegeEl, userCollege);
      profileCollegeEl.disabled = false;
      profileCollegeEl.title = '';
      if (profileCollegeLbl) profileCollegeLbl.innerText = 'College';
    }
  }

  document.getElementById('profile-tower').value = currentUser.hostelTower || '';
  document.getElementById('profile-room').value = currentUser.roomNumber || '';
  document.getElementById('profile-shop').value = currentUser.shopName || '';

  document.getElementById('profile-student-extra').classList.toggle('hidden', role !== 'customer');
  document.getElementById('profile-seller-extra').classList.toggle('hidden', role !== 'seller');

  ensureProfilePasswordFields();
  syncProfileModalAvatarAndRole(role);
  modal.classList.remove('hidden');
}

function closeProfileModal() {
  const modal = document.getElementById('profile-modal');
  if (modal) modal.classList.add('hidden');
}

function openOrdersStatusView() {
  if (!currentUser) return openAuthModal('login');
  if (typeof openOrdersStatusViewMod === 'function') {
    openOrdersStatusViewMod({
      modalId: 'orders-status-modal',
      sectionId: 'customer-orders-section',
      onBeforeOpen: () => renderMyOrdersHistory(latestOrdersCache)
    });
  } else {
    const modal = document.getElementById('orders-status-modal');
    if (modal) modal.classList.remove('hidden');
    renderMyOrdersHistory(latestOrdersCache);
  }
  loadOrders();
}

function closeOrdersStatusView() {
  if (typeof closeOrdersStatusViewMod === 'function') {
    closeOrdersStatusViewMod('orders-status-modal');
    return;
  }
  const modal = document.getElementById('orders-status-modal');
  if (modal) modal.classList.add('hidden');
}

async function saveUserProfile(e) {
  e.preventDefault();
  if (!currentUser) return;

  const name = document.getElementById('profile-name').value.trim();
  const rawPhone = document.getElementById('profile-phone').value.trim();
  const phone = normalizeIndianPhone(rawPhone);
  const lockInfo = getUserCollegeLockInfo(currentUser);
  const rawSelectedCollege = String(document.getElementById('profile-college')?.value || '').trim();
  const targetCollegeVal = lockInfo.locked && lockInfo.college ? lockInfo.college : rawSelectedCollege;
  if (!lockInfo.locked && lockInfo.allowedColleges.length > 1 && targetCollegeVal && !lockInfo.allowedColleges.some(c => c.toLowerCase() === targetCollegeVal.toLowerCase())) {
    return showQuotaOrAuthNotice(`Your email ID only allows: ${lockInfo.allowedColleges.join(' or ')}.`, false);
  }
  const college = isUnapprovedGmailUser(currentUser) ? activeCollege : setSelectedCollege(targetCollegeVal);
  const hostelTower = document.getElementById('profile-tower').value.trim();
  const roomNumber = document.getElementById('profile-room').value.trim();
  const shopName = document.getElementById('profile-shop').value.trim();
  const canSetPassword = isPasswordFacilityAllowedForUser(currentUser);
  const newPassword = canSetPassword ? (document.getElementById('profile-new-password')?.value || '') : '';
  const confirmPassword = canSetPassword ? (document.getElementById('profile-confirm-password')?.value || '') : '';

  if (!name) return showQuotaOrAuthNotice('Please enter your name.', false);
  if (rawPhone && !phone) {
    return showQuotaOrAuthNotice('Please enter a valid 10-digit Indian mobile number.', false);
  }
  if (canSetPassword && (newPassword || confirmPassword) && !validateProfilePasswordLive()) {
    return;
  }

  const saveBtn = document.getElementById('save-profile-btn');
  saveBtn.disabled = true;
  saveBtn.innerText = 'Saving...';

  const uid = getUserId(currentUser);
  const resolvedPhotoUrl = await uploadProfilePhotoToAppwriteBucket(
    customerProfilePhotoDataUrl || '',
    uid
  );
  customerProfilePhotoDataUrl = resolvedPhotoUrl;

  const updatedFields = {
    name,
    phone,
    whatsappNumber: phone,
    hostelTower,
    roomNumber,
    shopName,
    profilePhoto: resolvedPhotoUrl
  };
  if (isUnapprovedGmailUser(currentUser)) {
    if (targetCollegeVal) updatedFields.college = targetCollegeVal;
  } else {
    updatedFields.college = college;
  }

  if (canSetPassword && newPassword) {
    updatedFields.newPassword = newPassword;
  }

  try {
    if (uid) {
      const res = await fetch(`${API_URL}/auth/profile/${encodeURIComponent(uid)}`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify(updatedFields)
      });
      const { ok, data } = await parseJsonSafe(res);
      if (!ok) {
        return showQuotaOrAuthNotice(data?.message || 'Could not update profile.', false);
      }
      const { newPassword: _omitPass, ...safeLocalFields } = updatedFields;
      const serverPhoto = data?.user?.profilePhoto !== undefined
        ? String(data.user.profilePhoto || '')
        : (data?.photoSaved === false ? String(currentUser.profilePhoto || '') : resolvedPhotoUrl);
      const serverCollege = data?.user?.college !== undefined ? String(data.user.college || '') : safeLocalFields.college;
      currentUser = {
        ...currentUser,
        ...data.user,
        ...safeLocalFields,
        college: serverCollege,
        profilePhoto: serverPhoto,
        sellerUpiHolderName: data?.user?.sellerUpiHolderName ?? currentUser.sellerUpiHolderName ?? '',
        upiHolderName: data?.user?.upiHolderName ?? currentUser.upiHolderName ?? '',
        sellerUpiId: data?.user?.sellerUpiId ?? currentUser.sellerUpiId ?? '',
        upiId: data?.user?.upiId ?? currentUser.upiId ?? '',
        hasPassword: newPassword ? true : Boolean(data?.user?.hasPassword ?? currentUser.hasPassword)
      };
      customerProfilePhotoDataUrl = serverPhoto;
      if (data?.collegeRequestSubmitted) {
        showQuotaOrAuthNotice(data?.message || COLLEGE_APPROVAL_SHORT_MSG, false, true);
      }
      if (data?.photoSaved === false) {
        showQuotaOrAuthNotice('Profile saved, but your photo could not be uploaded to storage. Please retry.', false);
      }
    } else {
      const { newPassword: _omitPass, ...safeLocalFields } = updatedFields;
      currentUser = { ...currentUser, ...safeLocalFields };
    }

    localStorage.setItem('hb_user', JSON.stringify(currentUser));
    if (!isUnapprovedGmailUser(currentUser)) {
      activeCollege = college;
    }
    syncCollegeDropdownUI();
    updateUIByRole();
    syncDeliveryPhoneFromProfile(true);
    applyFoodFilters(true);
    closeProfileModal();
    if (!isUnapprovedGmailUser(currentUser) || !targetCollegeVal) {
      showQuotaOrAuthNotice(
        newPassword
          ? 'Profile & password saved! You can now log in with your email and password.'
          : 'Profile updated!',
        false,
        true
      );
    }
  } catch {
    showQuotaOrAuthNotice('Could not save profile to server. Please try again.', false);
  } finally {
    saveBtn.disabled = false;
    saveBtn.innerText = 'Save Changes';
  }
}

function isTouchDevice() {
  return (
    'ontouchstart' in window ||
    (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
    window.matchMedia('(pointer: coarse)').matches
  );
}

function showExitToast(message) {
  let toast = document.getElementById('exit-back-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'exit-back-toast';
    toast.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:max(24px, env(safe-area-inset-bottom))',
      'transform:translateX(-50%)',
      'background:rgba(28, 23, 20, 0.94)',
      'color:#FFFFFF',
      'padding:10px 18px',
      'border-radius:999px',
      'font-size:0.84rem',
      'font-weight:700',
      'letter-spacing:0.01em',
      'box-shadow:0 10px 26px rgba(0,0,0,0.28)',
      'z-index:200',
      'pointer-events:none',
      'transition:opacity 0.2s ease'
    ].join(';');
    document.body.appendChild(toast);
  }
  toast.innerText = message;
  toast.style.opacity = '1';
  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => {
    toast.style.opacity = '0';
  }, 2000);
}

function isAnyModalOpen() {
  return ['auth-modal', 'upi-modal', 'seller-request-modal', 'profile-modal', 'orders-status-modal', 'profile-crop-modal', 'live-camera-modal'].some(id => {
    const el = document.getElementById(id);
    return el && !el.classList.contains('hidden');
  });
}

function setupTouchBackExitGuard() {
  if (!isTouchDevice()) return;
  if (!window.history || typeof window.history.pushState !== 'function') return;

  window.history.pushState({ ocfHomeGuard: true }, '', window.location.href);

  window.addEventListener('popstate', () => {
    if (allowBrowserExit) return;

    if (isAnyModalOpen()) {
      closeModals();
      window.history.pushState({ ocfHomeGuard: true }, '', window.location.href);
      return;
    }

    const now = Date.now();
    if (now - lastBackPressAt < 2000) {
      allowBrowserExit = true;
      window.history.back();
      return;
    }

    lastBackPressAt = now;
    showExitToast('Press back again to exit');
    window.history.pushState({ ocfHomeGuard: true }, '', window.location.href);
  });
}

async function parseJsonSafe(res) {
  const rawText = await res.text();
  if (!rawText) {
    return {
      ok: res.ok,
      status: res.status,
      data: {
        message: res.ok ? 'Success' : FRIENDLY_ERROR_MSG
      }
    };
  }
  try {
    return { ok: res.ok, status: res.status, data: JSON.parse(rawText) };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: {
        message: FRIENDLY_ERROR_MSG
      }
    };
  }
}

const TOP_SELLING_SEED = [
  // Top 20 Priority Products
  { _id: 'cat_top_1', name: 'Kurkure Masala Munch', price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.kurkure },
  { _id: 'cat_top_2', name: 'Kurkure Chilli Chatka', price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.kurkure },
  { _id: 'cat_top_3', name: 'Kurkure Naughty Tomato', price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.kurkure },
  { _id: 'cat_top_4', name: 'Thums Up', price: 40, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_5', name: 'Sprite', price: 40, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_6', name: 'Coca-Cola', price: 40, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_7', name: 'Fanta Orange', price: 40, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_8', name: 'Maaza', price: 25, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_9', name: 'Limca', price: 40, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_10', name: "Lay's India's Magic Masala", price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_11', name: "Lay's Cream & Onion", price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_12', name: "Lay's Spanish Tomato Tango", price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_13', name: 'Uncle Chipps Spicy Treat', price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_14', name: 'Bingo Mad Angles Achaari Masti', price: 20, category: 'Snacks', shopName: 'Night Canteen', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.nachos },
  { _id: 'cat_top_15', name: 'Bingo Tedhe Medhe', price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.kurkure },
  { _id: 'cat_top_16', name: 'Pringles Original', price: 110, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_17', name: 'Oreo Original', price: 30, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.biscuit },
  { _id: 'cat_top_18', name: 'Britannia Bourbon', price: 30, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.biscuit },
  { _id: 'cat_top_19', name: 'Good Day Butter', price: 25, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.cookie },
  { _id: 'cat_top_20', name: 'Britannia Jim Jam', price: 30, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.cookie },

  // Next 10 Chocolates (21–30)
  { _id: 'cat_top_21', name: 'Cadbury Dairy Milk', price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chocolate },
  { _id: 'cat_top_22', name: 'Cadbury 5 Star', price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chocolate },
  { _id: 'cat_top_23', name: 'Cadbury Perk', price: 10, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chocolate },
  { _id: 'cat_top_24', name: 'KitKat', price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chocolate },
  { _id: 'cat_top_25', name: 'Dairy Milk Silk', price: 80, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chocolate },
  { _id: 'cat_top_26', name: 'Cadbury Gems', price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chocolate },
  { _id: 'cat_top_27', name: 'Nestlé Munch', price: 10, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chocolate },
  { _id: 'cat_top_28', name: 'Cadbury Fuse', price: 25, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chocolate },
  { _id: 'cat_top_29', name: 'Snickers', price: 40, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chocolate },
  { _id: 'cat_top_30', name: 'Dairy Milk Crackle', price: 55, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chocolate },

  // Remaining previous Top 15 items (placed below priority 30)
  { _id: 'cat_top_31', name: "Lay's Classic Salted Chips (50g)", price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_32', name: 'Sting Energy Cold Drink (250ml)', price: 20, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_33', name: 'Iced Cold Coffee (300ml)', price: 60, category: 'Beverages', shopName: 'Campus Brews', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldCoffee },
  { _id: 'cat_top_34', name: 'Red Bull Cold Energy Can (250ml)', price: 125, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_35', name: 'Parle-G Gold Biscuits Pack', price: 20, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.cookie },
  { _id: 'cat_top_36', name: 'Sunfeast Dark Fantasy Choco Fills', price: 40, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.biscuit },
  { _id: 'cat_top_37', name: 'Hide & Seek Chocolate Chip Biscuits', price: 30, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.biscuit }
];

function buildFullCampusCatalog() {
  const catalog = [...TOP_SELLING_SEED];
  const templates = [
    { name: 'Kurkure Puffcorn Yummy Cheese', price: 20, category: 'Snacks', shop: 'Campus Mart', img: IMG_POOL.kurkure },
    { name: 'Doritos Nacho Cheese', price: 30, category: 'Snacks', shop: 'Night Canteen', img: IMG_POOL.nachos },
    { name: 'Monaco Salted Cracker Biscuits', price: 20, category: 'Biscuits', shop: 'Campus Mart', img: IMG_POOL.cookie },
    { name: 'Marie Gold Tea Biscuits', price: 20, category: 'Biscuits', shop: 'Campus Mart', img: IMG_POOL.cookie },
    { name: 'Little Hearts Sugar Glazed Biscuits', price: 20, category: 'Biscuits', shop: 'Campus Mart', img: IMG_POOL.cookie },
    { name: 'Haldiram Aloo Bhujia (150g)', price: 45, category: 'Snacks', shop: 'Campus Mart', img: IMG_POOL.kurkure },
    { name: 'Haldiram Moong Dal Namkeen', price: 35, category: 'Snacks', shop: 'Campus Mart', img: IMG_POOL.kurkure },
    { name: 'Peri Peri French Fries', price: 60, category: 'Snacks', shop: 'Night Canteen', img: IMG_POOL.fries },
    { name: 'Veg Steamed Momos (8 Pcs)', price: 70, category: 'Snacks', shop: 'Campus Momos Hub', img: IMG_POOL.momos },
    { name: 'Paneer Fried Momos (8 Pcs)', price: 85, category: 'Snacks', shop: 'Campus Momos Hub', img: IMG_POOL.momos },
    { name: 'Veg Grilled Cheese Sandwich', price: 65, category: 'Snacks', shop: 'Main Canteen', img: IMG_POOL.sandwich },
    { name: 'Aloo Tikki Burger', price: 55, category: 'Snacks', shop: 'Night Canteen', img: IMG_POOL.burger },
    { name: 'Oreo Chocolate Shake', price: 75, category: 'Beverages', shop: 'Campus Brews', img: IMG_POOL.shake },
    { name: 'KitKat Thick Shake', price: 80, category: 'Beverages', shop: 'Campus Brews', img: IMG_POOL.shake },
    { name: 'Fresh Lime Soda', price: 35, category: 'Beverages', shop: 'Campus Brews', img: IMG_POOL.soda },
    { name: 'Amul Kool Elaichi Milk', price: 25, category: 'Beverages', shop: 'Campus Mart', img: IMG_POOL.coldCoffee },
    { name: 'Hot Ginger Masala Chai', price: 20, category: 'Beverages', shop: 'Campus Brews', img: IMG_POOL.chai },
    { name: 'Paneer Bhurji Sandwich', price: 75, category: 'Meals', shop: 'Main Canteen', img: IMG_POOL.sandwich },
    { name: 'Crispy Paneer Burger', price: 80, category: 'Meals', shop: 'Night Canteen', img: IMG_POOL.burger },
    { name: 'Double Egg Roll', price: 75, category: 'Meals', shop: 'Campus Roll Corner', img: IMG_POOL.roll },
    { name: 'Paneer Tikka Roll', price: 85, category: 'Meals', shop: 'Campus Roll Corner', img: IMG_POOL.roll },
    { name: 'Chicken Tikka Roll', price: 95, category: 'Meals', shop: 'Campus Roll Corner', img: IMG_POOL.roll },
    { name: 'Veg Hakka Noodles', price: 80, category: 'Meals', shop: 'Wok & Bowl', img: IMG_POOL.maggiBowl },
    { name: 'Schezwan Fried Rice', price: 85, category: 'Meals', shop: 'Wok & Bowl', img: IMG_POOL.friedRice },
    { name: 'Paneer Butter Masala Bowl', price: 110, category: 'Meals', shop: 'Main Canteen', img: IMG_POOL.curryMeal },
    { name: 'Chole Bhature Plate', price: 75, category: 'Meals', shop: 'Main Canteen', img: IMG_POOL.samosa },
    { name: 'Masala Dosa with Sambar', price: 65, category: 'Meals', shop: 'South Express', img: IMG_POOL.dosa },
    { name: 'Idli Sambar (3 Pcs)', price: 45, category: 'Meals', shop: 'South Express', img: IMG_POOL.idli },
    { name: 'Margherita Cheese Pizza (7")', price: 115, category: 'Meals', shop: 'Campus Slice', img: IMG_POOL.pizza },
    { name: 'Farmhouse Veg Pizza (7")', price: 135, category: 'Meals', shop: 'Campus Slice', img: IMG_POOL.pizza },
    { name: 'Maggi 2-Minute Masala Noodles', price: 45, category: 'Meals', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Cheese Corn Maggi Bowl', price: 65, category: 'Meals', shop: 'Night Canteen', img: IMG_POOL.maggiBowl },
    { name: 'Double Masala Maggi', price: 50, category: 'Meals', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Egg Bhurji Maggi', price: 65, category: 'Meals', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Yippee Magic Masala Noodles', price: 45, category: 'Meals', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Bread Omelette (2 Eggs)', price: 45, category: 'Meals', shop: 'Night Canteen', img: IMG_POOL.omelette },
    { name: 'Hot Chocolate Brownie', price: 70, category: 'Snacks', shop: 'Campus Brews', img: IMG_POOL.brownie },
    { name: 'Garlic Breadsticks with Dip', price: 75, category: 'Snacks', shop: 'Campus Slice', img: IMG_POOL.fries }
  ];

  const packVariants = ['', ' (Family Pack)', ' (Combo)', ' (Special)'];
  let idx = 16;
  for (let v = 0; v < packVariants.length && catalog.length < 150; v++) {
    for (let t = 0; t < templates.length && catalog.length < 150; t++) {
      const base = templates[t];
      const suffix = packVariants[v];
      const extraPrice = v === 1 ? 20 : v === 2 ? 25 : v === 3 ? 10 : 0;
      const itemName = `${base.name}${suffix}`;
      const normCat = normalizeCategoryName(base.category);
      catalog.push({
        _id: `cat_item_${idx}`,
        name: itemName,
        price: base.price + extraPrice,
        category: normCat,
        shopName: base.shop,
        college: DEFAULT_COLLEGE,
        inStock: false,
        isTop: false,
        image: resolveProductImage(itemName, normCat, base.img)
      });
      idx++;
    }
  }
  return catalog;
}

function navigateAfterWelcome(targetUrl) {
  if (window.__ocfWelcomePromise && typeof window.__ocfWelcomePromise.then === 'function') {
    window.__ocfWelcomePromise.then(() => {
      window.location.replace(targetUrl);
    });
    return;
  }
  window.location.replace(targetUrl);
}

function redirectByRoleIfNeeded() {
  const params = new URLSearchParams(window.location.search);
  if (
    params.get('verifyEmail') === '1' ||
    params.has('verifyError') ||
    params.get('resetPassword') === '1' ||
    params.has('oauth')
  ) {
    return false;
  }
  const stayFromUrl = params.get('stay') === '1';
  const stayFromSession = sessionStorage.getItem('ocf_stay_storefront') === '1';

  if (stayFromUrl || stayFromSession) {
    sessionStorage.setItem('ocf_stay_storefront', '1');
    if (stayFromUrl && window.history && typeof window.history.replaceState === 'function') {
      window.history.replaceState({}, '', './index.html');
    }
    return false;
  }

  if (currentUser?.role === 'seller') {
    navigateAfterWelcome('./seller.html');
    return true;
  }
  if (currentUser?.role === 'admin') {
    navigateAfterWelcome('./admin.html');
    return true;
  }
  return false;
}

function openRoleDashboard(role) {
  sessionStorage.removeItem('ocf_stay_storefront');
  if (role === 'seller') {
    window.location.replace('./seller.html');
  } else if (role === 'admin') {
    window.location.replace('./admin.html');
  }
}

async function finishGoogleBackendLogin(googleUser) {
  if (!googleUser || !googleUser.appwriteJwt) {
    showQuotaOrAuthNotice('Google session token missing. Please try signing in again.', false);
    return false;
  }

  const res = await fetch(`${API_URL}/auth/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      name: googleUser.name,
      email: googleUser.email,
      appwriteUserId: googleUser.uid,
      firebaseUid: googleUser.uid,
      appwriteJwt: googleUser.appwriteJwt,
      role: 'customer',
      college: activeCollege
    })
  });

  const { ok, status, data } = await parseJsonSafe(res);
  if (!ok) {
    showQuotaOrAuthNotice(data?.message || FRIENDLY_ERROR_MSG, isQuotaLimitResponse(status, data?.message));
    return false;
  }

  clearSignupDraftFields();
  sessionStorage.removeItem('ocf_stay_storefront');
  localStorage.setItem('hb_user', JSON.stringify(data.user));
  if (data.token) localStorage.setItem('hb_token', data.token);
    currentUser = data.user;
    enforceLockedCollegeFromUser(currentUser);
    if (!getUserCollegeLockInfo(currentUser).locked && typeof currentUser?.college === 'string' && currentUser.college) {
      activeCollege = setSelectedCollege(currentUser.college);
    }
  closeModals();
  updateUIByRole();
  fetchFood();
  showQuotaOrAuthNotice(`Signed in as ${data.user.name}!`, false, true);
  if (currentUser?.role === 'seller') {
    window.location.replace('./seller.html');
  }
  return true;
}

async function completeOAuthLoginIfReturned(customParams = null) {
  const isCustom = customParams instanceof URLSearchParams;
  const params = isCustom ? customParams : new URLSearchParams(window.location.search);
  const oauthParam = params.get('oauth');
  if (oauthParam === 'failed' || oauthParam === 'app_failed') {
    if (!isCustom) window.history.replaceState({}, '', './index.html');
    showQuotaOrAuthNotice('Google sign-in was cancelled or failed. Please try again.', false);
    return;
  }

  try {
    const googleUser = await handleGoogleOAuthCallback(customParams);
    if (!googleUser) return;

    // Phone Chrome callback from native App -> deep-link straight back into OnCampusFood App!
    if (googleUser.handoffToApp && googleUser.userId && googleUser.secret) {
      const appQuery = `oauth=google_token&userId=${encodeURIComponent(googleUser.userId)}&secret=${encodeURIComponent(googleUser.secret)}`;
      const deepLink = `oncampusfood://oauth?${appQuery}`;
      if (!isCustom) window.history.replaceState({}, '', './index.html');

      showLinkActionStatusModal({
        title: 'Google Verified!',
        badgeText: 'Ready to Open App',
        message: 'Tap below to finish signing in inside the OnCampusFood App.',
        deepLinkUrl: deepLink,
        deepLinkLabel: 'Open OnCampusFood App',
        actionLabel: 'Continue on Website Instead',
        onAction: async () => {
          try {
            const webUser = await handleGoogleOAuthCallback(new URLSearchParams(appQuery));
            if (webUser?.email) await finishGoogleBackendLogin(webUser);
          } catch (e) {
            showQuotaOrAuthNotice(e?.message || FRIENDLY_ERROR_MSG, false);
          }
        }
      });

      // Attempt automatic handoff on mobile browser (button remains as reliable fallback)
      if (isMobileBrowser()) {
        setTimeout(() => {
          try { window.location.href = deepLink; } catch {}
        }, 250);
      }
      return;
    }

    if (!googleUser.email) return;
    if (!isCustom) window.history.replaceState({}, '', './index.html');
    await finishGoogleBackendLogin(googleUser);
  } catch (err) {
    if (!isCustom) window.history.replaceState({}, '', './index.html');
    showQuotaOrAuthNotice(err?.message || FRIENDLY_ERROR_MSG, false);
  }
}

async function handlePasswordRecoveryReturnIfAny() {
  const params = new URLSearchParams(window.location.search);
  const secret = params.get('secret');
  const emailFromUrl = String(params.get('email') || '').trim().toLowerCase();
  const isReset = params.get('resetPassword') === '1';
  if (!isReset || !secret) return;

  showNewPasswordModal(emailFromUrl);
}

async function handleEmailVerificationReturnIfAny(customParams = null) {
  const isCustom = customParams instanceof URLSearchParams;
  const initParams = isCustom ? customParams : new URLSearchParams(window.location.search);
  const verifyError = String(initParams.get('verifyError') || '').trim().toLowerCase();
  const returnedEmail = String(initParams.get('email') || '').trim().toLowerCase();

  if (verifyError) {
    if (!isCustom) window.history.replaceState({}, '', './index.html');
    openAuthModal('register', { preserveDraft: true, overrideEmail: returnedEmail });
    restoreSignupDraftFields(returnedEmail);

    const errMessages = {
      expired: 'This verification link expired (links stay valid for 60 minutes). Please click "Send Verification Link" to get a fresh one.',
      already_used: 'This verification link was already used once. If you already verified, return to signup and click Create Account (or Log In). Need a fresh link? Tap Resend Link.',
      invalid_link: 'This verification link is invalid. Please request a new verification link.',
      server: 'Temporary error while verifying your email. Please try again in a moment.'
    };
    const isUsedButMaybeVerified = verifyError === 'already_used' && returnedEmail;
    if (isUsedButMaybeVerified) {
      const okNow = await verifyEmailClickStatus(true).catch(() => false);
      if (okNow) {
        showQuotaOrAuthNotice('Email already verified! Click Create Account to finish signup.', false, true);
        return;
      }
    }
    resetSignupVerificationState();
    showQuotaOrAuthNotice(errMessages[verifyError] || errMessages.invalid_link, false);
    return;
  }

  if (initParams.get('verifyEmail') !== '1') return;

  const verifiedFlag = initParams.get('verified') === 'true';
  const returnedProof = String(initParams.get('proof') || '').trim();

  try {
    let verStatus = { emailVerified: false, email: returnedEmail, uid: '', appwriteJwt: '', verificationProof: returnedProof };

    if ((verifiedFlag || returnedProof) && returnedEmail) {
      try {
        const res = await fetch(`${API_URL}/auth/check-verification`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: returnedEmail, verificationProof: returnedProof })
        });
        const { ok, data } = await parseJsonSafe(res);
        if (ok && data?.emailVerified) {
          verStatus = {
            emailVerified: true,
            email: returnedEmail,
            uid: data.uid || '',
            appwriteJwt: '',
            verificationProof: data.verificationProof || returnedProof
          };
        }
      } catch {}
    }

    if (!verStatus.emailVerified) {
      try {
        const linkRes = await completeAppwriteEmailLinkFromUrl(customParams);
        if (linkRes?.emailVerified) {
          verStatus = {
            emailVerified: true,
            email: String(linkRes.email || returnedEmail || '').trim().toLowerCase(),
            uid: linkRes.uid || '',
            appwriteJwt: linkRes.appwriteJwt || '',
            verificationProof: returnedProof
          };
        }
      } catch {
        // Link may already be consumed; check current status below
      }
    }

    if (!verStatus.emailVerified) {
      const checked = await checkAppwriteEmailVerified(returnedEmail).catch(() => ({ emailVerified: false }));
      if (checked?.emailVerified) {
        verStatus = {
          emailVerified: true,
          email: String(checked.email || returnedEmail || '').trim().toLowerCase(),
          uid: checked.uid || '',
          appwriteJwt: checked.appwriteJwt || '',
          verificationProof: returnedProof
        };
      }
    }

    if (!verStatus.emailVerified && returnedEmail) {
      try {
        const res = await fetch(`${API_URL}/auth/check-verification`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: returnedEmail, verificationProof: returnedProof })
        });
        const { ok, data } = await parseJsonSafe(res);
        if (ok && data?.emailVerified) {
          verStatus = {
            emailVerified: true,
            email: returnedEmail,
            uid: data.uid || '',
            appwriteJwt: '',
            verificationProof: data.verificationProof || returnedProof
          };
        }
      } catch {}
    }

    // Sync phone-verified Appwrite session to backend so laptop "Check Status" detects it immediately
    if (verStatus.emailVerified && verStatus.email && verStatus.appwriteJwt) {
      try {
        await fetch(`${API_URL}/auth/confirm-appwrite-email-verified`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: verStatus.email,
            appwriteJwt: verStatus.appwriteJwt
          })
        });
      } catch {}
    }

    if (!isCustom) window.history.replaceState({}, '', './index.html');

    let draftEmail = returnedEmail;
    try {
      const rawDraft = localStorage.getItem(SIGNUP_DRAFT_KEY);
      if (rawDraft) {
        const parsedDraft = JSON.parse(rawDraft);
        if (!draftEmail && parsedDraft?.email) {
          draftEmail = String(parsedDraft.email).trim().toLowerCase();
        }
      }
    } catch {}

    const finalEmail = verStatus.email || draftEmail;

    if (verStatus.emailVerified === true) {
      try {
        localStorage.setItem(
          VERIFIED_EMAIL_BROADCAST_KEY,
          JSON.stringify({
            uid: verStatus.uid || '',
            email: finalEmail,
            proof: verStatus.verificationProof || '',
            at: Date.now()
          })
        );
      } catch {}

      openAuthModal('register', { preserveDraft: true, overrideEmail: finalEmail });
      restoreSignupDraftFields(finalEmail);
      setSignupVerifiedConfirmed(verStatus.uid, finalEmail, verStatus.verificationProof || '');

      const appVerifyDeepLink = isMobileBrowser()
        ? `oncampusfood://auth-verified?verifyEmail=1&email=${encodeURIComponent(finalEmail)}&verified=true${verStatus.verificationProof ? `&proof=${encodeURIComponent(verStatus.verificationProof)}` : ''}`
        : '';

      showLinkActionStatusModal({
        title: 'Email Verified!',
        badgeText: 'Verification Confirmed',
        message: appVerifyDeepLink
          ? 'Email verified! Tap below to jump back into the OnCampusFood App and click Create Account.'
          : 'Email verified! Go back to your signup page and click on Create Account.',
        deepLinkUrl: appVerifyDeepLink,
        deepLinkLabel: 'Open OnCampusFood App',
        actionLabel: appVerifyDeepLink ? 'Continue on Website' : 'Back to Create Account',
        onAction: () => {
          openAuthModal('register', { preserveDraft: true, overrideEmail: finalEmail });
          restoreSignupDraftFields(finalEmail);
          setSignupVerifiedConfirmed(verStatus.uid, finalEmail, verStatus.verificationProof || '');
        }
      });
    } else {
      openAuthModal('register', { preserveDraft: true, overrideEmail: finalEmail });
      restoreSignupDraftFields(finalEmail);
      resetSignupVerificationState();
      showQuotaOrAuthNotice('Verification link is invalid or already used. Please request a new link.', false);
    }
  } catch (err) {
    if (!isCustom) window.history.replaceState({}, '', './index.html');
    openAuthModal('register', { preserveDraft: true, overrideEmail: returnedEmail });
    restoreSignupDraftFields(returnedEmail);
    resetSignupVerificationState();
    showQuotaOrAuthNotice(err?.message || FRIENDLY_ERROR_MSG, false);
  }
}

async function validateSessionOnLoad() {
  const token = localStorage.getItem('hb_token');
  if (!token) {
    if (currentUser) {
      currentUser = null;
      try { localStorage.removeItem('hb_user'); } catch {}
      updateUIByRole();
    }
    return;
  }
  try {
    const res = await fetch(`${API_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.status === 401) {
      currentUser = null;
      try {
        localStorage.removeItem('hb_user');
        localStorage.removeItem('hb_token');
      } catch {}
      updateUIByRole();
      return;
    }
    const { ok, data } = await parseJsonSafe(res);
    if (ok && data?.user) {
      currentUser = data.user;
      enforceLockedCollegeFromUser(currentUser);
      try { localStorage.setItem('hb_user', JSON.stringify(currentUser)); } catch {}
      updateUIByRole();
    }
  } catch {
    // Keep cached session during transient network errors
  }
}

async function checkPendingSignupVerificationOnResume() {
  if (currentUser) return;
  const draft = getPendingSignupDraft();
  if (!draft?.awaitingVerification || !draft?.email) return;
  if ((Date.now() - Number(draft.updatedAt || 0)) >= 60 * 60 * 1000) return;

  const email = String(draft.email).trim().toLowerCase();
  if (!email.includes('@')) return;

  try {
    const res = await fetch(`${API_URL}/auth/check-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const { ok, data } = await parseJsonSafe(res);
    if (ok && data?.emailVerified === true) {
      openAuthModal('register', { preserveDraft: true, overrideEmail: email });
      restoreSignupDraftFields(email);
      setSignupVerifiedConfirmed(data.uid || '', email, data.verificationProof || '');
      showQuotaOrAuthNotice('Email verified! Tap Create Account to finish signup.', false, true);
    }
  } catch {}
}

async function handleNativeDeepLink(rawQuery) {
  try {
    const params = new URLSearchParams(String(rawQuery || '').replace(/^\?/, ''));
    if (params.has('oauth')) {
      await completeOAuthLoginIfReturned(params);
      return;
    }
    if (params.get('verifyEmail') === '1' || params.has('verifyError')) {
      await handleEmailVerificationReturnIfAny(params);
      return;
    }
  } catch (err) {
    showQuotaOrAuthNotice(err?.message || FRIENDLY_ERROR_MSG, false);
  }
}

function isApkDownloadLive(nowMs = Date.now()) {
  if (IS_APK_DOWNLOAD_PLACEHOLDER) return false;
  if (Number.isFinite(APK_PUBLIC_AT_MS) && nowMs < APK_PUBLIC_AT_MS) return false;
  return true;
}

function setupWebDownloadAppLinks() {
  const els = document.querySelectorAll('[data-download-app-link], .web-only-download-app');
  if (isNativeApp()) {
    els.forEach((el) => {
      el.classList.add('hidden');
      if (typeof el.remove === 'function') el.remove();
    });
    return;
  }
  const safeUrl = (() => {
    try {
      const parsed = new URL(APK_DOWNLOAD_URL);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
    } catch {
      return '';
    }
  })();

  const liveNow = Boolean(safeUrl) && isApkDownloadLive();

  document.querySelectorAll('[data-download-app-link]').forEach((linkEl) => {
    if (liveNow) {
      linkEl.setAttribute('href', safeUrl);
      linkEl.setAttribute('target', '_blank');
      linkEl.setAttribute('rel', 'noopener noreferrer');
      linkEl.setAttribute('aria-disabled', 'false');
    } else {
      linkEl.setAttribute('href', '#');
      linkEl.removeAttribute('target');
      linkEl.setAttribute('aria-disabled', 'true');
    }
    const tagEl = linkEl.querySelector('.hero-download-app-tag');
    if (tagEl) {
      tagEl.innerText = liveNow ? 'Android APK' : 'Live 5 Jan';
    }
    if (!linkEl._downloadAppBound) {
      linkEl._downloadAppBound = true;
      linkEl.addEventListener('click', (e) => {
        if (!safeUrl || !isApkDownloadLive()) {
          e.preventDefault();
          const msg = IS_APK_DOWNLOAD_PLACEHOLDER
            ? 'Android APK download link will be added soon! Check back shortly.'
            : 'Android App is launching on 5 Jan 2027! Download will activate automatically then.';
          showQuotaOrAuthNotice(msg, false, true);
        }
      });
    }
  });
}

async function initApp() {
  setupWebDownloadAppLinks();
  const lockedAtBoot = enforceLockedCollegeFromUser(currentUser);
  if (!lockedAtBoot && activeCollege && !isCollegeLive(activeCollege)) {
    activeCollege = setSelectedCollege('');
  }
  if (redirectByRoleIfNeeded()) return;
  decorateRequiredFieldStars();
  bindSignupDraftAutoSave();
  syncCollegeDropdownUI();
  setupTouchBackExitGuard();
  syncSellerCategorySelect();
  updateUIByRole();
  showCookieConsentPopupIfNeeded();
  checkForAppUpdateIfNative();
  fetchFood();

  await completeOAuthLoginIfReturned();
  await handlePasswordRecoveryReturnIfAny();
  await handleEmailVerificationReturnIfAny();
  await validateSessionOnLoad();
  await checkPendingSignupVerificationOnResume();

  const categorySelect = document.getElementById('product-category') || document.getElementById('food-category');
  if (categorySelect) {
    categorySelect.addEventListener('change', syncSellerPhotoRequirement);
  }

  const photoInput = document.getElementById('dish-photo-input') || document.getElementById('product-photo-input');
  if (photoInput) {
    photoInput.addEventListener('change', onSellerPhotoInputChange);
  }

  const emailEl = document.getElementById('auth-email');
  if (emailEl) {
    emailEl.addEventListener('input', () => {
      if (authMode === 'register') {
        syncSignupDetectedCollegeUI();
        if (isSignupEmailVerified) {
          const currentTyped = emailEl.value.trim().toLowerCase();
          if (currentTyped !== verifiedSignupEmail) {
            resetSignupVerificationState();
          }
        }
        syncVerifySendButtonCooldown();
      }
    });
  }

  window.addEventListener('storage', (e) => {
    if (e.key === VERIFIED_EMAIL_BROADCAST_KEY && e.newValue && authMode === 'register') {
      try {
        const parsed = JSON.parse(e.newValue);
        const typedEmail = (document.getElementById('auth-email')?.value || '').trim().toLowerCase();
        if (parsed?.email && (!typedEmail || typedEmail === parsed.email)) {
          const emailInput = document.getElementById('auth-email');
          if (emailInput && !typedEmail) emailInput.value = parsed.email;
          setSignupVerifiedConfirmed(parsed.uid || '', parsed.email, parsed.proof || '');
        }
      } catch {}
    }
  });

  const resumeVerifyCheck = () => {
    const authOpen = !document.getElementById('auth-modal')?.classList.contains('hidden');
    if (authOpen && authMode === 'register' && !isSignupEmailVerified) {
      verifyEmailClickStatus(true);
    } else if (!currentUser && isAwaitingSignupVerification()) {
      checkPendingSignupVerificationOnResume();
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      fetchFood();
      resumeVerifyCheck();
    }
  });

  window.addEventListener('focus', resumeVerifyCheck);
  window.addEventListener('pageshow', resumeVerifyCheck);

  let lastLiveIdsSignature = '';
  setInterval(() => {
    updateLiveCancelCountdowns();
    if (!latestOrdersCache.length) return;
    const liveSig = latestOrdersCache
      .filter(isOrderCurrentlyLive)
      .map(o => `${getOrderId(o)}:${o.orderStatus}`)
      .join('|');
    if (liveSig !== lastLiveIdsSignature) {
      lastLiveIdsSignature = liveSig;
      renderCustomerOrders(latestOrdersCache);
    }
  }, 1000);

  setInterval(() => {
    if (document.hidden) return;
    fetchFood();
    if (currentUser && (currentUser.role === 'customer' || currentUser.role === 'seller')) {
      loadOrders();
    }
  }, ORDERS_POLL_MS);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

function toggleProfileMenu(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById('profile-dropdown-menu');
  if (!menu) return;
  const isHidden = menu.classList.contains('hidden');
  closeAllProfileMenus();
  if (isHidden) {
    menu.classList.remove('hidden');
  }
}

function closeAllProfileMenus() {
  document.querySelectorAll('.profile-dropdown-menu').forEach(menu => {
    menu.classList.add('hidden');
  });
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('.profile-menu-wrap')) {
    closeAllProfileMenus();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeAllProfileMenus();
  }
});

function renderProfileChipHtml() {
  const userTitle = escapeHtml(currentUser?.name || currentUser?.email || 'Account');
  const safeAvatarUrl = sanitizeMediaUrl(currentUser?.profilePhoto || '', '');
  const avatarInner = safeAvatarUrl
    ? `<img src="${escapeHtml(safeAvatarUrl)}" alt="${userTitle}" style="width:22px; height:22px; border-radius:50%; object-fit:cover;" />`
    : `<svg class="profile-svg-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M20 21a8 8 0 0 0-16 0"></path>
          <circle cx="12" cy="7" r="4"></circle>
        </svg>`;
  return `
    <div class="profile-menu-wrap">
      <button
        type="button"
        class="btn-outline nav-btn profile-icon-btn"
        aria-label="Profile Menu"
        aria-expanded="false"
        title="${userTitle}"
        onclick="toggleProfileMenu(event)"
      >
        ${avatarInner}
      </button>
      <div id="profile-dropdown-menu" class="profile-dropdown-menu hidden" role="menu">
        <button type="button" class="profile-menu-item" role="menuitem" onclick="closeAllProfileMenus(); openProfileModal();">
          My Profile
        </button>
        <button type="button" class="profile-menu-item" role="menuitem" onclick="closeAllProfileMenus(); openOrdersStatusView();">
          My Orders
        </button>
        <button type="button" class="profile-menu-item danger" role="menuitem" onclick="closeAllProfileMenus(); logout();">
          Logout
        </button>
      </div>
    </div>
  `;
}

function renderCustomerNotifBellHtml() {
  return `
    <div class="cust-notif-wrap" id="customer-notif-wrap">
      <button type="button" class="btn-outline cust-notif-btn" aria-label="Campus Notifications" title="Campus Notifications" onclick="toggleCustomerNotifMenu(event)">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
        </svg>
      </button>
      <span id="customer-notif-badge" class="cust-notif-badge hidden">0</span>
      <div id="customer-notif-dropdown" class="cust-notif-dropdown hidden">
        <div class="cust-notif-header">
          <strong style="font-size:0.86rem;">Campus Updates</strong>
          <div style="display:flex;align-items:center;gap:10px;">
            <button type="button" style="border:none;background:none;color:#ea580c;font-size:0.75rem;font-weight:700;cursor:pointer;" onclick="markAllCustomerNotifsRead()">Mark read</button>
            <button type="button" style="border:none;background:none;color:#dc2626;font-size:0.75rem;font-weight:700;cursor:pointer;" onclick="clearAllCustomerNotifs()">Clear</button>
            <button type="button" aria-label="Close Notifications" title="Close" style="border:none;background:none;color:#57534e;font-size:0.9rem;font-weight:700;cursor:pointer;padding:0 2px;line-height:1;" onclick="closeCustomerNotifMenu()">✕</button>
          </div>
        </div>
        <div id="customer-notif-list" class="cust-notif-list">
          <div class="muted" style="font-size:0.8rem;text-align:center;padding:12px 0;">No new products in your campus yet.</div>
        </div>
      </div>
    </div>
  `;
}

function updateUIByRole() {
  if (redirectByRoleIfNeeded()) return;

  const nav = document.getElementById('nav-actions');
  const custView = document.getElementById('customer-view');
  const mobileBar = document.getElementById('mobile-cart-bar');

  if (mobileBar) mobileBar.classList.add('hidden');

  const collegePickerHtml = `
      <div class="nav-college-wrap" id="college-picker-wrap">
        <button type="button" id="college-picker-btn" class="btn-outline nav-btn nav-college-select nav-college-trigger" aria-haspopup="listbox" aria-expanded="false" onclick="toggleCollegePicker(event)">
          <span id="college-picker-label">Select College</span>
          <span class="nav-college-caret" aria-hidden="true">&#9662;</span>
        </button>
        <select id="college-selector" class="hidden" aria-hidden="true" tabindex="-1" onchange="handleCollegeChange(this.value)"></select>
        <div id="college-picker-panel" class="nav-college-panel hidden" role="dialog" aria-label="Search and select college">
          <div class="nav-college-search-box">
            <input id="college-search-input" type="search" class="nav-college-search-inner" placeholder="Search 100 colleges or @domain..." aria-label="Search colleges" autocomplete="off" oninput="renderCollegePickerList(this.value)" />
          </div>
          <div id="college-picker-list" class="nav-college-list" role="listbox"></div>
        </div>
      </div>
  `;

  if (!currentUser) {
    nav.innerHTML = `
      ${collegePickerHtml}
      ${renderCustomerNotifBellHtml()}
      <div class="nav-action-group">
        <button type="button" class="btn-outline nav-btn" onclick="openAuthModal('login')">Login</button>
        <button type="button" class="btn-primary nav-btn" onclick="openAuthModal('register')">Sign up</button>
      </div>
    `;
    syncCollegeDropdownUI();
    renderCollegeApprovalBanner();
    if (typeof window.renderCustomerNotifs === 'function') window.renderCustomerNotifs();
    custView.classList.remove('hidden');
    document.getElementById('customer-orders-section').classList.add('hidden');
    updateMobileBar();
    return;
  }

  let roleExtraBtn = '';
  if (currentUser.role === 'customer') {
    roleExtraBtn = `<button type="button" class="btn-outline nav-btn" onclick="openSellerRequestModal()">Become a Seller</button>`;
  } else if (currentUser.role === 'seller') {
    roleExtraBtn = `<button type="button" class="btn-outline nav-btn" onclick="openRoleDashboard('seller')">Seller Panel</button>`;
  } else if (currentUser.role === 'admin') {
    roleExtraBtn = `<button type="button" class="btn-outline nav-btn" onclick="openRoleDashboard('admin')">Admin Panel</button>`;
  }

  nav.innerHTML = `
    ${collegePickerHtml}
    ${renderCustomerNotifBellHtml()}
    <div class="nav-action-group">
      ${roleExtraBtn}
      ${renderProfileChipHtml()}
    </div>
  `;
  syncCollegeDropdownUI();
  renderCollegeApprovalBanner();
  if (typeof window.renderCustomerNotifs === 'function') window.renderCustomerNotifs();

  custView.classList.remove('hidden');
  document.getElementById('delivery-address').value = `${currentUser.hostelTower || ''} ${currentUser.roomNumber || ''}`.trim();
  syncDeliveryPhoneFromProfile(false);
  if (currentUser.role === 'customer' || currentUser.role === 'seller') {
    document.getElementById('customer-orders-section').classList.remove('hidden');
    const cachedRecent = getStoredRecentLiveOrders(getUserId(currentUser));
    if (cachedRecent.length) {
      latestOrdersCache = cachedRecent;
      renderCustomerOrders(cachedRecent);
    }
    loadOrders();
  } else {
    document.getElementById('customer-orders-section').classList.add('hidden');
  }
  updateMobileBar();
}

function openSellerRequestModal() {
  if (!currentUser) return openAuthModal('login');
  if (isUnapprovedGmailUser(currentUser)) {
    return showQuotaOrAuthNotice(COLLEGE_APPROVAL_SHORT_MSG, false, true);
  }
  if (isSellerRequestPendingForUser(currentUser)) {
    return showQuotaOrAuthNotice(
      'Seller approval pending: Admin has not accepted your request yet. You can continue using OnCampusFood as a customer.',
      false,
      true
    );
  }
  decorateRequiredFieldStars();
  syncAuthFieldStarVisibility();
  clearSellerApplyPhoto();
  document.getElementById('req-shop-name').value = currentUser.shopName || '';
  document.getElementById('req-seller-phone').value = getProfilePhoneNumber(currentUser);
  document.getElementById('seller-request-modal').classList.remove('hidden');
}

async function submitBecomeSeller(e) {
  e.preventDefault();
  if (!currentUser) return;

  const shopName = document.getElementById('req-shop-name').value.trim();
  const phone = normalizeIndianPhone(document.getElementById('req-seller-phone').value.trim());
  if (!shopName) return showQuotaOrAuthNotice('Please enter your shop or kitchen name.', false);
  if (!phone) {
    return showQuotaOrAuthNotice('Please enter a valid 10-digit mobile number.', false);
  }

  const sellerLockInfo = getUserCollegeLockInfo(currentUser);
  const allowedSellerColleges = sellerLockInfo.allowedColleges;
  if (!allowedSellerColleges.length) {
    return showQuotaOrAuthNotice(COLLEGE_APPROVAL_SHORT_MSG, false, true);
  }
  const detectedSellerCollege = sellerLockInfo.locked && sellerLockInfo.college ? sellerLockInfo.college : '';
  const matchedSellerCollege = detectedSellerCollege || allowedSellerColleges.find(
    c => c.toLowerCase() === String(activeCollege || currentUser?.college || '').trim().toLowerCase()
  );
  if (!matchedSellerCollege) {
    return showQuotaOrAuthNotice(
      `Please select your official college matching your email ID (${allowedSellerColleges.join(' or ')}).`,
      false
    );
  }

  const btn = document.getElementById('req-seller-submit');
  btn.disabled = true;
  btn.innerText = 'Submitting...';

  try {
    const uid = getUserId(currentUser);
    const reqPayload = {
      shopName,
      phone,
      college: matchedSellerCollege
    };
    if (sellerApplyPhotoDataUrl) {
      const uploadedSellerPhoto = await uploadProfilePhotoToAppwriteBucket(sellerApplyPhotoDataUrl, uid || 'seller');
      if (uploadedSellerPhoto) reqPayload.verificationPhoto = uploadedSellerPhoto;
    }
    const res = await fetch(`${API_URL}/auth/request-seller/${encodeURIComponent(uid)}`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify(reqPayload)
    });
    const { ok, status, data } = await parseJsonSafe(res);
    if (!ok) {
      return showQuotaOrAuthNotice(data?.message || FRIENDLY_ERROR_MSG, isQuotaLimitResponse(status, data?.message));
    }

    markSellerRequestPendingForUser(currentUser, shopName, phone);
    closeModals();
    updateUIByRole();
    showQuotaOrAuthNotice(
      'Seller request submitted! Approval pending—you can continue as a customer until admin accepts.',
      false,
      true
    );
  } catch (err) {
    showQuotaOrAuthNotice(err?.message || FRIENDLY_ERROR_MSG, false);
  } finally {
    btn.disabled = false;
    btn.innerText = 'Submit Seller Request';
  }
}

function scrollToCart() {
  const cartEl = document.getElementById('cart-section');
  if (cartEl) cartEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateMobileBar() {
  const bar = document.getElementById('mobile-cart-bar');
  if (!bar) return;
  const totalQty = cart.reduce((sum, item) => sum + item.quantity, 0);
  const isCustomerPage = !currentUser || currentUser.role === 'customer' || currentUser.role === 'seller';

  if (totalQty > 0 && isCustomerPage) {
    document.getElementById('mobile-bar-count').innerText = `${totalQty} ${totalQty === 1 ? 'item' : 'items'}`;
    document.getElementById('mobile-bar-total').innerText = `₹${pendingTotal}`;
    bar.classList.remove('hidden');
  } else {
    bar.classList.add('hidden');
  }
}

function stopVerifyCooldownTimer() {
  if (verifyCooldownTimer) {
    clearInterval(verifyCooldownTimer);
    verifyCooldownTimer = null;
  }
}

function readVerifyCooldownMap() {
  const now = Date.now();
  try {
    const raw = JSON.parse(localStorage.getItem(VERIFY_COOLDOWN_STORAGE_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return {};
    const pruned = {};
    for (const [k, v] of Object.entries(raw)) {
      const ts = Number(v);
      if (k && Number.isFinite(ts) && ts > now) pruned[k] = ts;
    }
    return pruned;
  } catch {
    return {};
  }
}

function getVerifyCooldownRemainingSec(email = '') {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return 0;
  const map = readVerifyCooldownMap();
  const until = Number(map[clean] || 0);
  if (!until || until <= Date.now()) return 0;
  return Math.max(1, Math.ceil((until - Date.now()) / 1000));
}

function setVerifyCooldownUntil(email, seconds = VERIFY_RESEND_COOLDOWN_SEC) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return;
  const safeSec = Math.max(1, Math.ceil(Number(seconds) || VERIFY_RESEND_COOLDOWN_SEC));
  const map = readVerifyCooldownMap();
  map[clean] = Date.now() + safeSec * 1000;
  try { localStorage.setItem(VERIFY_COOLDOWN_STORAGE_KEY, JSON.stringify(map)); } catch {}
}

function hasPreviouslySentVerifyLink(email = '') {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  try {
    const raw = localStorage.getItem(VERIFY_COOLDOWN_STORAGE_KEY);
    if (!raw) return false;
    const map = JSON.parse(raw);
    if (map && typeof map === 'object' && Object.prototype.hasOwnProperty.call(map, clean)) {
      return true;
    }
  } catch {}
  try {
    const draft = JSON.parse(localStorage.getItem(SIGNUP_DRAFT_KEY) || 'null');
    if (draft?.awaitingVerification && String(draft?.email || '').trim().toLowerCase() === clean) {
      return true;
    }
  } catch {}
  return false;
}

function syncVerifySendButtonCooldown() {
  const btn = document.getElementById('send-otp-btn');
  if (!btn) return 0;
  if (authMode !== 'register') {
    stopVerifyCooldownTimer();
    return 0;
  }
  const email = String(document.getElementById('auth-email')?.value || '').trim().toLowerCase();
  if (isSignupEmailVerified && email && email === verifiedSignupEmail) {
    stopVerifyCooldownTimer();
    btn.disabled = true;
    btn.innerText = 'Verified ✓';
    return 0;
  }
  const remaining = getVerifyCooldownRemainingSec(email);
  if (remaining > 0) {
    btn.disabled = true;
    btn.innerText = `Resend in ${remaining}s`;
    if (!verifyCooldownTimer) {
      verifyCooldownTimer = setInterval(() => {
        const left = syncVerifySendButtonCooldown();
        if (left <= 0) stopVerifyCooldownTimer();
      }, 1000);
    }
    return remaining;
  }
  stopVerifyCooldownTimer();
  btn.disabled = false;
  btn.innerText = hasPreviouslySentVerifyLink(email) ? 'Resend Link' : 'Send Verification Link';
  return 0;
}

function startVerifyResendCooldown(email, seconds = VERIFY_RESEND_COOLDOWN_SEC) {
  setVerifyCooldownUntil(email, seconds);
  stopVerifyCooldownTimer();
  syncVerifySendButtonCooldown();
}

function stopVerifyPolling() {
  if (verifyPollTimer) {
    clearInterval(verifyPollTimer);
    verifyPollTimer = null;
  }
}

function startVerifyPolling() {
  stopVerifyPolling();
  const startedAt = Date.now();
  verifyPollTimer = setInterval(() => {
    if (authMode !== 'register' || isSignupEmailVerified || (Date.now() - startedAt) > 20 * 60 * 1000) {
      stopVerifyPolling();
      return;
    }
    verifyEmailClickStatus(true);
  }, 2500);
}

function resetSignupVerificationState() {
  isSignupEmailVerified = false;
  verifiedSignupUid = '';
  verifiedSignupEmail = '';
  verifiedSignupProof = '';

  const submitBtn = document.getElementById('auth-submit-btn');
  const badge = document.getElementById('verify-status-badge');
  if (authMode === 'register' && submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerText = 'Verify Email First to Create Account';
  }
  if (badge) {
    badge.className = 'verify-badge';
    badge.innerText = 'Status: Not Verified — Click "Send Verification Link", then click the link in your email.';
  }
  syncVerifySendButtonCooldown();
}

function setSignupVerifiedConfirmed(uid, email, proof = '') {
  isSignupEmailVerified = true;
  verifiedSignupUid = uid || '';
  verifiedSignupEmail = String(email || '').trim().toLowerCase();
  if (proof) verifiedSignupProof = String(proof).trim();
  saveSignupDraftFields({ awaitingVerification: false });
  stopVerifyPolling();

  const submitBtn = document.getElementById('auth-submit-btn');
  const badge = document.getElementById('verify-status-badge');
  const hint = document.getElementById('otp-hint');

  if (badge) {
    badge.className = 'verify-badge verified';
    badge.innerText = `✓ Verified (${verifiedSignupEmail}) — Click Create Account below.`;
  }
  if (hint) {
    hint.innerText = 'Email verified! Go ahead and click Create Account.';
    hint.style.color = 'var(--forest)';
  }
  if (authMode === 'register' && submitBtn) {
    submitBtn.disabled = false;
    submitBtn.innerText = 'Create Account';
  }
  syncVerifySendButtonCooldown();
}

function syncSignupDetectedCollegeUI() {
  const regFields = document.getElementById('register-fields');
  const emailEl = document.getElementById('auth-email');
  if (!regFields || !emailEl) return;

  let box = document.getElementById('auth-detected-college-box');
  if (authMode !== 'register') {
    if (box) box.classList.add('hidden');
    return;
  }

  const typedEmail = String(emailEl.value || '').trim().toLowerCase();
  const matches = typedEmail.includes('@') ? getMatchingCollegesForEmail(typedEmail) : [];
  const isGmail = typedEmail.includes('@') && !matches.length && isGmailEmail(typedEmail);
  const isUnsupportedDomain = typedEmail.includes('@') && typedEmail.split('@')[1]?.includes('.') && !matches.length && !isGmail;
  if (!matches.length && !isGmail && !isUnsupportedDomain) {
    if (box) box.classList.add('hidden');
    return;
  }

  if (!box) {
    box = document.createElement('div');
    box.id = 'auth-detected-college-box';
    box.className = 'auth-detected-college-box';
    const otpSection = document.getElementById('otp-section');
    if (otpSection && otpSection.parentNode) {
      otpSection.parentNode.insertBefore(box, otpSection);
    } else {
      regFields.appendChild(box);
    }
  }

  if (isUnsupportedDomain) {
    box.innerHTML = `<span class="auth-detected-college-lock" aria-hidden="true">⚠</span><div class="auth-detected-college-copy"><strong>Email not supported</strong><small>${escapeHtml(ONLY_COLLEGE_OR_GMAIL_MSG)}</small></div>`;
    box.classList.remove('hidden');
    return;
  }

  if (isGmail) {
    const prevSel = document.getElementById('auth-detected-college-select');
    const prevVal = prevSel ? String(prevSel.value || '').trim() : String(activeCollege || '').trim();
    const chosen = COLLEGES.find(c => c.toLowerCase() === prevVal.toLowerCase()) || '';
    box.innerHTML = `<span class="auth-detected-college-lock" aria-hidden="true">⏳</span><div class="auth-detected-college-copy"><small>Gmail ID: Select your college (admin proof approval required to shop &amp; sell):</small><select id="auth-detected-college-select" class="auth-detected-college-select"><option value="">Select College (Optional now)</option>${COLLEGES.map(c => `<option value="${escapeHtml(c)}"${c === chosen ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('')}</select></div>`;
    box.classList.remove('hidden');
    return;
  }

  if (matches.length === 1) {
    const colName = matches[0];
    box.innerHTML = `<span class="auth-detected-college-lock" aria-hidden="true">🔒</span><div class="auth-detected-college-copy"><strong>${escapeHtml(colName)}</strong><small>Auto-detected from your college email &amp; locked</small></div>`;
    box.classList.remove('hidden');
  } else {
    const prevSel = document.getElementById('auth-detected-college-select');
    const prevVal = prevSel ? String(prevSel.value || '').trim() : String(activeCollege || '').trim();
    const chosen = matches.find(c => c.toLowerCase() === prevVal.toLowerCase()) || matches[0];
    box.innerHTML = `<span class="auth-detected-college-lock" aria-hidden="true">🏫</span><div class="auth-detected-college-copy"><small>Select campus matching your email domain:</small><select id="auth-detected-college-select" class="auth-detected-college-select">${matches.map(c => `<option value="${escapeHtml(c)}"${c === chosen ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('')}</select></div>`;
    box.classList.remove('hidden');
  }
}

function getSignupResolvedCollege(email, role) {
  const matches = getMatchingCollegesForEmail(email);
  if (matches.length === 1) {
    return { ok: true, college: matches[0], locked: true, matches };
  }
  if (matches.length > 1) {
    const selVal = String(document.getElementById('auth-detected-college-select')?.value || '').trim();
    const candidate = selVal || String(activeCollege || '').trim();
    const matched = matches.find(c => c.toLowerCase() === candidate.toLowerCase());
    if (!matched) {
      return { ok: false, message: `Please select your campus matching your email ID (${matches.join(' or ')}).`, matches };
    }
    return { ok: true, college: matched, locked: false, matches };
  }
  if (!isAllowedEmailDomain(email)) {
    return {
      ok: false,
      message: ONLY_COLLEGE_OR_GMAIL_MSG,
      matches
    };
  }
  if (isGmailEmail(email)) {
    if (role === 'seller') {
      return {
        ok: false,
        message: COLLEGE_APPROVAL_SHORT_MSG,
        matches
      };
    }
    const selVal = String(document.getElementById('auth-detected-college-select')?.value || '').trim();
    return { ok: true, college: selVal || String(activeCollege || '').trim(), locked: false, isGmail: true, matches };
  }
  if (role === 'seller') {
    return {
      ok: false,
      message: COLLEGE_APPROVAL_SHORT_MSG,
      matches
    };
  }
  if (activeCollege && !isEmailAllowedForCollege(email, activeCollege)) {
    const hint = getCollegeEmailHint(activeCollege);
    return {
      ok: false,
      message: `For ${activeCollege}, please use your official college email (${hint}).`,
      matches
    };
  }
  return { ok: true, college: String(activeCollege || '').trim(), locked: false, matches };
}

function openAuthModal(mode, opts = {}) {
  const prevMode = authMode;
  if (prevMode === 'register' && mode !== 'register') {
    saveSignupDraftFields();
  }

  authMode = mode;
  stopVerifyPolling();
  decorateRequiredFieldStars();
  bindSignupDraftAutoSave();
  document.getElementById('auth-modal').classList.remove('hidden');

  const inlineNotice = document.getElementById('auth-inline-notice');
  if (inlineNotice) inlineNotice.remove();

  const isLogin = mode === 'login';
  const isRegister = mode === 'register';
  const isForgot = mode === 'forgot';

  const passInput = document.getElementById('auth-password');
  const passWrap = passInput?.parentNode?.classList?.contains('auth-req-input-wrap') ? passInput.parentNode : passInput;
  const submitBtn = document.getElementById('auth-submit-btn');
  const googleWrap = document.getElementById('google-auth-wrap');
  const termsWrap = document.getElementById('terms-agree-wrap');
  const policyNote = document.getElementById('auth-footer-policy-note');

  const authTabs = document.getElementById('auth-tabs');
  const tabLogin = document.getElementById('auth-tab-login');
  const tabRegister = document.getElementById('auth-tab-register');
  if (authTabs) authTabs.classList.toggle('hidden', isForgot);
  if (tabLogin) {
    tabLogin.classList.toggle('active', isLogin);
    tabLogin.setAttribute('aria-selected', isLogin ? 'true' : 'false');
  }
  if (tabRegister) {
    tabRegister.classList.toggle('active', isRegister);
    tabRegister.setAttribute('aria-selected', isRegister ? 'true' : 'false');
  }

  document.getElementById('auth-title').innerText = isLogin
    ? 'Welcome back'
    : isRegister
      ? 'Join OnCampusFood'
      : 'Reset your password';

  document.getElementById('auth-subtitle').innerText = isLogin
    ? 'Order hot rolls, Maggi bowls & late-night snacks to your room.'
    : isRegister
      ? 'Verify your college email, agree to Terms, and start ordering.'
      : 'Enter your registered email to receive a password reset link.';

  document.getElementById('register-fields').classList.toggle('hidden', !isRegister);
  document.getElementById('otp-section').classList.toggle('hidden', !isRegister);
  if (termsWrap) termsWrap.classList.toggle('hidden', !isRegister);
  if (policyNote) policyNote.classList.toggle('hidden', isRegister);
  if (googleWrap) googleWrap.classList.toggle('hidden', isForgot);

  if (passWrap) passWrap.classList.toggle('hidden', isForgot);
  passInput.type = 'password';
  passInput.required = !isForgot;
  if (isForgot) passInput.value = '';

  document.getElementById('forgot-toggle-btn').classList.toggle('hidden', isForgot);
  document.getElementById('back-login-btn').classList.toggle('hidden', isLogin);
  document.getElementById('otp-hint').innerText = '';

  if (isRegister) {
    restoreSignupDraftFields(opts.overrideEmail || '');
    resetSignupVerificationState();
    syncSignupDetectedCollegeUI();
    syncVerifySendButtonCooldown();
    const currentTypedEmail = (document.getElementById('auth-email')?.value || '').trim().toLowerCase();
    if (currentTypedEmail) {
      verifyEmailClickStatus(true);
    }
  } else {
    stopVerifyCooldownTimer();
    const detBox = document.getElementById('auth-detected-college-box');
    if (detBox) detBox.classList.add('hidden');
    if (!opts.preserveEmail) {
      const emailEl = document.getElementById('auth-email');
      if (emailEl && prevMode === 'register') emailEl.value = '';
    }
    submitBtn.disabled = false;
    submitBtn.innerText = isLogin ? 'Continue' : 'Send Password Reset Link';
  }

  syncAuthFieldStarVisibility();
}

function toggleRoleFields() {
  const role = document.getElementById('auth-role').value;
  document.getElementById('student-fields').classList.toggle('hidden', role !== 'customer');
  document.getElementById('seller-fields').classList.toggle('hidden', role !== 'seller');
  syncAuthFieldStarVisibility();
}

function closeModals() {
  if (authMode === 'register') {
    saveSignupDraftFields();
  }
  stopVerifyPolling();
  stopVerifyCooldownTimer();
  closeLiveCameraModal();
  closeProfileCropperModal();
  closeAllProfileMenus();
  document.getElementById('auth-modal').classList.add('hidden');
  document.getElementById('upi-modal').classList.add('hidden');
  const sellerReqModal = document.getElementById('seller-request-modal');
  if (sellerReqModal) sellerReqModal.classList.add('hidden');
  closeProfileModal();
  closeOrdersStatusView();
}

async function handleGoogleSignIn() {
  const gBtn = document.getElementById('google-signin-btn');
  const origHtml = gBtn ? gBtn.innerHTML : '';
  if (gBtn) {
    gBtn.disabled = true;
    gBtn.innerHTML = '<span>Redirecting to Google...</span>';
  }

  try {
    const googleUser = await signInWithGoogleOAuth();
    if (googleUser?.launchedExternal) {
      showQuotaOrAuthNotice(
        'Finish Google Sign-In in your browser, then tap "Open OnCampusFood App".',
        false,
        true
      );
      return;
    }
    if (!googleUser || !googleUser.email) {
      return;
    }

    const isReg = authMode === 'register';
    const payload = {
      name: isReg ? (document.getElementById('auth-name')?.value.trim() || googleUser.name) : googleUser.name,
      email: googleUser.email,
      appwriteUserId: googleUser.uid,
      firebaseUid: googleUser.uid,
      appwriteJwt: googleUser.appwriteJwt || '',
      role: 'customer',
      college: activeCollege,
      phone: isReg ? (document.getElementById('auth-phone')?.value.trim() || '') : '',
      hostelTower: isReg ? (document.getElementById('auth-tower')?.value.trim() || '') : '',
      roomNumber: isReg ? (document.getElementById('auth-room')?.value.trim() || '') : '',
      shopName: isReg ? (document.getElementById('auth-shop')?.value.trim() || '') : ''
    };

    const res = await fetch(`${API_URL}/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload)
    });
    const { ok, status, data } = await parseJsonSafe(res);
    if (!ok) {
      return showQuotaOrAuthNotice(data?.message || FRIENDLY_ERROR_MSG, isQuotaLimitResponse(status, data?.message));
    }

    clearSignupDraftFields();
    sessionStorage.removeItem('ocf_stay_storefront');
    localStorage.setItem('hb_user', JSON.stringify(data.user));
    if (data.token) localStorage.setItem('hb_token', data.token);
    currentUser = data.user;
    enforceLockedCollegeFromUser(currentUser);
    if (!getUserCollegeLockInfo(currentUser).locked && typeof currentUser?.college === 'string' && currentUser.college.trim()) {
      activeCollege = setSelectedCollege(currentUser.college);
    }
    closeModals();
    updateUIByRole();
    fetchFood();
  } catch (err) {
    if (err?.code === 'auth/popup-closed-by-user') return;
    showQuotaOrAuthNotice(err?.message || FRIENDLY_ERROR_MSG, isQuotaLimitResponse(0, err?.message || ''));
  } finally {
    if (gBtn) {
      gBtn.disabled = false;
      gBtn.innerHTML = origHtml;
    }
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 6000) {
  if (typeof AbortController === 'undefined') {
    return fetch(url, options);
  }
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timerId);
  }
}

async function sendEmailVerificationLink() {
  saveSignupDraftFields();
  const email = document.getElementById('auth-email').value.trim().toLowerCase();

  if (!email.includes('@')) {
    return showQuotaOrAuthNotice('Please enter a valid email address.', false);
  }
  if (!isAllowedEmailDomain(email)) {
    return showQuotaOrAuthNotice(ONLY_COLLEGE_OR_GMAIL_MSG, false);
  }

  const remainingCooldown = getVerifyCooldownRemainingSec(email);
  if (remainingCooldown > 0) {
    syncVerifySendButtonCooldown();
    showQuotaOrAuthNotice(`Please wait ${remainingCooldown}s before sending another verification link.`, false);
    return;
  }

  const btn = document.getElementById('send-otp-btn');
  const hint = document.getElementById('otp-hint');
  btn.disabled = true;
  btn.innerText = 'Sending...';

  try {
    let res = null;
    let cooldownSec = VERIFY_RESEND_COOLDOWN_SEC;
    try {
      // Single fast request: /send-verification checks duplicate email (409), 40s cooldown (429), & sends scanner-proof 60m link.
      // Matches backend mailer hard timeout (10s) to avoid premature abort + duplicate Appwrite email.
      const beRes = await fetchWithTimeout(`${API_URL}/auth/send-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      }, 11500);
      const beParsed = await parseJsonSafe(beRes);
      if (beRes.status === 409) {
        redirectToLoginForExistingEmail(email, beParsed.data?.message || 'This email is already registered. Please log in.');
        return;
      }
      if (beRes.status === 429) {
        const retrySec = Number(beParsed.data?.retryAfterSec || beRes.headers.get('Retry-After') || 0);
        if (retrySec > 0) {
          startVerifyResendCooldown(email, retrySec);
        }
        const rateErr = new Error(beParsed.data?.message || 'Too many verification requests. Please wait a few minutes and try again.');
        rateErr.noFallback = true;
        throw rateErr;
      }
      if (beParsed.ok) {
        cooldownSec = Number(beParsed.data?.cooldownSeconds) || VERIFY_RESEND_COOLDOWN_SEC;
        res = { sent: true, emailVerified: false, message: beParsed.data?.message };
      } else {
        throw new Error(beParsed.data?.message || 'Backend verification email unavailable.');
      }
    } catch (beErr) {
      const beText = String(beErr?.message || '').toLowerCase();
      if (beErr?.noFallback || beText.includes('too many') || (beText.includes('already') && (beText.includes('exist') || beText.includes('register')))) {
        throw beErr;
      }
      // Fast fallback to Appwrite Magic URL (over HTTPS, instant delivery)
      res = await sendAppwriteEmailLink(email);
    }
    if (res?.emailVerified === true) {
      saveSignupDraftFields({ awaitingVerification: false });
      setSignupVerifiedConfirmed(res.uid, email);
      btn.innerText = 'Verified ✓';
    } else {
      resetSignupVerificationState();
      saveSignupDraftFields({ awaitingVerification: true });
      startVerifyResendCooldown(email, cooldownSec);
      hint.innerText = `Verification link sent to ${email}. Valid for 60 min (check Spam too). You can resend after ${cooldownSec}s if needed.`;
      hint.style.color = 'var(--forest)';
      startVerifyPolling();
    }
  } catch (err) {
    const errText = String(err?.message || '');
    if (errText.toLowerCase().includes('already') && (errText.toLowerCase().includes('exist') || errText.toLowerCase().includes('register'))) {
      redirectToLoginForExistingEmail(email, 'This email is already registered. Please log in.');
      return;
    }
    const readable = formatSpecificAuthOrAppError(
      errText,
      'Could not send verification link. Please check your email and try again.'
    );
    hint.innerText = readable;
    hint.style.color = 'var(--crimson)';
    showQuotaOrAuthNotice(readable, false);
  } finally {
    syncVerifySendButtonCooldown();
  }
}

async function verifyEmailClickStatus(silent = false) {
  const email = document.getElementById('auth-email').value.trim().toLowerCase();

  if (!email.includes('@')) {
    if (!silent) showQuotaOrAuthNotice('Please enter a valid email address first.', false);
    return false;
  }

  let cachedProof = verifiedSignupProof || '';
  try {
    const rawBroadcast = localStorage.getItem(VERIFIED_EMAIL_BROADCAST_KEY);
    if (rawBroadcast) {
      const parsed = JSON.parse(rawBroadcast);
      if (parsed?.email === email && (Date.now() - Number(parsed.at || 0)) < 60 * 60 * 1000) {
        if (parsed.proof) cachedProof = String(parsed.proof).trim();
        setSignupVerifiedConfirmed(parsed.uid || '', email, cachedProof);
        return true;
      }
    }
  } catch {}

  const checkBtn = document.getElementById('check-verify-btn');
  if (checkBtn && !silent) {
    checkBtn.disabled = true;
    checkBtn.innerText = 'Checking...';
  }

  try {
    // 1. Check backend first (detects verification clicked on another device like phone -> laptop)
    try {
      const beRes = await fetch(`${API_URL}/auth/check-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, verificationProof: cachedProof })
      });
      const { ok, data } = await parseJsonSafe(beRes);
      if (ok && data?.emailVerified === true) {
        setSignupVerifiedConfirmed(data.uid || '', email, data.verificationProof || cachedProof);
        return true;
      }
    } catch {}

    // 2. Fallback to same-device Appwrite session check (and sync it to backend if verified)
    const status = await checkAppwriteEmailVerified(email).catch(() => ({ emailVerified: false }));
    if (status?.emailVerified === true) {
      if (status.appwriteJwt) {
        fetch(`${API_URL}/auth/confirm-appwrite-email-verified`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, appwriteJwt: status.appwriteJwt })
        }).catch(() => {});
      }
      setSignupVerifiedConfirmed(status.uid, email);
      return true;
    }
    if (!silent) {
      showQuotaOrAuthNotice('Email is not verified yet. Please click the link in your email inbox.', false);
    }
    return false;
  } catch {
    return false;
  } finally {
    if (checkBtn && !silent) {
      checkBtn.disabled = false;
      checkBtn.innerText = 'Check Status';
    }
  }
}

async function handleAuth(e) {
  e.preventDefault();
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;

  if (authMode === 'forgot') {
    if (!email.includes('@')) {
      return showQuotaOrAuthNotice('Please enter a valid email address.', false);
    }
    const submitBtn = document.getElementById('auth-submit-btn');
    submitBtn.disabled = true;
    submitBtn.innerText = 'Sending Reset Link...';

    try {
      // Call backend forgot-password first with 11.5s timeout matching mailer hard timeout (10s)
      let fbRes = null;
      let fbParsed = { ok: false, status: 503, data: {} };
      try {
        fbRes = await fetchWithTimeout(`${API_URL}/auth/forgot-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email })
        }, 11500);
        fbParsed = await parseJsonSafe(fbRes);
      } catch {
        // Timeout or transient network failure -> fall back to Appwrite recovery immediately
      }
      const { ok, status, data } = fbParsed;
      if (ok) {
        showQuotaOrAuthNotice(
          data?.message || `Password reset link sent to ${email}! Open your email and click the link to set a new password.`,
          false,
          true
        );
        openAuthModal('login');
        return;
      }
      if (status === 403 || status === 404 || status === 429) {
        throw new Error(data?.message || 'Could not send password reset link.');
      }
      // Fallback to Appwrite recovery only if backend mail service failed or timed out
      await sendAppwritePasswordResetLink(email);
      showQuotaOrAuthNotice(`Password reset link sent to ${email}! Open your email and click the link to set a new password.`, false, true);
      openAuthModal('login');
      return;
    } catch (err) {
      return showQuotaOrAuthNotice(err?.message || 'Could not send password reset link.', false);
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerText = 'Send Password Reset Link';
    }
  }

  if (authMode === 'login') {
    const loginBtn = document.getElementById('auth-submit-btn');
    if (loginBtn) {
      loginBtn.disabled = true;
      loginBtn.innerText = 'Signing in...';
    }

    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const { ok, status, data } = await parseJsonSafe(res);
      if (!ok) {
        const msg = String(data?.message || 'Incorrect email or password. Please try again.');
        if (status === 403 && msg.toLowerCase().includes('master key')) {
          showQuotaOrAuthNotice('Admin login requires your Master Key. Redirecting to Admin Panel...', false, false);
          setTimeout(() => { window.location.href = './admin.html'; }, 800);
          return;
        }
        if (status === 404 || msg.toLowerCase().includes('no account found') || msg.toLowerCase().includes('sign up first')) {
          openAuthModal('register', { overrideEmail: email });
          return showQuotaOrAuthNotice(
            'Account not found for this email. Please Sign Up first to continue!',
            false,
            false
          );
        }
        return showQuotaOrAuthNotice(msg, isQuotaLimitResponse(status, msg));
      }

      sessionStorage.removeItem('ocf_stay_storefront');
      if (data.token) localStorage.setItem('hb_token', data.token);
      localStorage.setItem('hb_user', JSON.stringify(data.user));
      currentUser = data.user;
      enforceLockedCollegeFromUser(currentUser);
      if (!getUserCollegeLockInfo(currentUser).locked && typeof currentUser?.college === 'string' && currentUser.college.trim()) {
        activeCollege = setSelectedCollege(currentUser.college);
      }

      if (!data.user.isEmailVerified && data.token) {
        checkAppwriteEmailVerified(email)
          .then((statusCheck) => {
            if (statusCheck?.emailVerified) {
              data.user.isEmailVerified = true;
              currentUser.isEmailVerified = true;
              try { localStorage.setItem('hb_user', JSON.stringify(currentUser)); } catch {}
              fetch(`${API_URL}/auth/sync-email-verified`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${data.token}`
                },
                body: JSON.stringify({ email, appwriteJwt: statusCheck.appwriteJwt || '' })
              }).catch(() => {});
            }
          })
          .catch(() => {});
      }

      closeModals();
      updateUIByRole();
      fetchFood();
      return;
    } catch (err) {
      return showQuotaOrAuthNotice(
        err?.message || FRIENDLY_ERROR_MSG,
        isQuotaLimitResponse(0, err?.message || '')
      );
    } finally {
      if (loginBtn && authMode === 'login') {
        loginBtn.disabled = false;
        loginBtn.innerText = 'Continue';
      }
    }
  }

  saveSignupDraftFields();
  const name = document.getElementById('auth-name').value.trim();
  const phone = normalizeIndianPhone(document.getElementById('auth-phone').value.trim());
  const role = document.getElementById('auth-role').value === 'seller' ? 'seller' : 'customer';
  const hostelTower = document.getElementById('auth-tower').value.trim();
  const roomNumber = document.getElementById('auth-room').value.trim();
  const shopName = document.getElementById('auth-shop').value.trim();
  const termsCheckbox = document.getElementById('auth-terms-agree');

  if (!name) return showQuotaOrAuthNotice('Please enter your full name.', false);
  const signupCollegeInfo = getSignupResolvedCollege(email, role);
  if (!signupCollegeInfo.ok) {
    return showQuotaOrAuthNotice(signupCollegeInfo.message, false);
  }
  const resolvedSignupCollege = signupCollegeInfo.college;
  if (!phone) {
    return showQuotaOrAuthNotice('Please enter a valid 10-digit Indian mobile number.', false);
  }
  if (password.length < 6) {
    return showQuotaOrAuthNotice('Password must be at least 6 characters long.', false);
  }
  if (termsCheckbox && !termsCheckbox.checked) {
    termsCheckbox.focus();
    return showQuotaOrAuthNotice('Please agree to the Terms & Privacy Policy before creating your account.', false);
  }

  const verifiedNow = isSignupEmailVerified || await verifyEmailClickStatus(true);
  if (!verifiedNow) {
    resetSignupVerificationState();
    return showQuotaOrAuthNotice('Please click the verification link sent to your email first.', false);
  }

  const submitBtn = document.getElementById('auth-submit-btn');
  submitBtn.disabled = true;
  submitBtn.innerText = 'Creating Account...';

  try {
    const payload = {
      name,
      email,
      password,
      phone,
      appwriteUserId: verifiedSignupUid || '',
      firebaseUid: verifiedSignupUid || '',
      verificationProof: verifiedSignupProof || '',
      isEmailVerified: true,
      agreedToTerms: true,
      role,
      college: resolvedSignupCollege,
      hostelTower,
      roomNumber,
      shopName
    };

    const res = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const { ok, status, data } = await parseJsonSafe(res);

    if (!ok) {
      const msgLower = String(data?.message || '').toLowerCase();
      if (status === 409 || (msgLower.includes('already') && (msgLower.includes('exist') || msgLower.includes('register')))) {
        redirectToLoginForExistingEmail(email, 'This email is already registered. Please log in.');
        return;
      }
      return showQuotaOrAuthNotice(
        data?.message || FRIENDLY_ERROR_MSG,
        isQuotaLimitResponse(status, data?.message)
      );
    }

    clearSignupDraftFields();
    try { localStorage.removeItem(VERIFIED_EMAIL_BROADCAST_KEY); } catch {}
    showQuotaOrAuthNotice(data.message || 'Account created! Log in and enjoy your cravings.', false, true);
    openAuthModal('login', { preserveEmail: true });
  } catch (err) {
    showQuotaOrAuthNotice(
      err?.message || FRIENDLY_ERROR_MSG,
      isQuotaLimitResponse(0, err?.message || '')
    );
  } finally {
    if (authMode === 'register') {
      if (isSignupEmailVerified) {
        submitBtn.disabled = false;
        submitBtn.innerText = 'Create Account';
      } else {
        submitBtn.disabled = true;
        submitBtn.innerText = 'Verify Email First to Create Account';
      }
    }
  }
}

async function logout() {
  if (!confirm('Are you sure you want to log out?')) return;
  stopLiveCameraStream();
  try {
    await signOutAppwriteSession();
  } catch {}
  sessionStorage.removeItem('ocf_stay_storefront');
  localStorage.removeItem('hb_user');
  localStorage.removeItem('hb_token');
  currentUser = null;
  cart = [];
  window.location.replace('./index.html');
}

function getDefaultOrderRank(item) {
  let baseRank = 2;
  if (item.isTop) {
    baseRank = 0;
  } else {
    const cat = String(item.category || '').toLowerCase();
    const n = String(item.name || item.title || '').toLowerCase();
    if (
      cat === 'snacks' ||
      cat === 'beverages' ||
      cat === 'biscuits' ||
      isKurkureItem(n) ||
      n.includes('lay') ||
      n.includes('chip') ||
      n.includes('biscuit') ||
      n.includes('oreo') ||
      n.includes('parle') ||
      n.includes('drink') ||
      n.includes('coffee') ||
      n.includes('cola') ||
      n.includes('sprite')
    ) {
      baseRank = 1;
    }
  }
  const availBoost = item.canOrder ? 0 : 10;
  return availBoost + baseRank;
}

async function fetchFood() {
  const baseCatalog = buildFullCampusCatalog();
  let sellerItems = [];
  let quotaHit = false;
  let fetchFailed = false;

  try {
    const res = await fetch(`${API_URL}/food`);
    const { ok, status, data } = await parseJsonSafe(res);
    if (ok && Array.isArray(data)) {
      sellerItems = data;
    } else if (isQuotaLimitResponse(status, data?.message)) {
      quotaHit = true;
      showQuotaOrAuthNotice(FRIENDLY_ERROR_MSG, true);
    } else if (!ok) {
      fetchFailed = true;
    }
  } catch (err) {
    console.error('Backend food fetch:', err);
    fetchFailed = true;
  }

  if (quotaHit && allFood.length > 0 && sellerItems.length === 0) {
    sellerItems = allFood.filter(item => item.isSellerAdded);
  }

  if (fetchFailed && allFood.length === 0 && sellerItems.length === 0) {
    allFood = baseCatalog.map(catItem => {
      const cleanName = String(catItem.name || '').trim();
      const normCat = normalizeCategoryName(catItem.category);
      return {
        ...catItem,
        name: cleanName,
        category: normCat,
        college: getItemCollege(catItem, false),
        inStock: false,
        isSellerAdded: false,
        canOrder: false,
        image: resolveProductImage(cleanName, normCat, catItem.image)
      };
    });
    applyFoodFilters(true);
    return;
  }

  const activeSellerNames = new Set(
    sellerItems
      .filter(s => {
        if (!s || s.inStock === false || s.sellerShopOpen === false || !String(s?.name || s?.title || '').trim()) return false;
        const qty = Number(s.stockQuantity);
        if (Number.isFinite(qty) && qty <= 0) return false;
        return true;
      })
      .map(s => String(s?.name || s?.title || '').trim().replace(/\s+/g, ' ').toLowerCase())
  );

  const syncedCatalog = baseCatalog.map(catItem => {
    const cleanName = String(catItem.name || '').trim();
    const isAvail = activeSellerNames.has(cleanName.replace(/\s+/g, ' ').toLowerCase());
    const normCat = normalizeCategoryName(catItem.category);
    const itemCol = getItemCollege(catItem, false);
    return {
      ...catItem,
      name: cleanName,
      category: normCat,
      college: itemCol,
      inStock: isAvail,
      isSellerAdded: false,
      canOrder: isAvail,
      image: resolveProductImage(cleanName, normCat, catItem.image)
    };
  });

  const markedSellerItems = sellerItems
    .filter(sItem => sItem && typeof sItem === 'object')
    .map(sItem => {
      const cleanName = String(sItem?.name || sItem?.title || '').trim();
      if (!cleanName) return null;
      const stockQty = Number.isFinite(Number(sItem.stockQuantity))
        ? Number(sItem.stockQuantity)
        : (sItem.inStock === false ? 0 : null);
      const sellerShopOpen = sItem.sellerShopOpen === false ? false : true;
      const isAvail = sellerShopOpen && sItem.inStock !== false && (stockQty === null || stockQty > 0);
      const hasUploadedPhoto = Boolean(sItem.image && String(sItem.image).startsWith('data:image/'));
      const normCat = normalizeCategoryName(
        sItem.category,
        hasUploadedPhoto,
        Boolean(sItem.isCustom || sItem.isCustomProduct)
      );
      const itemCol = getItemCollege(sItem, true);
      return {
        ...sItem,
        name: cleanName,
        price: Number(sItem.price) || 20,
        shopName: String(sItem.shopName || 'Campus Kitchen').trim(),
        category: normCat,
        college: itemCol,
        sellerId: sItem.sellerId || 'campus_store',
        stockQuantity: stockQty,
        sellerShopOpen,
        inStock: isAvail,
        isSellerAdded: true,
        canOrder: isAvail,
        image: resolveProductImage(cleanName, normCat, sItem.image)
      };
    })
    .filter(Boolean);

  if (typeof window.syncCustomerCampusNotifications === 'function') {
    window.syncCustomerCampusNotifications(markedSellerItems);
  }

  const seenSellerIds = new Set();
  const sellerNamesByCollege = new Set();
  const sellerNamesAny = new Set();
  const merged = [];
  for (const item of markedSellerItems) {
    const idKey = String(item._id || item.id || '').trim();
    if (idKey && seenSellerIds.has(idKey)) continue;
    if (idKey) seenSellerIds.add(idKey);
    const nameKey = String(item.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const colKey = String(item.college || '').trim().toLowerCase();
    if (nameKey) {
      sellerNamesAny.add(nameKey);
      sellerNamesByCollege.add(`${colKey}::${nameKey}`);
    }
    merged.push(item);
  }
  const seenSeedNames = new Set();
  for (const item of syncedCatalog) {
    const nameKey = String(item.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!nameKey || seenSeedNames.has(nameKey)) continue;
    const colKey = String(item.college || '').trim().toLowerCase();
    if (sellerNamesAny.has(nameKey) || sellerNamesByCollege.has(`${colKey}::${nameKey}`)) continue;
    seenSeedNames.add(nameKey);
    merged.push(item);
  }

  merged.sort((a, b) => getDefaultOrderRank(a) - getDefaultOrderRank(b));

  allFood = merged;
  applyFoodFilters(true);
}

let marketplacePopupTimer = null;

function hideMarketplaceInfoPopup() {
  if (marketplacePopupTimer) {
    clearTimeout(marketplacePopupTimer);
    marketplacePopupTimer = null;
  }
  const popup = document.getElementById('ocf-marketplace-popup');
  if (popup) popup.classList.remove('is-visible');
}

function showMarketplaceInfoPopup() {
  const popup = document.getElementById('ocf-marketplace-popup');
  if (!popup) return;
  if (marketplacePopupTimer) clearTimeout(marketplacePopupTimer);
  popup.classList.add('is-visible');
  marketplacePopupTimer = setTimeout(() => {
    hideMarketplaceInfoPopup();
  }, 5000);
}

function filterFood(category, btn) {
  activeCategory = category;
  visibleLimit = 36;
  document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
  if (category === 'Marketplace') {
    showMarketplaceInfoPopup();
  } else {
    hideMarketplaceInfoPopup();
  }
  applyFoodFilters(true);
}

function searchFood() {
  visibleLimit = 60;
  applyFoodFilters(true);
}

function showMoreCatalog() {
  visibleLimit += 48;
  applyFoodFilters(true);
}

function applyFoodFilters(shouldHydrateOpenverse = true) {
  const q = (document.getElementById('food-search')?.value || '').trim().toLowerCase();
  const currentCol = getSelectedCollege(activeCollege);

  let filtered = currentCol
    ? allFood.filter(f => getItemCollege(f, Boolean(f?.isSellerAdded)) === currentCol)
    : [...allFood];

  if (activeCategory === 'Marketplace') {
    // Only show real seller-added Marketplace items — never seed/catalog items
    filtered = filtered.filter(f =>
      Boolean(f?.isSellerAdded) &&
      (String(f?.category || '').trim().toLowerCase() === 'marketplace' ||
        Boolean(f?.isCustom || f?.isCustomProduct))
    );
  } else if (activeCategory !== 'All') {
    filtered = filtered.filter(f => normalizeCategoryName(f?.category) === activeCategory);
  }

  if (q) {
    filtered = filtered.filter(f => {
      const itemName = String(f?.name || f?.title || '').toLowerCase();
      const shopName = String(f?.shopName || '').toLowerCase();
      const catName = String(f?.category || '').toLowerCase();
      return itemName.includes(q) || shopName.includes(q) || catName.includes(q);
    });
  }

  const label = document.getElementById('catalog-count-label');
  if (label) {
    const orderableCount = filtered.filter(i => i.canOrder).length;
    const collegeTitle = currentCol || 'All Colleges';
    const shownCount = Math.min(visibleLimit, filtered.length);
    label.innerText = `${collegeTitle} · ${shownCount}/${filtered.length} (${orderableCount} available)`;
  }

  const loadMoreWrap = document.getElementById('load-more-wrap');
  if (loadMoreWrap) {
    loadMoreWrap.classList.toggle('hidden', filtered.length <= visibleLimit);
  }

  const visibleSlice = filtered.slice(0, visibleLimit);
  renderFoodGrid(visibleSlice);

  if (shouldHydrateOpenverse) {
    hydrateVisibleOpenverseImages(visibleSlice);
  }
}

function renderFoodGrid(items) {
  const grid = document.getElementById('food-grid');
  if (!items.length) {
    const lockInfo = getUserCollegeLockInfo(currentUser);
    const colLabel = getSelectedCollege(activeCollege) || 'your selected college';
    let emptyMsg = '';
    if (activeCategory === 'Marketplace') {
      emptyMsg = `No Marketplace products added by sellers for ${escapeHtml(colLabel)} yet.`;
    } else if (lockInfo.locked && lockInfo.college && !isCollegeLive(lockInfo.college)) {
      emptyMsg = `${escapeHtml(lockInfo.college)} is auto-locked to your college email ID. No products are live on this campus yet — check back soon!`;
    } else {
      emptyMsg = `No products listed for ${escapeHtml(colLabel)} right now.`;
    }
    grid.innerHTML = `<div class="panel" style="grid-column:1/-1; text-align:center;"><p class="muted">${emptyMsg}</p></div>`;
    return;
  }

  grid.innerHTML = items.map(item => {
    const canOrder = Boolean(item.canOrder);
    const normCat = normalizeCategoryName(item.category);
    const fallbackImg = sanitizeMediaUrl(getFallbackImageByName(item.name, normCat), IMG_POOL.chips);
    const safeImg = sanitizeMediaUrl(resolveProductImage(item.name, normCat, item.image), fallbackImg);
    return `
      <article class="food-card ${canOrder ? '' : 'sold-out'}">
        <div class="food-img-wrap">
          <img src="${escapeHtml(safeImg)}" alt="${escapeHtml(item.name)}" loading="lazy" onerror="this.onerror=null;this.src='${escapeHtml(fallbackImg)}';" />
          <span class="cat-tag">${escapeHtml(normCat)}</span>
          ${item.isTop && canOrder ? `<span class="bestseller-tag">★ Top Seller</span>` : ''}
          ${canOrder
            ? `<span class="prep-tag">Available</span>`
            : `<div class="sold-out-banner">Unavailable</div>`}
        </div>
        <div class="food-info">
          <div class="shop-label">${escapeHtml(item.shopName)}</div>
          <h4>${escapeHtml(item.name)}</h4>
          ${Number.isFinite(Number(item.stockQuantity)) && item.stockQuantity > 0
            ? `<div class="muted" style="font-size:0.75rem;">${item.stockQuantity} in stock</div>`
            : ''}
          <div class="food-bottom">
            <span class="price">₹${item.price}</span>
            ${canOrder
              ? `<button type="button" class="btn-primary" style="padding:7px 14px; font-size:0.84rem;" onclick="addToCart('${escapeHtml(String(item._id).replace(/'/g, "\\'"))}')">+ Add</button>`
              : `<button type="button" class="btn-disabled" disabled>Unavailable</button>`}
          </div>
        </div>
      </article>
    `;
  }).join('');
}

function addToCart(id) {
  const item = allFood.find(f => f._id === id);
  if (currentUser && currentUser.role !== 'admin' && currentUser.college && item?.college) {
    const userCol = String(currentUser.college).trim().toLowerCase();
    const itemCol = String(item.college).trim().toLowerCase();
    if (itemCol !== userCol) {
      return showQuotaOrAuthNotice(
        `You can browse other campuses, but you can only order from your own college (${currentUser.college}).`,
        false
      );
    }
  }
  if (!item || !item.canOrder) {
    return showQuotaOrAuthNotice('This item is currently unavailable.', false);
  }
  if (isOwnShopItem(item)) {
    return showQuotaOrAuthNotice('You cannot order items from your own shop.', false);
  }
  const cleanSellerId = item.sellerId || item.shopName || 'campus_store';
  const existingSellers = new Set(cart.map(c => c.sellerId).filter(Boolean));
  if (existingSellers.size > 0 && !existingSellers.has(cleanSellerId)) {
    return showQuotaOrAuthNotice('Please order items from one shop at a time.', false);
  }

  const existing = cart.find(c => c.foodId === id);
  const maxStock = Number.isFinite(Number(item.stockQuantity)) ? Number(item.stockQuantity) : Infinity;
  if (existing && existing.quantity >= maxStock) {
    return showQuotaOrAuthNotice(`Only ${maxStock} left in stock for this item.`, false);
  }
  if (existing) {
    existing.quantity += 1;
  } else {
    cart.push({
      foodId: item._id,
      name: item.name,
      price: item.price,
      quantity: 1,
      sellerId: cleanSellerId,
      college: getItemCollege(item, Boolean(item.isSellerAdded))
    });
  }
  renderCart();
}

function updateQty(index, delta) {
  if (delta > 0) {
    const matched = allFood.find(f => f._id === cart[index].foodId);
    const maxStock = Number.isFinite(Number(matched?.stockQuantity)) ? Number(matched.stockQuantity) : Infinity;
    if (cart[index].quantity >= maxStock) {
      return showQuotaOrAuthNotice(`Only ${maxStock} left in stock for this item.`, false);
    }
  }
  cart[index].quantity += delta;
  if (cart[index].quantity <= 0) cart.splice(index, 1);
  renderCart();
}

function renderCart() {
  const container = document.getElementById('cart-items');
  const countEl = document.getElementById('cart-count');
  const totalQty = cart.reduce((sum, item) => sum + item.quantity, 0);
  countEl.innerText = `${totalQty} ${totalQty === 1 ? 'item' : 'items'}`;

  if (!cart.length) {
    container.innerHTML = `
      <div class="empty-tray">
        <div class="empty-icon">🥡</div>
        <p><strong>Tray is empty</strong></p>
        <span class="muted">Tap "+ Add" on any available seller product to order.</span>
      </div>
    `;
    pendingTotal = 0;
    document.getElementById('cart-total').innerText = '₹0';
    updateMobileBar();
    return;
  }
  let total = 0;
  container.innerHTML = cart.map((c, idx) => {
    total += c.price * c.quantity;
    return `
      <div class="cart-row">
        <div>
          <strong style="font-size:0.92rem;">${escapeHtml(c.name)}</strong><br>
          <small class="muted">₹${c.price} × ${c.quantity}</small>
        </div>
        <div class="qty-stepper">
          <button type="button" onclick="updateQty(${idx}, -1)">−</button>
          <span style="padding:0 8px; font-size:0.86rem; font-weight:800;">${c.quantity}</span>
          <button type="button" onclick="updateQty(${idx}, 1)">+</button>
        </div>
      </div>
    `;
  }).join('');
  pendingTotal = total;
  document.getElementById('cart-total').innerText = `₹${total}`;
  syncDeliveryPhoneFromProfile(false);
  updateMobileBar();
}

async function initiateCheckout() {
  if (!currentUser) return openAuthModal('login');
  if (isUnapprovedGmailUser(currentUser)) {
    return showQuotaOrAuthNotice(COLLEGE_APPROVAL_SHORT_MSG, false, true);
  }
  if (!cart.length) return showQuotaOrAuthNotice('Your order tray is empty. Add an item first.', false);
  const hasOwnShopItems = cart.some(c => {
    const matched = allFood.find(f => f._id === c.foodId);
    return isOwnShopItem(matched || c);
  });
  if (hasOwnShopItems) {
    return showQuotaOrAuthNotice('You cannot order items from your own shop.', false);
  }
  const uniqueSellers = new Set(cart.map(c => c.sellerId).filter(Boolean));
  if (uniqueSellers.size > 1) {
    return showQuotaOrAuthNotice('Please order items from one shop at a time.', false);
  }
  const currentCol = getSelectedCollege(activeCollege);
  if (!currentCol) return showQuotaOrAuthNotice('Please select your college from the top dropdown.', false);
  const address = document.getElementById('delivery-address').value.trim();
  if (!address) return showQuotaOrAuthNotice('Please enter your hostel tower and room number.', false);

  const customerPhone = getValidatedOrderPhone();
  if (!customerPhone) return;

  const selectedPayMode = document.querySelector('input[name="payMode"]:checked').value;

  if (selectedPayMode === 'COD') {
    await submitOrderToBackend('COD', null, customerPhone);
    return;
  }

  try {
    const res = await fetch(`${API_URL}/orders/generate-upi`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ amount: pendingTotal })
    });
    const { ok, status, data } = await parseJsonSafe(res);
    if (!ok) {
      return showQuotaOrAuthNotice(data?.message || FRIENDLY_ERROR_MSG, isQuotaLimitResponse(status, data?.message));
    }

    const qrApi = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(data.upiLink)}`;
    document.getElementById('upi-qr-img').src = qrApi;
    document.getElementById('upi-pay-amount').innerText = `₹${data.amount}`;
    document.getElementById('upi-merchant-id').innerText = data.upiId;
    const safeUpiLink = typeof data?.upiLink === 'string' && data.upiLink.toLowerCase().startsWith('upi://') ? data.upiLink : '#';
    document.getElementById('upi-deep-link').href = safeUpiLink;
    document.getElementById('upi-utr-input').value = '';
    document.getElementById('upi-modal').classList.remove('hidden');
  } catch (err) {
    showQuotaOrAuthNotice(err?.message || FRIENDLY_ERROR_MSG, false);
  }
}

async function confirmUtrOrder() {
  const customerPhone = getValidatedOrderPhone();
  if (!customerPhone) return;

  const utr = document.getElementById('upi-utr-input').value.trim();
  if (!/^\d{12}$/.test(utr)) {
    return showQuotaOrAuthNotice('Please enter a valid 12-digit UPI UTR / Reference number.', false);
  }
  await submitOrderToBackend('UPI_QR', utr, customerPhone);
}

async function submitOrderToBackend(paymentMethod, utrNumber, validatedPhone = '') {
  const address = document.getElementById('delivery-address').value.trim();
  const customerPhone = validatedPhone || getValidatedOrderPhone();
  if (!customerPhone) return;

  const nowMs = Date.now();
  const orderTotal = Number(pendingTotal) || 0;
  const cleanItems = cart.map(c => ({
    foodId: String(c.foodId || ''),
    name: String(c.name || 'Item'),
    price: Number(c.price) || 0,
    quantity: Number(c.quantity) || 1,
    sellerId: String(c.sellerId || 'campus_store'),
    college: String(c.college || getSelectedCollege(activeCollege))
  }));
  const sellerIds = [...new Set(cleanItems.map(i => i.sellerId).filter(Boolean))];
  const uid = getUserId(currentUser) || 'guest_customer';

  const orderPayload = {
    customerId: uid,
    customerName: currentUser.name || 'Student',
    customerPhone,
    phone: customerPhone,
    whatsappNumber: customerPhone,
    college: getSelectedCollege(activeCollege),
    deliveryAddress: address,
    items: cleanItems,
    sellerIds: sellerIds.length ? sellerIds : ['campus_store'],
    totalAmount: orderTotal,
    paymentMethod,
    utrNumber: utrNumber || null,
    placedAt: nowMs
  };

  try {
    const res = await fetch(`${API_URL}/orders/place`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify(orderPayload)
    });
    const { ok, status, data } = await parseJsonSafe(res);

    if (ok) {
      const serverDoc = data?.order && typeof data.order === 'object' ? data.order : data;
      const createdId = getOrderId(serverDoc) || `ord_${nowMs}`;
      const optimisticOrder = normalizeOrderRecord({
        ...orderPayload,
        ...(typeof serverDoc === 'object' && serverDoc ? serverDoc : {}),
        _id: createdId,
        customerId: serverDoc?.customerId || uid,
        orderStatus: serverDoc?.orderStatus || 'Pending Seller Approval',
        placedAt: Number(serverDoc?.placedAt) || nowMs
      });

      orderStartTimes[createdId] = optimisticOrder.placedAt;
      saveLocalState();

      const mergedLive = [
        optimisticOrder,
        ...latestOrdersCache.filter(o => getOrderId(o) !== createdId)
      ].slice(0, MAX_OLD_ORDERS);
      latestOrdersCache = mergedLive;
      persistRecentLiveOrders(mergedLive);

      const ordersSection = document.getElementById('customer-orders-section');
      if (ordersSection) ordersSection.classList.remove('hidden');

      showQuotaOrAuthNotice('Order placed! 2-minute cancel timer started.', false, true);
      cart = [];
      renderCart();
      closeModals();
      renderCustomerOrders(latestOrdersCache);
      loadOrders();
    } else {
      showQuotaOrAuthNotice(data?.message || FRIENDLY_ERROR_MSG, isQuotaLimitResponse(status, data?.message));
    }
  } catch (err) {
    showQuotaOrAuthNotice(err?.message || FRIENDLY_ERROR_MSG, false);
  }
}

function getStatusBadgeClass(status) {
  if (status === 'Pending Seller Approval') return 'badge-pending';
  if (status === 'Order Confirmed' || status === 'Delivered') return 'badge-confirmed';
  if (status === 'On the Way' || status === 'Preparing') return 'badge-way';
  if (
    status === 'Rejected by Seller' ||
    status === 'Cancelled by Customer' ||
    status === 'Closed by Seller' ||
    status === 'Closed'
  ) {
    return 'badge-rejected';
  }
  return '';
}

function getOrderTrackStepIndex(orderStatus = '') {
  const s = String(orderStatus || '').trim();
  if (s === 'Delivered') return 3;
  if (s === 'On the Way') return 2;
  if (s === 'Preparing') return 1;
  if (s === 'Order Confirmed') return 0;
  return -1;
}

function renderOrderStatusStepper(order) {
  const status = String(order?.orderStatus || 'Pending Seller Approval');
  const activeIdx = getOrderTrackStepIndex(status);
  const isRejectedOrCancelled = ['Rejected by Seller', 'Cancelled by Customer', 'Closed by Seller', 'Closed'].includes(status);

  const stepsHtml = ORDER_TRACK_STEPS.map((step, idx) => {
    const isCompleted = !isRejectedOrCancelled && activeIdx >= idx;
    const isCurrent = !isRejectedOrCancelled && activeIdx === idx && status !== 'Delivered';
    const stateClass = isRejectedOrCancelled
      ? 'is-cancelled'
      : isCompleted
        ? 'is-done'
        : isCurrent
          ? 'is-current'
          : 'is-upcoming';

    const iconInner = isCompleted
      ? '✓'
      : idx === 0
        ? '📋'
        : idx === 1
          ? '🍳'
          : idx === 2
            ? '🛵'
            : '🏠';

    return `
      <div class="track-step ${stateClass}">
        <div class="track-node-wrap">
          ${idx > 0 ? `<span class="track-line ${!isRejectedOrCancelled && activeIdx >= idx ? 'is-filled' : ''}"></span>` : ''}
          <span class="track-circle">${iconInner}</span>
        </div>
        <span class="track-label">${escapeHtml(step.label)}</span>
      </div>
    `;
  }).join('');

  return `
    <div class="order-tracker-card">
      <div class="order-tracker-meta">
        <span class="tracker-order-id">Order #${escapeHtml(String(getOrderId(order)).slice(-5).toUpperCase())}</span>
        <span class="tracker-status-pill ${getStatusBadgeClass(status)}">${escapeHtml(status)}</span>
      </div>
      <div class="order-tracker-steps">${stepsHtml}</div>
    </div>
  `;
}

function maskUtr(utr) {
  if (!utr) return '';
  return `XXXX-XXXX-${utr.slice(-4)}`;
}

function getOrderTimestampMs(order) {
  const oid = getOrderId(order);
  if (oid && orderStartTimes[oid]) return Number(orderStartTimes[oid]);
  if (order.placedAt) {
    if (oid) {
      orderStartTimes[oid] = Number(order.placedAt);
      saveLocalState();
    }
    return Number(order.placedAt);
  }
  if (order.createdAt) {
    const parsed = Date.parse(order.createdAt);
    if (!Number.isNaN(parsed)) {
      if (oid) {
        orderStartTimes[oid] = parsed;
        saveLocalState();
      }
      return parsed;
    }
  }
  const now = Date.now();
  if (oid) {
    orderStartTimes[oid] = now;
    saveLocalState();
  }
  return now;
}

function getDeliveredTimestampMs(order) {
  const oid = getOrderId(order);
  if (oid && orderDeliveredTimes[oid]) return Number(orderDeliveredTimes[oid]);
  const raw = order.deliveredAt || order.updatedAt;
  if (raw) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) {
      if (oid) {
        orderDeliveredTimes[oid] = parsed;
        saveLocalState();
      }
      return parsed;
    }
  }
  const now = Date.now();
  if (oid) {
    orderDeliveredTimes[oid] = now;
    saveLocalState();
  }
  return now;
}

function isOrderCurrentlyLive(order) {
  if (!order) return false;
  const status = String(order.orderStatus || 'Pending Seller Approval').trim();
  if (['Rejected by Seller', 'Cancelled by Customer', 'Closed by Seller', 'Closed'].includes(status)) {
    return false;
  }
  if (status === 'Delivered') {
    const deliveredAt = getDeliveredTimestampMs(order);
    return (Date.now() - deliveredAt) < DELIVERED_GRACE_MS;
  }
  return true;
}

function getRemainingCancelMs(order) {
  const elapsed = Date.now() - getOrderTimestampMs(order);
  return Math.max(0, TWO_MIN_MS - elapsed);
}

function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function updateLiveCancelCountdowns() {
  const boxes = document.querySelectorAll('[data-cancel-order-id]');
  boxes.forEach(box => {
    const orderId = box.getAttribute('data-cancel-order-id');
    const order = latestOrdersCache.find(o => getOrderId(o) === orderId);
    if (!order || TERMINAL_ORDER_STATUSES.has(String(order.orderStatus || '').trim())) {
      box.remove();
      return;
    }
    const remMs = getRemainingCancelMs(order);
    if (remMs <= 0) {
      box.remove();
      return;
    }
    const timerSpan = box.querySelector('[data-cancel-timer]');
    if (timerSpan) {
      timerSpan.innerText = formatCountdown(remMs);
    }
  });
}

async function cancelCustomerOrder(orderId) {
  const order = latestOrdersCache.find(o => getOrderId(o) === orderId);
  if (!order) return;
  if (getRemainingCancelMs(order) <= 0) {
    updateLiveCancelCountdowns();
    return showQuotaOrAuthNotice('The 2-minute cancellation window for this order has expired.', false);
  }

  try {
    const res = await fetch(`${API_URL}/orders/status/${encodeURIComponent(orderId)}`, {
      method: 'PUT',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ orderStatus: 'Cancelled by Customer' })
    });
    const { ok, data } = await parseJsonSafe(res);
    if (!ok) {
      return showQuotaOrAuthNotice(data?.message || 'Could not cancel this order.', false);
    }
    order.orderStatus = 'Cancelled by Customer';
    persistRecentLiveOrders(latestOrdersCache);
    renderCustomerOrders(latestOrdersCache);
    showQuotaOrAuthNotice('Order cancelled successfully.', false, true);
  } catch (err) {
    console.error('Cancel sync:', err);
    showQuotaOrAuthNotice('Network error: could not cancel order. Please try again.', false);
  }
}

function isUserNearChatBottom(listEl, threshold = 70) {
  if (!listEl) return true;
  return (listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight) <= threshold;
}

function formatChatMessagesHtml(orderId, viewerRole = 'customer') {
  const msgs = orderChats[orderId] || [];
  if (!msgs.length) {
    return `<div class="chat-empty-note">Start a real-time conversation about this live order.</div>`;
  }
  const roleTag = `(${String(viewerRole || 'customer').toLowerCase()})`;
  return msgs.map(m => {
    const senderText = String(m.sender || 'User');
    const isSelf = senderText.toLowerCase().includes(roleTag);
    return `
      <div class="chat-bubble ${isSelf ? 'chat-bubble-self' : 'chat-bubble-other'}">
        <span class="chat-sender">${escapeHtml(senderText)}</span>
        <div class="chat-text">${escapeHtml(m.text)}</div>
      </div>
    `;
  }).join('');
}

function refreshOrderChatDom(orderId, viewerRole = 'customer', forceBottom = true) {
  const listEl = document.getElementById(`chat-list-${orderId}`);
  if (!listEl) return;
  const wasNearBottom = isUserNearChatBottom(listEl);
  const prevScrollTop = listEl.scrollTop;

  listEl.innerHTML = formatChatMessagesHtml(orderId, viewerRole);

  requestAnimationFrame(() => {
    if (forceBottom || wasNearBottom) {
      listEl.scrollTop = listEl.scrollHeight;
    } else {
      listEl.scrollTop = prevScrollTop;
    }
  });
}

function renderChatBox(order, canSend, viewerRole = 'customer') {
  const orderId = getOrderId(order);
  const serverMsgs = Array.isArray(order.chat)
    ? order.chat
    : (Array.isArray(order.messages) ? order.messages : (Array.isArray(order.chatMessages) ? order.chatMessages : []));

  if (serverMsgs.length > 0) {
    const existingLocal = orderChats[orderId] || [];
    if (serverMsgs.length >= existingLocal.length) {
      orderChats[orderId] = serverMsgs.map(m => ({
        sender: m.sender || m.senderName || m.role || 'User',
        text: m.text || m.message || '',
        time: m.time || m.createdAt || Date.now()
      }));
      saveLocalState();
    }
  }

  const safeOidAttr = escapeHtml(orderId);
  const safeOidJs = escapeHtml(String(orderId).replace(/'/g, "\\'"));
  return `
    <div class="order-chat-box">
      <div class="chat-header-row">
        <span class="chat-title">Order Chat</span>
        <span class="chat-live-pill">Realtime</span>
      </div>
      <div class="chat-messages" id="chat-list-${safeOidAttr}">${formatChatMessagesHtml(orderId, viewerRole)}</div>
      ${canSend ? `
        <div class="chat-input-row">
          <input type="text" id="chat-input-${safeOidAttr}" placeholder="Message about delivery..." onkeydown="if(event.key==='Enter'){event.preventDefault();sendOrderChat('${safeOidJs}','${escapeHtml(viewerRole)}');}" />
          <button type="button" class="btn-primary chat-send-btn" onclick="sendOrderChat('${safeOidJs}','${escapeHtml(viewerRole)}')">Send</button>
        </div>
      ` : ''}
      <div class="chat-whatsapp-footer">
        <button
          type="button"
          class="chat-whatsapp-link"
          onclick="openWhatsappForOrder('${safeOidJs}')"
        >
          <span>Chat on WhatsApp</span>
          <span aria-hidden="true">↗</span>
        </button>
      </div>
    </div>
  `;
}

async function sendOrderChat(orderId, viewerRole = 'customer') {
  const input = document.getElementById(`chat-input-${orderId}`);
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;

  const cleanRole = String(viewerRole || currentUser?.role || 'customer').toLowerCase();
  const baseName = cleanRole === 'seller'
    ? (currentUser?.shopName || currentUser?.name || 'Seller')
    : (currentUser?.name ? currentUser.name.split(' ')[0] : 'Customer');
  const senderLabel = `${baseName} (${cleanRole})`;

  if (!Array.isArray(orderChats[orderId])) {
    orderChats[orderId] = [];
  }
  orderChats[orderId].push({ sender: senderLabel, text, time: Date.now() });
  saveLocalState();
  input.value = '';
  refreshOrderChatDom(orderId, cleanRole, true);

  const chatEndpoints = [
    `${API_URL}/orders/${encodeURIComponent(orderId)}/chat`,
    `${API_URL}/orders/${encodeURIComponent(orderId)}/messages`
  ];

  for (const endpoint of chatEndpoints) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          orderId,
          sender: senderLabel,
          role: cleanRole,
          text,
          message: text
        })
      });
      if (res.ok) {
        await loadOrders();
        break;
      }
    } catch {}
  }
}

function pruneOldestOrdersBeyondLimit(allOrders) {
  if (!Array.isArray(allOrders)) return [];
  const sorted = [...allOrders]
    .map(normalizeOrderRecord)
    .sort((a, b) => getOrderTimestampMs(b) - getOrderTimestampMs(a));
  return sorted.slice(0, MAX_OLD_ORDERS);
}

function renderMyOrdersHistory(orders) {
  const modalList = document.getElementById('modal-customer-orders-list');
  if (!modalList) return;
  const historyList = (Array.isArray(orders) ? orders : [])
    .map(normalizeOrderRecord)
    .slice(0, MAX_OLD_ORDERS);

  modalList.innerHTML = historyList.map(o => {
    const oid = getOrderId(o);
    return `
      <div class="order-card">
        <div class="order-top">
          <span>Order #${escapeHtml(oid.slice(-5).toUpperCase())} · ₹${Number(o.totalAmount) || 0}</span>
          <span class="status-tag ${getStatusBadgeClass(o.orderStatus)}">${escapeHtml(o.orderStatus)}</span>
        </div>
        <p class="muted">${(o.items || []).map(i => `${escapeHtml(i.name)} × ${Number(i.quantity ?? i.qty) || 1}`).join(', ')}</p>
        <p style="margin-top:8px; font-size:0.84rem;">
          Payment: <strong>${o.paymentMethod === 'COD' ? 'Cash on Delivery' : 'UPI QR'}</strong>
          ${o.utrNumber ? ` · Ref <span class="no-copy-utr" oncopy="return false">${escapeHtml(maskUtr(o.utrNumber))}</span>` : ''}
          · <span class="paid-tag">${escapeHtml(o.paymentStatus)}</span>
        </p>
      </div>
    `;
  }).join('') || '<p class="muted">No orders in your history yet.</p>';
}

function renderCustomerOrders(orders) {
  const activeEl = document.activeElement;
  const activeChatId = activeEl && activeEl.id && activeEl.id.startsWith('chat-input-') ? activeEl.id : null;
  const draftTexts = {};
  document.querySelectorAll('[id^="chat-input-"]').forEach(inp => {
    if (inp.value) draftTexts[inp.id] = inp.value;
  });

  const chatScrollStates = {};
  document.querySelectorAll('[id^="chat-list-"]').forEach(listEl => {
    const oid = listEl.id.replace('chat-list-', '');
    chatScrollStates[oid] = {
      scrollTop: listEl.scrollTop,
      scrollHeight: listEl.scrollHeight,
      nearBottom: isUserNearChatBottom(listEl)
    };
  });

  const normalizedAll = (Array.isArray(orders) ? orders : []).map(normalizeOrderRecord);
  const liveOrders = normalizedAll.filter(isOrderCurrentlyLive);
  const ordersContainer = document.getElementById('customer-orders-list');

  if (ordersContainer) {
    if (typeof renderOrdersCollectionHtmlMod === 'function') {
      ordersContainer.innerHTML = renderOrdersCollectionHtmlMod(liveOrders, {
        getRemainingCancelMs,
        formatCountdown,
        getStatusBadgeClass,
        maskUtr,
        renderChatBox,
        renderOrderStatusStepper,
        viewerRole: 'customer',
        currentUser,
        activeCollege
      });
    } else {
      const nonTerminal = o => !TERMINAL_ORDER_STATUSES.has(String(o.orderStatus || '').trim());
      ordersContainer.innerHTML = liveOrders.map(o => {
        const oid = getOrderId(o);
        const safeOidAttr = escapeHtml(oid);
        const safeOidJs = escapeHtml(escapeJsArg(oid));
        const remMs = nonTerminal(o) ? getRemainingCancelMs(o) : 0;
        const canCancel = remMs > 0;
        return `
          <div class="order-card">
            <div class="order-top">
              <span>Order #${escapeHtml(oid.slice(-5).toUpperCase())} · ₹${Number(o.totalAmount) || 0}</span>
              <span class="status-tag ${getStatusBadgeClass(o.orderStatus)}">${escapeHtml(o.orderStatus)}</span>
            </div>
            <p class="muted">${(o.items || []).map(i => `${escapeHtml(i.name)} × ${Number(i.quantity ?? i.qty) || 1}`).join(', ')}</p>
            ${renderOrderStatusStepper(o)}
            <p style="margin-top:8px; font-size:0.84rem;">
              Payment: <strong>${o.paymentMethod === 'COD' ? 'Cash on Delivery' : 'UPI QR'}</strong>
              ${o.utrNumber ? ` · Ref <span class="no-copy-utr" oncopy="return false">${escapeHtml(maskUtr(o.utrNumber))}</span>` : ''}
              · <span class="paid-tag">${escapeHtml(o.paymentStatus)}</span>
            </p>
            ${canCancel ? `
              <div class="cancel-window-box" data-cancel-order-id="${safeOidAttr}">
                <span>Cancel window: <strong data-cancel-timer>${escapeHtml(formatCountdown(remMs))}</strong> left</span>
                <button type="button" class="btn-cancel-order" onclick="cancelCustomerOrder('${safeOidJs}')">Cancel Order</button>
              </div>
            ` : ''}
            ${renderChatBox({ ...o, _id: oid }, true, 'customer')}
          </div>
        `;
      }).join('') || '<p class="muted">No active live orders right now. Open <strong>My Orders</strong> in your profile menu for past orders.</p>';
    }
  }

  document.querySelectorAll('[id^="chat-list-"]').forEach(listEl => {
    const oid = listEl.id.replace('chat-list-', '');
    const st = chatScrollStates[oid];
    if (!st) {
      listEl.scrollTop = listEl.scrollHeight;
      return;
    }
    const hasNewMessages = listEl.scrollHeight > st.scrollHeight;
    if (st.nearBottom || hasNewMessages) {
      listEl.scrollTop = listEl.scrollHeight;
    } else {
      listEl.scrollTop = st.scrollTop;
    }
  });

  Object.entries(draftTexts).forEach(([id, val]) => {
    const inp = document.getElementById(id);
    if (inp) inp.value = val;
  });
  if (activeChatId) {
    const inp = document.getElementById(activeChatId);
    if (inp) inp.focus();
  }

  renderMyOrdersHistory(normalizedAll);
}

async function loadOrders() {
  if (!currentUser) return;
  const uid = getUserId(currentUser);
  const recentLocal = getStoredRecentLiveOrders(uid);

  try {
    const res = await fetch(`${API_URL}/orders?role=customer&userId=${encodeURIComponent(uid)}`, {
      headers: getAuthHeaders(false)
    });
    const { ok, status, data: orders } = await parseJsonSafe(res);
    if (status === 401) {
      currentUser = null;
      try {
        localStorage.removeItem('hb_user');
        localStorage.removeItem('hb_token');
      } catch {}
      updateUIByRole();
      showQuotaOrAuthNotice('Session expired. Please log in again.', false);
      return;
    }
    if (!ok || !Array.isArray(orders)) {
      const fallbackList = latestOrdersCache.length ? latestOrdersCache : recentLocal;
      if (fallbackList.length) {
        latestOrdersCache = fallbackList;
        renderCustomerOrders(fallbackList);
      } else {
        renderFriendlyErrorUI('customer-orders-list', () => loadOrders());
      }
      return;
    }

    const serverNormalized = orders.map(normalizeOrderRecord);
    const serverIds = new Set(serverNormalized.map(getOrderId));
    const localPendingOnly = recentLocal.filter(o => {
      const oid = getOrderId(o);
      if (!oid || serverIds.has(oid)) return false;
      return (Date.now() - getOrderTimestampMs(o)) < 5 * 60 * 1000;
    });

    const mergedOrders = pruneOldestOrdersBeyondLimit([...localPendingOnly, ...serverNormalized]);
    latestOrdersCache = mergedOrders;
    persistRecentLiveOrders(mergedOrders);
    renderCustomerOrders(mergedOrders);
  } catch (err) {
    console.error('Load orders error:', err);
    const fallbackList = latestOrdersCache.length ? latestOrdersCache : recentLocal;
    if (fallbackList.length) {
      latestOrdersCache = fallbackList;
      renderCustomerOrders(fallbackList);
    } else {
      renderFriendlyErrorUI('customer-orders-list', () => loadOrders());
    }
  }
}

Object.assign(window, {
  openAuthModal,
  toggleRoleFields,
  closeModals,
  openRoleDashboard,
  openSellerRequestModal,
  submitBecomeSeller,
  applyUserRoleUpdate,
  demoteSellerToCustomer,
  handleGoogleSignIn,
  handleNativeDeepLink,
  sendEmailVerificationLink,
  verifyEmailClickStatus,
  handleAuth,
  logout,
  filterFood,
  showMarketplaceInfoPopup,
  hideMarketplaceInfoPopup,
  searchFood,
  showMoreCatalog,
  addToCart,
  updateQty,
  scrollToCart,
  initiateCheckout,
  confirmUtrOrder,
  cancelCustomerOrder,
  sendOrderChat,
  renderChatBox,
  openWhatsappForOrder,
  renderOrderStatusStepper,
  loadOrders,
  openOrdersStatusView,
  closeOrdersStatusView,
  syncSellerCategorySelect,
  syncSellerPhotoRequirement,
  onSellerPhotoInputChange,
  prepareSellerProductSubmission,
  uploadProductPhotoToAppwriteBucket,
  handleCollegeChange,
  handleCollegeSearch,
  toggleCollegePicker,
  renderCollegePickerList,
  selectCollegeFromPicker,
  submitCollegeApprovalRequest,
  openProfileModal,
  closeProfileModal,
  saveUserProfile,
  toggleProfileMenu,
  closeAllProfileMenus,
  handleCustomerProfilePhotoSelect,
  clearCustomerProfilePhoto,
  handleCropZoomChange,
  closeProfileCropperModal,
  applyProfilePhotoCrop,
  openSellerApplyLiveCamera,
  handleSellerApplyPhotoSelect,
  clearSellerApplyPhoto,
  openLiveCameraCapture,
  captureLiveCameraFrame,
  closeLiveCameraModal,
  acceptAllCookiesAndCache,
  declineOptionalCookies
});