const admin = require('firebase-admin');
const { getFirestore } = require('firebase-admin/firestore');
const fs = require('fs');
const path = require('path');

const keyPath = path.join(__dirname, 'serviceAccountKey.json');
const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf8'));

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

// Yahan quotes ke andar apna exact database naam likhein (jaise 'hostel-db')
const db = getFirestore('hostel-08');

console.log('✅ Firebase Firestore Connected Successfully');

module.exports = { admin, db };