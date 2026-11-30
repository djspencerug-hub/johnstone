import React from 'react';
import type { PaymentMethodId } from '../lib/jjumaCapabilities';

interface PaymentMethodLogoProps {
  id: PaymentMethodId;
  className?: string;
}

export function PaymentMethodLogo({ id, className = 'h-9 w-14 shrink-0' }: PaymentMethodLogoProps) {
  switch (id) {
    case 'mtn_momo':
      return (
        <svg
          viewBox="0 0 88 56"
          role="img"
          aria-label="MTN Mobile Money"
          className={className}
        >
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
        <svg
          viewBox="0 0 88 56"
          role="img"
          aria-label="Airtel Money"
          className={className}
        >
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
        <svg
          viewBox="0 0 88 56"
          role="img"
          aria-label="M-Pesa Safaricom"
          className={className}
        >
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
            fontSize="7.2"
            fontWeight="700"
            letterSpacing="0.6"
          >
            SAFARICOM
          </text>
        </svg>
      );

    case 'visa':
      return (
        <svg
          viewBox="0 0 88 56"
          role="img"
          aria-label="Visa"
          className={className}
        >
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
        <svg
          viewBox="0 0 88 56"
          role="img"
          aria-label="Mastercard"
          className={className}
        >
          <rect x="0.5" y="0.5" width="87" height="55" rx="8" fill="#141620" stroke="#2D3348" />
          <circle cx="35" cy="24" r="12.5" fill="#EB001B" />
          <circle cx="53" cy="24" r="12.5" fill="#F79E1B" />
          <path
            d="M44 15.1A12.5 12.5 0 0 1 44 32.9A12.5 12.5 0 0 1 44 15.1Z"
            fill="#FF5F00"
          />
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
  }
}
