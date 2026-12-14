const FALLBACK_COLLEGES = [
  'SRM University-AP',
  'VIT-AP University',
  'KL University',
  'Andhra University',
  'JNTUK Kakinada'
];
const FALLBACK_DEFAULT_COLLEGE = '';

const COOKIE_CONSENT_KEY = 'ocf_cookie_consent_v1';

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

let sendAppwriteEmailLink = async () => {
  throw new Error('Appwrite auth helper not loaded.');
};
let completeAppwriteEmailLinkFromUrl = async () => ({ completed: false, emailVerified: false });
let checkAppwriteEmailVerified = async () => ({ emailVerified: false });
let sendAppwritePasswordResetLink = async () => {
  throw new Error('Appwrite password reset helper not loaded.');
};
let completeAppwritePasswordRecovery = async () => ({ recovered: false, email: '' });
let verifyAppwritePasswordLogin = async () => ({ verified: false, emailVerified: false });
let signInWithGoogleOAuth = async () => {
  throw new Error('Google sign-in helper not loaded.');
};
let handleGoogleOAuthCallback = async () => null;
let signOutAppwriteSession = async () => {};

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
      return { recovered: Boolean(res?.completed), email: emailFromUrl };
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
} catch (err) {
  console.warn('phoneAuth.js fallback active:', err?.message || err);
}

const isLocalHost =
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1';

const API_URL = isLocalHost
  ? 'http://localhost:5000/api'
  : '/api';

const OPENVERSE_API_URL = 'https://api.openverse.org/v1/images/';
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
  kurkure: '/kurekure.jpg',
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

function showCookieConsentPopupIfNeeded() {
  try {
    if (localStorage.getItem(COOKIE_CONSENT_KEY)) return;
  } catch {}

  if (document.getElementById('ocf-cookie-consent-modal')) return;

  const box = document.createElement('div');
  box.id = 'ocf-cookie-consent-modal';
  box.style.cssText = [
    'position:fixed',
    'left:50%',
    'bottom:18px',
    'transform:translateX(-50%)',
    'width:min(94vw, 560px)',
    'background:#1c1917',
    'color:#fafaf9',
    'border:1px solid rgba(255,255,255,0.14)',
    'border-radius:16px',
    'padding:16px 18px',
    'box-shadow:0 18px 40px rgba(0,0,0,0.35)',
    'z-index:300',
    'font-family:inherit'
  ].join(';');

  box.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:10px;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
        <strong style="font-size:0.96rem; color:#fb923c;">Cookies & Browser Cache Notice</strong>
        <span style="font-size:0.72rem; padding:2px 8px; border-radius:999px; background:rgba(251,146,60,0.16); color:#fdba74;">OnCampusFood</span>
      </div>
      <p style="margin:0; font-size:0.82rem; line-height:1.45; color:#d6d3d1;">
        We use cookies and local cache to keep your login session, selected college, cart tray, and fast product catalog smooth.
      </p>
      <div style="display:flex; gap:10px; justify-content:flex-end; flex-wrap:wrap; margin-top:4px;">
        <button type="button" id="ocf-decline-cookies-btn" style="padding:8px 14px; border-radius:10px; border:1px solid rgba(255,255,255,0.22); background:transparent; color:#e7e5e4; font-size:0.82rem; font-weight:600; cursor:pointer;">
          Essential Only
        </button>
        <button type="button" id="ocf-accept-all-cookies-btn" style="padding:8px 16px; border-radius:10px; border:none; background:#ea580c; color:#ffffff; font-size:0.82rem; font-weight:700; cursor:pointer;">
          Accept All Cookies
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(box);
  document.getElementById('ocf-accept-all-cookies-btn')?.addEventListener('click', acceptAllCookiesAndCache);
  document.getElementById('ocf-decline-cookies-btn')?.addEventListener('click', declineOptionalCookies);
}

function isQuotaLimitResponse(status, msg = '') {
  const m = String(msg || '').toLowerCase();
  return status === 503 || status === 429 || m.includes('resource_exhausted') || m.includes('quota exceeded') || m.includes('rate limit');
}

function showQuotaOrAuthNotice(message, isQuota = false) {
  const cleanMsg = String(message || '').trim();
  if (!cleanMsg) return;

  const authModal = document.getElementById('auth-modal');
  if (authModal && !authModal.classList.contains('hidden')) {
    let modalNotice = document.getElementById('auth-inline-notice');
    if (!modalNotice) {
      modalNotice = document.createElement('div');
      modalNotice.id = 'auth-inline-notice';
      modalNotice.style.cssText = [
        'margin:10px 0',
        'padding:10px 12px',
        'border-radius:10px',
        'font-size:0.82rem',
        'font-weight:600',
        'line-height:1.4',
        'border:1px solid transparent'
      ].join(';');
      const formEl = document.getElementById('auth-form');
      if (formEl) {
        formEl.prepend(modalNotice);
      }
    }
    modalNotice.style.background = isQuota ? 'rgba(245, 158, 11, 0.14)' : 'rgba(220, 38, 38, 0.12)';
    modalNotice.style.borderColor = isQuota ? 'rgba(245, 158, 11, 0.45)' : 'rgba(220, 38, 38, 0.4)';
    modalNotice.style.color = isQuota ? '#92400e' : '#991b1b';
    modalNotice.innerText = cleanMsg;
  }

  let banner = document.getElementById('ocf-nonblocking-notice');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'ocf-nonblocking-notice';
    banner.style.cssText = [
      'position:fixed',
      'top:14px',
      'left:50%',
      'transform:translateX(-50%)',
      'max-width:min(92vw, 540px)',
      'padding:10px 16px',
      'border-radius:12px',
      'font-size:0.84rem',
      'font-weight:700',
      'line-height:1.35',
      'box-shadow:0 10px 24px rgba(0,0,0,0.22)',
      'z-index:250',
      'transition:opacity 0.2s ease'
    ].join(';');
    document.body.appendChild(banner);
  }
  banner.style.background = isQuota ? '#292012' : '#2b1515';
  banner.style.color = isQuota ? '#fde68a' : '#fecaca';
  banner.style.border = isQuota ? '1px solid rgba(245, 158, 11, 0.5)' : '1px solid rgba(239, 68, 68, 0.5)';
  banner.innerText = cleanMsg;
  banner.style.opacity = '1';

  clearTimeout(banner._timer);
  banner._timer = setTimeout(() => {
    banner.style.opacity = '0';
  }, isQuota ? 6000 : 4000);
}

function getAuthHeaders(includeJson = true) {
  const headers = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  const token = localStorage.getItem('hb_token');
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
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

let openverseCache = JSON.parse(localStorage.getItem('hb_openverse_cache')) || {};
const inflightOpenverse = new Map();

function saveOpenverseCache() {
  try {
    localStorage.setItem('hb_openverse_cache', JSON.stringify(openverseCache));
  } catch {}
}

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

async function getImageFromOpenverse(foodName, category = '') {
  if (isKurkureItem(foodName)) {
    return IMG_POOL.kurkure;
  }
  const query = buildSearchQuery(foodName, category);
  if (!query) return getFallbackImageByName(foodName, category);

  if (Object.prototype.hasOwnProperty.call(openverseCache, query)) {
    return openverseCache[query] || getFallbackImageByName(foodName, category);
  }

  if (inflightOpenverse.has(query)) {
    return inflightOpenverse.get(query);
  }

  const reqPromise = (async () => {
    try {
      const url = `${OPENVERSE_API_URL}?q=${encodeURIComponent(query)}&page_size=5&mature=false`;
      const res = await fetch(url);
      if (!res.ok) return getFallbackImageByName(foodName, category);
      const data = await res.json();
      const results = Array.isArray(data?.results) ? data.results : [];
      const firstValid = results.find(r => r && (r.thumbnail || r.url));
      const pickedUrl = firstValid?.thumbnail || firstValid?.url || null;
      if (pickedUrl) {
        openverseCache[query] = pickedUrl;
        saveOpenverseCache();
        return pickedUrl;
      }
      return getFallbackImageByName(foodName, category);
    } catch {
      return getFallbackImageByName(foodName, category);
    } finally {
      inflightOpenverse.delete(query);
    }
  })();

  inflightOpenverse.set(query, reqPromise);
  return reqPromise;
}

function resolveProductImage(name = '', category = '', explicitImage = '') {
  if (isKurkureItem(name)) {
    return IMG_POOL.kurkure;
  }
  if (
    explicitImage &&
    (explicitImage.startsWith('data:image/') ||
      explicitImage.startsWith('http') ||
      explicitImage.startsWith('/'))
  ) {
    return explicitImage;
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

function prepareSellerProductSubmission(rawProduct = {}) {
  const cleanName = String(rawProduct.name || rawProduct.title || '').trim();
  const numPrice = Number(rawProduct.price);
  const rawCategory = String(rawProduct.category || '').trim();
  const finalCollege = String(rawProduct.college || getSelectedCollege() || '').trim();
  const uploadedPhoto = String(uploadedDishPhotoDataUrl || '').trim();
  const providedImage = String(rawProduct.image || '').trim();

  if (!cleanName) {
    throw new Error('Please enter the Product Name.');
  }
  if (!Number.isFinite(numPrice) || numPrice <= 0) {
    throw new Error('Please enter a valid Price greater than ₹0.');
  }
  if (!rawCategory) {
    throw new Error('Please select a Category.');
  }
  if (!finalCollege) {
    throw new Error('Please select a College.');
  }

  const isMarketplace =
    rawCategory.toLowerCase() === 'marketplace' ||
    Boolean(rawProduct.isCustom || rawProduct.isCustomProduct);

  if (isMarketplace && !uploadedPhoto && !providedImage) {
    throw new Error('Please upload a Product Photo for Marketplace items.');
  }

  const normalizedCategory = normalizeCategoryName(
    rawCategory,
    Boolean(uploadedPhoto),
    isMarketplace
  );

  const finalImage =
    uploadedPhoto ||
    providedImage ||
    getFallbackImageByName(cleanName, normalizedCategory);

  return {
    ...rawProduct,
    name: cleanName,
    price: numPrice,
    category: normalizedCategory,
    college: finalCollege,
    image: finalImage
  };
}

let currentUser = JSON.parse(localStorage.getItem('hb_user')) || null;
let activeCollege = getSelectedCollege(currentUser?.college || DEFAULT_COLLEGE);
let allFood = [];
let activeCategory = 'All';
let cart = [];
let authMode = 'login';
let pendingTotal = 0;
let visibleLimit = 36;
let latestOrdersCache = [];

let isSignupEmailVerified = false;
let verifiedSignupUid = '';
let verifiedSignupEmail = '';
let verifyPollTimer = null;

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

let orderChats = JSON.parse(localStorage.getItem('hb_order_chats')) || {};
let orderStartTimes = JSON.parse(localStorage.getItem('hb_order_starts')) || {};
let orderDeliveredTimes = JSON.parse(localStorage.getItem('hb_order_delivered_at')) || {};

function saveLocalState() {
  localStorage.setItem('hb_order_chats', JSON.stringify(orderChats));
  localStorage.setItem('hb_order_starts', JSON.stringify(orderStartTimes));
  localStorage.setItem('hb_order_delivered_at', JSON.stringify(orderDeliveredTimes));
}

function getUserId(user) {
  return user?.id || user?._id || '';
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
    .replace(/"/g, '&quot;');
}

function normalizeWhatsappNumber(rawPhone = '') {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  if (digits.length > 10 && digits.startsWith('0')) return `91${digits.slice(-10)}`;
  return digits;
}

function extractSellerPhoneFromOrder(order) {
  const firstItem = Array.isArray(order?.items) ? order.items[0] : null;
  const matchedFood = firstItem?.foodId
    ? allFood.find(f => String(f?._id) === String(firstItem.foodId))
    : null;

  const matchedBySellerId = firstItem?.sellerId
    ? allFood.find(f =>
        String(f?.sellerId || '').trim().toLowerCase() ===
        String(firstItem.sellerId).trim().toLowerCase()
      )
    : null;

  const candidates = [
    order?.sellerWhatsapp,
    order?.sellerPhone,
    order?.sellerMobile,
    order?.whatsappNumber,
    order?.shopPhone,
    order?.phone,
    firstItem?.sellerWhatsapp,
    firstItem?.sellerPhone,
    firstItem?.sellerMobile,
    firstItem?.whatsappNumber,
    firstItem?.phone,
    matchedFood?.sellerWhatsapp,
    matchedFood?.sellerPhone,
    matchedFood?.sellerMobile,
    matchedFood?.whatsappNumber,
    matchedFood?.phone,
    matchedBySellerId?.sellerWhatsapp,
    matchedBySellerId?.sellerPhone,
    matchedBySellerId?.sellerMobile,
    matchedBySellerId?.whatsappNumber,
    matchedBySellerId?.phone,
    currentUser?.role === 'seller' ? currentUser?.phone : ''
  ];

  return candidates.find(val => Boolean(normalizeWhatsappNumber(val))) || '';
}

function resolveSellerWhatsappUrl(order) {
  const rawNum = extractSellerPhoneFromOrder(order);
  const waNum = normalizeWhatsappNumber(rawNum);
  const shortId = String(order?._id || '').slice(-5).toUpperCase();
  const firstItem = Array.isArray(order?.items) ? order.items[0] : null;
  const matchedFood = firstItem?.foodId
    ? allFood.find(f => String(f?._id) === String(firstItem.foodId))
    : null;

  const shopLabel = String(
    order?.shopName ||
    firstItem?.shopName ||
    matchedFood?.shopName ||
    'Seller'
  ).trim();

  const text = encodeURIComponent(
    `Hello ${shopLabel}, regarding OnCampusFood Order #${shortId}.`
  );

  return waNum
    ? `https://api.whatsapp.com/send?phone=${waNum}&text=${text}`
    : `https://api.whatsapp.com/send?text=${text}`;
}

function openWhatsappForOrder(orderId) {
  const order =
    latestOrdersCache.find(o => String(o?._id) === String(orderId)) || { _id: orderId };
  const url = resolveSellerWhatsappUrl(order);

  const popup = window.open(url, '_blank', 'noopener,noreferrer');
  if (!popup || popup.closed || typeof popup.closed === 'undefined') {
    window.location.href = url;
  }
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
        <h3>Live Camera Verification</h3>
        <p class="muted" style="font-size:0.82rem; margin-bottom:10px;">Capture a live photo directly from your camera (saved gallery/laptop photos are not allowed).</p>
        <video id="live-cam-video" autoplay playsinline style="width:100%; border-radius:12px; background:#111; max-height:280px; object-fit:cover;"></video>
        <div style="display:flex; gap:10px; margin-top:12px;">
          <button type="button" id="live-cam-snap-btn" class="btn-primary full" onclick="captureLiveCameraFrame()">Capture Live Photo</button>
          <button type="button" class="btn-outline" onclick="closeLiveCameraModal()">Cancel</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  }
  return modal;
}

async function openLiveCameraCapture(onCapture, facingMode = 'user') {
  onLiveCameraCapturedCallback = onCapture;
  stopLiveCameraStream();

  const modal = ensureLiveCameraModal();
  modal.classList.remove('hidden');

  const videoEl = document.getElementById('live-cam-video');
  if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
    try {
      activeCameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode },
        audio: false
      });
      if (videoEl) {
        videoEl.srcObject = activeCameraStream;
      }
      return;
    } catch {
      // Fallback to native live camera input
    }
  }

  const fallbackInput = document.createElement('input');
  fallbackInput.type = 'file';
  fallbackInput.accept = 'image/*';
  fallbackInput.setAttribute('capture', facingMode);
  fallbackInput.onchange = (ev) => {
    const file = ev.target.files?.[0];
    closeLiveCameraModal();
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (rEv) => {
      if (typeof onLiveCameraCapturedCallback === 'function') {
        onLiveCameraCapturedCallback(rEv.target.result, file.name || 'live-camera.jpg');
      }
    };
    reader.readAsDataURL(file);
  };
  fallbackInput.click();
}

function captureLiveCameraFrame() {
  const videoEl = document.getElementById('live-cam-video');
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
    return showQuotaOrAuthNotice('Camera frame not ready yet. Please allow camera permission and try again.', false);
  }
  const maxDim = 360;
  let { videoWidth: width, videoHeight: height } = videoEl;
  if (width > maxDim || height > maxDim) {
    if (width > height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(videoEl, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
  const cb = onLiveCameraCapturedCallback;
  closeLiveCameraModal();
  if (typeof cb === 'function') {
    cb(dataUrl, 'live-camera.jpg');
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

function updateCropTransformDom() {
  const img = document.getElementById('profile-crop-source-img');
  if (!img) return;
  img.style.transform = `translate(calc(-50% + ${cropOffsetX}px), calc(-50% + ${cropOffsetY}px)) scale(${cropZoom})`;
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
    const maxPan = 90 * cropZoom;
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
  const maxPan = 90 * cropZoom;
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
  if (img) img.src = dataUrl;
  if (zoomSlider) zoomSlider.value = '1';
  updateCropTransformDom();
  modal.classList.remove('hidden');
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

  const baseScale = Math.max(stageSize / img.naturalWidth, stageSize / img.naturalHeight);
  const drawW = img.naturalWidth * baseScale * cropZoom * scaleToOut;
  const drawH = img.naturalHeight * baseScale * cropZoom * scaleToOut;
  const centerX = (outSize / 2) + (cropOffsetX * scaleToOut);
  const centerY = (outSize / 2) + (cropOffsetY * scaleToOut);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outSize, outSize);
  ctx.drawImage(img, centerX - (drawW / 2), centerY - (drawH / 2), drawW, drawH);

  customerProfilePhotoDataUrl = canvas.toDataURL('image/jpeg', 0.82);
  syncProfileModalAvatarAndRole(currentUser?.role || 'customer');
  closeProfileCropperModal();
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
    labelEl.innerHTML = `
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
        <polyline points="17 8 12 3 7 8"></polyline>
        <line x1="12" y1="3" x2="12" y2="15"></line>
      </svg>
      <span>${hasPhoto ? 'Change Photo' : 'Upload Photo'}</span>
    `;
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
    if (lbl) lbl.innerText = label || 'Live Camera Photo Captured';
    const img = document.getElementById('req-seller-preview-img');
    const wrap = document.getElementById('req-seller-preview-wrap');
    if (img) img.src = sellerApplyPhotoDataUrl;
    if (wrap) wrap.classList.remove('hidden');
  }, 'user');
}

function clearSellerApplyPhoto() {
  sellerApplyPhotoDataUrl = '';
  const lbl = document.getElementById('req-seller-cam-label');
  if (lbl) lbl.innerText = 'Seller Verification Photo (Live Camera Only)';
  const wrap = document.getElementById('req-seller-preview-wrap');
  if (wrap) wrap.classList.add('hidden');
}

function syncCollegeDropdownUI() {
  const sel = document.getElementById('college-selector');
  if (sel) {
    renderCollegeSelectOptions(sel, activeCollege);
  }
}

function handleCollegeChange(newCollege) {
  activeCollege = setSelectedCollege(newCollege);
  syncCollegeDropdownUI();

  if (cart.length > 0) {
    cart = [];
    renderCart();
  }

  visibleLimit = 36;
  applyFoodFilters(true);
}

function openProfileModal() {
  if (!currentUser) return openAuthModal('login');
  const modal = document.getElementById('profile-modal');
  if (!modal) return;

  customerProfilePhotoDataUrl = currentUser.profilePhoto || '';
  const userCollege = getSelectedCollege(currentUser.college || activeCollege);
  const role = currentUser.role || 'customer';

  document.getElementById('profile-name').value = currentUser.name || '';
  document.getElementById('profile-email').value = currentUser.email || '';
  document.getElementById('profile-role').value = role.toUpperCase();
  document.getElementById('profile-phone').value = currentUser.phone || '';
  renderCollegeSelectOptions(document.getElementById('profile-college'), userCollege);

  document.getElementById('profile-tower').value = currentUser.hostelTower || '';
  document.getElementById('profile-room').value = currentUser.roomNumber || '';
  document.getElementById('profile-shop').value = currentUser.shopName || '';

  document.getElementById('profile-student-extra').classList.toggle('hidden', role !== 'customer');
  document.getElementById('profile-seller-extra').classList.toggle('hidden', role !== 'seller');

  syncProfileModalAvatarAndRole(role);
  modal.classList.remove('hidden');
}

function closeProfileModal() {
  const modal = document.getElementById('profile-modal');
  if (modal) modal.classList.add('hidden');
}

function openOrdersStatusView() {
  if (!currentUser) return openAuthModal('login');
  const modal = document.getElementById('orders-status-modal');
  if (modal) modal.classList.remove('hidden');
  renderMyOrdersHistory(latestOrdersCache);
  loadOrders();
}

function closeOrdersStatusView() {
  const modal = document.getElementById('orders-status-modal');
  if (modal) modal.classList.add('hidden');
}

async function saveUserProfile(e) {
  e.preventDefault();
  if (!currentUser) return;

  const name = document.getElementById('profile-name').value.trim();
  const phone = document.getElementById('profile-phone').value.trim();
  const college = setSelectedCollege(document.getElementById('profile-college').value);
  const hostelTower = document.getElementById('profile-tower').value.trim();
  const roomNumber = document.getElementById('profile-room').value.trim();
  const shopName = document.getElementById('profile-shop').value.trim();

  if (!name) return showQuotaOrAuthNotice('Please enter your Full Name.', false);
  if (phone && (!/^[6-9]\d{9}$/.test(phone) || /^(\d)\1{9}$/.test(phone))) {
    return showQuotaOrAuthNotice('Enter a valid 10-digit Indian mobile number.', false);
  }

  const saveBtn = document.getElementById('save-profile-btn');
  saveBtn.disabled = true;
  saveBtn.innerText = 'Saving...';

  const updatedFields = {
    name,
    phone,
    college,
    hostelTower,
    roomNumber,
    shopName,
    profilePhoto: customerProfilePhotoDataUrl || ''
  };

  try {
    const uid = getUserId(currentUser);
    if (uid) {
      const res = await fetch(`${API_URL}/auth/profile/${encodeURIComponent(uid)}`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify(updatedFields)
      });
      const { ok, data } = await parseJsonSafe(res);
      if (ok && data?.user) {
        currentUser = { ...currentUser, ...data.user, ...updatedFields };
      } else {
        currentUser = { ...currentUser, ...updatedFields };
      }
    } else {
      currentUser = { ...currentUser, ...updatedFields };
    }

    localStorage.setItem('hb_user', JSON.stringify(currentUser));
    activeCollege = college;
    syncCollegeDropdownUI();
    updateUIByRole();
    applyFoodFilters(true);
    closeProfileModal();
    showQuotaOrAuthNotice('Profile updated!', false);
  } catch {
    currentUser = { ...currentUser, ...updatedFields };
    localStorage.setItem('hb_user', JSON.stringify(currentUser));
    activeCollege = college;
    syncCollegeDropdownUI();
    updateUIByRole();
    applyFoodFilters(true);
    closeProfileModal();
    showQuotaOrAuthNotice('Profile saved locally.', false);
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
        message: res.ok
          ? 'Success'
          : `Empty server response (HTTP ${res.status}). Make sure backend is running on http://localhost:5000.`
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
        message: res.status === 405
          ? 'Method Not Allowed (HTTP 405). Open http://localhost:5000 instead of Live Server.'
          : `Unexpected server response (HTTP ${res.status}).`
      }
    };
  }
}

const TOP_SELLING_SEED = [
  { _id: 'cat_top_1', name: 'Kurkure Masala Munch (75g)', price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.kurkure },
  { _id: 'cat_top_2', name: "Lay's India's Magic Masala (50g)", price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_3', name: "Lay's Classic Salted Chips (50g)", price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_4', name: 'Bingo! Mad Angles Achaari Masti', price: 20, category: 'Snacks', shopName: 'Night Canteen', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.nachos },
  { _id: 'cat_top_5', name: 'Uncle Chipps Spicy Treat', price: 20, category: 'Snacks', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_6', name: 'Sting Energy Cold Drink (250ml)', price: 20, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_7', name: 'Coca-Cola Chilled Can (300ml)', price: 40, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_8', name: 'Sprite Cold Drink Can (300ml)', price: 40, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_9', name: 'Iced Cold Coffee (300ml)', price: 60, category: 'Beverages', shopName: 'Campus Brews', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldCoffee },
  { _id: 'cat_top_10', name: 'Red Bull Cold Energy Can (250ml)', price: 125, category: 'Beverages', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_11', name: 'Cadbury Oreo Vanilla Creme Biscuits', price: 30, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.biscuit },
  { _id: 'cat_top_12', name: 'Parle-G Gold Biscuits Pack', price: 20, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.cookie },
  { _id: 'cat_top_13', name: 'Sunfeast Dark Fantasy Choco Fills', price: 40, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.biscuit },
  { _id: 'cat_top_14', name: 'Good Day Butter Biscuits', price: 25, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.cookie },
  { _id: 'cat_top_15', name: 'Hide & Seek Chocolate Chip Biscuits', price: 30, category: 'Biscuits', shopName: 'Campus Mart', college: DEFAULT_COLLEGE, inStock: false, isTop: true, image: IMG_POOL.biscuit }
];

function buildFullCampusCatalog() {
  const catalog = [...TOP_SELLING_SEED];
  const templates = [
    { name: 'Kurkure Puffcorn Yummy Cheese', price: 20, category: 'Snacks', shop: 'Campus Mart', img: IMG_POOL.kurkure },
    { name: "Lay's Spanish Tomato Tango", price: 20, category: 'Snacks', shop: 'Campus Mart', img: IMG_POOL.chips },
    { name: "Lay's American Style Cream & Onion", price: 20, category: 'Snacks', shop: 'Campus Mart', img: IMG_POOL.chips },
    { name: 'Doritos Nacho Cheese', price: 30, category: 'Snacks', shop: 'Night Canteen', img: IMG_POOL.nachos },
    { name: 'Bourbon Chocolate Cream Biscuits', price: 30, category: 'Biscuits', shop: 'Campus Mart', img: IMG_POOL.biscuit },
    { name: 'Jim Jam Cream Biscuits', price: 25, category: 'Biscuits', shop: 'Campus Mart', img: IMG_POOL.cookie },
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
    { name: 'Cadbury KitKat 4 Finger', price: 30, category: 'Snacks', shop: 'Campus Mart', img: IMG_POOL.chocolate },
    { name: 'Snickers Peanut Bar', price: 40, category: 'Snacks', shop: 'Campus Mart', img: IMG_POOL.chocolate },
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
    { name: 'Maggi 2-Minute Masala Noodles', price: 45, category: 'Marketplace', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Cheese Corn Maggi Bowl', price: 65, category: 'Marketplace', shop: 'Night Canteen', img: IMG_POOL.maggiBowl },
    { name: 'Double Masala Maggi', price: 50, category: 'Marketplace', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Egg Bhurji Maggi', price: 65, category: 'Marketplace', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Yippee Magic Masala Noodles', price: 45, category: 'Marketplace', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Bread Omelette (2 Eggs)', price: 45, category: 'Marketplace', shop: 'Night Canteen', img: IMG_POOL.omelette },
    { name: 'Hot Chocolate Brownie', price: 70, category: 'Marketplace', shop: 'Campus Brews', img: IMG_POOL.brownie },
    { name: 'Garlic Breadsticks with Dip', price: 75, category: 'Marketplace', shop: 'Campus Slice', img: IMG_POOL.fries }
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

function redirectByRoleIfNeeded() {
  const params = new URLSearchParams(window.location.search);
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
    window.location.replace('./seller.html');
    return true;
  }
  if (currentUser?.role === 'admin') {
    window.location.replace('./admin.html');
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

async function completeOAuthLoginIfReturned() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('oauth') === 'failed') {
    const errDetail = params.get('error') || params.get('message') || '';
    window.history.replaceState({}, '', './index.html');
    showQuotaOrAuthNotice(
      errDetail
        ? `Google Sign-In failed: ${decodeURIComponent(errDetail)}`
        : 'Google Sign-In was cancelled or failed.',
      false
    );
    return;
  }

  try {
    const googleUser = await handleGoogleOAuthCallback();
    if (!googleUser || !googleUser.email) return;

    const res = await fetch(`${API_URL}/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        name: googleUser.name,
        email: googleUser.email,
        appwriteUserId: googleUser.uid,
        firebaseUid: googleUser.uid,
        appwriteJwt: googleUser.appwriteJwt || '',
        role: 'customer',
        college: activeCollege
      })
    });

    const { ok, status, data } = await parseJsonSafe(res);
    window.history.replaceState({}, '', './index.html');

    if (!ok) {
      showQuotaOrAuthNotice(
        data.message || 'Google sign-in failed.',
        isQuotaLimitResponse(status, data.message)
      );
      return;
    }

    sessionStorage.removeItem('ocf_stay_storefront');
    localStorage.setItem('hb_user', JSON.stringify(data.user));
    if (data.token) localStorage.setItem('hb_token', data.token);
    currentUser = data.user;
    if (typeof currentUser?.college === 'string' && currentUser.college) {
      activeCollege = setSelectedCollege(currentUser.college);
    }
    updateUIByRole();
    fetchFood();
    showQuotaOrAuthNotice(`Signed in as ${data.user.name}!`, false);
  } catch (err) {
    window.history.replaceState({}, '', './index.html');
    showQuotaOrAuthNotice('Google Sign-In Error: ' + (err.message || 'Could not complete login.'), false);
  }
}

async function handlePasswordRecoveryReturnIfAny() {
  const params = new URLSearchParams(window.location.search);
  const userId = params.get('userId');
  const secret = params.get('secret');
  const emailFromUrl = String(params.get('email') || '').trim().toLowerCase();
  const isReset = params.get('resetPassword') === '1' || (userId && secret);
  if (!isReset || !userId || !secret) return;

  const newPass = window.prompt('Enter your new password (minimum 6 characters):');
  if (!newPass || newPass.trim().length < 6) {
    window.history.replaceState({}, '', './index.html');
    showQuotaOrAuthNotice('Password reset cancelled or password was shorter than 6 characters.', false);
    return;
  }

  try {
    const result = await completeAppwritePasswordRecovery(newPass.trim(), emailFromUrl);
    window.history.replaceState({}, '', './index.html');
    if (result?.recovered) {
      showQuotaOrAuthNotice('Password updated! You can now log in with your new password.', false);
      openAuthModal('login');
      const loginEmailInput = document.getElementById('auth-email');
      if (loginEmailInput && (result.email || emailFromUrl)) {
        loginEmailInput.value = result.email || emailFromUrl;
      }
    } else {
      showQuotaOrAuthNotice('Invalid or expired password reset link.', false);
    }
  } catch (err) {
    window.history.replaceState({}, '', './index.html');
    showQuotaOrAuthNotice('Password Reset Error: ' + (err.message || 'Could not reset password.'), false);
  }
}

async function initApp() {
  if (redirectByRoleIfNeeded()) return;
  syncCollegeDropdownUI();
  setupTouchBackExitGuard();
  syncSellerCategorySelect();
  updateUIByRole();
  showCookieConsentPopupIfNeeded();
  fetchFood();

  await completeOAuthLoginIfReturned();
  await handlePasswordRecoveryReturnIfAny();

  const initParams = new URLSearchParams(window.location.search);
  if (initParams.get('verifyEmail') === '1') {
    const returnedEmail = String(initParams.get('email') || '').trim().toLowerCase();
    openAuthModal('register');
    const emailInput = document.getElementById('auth-email');
    if (emailInput && returnedEmail) {
      emailInput.value = returnedEmail;
    }

    const linkRes = await completeAppwriteEmailLinkFromUrl().catch(() => ({ completed: false, emailVerified: false }));
    const verStatus = linkRes?.emailVerified
      ? linkRes
      : await checkAppwriteEmailVerified(returnedEmail).catch(() => ({ emailVerified: false }));

    if (verStatus?.emailVerified === true) {
      setSignupVerifiedConfirmed(verStatus.uid, verStatus.email || returnedEmail);
      window.history.replaceState({}, '', './index.html');
    } else {
      resetSignupVerificationState();
    }
  }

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
      if (authMode === 'register' && isSignupEmailVerified) {
        const currentTyped = emailEl.value.trim().toLowerCase();
        if (currentTyped !== verifiedSignupEmail) {
          resetSignupVerificationState();
        }
      }
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && authMode === 'register' && !isSignupEmailVerified) {
      verifyEmailClickStatus(true);
    }
  });

  window.addEventListener('focus', () => {
    if (authMode === 'register' && !isSignupEmailVerified) {
      verifyEmailClickStatus(true);
    }
  });

  setInterval(() => {
    updateLiveCancelCountdowns();
    if (latestOrdersCache.length) {
      renderCustomerOrders(latestOrdersCache);
    }
  }, 1000);

  setInterval(() => {
    if (document.hidden) return;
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
  const avatarInner = currentUser?.profilePhoto
    ? `<img src="${escapeHtml(currentUser.profilePhoto)}" alt="${userTitle}" style="width:22px; height:22px; border-radius:50%; object-fit:cover;" />`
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

function updateUIByRole() {
  if (redirectByRoleIfNeeded()) return;

  const nav = document.getElementById('nav-actions');
  const custView = document.getElementById('customer-view');
  const mobileBar = document.getElementById('mobile-cart-bar');

  if (mobileBar) mobileBar.classList.add('hidden');

  if (!currentUser) {
    nav.innerHTML = `
      <select id="college-selector" class="btn-outline nav-btn nav-college-select" aria-label="Select College" onchange="handleCollegeChange(this.value)"></select>
      <div class="nav-action-group">
        <button type="button" class="btn-outline nav-btn" onclick="openAuthModal('login')">Login</button>
        <button type="button" class="btn-primary nav-btn" onclick="openAuthModal('register')">Sign up</button>
      </div>
    `;
    syncCollegeDropdownUI();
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
    <select id="college-selector" class="btn-outline nav-btn nav-college-select" aria-label="Select College" onchange="handleCollegeChange(this.value)"></select>
    <div class="nav-action-group">
      ${roleExtraBtn}
      ${renderProfileChipHtml()}
    </div>
  `;
  syncCollegeDropdownUI();

  custView.classList.remove('hidden');
  document.getElementById('delivery-address').value = `${currentUser.hostelTower || ''} ${currentUser.roomNumber || ''}`.trim();
  if (currentUser.role === 'customer' || currentUser.role === 'seller') {
    document.getElementById('customer-orders-section').classList.remove('hidden');
    loadOrders();
  } else {
    document.getElementById('customer-orders-section').classList.add('hidden');
  }
  updateMobileBar();
}

function openSellerRequestModal() {
  if (!currentUser) return openAuthModal('login');
  clearSellerApplyPhoto();
  document.getElementById('req-shop-name').value = currentUser.shopName || '';
  document.getElementById('req-seller-phone').value = currentUser.phone || '';
  document.getElementById('seller-request-modal').classList.remove('hidden');
}

async function submitBecomeSeller(e) {
  e.preventDefault();
  if (!currentUser) return;

  const shopName = document.getElementById('req-shop-name').value.trim();
  const phone = document.getElementById('req-seller-phone').value.trim();
  if (!shopName) return showQuotaOrAuthNotice('Please enter your Canteen / Shop Name!', false);
  if (!/^[6-9]\d{9}$/.test(phone) || /^(\d)\1{9}$/.test(phone)) {
    return showQuotaOrAuthNotice('Enter a valid 10-digit Indian mobile number!', false);
  }
  if (!sellerApplyPhotoDataUrl) {
    return showQuotaOrAuthNotice('Please capture a live photo from your camera for seller verification.', false);
  }

  const btn = document.getElementById('req-seller-submit');
  btn.disabled = true;
  btn.innerText = 'Submitting...';

  try {
    const uid = getUserId(currentUser);
    const res = await fetch(`${API_URL}/auth/request-seller/${encodeURIComponent(uid)}`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({
        shopName,
        phone,
        college: activeCollege,
        verificationPhoto: sellerApplyPhotoDataUrl,
        isLiveCameraVerified: true
      })
    });
    const { ok, status, data } = await parseJsonSafe(res);
    if (!ok) {
      return showQuotaOrAuthNotice(data.message || 'Could not submit request.', isQuotaLimitResponse(status, data.message));
    }

    showQuotaOrAuthNotice(data.message || 'Seller request submitted!', false);
    closeModals();
    sessionStorage.removeItem('ocf_stay_storefront');
    localStorage.removeItem('hb_user');
    localStorage.removeItem('hb_token');
    currentUser = null;
    cart = [];
    window.location.replace('./index.html');
  } catch (err) {
    showQuotaOrAuthNotice('Request Error: ' + err.message, false);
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

function stopVerifyPolling() {
  if (verifyPollTimer) {
    clearInterval(verifyPollTimer);
    verifyPollTimer = null;
  }
}

function startVerifyPolling() {
  stopVerifyPolling();
  verifyPollTimer = setInterval(() => {
    if (authMode !== 'register' || isSignupEmailVerified) {
      stopVerifyPolling();
      return;
    }
    verifyEmailClickStatus(true);
  }, 5000);
}

function resetSignupVerificationState() {
  isSignupEmailVerified = false;
  verifiedSignupUid = '';
  verifiedSignupEmail = '';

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
}

function setSignupVerifiedConfirmed(uid, email) {
  isSignupEmailVerified = true;
  verifiedSignupUid = uid || '';
  verifiedSignupEmail = String(email || '').trim().toLowerCase();
  stopVerifyPolling();

  const submitBtn = document.getElementById('auth-submit-btn');
  const badge = document.getElementById('verify-status-badge');
  const hint = document.getElementById('otp-hint');

  if (badge) {
    badge.className = 'verify-badge verified';
    badge.innerText = `✓ Verified (${verifiedSignupEmail}) — You can now click Create Account.`;
  }
  if (hint) {
    hint.innerText = 'Email verification confirmed!';
    hint.style.color = 'var(--forest)';
  }
  if (authMode === 'register' && submitBtn) {
    submitBtn.disabled = false;
    submitBtn.innerText = 'Create Account';
  }
}

function openAuthModal(mode) {
  authMode = mode;
  stopVerifyPolling();
  document.getElementById('auth-modal').classList.remove('hidden');

  const inlineNotice = document.getElementById('auth-inline-notice');
  if (inlineNotice) inlineNotice.remove();

  const isLogin = mode === 'login';
  const isRegister = mode === 'register';
  const isForgot = mode === 'forgot';

  const passInput = document.getElementById('auth-password');
  const submitBtn = document.getElementById('auth-submit-btn');
  const googleWrap = document.getElementById('google-auth-wrap');

  document.getElementById('auth-title').innerText = isLogin
    ? 'Welcome back'
    : isRegister
      ? 'Create your account'
      : 'Reset your password';

  document.getElementById('auth-subtitle').innerText = isLogin
    ? 'Sign in with your email and password or Google.'
    : isRegister
      ? 'First verify your email via link, then Create Account will unlock (or use Google).'
      : 'Enter your registered email to receive a password reset link.';

  document.getElementById('register-fields').classList.toggle('hidden', !isRegister);
  document.getElementById('otp-section').classList.toggle('hidden', !isRegister);
  if (googleWrap) googleWrap.classList.toggle('hidden', isForgot);

  passInput.classList.toggle('hidden', isForgot);
  passInput.required = !isForgot;
  if (isForgot) passInput.value = '';

  document.getElementById('forgot-toggle-btn').classList.toggle('hidden', isForgot);
  document.getElementById('back-login-btn').classList.toggle('hidden', isLogin);
  document.getElementById('otp-hint').innerText = '';

  if (isRegister) {
    resetSignupVerificationState();
  } else {
    submitBtn.disabled = false;
    submitBtn.innerText = isLogin ? 'Continue' : 'Send Password Reset Link';
  }
}

function toggleRoleFields() {
  const role = document.getElementById('auth-role').value;
  document.getElementById('student-fields').classList.toggle('hidden', role !== 'customer');
  document.getElementById('seller-fields').classList.toggle('hidden', role !== 'seller');
}

function closeModals() {
  stopVerifyPolling();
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
      return showQuotaOrAuthNotice(
        data.message || 'Google sign-in failed.',
        isQuotaLimitResponse(status, data.message)
      );
    }

    sessionStorage.removeItem('ocf_stay_storefront');
    localStorage.setItem('hb_user', JSON.stringify(data.user));
    if (data.token) localStorage.setItem('hb_token', data.token);
    currentUser = data.user;
    closeModals();
    updateUIByRole();
    fetchFood();
  } catch (err) {
    if (err?.code === 'auth/popup-closed-by-user') return;
    showQuotaOrAuthNotice(
      'Google Sign-In Error: ' + (err.message || 'Could not sign in with Google.'),
      isQuotaLimitResponse(0, err?.message || '')
    );
  } finally {
    if (gBtn) {
      gBtn.disabled = false;
      gBtn.innerHTML = origHtml;
    }
  }
}

async function sendEmailVerificationLink() {
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;

  if (!email.includes('@')) {
    return showQuotaOrAuthNotice('Please enter a valid Email address first!', false);
  }
  if (password.length < 6) {
    return showQuotaOrAuthNotice('Please enter a Password (min 6 characters) first!', false);
  }

  const btn = document.getElementById('send-otp-btn');
  const hint = document.getElementById('otp-hint');
  btn.disabled = true;
  btn.innerText = 'Sending...';

  try {
    const res = await sendAppwriteEmailLink(email, password);
    if (res?.emailVerified === true) {
      setSignupVerifiedConfirmed(res.uid, email);
      btn.innerText = 'Verified ✓';
    } else {
      resetSignupVerificationState();
      hint.innerText = `Verification link sent to ${email}. Open your email (inbox/spam) and click the link.`;
      hint.style.color = 'var(--forest)';
      btn.innerText = 'Resend Link';
      startVerifyPolling();
    }
  } catch (err) {
    hint.innerText = err.message || 'Could not send verification link.';
    hint.style.color = 'var(--crimson)';
    btn.innerText = 'Send Verification Link';
    showQuotaOrAuthNotice('Email Link Error: ' + (err.message || 'Could not send link.'), false);
  } finally {
    btn.disabled = false;
  }
}

async function verifyEmailClickStatus(silent = false) {
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;

  if (!email.includes('@')) {
    if (!silent) showQuotaOrAuthNotice('Please enter your Email address first!', false);
    return false;
  }

  const checkBtn = document.getElementById('check-verify-btn');
  if (checkBtn && !silent) {
    checkBtn.disabled = true;
    checkBtn.innerText = 'Checking...';
  }

  try {
    const status = await checkAppwriteEmailVerified(email, password);
    if (status?.emailVerified === true) {
      setSignupVerifiedConfirmed(status.uid, email);
      return true;
    }
    if (!silent) {
      showQuotaOrAuthNotice('Not verified yet! Click the verification link in your email first, then tap Check Status.', false);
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
      return showQuotaOrAuthNotice('Please enter your registered Email Address!', false);
    }
    const submitBtn = document.getElementById('auth-submit-btn');
    submitBtn.disabled = true;
    submitBtn.innerText = 'Sending Reset Link...';

    try {
      await sendAppwritePasswordResetLink(email);
      showQuotaOrAuthNotice(`Password reset link sent to ${email}! Check your inbox/spam.`, false);
      openAuthModal('login');
      return;
    } catch (err) {
      return showQuotaOrAuthNotice('Password Reset Error: ' + (err.message || 'Could not send reset link.'), false);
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
      let awLoginCheck = { verified: false, emailVerified: false };
      try {
        awLoginCheck = await verifyAppwritePasswordLogin(email, password);
      } catch (awErr) {
        if (isQuotaLimitResponse(0, awErr?.message || '')) {
          return showQuotaOrAuthNotice(
            'Appwrite rate limit reached. Please wait a bit and try again.',
            true
          );
        }
      }

      const res = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          appwritePasswordVerified: Boolean(awLoginCheck.verified)
        })
      });
      const { ok, status, data } = await parseJsonSafe(res);
      if (!ok) {
        const msg = data.message || 'Login failed.';
        return showQuotaOrAuthNotice(msg, isQuotaLimitResponse(status, msg));
      }

      const statusCheck = awLoginCheck.verified
        ? awLoginCheck
        : await checkAppwriteEmailVerified(email, password).catch(() => ({ emailVerified: false }));

      if (statusCheck.emailVerified && !data.user.isEmailVerified) {
        data.user.isEmailVerified = true;
        fetch(`${API_URL}/auth/sync-email-verified`, {
          method: 'POST',
          headers: getAuthHeaders(true),
          body: JSON.stringify({ email })
        }).catch(() => {});
      }

      sessionStorage.removeItem('ocf_stay_storefront');
      localStorage.setItem('hb_user', JSON.stringify(data.user));
      if (data.token) localStorage.setItem('hb_token', data.token);
      currentUser = data.user;
      if (typeof currentUser?.college === 'string') {
        activeCollege = setSelectedCollege(currentUser.college);
      }
      closeModals();
      updateUIByRole();
      fetchFood();
      return;
    } catch (err) {
      return showQuotaOrAuthNotice(
        'Login error: ' + err.message,
        isQuotaLimitResponse(0, err?.message || '')
      );
    } finally {
      if (loginBtn && authMode === 'login') {
        loginBtn.disabled = false;
        loginBtn.innerText = 'Continue';
      }
    }
  }

  const name = document.getElementById('auth-name').value.trim();
  const phone = document.getElementById('auth-phone').value.trim();
  const role = document.getElementById('auth-role').value === 'seller' ? 'seller' : 'customer';
  const hostelTower = document.getElementById('auth-tower').value.trim();
  const roomNumber = document.getElementById('auth-room').value.trim();
  const shopName = document.getElementById('auth-shop').value.trim();

  if (!name) return showQuotaOrAuthNotice('Please enter your Full Name!', false);
  if (!/^[6-9]\d{9}$/.test(phone) || /^(\d)\1{9}$/.test(phone)) {
    return showQuotaOrAuthNotice('Enter a valid 10-digit Indian mobile number!', false);
  }
  if (password.length < 6) {
    return showQuotaOrAuthNotice('Password must be at least 6 characters!', false);
  }

  const verifiedNow = isSignupEmailVerified || await verifyEmailClickStatus(true);
  if (!verifiedNow) {
    resetSignupVerificationState();
    return showQuotaOrAuthNotice('Please verify your email via the verification link first before creating your account!', false);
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
      isEmailVerified: true,
      role,
      college: activeCollege,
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
      return showQuotaOrAuthNotice(
        data.message || 'Registration failed.',
        isQuotaLimitResponse(status, data.message)
      );
    }

    showQuotaOrAuthNotice(data.message || 'Registration successful!', false);
    openAuthModal('login');
  } catch (err) {
    showQuotaOrAuthNotice(
      'Registration Error: ' + (err.message || 'Could not complete registration.'),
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

  try {
    const res = await fetch(`${API_URL}/food`);
    const { ok, status, data } = await parseJsonSafe(res);
    if (ok && Array.isArray(data)) {
      sellerItems = data;
    } else if (isQuotaLimitResponse(status, data?.message)) {
      quotaHit = true;
      showQuotaOrAuthNotice(
        'Database rate limit exceeded. Showing available catalog.',
        true
      );
    }
  } catch (err) {
    console.error('Backend food fetch:', err);
  }

  if (quotaHit && allFood.length > 0 && sellerItems.length === 0) {
    sellerItems = allFood.filter(item => item.isSellerAdded);
  }

  const activeSellerNames = new Set(
    sellerItems
      .filter(s => s && s.inStock !== false && String(s?.name || s?.title || '').trim())
      .map(s => String(s?.name || s?.title || '').trim().toLowerCase())
  );

  const syncedCatalog = baseCatalog.map(catItem => {
    const cleanName = String(catItem.name || '').trim();
    const isAvail = activeSellerNames.has(cleanName.toLowerCase());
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
      const isAvail = sItem.inStock !== false;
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
        inStock: isAvail,
        isSellerAdded: true,
        canOrder: isAvail,
        image: resolveProductImage(cleanName, normCat, sItem.image)
      };
    })
    .filter(Boolean);

  const seenNames = new Set();
  const merged = [];
  for (const item of [...markedSellerItems, ...syncedCatalog]) {
    const key = String(item.name || '').trim().toLowerCase();
    if (!key || seenNames.has(key)) continue;
    seenNames.add(key);
    merged.push(item);
  }

  merged.sort((a, b) => getDefaultOrderRank(a) - getDefaultOrderRank(b));

  allFood = merged;
  applyFoodFilters(true);
}

function filterFood(category, btn) {
  activeCategory = category;
  visibleLimit = 36;
  document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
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

  if (activeCategory !== 'All') {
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
    const collegeTitle = currentCol || 'All Colleges (Select College)';
    label.innerText = `${collegeTitle} • Showing ${Math.min(visibleLimit, filtered.length)} of ${filtered.length} products (${orderableCount} available first • unavailable in black & white)`;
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
    const colLabel = getSelectedCollege(activeCollege) || 'your selected college';
    grid.innerHTML = `<div class="panel" style="grid-column:1/-1; text-align:center;"><p class="muted">No products listed for ${escapeHtml(colLabel)} right now.</p></div>`;
    return;
  }

  grid.innerHTML = items.map(item => {
    const canOrder = Boolean(item.canOrder);
    const normCat = normalizeCategoryName(item.category);
    const safeImg = resolveProductImage(item.name, normCat, item.image);
    return `
      <article class="food-card ${canOrder ? '' : 'sold-out'}">
        <div class="food-img-wrap">
          <img src="${safeImg}" alt="${escapeHtml(item.name)}" loading="lazy" onerror="this.onerror=null;this.src='${getFallbackImageByName(item.name, normCat)}';" />
          <span class="cat-tag">${escapeHtml(normCat)}</span>
          ${item.isTop && canOrder ? `<span class="bestseller-tag">★ Top Seller</span>` : ''}
          ${canOrder
            ? `<span class="prep-tag">Available</span>`
            : `<div class="sold-out-banner">Unavailable</div>`}
        </div>
        <div class="food-info">
          <div class="shop-label">${escapeHtml(item.shopName)}</div>
          <h4>${escapeHtml(item.name)}</h4>
          <div class="food-bottom">
            <span class="price">₹${item.price}</span>
            ${canOrder
              ? `<button type="button" class="btn-primary" style="padding:7px 14px; font-size:0.84rem;" onclick="addToCart('${item._id}')">+ Add</button>`
              : `<button type="button" class="btn-disabled" disabled>Unavailable</button>`}
          </div>
        </div>
      </article>
    `;
  }).join('');
}

function addToCart(id) {
  const item = allFood.find(f => f._id === id);
  if (!item || !item.canOrder) {
    return showQuotaOrAuthNotice('This product is currently unavailable and cannot be ordered.', false);
  }
  if (isOwnShopItem(item)) {
    return showQuotaOrAuthNotice('You cannot buy products from your own shop as a customer.', false);
  }
  const cleanSellerId = item.sellerId || item.shopName || 'campus_store';
  const existingSellers = new Set(cart.map(c => c.sellerId).filter(Boolean));
  if (existingSellers.size > 0 && !existingSellers.has(cleanSellerId)) {
    return showQuotaOrAuthNotice('You can order from one shop at a time. Clear or checkout your current tray first.', false);
  }

  const existing = cart.find(c => c.foodId === id);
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
  updateMobileBar();
}

async function initiateCheckout() {
  if (!currentUser) return openAuthModal('login');
  if (!cart.length) return showQuotaOrAuthNotice('Please add available items first!', false);
  const hasOwnShopItems = cart.some(c => {
    const matched = allFood.find(f => f._id === c.foodId);
    return isOwnShopItem(matched || c);
  });
  if (hasOwnShopItems) {
    return showQuotaOrAuthNotice('Please remove items from your own shop before placing a customer order.', false);
  }
  const uniqueSellers = new Set(cart.map(c => c.sellerId).filter(Boolean));
  if (uniqueSellers.size > 1) {
    return showQuotaOrAuthNotice('Please keep items from a single shop per order.', false);
  }
  const currentCol = getSelectedCollege(activeCollege);
  if (!currentCol) return showQuotaOrAuthNotice('Please select your college from the top bar first!', false);
  const address = document.getElementById('delivery-address').value.trim();
  if (!address) return showQuotaOrAuthNotice('Please enter your Hostel Block & Room Number!', false);

  const selectedPayMode = document.querySelector('input[name="payMode"]:checked').value;

  if (selectedPayMode === 'COD') {
    await submitOrderToBackend('COD', null);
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
      return showQuotaOrAuthNotice(
        data.message || 'Could not generate UPI QR.',
        isQuotaLimitResponse(status, data.message)
      );
    }

    const qrApi = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(data.upiLink)}`;
    document.getElementById('upi-qr-img').src = qrApi;
    document.getElementById('upi-pay-amount').innerText = `₹${data.amount}`;
    document.getElementById('upi-merchant-id').innerText = data.upiId;
    document.getElementById('upi-deep-link').href = data.upiLink;
    document.getElementById('upi-utr-input').value = '';
    document.getElementById('upi-modal').classList.remove('hidden');
  } catch (err) {
    showQuotaOrAuthNotice('Error generating UPI QR: ' + err.message, false);
  }
}

async function confirmUtrOrder() {
  const utr = document.getElementById('upi-utr-input').value.trim();
  if (!/^\d{12}$/.test(utr)) {
    return showQuotaOrAuthNotice('Please enter exact 12-digit numeric UPI Transaction / UTR ID!', false);
  }
  await submitOrderToBackend('UPI_QR', utr);
}

async function submitOrderToBackend(paymentMethod, utrNumber) {
  const address = document.getElementById('delivery-address').value.trim();
  const nowMs = Date.now();
  const cleanItems = cart.map(c => ({
    foodId: String(c.foodId || ''),
    name: String(c.name || 'Item'),
    price: Number(c.price) || 0,
    quantity: Number(c.quantity) || 1,
    sellerId: String(c.sellerId || 'campus_store'),
    college: String(c.college || getSelectedCollege(activeCollege))
  }));
  const sellerIds = [...new Set(cleanItems.map(i => i.sellerId).filter(Boolean))];

  try {
    const res = await fetch(`${API_URL}/orders/place`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({
        customerId: getUserId(currentUser) || 'guest_customer',
        customerName: currentUser.name || 'Student',
        customerPhone: currentUser.phone || '',
        college: getSelectedCollege(activeCollege),
        deliveryAddress: address,
        items: cleanItems,
        sellerIds: sellerIds.length ? sellerIds : ['campus_store'],
        totalAmount: Number(pendingTotal) || 0,
        paymentMethod,
        utrNumber: utrNumber || null,
        placedAt: nowMs
      })
    });
    const { ok, status, data } = await parseJsonSafe(res);

    if (ok) {
      const createdId = data?._id || data?.order?._id;
      if (createdId) {
        orderStartTimes[createdId] = nowMs;
        saveLocalState();
      }
      showQuotaOrAuthNotice('Order placed! 2-minute cancel timer started.', false);
      cart = [];
      renderCart();
      closeModals();
      await loadOrders();
    } else {
      showQuotaOrAuthNotice(
        data.message || 'Could not place order.',
        isQuotaLimitResponse(status, data.message)
      );
    }
  } catch (err) {
    showQuotaOrAuthNotice('Order error: ' + err.message, false);
  }
}

function getStatusBadgeClass(status) {
  if (status === 'Pending Seller Approval') return 'badge-pending';
  if (status === 'Order Confirmed' || status === 'Delivered') return 'badge-confirmed';
  if (status === 'On the Way' || status === 'Preparing') return 'badge-way';
  if (status === 'Rejected by Seller' || status === 'Cancelled by Customer') return 'badge-rejected';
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
  const isRejectedOrCancelled = ['Rejected by Seller', 'Cancelled by Customer'].includes(status);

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
        <span class="tracker-order-id">Order #${escapeHtml(String(order?._id || '').slice(-5).toUpperCase())}</span>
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
  if (orderStartTimes[order._id]) return Number(orderStartTimes[order._id]);
  if (order.placedAt) {
    orderStartTimes[order._id] = Number(order.placedAt);
    saveLocalState();
    return Number(order.placedAt);
  }
  if (order.createdAt) {
    const parsed = Date.parse(order.createdAt);
    if (!Number.isNaN(parsed)) {
      orderStartTimes[order._id] = parsed;
      saveLocalState();
      return parsed;
    }
  }
  const now = Date.now();
  orderStartTimes[order._id] = now;
  saveLocalState();
  return now;
}

function getDeliveredTimestampMs(order) {
  if (orderDeliveredTimes[order._id]) return Number(orderDeliveredTimes[order._id]);
  const raw = order.deliveredAt || order.updatedAt;
  if (raw) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) {
      orderDeliveredTimes[order._id] = parsed;
      saveLocalState();
      return parsed;
    }
  }
  const now = Date.now();
  orderDeliveredTimes[order._id] = now;
  saveLocalState();
  return now;
}

function isOrderCurrentlyLive(order) {
  if (!order) return false;
  if (['Rejected by Seller', 'Cancelled by Customer'].includes(order.orderStatus)) {
    return false;
  }
  if (order.orderStatus === 'Delivered') {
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
    const order = latestOrdersCache.find(o => o._id === orderId);
    if (!order || ['Delivered', 'Rejected by Seller', 'Cancelled by Customer'].includes(order.orderStatus)) {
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
  const order = latestOrdersCache.find(o => o._id === orderId);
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
    await parseJsonSafe(res);
  } catch (err) {
    console.error('Cancel sync:', err);
  }

  order.orderStatus = 'Cancelled by Customer';
  renderCustomerOrders(latestOrdersCache);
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
  const orderId = order._id;
  const serverMsgs = Array.isArray(order.chat)
    ? order.chat
    : (Array.isArray(order.messages) ? order.messages : (Array.isArray(order.chatMessages) ? order.chatMessages : []));

  if (serverMsgs.length > 0) {
    const existingLocal = orderChats[orderId] || [];
    if (serverMsgs.length > existingLocal.length) {
      orderChats[orderId] = serverMsgs.map(m => ({
        sender: m.sender || m.senderName || m.role || 'User',
        text: m.text || m.message || '',
        time: m.time || m.createdAt || Date.now()
      }));
      saveLocalState();
    }
  }

  return `
    <div class="order-chat-box">
      <div class="chat-header-row">
        <span class="chat-title">💬 Order Chat</span>
        <span class="chat-live-pill">Realtime</span>
      </div>
      <div class="chat-messages" id="chat-list-${orderId}">${formatChatMessagesHtml(orderId, viewerRole)}</div>
      ${canSend ? `
        <div class="chat-input-row">
          <input type="text" id="chat-input-${orderId}" placeholder="Message seller about delivery..." onkeydown="if(event.key==='Enter'){event.preventDefault();sendOrderChat('${orderId}','${viewerRole}');}" />
          <button type="button" class="btn-primary chat-send-btn" onclick="sendOrderChat('${orderId}','${viewerRole}')">Send</button>
        </div>
      ` : ''}
      <div class="chat-whatsapp-footer">
        <button
          type="button"
          class="chat-whatsapp-link"
          onclick="openWhatsappForOrder('${escapeHtml(String(orderId))}')"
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
  const sorted = [...allOrders].sort((a, b) => getOrderTimestampMs(b) - getOrderTimestampMs(a));
  return sorted.slice(0, MAX_OLD_ORDERS);
}

function renderMyOrdersHistory(orders) {
  const modalList = document.getElementById('modal-customer-orders-list');
  if (!modalList) return;
  const historyList = (Array.isArray(orders) ? orders : []).slice(0, MAX_OLD_ORDERS);

  modalList.innerHTML = historyList.map(o => `
    <div class="order-card">
      <div class="order-top">
        <span>Order #${o._id.slice(-5).toUpperCase()} · ₹${o.totalAmount}</span>
        <span class="status-tag ${getStatusBadgeClass(o.orderStatus)}">${o.orderStatus}</span>
      </div>
      <p class="muted">${o.items.map(i => `${escapeHtml(i.name)} × ${i.quantity}`).join(', ')}</p>
      <p style="margin-top:8px; font-size:0.84rem;">
        Payment: <strong>${o.paymentMethod === 'COD' ? 'Cash on Delivery' : 'UPI QR'}</strong>
        ${o.utrNumber ? ` · Ref <span class="no-copy-utr" oncopy="return false">${maskUtr(o.utrNumber)}</span>` : ''}
        · <span class="paid-tag">${o.paymentStatus}</span>
      </p>
    </div>
  `).join('') || '<p class="muted">No orders in your history yet.</p>';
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

  const liveOrders = (Array.isArray(orders) ? orders : []).filter(isOrderCurrentlyLive);
  const nonTerminal = o => !['Delivered', 'Rejected by Seller', 'Cancelled by Customer'].includes(o.orderStatus);

  document.getElementById('customer-orders-list').innerHTML = liveOrders.map(o => {
    const remMs = nonTerminal(o) ? getRemainingCancelMs(o) : 0;
    const canCancel = remMs > 0;
    return `
      <div class="order-card">
        <div class="order-top">
          <span>Order #${o._id.slice(-5).toUpperCase()} · ₹${o.totalAmount}</span>
          <span class="status-tag ${getStatusBadgeClass(o.orderStatus)}">${o.orderStatus}</span>
        </div>
        <p class="muted">${o.items.map(i => `${escapeHtml(i.name)} × ${i.quantity}`).join(', ')}</p>
        ${renderOrderStatusStepper(o)}
        <p style="margin-top:8px; font-size:0.84rem;">
          Payment: <strong>${o.paymentMethod === 'COD' ? 'Cash on Delivery' : 'UPI QR'}</strong>
          ${o.utrNumber ? ` · Ref <span class="no-copy-utr" oncopy="return false">${maskUtr(o.utrNumber)}</span>` : ''}
          · <span class="paid-tag">${o.paymentStatus}</span>
        </p>
        ${canCancel ? `
          <div class="cancel-window-box" data-cancel-order-id="${o._id}">
            <span>Cancel window: <strong data-cancel-timer>${formatCountdown(remMs)}</strong> left</span>
            <button type="button" class="btn-cancel-order" onclick="cancelCustomerOrder('${o._id}')">Cancel Order</button>
          </div>
        ` : ''}
        ${renderChatBox(o, true, 'customer')}
      </div>
    `;
  }).join('') || '<p class="muted">No active live orders right now. Open <strong>My Orders</strong> in your profile menu for past orders.</p>';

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

  renderMyOrdersHistory(orders);
}

async function loadOrders() {
  if (!currentUser) return;
  try {
    const uid = getUserId(currentUser);
    const res = await fetch(`${API_URL}/orders?role=customer&userId=${encodeURIComponent(uid)}`, {
      headers: getAuthHeaders(false)
    });
    const { ok, data: orders } = await parseJsonSafe(res);
    if (!ok || !Array.isArray(orders)) return;

    const trimmedOrders = pruneOldestOrdersBeyondLimit(orders);
    latestOrdersCache = trimmedOrders;
    renderCustomerOrders(trimmedOrders);
  } catch (err) {
    console.error('Load orders error:', err);
  }
}

Object.assign(window, {
  openAuthModal,
  toggleRoleFields,
  closeModals,
  openRoleDashboard,
  openSellerRequestModal,
  submitBecomeSeller,
  handleGoogleSignIn,
  sendEmailVerificationLink,
  verifyEmailClickStatus,
  handleAuth,
  logout,
  filterFood,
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
  handleCollegeChange,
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
  clearSellerApplyPhoto,
  openLiveCameraCapture,
  captureLiveCameraFrame,
  closeLiveCameraModal,
  acceptAllCookiesAndCache,
  declineOptionalCookies
});