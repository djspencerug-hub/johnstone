import type { MegaBundlePublic, Product, StoreSortMode } from '../types/store';

export type CatalogSortOption = StoreSortMode | 'featured' | 'az' | 'price-asc' | 'price-desc';

export const VALID_SORT_MODES: readonly StoreSortMode[] = [
  'most_popular',
  'newest',
  'price_asc',
  'price_desc',
  'manual',
] as const;

export function normalizeSortMode(raw?: unknown): StoreSortMode {
  const s = String(raw || '')
    .trim()
    .toLowerCase();
  if (s === 'newest') return 'newest';
  if (s === 'price_asc' || s === 'price-asc') return 'price_asc';
  if (s === 'price_desc' || s === 'price-desc') return 'price_desc';
  if (s === 'manual') return 'manual';
  if (s === 'most_popular' || s === 'featured' || !s) return 'most_popular';
  return 'most_popular';
}

export function normalizeCounter(val: unknown): number {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

export function getHistoricalDownloadClicks(item: {
  historical_download_clicks?: unknown;
}): number {
  return normalizeCounter(item.historical_download_clicks);
}

export function getNewDownloadClicks(item: {
  new_download_clicks?: unknown;
}): number {
  return normalizeCounter(item.new_download_clicks);
}

export function getAccumulatedDownloadClicks(item: {
  download_clicks_total?: unknown;
  historical_download_clicks?: unknown;
  new_download_clicks?: unknown;
}): number {
  const totalField = normalizeCounter(item.download_clicks_total);
  const summed = getHistoricalDownloadClicks(item) + getNewDownloadClicks(item);
  return Math.max(totalField, summed);
}

function parseSortablePrice(rawPrice?: string | null, usdFallback?: string | null): number | null {
  const raw = String(rawPrice || '').trim();
  const usd = String(usdFallback || '').trim();
  const candidate = raw || usd;
  if (!candidate) return null;
  const numeric = Number(candidate.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const isUsd = /\$|usd|dollar/i.test(candidate) || (!raw && Boolean(usd));
  // Normalize approximate USD comparison cleanly without altering display pricing
  return isUsd ? numeric * 3700 : numeric;
}

function parseTimestampMs(raw?: string | null): number {
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

export function sortCatalogProducts(
  items: Product[],
  mode: CatalogSortOption = 'most_popular',
): Product[] {
  const copy = [...items];

  if (mode === 'az') {
    return copy.sort((a, b) => a.name.localeCompare(b.name));
  }

  if (mode === 'price_asc' || mode === 'price-asc') {
    return copy.sort((a, b) => {
      const pa = parseSortablePrice(a.price, a.usd_price) ?? Number.MAX_SAFE_INTEGER;
      const pb = parseSortablePrice(b.price, b.usd_price) ?? Number.MAX_SAFE_INTEGER;
      if (pa !== pb) return pa - pb;
      return getAccumulatedDownloadClicks(b) - getAccumulatedDownloadClicks(a) || a.name.localeCompare(b.name);
    });
  }

  if (mode === 'price_desc' || mode === 'price-desc') {
    return copy.sort((a, b) => {
      const pa = parseSortablePrice(a.price, a.usd_price) ?? -1;
      const pb = parseSortablePrice(b.price, b.usd_price) ?? -1;
      if (pa !== pb) return pb - pa;
      return getAccumulatedDownloadClicks(b) - getAccumulatedDownloadClicks(a) || a.name.localeCompare(b.name);
    });
  }

  if (mode === 'newest') {
    return copy.sort((a, b) => {
      const ta = parseTimestampMs(a.created_at);
      const tb = parseTimestampMs(b.created_at);
      if (ta !== tb) return tb - ta;
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return a.name.localeCompare(b.name);
    });
  }

  if (mode === 'manual') {
    return copy.sort((a, b) => {
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      const ta = parseTimestampMs(a.created_at);
      const tb = parseTimestampMs(b.created_at);
      if (ta !== tb) return tb - ta;
      return a.name.localeCompare(b.name);
    });
  }

  // Default: 'most_popular' / 'featured' -> accumulated download clicks DESC,
  // preserving sort_order and newest tie-breaks so 0-click products remain neatly ordered.
  return copy.sort((a, b) => {
    const clicksDiff = getAccumulatedDownloadClicks(b) - getAccumulatedDownloadClicks(a);
    if (clicksDiff !== 0) return clicksDiff;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    const ta = parseTimestampMs(a.created_at);
    const tb = parseTimestampMs(b.created_at);
    if (ta !== tb) return tb - ta;
    return a.name.localeCompare(b.name);
  });
}

export function sortMegaBundles(
  items: MegaBundlePublic[],
  mode: CatalogSortOption = 'most_popular',
): MegaBundlePublic[] {
  const copy = [...items];

  if (mode === 'az') {
    return copy.sort((a, b) => a.name.localeCompare(b.name));
  }

  if (mode === 'price_asc' || mode === 'price-asc') {
    return copy.sort((a, b) => {
      if (a.price_ugx !== b.price_ugx) return a.price_ugx - b.price_ugx;
      return getAccumulatedDownloadClicks(b) - getAccumulatedDownloadClicks(a) || a.name.localeCompare(b.name);
    });
  }

  if (mode === 'price_desc' || mode === 'price-desc') {
    return copy.sort((a, b) => {
      if (a.price_ugx !== b.price_ugx) return b.price_ugx - a.price_ugx;
      return getAccumulatedDownloadClicks(b) - getAccumulatedDownloadClicks(a) || a.name.localeCompare(b.name);
    });
  }

  if (mode === 'newest') {
    return copy.sort((a, b) => {
      const ta = parseTimestampMs(a.created_at);
      const tb = parseTimestampMs(b.created_at);
      if (ta !== tb) return tb - ta;
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return a.name.localeCompare(b.name);
    });
  }

  if (mode === 'manual') {
    return copy.sort((a, b) => {
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      const ta = parseTimestampMs(a.created_at);
      const tb = parseTimestampMs(b.created_at);
      if (ta !== tb) return tb - ta;
      return a.name.localeCompare(b.name);
    });
  }

  return copy.sort((a, b) => {
    const clicksDiff = getAccumulatedDownloadClicks(b) - getAccumulatedDownloadClicks(a);
    if (clicksDiff !== 0) return clicksDiff;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    const ta = parseTimestampMs(a.created_at);
    const tb = parseTimestampMs(b.created_at);
    if (ta !== tb) return tb - ta;
    return a.name.localeCompare(b.name);
  });
}
