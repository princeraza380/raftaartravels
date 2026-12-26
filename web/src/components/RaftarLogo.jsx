import React from 'react';

/**
 * Raftar Travel brand mark + wordmark.
 * Supports `variant="dark"` (for #102A43 navy headers/footers) and `variant="light"` (for #F8FAFC / #FFFFFF surfaces).
 */
export default function RaftarLogo({
  size = 'md',
  variant = 'dark',
  showWordmark = true,
  className = '',
}) {
  const iconDims = size === 'sm' ? { w: 26, h: 28 } : size === 'lg' ? { w: 42, h: 45 } : { w: 34, h: 36 };
  const wordColor = variant === 'light' ? 'text-[#102A43]' : 'text-white';
  const pinFill = variant === 'light' ? '#102A43' : '#163656';
  const pinStroke = variant === 'light' ? 'rgba(16,42,67,0.12)' : 'rgba(255,255,255,0.22)';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={iconDims.w}
        height={iconDims.h}
        viewBox="0 0 120 128"
        fill="none"
        aria-label="Raftar Travel Logo"
        className="flex-shrink-0"
      >
        <path
          d="M60 4C34 4 14 24 14 50c0 33 46 70 46 70s46-37 46-70C106 24 86 4 60 4z"
          fill={pinFill}
          stroke={pinStroke}
          strokeWidth="2.5"
        />
        <path
          d="M30 44h8M24 54h14M30 64h8"
          stroke="#ffffff"
          strokeOpacity="0.6"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <path
          d="M46 34l22 20-22 20"
          fill="none"
          stroke="#ffffff"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M66 34l22 20-22 20"
          fill="none"
          stroke="#FF8A3D"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showWordmark && (
        <span className="flex flex-col leading-none">
          <span
            className={`font-extrabold tracking-tight ${wordColor} ${
              size === 'sm' ? 'text-[17px]' : size === 'lg' ? 'text-[26px]' : 'text-[21px]'
            }`}
            style={{ transform: 'skewX(-8deg)', display: 'inline-block' }}
          >
            raftar
          </span>
          <span
            className={`font-semibold text-[#FF8A3D] ${
              size === 'sm' ? 'text-[7px] tracking-[4px]' : size === 'lg' ? 'text-[9px] tracking-[6px]' : 'text-[8px] tracking-[5px]'
            }`}
          >
            TRAVEL
          </span>
        </span>
      )}
    </span>
  );
}
