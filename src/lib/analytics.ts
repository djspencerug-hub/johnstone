import type { AnalyticsEventType } from '../types/store';

const VISITOR_STORAGE_KEY = 'oms_vid_v1';
const PRIOR_VISITOR_FLAG_KEY = 'oms_has_prior_sid_v1';
const SESSION_STORAGE_KEY = 'oms_sid_v1';
const SESSION_TS_STORAGE_KEY = 'oms_sid_ts_v1';
const SESSION_RETURNING_FLAG_KEY = 'oms_sid_returning_v1';
const IMPRESSIONS_STORAGE_KEY = 'oms_impr_v1';
const SEARCH_ATTR_STORAGE_KEY = 'oms_last_search_v1';

const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
const SEARCH_ATTRIBUTION_TTL_MS = 15 * 60 * 1000;
const CLICK_COOLDOWN_MS = 3000;
const FLUSH_INTERVAL_MS = 1200;
const MAX_BATCH_SIZE = 15;

export interface TrackEventPayload {
  event_id?: string;
  event_type: AnalyticsEventType;
  item_type?: 'product' | 'mega_bundle';
  item_id?: string;
  item_name?: string;
  link_id?: string;
  link_name?: string;
  category?: string;
  page_path?: string;
  search_query?: string;
  results_count?: number;
  amount?: number;
  currency?: string;
  metadata?: Record<string, unknown>;
}

interface QueuedAnalyticsEvent {
  event_id: string;
  session_id: string;
  visitor_id: string;
  is_returning: boolean;
  event_type: AnalyticsEventType;
  item_type?: 'product' | 'mega_bundle';
  item_id?: string;
  item_name?: string;
  link_id?: string;
  link_name?: string;
  category?: string;
  page_path: string;
  search_query?: string;
  results_count?: number;
  referrer: string;
  utm_source: string;
  device_type: 'desktop' | 'mobile' | 'tablet';
  amount?: number;
  currency?: string;
  metadata?: Record<string, unknown>;
}

const pendingQueue: QueuedAnalyticsEvent[] = [];
let flushTimer: number | null = null;
let lifecycleBound = false;
const recentClickTimestamps = new Map<string, number>();
const sessionImpressionsMemory = new Set<string>();
let lastTrackedPageKey = '';
let lastTrackedPageTs = 0;

function generateId(prefix: string): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
    }
  } catch {
    // ignore
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function safeReadLocal(key: string): string {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) || '' : '';
  } catch {
    return '';
  }
}

function safeWriteLocal(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function safeReadSession(key: string): string {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(key) || '' : '';
  } catch {
    return '';
  }
}

function safeWriteSession(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(key, value);
    }
  } catch {
    // ignore
  }
}

export function isAdminPath(pathname?: string): boolean {
  const path =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  return path.toLowerCase().startsWith('/admin');
}

export function detectDeviceType(): 'desktop' | 'mobile' | 'tablet' {
  if (typeof window === 'undefined') return 'desktop';
  const ua = (navigator.userAgent || '').toLowerCase();
  const width = window.innerWidth || 1280;
  if (/ipad|tablet/.test(ua) || (width >= 768 && width < 1024 && 'ontouchstart' in window)) {
    return 'tablet';
  }
  if (/mobi|android|iphone|ipod/.test(ua) || width < 768) {
    return 'mobile';
  }
  return 'desktop';
}

function getExternalReferrerHost(): string {
  if (typeof document === 'undefined' || !document.referrer) return '';
  try {
    const parsed = new URL(document.referrer);
    if (typeof window !== 'undefined' && parsed.hostname === window.location.hostname) {
      return '';
    }
    return parsed.hostname.toLowerCase().slice(0, 120);
  } catch {
    return '';
  }
}

function getUtmSource(): string {
  if (typeof window === 'undefined') return '';
  try {
    const params = new URLSearchParams(window.location.search);
    return (params.get('utm_source') || '').trim().slice(0, 80);
  } catch {
    return '';
  }
}

export function getAnalyticsIdentity(): {
  visitorId: string;
  sessionId: string;
  isReturning: boolean;
} {
  let visitorId = safeReadLocal(VISITOR_STORAGE_KEY);
  const hadVisitorBefore = Boolean(visitorId);
  if (!visitorId) {
    visitorId = generateId('vis');
    safeWriteLocal(VISITOR_STORAGE_KEY, visitorId);
  }

  const now = Date.now();
  let sessionId = safeReadSession(SESSION_STORAGE_KEY);
  const lastTs = Number(safeReadSession(SESSION_TS_STORAGE_KEY) || 0);
  let isReturning = safeReadSession(SESSION_RETURNING_FLAG_KEY) === '1';

  if (!sessionId || !Number.isFinite(lastTs) || now - lastTs > SESSION_TIMEOUT_MS) {
    const priorFlag = safeReadLocal(PRIOR_VISITOR_FLAG_KEY) === '1';
    isReturning = hadVisitorBefore && priorFlag;
    sessionId = generateId('ses');
    safeWriteSession(SESSION_STORAGE_KEY, sessionId);
    safeWriteSession(SESSION_RETURNING_FLAG_KEY, isReturning ? '1' : '0');
    safeWriteLocal(PRIOR_VISITOR_FLAG_KEY, '1');
    sessionImpressionsMemory.clear();
  }

  safeWriteSession(SESSION_TS_STORAGE_KEY, String(now));
  return { visitorId, sessionId, isReturning };
}

export function recordSearchAttribution(query: string): void {
  const clean = query.trim();
  if (clean.length < 2) return;
  safeWriteSession(
    SEARCH_ATTR_STORAGE_KEY,
    JSON.stringify({ query: clean.slice(0, 120), ts: Date.now() }),
  );
}

export function getActiveSearchAttribution(): string | null {
  const raw = safeReadSession(SEARCH_ATTR_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { query?: string; ts?: number };
    if (
      typeof parsed.query === 'string' &&
      parsed.query.trim().length >= 2 &&
      typeof parsed.ts === 'number' &&
      Date.now() - parsed.ts <= SEARCH_ATTRIBUTION_TTL_MS
    ) {
      return parsed.query.trim();
    }
  } catch {
    // ignore
  }
  return null;
}

function sendBatch(events: QueuedAnalyticsEvent[], useBeacon = false): void {
  if (events.length === 0 || typeof window === 'undefined') return;
  const body = JSON.stringify({ events });

  if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon('/api/analytics/track', blob)) {
        return;
      }
    } catch {
      // fall through to keepalive fetch
    }
  }

  void fetch('/api/analytics/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => undefined);
}

export function flushAnalytics(useBeacon = false): void {
  if (flushTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (pendingQueue.length === 0) return;

  while (pendingQueue.length > 0) {
    const chunk = pendingQueue.splice(0, MAX_BATCH_SIZE);
    sendBatch(chunk, useBeacon);
  }
}

function ensureLifecycleListeners(): void {
  if (lifecycleBound || typeof window === 'undefined') return;
  lifecycleBound = true;

  window.addEventListener('pagehide', () => flushAnalytics(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushAnalytics(true);
    }
  });
}

function scheduleFlush(): void {
  if (typeof window === 'undefined') return;
  ensureLifecycleListeners();
  if (pendingQueue.length >= MAX_BATCH_SIZE) {
    flushAnalytics(false);
    return;
  }
  if (flushTimer === null) {
    flushTimer = window.setTimeout(() => {
      flushTimer = null;
      flushAnalytics(false);
    }, FLUSH_INTERVAL_MS);
  }
}

function hasSessionImpression(sessionId: string, itemKey: string): boolean {
  const fullKey = `${sessionId}:${itemKey}`;
  if (sessionImpressionsMemory.has(fullKey)) return true;
  try {
    const raw = safeReadSession(IMPRESSIONS_STORAGE_KEY);
    if (raw) {
      const list = JSON.parse(raw) as string[];
      if (Array.isArray(list) && list.includes(fullKey)) {
        sessionImpressionsMemory.add(fullKey);
        return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

function markSessionImpression(sessionId: string, itemKey: string): void {
  const fullKey = `${sessionId}:${itemKey}`;
  sessionImpressionsMemory.add(fullKey);
  try {
    const raw = safeReadSession(IMPRESSIONS_STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as string[]) : [];
    const next = Array.isArray(list) ? list.slice(-150) : [];
    if (!next.includes(fullKey)) {
      next.push(fullKey);
      safeWriteSession(IMPRESSIONS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
}

export function trackAnalyticsEvent(
  payload: TrackEventPayload,
  options?: { flushNow?: boolean },
): void {
  if (typeof window === 'undefined') return;
  const currentPath = payload.page_path || window.location.pathname || '/';
  if (isAdminPath(currentPath) || isAdminPath(window.location.pathname)) {
    return;
  }

  const { visitorId, sessionId, isReturning } = getAnalyticsIdentity();

  if (payload.event_type === 'product_impression' && payload.item_id) {
    const itemKey = `${payload.item_type || 'product'}:${payload.item_id}`;
    if (hasSessionImpression(sessionId, itemKey)) {
      return;
    }
    markSessionImpression(sessionId, itemKey);
  }

  if (
    payload.event_type === 'download_click' ||
    payload.event_type === 'copy_link_click' ||
    payload.event_type === 'bundle_folder_click' ||
    payload.event_type === 'buy_now_click'
  ) {
    const dedupeKey = `${payload.event_type}:${payload.item_type || ''}:${payload.item_id || ''}:${payload.link_id || ''}`;
    const lastTap = recentClickTimestamps.get(dedupeKey) || 0;
    const now = Date.now();
    if (now - lastTap < CLICK_COOLDOWN_MS) {
      return;
    }
    recentClickTimestamps.set(dedupeKey, now);
  }

  const activeSearch = getActiveSearchAttribution();
  const metadata = { ...(payload.metadata || {}) };
  let searchQuery = payload.search_query;

  if (
    !searchQuery &&
    activeSearch &&
    (payload.event_type === 'product_click' ||
      payload.event_type === 'product_view' ||
      payload.event_type === 'buy_now_click' ||
      payload.event_type === 'checkout_start')
  ) {
    searchQuery = activeSearch;
    metadata.via_search = true;
  }

  pendingQueue.push({
    event_id: payload.event_id || generateId('evt'),
    session_id: sessionId,
    visitor_id: visitorId,
    is_returning: isReturning,
    event_type: payload.event_type,
    item_type: payload.item_type,
    item_id: payload.item_id,
    item_name: payload.item_name,
    link_id: payload.link_id,
    link_name: payload.link_name,
    category: payload.category,
    page_path: currentPath.slice(0, 160),
    search_query: searchQuery ? searchQuery.slice(0, 120) : undefined,
    results_count:
      typeof payload.results_count === 'number' && Number.isFinite(payload.results_count)
        ? Math.max(0, Math.round(payload.results_count))
        : undefined,
    referrer: getExternalReferrerHost(),
    utm_source: getUtmSource(),
    device_type: detectDeviceType(),
    amount:
      typeof payload.amount === 'number' && Number.isFinite(payload.amount)
        ? payload.amount
        : undefined,
    currency: payload.currency ? payload.currency.slice(0, 10) : undefined,
    metadata,
  });

  if (options?.flushNow) {
    flushAnalytics(true);
  } else {
    scheduleFlush();
  }
}

export function trackPageView(path: string): void {
  if (typeof window === 'undefined' || isAdminPath(path)) return;
  const normalized = path.slice(0, 160) || '/';
  const now = Date.now();
  if (normalized === lastTrackedPageKey && now - lastTrackedPageTs < 1500) {
    return;
  }
  lastTrackedPageKey = normalized;
  lastTrackedPageTs = now;
  trackAnalyticsEvent({
    event_type: 'page_view',
    page_path: normalized,
  });
}

export function trackSearchQuery(query: string, resultsCount: number, pagePath?: string): void {
  const clean = query.trim();
  if (clean.length < 2) return;
  recordSearchAttribution(clean);
  trackAnalyticsEvent({
    event_type: 'search',
    search_query: clean,
    results_count: resultsCount,
    page_path: pagePath,
  });
}
