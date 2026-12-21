'use strict';

/**
 * Copies ONLY clean static web assets from frontend/ into frontend/www/ for Capacitor.
 * Strictly excludes node_modules, android, ios, www, scripts, package*.json, and capacitor config.
 */
const fs = require('fs');
const path = require('path');

const frontendDir = path.resolve(__dirname, '..');
const outDir = path.join(frontendDir, 'www');

const EXCLUDED_NAMES = new Set([
  'node_modules',
  'android',
  'ios',
  'www',
  'scripts',
  'package.json',
  'package-lock.json',
  'capacitor.config.json',
  'capacitor.config.ts',
  'capacitor.config.js',
  '.git',
  '.DS_Store'
]);

const ALLOWED_EXTS = new Set([
  '.html',
  '.css',
  '.js',
  '.mjs',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.ico',
  '.xml',
  '.txt',
  '.woff',
  '.woff2'
]);

function copyRecursive(src, dest) {
  const entries = fs.readdirSync(src, { withFileTypes: true });
  fs.mkdirSync(dest, { recursive: true });

  for (const entry of entries) {
    if (EXCLUDED_NAMES.has(entry.name) && src === frontendDir) continue;
    if (entry.name.startsWith('.')) continue;

    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTS.has(ext)) continue;
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

if (fs.existsSync(outDir)) {
  fs.rmSync(outDir, { recursive: true, force: true });
}
copyRecursive(frontendDir, outDir);

const countFiles = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).reduce((acc, e) => {
    const p = path.join(dir, e.name);
    return acc + (e.isDirectory() ? countFiles(p) : 1);
  }, 0);

console.log(`Prepared frontend/www cleanly (${countFiles(outDir)} files).`);
