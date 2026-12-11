import {
  sendFirebaseEmailLink,
  checkFirebaseEmailVerified,
  sendFirebasePasswordResetLink,
  verifyFirebasePasswordLogin,
  signInWithGooglePopup
} from './phoneAuth.js';

const isLocalHost =
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1';

const API_URL = isLocalHost
  ? 'http://localhost:5000/api'
  : '/api';

const OPENVERSE_API_URL = 'https://api.openverse.org/v1/images/';
const TWO_MIN_MS = 2 * 60 * 1000;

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
  pizza: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=600&q=80'
};

function isKurkureItem(name = '') {
  const n = name.toLowerCase();
  return n.includes('kurkure') || n.includes('kurekure') || n.includes('bhujia') || n.includes('namkeen') || n.includes('moong dal');
}

function getFallbackImageByName(name = '', category = '') {
  const n = name.toLowerCase();
  if (isKurkureItem(n)) return IMG_POOL.kurkure;
  if (n.includes('lay') || n.includes('chip') || n.includes('uncle chipps')) return IMG_POOL.chips;
  if (n.includes('nachos') || n.includes('doritos') || n.includes('mad angles') || n.includes('bingo')) return IMG_POOL.nachos;
  if (n.includes('fries') || n.includes('breadstick')) return IMG_POOL.fries;
  if (n.includes('samosa') || n.includes('bhature') || n.includes('chole')) return IMG_POOL.samosa;
  if (n.includes('momo')) return IMG_POOL.momos;
  if (n.includes('sandwich')) return IMG_POOL.sandwich;
  if (n.includes('burger')) return IMG_POOL.burger;
  if (n.includes('brownie')) return IMG_POOL.brownie;
  if (n.includes('dairy milk') || n.includes('kitkat') || n.includes('snickers') || n.includes('chocolate bar') || n.includes('silk')) return IMG_POOL.chocolate;
  if (n.includes('oreo') || n.includes('bourbon') || n.includes('hide & seek') || n.includes('dark fantasy') || n.includes('jim jam')) return IMG_POOL.biscuit;
  if (n.includes('biscuit') || n.includes('cookie') || n.includes('parle-g') || n.includes('good day') || n.includes('monaco') || n.includes('marie') || n.includes('little hearts')) return IMG_POOL.cookie;
  if (n.includes('cold coffee') || n.includes('kool') || n.includes('milk')) return IMG_POOL.coldCoffee;
  if (n.includes('shake')) return IMG_POOL.shake;
  if (n.includes('soda') || n.includes('lime')) return IMG_POOL.soda;
  if (n.includes('chai') || n.includes('tea')) return IMG_POOL.chai;
  if (n.includes('sting') || n.includes('cola') || n.includes('sprite') || n.includes('red bull') || n.includes('drink') || n.includes('can')) return IMG_POOL.coldDrink;
  if (n.includes('maggi') || n.includes('noodle') || n.includes('yippee')) return n.includes('bowl') ? IMG_POOL.maggiBowl : IMG_POOL.noodles;
  if (n.includes('roll') || n.includes('wrap')) return IMG_POOL.roll;
  if (n.includes('fried rice') || n.includes('rice')) return IMG_POOL.friedRice;
  if (n.includes('dosa')) return IMG_POOL.dosa;
  if (n.includes('idli')) return IMG_POOL.idli;
  if (n.includes('omelette') || n.includes('egg')) return IMG_POOL.omelette;
  if (n.includes('pizza')) return IMG_POOL.pizza;
  if (n.includes('paneer') || n.includes('masala') || n.includes('meal') || n.includes('bowl')) return IMG_POOL.curryMeal;

  if (category === 'Biscuits') return IMG_POOL.biscuit;
  if (category === 'Beverages') return IMG_POOL.coldDrink;
  if (category === 'Late Night') return IMG_POOL.noodles;
  if (category === 'Meals') return IMG_POOL.curryMeal;
  return IMG_POOL.chips;
}

let openverseCache = JSON.parse(localStorage.getItem('hb_openverse_cache')) || {};
const inflightOpenverse = new Map();

function saveOpenverseCache() {
  try {
    localStorage.setItem('hb_openverse_cache', JSON.stringify(openverseCache));
  } catch {
    // Ignore storage quota issues
  }
}

function buildSearchQuery(name = '', category = '') {
  const cleanName = name
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(75g|50g|250ml|300ml|2 pcs|3 pcs|8 pcs|7"|2 eggs|pack|combo|special|family)\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const lower = cleanName.toLowerCase();
  if (isKurkureItem(lower)) return '';
  if (lower.includes("lay's") || lower.includes('lays') || lower.includes('chips') || lower.includes('uncle chipps')) return 'potato chips';
  if (lower.includes('bingo') || lower.includes('mad angles') || lower.includes('doritos')) return 'nachos chips';
  if (lower.includes('oreo') || lower.includes('biscuit') || lower.includes('parle') || lower.includes('good day') || lower.includes('bourbon') || lower.includes('hide & seek') || lower.includes('dark fantasy') || lower.includes('jim jam') || lower.includes('monaco') || lower.includes('marie') || lower.includes('little hearts')) {
    return `${cleanName} cookies biscuits`;
  }
  if (lower.includes('cold coffee')) return 'iced cold coffee';
  if (lower.includes('sting') || lower.includes('cola') || lower.includes('sprite') || lower.includes('red bull')) return 'cold drink soda';
  if (lower.includes('maggi') || lower.includes('noodle') || lower.includes('yippee')) return 'instant noodles';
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

async function getFoodImage(foodName, category = '') {
  if (isKurkureItem(foodName)) {
    return IMG_POOL.kurkure;
  }
  return await getImageFromOpenverse(foodName, category);
}

function resolveProductImage(name = '', category = '', explicitImage = '') {
  if (isKurkureItem(name)) {
    return IMG_POOL.kurkure;
  }
  if (explicitImage && (explicitImage.startsWith('data:image/') || explicitImage.startsWith('http') || explicitImage.startsWith('/'))) {
    return explicitImage;
  }
  const query = buildSearchQuery(name, category);
  if (query && openverseCache[query]) {
    return openverseCache[query];
  }
  return getFallbackImageByName(name, category);
}

async function hydrateVisibleOpenverseImages(items) {
  const candidates = items.filter(
    item => !isKurkureItem(item.name) && !(item.image && item.image.startsWith('data:image/'))
  );
  if (!candidates.length) return;

  let anyUpdated = false;
  await Promise.all(
    candidates.map(async (item) => {
      const resolvedUrl = await getFoodImage(item.name, item.category);
      if (resolvedUrl && item.image !== resolvedUrl) {
        item.image = resolvedUrl;
        anyUpdated = true;
      }
    })
  );

  if (anyUpdated) {
    applyFoodFilters(false);
  }
}

let currentUser = JSON.parse(localStorage.getItem('hb_user')) || null;
let allFood = [];
let activeCategory = 'All';
let cart = [];
let authMode = 'login';
let pendingTotal = 0;
let uploadedDishDataUrl = '';
let visibleLimit = 36;
let latestOrdersCache = [];

// Email verification state for Sign Up gate
let isSignupEmailVerified = false;
let verifiedSignupUid = '';
let verifiedSignupEmail = '';
let verifyPollTimer = null;

let orderChats = JSON.parse(localStorage.getItem('hb_order_chats')) || {};
let orderStartTimes = JSON.parse(localStorage.getItem('hb_order_starts')) || {};
let settledPayouts = JSON.parse(localStorage.getItem('hb_settled_payouts')) || {};

function saveLocalState() {
  localStorage.setItem('hb_order_chats', JSON.stringify(orderChats));
  localStorage.setItem('hb_order_starts', JSON.stringify(orderStartTimes));
  localStorage.setItem('hb_settled_payouts', JSON.stringify(settledPayouts));
}

function getUserId(user) {
  return user?.id || user?._id || '';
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
  { _id: 'cat_top_1', name: 'Kurkure Masala Munch (75g)', price: 20, category: 'Snacks', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.kurkure },
  { _id: 'cat_top_2', name: "Lay's India's Magic Masala (50g)", price: 20, category: 'Snacks', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_3', name: "Lay's Classic Salted Chips (50g)", price: 20, category: 'Snacks', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_4', name: 'Bingo! Mad Angles Achaari Masti', price: 20, category: 'Snacks', shopName: 'Night Canteen', inStock: false, isTop: true, image: IMG_POOL.nachos },
  { _id: 'cat_top_5', name: 'Uncle Chipps Spicy Treat', price: 20, category: 'Snacks', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.chips },
  { _id: 'cat_top_6', name: 'Sting Energy Cold Drink (250ml)', price: 20, category: 'Beverages', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_7', name: 'Coca-Cola Chilled Can (300ml)', price: 40, category: 'Beverages', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_8', name: 'Sprite Cold Drink Can (300ml)', price: 40, category: 'Beverages', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_9', name: 'Iced Cold Coffee (300ml)', price: 60, category: 'Beverages', shopName: 'Campus Brews', inStock: false, isTop: true, image: IMG_POOL.coldCoffee },
  { _id: 'cat_top_10', name: 'Red Bull Cold Energy Can (250ml)', price: 125, category: 'Beverages', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.coldDrink },
  { _id: 'cat_top_11', name: 'Cadbury Oreo Vanilla Creme Biscuits', price: 30, category: 'Biscuits', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.biscuit },
  { _id: 'cat_top_12', name: 'Parle-G Gold Biscuits Pack', price: 20, category: 'Biscuits', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.cookie },
  { _id: 'cat_top_13', name: 'Sunfeast Dark Fantasy Choco Fills', price: 40, category: 'Biscuits', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.biscuit },
  { _id: 'cat_top_14', name: 'Good Day Butter Biscuits', price: 25, category: 'Biscuits', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.cookie },
  { _id: 'cat_top_15', name: 'Hide & Seek Chocolate Chip Biscuits', price: 30, category: 'Biscuits', shopName: 'Campus Mart', inStock: false, isTop: true, image: IMG_POOL.biscuit }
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
    { name: 'Maggi 2-Minute Masala Noodles', price: 45, category: 'Late Night', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Cheese Corn Maggi Bowl', price: 65, category: 'Late Night', shop: 'Night Canteen', img: IMG_POOL.maggiBowl },
    { name: 'Double Masala Maggi', price: 50, category: 'Late Night', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Egg Bhurji Maggi', price: 65, category: 'Late Night', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Yippee Magic Masala Noodles', price: 45, category: 'Late Night', shop: 'Night Canteen', img: IMG_POOL.noodles },
    { name: 'Bread Omelette (2 Eggs)', price: 45, category: 'Late Night', shop: 'Night Canteen', img: IMG_POOL.omelette },
    { name: 'Hot Chocolate Brownie', price: 70, category: 'Late Night', shop: 'Campus Brews', img: IMG_POOL.brownie },
    { name: 'Garlic Breadsticks with Dip', price: 75, category: 'Late Night', shop: 'Campus Slice', img: IMG_POOL.fries }
  ];

  const packVariants = ['', ' (Family Pack)', ' (Combo)', ' (Special)'];
  let idx = 16;
  for (let v = 0; v < packVariants.length && catalog.length < 150; v++) {
    for (let t = 0; t < templates.length && catalog.length < 150; t++) {
      const base = templates[t];
      const suffix = packVariants[v];
      const extraPrice = v === 1 ? 20 : v === 2 ? 25 : v === 3 ? 10 : 0;
      const itemName = `${base.name}${suffix}`;
      catalog.push({
        _id: `cat_item_${idx}`,
        name: itemName,
        price: base.price + extraPrice,
        category: base.category,
        shopName: base.shop,
        inStock: false,
        isTop: false,
        image: resolveProductImage(itemName, base.category, base.img)
      });
      idx++;
    }
  }
  return catalog;
}

function initApp() {
  updateUIByRole();
  fetchFood();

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
  }, 1000);

  setInterval(() => {
    if (!currentUser) return;
    if (currentUser.role === 'admin') loadAdminData();
    else loadOrders();
  }, 12000);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

function updateUIByRole() {
  const nav = document.getElementById('nav-actions');
  const custView = document.getElementById('customer-view');
  const sellView = document.getElementById('seller-view');
  const adminView = document.getElementById('admin-view');
  const mobileBar = document.getElementById('mobile-cart-bar');

  custView.classList.add('hidden');
  sellView.classList.add('hidden');
  adminView.classList.add('hidden');
  if (mobileBar) mobileBar.classList.add('hidden');

  if (!currentUser) {
    nav.innerHTML = `
      <button type="button" class="btn-primary nav-btn" onclick="openAuthModal('login')">Login</button>
      <button type="button" class="btn-primary nav-btn" onclick="openAuthModal('register')">Sign up</button>
    `;
    custView.classList.remove('hidden');
    updateMobileBar();
    return;
  }

  const becomeSellerBtn = currentUser.role === 'customer'
    ? `<button type="button" class="btn-outline nav-btn" onclick="openSellerRequestModal()">Become a Seller</button>`
    : '';

  nav.innerHTML = `
    <span style="font-size:0.84rem; color:var(--ink-secondary); margin-right:4px;">
      Hi, <strong style="color:var(--ink);">${escapeHtml(currentUser.name.split(' ')[0])}</strong>
    </span>
    ${becomeSellerBtn}
    <button type="button" class="btn-primary nav-btn" onclick="logout()">Logout</button>
  `;

  if (currentUser.role === 'customer') {
    custView.classList.remove('hidden');
    document.getElementById('delivery-address').value = `${currentUser.hostelTower || ''} ${currentUser.roomNumber || ''}`.trim();
    document.getElementById('customer-orders-section').classList.remove('hidden');
    updateMobileBar();
    loadOrders();
  } else if (currentUser.role === 'seller') {
    sellView.classList.remove('hidden');
    document.getElementById('seller-shop-badge').innerText = currentUser.shopName || 'Canteen';
    loadOrders();
  } else if (currentUser.role === 'admin') {
    adminView.classList.remove('hidden');
    loadAdminData();
  }
}

function openSellerRequestModal() {
  if (!currentUser) return openAuthModal('login');
  document.getElementById('req-shop-name').value = currentUser.shopName || '';
  document.getElementById('req-seller-phone').value = currentUser.phone || '';
  document.getElementById('seller-request-modal').classList.remove('hidden');
}

async function submitBecomeSeller(e) {
  e.preventDefault();
  if (!currentUser) return;

  const shopName = document.getElementById('req-shop-name').value.trim();
  const phone = document.getElementById('req-seller-phone').value.trim();
  if (!shopName) return alert('Please enter your Canteen / Shop Name!');
  if (!/^[6-9]\d{9}$/.test(phone) || /^(\d)\1{9}$/.test(phone)) {
    return alert('Enter a valid 10-digit Indian mobile number!');
  }

  const btn = document.getElementById('req-seller-submit');
  btn.disabled = true;
  btn.innerText = 'Submitting...';

  try {
    const uid = getUserId(currentUser);
    const res = await fetch(`${API_URL}/auth/request-seller/${uid}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopName, phone })
    });
    const { ok, data } = await parseJsonSafe(res);
    if (!ok) return alert(data.message || 'Could not submit request.');

    alert(data.message);
    closeModals();
    logout();
  } catch (err) {
    alert('Request Error: ' + err.message);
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
  const isCustomerPage = !currentUser || currentUser.role === 'customer';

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
  }, 4000);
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
  document.getElementById('auth-modal').classList.add('hidden');
  document.getElementById('upi-modal').classList.add('hidden');
  const sellerReqModal = document.getElementById('seller-request-modal');
  if (sellerReqModal) sellerReqModal.classList.add('hidden');
}

async function handleGoogleSignIn() {
  const gBtn = document.getElementById('google-signin-btn');
  const origHtml = gBtn ? gBtn.innerHTML : '';
  if (gBtn) {
    gBtn.disabled = true;
    gBtn.innerHTML = '<span>Signing in with Google...</span>';
  }

  try {
    const googleUser = await signInWithGooglePopup();
    if (!googleUser.email) {
      throw new Error('Google account email is not available.');
    }

    const isReg = authMode === 'register';
    const payload = {
      name: isReg ? (document.getElementById('auth-name')?.value.trim() || googleUser.name) : googleUser.name,
      email: googleUser.email,
      firebaseUid: googleUser.uid,
      role: isReg ? (document.getElementById('auth-role')?.value || 'customer') : 'customer',
      phone: isReg ? (document.getElementById('auth-phone')?.value.trim() || '') : '',
      hostelTower: isReg ? (document.getElementById('auth-tower')?.value.trim() || '') : '',
      roomNumber: isReg ? (document.getElementById('auth-room')?.value.trim() || '') : '',
      shopName: isReg ? (document.getElementById('auth-shop')?.value.trim() || '') : ''
    };

    const res = await fetch(`${API_URL}/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const { ok, data } = await parseJsonSafe(res);
    if (!ok) {
      return alert(data.message || 'Google sign-in failed.');
    }

    localStorage.setItem('hb_user', JSON.stringify(data.user));
    localStorage.setItem('hb_token', data.token);
    currentUser = data.user;
    closeModals();
    updateUIByRole();
    fetchFood();
  } catch (err) {
    if (err?.code === 'auth/popup-closed-by-user') return;
    alert('Google Sign-In Error: ' + (err.message || 'Could not sign in with Google.'));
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
    return alert('Please enter a valid Email address first!');
  }
  if (password.length < 6) {
    return alert('Please enter a Password (min 6 characters) first!');
  }

  const btn = document.getElementById('send-otp-btn');
  const hint = document.getElementById('otp-hint');
  btn.disabled = true;
  btn.innerText = 'Sending...';

  try {
    const res = await sendFirebaseEmailLink(email, password);
    if (res.emailVerified) {
      setSignupVerifiedConfirmed(res.uid, email);
      btn.innerText = 'Verified ✓';
    } else {
      hint.innerText = `Verification link sent to ${email}. Open your email (inbox/spam) and click the link.`;
      hint.style.color = 'var(--forest)';
      btn.innerText = 'Resend Link';
      startVerifyPolling();
    }
  } catch (err) {
    hint.innerText = err.message || 'Could not send verification link.';
    hint.style.color = 'var(--crimson)';
    btn.innerText = 'Send Verification Link';
    alert('Email Link Error: ' + (err.message || 'Could not send link.'));
  } finally {
    btn.disabled = false;
  }
}

async function verifyEmailClickStatus(silent = false) {
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;

  if (!email.includes('@')) {
    if (!silent) alert('Please enter your Email address first!');
    return false;
  }

  const checkBtn = document.getElementById('check-verify-btn');
  if (checkBtn && !silent) {
    checkBtn.disabled = true;
    checkBtn.innerText = 'Checking...';
  }

  try {
    const status = await checkFirebaseEmailVerified(email, password);
    if (status.emailVerified) {
      setSignupVerifiedConfirmed(status.uid, email);
      return true;
    }
    if (!silent) {
      alert('Not verified yet! Please click the verification link sent to your email first, then tap Check Status.');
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
      return alert('Please enter your registered Email Address!');
    }
    const submitBtn = document.getElementById('auth-submit-btn');
    submitBtn.disabled = true;
    submitBtn.innerText = 'Sending Reset Link...';

    try {
      await sendFirebasePasswordResetLink(email);
      alert(`Password reset link sent to ${email}! Open your email (check inbox/spam) and click the link to set your new password directly.`);
      openAuthModal('login');
      return;
    } catch (err) {
      return alert('Password Reset Error: ' + (err.message || 'Could not send password reset link.'));
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerText = 'Send Password Reset Link';
    }
  }

  if (authMode === 'login') {
    try {
      const fbLoginCheck = await verifyFirebasePasswordLogin(email, password);

      const res = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          firebasePasswordVerified: Boolean(fbLoginCheck.verified)
        })
      });
      const { ok, data } = await parseJsonSafe(res);
      if (!ok) return alert(data.message || 'Login failed.');

      const statusCheck = fbLoginCheck.verified
        ? fbLoginCheck
        : await checkFirebaseEmailVerified(email, password);

      if (statusCheck.emailVerified && !data.user.isEmailVerified) {
        data.user.isEmailVerified = true;
        fetch(`${API_URL}/auth/sync-email-verified`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email })
        }).catch(() => {});
      }

      localStorage.setItem('hb_user', JSON.stringify(data.user));
      localStorage.setItem('hb_token', data.token);
      currentUser = data.user;
      closeModals();
      updateUIByRole();
      fetchFood();
      return;
    } catch (err) {
      return alert('Login error: ' + err.message);
    }
  }

  const name = document.getElementById('auth-name').value.trim();
  const phone = document.getElementById('auth-phone').value.trim();
  const role = document.getElementById('auth-role').value;
  const hostelTower = document.getElementById('auth-tower').value.trim();
  const roomNumber = document.getElementById('auth-room').value.trim();
  const shopName = document.getElementById('auth-shop').value.trim();

  if (!name) return alert('Please enter your Full Name!');
  if (!/^[6-9]\d{9}$/.test(phone) || /^(\d)\1{9}$/.test(phone)) {
    return alert('Enter a valid 10-digit Indian mobile number!');
  }
  if (password.length < 6) {
    return alert('Password must be at least 6 characters!');
  }

  const verifiedNow = isSignupEmailVerified || await verifyEmailClickStatus(true);
  if (!verifiedNow) {
    resetSignupVerificationState();
    return alert('Please verify your email via the verification link first before creating your account!');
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
      firebaseUid: verifiedSignupUid || '',
      isEmailVerified: true,
      role,
      hostelTower,
      roomNumber,
      shopName
    };

    const res = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const { ok, data } = await parseJsonSafe(res);

    if (!ok) return alert(data.message || 'Registration failed.');

    alert(data.message || 'Registration successful!');
    openAuthModal('login');
  } catch (err) {
    alert('Registration Error: ' + (err.message || 'Could not complete registration.'));
  } finally {
    if (authMode === 'register' && isSignupEmailVerified) {
      submitBtn.disabled = false;
      submitBtn.innerText = 'Create Account';
    }
  }
}

function logout() {
  localStorage.removeItem('hb_user');
  localStorage.removeItem('hb_token');
  currentUser = null;
  cart = [];
  renderCart();
  updateUIByRole();
}

function handlePresetSelect() {
  const val = document.getElementById('food-preset').value;
  const nameInput = document.getElementById('food-name');
  const priceInput = document.getElementById('food-price');
  const catSelect = document.getElementById('food-category');

  if (!val || val === 'OTHER') {
    nameInput.value = '';
    priceInput.value = '';
    nameInput.focus();
    return;
  }

  const [presetName, presetPrice, presetCat] = val.split('|');
  nameInput.value = presetName;
  priceInput.value = presetPrice;
  if (presetCat) catSelect.value = presetCat;
}

function handleDishPhotoSelect(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    alert('Please select a valid image file (JPG, PNG, or WebP).');
    event.target.value = '';
    return;
  }

  document.getElementById('file-picker-title').innerText = file.name;
  document.getElementById('food-image').value = '';

  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const maxDim = 480;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      uploadedDishDataUrl = canvas.toDataURL('image/jpeg', 0.72);

      document.getElementById('dish-preview-img').src = uploadedDishDataUrl;
      document.getElementById('dish-preview-wrap').classList.remove('hidden');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function handleDishUrlInput() {
  const urlVal = document.getElementById('food-image').value.trim();
  if (urlVal) {
    uploadedDishDataUrl = '';
    document.getElementById('food-file').value = '';
    document.getElementById('file-picker-title').innerText = 'Choose Product Photo from Device';
    document.getElementById('dish-preview-img').src = urlVal;
    document.getElementById('dish-preview-wrap').classList.remove('hidden');
  } else if (!uploadedDishDataUrl) {
    document.getElementById('dish-preview-wrap').classList.add('hidden');
  }
}

function clearDishPhoto() {
  uploadedDishDataUrl = '';
  document.getElementById('food-file').value = '';
  document.getElementById('food-image').value = '';
  document.getElementById('file-picker-title').innerText = 'Choose Product Photo from Device';
  document.getElementById('dish-preview-wrap').classList.add('hidden');
}

function getDefaultOrderRank(item) {
  let baseRank = 2;
  if (item.isTop) {
    baseRank = 0;
  } else {
    const cat = (item.category || '').toLowerCase();
    const n = (item.name || '').toLowerCase();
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

  try {
    const res = await fetch(`${API_URL}/food`);
    const { ok, data } = await parseJsonSafe(res);
    if (ok && Array.isArray(data)) {
      sellerItems = data;
    }
  } catch (err) {
    console.error('Backend food fetch:', err);
  }

  const activeSellerNames = new Set(
    sellerItems
      .filter(s => s.inStock !== false)
      .map(s => (s.name || '').trim().toLowerCase())
  );

  const syncedCatalog = baseCatalog.map(catItem => {
    const isAvail = activeSellerNames.has(catItem.name.trim().toLowerCase());
    return {
      ...catItem,
      inStock: isAvail,
      isSellerAdded: false,
      canOrder: isAvail,
      image: resolveProductImage(catItem.name, catItem.category, catItem.image)
    };
  });

  const markedSellerItems = sellerItems.map(sItem => {
    const isAvail = sItem.inStock !== false;
    return {
      ...sItem,
      sellerId: sItem.sellerId || 'campus_store',
      inStock: isAvail,
      isSellerAdded: true,
      canOrder: isAvail,
      image: resolveProductImage(sItem.name, sItem.category, sItem.image)
    };
  });

  const merged = [...markedSellerItems, ...syncedCatalog];
  merged.sort((a, b) => getDefaultOrderRank(a) - getDefaultOrderRank(b));

  allFood = merged;
  applyFoodFilters(true);
  if (currentUser?.role === 'seller') renderSellerMenu(markedSellerItems);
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
  let filtered = activeCategory === 'All' ? allFood : allFood.filter(f => f.category === activeCategory);
  if (q) {
    filtered = filtered.filter(f =>
      f.name.toLowerCase().includes(q) ||
      (f.shopName || '').toLowerCase().includes(q) ||
      (f.category || '').toLowerCase().includes(q)
    );
  }

  const label = document.getElementById('catalog-count-label');
  if (label) {
    const orderableCount = filtered.filter(i => i.canOrder).length;
    label.innerText = `Showing ${Math.min(visibleLimit, filtered.length)} of ${filtered.length} products (${orderableCount} available first • unavailable in black & white)`;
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
    grid.innerHTML = '<div class="panel" style="grid-column:1/-1; text-align:center;"><p class="muted">No products match your search right now.</p></div>';
    return;
  }

  grid.innerHTML = items.map(item => {
    const canOrder = Boolean(item.canOrder);
    const safeImg = resolveProductImage(item.name, item.category, item.image);
    return `
      <article class="food-card ${canOrder ? '' : 'sold-out'}">
        <div class="food-img-wrap">
          <img src="${safeImg}" alt="${escapeHtml(item.name)}" loading="lazy" onerror="this.onerror=null;this.src='${getFallbackImageByName(item.name, item.category)}';" />
          <span class="cat-tag">${escapeHtml(item.category)}</span>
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
    return alert('This product is currently unavailable and cannot be ordered.');
  }
  const cleanSellerId = item.sellerId || item.shopName || 'campus_store';
  const existing = cart.find(c => c.foodId === id);
  if (existing) {
    existing.quantity += 1;
  } else {
    cart.push({
      foodId: item._id,
      name: item.name,
      price: item.price,
      quantity: 1,
      sellerId: cleanSellerId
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
  if (!cart.length) return alert('Please add available items first!');
  const address = document.getElementById('delivery-address').value.trim();
  if (!address) return alert('Please enter your Hostel Block & Room Number!');

  const selectedPayMode = document.querySelector('input[name="payMode"]:checked').value;

  if (selectedPayMode === 'COD') {
    await submitOrderToBackend('COD', null);
    return;
  }

  try {
    const res = await fetch(`${API_URL}/orders/generate-upi`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: pendingTotal })
    });
    const { ok, data } = await parseJsonSafe(res);
    if (!ok) return alert(data.message || 'Could not generate UPI QR.');

    const qrApi = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(data.upiLink)}`;
    document.getElementById('upi-qr-img').src = qrApi;
    document.getElementById('upi-pay-amount').innerText = `₹${data.amount}`;
    document.getElementById('upi-merchant-id').innerText = data.upiId;
    document.getElementById('upi-deep-link').href = data.upiLink;
    document.getElementById('upi-utr-input').value = '';
    document.getElementById('upi-modal').classList.remove('hidden');
  } catch (err) {
    alert('Error generating UPI QR: ' + err.message);
  }
}

async function confirmUtrOrder() {
  const utr = document.getElementById('upi-utr-input').value.trim();
  if (!/^\d{12}$/.test(utr)) {
    return alert('Please enter exact 12-digit numeric UPI Transaction / UTR ID!');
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
    sellerId: String(c.sellerId || 'campus_store')
  }));
  const sellerIds = [...new Set(cleanItems.map(i => i.sellerId).filter(Boolean))];

  try {
    const res = await fetch(`${API_URL}/orders/place`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerId: getUserId(currentUser) || 'guest_customer',
        customerName: currentUser.name || 'Student',
        customerPhone: currentUser.phone || '',
        deliveryAddress: address,
        items: cleanItems,
        sellerIds: sellerIds.length ? sellerIds : ['campus_store'],
        totalAmount: Number(pendingTotal) || 0,
        paymentMethod,
        utrNumber: utrNumber || null,
        placedAt: nowMs
      })
    });
    const { ok, data } = await parseJsonSafe(res);

    if (ok) {
      const createdId = data?._id || data?.order?._id;
      if (createdId) {
        orderStartTimes[createdId] = nowMs;
        saveLocalState();
      }
      alert('Order placed! 2-minute cancel timer started. You can chat with the seller below.');
      cart = [];
      renderCart();
      closeModals();
      await loadOrders();
    } else {
      alert(data.message || 'Could not place order.');
    }
  } catch (err) {
    alert('Order error: ' + err.message);
  }
}

async function addFoodItem(e) {
  e.preventDefault();
  const btn = document.getElementById('publish-dish-btn');
  const dishName = document.getElementById('food-name').value.trim();
  const dishPrice = Number(document.getElementById('food-price').value);
  const dishCategory = document.getElementById('food-category').value;
  const isAvailable = document.getElementById('food-available').checked;

  if (!dishName || dishPrice <= 0) {
    return alert('Please enter a valid product name and price!');
  }

  btn.disabled = true;
  btn.innerText = 'Publishing...';

  try {
    const rawImageInput = uploadedDishDataUrl || document.getElementById('food-image').value.trim();
    const resolvedUrl = rawImageInput || await getFoodImage(dishName, dishCategory);
    const finalImage = resolveProductImage(dishName, dishCategory, resolvedUrl);
    const payload = {
      sellerId: getUserId(currentUser) || 'seller_default',
      shopName: currentUser.shopName || currentUser.name || 'Campus Kitchen',
      name: dishName,
      price: dishPrice,
      category: dishCategory,
      inStock: Boolean(isAvailable),
      image: finalImage
    };
    const res = await fetch(`${API_URL}/food/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const { ok, data } = await parseJsonSafe(res);
    if (!ok) {
      return alert(data.message || 'Could not add product.');
    }
    e.target.reset();
    document.getElementById('food-available').checked = true;
    clearDishPhoto();
    fetchFood();
  } catch (err) {
    alert('Error publishing product: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.innerText = '+ Publish Product to Store';
  }
}

function renderSellerMenu(backendItems = []) {
  const uid = getUserId(currentUser);
  const myItems = backendItems.filter(f => f.sellerId === uid);
  document.getElementById('seller-menu-list').innerHTML = myItems.map(item => `
    <div class="cart-row" style="${item.inStock === false ? 'opacity:0.65; filter:grayscale(100%);' : ''}">
      <div>
        <strong>${escapeHtml(item.name)}</strong>
        <span class="muted"> · ₹${item.price}</span>
      </div>
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn-sm" onclick="toggleStock('${item._id}')">${item.inStock !== false ? 'Available' : 'Unavailable'}</button>
        <button type="button" class="btn-sm" onclick="deleteFood('${item._id}')">Delete</button>
      </div>
    </div>
  `).join('') || '<p class="muted">No products added yet.</p>';
}

async function toggleStock(id) {
  await fetch(`${API_URL}/food/toggle/${id}`, { method: 'PUT' });
  fetchFood();
}

async function deleteFood(id) {
  await fetch(`${API_URL}/food/${id}`, { method: 'DELETE' });
  fetchFood();
}

function getStatusBadgeClass(status) {
  if (status === 'Pending Seller Approval') return 'badge-pending';
  if (status === 'Order Confirmed' || status === 'Delivered') return 'badge-confirmed';
  if (status === 'On the Way' || status === 'Preparing') return 'badge-way';
  if (status === 'Rejected by Seller' || status === 'Cancelled by Customer') return 'badge-rejected';
  return '';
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
    return alert('The 2-minute cancellation window for this order has expired.');
  }

  try {
    const res = await fetch(`${API_URL}/orders/status/${orderId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderStatus: 'Cancelled by Customer' })
    });
    await parseJsonSafe(res);
  } catch (err) {
    console.error('Cancel sync:', err);
  }

  order.orderStatus = 'Cancelled by Customer';
  renderCustomerOrders(latestOrdersCache);
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function refreshOrderChatDom(orderId) {
  const listEl = document.getElementById(`chat-list-${orderId}`);
  if (!listEl) return;
  const msgs = orderChats[orderId] || [];
  listEl.innerHTML = msgs.length
    ? msgs.map(m => `<div class="chat-bubble"><strong>${escapeHtml(m.sender)}:</strong> ${escapeHtml(m.text)}</div>`).join('')
    : `<div class="muted" style="font-size:0.76rem;">No messages yet in this order.</div>`;
  listEl.scrollTop = listEl.scrollHeight;
}

function renderChatBox(order, canSend) {
  const orderId = order._id;
  const serverMsgs = Array.isArray(order.chat) ? order.chat : (Array.isArray(order.messages) ? order.messages : []);
  if (serverMsgs.length > 0) {
    const existingLocal = orderChats[orderId] || [];
    if (serverMsgs.length >= existingLocal.length) {
      orderChats[orderId] = serverMsgs.map(m => ({
        sender: m.sender || m.role || 'User',
        text: m.text || m.message || '',
        time: m.time || Date.now()
      }));
      saveLocalState();
    }
  }

  const msgs = orderChats[orderId] || [];
  const listHtml = msgs.length
    ? msgs.map(m => `<div class="chat-bubble"><strong>${escapeHtml(m.sender)}:</strong> ${escapeHtml(m.text)}</div>`).join('')
    : `<div class="muted" style="font-size:0.76rem;">No messages yet in this order.</div>`;

  return `
    <div class="order-chat-box">
      <div class="muted" style="font-size:0.75rem; font-weight:700; margin-bottom:4px;">Order Chat</div>
      <div class="chat-messages" id="chat-list-${orderId}">${listHtml}</div>
      ${canSend ? `
        <div class="chat-input-row">
          <input type="text" id="chat-input-${orderId}" placeholder="Type message..." onkeydown="if(event.key==='Enter'){event.preventDefault();sendOrderChat('${orderId}');}" />
          <button type="button" class="btn-sm" onclick="sendOrderChat('${orderId}')">Send</button>
        </div>
      ` : ''}
    </div>
  `;
}

async function sendOrderChat(orderId) {
  const input = document.getElementById(`chat-input-${orderId}`);
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;

  const firstName = currentUser?.name ? currentUser.name.split(' ')[0] : 'User';
  const roleName = currentUser?.role || 'member';
  const senderLabel = `${firstName} (${roleName})`;

  if (!Array.isArray(orderChats[orderId])) {
    orderChats[orderId] = [];
  }
  orderChats[orderId].push({ sender: senderLabel, text, time: Date.now() });
  saveLocalState();
  input.value = '';
  refreshOrderChatDom(orderId);

  try {
    await fetch(`${API_URL}/orders/${orderId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: senderLabel, text })
    });
  } catch {
    // Local chat persistence already saved
  }
}

function renderCustomerOrders(orders) {
  const nonTerminal = o => !['Delivered', 'Rejected by Seller', 'Cancelled by Customer'].includes(o.orderStatus);
  document.getElementById('customer-orders-list').innerHTML = orders.map(o => {
    const remMs = nonTerminal(o) ? getRemainingCancelMs(o) : 0;
    const canCancel = remMs > 0;
    return `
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
        ${canCancel ? `
          <div class="cancel-window-box" data-cancel-order-id="${o._id}">
            <span>Cancel window: <strong data-cancel-timer>${formatCountdown(remMs)}</strong> left</span>
            <button type="button" class="btn-cancel-order" onclick="cancelCustomerOrder('${o._id}')">Cancel Order</button>
          </div>
        ` : ''}
        ${renderChatBox(o, true)}
      </div>
    `;
  }).join('') || '<p class="muted">No orders placed yet.</p>';
}

function renderSellerOrders(orders) {
  document.getElementById('seller-orders-list').innerHTML = orders.map(o => `
    <div class="order-card">
      <div class="order-top">
        <span>${escapeHtml(o.customerName)} · ${escapeHtml(o.deliveryAddress)}</span>
        <span class="status-tag ${getStatusBadgeClass(o.orderStatus)}">${o.orderStatus}</span>
      </div>
      <p class="muted" style="font-size:0.82rem;">Phone: <strong>${escapeHtml(o.customerPhone)}</strong></p>
      <p style="margin-top:6px;">${o.items.map(i => `${escapeHtml(i.name)} × ${i.quantity}`).join(', ')} — <strong>₹${o.totalAmount}</strong></p>
      <p style="margin-top:6px; font-size:0.85rem;">
        Mode: <strong>${o.paymentMethod}</strong> · 
        ${o.utrNumber ? `UTR: <span class="no-copy-utr" oncopy="return false" oncontextmenu="return false">${o.utrNumber}</span> · ` : ''}
        <span class="paid-tag">${o.paymentStatus}</span>
      </p>
      ${o.orderStatus === 'Pending Seller Approval' ? `
        <div style="margin-top:12px; display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn-primary" style="background:var(--forest); border-color:#0F5A2B; padding:7px 14px; font-size:0.82rem;" 
            onclick="updateOrder('${o._id}', 'Order Confirmed', '${o.paymentMethod === 'UPI_QR' ? 'Verified & Paid' : 'COD Pending'}')">
            Accept Order
          </button>
          <button type="button" class="btn-sm" style="background:var(--crimson-tint); color:var(--crimson); border-color:transparent;" 
            onclick="updateOrder('${o._id}', 'Rejected by Seller', 'Rejected')">
            Reject Order
          </button>
        </div>
      ` : ''}
      ${['Order Confirmed', 'Preparing', 'On the Way'].includes(o.orderStatus) ? `
        <div style="margin-top:12px; display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn-sm" onclick="updateOrder('${o._id}', 'Preparing')">Preparing</button>
          <button type="button" class="btn-sm" onclick="updateOrder('${o._id}', 'On the Way')">On the Way</button>
          <button type="button" class="btn-dark" style="padding:6px 12px; font-size:0.8rem;" onclick="updateOrder('${o._id}', 'Delivered')">Mark Delivered</button>
        </div>
      ` : ''}
      ${renderChatBox(o, true)}
    </div>
  `).join('') || '<p class="muted">No incoming orders yet.</p>';
}

async function loadOrders() {
  if (!currentUser) return;
  try {
    const uid = getUserId(currentUser);
    const res = await fetch(`${API_URL}/orders?role=${currentUser.role}&userId=${uid}`);
    const { ok, data: orders } = await parseJsonSafe(res);
    if (!ok || !Array.isArray(orders)) return;

    latestOrdersCache = orders;
    if (currentUser.role === 'customer') renderCustomerOrders(orders);
    else if (currentUser.role === 'seller') renderSellerOrders(orders);
  } catch (err) {
    console.error('Load orders error:', err);
  }
}

async function updateOrder(orderId, orderStatus, paymentStatus) {
  const body = {};
  if (orderStatus) body.orderStatus = orderStatus;
  if (paymentStatus) body.paymentStatus = paymentStatus;

  await fetch(`${API_URL}/orders/status/${orderId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (currentUser.role === 'admin') loadAdminData();
  else loadOrders();
}

function markPayoutSettled(orderId) {
  settledPayouts[orderId] = true;
  saveLocalState();
  loadAdminData();
}

async function loadAdminData() {
  try {
    const [usersRes, ordersRes] = await Promise.all([
      fetch(`${API_URL}/auth/users`),
      fetch(`${API_URL}/orders?role=admin`)
    ]);
    const usersParsed = await parseJsonSafe(usersRes);
    const ordersParsed = await parseJsonSafe(ordersRes);
    const users = Array.isArray(usersParsed.data) ? usersParsed.data : [];
    const orders = Array.isArray(ordersParsed.data) ? ordersParsed.data : [];

    const pendingSellers = users.filter(u => u.role === 'seller' && !u.isApproved);
    const approvedSellers = users.filter(u => u.role === 'seller' && u.isApproved);
    const customers = users.filter(u => u.role === 'customer');
    const allSellers = users.filter(u => u.role === 'seller');

    const onlineOrders = orders.filter(o => o.paymentMethod === 'UPI_QR' && o.orderStatus !== 'Cancelled by Customer');
    const onlinePoolTotal = onlineOrders
      .filter(o => !settledPayouts[o._id])
      .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

    document.getElementById('stat-online-pool').innerText = `Online Payments in Admin Pool: ₹${onlinePoolTotal}`;
    document.getElementById('stat-sellers').innerText = `Sellers: ${allSellers.length}`;

    const pendingHtml = pendingSellers.map(u => `
      <div class="admin-user-card">
        <div class="admin-user-meta">
          <strong>${escapeHtml(u.shopName || u.name)}</strong>
          <span class="role-chip pending">Pending Request</span><br>
          <small class="muted">${escapeHtml(u.name)} · ${escapeHtml(u.email)}${u.phone ? ` · ${escapeHtml(u.phone)}` : ''}</small>
        </div>
        <div class="admin-action-group">
          <button type="button" class="btn-action accept" onclick="acceptSellerRequest('${u._id}')">Accept</button>
          <button type="button" class="btn-action reject" onclick="rejectSellerRequest('${u._id}', '${escapeHtml(u.name)}')">Reject</button>
        </div>
      </div>
    `).join('') || '<p class="muted" style="font-size:0.84rem;">No pending seller requests.</p>';

    const activeSellersHtml = approvedSellers.map(u => `
      <div class="admin-user-card">
        <div class="admin-user-meta">
          <strong>${escapeHtml(u.shopName || u.name)}</strong>
          <span class="role-chip active-seller">Active Seller</span><br>
          <small class="muted">${escapeHtml(u.name)} · ${escapeHtml(u.email)}${u.phone ? ` · ${escapeHtml(u.phone)}` : ''}</small>
        </div>
        <div class="admin-action-group">
          <button type="button" class="btn-action suspend" onclick="toggleSellerSuspend('${u._id}', true)" title="Temporarily pause seller & mark menu unavailable">
            Suspend
          </button>
          <button type="button" class="btn-action demote" onclick="removeSellerToCustomer('${u._id}', '${escapeHtml(u.name)}')" title="Switch user role back to Customer">
            Make Customer
          </button>
        </div>
      </div>
    `).join('') || '<p class="muted" style="font-size:0.84rem;">No active sellers right now.</p>';

    // Also show sellers that were suspended via toggleSellerSuspend (role === 'seller' && !isApproved)
    // Note: pendingSellers are already shown above; if an admin wants to re-activate a suspended seller:
    const suspendedOnlyHtml = pendingSellers.length ? '' : '';

    const customersHtml = customers.map(u => `
      <div class="admin-user-card">
        <div class="admin-user-meta">
          <strong>${escapeHtml(u.name)}</strong>
          <span class="role-chip customer">Customer</span><br>
          <small class="muted">${escapeHtml(u.email)}${u.phone ? ` · ${escapeHtml(u.phone)}` : ''}</small>
        </div>
        <div class="admin-action-group">
          <button type="button" class="btn-action promote" onclick="promoteCustomerToSeller('${u._id}', '${escapeHtml(u.name)}')">
            Make Seller
          </button>
        </div>
      </div>
    `).join('') || '<p class="muted" style="font-size:0.84rem;">No customers registered yet.</p>';

    document.getElementById('admin-users-list').innerHTML = `
      <div class="admin-group-title">Pending Seller Requests</div>
      ${pendingHtml}
      ${suspendedOnlyHtml}
      <div class="admin-group-title" style="margin-top:18px;">Approved Sellers</div>
      ${activeSellersHtml}
      <div class="admin-group-title" style="margin-top:18px;">Students (Customers)</div>
      ${customersHtml}
    `;

    document.getElementById('admin-orders-list').innerHTML = onlineOrders.map(o => {
      const settled = Boolean(settledPayouts[o._id]);
      return `
        <div class="order-card">
          <div class="order-top">
            <span>Order #${o._id.slice(-5).toUpperCase()} · Online ₹${o.totalAmount}</span>
            <span class="status-tag ${settled ? 'badge-confirmed' : 'badge-pending'}">${settled ? 'Sent to Seller' : 'In Admin Account'}</span>
          </div>
          <p class="muted" style="font-size:0.82rem;">
            Student: <strong>${escapeHtml(o.customerName)}</strong> (${escapeHtml(o.deliveryAddress)})
            ${o.utrNumber ? ` · UTR: <span class="no-copy-utr" oncopy="return false">${o.utrNumber}</span>` : ''}
          </p>
          ${!settled ? `
            <div style="margin-top:8px;">
              <button type="button" class="btn-sm" style="background:var(--forest-tint); color:var(--forest); border-color:transparent;" onclick="markPayoutSettled('${o._id}')">
                Mark Paid to Seller
              </button>
            </div>
          ` : ''}
          ${renderChatBox(o, false)}
        </div>
      `;
    }).join('') || '<p class="muted">No online payments recorded yet.</p>';
  } catch (err) {
    console.error('Admin load error:', err);
  }
}

async function acceptSellerRequest(id) {
  await fetch(`${API_URL}/auth/approve-seller/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isApproved: true })
  });
  loadAdminData();
  fetchFood();
}

async function rejectSellerRequest(id, name) {
  if (!confirm(`Reject seller request for ${name}? They will remain an active Customer.`)) return;
  await fetch(`${API_URL}/auth/set-role/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'customer', reason: 'rejected' })
  });
  loadAdminData();
  fetchFood();
}

async function toggleSellerSuspend(id, suspend) {
  await fetch(`${API_URL}/auth/approve-seller/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isApproved: !suspend })
  });
  loadAdminData();
  fetchFood();
}

async function removeSellerToCustomer(id, name) {
  if (!confirm(`Convert ${name} from Seller back to Customer (Student)? Their account stays active as a customer.`)) return;
  const res = await fetch(`${API_URL}/auth/set-role/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'customer', reason: 'demoted' })
  });
  const { ok, data } = await parseJsonSafe(res);
  if (!ok) return alert(data.message || 'Could not update role.');
  alert(data.message || 'Converted back to Customer.');
  loadAdminData();
  fetchFood();
}

async function promoteCustomerToSeller(id, name) {
  const shopName = prompt(`Enter Shop / Canteen Name for ${name}:`, `${name}'s Kitchen`);
  if (!shopName || !shopName.trim()) return;
  const res = await fetch(`${API_URL}/auth/set-role/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'seller', shopName: shopName.trim() })
  });
  const { ok, data } = await parseJsonSafe(res);
  if (!ok) return alert(data.message || 'Could not promote user.');
  alert(data.message || 'User promoted to Seller.');
  loadAdminData();
  fetchFood();
}

Object.assign(window, {
  openAuthModal,
  toggleRoleFields,
  closeModals,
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
  handlePresetSelect,
  handleDishPhotoSelect,
  handleDishUrlInput,
  clearDishPhoto,
  addFoodItem,
  toggleStock,
  deleteFood,
  cancelCustomerOrder,
  sendOrderChat,
  updateOrder,
  markPayoutSettled,
  acceptSellerRequest,
  rejectSellerRequest,
  toggleSellerSuspend,
  removeSellerToCustomer,
  promoteCustomerToSeller
});