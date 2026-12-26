// Lightweight, cached dynamic translation fallback for UI strings not present in the curated 12-language dictionary.
// Always skips protected identifiers, numbers, currency amounts, emails, URLs, and short codes.

const CACHE_PREFIX = 'raftaar_tr_cache_v1_';
const MAX_CACHE_ENTRIES = 1500;
const CONCURRENCY = 4;

const memoryCaches = new Map();
const inFlight = new Map();
let queue = [];
let activeRequests = 0;

// Skip values that are pure identifiers, codes, prices, dates, times, or brand acronyms
const SKIP_RE = /^(?:[A-Z0-9._-]{1,12}|₹?\s?[\d,.\-+/:%]+|\d{1,2}:\d{2}(?:\s?[AP]M)?|\d{4}-\d{2}-\d{2}|(?:PNR|RT|TKT|WLT|2FA|RST|ORD|TXN)[A-Z0-9-]*|\S+@\S+\.\S+|https?:\/\/\S+|rafta+r(?:\s+travel)?|travel|irctc|razorpay|upi|otp|pnr|pdf|qr|utr|sms|gps|gst|gstin|ac|sl|1a|2a|3a|3e|cc|ec|2s|gn|tq|pt|ld|ss|ok|id|n\/a)$/i;

function getCache(lang) {
  if (memoryCaches.has(lang)) return memoryCaches.get(lang);
  let data = {};
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${lang}`);
    if (raw) data = JSON.parse(raw) || {};
  } catch {
    data = {};
  }
  memoryCaches.set(lang, data);
  return data;
}

let saveTimer = 0;
function scheduleSave(lang) {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    try {
      const cache = memoryCaches.get(lang);
      if (!cache) return;
      const keys = Object.keys(cache);
      if (keys.length > MAX_CACHE_ENTRIES) {
        const trimmed = {};
        for (const k of keys.slice(-MAX_CACHE_ENTRIES)) {
          trimmed[k] = cache[k];
        }
        memoryCaches.set(lang, trimmed);
        localStorage.setItem(`${CACHE_PREFIX}${lang}`, JSON.stringify(trimmed));
      } else {
        localStorage.setItem(`${CACHE_PREFIX}${lang}`, JSON.stringify(cache));
      }
    } catch {
      // ignore storage quota errors
    }
  }, 600);
}

export function shouldAutoTranslate(text) {
  if (!text) return false;
  const trimmed = String(text).trim();
  if (trimmed.length < 2 || trimmed.length > 260) return false;
  // Must contain at least 2 ASCII letters (avoid re-translating already translated Indian-script text)
  if (!/[A-Za-z]{2,}/.test(trimmed)) return false;
  // Skip if it already contains Indic or Arabic script characters
  if (/[\u0900-\u0DFF\u0600-\u06FF]/.test(trimmed)) return false;
  if (SKIP_RE.test(trimmed)) return false;
  return true;
}

export function getCachedTranslation(text, lang) {
  if (!text || !lang || lang === 'en') return null;
  const trimmed = String(text).trim();
  const cache = getCache(lang);
  const hit = cache[trimmed];
  if (!hit) return null;
  const leading = text.match(/^\s*/)?.[0] || '';
  const trailing = text.match(/\s*$/)?.[0] || '';
  return `${leading}${hit}${trailing}`;
}

async function fetchTranslation(trimmedText, lang) {
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(trimmedText)}`;
  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) throw new Error(`Translate HTTP ${res.status}`);
  const data = await res.json();
  if (Array.isArray(data?.[0])) {
    const joined = data[0].map((part) => (Array.isArray(part) ? part[0] || '' : '')).join('');
    if (joined.trim()) return joined.trim();
  }
  return trimmedText;
}

function pumpQueue(onTranslated) {
  while (activeRequests < CONCURRENCY && queue.length > 0) {
    const item = queue.shift();
    if (!item) continue;
    const { key, lang, trimmed } = item;
    activeRequests += 1;

    fetchTranslation(trimmed, lang)
      .then((translated) => {
        if (translated && translated !== trimmed) {
          const cache = getCache(lang);
          cache[trimmed] = translated;
          scheduleSave(lang);
          onTranslated?.(lang, trimmed, translated);
        }
      })
      .catch(() => {
        // Silently ignore offline/network errors; original text remains visible
      })
      .finally(() => {
        inFlight.delete(key);
        activeRequests -= 1;
        pumpQueue(onTranslated);
      });
  }
}

export function enqueueAutoTranslate(text, lang, onTranslated) {
  if (!lang || lang === 'en' || !shouldAutoTranslate(text)) return;
  const trimmed = String(text).trim();
  const cache = getCache(lang);
  if (cache[trimmed]) return;

  const key = `${lang}::${trimmed}`;
  if (inFlight.has(key)) return;
  inFlight.set(key, true);
  queue.push({ key, lang, trimmed });
  pumpQueue(onTranslated);
}

export function clearPendingTranslations() {
  queue = [];
}
