import React, { useState, useRef, useEffect, useMemo } from 'react';
import { MapPin, X, Navigation } from 'lucide-react';

/**
 * Reusable city / location search input with:
 * - Inline ghost-text word autocompletion (press Tab, ArrowRight, or Enter to accept)
 * - Live filtered dropdown suggestions with match highlighting
 * - Keyboard navigation (ArrowUp / ArrowDown / Enter / Escape)
 * - Click-outside dismissal
 */
export default function CityAutocomplete({
  label,
  value,
  onChange,
  onSelect,
  suggestions = [],
  fetchSuggestions = null,
  placeholder = 'Search city',
  icon = null,
  theme = 'dark',
  emptyMessage = 'No matching locations',
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [remoteItems, setRemoteItems] = useState([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const remoteCacheRef = useRef(new Map());

  // Fetch remote suggestions when user types (debounced 220ms + in-memory cache)
  useEffect(() => {
    if (!fetchSuggestions || !isOpen) return;
    const cacheKey = (value || '').trim().toLowerCase();
    if (remoteCacheRef.current.has(cacheKey)) {
      setRemoteItems(remoteCacheRef.current.get(cacheKey));
      setLoadingRemote(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingRemote(true);
      try {
        const res = await fetchSuggestions(value || '');
        if (!cancelled && Array.isArray(res)) {
          remoteCacheRef.current.set(cacheKey, res);
          setRemoteItems(res);
        }
      } catch {
        // Fallback silently to local suggestions
      } finally {
        if (!cancelled) setLoadingRemote(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value, isOpen, fetchSuggestions]);

  const normalized = useMemo(() => {
    const seen = new Set();
    const merged = [];
    for (const item of [...suggestions, ...remoteItems]) {
      const norm =
        typeof item === 'string'
          ? { label: item, sublabel: '', badge: '' }
          : { ...item, label: item.label || '', sublabel: item.sublabel || '', badge: item.badge || '' };
      const key = norm.label.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        merged.push(norm);
      }
    }
    return merged;
  }, [suggestions, remoteItems]);

  const filtered = useMemo(() => {
    const q = (value || '').trim().toLowerCase();
    if (!q) return normalized;

    const exactMatch = normalized.some((item) => item.label.toLowerCase() === q);
    const tokens = q.split(/\s+/).filter(Boolean);
    const codeExact = [];
    const startsWith = [];
    const contains = [];
    const others = [];

    for (const item of normalized) {
      const lbl = item.label.toLowerCase();
      const sub = item.sublabel.toLowerCase();
      const bdg = (item.badge || '').toLowerCase();
      const combined = `${lbl} ${sub} ${bdg}`;
      if (bdg && bdg === q) {
        codeExact.push(item);
      } else if (lbl.startsWith(q) || (bdg && bdg.startsWith(q))) {
        startsWith.push(item);
      } else if (
        lbl.includes(q) ||
        sub.includes(q) ||
        bdg.includes(q) ||
        (tokens.length > 1 && tokens.every((t) => combined.includes(t)))
      ) {
        contains.push(item);
      } else if (exactMatch) {
        // When user focuses a pre-filled exact city name, still show other cities below
        others.push(item);
      }
    }
    return [...codeExact, ...startsWith, ...contains, ...others];
  }, [normalized, value]);

  // Inline ghost autocomplete suffix for the best prefix match
  const inlineCompletion = useMemo(() => {
    const raw = value || '';
    const trimmedLower = raw.toLowerCase();
    if (!raw || raw.trim().length === 0) return null;

    const prefixMatch = normalized.find(
      (item) =>
        item.label.toLowerCase().startsWith(trimmedLower) &&
        item.label.length > raw.length
    );
    return prefixMatch || null;
  }, [normalized, value]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [filtered.length, value]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectItem = (item) => {
    onChange(item.label);
    if (onSelect) onSelect(item);
    setIsOpen(false);
  };

  const handleKeyDown = (e) => {
    // Tab or ArrowRight at end accepts inline ghost-text word completion
    if (
      inlineCompletion &&
      (e.key === 'Tab' ||
        (e.key === 'ArrowRight' &&
          inputRef.current &&
          inputRef.current.selectionStart === (value || '').length))
    ) {
      e.preventDefault();
      handleSelectItem(inlineCompletion);
      return;
    }

    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setIsOpen(true);
      return;
    }
    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter') {
      if (filtered.length > 0 && highlightedIndex >= 0 && highlightedIndex < filtered.length) {
        e.preventDefault();
        handleSelectItem(filtered[highlightedIndex]);
      } else {
        setIsOpen(false);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const highlightMatch = (text, query) => {
    const q = (query || '').trim();
    if (!q) return text;
    const idx = text.toLowerCase().indexOf(q.toLowerCase());
    if (idx === -1) return text;
    return (
      <>
        {text.slice(0, idx)}
        <span className={theme === 'dark' ? 'text-[#38BDF8] font-semibold' : 'text-[#102A43] font-semibold'}>
          {text.slice(idx, idx + q.length)}
        </span>
        {text.slice(idx + q.length)}
      </>
    );
  };

  const isDark = theme === 'dark';

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label
          className={`block text-[13px] font-medium mb-1.5 flex items-center gap-1.5 ${
            isDark ? 'text-[#a3a9b8]' : 'text-[#4b5565]'
          }`}
        >
          {icon}
          <span>{label}</span>
        </label>
      )}

      <div
        className={`relative rounded-lg border transition-colors ${
          isDark
            ? 'bg-[#163656] border-white/[0.08] focus-within:border-[#38BDF8]'
            : 'bg-[#F8FAFC] border-[#E2E8F0] focus-within:border-[#102A43] focus-within:bg-white'
        }`}
      >
        {/* Inline ghost autocomplete text aligned behind input */}
        {inlineCompletion && (
          <div
            aria-hidden="true"
            className="absolute inset-0 pl-3 pr-8 h-10 flex items-center text-[14px] pointer-events-none overflow-hidden whitespace-pre"
          >
            <span className="text-transparent">{value}</span>
            <span className={isDark ? 'text-[#7a8296]' : 'text-[#94a3b8]'}>
              {inlineCompletion.label.slice((value || '').length)}
            </span>
          </div>
        )}

        <input
          ref={inputRef}
          type="text"
          value={value}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          aria-autocomplete="both"
          aria-expanded={isOpen}
          className={`relative z-10 w-full h-10 bg-transparent pl-3 pr-8 text-[14px] focus:outline-none ${
            isDark
              ? 'text-[#eef0f5] placeholder-[#7a8296]'
              : 'text-[#172B4D] placeholder-[#6b7487]'
          }`}
        />

        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setIsOpen(true);
              inputRef.current?.focus();
            }}
            title="Clear"
            className={`absolute right-2 top-1/2 -translate-y-1/2 z-20 p-0.5 rounded-full transition-colors cursor-pointer ${
              isDark
                ? 'text-[#7a8296] hover:text-[#eef0f5] hover:bg-white/[0.08]'
                : 'text-[#6b7487] hover:text-[#172B4D] hover:bg-[#172B4D]/[0.06]'
            }`}
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          role="listbox"
          className={`absolute left-0 right-0 mt-1.5 rounded-xl border shadow-xl z-50 max-h-64 overflow-y-auto py-1 ${
            isDark
              ? 'bg-[#11141c] border-white/[0.12] text-[#eef0f5]'
              : 'bg-white border-[#172B4D]/[0.12] text-[#172B4D]'
          }`}
        >
          {inlineCompletion && (
            <div
              className={`px-3.5 py-1.5 text-[11px] font-mono border-b flex items-center justify-between ${
                isDark
                  ? 'border-white/[0.06] text-[#7a8296]'
                  : 'border-[#172B4D]/[0.06] text-[#6b7487]'
              }`}
            >
              <span>Autocomplete: {inlineCompletion.label}</span>
              <span className={isDark ? 'text-[#a3a9b8]' : 'text-[#4b5565]'}>Tab / Enter</span>
            </div>
          )}

          {filtered.length === 0 ? (
            <div className={`px-3.5 py-2.5 text-[13px] ${isDark ? 'text-[#7a8296]' : 'text-[#6b7487]'}`}>
              {loadingRemote ? 'Searching cities...' : emptyMessage}
            </div>
          ) : (
            filtered.slice(0, 30).map((item, idx) => {
              const isHighlighted = idx === highlightedIndex;
              return (
                <button
                  key={`${item.label}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isHighlighted}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectItem(item);
                  }}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  className={`w-full text-left px-3.5 py-2 flex items-center justify-between gap-2 text-[13px] transition-colors cursor-pointer ${
                    isDark
                      ? isHighlighted
                        ? 'bg-[#163656] text-[#eef0f5]'
                        : 'hover:bg-[#163656]/60 text-[#a3a9b8]'
                      : isHighlighted
                      ? 'bg-[#F0F9FF] text-[#172B4D]'
                      : 'hover:bg-[#F8FAFC] text-[#4b5565]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isDark ? (
                      <MapPin className="w-3.5 h-3.5 text-[#38BDF8] flex-shrink-0" strokeWidth={1.5} />
                    ) : (
                      <Navigation className="w-3.5 h-3.5 text-[#102A43] flex-shrink-0" strokeWidth={1.5} />
                    )}
                    <div className="truncate">
                      <div className={`font-medium truncate ${isDark ? 'text-[#eef0f5]' : 'text-[#172B4D]'}`}>
                        {highlightMatch(item.label, value)}
                      </div>
                      {item.sublabel && (
                        <div className={`text-[12px] truncate ${isDark ? 'text-[#7a8296]' : 'text-[#6b7487]'}`}>
                          {item.sublabel}
                        </div>
                      )}
                    </div>
                  </div>
                  {item.badge && (
                    <span
                      className={`text-[11px] font-mono px-2 py-0.5 rounded flex-shrink-0 ${
                        isDark
                          ? 'bg-[#163656] text-[#38BDF8] border border-white/[0.08]'
                          : 'bg-[#eceff4] text-[#102A43]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
