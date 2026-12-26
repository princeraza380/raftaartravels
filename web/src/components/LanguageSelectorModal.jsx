import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Languages, Search, Check, X, Globe } from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../i18n/languages';
import { useI18n } from '../i18n/I18nContext';

/**
 * Google Translate-style Language Selector Popup with search across all 12 supported languages.
 */
export default function LanguageSelectorModal({ isOpen, onClose }) {
  const { lang, setLang, currentLanguage, t } = useI18n();
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setTimeout(() => searchRef.current?.focus(), 40);
    }
  }, [isOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SUPPORTED_LANGUAGES;
    return SUPPORTED_LANGUAGES.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        l.nativeName.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q) ||
        l.region.toLowerCase().includes(q)
    );
  }, [query]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 bg-[#102A43]/65 z-[110] flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Select Language"
    >
      <div
        className="bg-white border border-[#E2E8F0] rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden rt-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="bg-[#102A43] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-white/10 border border-[#38BDF8]/40 flex items-center justify-center">
              <Languages className="w-4 h-4 text-[#38BDF8]" strokeWidth={1.75} />
            </span>
            <div>
              <h3 className="text-[16px] font-semibold leading-tight">{t('Select Language')}</h3>
              <p className="text-[12px] text-slate-300">
                Active: <span className="text-[#FF8A3D] font-semibold">{currentLanguage.nativeName}</span> ({currentLanguage.name})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close language selector"
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.75} />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Search language...')}
              className="w-full h-10 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl pl-10 pr-3 text-[14px] text-[#172B4D] placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#102A43] focus:ring-2 focus:ring-[#38BDF8]/25"
            />
          </div>

          {/* 12 Languages Grid */}
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-slate-500">
              No matching language found for "{query}".
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[340px] overflow-y-auto pr-0.5">
              {filtered.map((item) => {
                const isSelected = item.code === lang;
                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => {
                      setLang(item.code);
                      onClose();
                    }}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-start justify-between gap-2 ${
                      isSelected
                        ? 'bg-[#102A43] border-[#102A43] text-white shadow-xs'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] hover:border-[#38BDF8] hover:bg-white text-[#172B4D]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className={`text-[14px] font-semibold truncate ${isSelected ? 'text-white' : 'text-[#172B4D]'}`}>
                        {item.nativeName}
                      </div>
                      <div className={`text-[11px] truncate mt-0.5 ${isSelected ? 'text-[#38BDF8]' : 'text-slate-500'}`}>
                        {item.name} · {item.region}
                      </div>
                    </div>
                    {isSelected ? (
                      <Check className="w-4 h-4 text-[#FF8A3D] shrink-0 mt-0.5" strokeWidth={2.25} />
                    ) : (
                      <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-1" strokeWidth={1.5} />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
