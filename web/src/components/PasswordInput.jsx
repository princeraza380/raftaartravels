import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/**
 * Accessible password input with an inline show/hide toggle button.
 * Defaults to hidden (`type="password"`) and never interferes with typing or form submission.
 */
export default function PasswordInput({
  value,
  onChange,
  placeholder = '',
  required = false,
  minLength,
  autoComplete,
  id,
  name,
  className = '',
  ariaLabel,
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <input
        id={id}
        name={name}
        type={visible ? 'text' : 'password'}
        required={required}
        minLength={minLength}
        autoComplete={autoComplete}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={`w-full h-11 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl pl-3.5 pr-11 text-[14px] text-[#172B4D] placeholder-slate-400 transition-colors focus:outline-none focus:bg-white focus:border-[#102A43] focus:ring-2 focus:ring-[#38BDF8]/25 ${className}`}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        title={visible ? 'Hide password' : 'Show password'}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-[#102A43] hover:bg-slate-200/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] transition-colors cursor-pointer"
      >
        {visible ? (
          <EyeOff className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Eye className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
