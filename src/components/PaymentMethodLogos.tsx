import React from 'react';
import { PAYMENT_METHOD_CATALOG } from '../lib/africanCatalog';
import type { PaymentMethodId } from '../lib/jjumaCapabilities';

interface PaymentMethodLogoProps {
  id: PaymentMethodId;
  label?: string;
  className?: string;
}

export function PaymentMethodLogo({
  id,
  label,
  className = 'h-9 w-14 shrink-0',
}: PaymentMethodLogoProps) {
  switch (id) {
    case 'mtn_momo':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="MTN Mobile Money" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#FFCC00" stroke="#E5B800" />
          <ellipse cx="44" cy="21" rx="30" ry="12.5" fill="#111111" />
          <text
            x="44"
            y="25.5"
            textAnchor="middle"
            fill="#FFCC00"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="13"
            fontWeight="900"
            letterSpacing="0.8"
          >
            MTN
          </text>
          <rect x="14" y="38" width="60" height="12" rx="3" fill="#111111" fillOpacity="0.1" />
          <text
            x="44"
            y="47"
            textAnchor="middle"
            fill="#111111"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="9.5"
            fontWeight="800"
            letterSpacing="0.7"
          >
            MoMo
          </text>
        </svg>
      );

    case 'airtel_money':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="Airtel Money" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#E40000" stroke="#C20000" />
          <path
            d="M27 22c0-6.2 5.6-10.8 13.4-10.8 7 0 11.6 3.3 11.6 7.8 0 3.8-3.2 6.2-7.2 6.2-3.1 0-5.3-1.6-5.3-3.9 0-2 1.7-3.2 3.8-3.2 1.5 0 2.6.6 3.2 1.6-.3-2.6-2.8-4.5-6.4-4.5-4.8 0-8.3 3-8.3 7 0 2.5 1.3 4.3 3.5 5.3-5-.3-8.3-2.3-8.3-5.5z"
            fill="#FFFFFF"
          />
          <text
            x="44"
            y="38.5"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="11"
            fontWeight="800"
            letterSpacing="0.4"
          >
            airtel
          </text>
          <text
            x="44"
            y="48.5"
            textAnchor="middle"
            fill="#FFE4E4"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="7.8"
            fontWeight="700"
            letterSpacing="0.9"
          >
            MONEY
          </text>
        </svg>
      );

    case 'mpesa':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="M-Pesa" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#0B1F13" stroke="#1E4D2F" />
          <rect x="0.5" y="0.5" width="87" height="10" rx="4" fill="#00A651" />
          <path d="M58 17h16l-6 9H52l6-9z" fill="#E31837" />
          <text
            x="44"
            y="36.5"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="13.5"
            fontWeight="900"
            letterSpacing="0.5"
          >
            M-PESA
          </text>
          <text
            x="44"
            y="47.5"
            textAnchor="middle"
            fill="#6EE7B7"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="7"
            fontWeight="700"
            letterSpacing="0.6"
          >
            MOBILE MONEY
          </text>
        </svg>
      );

    case 'orange_money':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="Orange Money" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#141414" stroke="#FF7900" />
          <rect x="10" y="9" width="22" height="22" rx="3" fill="#FF7900" />
          <text
            x="56"
            y="24"
            textAnchor="middle"
            fill="#FF7900"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="10.5"
            fontWeight="900"
          >
            Orange
          </text>
          <text
            x="44"
            y="44"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="9.5"
            fontWeight="800"
            letterSpacing="0.5"
          >
            MONEY
          </text>
        </svg>
      );

    case 'wave':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="Wave Mobile Money" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#1DA1F2" stroke="#0EA5E9" />
          <circle cx="44" cy="22" r="10.5" fill="#111827" />
          <circle cx="40.5" cy="21" r="2" fill="#FFFFFF" />
          <circle cx="47.5" cy="21" r="2" fill="#FFFFFF" />
          <text
            x="44"
            y="46"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="12"
            fontWeight="900"
            letterSpacing="0.6"
          >
            wave
          </text>
        </svg>
      );

    case 'moov_money':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="Moov Money" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#0055A4" stroke="#1D4ED8" />
          <circle cx="44" cy="18" r="7" fill="#FF6B00" />
          <text
            x="44"
            y="36"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="11.5"
            fontWeight="900"
          >
            moov
          </text>
          <text
            x="44"
            y="47"
            textAnchor="middle"
            fill="#BFDBFE"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="7.5"
            fontWeight="700"
            letterSpacing="0.7"
          >
            MONEY
          </text>
        </svg>
      );

    case 'tigo_pesa':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="Tigo Pesa" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#00377B" stroke="#1E40AF" />
          <text
            x="44"
            y="26"
            textAnchor="middle"
            fill="#FACC15"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="14"
            fontWeight="900"
          >
            tigo
          </text>
          <text
            x="44"
            y="43"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="9.5"
            fontWeight="800"
            letterSpacing="0.6"
          >
            PESA
          </text>
        </svg>
      );

    case 'tnm_mpamba':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="TNM Mpamba" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#065F46" stroke="#10B981" />
          <text
            x="44"
            y="24"
            textAnchor="middle"
            fill="#A7F3D0"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="11"
            fontWeight="900"
          >
            TNM
          </text>
          <text
            x="44"
            y="42"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="10"
            fontWeight="800"
          >
            Mpamba
          </text>
        </svg>
      );

    case 'zamtel_kwacha':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="Zamtel Kwacha" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#14532D" stroke="#22C55E" />
          <text
            x="44"
            y="24"
            textAnchor="middle"
            fill="#86EFAC"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="11"
            fontWeight="900"
          >
            zamtel
          </text>
          <text
            x="44"
            y="42"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="9.5"
            fontWeight="800"
          >
            Kwacha
          </text>
        </svg>
      );

    case 'visa':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="Visa" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#1434CB" stroke="#2548E8" />
          <rect x="1" y="45" width="86" height="10" rx="4" fill="#F7B600" />
          <text
            x="44"
            y="32"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="Georgia, serif"
            fontSize="20"
            fontStyle="italic"
            fontWeight="900"
            letterSpacing="1.3"
          >
            VISA
          </text>
        </svg>
      );

    case 'mastercard':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="Mastercard" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#141620" stroke="#2D3348" />
          <circle cx="35" cy="24" r="12.5" fill="#EB001B" />
          <circle cx="53" cy="24" r="12.5" fill="#F79E1B" />
          <path d="M44 15.1A12.5 12.5 0 0 1 44 32.9A12.5 12.5 0 0 1 44 15.1Z" fill="#FF5F00" />
          <text
            x="44"
            y="47.5"
            textAnchor="middle"
            fill="#E4E4E7"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="8"
            fontWeight="700"
            letterSpacing="0.5"
          >
            mastercard
          </text>
        </svg>
      );

    case 'bank_transfer':
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label="Bank Transfer" className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#0F172A" stroke="#3B82F6" />
          <path d="M44 10L68 20H20L44 10Z" fill="#60A5FA" />
          <rect x="25" y="22" width="5" height="12" rx="1" fill="#93C5FD" />
          <rect x="41.5" y="22" width="5" height="12" rx="1" fill="#93C5FD" />
          <rect x="58" y="22" width="5" height="12" rx="1" fill="#93C5FD" />
          <rect x="20" y="36" width="48" height="3" rx="1" fill="#60A5FA" />
          <text
            x="44"
            y="49"
            textAnchor="middle"
            fill="#E2E8F0"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="7.5"
            fontWeight="800"
            letterSpacing="0.6"
          >
            BANK
          </text>
        </svg>
      );

    default: {
      const entry = PAYMENT_METHOD_CATALOG[id];
      const badgeLabel = (label || entry?.shortLabel || id).slice(0, 10).toUpperCase();
      const accent = entry?.accentColor || '#3B82F6';
      return (
        <svg viewBox="0 0 88 56" role="img" aria-label={label || entry?.name || id} className={className}>
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#131722" stroke={accent} />
          <rect x="12" y="10" width="64" height="6" rx="3" fill={accent} />
          <text
            x="44"
            y="36"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="10.5"
            fontWeight="800"
            letterSpacing="0.4"
          >
            {badgeLabel}
          </text>
          <text
            x="44"
            y="47"
            textAnchor="middle"
            fill="#9CA3AF"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="6.5"
            fontWeight="700"
            letterSpacing="0.6"
          >
            PAY
          </text>
        </svg>
      );
    }
  }
}
