import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim(),
};

export function isFirebaseClientConfigured() {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

export function isFirebaseTestMode() {
  return (
    Boolean(import.meta.env.DEV) &&
    String(import.meta.env.VITE_FIREBASE_USE_TEST_NUMBERS || '').toLowerCase() === 'true'
  );
}

export function normalizePhoneE164(rawPhone) {
  const raw = String(rawPhone || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+') && digits.length >= 10 && digits.length <= 15) {
    return `+${digits}`;
  }
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return `+${digits}`;
  }
  return '';
}

function getFirebaseAuthInstance() {
  if (!isFirebaseClientConfigured()) {
    throw new Error(
      'Firebase Phone Auth is not configured. Set VITE_FIREBASE_* keys in web/.env.'
    );
  }
  const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  const auth = getAuth(app);
  if (isFirebaseTestMode()) {
    auth.settings.appVerificationDisabledForTesting = true;
  }
  return auth;
}

function mapFirebaseError(err) {
  const code = err?.code || '';
  switch (code) {
    case 'auth/configuration-not-found':
      return 'Firebase Authentication is not enabled on this project. Open Firebase Console -> Authentication -> Get started, and enable Phone sign-in.';
    case 'auth/operation-not-allowed':
      return 'Phone sign-in is disabled in Firebase Console. Enable Phone under Authentication -> Sign-in method.';
    case 'auth/invalid-phone-number':
      return 'Invalid mobile number. Enter a valid 10-digit number or E.164 format.';
    case 'auth/too-many-requests':
      return 'Too many OTP requests. Please wait a few minutes before trying again.';
    case 'auth/invalid-verification-code':
      return 'Invalid OTP code. Please check the 6 digits and try again.';
    case 'auth/code-expired':
      return 'OTP expired. Please tap Resend OTP to get a new code.';
    case 'auth/quota-exceeded':
      return 'SMS quota exceeded for this project. Try again later or use a configured Firebase test number in dev.';
    case 'auth/captcha-check-failed':
      return 'reCAPTCHA verification failed. Please refresh and try again.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication.';
    default:
      return err?.message || 'Phone OTP verification failed.';
  }
}

export function clearRecaptchaVerifier(containerId) {
  if (typeof window === 'undefined') return;
  const key = `__raftaarRecaptcha_${containerId}`;
  try {
    window[key]?.clear?.();
  } catch {
    // ignore cleanup errors
  }
  delete window[key];
}

export async function sendFirebasePhoneOtp(phoneNumber, containerId = 'firebase-recaptcha-container') {
  const normalized = normalizePhoneE164(phoneNumber);
  if (!normalized) {
    throw new Error('Enter a valid mobile number (e.g. 10-digit number or +country code).');
  }

  const auth = getFirebaseAuthInstance();
  clearRecaptchaVerifier(containerId);

  try {
    const verifier = new RecaptchaVerifier(auth, containerId, {
      size: 'invisible',
    });
    if (typeof window !== 'undefined') {
      window[`__raftaarRecaptcha_${containerId}`] = verifier;
    }
    const confirmationResult = await signInWithPhoneNumber(auth, normalized, verifier);
    return { confirmationResult, normalizedPhone: normalized };
  } catch (err) {
    clearRecaptchaVerifier(containerId);
    throw new Error(mapFirebaseError(err));
  }
}

export function getFirebaseCurrentUser() {
  try {
    if (!isFirebaseClientConfigured()) return null;
    const auth = getFirebaseAuthInstance();
    return auth.currentUser || null;
  } catch {
    return null;
  }
}

export async function confirmFirebasePhoneOtp(confirmationResult, otpCode) {
  if (!confirmationResult) {
    throw new Error('Please request an OTP first.');
  }
  const cleanCode = String(otpCode || '').replace(/\D/g, '');
  if (cleanCode.length !== 6) {
    throw new Error('Enter the 6-digit OTP code.');
  }
  try {
    const credential = await confirmationResult.confirm(cleanCode);
    const idToken = await credential.user.getIdToken(true);
    const phoneNumber = credential.user.phoneNumber || '';
    const uid = credential.user.uid || '';
    const auth = getFirebaseAuthInstance();
    await signOut(auth).catch(() => {});
    return { idToken, phoneNumber, uid };
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }
}
