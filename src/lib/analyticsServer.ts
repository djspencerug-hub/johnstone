import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getAccumulatedDownloadClicks,
  getHistoricalDownloadClicks,
  getNewDownloadClicks,
  normalizeCounter,
} from './popularity';
import type {
  AnalyticsActivityResponse,
  AnalyticsActivityRow,
  AnalyticsBundleFolderStat,
  AnalyticsEventType,
  AnalyticsRange,
  AnalyticsSummaryResponse,
  AnalyticsTimeSeriesPoint,
  PopularityRankItem,
} from '../types/store';

export const PUBLIC_INGEST_EVENT_TYPES = new Set<AnalyticsEventType>([
  'page_view',
  'product_impression',
  'product_view',
  'product_click',
  'search',
  'audio_preview',
  'buy_now_click',
  'checkout_start',
  'download_click',
  'copy_link_click',
  'bundle_folder_click',
]);

export const ALL_ANALYTICS_EVENT_TYPES = new Set<AnalyticsEventType>([
  ...PUBLIC_INGEST_EVENT_TYPES,
  'payment_confirmed',
]);

export interface SanitizedAnalyticsEvent {
  event_id: string;
  session_id: string;
  visitor_id: string;
  is_returning: boolean;
  event_type: AnalyticsEventType;
  item_type: 'product' | 'mega_bundle' | null;
  item_id: string | null;
  item_name: string | null;
  link_id: string | null;
  link_name: string | null;
  category: string | null;
  page_path: string;
  search_query: string | null;
  results_count: number | null;
  referrer: string;
  utm_source: string;
  device_type: 'desktop' | 'mobile' | 'tablet' | 'unknown';
  country_code: string;
  amount: number | null;
  currency: string | null;
  metadata: Record<string, unknown>;
}

const PII_EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;

export function isMissingAnalyticsSchemaError(
  err: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    code === '42P01' ||
    code === '42703' ||
    /analytics_events|analytics_sessions|historical_download_clicks|download_clicks_total|does not exist|schema cache/i.test(
      msg,
    )
  );
}

export function isConfirmedPaidOrderStatus(rawStatus: unknown): boolean {
  const s = String(rawStatus || '')
    .trim()
    .toLowerCase();
  return (
    s === 'paid' ||
    s === 'completed' ||
    s === 'successful' ||
    s === 'succeeded' ||
    s === 'confirmed'
  );
}

export function normalizeAnalyticsRange(raw?: unknown): AnalyticsRange {
  const val = String(raw || '')
    .trim()
    .toLowerCase();
  if (val === 'today' || val === '24h') return 'today';
  if (val === '7d') return '7d';
  if (val === '30d') return '30d';
  if (val === '90d') return '90d';
  if (val === 'all') return 'all';
  return '30d';
}

export function getAnalyticsRangeWindow(
  range: AnalyticsRange,
  nowMs = Date.now(),
): {
  startIso: string | null;
  prevStartIso: string | null;
  prevEndIso: string | null;
  startMs: number | null;
  prevStartMs: number | null;
  prevEndMs: number | null;
} {
  const dayMs = 24 * 60 * 60 * 1000;
  if (range === 'all') {
    return {
      startIso: null,
      prevStartIso: null,
      prevEndIso: null,
      startMs: null,
      prevStartMs: null,
      prevEndMs: null,
    };
  }

  let startMs: number;
  let durationMs: number;
  if (range === 'today') {
    const d = new Date(nowMs);
    startMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    durationMs = dayMs;
  } else {
    const days = range === '7d' ? 7 : range === '90d' ? 90 : 30;
    durationMs = days * dayMs;
    startMs = nowMs - durationMs;
  }

  const prevEndMs = startMs;
  const prevStartMs = startMs - durationMs;

  return {
    startIso: new Date(startMs).toISOString(),
    prevStartIso: new Date(prevStartMs).toISOString(),
    prevEndIso: new Date(prevEndMs).toISOString(),
    startMs,
    prevStartMs,
    prevEndMs,
  };
}

function cleanShortString(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
}

function scrubSearchOrPath(raw: unknown, maxLen: number): string {
  const str = cleanShortString(raw, maxLen);
  if (!str) return '';
  if (PII_EMAIL_PATTERN.test(str)) {
    return str.replace(PII_EMAIL_PATTERN, '[redacted]');
  }
  return str;
}

function cleanPagePath(raw: unknown): string {
  const cleaned = cleanShortString(raw, 160);
  if (!cleaned) return '/';
  const withoutQuery = cleaned.split('?')[0].split('#')[0] || '/';
  return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
}

function cleanCountryCode(raw: unknown): string {
  const code = cleanShortString(raw, 4).toUpperCase();
  if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1') {
    return code;
  }
  return '';
}

function cleanDeviceType(raw: unknown): 'desktop' | 'mobile' | 'tablet' | 'unknown' {
  const val = cleanShortString(raw, 16).toLowerCase();
  if (val === 'desktop' || val === 'mobile' || val === 'tablet') return val;
  return 'unknown';
}

function cleanMetadata(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof src.via_search === 'boolean') out.via_search = src.via_search;
  if (typeof src.payment_method === 'string') {
    out.payment_method = cleanShortString(src.payment_method, 40);
  }
  if (typeof src.country_code === 'string') {
    const cc = cleanCountryCode(src.country_code);
    if (cc) out.country_code = cc;
  }
  if (typeof src.order_reference === 'string') {
    const ref = cleanShortString(src.order_reference, 64).replace(/[^a-zA-Z0-9_-]/g, '');
    if (ref) out.order_reference = ref;
  }
  if (typeof src.link_id === 'string') {
    const lid = cleanShortString(src.link_id, 64);
    if (lid) out.link_id = lid;
  }
  return out;
}

export function validateAndSanitizeAnalyticsBatch(
  body: unknown,
  headerCountryHint?: string | null,
):
  | { valid: true; events: SanitizedAnalyticsEvent[] }
  | { valid: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Invalid analytics payload.' };
  }
  const rawList = (body as { events?: unknown }).events;
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return { valid: false, error: 'events array must contain at least 1 event.' };
  }
  if (rawList.length > 25) {
    return { valid: false, error: 'Maximum 25 analytics events allowed per batch.' };
  }

  const fallbackCountry = cleanCountryCode(headerCountryHint || '');
  const sanitized: SanitizedAnalyticsEvent[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { valid: false, error: `Event #${i + 1} must be an object.` };
    }
    const rec = item as Record<string, unknown>;
    const eventType = cleanShortString(rec.event_type, 40) as AnalyticsEventType;
    if (!PUBLIC_INGEST_EVENT_TYPES.has(eventType)) {
      return { valid: false, error: `Unsupported or disallowed event_type at index ${i}.` };
    }

    const sessionId = cleanShortString(rec.session_id, 96).replace(/[^a-zA-Z0-9_-]/g, '');
    const visitorId = cleanShortString(rec.visitor_id, 96).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!sessionId || sessionId.length < 6 || !visitorId || visitorId.length < 6) {
      return { valid: false, error: `Invalid session_id or visitor_id at index ${i}.` };
    }

    const rawItemType = cleanShortString(rec.item_type, 24);
    const itemType: 'product' | 'mega_bundle' | null =
      rawItemType === 'product' || rawItemType === 'mega_bundle' ? rawItemType : null;

    const itemId = cleanShortString(rec.item_id, 80) || null;
    const itemName = cleanShortString(rec.item_name, 160) || null;
    const linkId = cleanShortString(rec.link_id, 80) || null;
    const linkName = cleanShortString(rec.link_name, 160) || null;
    const category = cleanShortString(rec.category, 80) || null;
    const pagePath = cleanPagePath(rec.page_path);
    const searchQuery = scrubSearchOrPath(rec.search_query, 120) || null;
    const rawResultsCount = rec.results_count;
    const resultsCount =
      typeof rawResultsCount === 'number' && Number.isFinite(rawResultsCount)
        ? Math.max(0, Math.round(rawResultsCount))
        : null;

    const rawAmount = rec.amount;
    const amount =
      typeof rawAmount === 'number' && Number.isFinite(rawAmount) && rawAmount >= 0
        ? rawAmount
        : null;
    const currency = cleanShortString(rec.currency, 10).toUpperCase() || null;

    const rawEventId = cleanShortString(rec.event_id, 120).replace(/[^a-zA-Z0-9:_-]/g, '');
    const eventId =
      rawEventId ||
      `srv_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 10)}`;

    const countryCode = cleanCountryCode(rec.country_code) || fallbackCountry;

    sanitized.push({
      event_id: eventId,
      session_id: sessionId,
      visitor_id: visitorId,
      is_returning: Boolean(rec.is_returning),
      event_type: eventType,
      item_type: itemType,
      item_id: itemId,
      item_name: itemName,
      link_id: linkId,
      link_name: linkName,
      category,
      page_path: pagePath,
      search_query: searchQuery,
      results_count: resultsCount,
      referrer: cleanShortString(rec.referrer, 120).toLowerCase(),
      utm_source: cleanShortString(rec.utm_source, 80),
      device_type: cleanDeviceType(rec.device_type),
      country_code: countryCode,
      amount,
      currency,
      metadata: cleanMetadata(rec.metadata),
    });
  }

  return { valid: true, events: sanitized };
}

async function incrementCounterOnTable(
  adminSupabase: SupabaseClient,
  table: 'music_packs' | 'mega_bundles',
  id: string,
  downloadDelta: number,
  copyDelta: number,
): Promise<void> {
  if (!id || (downloadDelta <= 0 && copyDelta <= 0)) return;
  try {
    const { data, error } = await adminSupabase
      .from(table)
      .select(
        'id, historical_download_clicks, new_download_clicks, download_clicks_total, copy_link_clicks_total',
      )
      .eq('id', id)
      .maybeSingle();

    if (error || !data) return;

    const rec = data as Record<string, unknown>;
    const historical = normalizeCounter(rec.historical_download_clicks);
    const currentNew = normalizeCounter(rec.new_download_clicks);
    const currentTotal = normalizeCounter(rec.download_clicks_total);
    const currentCopy = normalizeCounter(rec.copy_link_clicks_total);

    const nextNew = currentNew + downloadDelta;
    const nextTotal = Math.max(currentTotal + downloadDelta, historical + nextNew);
    const nextCopy = currentCopy + copyDelta;

    await adminSupabase
      .from(table)
      .update({
        new_download_clicks: nextNew,
        download_clicks_total: nextTotal,
        copy_link_clicks_total: nextCopy,
      })
      .eq('id', id);
  } catch {
    // non-fatal
  }
}

async function incrementBundleLinkCounters(
  adminSupabase: SupabaseClient,
  bundleId: string,
  linkId: string,
  downloadDelta: number,
  copyDelta: number,
): Promise<void> {
  if (!bundleId || !linkId || (downloadDelta <= 0 && copyDelta <= 0)) return;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(linkId)) {
    return;
  }
  try {
    const { data, error } = await adminSupabase
      .from('mega_bundle_links')
      .select('id, bundle_id, download_clicks, copy_link_clicks')
      .eq('id', linkId)
      .eq('bundle_id', bundleId)
      .maybeSingle();

    if (error || !data) return;
    const rec = data as Record<string, unknown>;
    await adminSupabase
      .from('mega_bundle_links')
      .update({
        download_clicks: normalizeCounter(rec.download_clicks) + downloadDelta,
        copy_link_clicks: normalizeCounter(rec.copy_link_clicks) + copyDelta,
      })
      .eq('id', linkId);
  } catch {
    // non-fatal
  }
}

export async function ingestAnalyticsBatch(
  adminSupabase: SupabaseClient | null,
  events: SanitizedAnalyticsEvent[],
): Promise<{
  ok: boolean;
  accepted: number;
  deduped: number;
  migrationRequired?: boolean;
}> {
  if (!adminSupabase || events.length === 0) {
    return { ok: true, accepted: 0, deduped: 0 };
  }

  const nowIso = new Date().toISOString();

  try {
    // 1. Deduplicate against existing event_id rows so retries never double-count counters
    const eventIds = Array.from(new Set(events.map((e) => e.event_id)));
    const { data: existingRows, error: lookupErr } = await adminSupabase
      .from('analytics_events')
      .select('event_id')
      .in('event_id', eventIds);

    if (lookupErr) {
      if (isMissingAnalyticsSchemaError(lookupErr)) {
        return { ok: true, accepted: 0, deduped: 0, migrationRequired: true };
      }
      return { ok: false, accepted: 0, deduped: 0 };
    }

    const existingEventIds = new Set(
      (existingRows || []).map((r) => String((r as Record<string, unknown>).event_id || '')),
    );
    const seenInBatch = new Set<string>();
    const freshEvents: SanitizedAnalyticsEvent[] = [];

    for (const ev of events) {
      if (existingEventIds.has(ev.event_id) || seenInBatch.has(ev.event_id)) {
        continue;
      }
      seenInBatch.add(ev.event_id);
      freshEvents.push(ev);
    }

    if (freshEvents.length === 0) {
      return { ok: true, accepted: 0, deduped: events.length };
    }

    // 2. Upsert visitor sessions cleanly
    const sessionGroups = new Map<
      string,
      {
        session_id: string;
        visitor_id: string;
        landing_path: string;
        referrer: string;
        utm_source: string;
        device_type: 'desktop' | 'mobile' | 'tablet' | 'unknown';
        country_code: string;
        is_returning: boolean;
        pageViewsDelta: number;
        eventDelta: number;
      }
    >();

    for (const ev of freshEvents) {
      const existing = sessionGroups.get(ev.session_id);
      if (!existing) {
        sessionGroups.set(ev.session_id, {
          session_id: ev.session_id,
          visitor_id: ev.visitor_id,
          landing_path: ev.page_path,
          referrer: ev.referrer,
          utm_source: ev.utm_source,
          device_type: ev.device_type,
          country_code: ev.country_code,
          is_returning: ev.is_returning,
          pageViewsDelta: ev.event_type === 'page_view' ? 1 : 0,
          eventDelta: 1,
        });
      } else {
        existing.pageViewsDelta += ev.event_type === 'page_view' ? 1 : 0;
        existing.eventDelta += 1;
        if (!existing.country_code && ev.country_code) existing.country_code = ev.country_code;
        if (!existing.referrer && ev.referrer) existing.referrer = ev.referrer;
        if (!existing.utm_source && ev.utm_source) existing.utm_source = ev.utm_source;
      }
    }

    const sessionIds = Array.from(sessionGroups.keys());
    const { data: existingSessions } = await adminSupabase
      .from('analytics_sessions')
      .select('session_id, first_seen_at, landing_path, referrer, utm_source, country_code, is_returning, page_views, event_count')
      .in('session_id', sessionIds);

    const existingSessionMap = new Map<string, Record<string, unknown>>();
    for (const row of existingSessions || []) {
      const rec = row as Record<string, unknown>;
      existingSessionMap.set(String(rec.session_id || ''), rec);
    }

    const sessionUpserts = Array.from(sessionGroups.values()).map((grp) => {
      const prev = existingSessionMap.get(grp.session_id);
      return {
        session_id: grp.session_id,
        visitor_id: grp.visitor_id,
        first_seen_at: prev?.first_seen_at ? String(prev.first_seen_at) : nowIso,
        last_seen_at: nowIso,
        landing_path: prev?.landing_path ? String(prev.landing_path) : grp.landing_path,
        referrer: prev?.referrer ? String(prev.referrer) : grp.referrer,
        utm_source: prev?.utm_source ? String(prev.utm_source) : grp.utm_source,
        device_type: grp.device_type,
        country_code: prev?.country_code ? String(prev.country_code) : grp.country_code,
        is_returning: prev ? Boolean(prev.is_returning) : grp.is_returning,
        page_views: normalizeCounter(prev?.page_views) + grp.pageViewsDelta,
        event_count: normalizeCounter(prev?.event_count) + grp.eventDelta,
      };
    });

    await adminSupabase
      .from('analytics_sessions')
      .upsert(sessionUpserts, { onConflict: 'session_id' });

    // 3. Insert fresh events idempotently
    const insertRows = freshEvents.map((ev) => ({
      event_id: ev.event_id,
      session_id: ev.session_id,
      visitor_id: ev.visitor_id,
      event_type: ev.event_type,
      item_type: ev.item_type,
      item_id: ev.item_id,
      item_name: ev.item_name,
      link_id: ev.link_id,
      link_name: ev.link_name,
      category: ev.category,
      page_path: ev.page_path,
      search_query: ev.search_query,
      results_count: ev.results_count,
      referrer: ev.referrer,
      device_type: ev.device_type,
      country_code: ev.country_code,
      amount: ev.amount,
      currency: ev.currency,
      metadata: ev.metadata,
      created_at: nowIso,
    }));

    const { data: insertedRows, error: insertErr } = await adminSupabase
      .from('analytics_events')
      .upsert(insertRows, { onConflict: 'event_id', ignoreDuplicates: true })
      .select('event_id, event_type, item_type, item_id, link_id');

    if (insertErr) {
      if (isMissingAnalyticsSchemaError(insertErr)) {
        return { ok: true, accepted: 0, deduped: events.length, migrationRequired: true };
      }
      return { ok: false, accepted: 0, deduped: events.length };
    }

    const actuallyInserted = (insertedRows || []) as Array<Record<string, unknown>>;

    // 4. Aggregate download_click & copy_link_click increments strictly from actually inserted rows
    const productDeltas = new Map<string, { download: number; copy: number }>();
    const bundleDeltas = new Map<string, { download: number; copy: number }>();
    const linkDeltas = new Map<string, { bundleId: string; linkId: string; download: number; copy: number }>();

    for (const row of actuallyInserted) {
      const eventType = String(row.event_type || '');
      if (eventType !== 'download_click' && eventType !== 'copy_link_click') continue;
      const itemId = typeof row.item_id === 'string' ? row.item_id.trim() : '';
      if (!itemId) continue;
      const itemType = String(row.item_type || 'product');
      const linkId = typeof row.link_id === 'string' ? row.link_id.trim() : '';
      const isDownload = eventType === 'download_click';

      if (itemType === 'mega_bundle') {
        const cur = bundleDeltas.get(itemId) || { download: 0, copy: 0 };
        if (isDownload) cur.download += 1;
        else cur.copy += 1;
        bundleDeltas.set(itemId, cur);

        if (linkId) {
          const lkKey = `${itemId}:${linkId}`;
          const lkCur = linkDeltas.get(lkKey) || {
            bundleId: itemId,
            linkId,
            download: 0,
            copy: 0,
          };
          if (isDownload) lkCur.download += 1;
          else lkCur.copy += 1;
          linkDeltas.set(lkKey, lkCur);
        }
      } else {
        const cur = productDeltas.get(itemId) || { download: 0, copy: 0 };
        if (isDownload) cur.download += 1;
        else cur.copy += 1;
        productDeltas.set(itemId, cur);
      }
    }

    await Promise.all([
      ...Array.from(productDeltas.entries()).map(([id, delta]) =>
        incrementCounterOnTable(adminSupabase, 'music_packs', id, delta.download, delta.copy),
      ),
      ...Array.from(bundleDeltas.entries()).map(([id, delta]) =>
        incrementCounterOnTable(adminSupabase, 'mega_bundles', id, delta.download, delta.copy),
      ),
      ...Array.from(linkDeltas.values()).map((lk) =>
        incrementBundleLinkCounters(
          adminSupabase,
          lk.bundleId,
          lk.linkId,
          lk.download,
          lk.copy,
        ),
      ),
    ]);

    return {
      ok: true,
      accepted: actuallyInserted.length,
      deduped: Math.max(0, events.length - actuallyInserted.length),
    };
  } catch {
    return { ok: false, accepted: 0, deduped: 0 };
  }
}

export async function recordServerPaymentConfirmedEvent(
  adminSupabase: SupabaseClient | null,
  order: Record<string, unknown>,
): Promise<void> {
  if (!adminSupabase || !order?.id) return;
  const orderId = String(order.id);
  const itemType =
    String(order.item_type || '').trim() === 'mega_bundle' || Boolean(order.bundle_id)
      ? 'mega_bundle'
      : 'product';
  const itemId =
    itemType === 'mega_bundle'
      ? order.bundle_id
        ? String(order.bundle_id)
        : null
      : order.pack_id
        ? String(order.pack_id)
        : null;
  const itemName =
    typeof order.product_name === 'string' && order.product_name.trim()
      ? order.product_name.trim()
      : typeof order.pack_name === 'string' && order.pack_name.trim()
        ? order.pack_name.trim()
        : itemType === 'mega_bundle'
          ? 'Custom Mega Bundle'
          : 'Digital Product';

  const metadata =
    order.metadata && typeof order.metadata === 'object' && !Array.isArray(order.metadata)
      ? (order.metadata as Record<string, unknown>)
      : {};
  const analyticsSessionId =
    typeof metadata.analytics_session_id === 'string' && metadata.analytics_session_id.trim()
      ? metadata.analytics_session_id.trim().slice(0, 96)
      : `order_${orderId.slice(0, 36)}`;
  const analyticsVisitorId =
    typeof metadata.analytics_visitor_id === 'string' && metadata.analytics_visitor_id.trim()
      ? metadata.analytics_visitor_id.trim().slice(0, 96)
      : `cust_${orderId.slice(0, 36)}`;

  try {
    await adminSupabase.from('analytics_events').upsert(
      {
        event_id: `payment_confirmed:${orderId}`,
        session_id: analyticsSessionId,
        visitor_id: analyticsVisitorId,
        event_type: 'payment_confirmed',
        item_type: itemType,
        item_id: itemId,
        item_name: itemName,
        category: itemType === 'mega_bundle' ? 'Mega Bundle' : null,
        page_path: '/checkout',
        search_query:
          typeof metadata.search_query === 'string' && metadata.search_query.trim()
            ? metadata.search_query.trim().slice(0, 120)
            : null,
        referrer: '',
        device_type: 'unknown',
        country_code: cleanCountryCode(metadata.country_code),
        amount: Number.isFinite(Number(order.amount)) ? Number(order.amount) : null,
        currency: order.currency ? String(order.currency).trim().toUpperCase().slice(0, 10) : 'UGX',
        metadata: {
          order_reference: order.order_reference ? String(order.order_reference) : undefined,
          via_search: Boolean(metadata.search_query),
        },
        created_at: new Date().toISOString(),
      },
      { onConflict: 'event_id', ignoreDuplicates: true },
    );
  } catch {
    // non-fatal if migration hasn't run yet
  }
}

export interface AggregateAnalyticsInput {
  range: AnalyticsRange;
  itemId?: string | null;
  category?: string | null;
  eventType?: string | null;
  events: Array<Record<string, unknown>>;
  prevEvents: Array<Record<string, unknown>>;
  sessions: Array<Record<string, unknown>>;
  orders: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  bundles: Array<Record<string, unknown>>;
  bundleLinks: Array<Record<string, unknown>>;
  nowMs?: number;
  migrationRequired?: boolean;
}

function resolveEventCategory(
  ev: Record<string, unknown>,
  productCategoryById: Map<string, string>,
): string {
  if (typeof ev.category === 'string' && ev.category.trim()) {
    return ev.category.trim();
  }
  const itemType = String(ev.item_type || '');
  const itemId = typeof ev.item_id === 'string' ? ev.item_id : '';
  if (itemType === 'mega_bundle') return 'Mega Bundle';
  if (itemId && productCategoryById.has(itemId)) {
    return productCategoryById.get(itemId) || 'Other';
  }
  return 'Other';
}

function buildTimeSeriesBuckets(
  range: AnalyticsRange,
  nowMs: number,
): Array<{ bucket: string; label: string }> {
  if (range === 'today') {
    const d = new Date(nowMs);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const day = d.getUTCDate();
    const list: Array<{ bucket: string; label: string }> = [];
    for (let h = 0; h < 24; h++) {
      const hourStr = String(h).padStart(2, '0');
      const bucket = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}T${hourStr}`;
      list.push({ bucket, label: `${hourStr}:00` });
    }
    return list;
  }

  const daysCount = range === '7d' ? 7 : range === '90d' ? 90 : range === 'all' ? 30 : 30;
  const dayMs = 24 * 60 * 60 * 1000;
  const list: Array<{ bucket: string; label: string }> = [];
  for (let i = daysCount - 1; i >= 0; i--) {
    const dt = new Date(nowMs - i * dayMs);
    const bucket = dt.toISOString().slice(0, 10);
    const label = dt.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    list.push({ bucket, label });
  }
  return list;
}

export function aggregateAnalyticsSummary(input: AggregateAnalyticsInput): AnalyticsSummaryResponse {
  const nowMs = input.nowMs ?? Date.now();
  const windowInfo = getAnalyticsRangeWindow(input.range, nowMs);

  const productCategoryById = new Map<string, string>();
  const productById = new Map<string, Record<string, unknown>>();
  const categorySet = new Set<string>();

  for (const p of input.products) {
    const pid = String(p.id || '');
    const cat = String(p.category || 'Other').trim() || 'Other';
    if (pid) {
      productById.set(pid, p);
      productCategoryById.set(pid, cat);
    }
    categorySet.add(cat);
  }

  const bundleById = new Map<string, Record<string, unknown>>();
  for (const b of input.bundles) {
    const bid = String(b.id || '');
    if (bid) bundleById.set(bid, b);
    categorySet.add('Mega Bundle');
  }

  const targetItemFilter = (input.itemId || '').trim();
  const targetCategoryFilter = (input.category || '').trim();
  const targetEventTypeFilter = (input.eventType || '').trim();

  const matchesFilters = (ev: Record<string, unknown>): boolean => {
    if (targetEventTypeFilter && String(ev.event_type || '') !== targetEventTypeFilter) {
      return false;
    }
    if (targetItemFilter) {
      const evKey = `${String(ev.item_type || 'product')}:${String(ev.item_id || '')}`;
      if (String(ev.item_id || '') !== targetItemFilter && evKey !== targetItemFilter) {
        return false;
      }
    }
    if (targetCategoryFilter) {
      const cat = resolveEventCategory(ev, productCategoryById);
      if (cat !== targetCategoryFilter) return false;
    }
    return true;
  };

  const filteredEvents = input.events.filter(matchesFilters);
  const filteredPrevEvents = input.prevEvents.filter(matchesFilters);

  const inRangeOrders = input.orders.filter((o) => {
    if (windowInfo.startMs !== null) {
      const ts = Date.parse(String(o.created_at || ''));
      if (!Number.isFinite(ts) || ts < windowInfo.startMs) return false;
    }
    if (targetItemFilter) {
      const isBundle = String(o.item_type || '') === 'mega_bundle' || Boolean(o.bundle_id);
      const oid = isBundle ? String(o.bundle_id || '') : String(o.pack_id || '');
      const okey = `${isBundle ? 'mega_bundle' : 'product'}:${oid}`;
      if (oid !== targetItemFilter && okey !== targetItemFilter) return false;
    }
    if (targetCategoryFilter) {
      const isBundle = String(o.item_type || '') === 'mega_bundle' || Boolean(o.bundle_id);
      const oCat = isBundle
        ? 'Mega Bundle'
        : productCategoryById.get(String(o.pack_id || '')) || 'Other';
      if (oCat !== targetCategoryFilter) return false;
    }
    return true;
  });

  // Overview Traffic Metrics
  const hasScopedFilter = Boolean(targetItemFilter || targetCategoryFilter || targetEventTypeFilter);
  const matchingSessionIds = new Set(
    filteredEvents.map((e) => String(e.session_id || '')).filter(Boolean),
  );
  const scopedSessions = hasScopedFilter
    ? input.sessions.filter((s) => matchingSessionIds.has(String(s.session_id || '')))
    : input.sessions;

  const visitorIds = new Set<string>();
  const newVisitorIds = new Set<string>();
  const returningVisitorIds = new Set<string>();
  let sessionDurationSumSec = 0;
  let sessionDurationCount = 0;

  for (const s of scopedSessions) {
    const vid = String(s.visitor_id || '');
    if (vid) {
      visitorIds.add(vid);
      if (Boolean(s.is_returning)) returningVisitorIds.add(vid);
      else newVisitorIds.add(vid);
    }
    const firstMs = Date.parse(String(s.first_seen_at || ''));
    const lastMs = Date.parse(String(s.last_seen_at || ''));
    if (Number.isFinite(firstMs) && Number.isFinite(lastMs) && lastMs >= firstMs) {
      const durSec = Math.min(7200, Math.round((lastMs - firstMs) / 1000));
      if (durSec > 0) {
        sessionDurationSumSec += durSec;
        sessionDurationCount += 1;
      }
    }
  }

  for (const ev of filteredEvents) {
    const vid = String(ev.visitor_id || '');
    if (vid && !vid.startsWith('cust_')) {
      visitorIds.add(vid);
    }
  }

  const totalPageViews = filteredEvents.filter((e) => String(e.event_type || '') === 'page_view').length;
  const totalVisits = scopedSessions.length > 0 ? scopedSessions.length : matchingSessionIds.size;

  // Funnel & Revenue (revenue strictly from confirmed paid payment_orders)
  const paidOrders = inRangeOrders.filter((o) => isConfirmedPaidOrderStatus(o.status));
  const revenueByCurrency: Record<string, number> = {};
  for (const o of paidOrders) {
    const cur = String(o.currency || 'UGX').trim().toUpperCase() || 'UGX';
    const amt = Number(o.amount || 0);
    if (Number.isFinite(amt) && amt > 0) {
      revenueByCurrency[cur] = (revenueByCurrency[cur] || 0) + amt;
    }
  }

  const productClicks = filteredEvents.filter((e) => String(e.event_type || '') === 'product_click').length;
  const buyNowClicks = filteredEvents.filter((e) => String(e.event_type || '') === 'buy_now_click').length;
  const checkoutStarts = filteredEvents.filter((e) => String(e.event_type || '') === 'checkout_start').length;
  const downloadClicksPeriod = filteredEvents.filter(
    (e) => String(e.event_type || '') === 'download_click',
  ).length;
  const copyLinkClicksPeriod = filteredEvents.filter(
    (e) => String(e.event_type || '') === 'copy_link_click',
  ).length;

  const checkoutBase = Math.max(checkoutStarts, paidOrders.length);
  const checkoutToPaidRatePct =
    checkoutBase > 0 ? Math.min(100, Number(((paidOrders.length / checkoutBase) * 100).toFixed(1))) : 0;

  // Search analytics
  const searchEvents = filteredEvents.filter((e) => String(e.event_type || '') === 'search');
  const queryAgg = new Map<string, { searches: number; sumResults: number; zeroCount: number }>();
  const searchSessionIds = new Set<string>();
  let zeroResultCount = 0;

  for (const ev of searchEvents) {
    const q = String(ev.search_query || '').trim().toLowerCase();
    if (!q) continue;
    searchSessionIds.add(String(ev.session_id || ''));
    const resCount = normalizeCounter(ev.results_count);
    const cur = queryAgg.get(q) || { searches: 0, sumResults: 0, zeroCount: 0 };
    cur.searches += 1;
    cur.sumResults += resCount;
    if (resCount === 0) {
      cur.zeroCount += 1;
      zeroResultCount += 1;
    }
    queryAgg.set(q, cur);
  }

  const topQueries = Array.from(queryAgg.entries())
    .sort(([, a], [, b]) => b.searches - a.searches)
    .slice(0, 15)
    .map(([query, stats]) => ({
      query,
      searches: stats.searches,
      avgResults: Number((stats.sumResults / stats.searches).toFixed(1)),
      zeroResult: stats.zeroCount === stats.searches,
    }));

  const zeroResultQueries = Array.from(queryAgg.entries())
    .filter(([, stats]) => stats.zeroCount > 0)
    .sort(([, a], [, b]) => b.zeroCount - a.zeroCount)
    .slice(0, 10)
    .map(([query, stats]) => ({ query, searches: stats.zeroCount }));

  const postSearchOpens = filteredEvents.filter((ev) => {
    const et = String(ev.event_type || '');
    if (et !== 'product_click' && et !== 'product_view') return false;
    const meta = (ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : {}) as Record<
      string,
      unknown
    >;
    return Boolean(meta.via_search) || Boolean(ev.search_query);
  }).length;

  const searchCheckoutItemCounts = new Map<string, number>();
  for (const ev of filteredEvents) {
    if (String(ev.event_type || '') !== 'checkout_start') continue;
    const sid = String(ev.session_id || '');
    const meta = (ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : {}) as Record<
      string,
      unknown
    >;
    const hasSearchContext =
      Boolean(meta.via_search) || Boolean(ev.search_query) || (sid && searchSessionIds.has(sid));
    if (!hasSearchContext) continue;
    const itemId = typeof ev.item_id === 'string' ? ev.item_id.trim() : '';
    const itemType = String(ev.item_type || 'product') === 'mega_bundle' ? 'mega_bundle' : 'product';
    if (itemId) {
      const k = `${itemType}:${itemId}`;
      searchCheckoutItemCounts.set(k, (searchCheckoutItemCounts.get(k) || 0) + 1);
    }
  }

  let matchedPaidViaSearchCheckout = 0;
  for (const o of paidOrders) {
    const isBundle = String(o.item_type || '') === 'mega_bundle' || Boolean(o.bundle_id);
    const oid = isBundle ? String(o.bundle_id || '') : String(o.pack_id || '');
    if (!oid) continue;
    const k = `${isBundle ? 'mega_bundle' : 'product'}:${oid}`;
    const available = searchCheckoutItemCounts.get(k) || 0;
    if (available > 0) {
      matchedPaidViaSearchCheckout += 1;
      searchCheckoutItemCounts.set(k, available - 1);
    }
  }

  const postSearchPaidSessions = new Set(
    filteredEvents
      .filter((ev) => {
        if (String(ev.event_type || '') !== 'payment_confirmed') return false;
        const meta = (ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : {}) as Record<
          string,
          unknown
        >;
        return (
          Boolean(meta.via_search) ||
          Boolean(ev.search_query) ||
          searchSessionIds.has(String(ev.session_id || ''))
        );
      })
      .map((ev) => String(ev.session_id || '')),
  );
  const postSearchPaidOrders = paidOrders.filter((o) => {
    const meta = (o.metadata && typeof o.metadata === 'object' ? o.metadata : {}) as Record<
      string,
      unknown
    >;
    const sid = typeof meta.analytics_session_id === 'string' ? meta.analytics_session_id : '';
    return Boolean(meta.search_query) || (sid && searchSessionIds.has(sid));
  }).length;
  const postSearchPurchases = Math.min(
    paidOrders.length,
    Math.max(postSearchPaidSessions.size, postSearchPaidOrders, matchedPaidViaSearchCheckout),
  );

  // Breakdowns (Pages, Referrers, Devices, Countries)
  const pageAgg = new Map<string, { views: number; visitors: Set<string> }>();
  for (const ev of filteredEvents) {
    if (String(ev.event_type || '') !== 'page_view') continue;
    const path = String(ev.page_path || '/');
    const cur = pageAgg.get(path) || { views: 0, visitors: new Set<string>() };
    cur.views += 1;
    if (ev.visitor_id) cur.visitors.add(String(ev.visitor_id));
    pageAgg.set(path, cur);
  }
  const topPages = Array.from(pageAgg.entries())
    .sort(([, a], [, b]) => b.views - a.views)
    .slice(0, 10)
    .map(([path, stats]) => ({ path, views: stats.views, visitors: stats.visitors.size }));

  const sourceAgg = new Map<string, number>();
  const deviceAgg = new Map<string, number>();
  const countryAgg = new Map<string, number>();

  for (const s of scopedSessions) {
    const utm = String(s.utm_source || '').trim();
    const ref = String(s.referrer || '').trim();
    const srcLabel = utm ? `UTM: ${utm}` : ref || 'Direct';
    sourceAgg.set(srcLabel, (sourceAgg.get(srcLabel) || 0) + 1);

    const dev = String(s.device_type || 'unknown');
    deviceAgg.set(dev, (deviceAgg.get(dev) || 0) + 1);

    const cc = String(s.country_code || '').trim() || 'Unknown';
    countryAgg.set(cc, (countryAgg.get(cc) || 0) + 1);
  }

  const totalSessionsForDevices = Math.max(1, scopedSessions.length);
  const trafficSources = Array.from(sourceAgg.entries())
    .sort(([, a], [, b]) => b - a)
    .slice(0, 8)
    .map(([source, visits]) => ({ source, visits }));
  const devices = Array.from(deviceAgg.entries())
    .sort(([, a], [, b]) => b - a)
    .map(([device, sessions]) => ({
      device,
      sessions,
      pct: Number(((sessions / totalSessionsForDevices) * 100).toFixed(1)),
    }));
  const countries = Array.from(countryAgg.entries())
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10)
    .map(([country, sessions]) => ({ country, sessions }));

  // Time Series
  const bucketDefs = buildTimeSeriesBuckets(input.range, nowMs);
  const bucketMap = new Map<
    string,
    { visitors: Set<string>; pageViews: number; downloadClicks: number; paidOrders: number; revenueUgx: number }
  >();
  for (const b of bucketDefs) {
    bucketMap.set(b.bucket, {
      visitors: new Set<string>(),
      pageViews: 0,
      downloadClicks: 0,
      paidOrders: 0,
      revenueUgx: 0,
    });
  }

  const bucketLen = input.range === 'today' ? 13 : 10;
  for (const ev of filteredEvents) {
    const createdAt = String(ev.created_at || '');
    const bKey = createdAt.slice(0, bucketLen);
    const entry = bucketMap.get(bKey);
    if (!entry) continue;
    const vid = String(ev.visitor_id || '');
    if (vid && !vid.startsWith('cust_')) entry.visitors.add(vid);
    const et = String(ev.event_type || '');
    if (et === 'page_view') entry.pageViews += 1;
    if (et === 'download_click') entry.downloadClicks += 1;
  }

  for (const o of paidOrders) {
    const bKey = String(o.created_at || '').slice(0, bucketLen);
    const entry = bucketMap.get(bKey);
    if (!entry) continue;
    entry.paidOrders += 1;
    const cur = String(o.currency || 'UGX').trim().toUpperCase();
    const amt = Number(o.amount || 0);
    if (Number.isFinite(amt) && amt > 0 && cur === 'UGX') {
      entry.revenueUgx += amt;
    }
  }

  const timeSeries: AnalyticsTimeSeriesPoint[] = bucketDefs.map((b) => {
    const d = bucketMap.get(b.bucket)!;
    return {
      bucket: b.bucket,
      label: b.label,
      visitors: d.visitors.size,
      pageViews: d.pageViews,
      downloadClicks: d.downloadClicks,
      paidOrders: d.paidOrders,
      revenueUgx: d.revenueUgx,
    };
  });

  // Per-Product & Mega Bundle Popularity Ranking
  const eventStatsByKey = new Map<
    string,
    {
      impressions: number;
      productClicks: number;
      audioPreviews: number;
      buyNowClicks: number;
      checkoutStarts: number;
      recentPeriodClicks: number;
      copyLinkClicks: number;
      lastActivityAt: string | null;
      linkDownloads: Map<string, number>;
      linkCopies: Map<string, number>;
    }
  >();

  const ensureStat = (key: string) => {
    let rec = eventStatsByKey.get(key);
    if (!rec) {
      rec = {
        impressions: 0,
        productClicks: 0,
        audioPreviews: 0,
        buyNowClicks: 0,
        checkoutStarts: 0,
        recentPeriodClicks: 0,
        copyLinkClicks: 0,
        lastActivityAt: null,
        linkDownloads: new Map<string, number>(),
        linkCopies: new Map<string, number>(),
      };
      eventStatsByKey.set(key, rec);
    }
    return rec;
  };

  for (const ev of filteredEvents) {
    const itemId = typeof ev.item_id === 'string' ? ev.item_id.trim() : '';
    if (!itemId) continue;
    const itemType = String(ev.item_type || 'product') === 'mega_bundle' ? 'mega_bundle' : 'product';
    const key = `${itemType}:${itemId}`;
    const st = ensureStat(key);
    const createdAt = String(ev.created_at || '');
    if (createdAt && (!st.lastActivityAt || createdAt > st.lastActivityAt)) {
      st.lastActivityAt = createdAt;
    }
    const et = String(ev.event_type || '');
    if (et === 'product_impression') st.impressions += 1;
    else if (et === 'product_click') st.productClicks += 1;
    else if (et === 'audio_preview') st.audioPreviews += 1;
    else if (et === 'buy_now_click') st.buyNowClicks += 1;
    else if (et === 'checkout_start') st.checkoutStarts += 1;
    else if (et === 'download_click') {
      st.recentPeriodClicks += 1;
      const lid = typeof ev.link_id === 'string' ? ev.link_id : '';
      if (lid) st.linkDownloads.set(lid, (st.linkDownloads.get(lid) || 0) + 1);
    } else if (et === 'copy_link_click') {
      st.copyLinkClicks += 1;
      const lid = typeof ev.link_id === 'string' ? ev.link_id : '';
      if (lid) st.linkCopies.set(lid, (st.linkCopies.get(lid) || 0) + 1);
    }
  }

  const prevDownloadClicksByKey = new Map<string, number>();
  for (const ev of filteredPrevEvents) {
    if (String(ev.event_type || '') !== 'download_click') continue;
    const itemId = typeof ev.item_id === 'string' ? ev.item_id.trim() : '';
    if (!itemId) continue;
    const itemType = String(ev.item_type || 'product') === 'mega_bundle' ? 'mega_bundle' : 'product';
    const key = `${itemType}:${itemId}`;
    prevDownloadClicksByKey.set(key, (prevDownloadClicksByKey.get(key) || 0) + 1);
  }

  const orderStatsByKey = new Map<
    string,
    { confirmedOrders: number; revenueByCurrency: Record<string, number> }
  >();
  for (const o of paidOrders) {
    const isBundle = String(o.item_type || '') === 'mega_bundle' || Boolean(o.bundle_id);
    const itemId = isBundle ? String(o.bundle_id || '') : String(o.pack_id || '');
    if (!itemId) continue;
    const key = `${isBundle ? 'mega_bundle' : 'product'}:${itemId}`;
    const cur = orderStatsByKey.get(key) || { confirmedOrders: 0, revenueByCurrency: {} };
    cur.confirmedOrders += 1;
    const currency = String(o.currency || 'UGX').trim().toUpperCase() || 'UGX';
    const amt = Number(o.amount || 0);
    if (Number.isFinite(amt) && amt > 0) {
      cur.revenueByCurrency[currency] = (cur.revenueByCurrency[currency] || 0) + amt;
    }
    orderStatsByKey.set(key, cur);
  }

  const linksByBundleId = new Map<string, Array<Record<string, unknown>>>();
  for (const linkRow of input.bundleLinks) {
    const bid = String(linkRow.bundle_id || '');
    if (!bid) continue;
    const arr = linksByBundleId.get(bid) || [];
    arr.push(linkRow);
    linksByBundleId.set(bid, arr);
  }

  const rawRankItems: Array<PopularityRankItem & { sortOrder: number; createdAt: string }> = [];

  for (const p of input.products) {
    const id = String(p.id || '');
    if (!id) continue;
    const key = `product:${id}`;
    const cat = String(p.category || 'Other').trim() || 'Other';
    if (targetItemFilter && id !== targetItemFilter && key !== targetItemFilter) continue;
    if (targetCategoryFilter && cat !== targetCategoryFilter) continue;

    const st = ensureStat(key);
    const ost = orderStatsByKey.get(key) || { confirmedOrders: 0, revenueByCurrency: {} };
    const historicalClicks = getHistoricalDownloadClicks(p);
    const newClicksFromCol = getNewDownloadClicks(p);
    const totalFromCol = getAccumulatedDownloadClicks(p);
    const newClicks = Math.max(newClicksFromCol, st.recentPeriodClicks);
    const totalDownloadClicks = Math.max(totalFromCol, historicalClicks + newClicks);
    const copyLinkClicks = Math.max(normalizeCounter(p.copy_link_clicks_total), st.copyLinkClicks);

    const denom = st.checkoutStarts > 0 ? st.checkoutStarts : Math.max(st.productClicks, ost.confirmedOrders);
    const conversionRatePct =
      denom > 0 ? Math.min(100, Number(((ost.confirmedOrders / denom) * 100).toFixed(1))) : 0;

    rawRankItems.push({
      rank: 0,
      periodRankDelta: null,
      itemType: 'product',
      itemId: id,
      name: String(p.name || 'Untitled Release'),
      category: cat,
      published: p.published !== false,
      impressions: st.impressions,
      productClicks: st.productClicks,
      audioPreviews: st.audioPreviews,
      buyNowClicks: st.buyNowClicks,
      checkoutStarts: st.checkoutStarts,
      confirmedOrders: ost.confirmedOrders,
      revenueByCurrency: ost.revenueByCurrency,
      conversionRatePct,
      historicalClicks,
      newClicks,
      totalDownloadClicks,
      recentPeriodClicks: st.recentPeriodClicks,
      copyLinkClicks,
      lastActivityAt: st.lastActivityAt,
      sortOrder: normalizeCounter(p.sort_order),
      createdAt: String(p.created_at || ''),
    });
  }

  for (const b of input.bundles) {
    const id = String(b.id || '');
    if (!id) continue;
    const key = `mega_bundle:${id}`;
    if (targetItemFilter && id !== targetItemFilter && key !== targetItemFilter) continue;
    if (targetCategoryFilter && targetCategoryFilter !== 'Mega Bundle') continue;

    const st = ensureStat(key);
    const ost = orderStatsByKey.get(key) || { confirmedOrders: 0, revenueByCurrency: {} };
    const historicalClicks = getHistoricalDownloadClicks(b);
    const newClicksFromCol = getNewDownloadClicks(b);
    const totalFromCol = getAccumulatedDownloadClicks(b);
    const newClicks = Math.max(newClicksFromCol, st.recentPeriodClicks);
    const totalDownloadClicks = Math.max(totalFromCol, historicalClicks + newClicks);
    const copyLinkClicks = Math.max(normalizeCounter(b.copy_link_clicks_total), st.copyLinkClicks);

    const denom = st.checkoutStarts > 0 ? st.checkoutStarts : Math.max(st.productClicks, ost.confirmedOrders);
    const conversionRatePct =
      denom > 0 ? Math.min(100, Number(((ost.confirmedOrders / denom) * 100).toFixed(1))) : 0;

    const folderRows = linksByBundleId.get(id) || [];
    const folderStats: AnalyticsBundleFolderStat[] = folderRows.map((lr) => {
      const lid = String(lr.id || '');
      return {
        linkId: lid,
        linkName: String(lr.link_name || 'Google Drive Folder'),
        downloadClicks: Math.max(normalizeCounter(lr.download_clicks), st.linkDownloads.get(lid) || 0),
        copyLinkClicks: Math.max(normalizeCounter(lr.copy_link_clicks), st.linkCopies.get(lid) || 0),
      };
    });

    rawRankItems.push({
      rank: 0,
      periodRankDelta: null,
      itemType: 'mega_bundle',
      itemId: id,
      name: String(b.name || 'Custom Mega Bundle'),
      category: 'Mega Bundle',
      published: Boolean(b.is_active) && Boolean(b.show_on_storefront),
      impressions: st.impressions,
      productClicks: st.productClicks,
      audioPreviews: 0,
      buyNowClicks: st.buyNowClicks,
      checkoutStarts: st.checkoutStarts,
      confirmedOrders: ost.confirmedOrders,
      revenueByCurrency: ost.revenueByCurrency,
      conversionRatePct,
      historicalClicks,
      newClicks,
      totalDownloadClicks,
      recentPeriodClicks: st.recentPeriodClicks,
      copyLinkClicks,
      lastActivityAt: st.lastActivityAt,
      folderStats,
      sortOrder: normalizeCounter(b.sort_order),
      createdAt: String(b.created_at || ''),
    });
  }

  rawRankItems.sort((a, b) => {
    if (b.totalDownloadClicks !== a.totalDownloadClicks) {
      return b.totalDownloadClicks - a.totalDownloadClicks;
    }
    if (b.confirmedOrders !== a.confirmedOrders) {
      return b.confirmedOrders - a.confirmedOrders;
    }
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name);
  });

  // Compute previous rank snapshot when bounded range has previous clicks or period clicks
  const hasComparisonData =
    input.range !== 'all' &&
    rawRankItems.some((item) => {
      const k = `${item.itemType}:${item.itemId}`;
      return item.recentPeriodClicks > 0 || (prevDownloadClicksByKey.get(k) || 0) > 0;
    });

  const prevRankByKey = new Map<string, number>();
  if (hasComparisonData) {
    const prevSnapshot = [...rawRankItems].sort((a, b) => {
      const ka = `${a.itemType}:${a.itemId}`;
      const kb = `${b.itemType}:${b.itemId}`;
      const scoreA = Math.max(0, a.totalDownloadClicks - a.recentPeriodClicks);
      const scoreB = Math.max(0, b.totalDownloadClicks - b.recentPeriodClicks);
      if (scoreB !== scoreA) return scoreB - scoreA;
      const pA = prevDownloadClicksByKey.get(ka) || 0;
      const pB = prevDownloadClicksByKey.get(kb) || 0;
      if (pB !== pA) return pB - pA;
      return a.name.localeCompare(b.name);
    });
    prevSnapshot.forEach((item, idx) => {
      prevRankByKey.set(`${item.itemType}:${item.itemId}`, idx + 1);
    });
  }

  const ranking: PopularityRankItem[] = rawRankItems.map((item, idx) => {
    const rank = idx + 1;
    const key = `${item.itemType}:${item.itemId}`;
    const prevRank = prevRankByKey.get(key);
    const periodRankDelta =
      typeof prevRank === 'number' && hasComparisonData ? prevRank - rank : null;
    const { sortOrder: _so, createdAt: _ca, ...publicRankItem } = item;
    return {
      ...publicRankItem,
      rank,
      periodRankDelta,
    };
  });

  const totalDownloadClicksLifetime = rawRankItems.reduce(
    (sum, item) => sum + item.totalDownloadClicks,
    0,
  );

  const catalogFilterOptions = [
    ...input.products.map((p) => ({
      key: `product:${String(p.id || '')}`,
      itemId: String(p.id || ''),
      itemType: 'product' as const,
      name: String(p.name || 'Untitled'),
      category: String(p.category || 'Other'),
    })),
    ...input.bundles.map((b) => ({
      key: `mega_bundle:${String(b.id || '')}`,
      itemId: String(b.id || ''),
      itemType: 'mega_bundle' as const,
      name: String(b.name || 'Mega Bundle'),
      category: 'Mega Bundle',
    })),
  ].sort((a, b) => a.name.localeCompare(b.name));

  return {
    ok: true,
    migrationRequired: Boolean(input.migrationRequired),
    range: input.range,
    generatedAt: new Date(nowMs).toISOString(),
    overview: {
      totalVisits,
      estimatedUniqueVisitors: visitorIds.size,
      newVisitors: newVisitorIds.size,
      returningVisitors: returningVisitorIds.size,
      totalPageViews,
      avgSessionDurationSec:
        sessionDurationCount > 0 ? Math.round(sessionDurationSumSec / sessionDurationCount) : 0,
    },
    funnel: {
      productClicks,
      buyNowClicks,
      checkoutStarts,
      confirmedPayments: paidOrders.length,
      checkoutToPaidRatePct,
      revenueByCurrency,
      totalDownloadClicksPeriod: downloadClicksPeriod,
      totalDownloadClicksLifetime,
      totalCopyLinkClicksPeriod: copyLinkClicksPeriod,
    },
    searchStats: {
      totalSearches: searchEvents.length,
      zeroResultCount,
      postSearchOpens,
      postSearchPurchases,
      topQueries,
      zeroResultQueries,
    },
    breakdowns: {
      topPages,
      trafficSources,
      devices,
      countries,
    },
    timeSeries,
    ranking,
    catalogFilterOptions,
    categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
  };
}

export function buildActivityFeedResponse(params: {
  events: Array<Record<string, unknown>>;
  total: number;
  page: number;
  pageSize: number;
  migrationRequired?: boolean;
}): AnalyticsActivityResponse {
  const rows: AnalyticsActivityRow[] = params.events.map((ev) => {
    const meta = (ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : {}) as Record<
      string,
      unknown
    >;
    return {
      id: String(ev.id || ''),
      eventId: typeof ev.event_id === 'string' ? ev.event_id : null,
      createdAt: String(ev.created_at || ''),
      eventType: String(ev.event_type || ''),
      itemType:
        ev.item_type === 'product' || ev.item_type === 'mega_bundle' ? ev.item_type : null,
      itemId: typeof ev.item_id === 'string' ? ev.item_id : null,
      itemName: typeof ev.item_name === 'string' ? ev.item_name : null,
      linkName: typeof ev.link_name === 'string' ? ev.link_name : null,
      category: typeof ev.category === 'string' ? ev.category : null,
      pagePath: String(ev.page_path || '/'),
      searchQuery: typeof ev.search_query === 'string' ? ev.search_query : null,
      resultsCount: typeof ev.results_count === 'number' ? ev.results_count : null,
      deviceType: String(ev.device_type || 'unknown'),
      countryCode: String(ev.country_code || ''),
      referrer: String(ev.referrer || ''),
      sessionId: String(ev.session_id || ''),
      visitorId: String(ev.visitor_id || ''),
      amount: typeof ev.amount === 'number' ? ev.amount : null,
      currency: typeof ev.currency === 'string' ? ev.currency : null,
      viaSearch: Boolean(meta.via_search),
    };
  });

  return {
    ok: true,
    migrationRequired: Boolean(params.migrationRequired),
    events: rows,
    total: params.total,
    page: params.page,
    pageSize: params.pageSize,
  };
}
