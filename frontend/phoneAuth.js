import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  sendEmailVerification
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';

const firebaseConfig = {
  apiKey: 'YOUR_FIREBASE_WEB_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID'
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

let confirmationResult = null;

function ensureRecaptcha() {
  if (!window.recaptchaVerifier) {
    window.recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
      size: 'invisible'
    });
  }
  return window.recaptchaVerifier;
}

export async function sendPhoneOtp(tenDigitPhone) {
  const cleanPhone = String(tenDigitPhone || '').replace(/\D/g, '');
  if (!/^[6-9]\d{9}$/.test(cleanPhone) || /^(\d)\1{9}$/.test(cleanPhone)) {
    throw new Error('Enter a valid 10-digit Indian mobile number (starting with 6-9)!');
  }

  const appVerifier = ensureRecaptcha();
  confirmationResult = await signInWithPhoneNumber(auth, `+91${cleanPhone}`, appVerifier);
  return true;
}

export async function confirmPhoneOtpAndGetToken(otpCode) {
  if (!confirmationResult) {
    throw new Error('Please click Send OTP first!');
  }
  const cleanOtp = String(otpCode || '').trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    throw new Error('Enter a valid 6-digit OTP!');
  }

  const credential = await confirmationResult.confirm(cleanOtp);
  const idToken = await credential.user.getIdToken();
  return {
    user: credential.user,
    idToken,
    isEmailVerified: Boolean(credential.user.emailVerified)
  };
}

// Optional: Sends Firebase email verification link without blocking registration/login
export async function sendOptionalEmailVerification() {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Pehle mobile OTP verify karein, uske baad optional email verification link bhej sakte hain.');
  }
  await sendEmailVerification(currentUser);
  return true;
}