import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';

const isLocalHost =
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1';

const API_URL = isLocalHost ? 'http://localhost:5000/api' : '/api';

let authInstance = null;

async function getFirebaseAuth() {
  if (authInstance) return authInstance;

  const res = await fetch(`${API_URL}/auth/firebase-config`);
  if (!res.ok) {
    throw new Error('Could not load Firebase config from server.');
  }
  const firebaseConfig = await res.json();
  if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
    throw new Error('Firebase environment variables are missing on server.');
  }

  const app = initializeApp(firebaseConfig);
  authInstance = getAuth(app);
  return authInstance;
}

export async function sendFirebaseEmailLink(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const pass = String(password || '');

  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid Email Address first!');
  }
  if (pass.length < 6) {
    throw new Error('Password must be at least 6 characters to send verification link!');
  }

  const auth = await getFirebaseAuth();
  let userCredential;
  try {
    userCredential = await createUserWithEmailAndPassword(auth, cleanEmail, pass);
  } catch (err) {
    if (err.code === 'auth/email-already-in-use') {
      userCredential = await signInWithEmailAndPassword(auth, cleanEmail, pass);
    } else {
      throw err;
    }
  }

  await sendEmailVerification(userCredential.user);
  return {
    uid: userCredential.user.uid,
    emailVerified: Boolean(userCredential.user.emailVerified)
  };
}

export async function checkFirebaseEmailVerified(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const pass = String(password || '');
  const auth = await getFirebaseAuth();

  if (auth.currentUser && auth.currentUser.email?.toLowerCase() === cleanEmail) {
    await auth.currentUser.reload();
    return {
      uid: auth.currentUser.uid,
      emailVerified: Boolean(auth.currentUser.emailVerified)
    };
  }

  if (pass.length >= 6) {
    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, pass);
      await cred.user.reload();
      return {
        uid: cred.user.uid,
        emailVerified: Boolean(cred.user.emailVerified)
      };
    } catch {
      // Ignore if not yet created in Firebase Auth
    }
  }

  return {
    uid: auth.currentUser?.uid || '',
    emailVerified: Boolean(auth.currentUser?.emailVerified)
  };
}