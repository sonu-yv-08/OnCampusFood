/**
 * Uploads all images in ../frontend/products/ to Appwrite Storage bucket "product-images"
 * with public read access (for web + Capacitor APK), then updates APPWRITE_PRODUCT_URLS
 * inside ../frontend/productImages.js.
 *
 * Run from backend/:
 *   node upload-product-images.js
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const sdk = require('node-appwrite');
const { InputFile } = require('node-appwrite/file');

const ENDPOINT = String(process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1').trim().replace(/\/+$/, '');
const PROJECT_ID = String(process.env.APPWRITE_PROJECT_ID || '').trim();
const API_KEY = String(process.env.APPWRITE_API_KEY || '').trim();
const BUCKET_ID = 'product-images';
const BUCKET_NAME = 'Product Images';

if (!PROJECT_ID || !API_KEY) {
  console.error('Missing APPWRITE_PROJECT_ID or APPWRITE_API_KEY in backend/.env');
  process.exit(1);
}

const FILE_TO_PRODUCT_KEYS = {
  // Priority 20 products
  'kurkure-masala-munch.jpg': 'kurkure masala munch',
  'kurkure-chilli-chatka.jpg': 'kurkure chilli chatka',
  'kurkure-naughty-tomato.jpg': 'kurkure naughty tomato',
  'thums-up.jpg': 'thums up',
  'sprite.jpg': 'sprite',
  'coca-cola.jpg': 'coca-cola',
  'fanta-orange.jpg': 'fanta orange',
  'maaza.jpg': 'maaza',
  'limca.jpg': 'limca',
  'lays-magic-masala.jpg': "lay's india's magic masala",
  'lays-cream-and-onion.jpg': "lay's cream & onion",
  'lays-spanish-tomato-tango.jpg': "lay's spanish tomato tango",
  'uncle-chipps-spicy-treat.jpg': 'uncle chipps spicy treat',
  'bingo-mad-angles.jpg': 'bingo mad angles achaari masti',
  'bingo-tedhe-medhe.jpg': 'bingo tedhe medhe',
  'pringles-original.jpg': 'pringles original',
  'oreo-vanilla.jpg': 'oreo original',
  'britannia-bourbon.jpg': 'britannia bourbon',
  'britannia-50-50.jpg': 'britannia 50-50',
  'good-day-butter.jpg': 'good day butter',
  'britannia-jim-jam.jpg': 'britannia jim jam',

  // Next 10 Chocolates (21–30)
  'cadbury-dairy-milk.jpg': 'cadbury dairy milk',
  'cadbury-5-star.jpg': 'cadbury 5 star',
  'cadbury-perk.jpg': 'cadbury perk',
  'kitkat.jpg': 'kitkat',
  'dairy-milk-silk.jpg': 'dairy milk silk',
  'cadbury-gems.jpg': 'cadbury gems',
  'nestle-munch.jpg': 'nestlé munch',
  'cadbury-fuse.jpg': 'cadbury fuse',
  'snickers.jpg': 'snickers',
  'dairy-milk-crackle.jpg': 'dairy milk crackle',

  // Remaining previous Top 15 items (31–40)
  'lays-classic-salted.jpg': "lay's classic salted chips (50g)",
  'parle-g-gold.jpg': 'parle-g gold biscuits pack',
  'dark-fantasy.jpg': 'sunfeast dark fantasy choco fills',
  'maggi-masala-noodles.jpg': 'maggi 2-minute masala noodles',
  'cheese-corn-maggi-bowl.jpg': 'cheese corn maggi bowl',
  'double-egg-roll.jpg': 'double egg roll',
  'paneer-tikka-roll.jpg': 'paneer tikka roll',
  'iced-cold-coffee.jpg': 'iced cold coffee (300ml)',
  'sting-energy-drink.jpg': 'sting energy drink (250ml)',
  'aloo-samosa.jpg': 'crispy aloo samosa (2 pcs)'
};

const client = new sdk.Client()
  .setEndpoint(ENDPOINT)
  .setProject(PROJECT_ID)
  .setKey(API_KEY);

const storage = new sdk.Storage(client);

async function ensureBucket() {
  try {
    await storage.getBucket(BUCKET_ID);
    console.log(`Using existing Appwrite bucket: ${BUCKET_ID}`);
  } catch (err) {
    if (err?.code === 404) {
      await storage.createBucket(
        BUCKET_ID,
        BUCKET_NAME,
        [sdk.Permission.read(sdk.Role.any())],
        false,
        true,
        5 * 1024 * 1024,
        ['jpg', 'jpeg', 'png', 'webp']
      );
      console.log(`Created Appwrite bucket: ${BUCKET_ID}`);
    } else {
      throw err;
    }
  }
}

const LEGACY_PRODUCT_ALIASES = {
  'kurkure masala munch (75g)': 'kurkure masala munch',
  "lay's india's magic masala (50g)": "lay's india's magic masala",
  'bingo! mad angles achaari masti': 'bingo mad angles achaari masti',
  'cadbury oreo vanilla creme biscuits': 'oreo original',
  'cadbury dairy milk silk': 'dairy milk silk'
};

async function listAllBucketFiles() {
  const all = [];
  let cursor = '';
  for (let page = 0; page < 20; page++) {
    const queries = [sdk.Query.limit(100)];
    if (cursor) queries.push(sdk.Query.cursorAfter(cursor));
    const res = await storage.listFiles(BUCKET_ID, queries);
    const files = Array.isArray(res?.files) ? res.files : [];
    all.push(...files);
    if (files.length < 100) break;
    const lastId = String(files[files.length - 1]?.$id || '').trim();
    if (!lastId || lastId === cursor) break;
    cursor = lastId;
  }
  return all;
}

async function main() {
  await ensureBucket();

  const productsDir = path.resolve(__dirname, '../frontend/products');
  const existingFiles = await listAllBucketFiles();
  const existingByName = new Map(existingFiles.map(f => [f.name, f]));

  const urlMap = {};
  for (const [filename, productKey] of Object.entries(FILE_TO_PRODUCT_KEYS)) {
    const filePath = path.join(productsDir, filename);
    if (!fs.existsSync(filePath)) {
      console.warn(`Skipping missing file: ${filename}`);
      continue;
    }

    let fileDoc = existingByName.get(filename);
    if (fileDoc) {
      console.log(`Already uploaded: ${filename} (${fileDoc.$id})`);
    } else {
      fileDoc = await storage.createFile(
        BUCKET_ID,
        sdk.ID.unique(),
        InputFile.fromPath(filePath, filename),
        [sdk.Permission.read(sdk.Role.any())]
      );
      existingByName.set(filename, fileDoc);
      console.log(`Uploaded: ${filename} -> ${fileDoc.$id}`);
    }

    const viewUrl = `${ENDPOINT}/storage/buckets/${BUCKET_ID}/files/${fileDoc.$id}/view?project=${PROJECT_ID}`;
    urlMap[productKey] = viewUrl;
  }

  for (const [aliasKey, canonicalKey] of Object.entries(LEGACY_PRODUCT_ALIASES)) {
    if (urlMap[canonicalKey]) {
      urlMap[aliasKey] = urlMap[canonicalKey];
    }
  }

  const productImagesJsPath = path.resolve(__dirname, '../frontend/productImages.js');
  let jsContent = fs.readFileSync(productImagesJsPath, 'utf8');
  const formatted = JSON.stringify(urlMap, null, 2);
  jsContent = jsContent.replace(
    /export const APPWRITE_PRODUCT_URLS = \{[\s\S]*?\};/,
    `export const APPWRITE_PRODUCT_URLS = ${formatted};`
  );
  fs.writeFileSync(productImagesJsPath, jsContent, 'utf8');
  console.log(`\nUpdated APPWRITE_PRODUCT_URLS in frontend/productImages.js (${Object.keys(urlMap).length} items).`);
}

main().catch(err => {
  console.error('Upload failed:', err.message || err);
  process.exit(1);
});
