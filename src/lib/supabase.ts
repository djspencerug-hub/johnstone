import { createClient } from '@supabase/supabase-js';
import type { Product } from '../types/store';

export const SUPABASE_PROJECT_REF = 'uohlrkrrykqzzudsejmd';
const DEFAULT_SUPABASE_URL = `https://${SUPABASE_PROJECT_REF}.supabase.co`;
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVvaGxya3JyeWtxenp1ZHNlam1kIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3ODIzNTQsImV4cCI6MjExMDM1ODM1NH0.joVRwj_45xHV5DUtf_tePqstfr0VChyNaoXs7WNttsA';

function resolveSupabaseUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return DEFAULT_SUPABASE_URL;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname === `${SUPABASE_PROJECT_REF}.supabase.co`
    ) {
      return parsed.origin;
    }
  } catch {
    // ignore invalid env URL
  }
  return DEFAULT_SUPABASE_URL;
}

function resolveAnonKey(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.startsWith('MY_')) return DEFAULT_SUPABASE_ANON_KEY;
  if (trimmed.startsWith('sb_publishable_')) return trimmed;
  const parts = trimmed.split('.');
  if (parts.length === 3 && trimmed.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as {
        role?: string;
        ref?: string;
      };
      if (payload.role === 'anon' && (!payload.ref || payload.ref === SUPABASE_PROJECT_REF)) {
        return trimmed;
      }
    } catch {
      return DEFAULT_SUPABASE_ANON_KEY;
    }
  }
  return DEFAULT_SUPABASE_ANON_KEY;
}

export const SUPABASE_URL = resolveSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
export const SUPABASE_ANON_KEY = resolveAnonKey(import.meta.env.VITE_SUPABASE_ANON_KEY);

export const DEFAULT_WHATSAPP = '256760831353';
export const DEFAULT_SUPPORT_EMAIL = 'djspencerug@gmail.com';
export const DEFAULT_ACCENT = '#3b82f6';

export const PRIMARY_ASSET_BUCKET = 'oms-assets';
export const FALLBACK_ASSET_BUCKET = 'store-assets';
export const PRIVATE_DOWNLOAD_BUCKET = 'private-downloads';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export function normalizeProduct(raw: Partial<Product> & { id: string }): Product {
  return {
    id: String(raw.id),
    name: String(raw.name || 'Untitled Release').trim() || 'Untitled Release',
    slug: raw.slug ?? undefined,
    category: String(raw.category || 'Other').trim() || 'Other',
    price: raw.price != null ? String(raw.price) : '',
    usd_price: raw.usd_price != null ? String(raw.usd_price) : '',
    cover: raw.cover != null ? String(raw.cover) : '',
    description: raw.description != null ? String(raw.description) : '',
    drive: raw.drive != null ? String(raw.drive) : '',
    delivery_links: Array.isArray(raw.delivery_links) ? raw.delivery_links : [],
    order_link: raw.order_link != null ? String(raw.order_link) : '',
    audio_url: raw.audio_url != null ? String(raw.audio_url) : '',
    youtube_demo_url: raw.youtube_demo_url != null ? String(raw.youtube_demo_url) : '',
    track_count: typeof raw.track_count === 'number' ? raw.track_count : null,
    ordering_enabled: raw.ordering_enabled !== false,
    download_path: raw.download_path ?? null,
    delivery_instructions: raw.delivery_instructions ?? null,
    published: raw.published !== false,
    sort_order: Number.isFinite(Number(raw.sort_order)) ? Number(raw.sort_order) : 0,
    historical_download_clicks: Number.isFinite(Number(raw.historical_download_clicks))
      ? Math.max(0, Math.round(Number(raw.historical_download_clicks)))
      : 0,
    new_download_clicks: Number.isFinite(Number(raw.new_download_clicks))
      ? Math.max(0, Math.round(Number(raw.new_download_clicks)))
      : 0,
    download_clicks_total: Number.isFinite(Number(raw.download_clicks_total))
      ? Math.max(0, Math.round(Number(raw.download_clicks_total)))
      : 0,
    copy_link_clicks_total: Number.isFinite(Number(raw.copy_link_clicks_total))
      ? Math.max(0, Math.round(Number(raw.copy_link_clicks_total)))
      : 0,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
  };
}

export function sanitizeHttpUrl(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface ParsedPrice {
  currency: 'UGX' | 'USD';
  amount: number | null;
  formatted: string;
  hasPrice: boolean;
}

export function parsePriceInfo(rawPrice?: string | null, usdFallback?: string | null): ParsedPrice {
  const raw = String(rawPrice || '').trim();
  const usdRaw = String(usdFallback || '').trim();

  if (!raw && usdRaw) {
    const num = Number(usdRaw.replace(/[^0-9.]/g, ''));
    if (Number.isFinite(num) && num > 0) {
      return {
        currency: 'USD',
        amount: num,
        formatted: `$${num.toLocaleString('en-US', { minimumFractionDigits: num % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`,
        hasPrice: true,
      };
    }
  }

  const isUsd = /\$|usd|dollar/i.test(raw);
  const cleanedNumeric = raw.replace(/[^0-9.]/g, '');
  const numericValue = cleanedNumeric ? Number(cleanedNumeric) : NaN;

  if (!Number.isFinite(numericValue) || numericValue <= 0) {
    return {
      currency: isUsd ? 'USD' : 'UGX',
      amount: null,
      formatted: 'Price on request',
      hasPrice: false,
    };
  }

  if (isUsd) {
    return {
      currency: 'USD',
      amount: numericValue,
      formatted: `$${numericValue.toLocaleString('en-US', {
        minimumFractionDigits: numericValue % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
      })}`,
      hasPrice: true,
    };
  }

  return {
    currency: 'UGX',
    amount: Math.round(numericValue),
    formatted: `UGX ${Math.round(numericValue).toLocaleString('en-US')}`,
    hasPrice: true,
  };
}

export function isDjDropsProduct(product: Pick<Product, 'category'>): boolean {
  const cat = String(product.category || '').toLowerCase();
  return cat.includes('drop') || cat.includes('voiceover');
}

export function isDjSoftwareProduct(product: Pick<Product, 'category'>): boolean {
  const cat = String(product.category || '').toLowerCase();
  return cat.includes('software') || cat.includes('tool') || cat.includes('plugin');
}

export function isMusicLibraryProduct(product: Pick<Product, 'category'>): boolean {
  return !isDjDropsProduct(product) && !isDjSoftwareProduct(product);
}

export function buildWhatsAppUrl(number: string, message: string): string {
  const clean = String(number || DEFAULT_WHATSAPP).replace(/[^0-9]/g, '') || DEFAULT_WHATSAPP;
  return `https://wa.me/${clean}?text=${encodeURIComponent(message)}`;
}

export function buildPaymentConfirmedWhatsAppUrl(
  number: string,
  order: {
    order_reference?: string | null;
    product_name?: string | null;
    amount?: number | string | null;
    currency?: string | null;
    customer_name?: string | null;
    customer_email?: string | null;
    customer_phone?: string | null;
  },
): string {
  const amountNum = Number(order.amount ?? 0);
  const currency = String(order.currency || 'UGX').trim().toUpperCase();
  const formattedAmount =
    Number.isFinite(amountNum) && amountNum > 0
      ? currency === 'USD'
        ? `$${amountNum.toLocaleString('en-US')}`
        : `${currency} ${amountNum.toLocaleString('en-US')}`
      : '';

  const lines = [
    'Hello One Music Store, my payment is confirmed!',
    '',
    order.order_reference ? `Order Ref: ${order.order_reference}` : '',
    order.product_name ? `Product: ${order.product_name}` : '',
    formattedAmount ? `Amount: ${formattedAmount}` : '',
    order.customer_name ? `Customer Name: ${order.customer_name}` : '',
    order.customer_email ? `Email: ${order.customer_email}` : '',
    order.customer_phone ? `Phone: ${order.customer_phone}` : '',
  ].filter((line, idx) => idx === 1 || Boolean(line));

  return buildWhatsAppUrl(number, lines.join('\n'));
}

export function matchesProductSearch(
  product: Pick<Product, 'name' | 'category'>,
  rawQuery: string,
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const name = String(product.name || '').toLowerCase();
  const category = String(product.category || '').toLowerCase();
  if (name.includes(q) || category.includes(q)) return true;

  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    const combined = `${name} ${category}`;
    return tokens.every((token) => combined.includes(token));
  }
  return false;
}

export const MUSIC_GENRE_OPTIONS = [
  'Afrobeats',
  'Amapiano',
  'Dancehall',
  'Reggae',
  'Hip-Hop',
  'R&B',
  'Kompa',
  'Ugandan Music',
  'Nigerian Afrobeat',
  'Extended Intros',
  'Other',
];
