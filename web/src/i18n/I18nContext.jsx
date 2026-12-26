import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { LANGUAGE_MAP, SUPPORTED_LANGUAGES } from './languages';
import { translateString } from './translations';
import {
  clearPendingTranslations,
  enqueueAutoTranslate,
  getCachedTranslation,
  shouldAutoTranslate,
} from './autoTranslate';
import { authApi } from '../api';

const LANG_STORAGE_KEY = 'raftaar_preferred_language';

// Never translate station codes (NDLS, PNME), train numbers (12301), PNR/booking refs, emails, URLs, or currency amounts
const PROTECTED_ID_RE = /^([A-Z]{2,5}|\d{4,6}|(PNR|RT|TKT|WLT|2FA|RST)[A-Z0-9-]+|₹[\d,.\s]+|https?:\/\/\S+|\S+@\S+\.\S+)$/;

const I18nContext = createContext({
  lang: 'en',
  currentLanguage: SUPPORTED_LANGUAGES[0],
  setLang: () => {},
  t: (text) => text,
  selectorOpen: false,
  setSelectorOpen: () => {},
});

// Store `{ orig, lastApplied }` per node/element so React updates are never masked by stale cached strings
const nodeMeta = new WeakMap();
const placeholderMeta = new WeakMap();
const titleMeta = new WeakMap();
const ariaLabelMeta = new WeakMap();

const BASE_DOC_TITLE = 'Raftar Travel — Intercity Tickets & Local Rides';

function isProtectedElement(el) {
  if (!el) return true;
  if (el.closest?.('[data-no-translate], .font-mono, code, pre, svg, script, style, noscript')) {
    return true;
  }
  return false;
}

function resolveTranslation(orig, lang, onDynamicHit) {
  if (!orig || lang === 'en') return orig;
  const curated = translateString(orig, lang);
  if (curated !== orig) return curated;

  const cached = getCachedTranslation(orig, lang);
  if (cached) return cached;

  if (shouldAutoTranslate(orig)) {
    enqueueAutoTranslate(orig, lang, onDynamicHit);
  }
  return orig;
}

function translateTextNode(node, lang, onDynamicHit) {
  const current = node.nodeValue || '';
  const trimmed = current.trim();
  if (!trimmed) return;

  let meta = nodeMeta.get(node);
  if (!meta) {
    // First time seeing this node
    meta = { orig: current, lastApplied: current };
    nodeMeta.set(node, meta);
  } else if (current !== meta.lastApplied) {
    // External / React update changed the node value — refresh original source string
    meta.orig = current;
    meta.lastApplied = current;
  }

  const orig = meta.orig;
  const origTrim = orig.trim();
  if (!origTrim || PROTECTED_ID_RE.test(origTrim)) return;

  const nextVal = lang === 'en' ? orig : resolveTranslation(orig, lang, onDynamicHit);
  if (nextVal !== current) {
    meta.lastApplied = nextVal;
    node.nodeValue = nextVal;
  }
}

function translateAttr(el, attrName, store, lang, onDynamicHit) {
  if (isProtectedElement(el)) return;
  const current = el.getAttribute(attrName) || '';
  if (!current) return;

  let meta = store.get(el);
  if (!meta) {
    meta = { orig: current, lastApplied: current };
    store.set(el, meta);
  } else if (current !== meta.lastApplied) {
    meta.orig = current;
    meta.lastApplied = current;
  }

  const orig = meta.orig;
  if (!orig || PROTECTED_ID_RE.test(orig.trim())) return;

  const nextVal = lang === 'en' ? orig : resolveTranslation(orig, lang, onDynamicHit);
  if (nextVal !== current) {
    meta.lastApplied = nextVal;
    el.setAttribute(attrName, nextVal);
  }
}

function applyDomTranslation(root, lang, onDynamicHit) {
  if (!root || typeof document === 'undefined') return;

  // Walk text nodes across document.body so createPortal modals are ALSO translated
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
  let node;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || isProtectedElement(parent)) continue;
    translateTextNode(node, lang, onDynamicHit);
  }

  const inputs = root.querySelectorAll?.('input[placeholder], textarea[placeholder]') || [];
  inputs.forEach((inp) => translateAttr(inp, 'placeholder', placeholderMeta, lang, onDynamicHit));

  const titled = root.querySelectorAll?.('[title]') || [];
  titled.forEach((el) => translateAttr(el, 'title', titleMeta, lang, onDynamicHit));

  const labeled = root.querySelectorAll?.('[aria-label]') || [];
  labeled.forEach((el) => translateAttr(el, 'aria-label', ariaLabelMeta, lang, onDynamicHit));
}

export function I18nProvider({ currentUser, onUserUpdate, children }) {
  const [lang, setLangState] = useState(() => {
    try {
      const saved = (localStorage.getItem(LANG_STORAGE_KEY) || 'en').toLowerCase();
      return LANGUAGE_MAP[saved] ? saved : 'en';
    } catch {
      return 'en';
    }
  });
  const [selectorOpen, setSelectorOpen] = useState(false);

  // Only sync user's backend preferred_language ONCE per logged-in user (never override an active user click)
  const syncedUserIdRef = useRef(null);
  useEffect(() => {
    const uid = currentUser?.id ?? null;
    if (!uid) {
      syncedUserIdRef.current = null;
      return;
    }
    if (syncedUserIdRef.current === uid) return;
    syncedUserIdRef.current = uid;

    const userLang = (currentUser?.preferred_language || '').toLowerCase();
    if (userLang && LANGUAGE_MAP[userLang]) {
      setLangState(userLang);
      try {
        localStorage.setItem(LANG_STORAGE_KEY, userLang);
      } catch {
        // ignore storage errors
      }
    }
  }, [currentUser?.id, currentUser?.preferred_language]);

  const setLang = useCallback(
    async (nextCode) => {
      const code = (nextCode || 'en').toLowerCase();
      if (!LANGUAGE_MAP[code]) return;
      setLangState(code);
      try {
        localStorage.setItem(LANG_STORAGE_KEY, code);
      } catch {
        // ignore storage errors
      }
      if (currentUser) {
        try {
          const res = await authApi.updateProfile({ preferred_language: code }, { skipGlobalLoader: true });
          if (res?.user && onUserUpdate) {
            onUserUpdate(res.user);
          }
        } catch {
          // Non-fatal if network fails; localStorage still remembers choice
        }
      }
    },
    [currentUser, onUserUpdate]
  );

  // Apply document lang/dir/title + whole-app DOM text translation observer (including createPortal modals)
  useEffect(() => {
    const meta = LANGUAGE_MAP[lang] || SUPPORTED_LANGUAGES[0];
    document.documentElement.lang = meta.code;
    document.documentElement.dir = meta.dir || 'ltr';
    document.title =
      lang === 'en'
        ? BASE_DOC_TITLE
        : `Raftar Travel — ${translateString('Intercity tickets and local rides', lang)}`;

    const root = document.body;
    if (!root) return undefined;

    clearPendingTranslations();

    let isApplying = false;
    let repassTimer = 0;
    const onDynamicHit = (hitLang) => {
      if (hitLang !== lang) return;
      if (repassTimer) return;
      repassTimer = setTimeout(() => {
        repassTimer = 0;
        runPass();
      }, 90);
    };

    const runPass = () => {
      if (isApplying) return;
      isApplying = true;
      try {
        applyDomTranslation(root, lang, onDynamicHit);
      } finally {
        isApplying = false;
      }
    };

    runPass();

    // Always observe when non-English so newly opened portals/tabs/async data translate instantly
    if (lang === 'en') {
      return () => {
        if (repassTimer) clearTimeout(repassTimer);
      };
    }

    let rafId = 0;
    const observer = new MutationObserver(() => {
      if (isApplying) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(runPass);
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      observer.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
      if (repassTimer) clearTimeout(repassTimer);
    };
  }, [lang]);

  const t = useCallback((text) => translateString(text, lang), [lang]);

  return (
    <I18nContext.Provider
      value={{
        lang,
        currentLanguage: LANGUAGE_MAP[lang] || SUPPORTED_LANGUAGES[0],
        setLang,
        t,
        selectorOpen,
        setSelectorOpen,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
