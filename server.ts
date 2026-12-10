import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import dotenv from 'dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  buildPaymentCapabilities,
  detectCountryFromRequest,
  type JjumaGatewayMetadata,
} from './src/lib/jjumaCapabilities.ts';
import { parseYouTubeUrl, sanitizeYouTubeDemoUrl } from './src/lib/youtube.ts';
import {
  buildMegaBundleLegacyColumnValue,
  buildMegaBundleLinkLegacyColumnValue,
  extractMissingColumnFromError,
  extractNullColumnFromError,
  isMissingMegaBundleTableError,
  normalizeMegaBundleAdmin,
  normalizeMegaBundlePublic,
  parseProductDeliveryLinks,
  validateGoogleDriveUrl,
  validateMegaBundleInput,
} from './src/lib/megaBundles.ts';
import {
  aggregateAnalyticsSummary,
  buildActivityFeedResponse,
  getAnalyticsRangeWindow,
  ingestAnalyticsBatch,
  isMissingAnalyticsSchemaError,
  normalizeAnalyticsRange,
  recordServerPaymentConfirmedEvent,
  validateAndSanitizeAnalyticsBatch,
} from './src/lib/analyticsServer.ts';
import { VALID_SORT_MODES } from './src/lib/popularity.ts';
import {
  buildEmailAuditDiagnosticInfo,
  isValidSenderAddress,
  normalizeCustomerEmail,
  sendEmailViaResend,
  validateOrderEmailPayload,
} from './src/lib/adminEmail.ts';
import type { DeliveryLinkItem } from './src/types/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const SUPABASE_PROJECT_REF = 'uohlrkrrykqzzudsejmd';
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
    // ignore malformed env URL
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
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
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

const SUPABASE_URL = resolveSupabaseUrl(
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
);
const SUPABASE_ANON_KEY = resolveAnonKey(
  process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
);
const RAW_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
function isValidServiceRoleKey(key: string): boolean {
  if (!key || key.startsWith('MY_') || key === 'undefined' || key === 'null') {
    return false;
  }
  if (key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length === 3 && key.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
        role?: string;
        ref?: string;
      };
      if (payload.role !== 'service_role') return false;
      if (payload.ref && payload.ref !== SUPABASE_PROJECT_REF) return false;
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

const SUPABASE_SERVICE_ROLE_KEY = isValidServiceRoleKey(RAW_SERVICE_ROLE_KEY)
  ? RAW_SERVICE_ROLE_KEY
  : '';
const DEFAULT_ADMIN_EMAIL = 'djspencerug@gmail.com';
const JJUMA_WEBHOOK_SECRET = process.env.JJUMA_WEBHOOK_SECRET || '';
const CONFIGURED_ADMIN_EMAILS = (process.env.ADMIN_EMAIL || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
const ADMIN_EMAIL_ALLOWLIST =
  CONFIGURED_ADMIN_EMAILS.length > 0 ? CONFIGURED_ADMIN_EMAILS : [DEFAULT_ADMIN_EMAIL];

const PRIMARY_ASSET_BUCKET = 'oms-assets';
const FALLBACK_ASSET_BUCKET = 'store-assets';
const PRIVATE_DOWNLOAD_BUCKET = 'private-downloads';

const DOWNLOAD_TOKEN_SECRET =
  process.env.DOWNLOAD_TOKEN_SECRET ||
  process.env.JJUMA_WEBHOOK_SECRET ||
  crypto.randomBytes(32).toString('hex');

const WHATSAPP_ACCESS_TOKEN = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
const WHATSAPP_PHONE_NUMBER_ID = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
const WHATSAPP_NOTIFY_TO = (process.env.WHATSAPP_NOTIFY_TO || '').trim();
const WHATSAPP_WEBHOOK_URL = (process.env.WHATSAPP_WEBHOOK_URL || '').trim();

const RESEND_API_KEY = (process.env.RESEND_API_KEY || '').trim();
const EMAIL_FROM = (process.env.EMAIL_FROM || '').trim();
const EMAIL_REPLY_TO = (process.env.EMAIL_REPLY_TO || '').trim();

const WEBHOOK_MAX_AGE_MS = 5 * 60 * 1000;

const publicSupabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const adminSupabase = SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  : null;

function sanitizeHttpUrl(raw?: string | null): string {
  if (!raw) return '';
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

const PACK_DEMOS_SETTING_KEY = 'pack_youtube_demos';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySupabaseClient = SupabaseClient<any, any, any>;

async function readDemoFallbackMap(db: AnySupabaseClient): Promise<Record<string, string>> {
  try {
    const { data, error } = await db
      .from('store_settings')
      .select('value')
      .eq('key', PACK_DEMOS_SETTING_KEY)
      .maybeSingle();
    if (error || !data?.value || typeof data.value !== 'object' || Array.isArray(data.value)) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(data.value as Record<string, unknown>)) {
      if (typeof v === 'string') {
        const clean = sanitizeYouTubeDemoUrl(v);
        if (clean) out[k] = clean;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function mergeDemoFallback<T extends Record<string, unknown>>(
  rows: T[],
  demoMap: Record<string, string>,
): T[] {
  return rows.map((row) => {
    const id = typeof row.id === 'string' ? row.id : '';
    const existing = typeof row.youtube_demo_url === 'string' ? row.youtube_demo_url : '';
    if (!existing && id && demoMap[id]) {
      return { ...row, youtube_demo_url: demoMap[id] };
    }
    return row;
  });
}

async function syncDemoFallbackEntry(
  db: AnySupabaseClient,
  packId: string,
  canonicalDemoUrl: string,
  removeOnly = false,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const current = await readDemoFallbackMap(db);
    const next: Record<string, string> = { ...current };
    const hadKey = Object.prototype.hasOwnProperty.call(next, packId);

    if (removeOnly || !canonicalDemoUrl) {
      if (!hadKey) return { ok: true };
      delete next[packId];
    } else {
      if (next[packId] === canonicalDemoUrl) return { ok: true };
      next[packId] = canonicalDemoUrl;
    }

    const { error } = await db.from('store_settings').upsert(
      {
        key: PACK_DEMOS_SETTING_KEY,
        value: next,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' },
    );
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unable to sync demo link.' };
  }
}

async function clearAllDemoFallbacks(db: AnySupabaseClient): Promise<void> {
  try {
    await db.from('store_settings').upsert(
      {
        key: PACK_DEMOS_SETTING_KEY,
        value: {},
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' },
    );
  } catch {
    // ignore cleanup errors
  }
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function parsePriceServer(rawPrice?: string | null, usdFallback?: string | null) {
  const raw = String(rawPrice || '').trim();
  const usdRaw = String(usdFallback || '').trim();
  if (!raw && usdRaw) {
    const amt = Number(usdRaw.replace(/[^0-9.]/g, ''));
    return {
      currency: 'USD' as const,
      amount: Number.isFinite(amt) && amt > 0 ? amt : null,
    };
  }
  const isUsd = /\$|usd|dollar/i.test(raw);
  const num = Number(raw.replace(/[^0-9.]/g, ''));
  return {
    currency: (isUsd ? 'USD' : 'UGX') as 'USD' | 'UGX',
    amount: Number.isFinite(num) && num > 0 ? (isUsd ? num : Math.round(num)) : null,
  };
}

function escapeIlikeExact(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

function isConfirmedPaidStatus(rawStatus: unknown): boolean {
  const normalized = String(rawStatus || '').trim().toLowerCase();
  return (
    normalized === 'paid' ||
    normalized === 'completed' ||
    normalized === 'successful' ||
    normalized === 'succeeded' ||
    normalized === 'confirmed'
  );
}

function sanitizePublicHttpsWebhookUrl(raw?: string | null): string {
  if (!raw) return '';
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return '';
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\.|^10\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '::1'
    ) {
      return '';
    }
    return u.toString();
  } catch {
    return '';
  }
}

async function notifyWhatsAppAfterPayment(
  order: Record<string, unknown>,
  productNameFallback?: string,
): Promise<void> {
  if (!adminSupabase || !order?.id) return;
  const hasCloudApi = Boolean(WHATSAPP_ACCESS_TOKEN && WHATSAPP_PHONE_NUMBER_ID);
  const webhookTarget = sanitizePublicHttpsWebhookUrl(WHATSAPP_WEBHOOK_URL);
  if (!hasCloudApi && !webhookTarget) return;

  try {
    const { data: existingNotice } = await adminSupabase
      .from('payment_events')
      .select('id')
      .eq('order_id', order.id)
      .eq('event_type', 'whatsapp.notified')
      .limit(1);
    if (existingNotice && existingNotice.length > 0) return;

    let recipient = WHATSAPP_NOTIFY_TO.replace(/[^0-9]/g, '');
    if (!recipient) {
      const { data: waRow } = await adminSupabase
        .from('store_settings')
        .select('value')
        .eq('key', 'whatsapp')
        .maybeSingle();
      recipient = String(waRow?.value || '256760831353').replace(/[^0-9]/g, '');
    }
    if (!recipient) recipient = '256760831353';

    const ref = String(order.order_reference || order.jjuma_transaction_id || order.id);
    const productName = String(order.product_name || productNameFallback || 'Digital Pack').trim();
    const amount = Number(order.amount || 0);
    const currency = String(order.currency || 'UGX').trim().toUpperCase();
    const customerName = String(order.customer_name || 'Customer').trim();
    const customerEmail = String(order.customer_email || '').trim();
    const customerPhone = String(order.customer_phone || '').trim();

    const messageText = [
      '*One Music Store — Payment Confirmed*',
      `Order Ref: ${ref}`,
      `Product: ${productName}`,
      `Amount: ${currency} ${amount.toLocaleString('en-US')}`,
      `Customer: ${customerName}`,
      customerEmail ? `Email: ${customerEmail}` : '',
      customerPhone ? `Phone: ${customerPhone}` : '',
      'Status: PAID',
    ]
      .filter(Boolean)
      .join('\n');

    let delivered = false;
    let detail = '';

    if (hasCloudApi) {
      const waRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(WHATSAPP_PHONE_NUMBER_ID)}/messages`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: recipient,
            type: 'text',
            text: { preview_url: false, body: messageText },
          }),
        },
      );
      delivered = waRes.ok;
      detail = `Cloud API HTTP ${waRes.status} -> ${recipient}`;
    } else if (webhookTarget) {
      const relayRes = await fetch(webhookTarget, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'payment.whatsapp_notify',
          to: recipient,
          message: messageText,
          order: {
            order_reference: ref,
            product_name: productName,
            amount,
            currency,
            customer_name: customerName,
            customer_email: customerEmail,
            customer_phone: customerPhone,
            status: 'paid',
          },
        }),
      });
      delivered = relayRes.ok;
      detail = `Webhook relay HTTP ${relayRes.status} -> ${recipient}`;
    }

    await adminSupabase
      .from('payment_events')
      .insert({
        order_id: order.id,
        jjuma_transaction_id: order.jjuma_transaction_id ? String(order.jjuma_transaction_id) : null,
        event_type: delivered ? 'whatsapp.notified' : 'whatsapp.failed',
        processing_status: delivered ? 'sent' : 'failed',
        diagnostic_info: detail,
      })
      .then(() => undefined, () => undefined);
  } catch (err) {
    await adminSupabase
      .from('payment_events')
      .insert({
        order_id: order.id,
        event_type: 'whatsapp.failed',
        processing_status: 'error',
        diagnostic_info: err instanceof Error ? err.message : 'WhatsApp notification error',
      })
      .then(() => undefined, () => undefined);
  }
}

function signDownloadToken(orderRef: string, email: string, ttlSeconds = 900): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(
    JSON.stringify({ ref: orderRef, email: email.toLowerCase(), exp }),
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', DOWNLOAD_TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyDownloadToken(
  token: string,
  expectedRef: string,
): { valid: boolean; email?: string; reason?: string } {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, reason: 'Malformed download token.' };
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', DOWNLOAD_TOKEN_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'Invalid download signature.' };
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      ref?: string;
      email?: string;
      exp?: number;
    };
    if (!decoded.ref || decoded.ref.toLowerCase() !== expectedRef.toLowerCase()) {
      return { valid: false, reason: 'Download token does not match this order.' };
    }
    if (!decoded.exp || Math.floor(Date.now() / 1000) > decoded.exp) {
      return {
        valid: false,
        reason: 'Download link has expired. Verify your order again for a fresh link.',
      };
    }
    return { valid: true, email: decoded.email };
  } catch {
    return { valid: false, reason: 'Corrupted download token.' };
  }
}

interface VerifiedAdminContext {
  status: 200 | 401 | 403;
  userId?: string;
  email?: string;
  token?: string;
  error?: string;
}

async function verifyAdminBearer(req: Request): Promise<VerifiedAdminContext> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { status: 401, error: 'Authentication required.' };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { status: 401, error: 'Authentication required.' };
  }

  const { data, error } = await publicSupabase.auth.getUser(token);
  if (error || !data.user) {
    return { status: 401, error: 'Invalid or expired session.' };
  }

  const user = data.user;
  const userEmail = (user.email || '').toLowerCase();

  // 1. Check authoritative public.admin_users table (using service role or user's own RLS-scoped query)
  const dbForCheck =
    adminSupabase ||
    createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

  const { data: adminRow, error: adminTableErr } = await dbForCheck
    .from('admin_users')
    .select('user_id, role')
    .eq('user_id', user.id)
    .eq('role', 'admin')
    .maybeSingle();

  if (!adminTableErr) {
    if (adminRow) {
      return { status: 200, userId: user.id, email: user.email || '', token };
    }
    // Check if admin_users exists and has other admins -> strictly deny non-listed users
    if (adminSupabase) {
      const { count } = await adminSupabase
        .from('admin_users')
        .select('user_id', { count: 'exact', head: true });
      if (typeof count === 'number' && count > 0) {
        return {
          status: 403,
          error: 'Access denied. This account does not have administrator privileges.',
        };
      }
    }
  }

  // 2. Fallback server-only authorization checks:
  //    (a) Supabase server-managed app_metadata.role === 'admin' (never user_metadata!)
  //    (b) Server-side ADMIN_EMAIL allowlist env var
  const appRole = (user.app_metadata as Record<string, unknown> | undefined)?.role;
  if (appRole === 'admin') {
    return { status: 200, userId: user.id, email: user.email || '', token };
  }

  if (userEmail && ADMIN_EMAIL_ALLOWLIST.includes(userEmail)) {
    return { status: 200, userId: user.id, email: user.email || '', token };
  }

  return {
    status: 403,
    error:
      'Access denied. This account is not registered as a store administrator.',
  };
}

interface AdminRequest extends Request {
  admin?: VerifiedAdminContext;
}

async function requireAdmin(req: AdminRequest, res: Response, next: NextFunction) {
  const ctx = await verifyAdminBearer(req);
  if (ctx.status !== 200) {
    res.status(ctx.status).json({
      authenticated: ctx.status === 403,
      authorized: false,
      error: ctx.error || 'Unauthorized.',
    });
    return;
  }
  req.admin = ctx;
  next();
}

function getPrivilegedAdminClient(req: AdminRequest) {
  if (adminSupabase) return adminSupabase;
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${req.admin?.token || ''}` } },
  });
}

function sanitizeDeliveryUrl(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withScheme = /^(drive|docs)\.google\.com\//i.test(trimmed) ? `https://${trimmed}` : trimmed;
  return sanitizeHttpUrl(withScheme);
}

function isMissingMegaBundleSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  return isMissingMegaBundleTableError(err);
}

function sanitizeOptionalProductDeliveryLinks(raw: unknown): {
  valid: boolean;
  links: DeliveryLinkItem[];
  error?: string;
} {
  if (raw === undefined || raw === null) {
    return { valid: true, links: [] };
  }
  if (!Array.isArray(raw)) {
    return { valid: false, links: [], error: 'Delivery links must be a list.' };
  }
  const out: DeliveryLinkItem[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = (raw[i] && typeof raw[i] === 'object' ? raw[i] : {}) as Record<string, unknown>;
    const linkName = String(entry.name ?? entry.link_name ?? '').trim();
    const rawUrl = String(entry.url ?? entry.drive_url ?? '').trim();
    if (!linkName && !rawUrl) continue;
    if (!linkName) {
      return {
        valid: false,
        links: [],
        error: `Additional delivery link #${i + 1} requires a Link Name.`,
      };
    }
    const urlCheck = validateGoogleDriveUrl(rawUrl);
    if (!urlCheck.valid) {
      return {
        valid: false,
        links: [],
        error: `Additional delivery link "${linkName}": ${urlCheck.error}`,
      };
    }
    out.push({
      id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : `pack-link-${i + 1}`,
      name: linkName,
      url: urlCheck.normalizedUrl,
      sort_order: out.length,
    });
  }
  return { valid: true, links: out };
}

async function upsertPurchaseEntitlement(
  db: AnySupabaseClient | null,
  order: Record<string, unknown>,
): Promise<void> {
  if (!db || !order?.id) return;
  try {
    const isBundle =
      String(order.item_type || '').trim() === 'mega_bundle' || Boolean(order.bundle_id);
    const { error } = await db.from('purchase_entitlements').upsert(
      {
        order_id: order.id,
        item_type: isBundle ? 'mega_bundle' : 'product',
        pack_id: isBundle ? null : order.pack_id || null,
        bundle_id: isBundle ? order.bundle_id || null : null,
        customer_email:
          String(order.customer_email || '').trim().toLowerCase() || 'customer@onespencer.com.de',
        granted_at: new Date().toISOString(),
      },
      { onConflict: 'order_id' },
    );
    if (error && !isMissingMegaBundleSchemaError(error)) {
      console.warn('[entitlement] upsert warning:', error.message);
    }
  } catch {
    // non-fatal if migration not yet executed
  }
}

async function resolveDownloadTargetForProduct(
  product: Record<string, unknown>,
): Promise<{ url: string; isExternalLink: boolean } | null> {
  const downloadPath =
    typeof product.download_path === 'string' ? product.download_path.trim() : '';
  if (downloadPath && adminSupabase) {
    const slashIdx = downloadPath.indexOf('/');
    const bucket = slashIdx > 0 ? downloadPath.slice(0, slashIdx) : PRIVATE_DOWNLOAD_BUCKET;
    const objectPath = slashIdx > 0 ? downloadPath.slice(slashIdx + 1) : downloadPath;
    const { data, error } = await adminSupabase.storage
      .from(bucket)
      .createSignedUrl(objectPath, 900);
    if (!error && data?.signedUrl) {
      return { url: data.signedUrl, isExternalLink: false };
    }
  }
  const deliveryLinks = parseProductDeliveryLinks(
    product.delivery_links,
    typeof product.drive === 'string' ? sanitizeDeliveryUrl(product.drive) : '',
    typeof product.name === 'string' ? product.name : undefined,
  );
  if (deliveryLinks.length > 0) {
    return { url: deliveryLinks[0].url, isExternalLink: true };
  }
  return null;
}

function parseTimestampMs(rawTs: string): number | null {
  const num = Number(rawTs);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num < 1e12 ? num * 1000 : num;
}

const CAPABILITIES_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedJjumaMeta: {
  data: JjumaGatewayMetadata | null;
  source: 'live' | 'fallback';
  fetchedAt: number;
} | null = null;

async function getLiveJjumaGatewayMetadata(): Promise<{
  metadata: JjumaGatewayMetadata | null;
  source: 'live' | 'fallback';
}> {
  if (cachedJjumaMeta && Date.now() - cachedJjumaMeta.fetchedAt < CAPABILITIES_CACHE_TTL_MS) {
    return { metadata: cachedJjumaMeta.data, source: cachedJjumaMeta.source };
  }

  if (!adminSupabase) {
    return { metadata: null, source: 'fallback' };
  }

  try {
    const { data: rows } = await adminSupabase
      .from('payment_orders')
      .select('jjuma_transaction_id')
      .ilike('jjuma_transaction_id', 'TXN-%')
      .order('created_at', { ascending: false })
      .limit(1);

    const txId = String(rows?.[0]?.jjuma_transaction_id || '').trim();
    if (!/^TXN-[A-Za-z0-9_-]+$/i.test(txId)) {
      return { metadata: null, source: 'fallback' };
    }

    const res = await fetch(`https://api.jjuma.com/api/pay/${encodeURIComponent(txId)}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      return { metadata: cachedJjumaMeta?.data || null, source: cachedJjumaMeta?.source || 'fallback' };
    }

    const body = (await res.json().catch(() => null)) as JjumaGatewayMetadata | null;
    if (body && Array.isArray(body.currency_options) && body.currency_options.length > 0) {
      cachedJjumaMeta = { data: body, source: 'live', fetchedAt: Date.now() };
      return { metadata: body, source: 'live' };
    }
  } catch {
    // keep conservative fallback on network timeout
  }

  return { metadata: cachedJjumaMeta?.data || null, source: cachedJjumaMeta?.source || 'fallback' };
}

function isSensitiveDotfilePath(rawPath: string): boolean {
  const lower = rawPath.toLowerCase();
  return (
    lower === '/.env' ||
    lower.startsWith('/.env.') ||
    lower.includes('/.env') ||
    lower === '/.dev.vars' ||
    lower.startsWith('/.dev.vars.') ||
    lower === '/.git' ||
    lower.startsWith('/.git/')
  );
}

async function startServer() {
  const app = express();

  // Defense-in-depth: never expose dotfiles (.env*, .dev.vars*, .git*) via Express, Vite, or SPA fallback
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (isSensitiveDotfilePath(req.path)) {
      res.status(404).type('text/plain').send('Not Found');
      return;
    }
    next();
  });

  // Enforce noindex, nofollow & no-store headers on /admin routes
  app.use(['/admin', '/admin.html'], (_req: Request, res: Response, next: NextFunction) => {
    const noStoreHeader = 'no-store, no-cache, must-revalidate';
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', noStoreHeader);
    const origSetHeader = res.setHeader.bind(res);
    res.setHeader = ((name: string, value: number | string | readonly string[]) => {
      if (name.toLowerCase() === 'cache-control') {
        return origSetHeader(name, noStoreHeader);
      }
      return origSetHeader(name, value);
    }) as typeof res.setHeader;
    next();
  });

  // Raw body webhook handler MUST be mounted before express.json()
  app.post(
    '/api/webhooks/jjuma',
    express.raw({ type: 'application/json', limit: '512kb' }),
    async (req: Request, res: Response) => {
      if (!JJUMA_WEBHOOK_SECRET) {
        res.status(503).json({
          error: 'JJUMA_WEBHOOK_SECRET is not configured on this server.',
        });
        return;
      }
      if (!adminSupabase) {
        res.status(503).json({
          error: 'SUPABASE_SERVICE_ROLE_KEY is required on the server to process verified webhooks.',
        });
        return;
      }

      const rawBodyBuffer = req.body as Buffer;
      const rawBody = Buffer.isBuffer(rawBodyBuffer) ? rawBodyBuffer.toString('utf8') : '';
      const timestampHeader = String(req.headers['x-jjuma-timestamp'] || '');
      const signatureHeader = String(req.headers['x-jjuma-signature'] || '')
        .replace(/^sha256=/i, '')
        .toLowerCase();
      const deliveryId = String(req.headers['x-jjuma-delivery-id'] || '').trim() || null;

      if (!rawBody || !timestampHeader || !signatureHeader) {
        res.status(401).json({ error: 'Missing signature, timestamp, or body.' });
        return;
      }

      const tsMs = parseTimestampMs(timestampHeader);
      const ageMs = tsMs ? Math.abs(Date.now() - tsMs) : Infinity;
      if (!tsMs || ageMs > WEBHOOK_MAX_AGE_MS) {
        res.status(401).json({ error: 'Webhook timestamp invalid or outside allowed window.', ageMs });
        return;
      }

      const expectedHex = crypto
        .createHmac('sha256', JJUMA_WEBHOOK_SECRET)
        .update(`${timestampHeader}.${rawBody}`)
        .digest('hex');

      const sigBuf = Buffer.from(signatureHeader, 'utf8');
      const expBuf = Buffer.from(expectedHex, 'utf8');
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        res.status(401).json({ error: 'Invalid webhook signature.' });
        return;
      }

      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        res.status(400).json({ error: 'Invalid JSON payload.' });
        return;
      }

      const eventType = String(payload.event || payload.type || '').trim().toLowerCase();
      if (eventType === 'webhook.test') {
        await adminSupabase
          .from('payment_events')
          .insert({
            delivery_id: deliveryId,
            event_type: eventType,
            processing_status: 'verified_test',
            diagnostic_info: 'Test webhook verified successfully.',
          })
          .then(() => undefined, () => undefined);
        res.json({ ok: true, event: 'webhook.test' });
        return;
      }

      const dataObj = (payload.data as Record<string, unknown> | undefined) || payload;
      const dataCustomer = (dataObj.customer as Record<string, unknown> | undefined) || undefined;
      const rootCustomer = (payload.customer as Record<string, unknown> | undefined) || undefined;
      const dataMetadata = (dataObj.metadata as Record<string, unknown> | undefined) || undefined;
      const rootMetadata = (payload.metadata as Record<string, unknown> | undefined) || undefined;

      const txId = String(
        dataObj.transaction_id || payload.transaction_id || dataObj.tx_id || dataObj.id || '',
      ).trim();
      const orderRef = String(
        dataObj.order_reference ||
          dataObj.order_id ||
          dataMetadata?.order_id ||
          dataObj.reference ||
          dataObj.tx_ref ||
          dataObj.merchant_reference ||
          payload.order_id ||
          rootMetadata?.order_id ||
          payload.reference ||
          payload.tx_ref ||
          payload.merchant_reference ||
          '',
      ).trim();
      const webhookEmail = String(
        dataObj.customer_email ||
          dataCustomer?.email ||
          dataObj.payer_email ||
          dataObj.email ||
          payload.customer_email ||
          rootCustomer?.email ||
          '',
      )
        .trim()
        .toLowerCase();
      const amount = Number(dataObj.amount ?? dataObj.amount_paid ?? dataObj.total ?? payload.amount ?? 0);
      const currency = String(dataObj.currency || payload.currency || 'UGX').trim().toUpperCase();
      const payloadStatus = String(
        dataObj.payment_status || dataObj.status || payload.payment_status || payload.status || '',
      )
        .trim()
        .toLowerCase();

      if (deliveryId) {
        const { data: existingEv } = await adminSupabase
          .from('payment_events')
          .select('id')
          .eq('delivery_id', deliveryId)
          .maybeSingle();
        if (existingEv) {
          res.json({ ok: true, idempotent: true });
          return;
        }
      }

      const informationalEvents = new Set([
        'payment.started',
        'settlement.pending',
        'settlement.available',
        'settlement.completed',
        'withdrawal.paid',
      ]);
      if (informationalEvents.has(eventType)) {
        res.json({ ok: true, ignored: true, event: eventType });
        return;
      }

      const safeRef = orderRef.replace(/[^a-zA-Z0-9_-]/g, '');
      const safeTx = txId.replace(/[^a-zA-Z0-9_.:-]/g, '');
      const orFilters: string[] = [];
      if (safeRef) {
        orFilters.push(`order_reference.ilike.${escapeIlikeExact(safeRef)}`);
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safeRef)) {
          orFilters.push(`id.eq.${safeRef}`);
        }
      }
      if (safeTx) {
        orFilters.push(`jjuma_transaction_id.ilike.${escapeIlikeExact(safeTx)}`);
      }

      let order: Record<string, unknown> | null = null;
      if (orFilters.length > 0) {
        const resByRef = await adminSupabase
          .from('payment_orders')
          .select('*')
          .or(orFilters.join(','))
          .limit(1);
        if (!resByRef.error && resByRef.data && resByRef.data.length > 0) {
          order = resByRef.data[0] as Record<string, unknown>;
        } else if (resByRef.error && /order_reference/i.test(resByRef.error.message)) {
          const fbFilters: string[] = [];
          if (safeTx) fbFilters.push(`jjuma_transaction_id.ilike.${escapeIlikeExact(safeTx)}`);
          if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safeRef)) {
            fbFilters.push(`id.eq.${safeRef}`);
          }
          if (fbFilters.length > 0) {
            const fbRes = await adminSupabase
              .from('payment_orders')
              .select('*')
              .or(fbFilters.join(','))
              .limit(1);
            if (!fbRes.error && fbRes.data && fbRes.data.length > 0) {
              order = fbRes.data[0] as Record<string, unknown>;
            }
          }
        }
      }

      // Fallback for verified webhooks from static pay.jjuma.com/pay/* links without custom order_reference
      if (!order && webhookEmail && amount > 0) {
        const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { data: candidates } = await adminSupabase
          .from('payment_orders')
          .select('*')
          .ilike('customer_email', escapeIlikeExact(webhookEmail))
          .eq('status', 'pending')
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: false })
          .limit(5);
        if (candidates && candidates.length > 0) {
          const matched = candidates.find(
            (c) =>
              Math.abs(Number(c.amount || 0) - amount) <= 0.01 &&
              String(c.currency || 'UGX').trim().toUpperCase() === currency,
          );
          if (matched) {
            order = matched as Record<string, unknown>;
          }
        }
      }

      if (!order) {
        if (!orderRef && !txId && !webhookEmail) {
          res.status(400).json({ error: 'Missing order_reference, transaction_id, and email.' });
          return;
        }
        res.status(404).json({ error: 'Matching order not found.' });
        return;
      }

      const paidEventNames = new Set([
        'payment.completed',
        'payment.successful',
        'payment.paid',
        'payment.succeeded',
        'charge.completed',
        'transaction.completed',
        'transaction.successful',
        'order.paid',
      ]);
      const isPaidEvent =
        paidEventNames.has(eventType) ||
        ((eventType === 'payment.updated' ||
          eventType === 'charge.updated' ||
          eventType === 'transaction.updated' ||
          !eventType) &&
          isConfirmedPaidStatus(payloadStatus));

      let nextStatus = String(order.status || 'pending');
      if (isPaidEvent) {
        if (
          Math.abs(Number(order.amount || 0) - amount) > 0.01 ||
          String(order.currency || 'UGX').trim().toUpperCase() !== currency
        ) {
          await adminSupabase
            .from('payment_events')
            .insert({
              delivery_id: deliveryId,
              order_id: order.id,
              jjuma_transaction_id: txId || null,
              event_type: eventType || 'payment.completed',
              processing_status: 'amount_mismatch',
              diagnostic_info: `Expected ${order.currency} ${order.amount}, received ${currency} ${amount}`,
            })
            .then(() => undefined, () => undefined);
          res.status(400).json({ error: 'Amount or currency mismatch.' });
          return;
        }
        nextStatus = 'paid';
      } else if (eventType === 'payment.failed' || payloadStatus === 'failed') {
        if (!isConfirmedPaidStatus(nextStatus)) nextStatus = 'failed';
      } else if (
        eventType === 'payment.cancelled' ||
        eventType === 'payment.canceled' ||
        payloadStatus === 'cancelled' ||
        payloadStatus === 'canceled'
      ) {
        if (!isConfirmedPaidStatus(nextStatus)) nextStatus = 'cancelled';
      } else {
        res.json({ ok: true, ignored: true, event: eventType || 'unknown' });
        return;
      }

      const deliveryStatus =
        nextStatus === 'paid'
          ? 'unlocked_on_site'
          : String(order.delivery_status || 'pending');

      const updateRes = await adminSupabase
        .from('payment_orders')
        .update({
          status: nextStatus,
          jjuma_transaction_id: txId || order.jjuma_transaction_id,
          delivery_status: deliveryStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('id', order.id);

      if (updateRes.error && /column|delivery_status|updated_at/i.test(updateRes.error.message)) {
        await adminSupabase
          .from('payment_orders')
          .update({
            status: nextStatus,
            jjuma_transaction_id: txId || order.jjuma_transaction_id,
          })
          .eq('id', order.id);
      }

      await adminSupabase
        .from('payment_events')
        .insert({
          delivery_id: deliveryId,
          order_id: order.id,
          jjuma_transaction_id: txId || null,
          event_type: eventType || 'payment.completed',
          processing_status: `processed_${nextStatus}`,
          diagnostic_info: `Order ${order.order_reference || order.id} set to ${nextStatus}`,
        })
        .then(() => undefined, () => undefined);

      if (nextStatus === 'paid') {
        await upsertPurchaseEntitlement(adminSupabase, order);
        await recordServerPaymentConfirmedEvent(adminSupabase, order);
        await notifyWhatsAppAfterPayment({
          ...order,
          status: 'paid',
          jjuma_transaction_id: txId || order.jjuma_transaction_id,
        });
      }

      res.json({ ok: true, status: nextStatus, deliveryStatus });
    },
  );

  // Admin: Binary File Upload (MUST come before express.json() so raw file buffer is preserved)
  app.post(
    '/api/admin/upload',
    requireAdmin,
    express.raw({ type: '*/*', limit: '55mb' }),
    async (req: AdminRequest, res: Response) => {
      try {
        const kind = String(req.headers['x-upload-kind'] || '');
        const rawFilename = String(req.headers['x-file-name'] || 'upload.bin');
        const mimeType = String(req.headers['content-type'] || 'application/octet-stream');
        const fileBuffer = req.body as Buffer;

        if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
          res.status(400).json({ error: 'Empty upload payload.' });
          return;
        }

        const safeName = path
          .basename(rawFilename)
          .toLowerCase()
          .replace(/[^a-z0-9._-]+/g, '-');

        const db = getPrivilegedAdminClient(req);

        if (kind === 'cover') {
          if (!mimeType.startsWith('image/')) {
            res.status(400).json({ error: 'Cover artwork must be a JPG, PNG, or WebP image.' });
            return;
          }
          const objectPath = `artwork/${Date.now()}-${safeName}`;
          let bucket = PRIMARY_ASSET_BUCKET;
          let up = await db.storage
            .from(PRIMARY_ASSET_BUCKET)
            .upload(objectPath, fileBuffer, { upsert: false, contentType: mimeType });

          if (up.error && /bucket/i.test(up.error.message)) {
            bucket = FALLBACK_ASSET_BUCKET;
            up = await db.storage
              .from(FALLBACK_ASSET_BUCKET)
              .upload(objectPath, fileBuffer, { upsert: false, contentType: mimeType });
          }
          if (up.error || !up.data) {
            res.status(400).json({ error: up.error?.message || 'Cover upload failed.' });
            return;
          }
          const { data: pub } = db.storage.from(bucket).getPublicUrl(up.data.path);
          res.json({ publicUrl: pub.publicUrl, path: `${bucket}/${up.data.path}` });
          return;
        }

        if (kind === 'audio') {
          if (!mimeType.startsWith('audio/')) {
            res.status(400).json({ error: 'Audio preview must be an audio file.' });
            return;
          }
          const objectPath = `audio/${Date.now()}-${safeName}`;
          let bucket = PRIMARY_ASSET_BUCKET;
          let up = await db.storage
            .from(PRIMARY_ASSET_BUCKET)
            .upload(objectPath, fileBuffer, { upsert: false, contentType: mimeType });

          if (up.error && /bucket/i.test(up.error.message)) {
            bucket = FALLBACK_ASSET_BUCKET;
            up = await db.storage
              .from(FALLBACK_ASSET_BUCKET)
              .upload(objectPath, fileBuffer, { upsert: false, contentType: mimeType });
          }
          if (up.error || !up.data) {
            res.status(400).json({ error: up.error?.message || 'Audio preview upload failed.' });
            return;
          }
          const { data: pub } = db.storage.from(bucket).getPublicUrl(up.data.path);
          res.json({ publicUrl: pub.publicUrl, path: `${bucket}/${up.data.path}` });
          return;
        }

        if (kind === 'download') {
          const objectPath = `products/${Date.now()}-${safeName}`;
          const up = await db.storage
            .from(PRIVATE_DOWNLOAD_BUCKET)
            .upload(objectPath, fileBuffer, { upsert: false, contentType: mimeType });
          if (up.error || !up.data) {
            res.status(400).json({
              error:
                up.error?.message ||
                'Private file upload failed. Ensure private-downloads bucket exists.',
            });
            return;
          }
          res.json({ storagePath: `${PRIVATE_DOWNLOAD_BUCKET}/${up.data.path}` });
          return;
        }

        res.status(400).json({ error: 'Invalid upload kind.' });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Upload failed.',
        });
      }
    },
  );

  app.use(express.json({ limit: '1mb' }));

  const analyticsIpBuckets = new Map<string, number[]>();
  function allowAnalyticsIngestIp(ipKey: string): boolean {
    const now = Date.now();
    const cutoff = now - 60_000;
    const prev = (analyticsIpBuckets.get(ipKey) || []).filter((ts) => ts > cutoff);
    if (prev.length >= 60) {
      analyticsIpBuckets.set(ipKey, prev);
      return false;
    }
    prev.push(now);
    analyticsIpBuckets.set(ipKey, prev);
    if (analyticsIpBuckets.size > 500) {
      for (const [k, list] of analyticsIpBuckets.entries()) {
        if (list.length === 0 || list[list.length - 1] <= cutoff) analyticsIpBuckets.delete(k);
      }
    }
    return true;
  }

  // First-Party Storefront Telemetry Ingest
  app.post('/api/analytics/track', async (req: Request, res: Response) => {
    const rawIp = req.ip || req.socket?.remoteAddress || 'anon';
    const ipHash = crypto.createHash('sha256').update(String(rawIp)).digest('hex').slice(0, 16);
    if (!allowAnalyticsIngestIp(ipHash)) {
      res.status(429).json({ ok: false, error: 'Too many analytics requests. Slow down.' });
      return;
    }

    const headerCountry =
      req.get('CF-IPCountry') ||
      req.get('X-Vercel-IP-Country') ||
      req.get('X-Country') ||
      undefined;

    const validation = validateAndSanitizeAnalyticsBatch(req.body, headerCountry);
    if (!validation.valid) {
      res.status(400).json({ ok: false, error: validation.error || 'Invalid analytics payload.' });
      return;
    }

    if (validation.events.length === 0) {
      res.json({ ok: true, accepted: 0, deduped: 0 });
      return;
    }

    const result = await ingestAnalyticsBatch(adminSupabase, validation.events);
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      projectRef: SUPABASE_PROJECT_REF,
      supabaseHost: new URL(SUPABASE_URL).hostname,
      serviceRoleConfigured: Boolean(adminSupabase),
      deliveryMode: 'on_site_download',
    });
  });

  app.get('/api/payment-capabilities', async (req: Request, res: Response) => {
    const tzHint = typeof req.query.tz === 'string' ? req.query.tz : undefined;
    const detectedHint = typeof req.query.detected === 'string' ? req.query.detected : undefined;
    const detectedCountry = detectCountryFromRequest(
      undefined,
      (name) => req.get(name),
      tzHint,
      detectedHint,
    );
    const explicitCountry = typeof req.query.country === 'string' ? req.query.country : undefined;
    const { metadata, source } = await getLiveJjumaGatewayMetadata();
    const capabilities = buildPaymentCapabilities({
      detectedCountry,
      selectedCountry: explicitCountry,
      gatewayMetadata: metadata,
      gatewaySource: source,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json(capabilities);
  });

  // Public Storefront Catalog Fallback (strictly public columns, published = true only)
  app.get('/api/products', async (_req: Request, res: Response) => {
    const PUBLIC_EXTENDED_WITH_POPULARITY =
      'id, name, slug, category, price, usd_price, cover, youtube_demo_url, description, order_link, audio_url, track_count, ordering_enabled, published, sort_order, historical_download_clicks, new_download_clicks, download_clicks_total, copy_link_clicks_total, created_at, updated_at';
    const PUBLIC_EXTENDED =
      'id, name, slug, category, price, usd_price, cover, youtube_demo_url, description, order_link, audio_url, track_count, ordering_enabled, published, sort_order, created_at, updated_at';
    const PUBLIC_BASE_WITH_DEMO =
      'id, name, category, price, usd_price, cover, youtube_demo_url, description, order_link, audio_url, published, sort_order, created_at, updated_at';
    const PUBLIC_BASE =
      'id, name, category, price, usd_price, cover, description, order_link, audio_url, published, sort_order, created_at, updated_at';
    const PUBLIC_MINIMAL =
      'id, name, category, price, cover, description, published, sort_order';

    const isMissingCol = (err: { code?: string; message?: string } | null) =>
      Boolean(
        err &&
          (err.code === 'PGRST204' ||
            err.code === '42703' ||
            /column/i.test(err.message || '')),
      );

    try {
      const tiers = [
        PUBLIC_EXTENDED_WITH_POPULARITY,
        PUBLIC_EXTENDED,
        PUBLIC_BASE_WITH_DEMO,
        PUBLIC_BASE,
        PUBLIC_MINIMAL,
      ];
      let loadedRows: Record<string, unknown>[] | null = null;
      let lastError: {
        code?: string;
        message?: string;
        details?: string;
        hint?: string;
      } | null = null;

      for (const columns of tiers) {
        const resQuery = await publicSupabase
          .from('music_packs')
          .select(columns)
          .eq('published', true)
          .order('sort_order', { ascending: true });

        if (!resQuery.error) {
          loadedRows = (resQuery.data || []) as unknown as Record<string, unknown>[];
          break;
        }
        lastError = resQuery.error;
        if (!isMissingCol(resQuery.error)) {
          break;
        }
      }

      if (loadedRows !== null) {
        const demoMap = await readDemoFallbackMap(publicSupabase);
        res.json({ products: mergeDemoFallback(loadedRows, demoMap) });
        return;
      }

      console.error('[GET /api/products] music_packs query failed:', {
        code: lastError?.code,
        message: lastError?.message,
        details: lastError?.details,
        hint: lastError?.hint,
      });
      res.status(502).json({ error: lastError?.message || 'Unable to fetch catalog.', products: [] });
    } catch (err) {
      console.error('[GET /api/products] Unexpected catalog error:', err);
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch catalog.',
        products: [],
      });
    }
  });

  // Public Storefront Active Mega Bundles (strictly non-sensitive fields; NEVER returns drive_url)
  app.get('/api/mega-bundles', async (_req: Request, res: Response) => {
    try {
      const db = adminSupabase || publicSupabase;
      const WITH_POPULARITY =
        'id, name, description, price_ugx, cover_url, link_count, historical_download_clicks, new_download_clicks, download_clicks_total, copy_link_clicks_total, is_active, show_on_storefront, sort_order, created_at, updated_at';
      const BASE_COLS =
        'id, name, description, price_ugx, cover_url, link_count, is_active, show_on_storefront, sort_order, created_at, updated_at';

      let rows: Array<Record<string, unknown> & { id: string }> | null = null;
      let error: { code?: string; message?: string } | null = null;

      for (const cols of [WITH_POPULARITY, BASE_COLS]) {
        const resQuery = await db
          .from('mega_bundles')
          .select(cols)
          .eq('is_active', true)
          .eq('show_on_storefront', true)
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false });
        if (!resQuery.error) {
          rows = (resQuery.data || []) as unknown as Array<Record<string, unknown> & { id: string }>;
          error = null;
          break;
        }
        error = resQuery.error;
        if (
          !(
            resQuery.error.code === 'PGRST204' ||
            resQuery.error.code === '42703' ||
            /column/i.test(resQuery.error.message || '')
          )
        ) {
          break;
        }
      }

      if (error) {
        if (isMissingMegaBundleSchemaError(error)) {
          res.json({ bundles: [], migrationRequired: true });
          return;
        }
        res.status(502).json({ error: error.message || 'Unable to load mega bundles.', bundles: [] });
        return;
      }

      const safeRows = (rows || []) as Array<Record<string, unknown> & { id: string }>;
      const countMap = new Map<string, number>();

      if (adminSupabase && safeRows.length > 0) {
        const ids = safeRows.map((r) => String(r.id));
        const { data: linkRows } = await adminSupabase
          .from('mega_bundle_links')
          .select('bundle_id')
          .in('bundle_id', ids);
        if (Array.isArray(linkRows)) {
          for (const lr of linkRows) {
            const bid = String((lr as Record<string, unknown>).bundle_id || '');
            if (bid) countMap.set(bid, (countMap.get(bid) || 0) + 1);
          }
        }
      }

      const bundles = safeRows
        .map((row) =>
          normalizeMegaBundlePublic(
            row as Record<string, unknown> & { id: string },
            countMap.has(String(row.id)) ? countMap.get(String(row.id)) : undefined,
          ),
        )
        .filter((b) => b.price_ugx > 0 && (b.link_count > 0 || !adminSupabase));

      res.setHeader('Cache-Control', 'no-store');
      res.json({ bundles });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to load mega bundles.',
        bundles: [],
      });
    }
  });

  // Authoritative Server-Side Checkout (supports both individual music_packs and custom mega_bundles)
  app.post('/api/checkout', async (req: Request, res: Response) => {
    try {
      const { packId, bundleId, customerName, customerEmail, customerPhone, paymentMethod, countryCode } =
        req.body as {
          packId?: string;
          bundleId?: string;
          customerName?: string;
          customerEmail?: string;
          customerPhone?: string;
          paymentMethod?: string;
          countryCode?: string;
        };

      const cleanBundleId = typeof bundleId === 'string' ? bundleId.trim() : '';
      const cleanPackId = typeof packId === 'string' ? packId.trim() : '';
      const isBundleCheckout = Boolean(cleanBundleId);

      if (
        (!cleanPackId && !cleanBundleId) ||
        !customerName?.trim() ||
        !customerEmail?.trim() ||
        !customerPhone?.trim()
      ) {
        res.status(400).json({
          success: false,
          error: 'Product or bundle ID, customer name, email, and phone number are required.',
        });
        return;
      }

      if (!isValidEmail(customerEmail)) {
        res.status(400).json({
          success: false,
          error: 'Please enter a valid email address.',
        });
        return;
      }

      let resolvedCapabilitiesCurrency: string | null = null;
      if (paymentMethod || countryCode) {
        const detected = detectCountryFromRequest(undefined, (name) => req.get(name));
        const { metadata, source } = await getLiveJjumaGatewayMetadata();
        const caps = buildPaymentCapabilities({
          detectedCountry: detected,
          selectedCountry: countryCode,
          gatewayMetadata: metadata,
          gatewaySource: source,
        });
        if (
          !caps.checkoutAvailable ||
          (paymentMethod && !caps.methods.some((m) => m.id === paymentMethod))
        ) {
          res.status(400).json({
            success: false,
            error:
              caps.notice ||
              'The selected payment method is not currently supported by JJuma Pay for this country.',
          });
          return;
        }
        resolvedCapabilitiesCurrency = caps.currency;
      }

      let itemId = '';
      let itemTitle = '';
      let price: { currency: 'USD' | 'UGX'; amount: number | null } = { currency: 'UGX', amount: null };
      let fallbackOrderLink = '';

      if (isBundleCheckout) {
        const db = adminSupabase || publicSupabase;
        const { data: bundle, error: bundleError } = await db
          .from('mega_bundles')
          .select('id, name, price_ugx, is_active, show_on_storefront, link_count')
          .eq('id', cleanBundleId)
          .eq('is_active', true)
          .maybeSingle();

        if (bundleError) {
          if (isMissingMegaBundleSchemaError(bundleError)) {
            res.status(503).json({
              success: false,
              error: 'Mega Bundle tables are not initialized yet in the database.',
            });
            return;
          }
          res.status(502).json({
            success: false,
            error: 'Store database connection error. Please try again in a moment.',
          });
          return;
        }

        if (!bundle) {
          res.status(404).json({
            success: false,
            error: 'This Mega Bundle is unavailable or has been deactivated.',
          });
          return;
        }

        if (adminSupabase) {
          const { count } = await adminSupabase
            .from('mega_bundle_links')
            .select('id', { count: 'exact', head: true })
            .eq('bundle_id', cleanBundleId);
          if (!count || count < 1) {
            res.status(400).json({
              success: false,
              error: 'This Mega Bundle has no download links attached yet.',
            });
            return;
          }
        }

        const ugxAmount = Math.round(Number((bundle as Record<string, unknown>).price_ugx || 0));
        if (!Number.isFinite(ugxAmount) || ugxAmount <= 0) {
          res.status(400).json({
            success: false,
            error: 'This Mega Bundle does not have a valid UGX price configured.',
          });
          return;
        }

        itemId = String(bundle.id);
        itemTitle = String((bundle as Record<string, unknown>).name || 'Custom Mega Bundle').trim();
        price = { currency: 'UGX', amount: ugxAmount };
      } else {
        let pack: Record<string, unknown> | null = null;
        let packError: { message?: string } | null = null;

        if (adminSupabase) {
          const adminLookup = await adminSupabase
            .from('music_packs')
            .select('*')
            .eq('id', cleanPackId)
            .eq('published', true)
            .single();
          if (!adminLookup.error && adminLookup.data) {
            pack = adminLookup.data as Record<string, unknown>;
          } else {
            packError = adminLookup.error;
          }
        }

        if (!pack) {
          const publicLookup = await publicSupabase
            .from('music_packs')
            .select('*')
            .eq('id', cleanPackId)
            .eq('published', true)
            .single();
          if (!publicLookup.error && publicLookup.data) {
            pack = publicLookup.data as Record<string, unknown>;
            packError = null;
          } else {
            packError = publicLookup.error || packError;
          }
        }

        if (!pack) {
          const isConnectivityOrKeyError =
            packError?.message &&
            /fetch failed|network|invalid api key|enotfound|etimedout/i.test(packError.message);
          if (isConnectivityOrKeyError) {
            res.status(502).json({
              success: false,
              error: 'Store database connection error. Please try again in a moment.',
            });
            return;
          }
          res.status(404).json({
            success: false,
            error: 'This product is unavailable or could not be found.',
          });
          return;
        }

        if (pack.ordering_enabled === false) {
          res.status(403).json({
            success: false,
            error: 'Ordering is currently disabled for this product.',
          });
          return;
        }

        price = parsePriceServer(
          typeof pack.price === 'string' ? pack.price : null,
          typeof pack.usd_price === 'string' ? pack.usd_price : null,
        );
        if (!price.amount) {
          res.status(400).json({
            success: false,
            error: 'This product does not have a valid checkout price configured.',
          });
          return;
        }

        itemId = String(pack.id);
        itemTitle = String(pack.name || 'Digital Pack').trim();
        fallbackOrderLink = sanitizeHttpUrl(
          typeof pack.order_link === 'string' ? pack.order_link : '',
        );
      }

      const generatedRef = `OMS-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const normalizedEmail = customerEmail.trim().toLowerCase();
      const requestOrigin =
        process.env.APP_URL || `${req.protocol}://${req.get('host') || 'onespencer.com.de'}`;

      const insertTrackedOrder = async (): Promise<string> => {
        if (!adminSupabase || isBundleCheckout) return generatedRef;
        const fullInsert = {
          order_reference: generatedRef,
          pack_id: itemId,
          product_name: itemTitle,
          customer_name: customerName.trim(),
          customer_email: normalizedEmail,
          customer_phone: customerPhone.trim(),
          amount: price.amount,
          currency: price.currency,
          status: 'pending',
          delivery_status: 'pending',
        };
        const firstTry = await adminSupabase
          .from('payment_orders')
          .insert(fullInsert)
          .select('id, order_reference')
          .maybeSingle();

        if (!firstTry.error && firstTry.data) {
          return String(firstTry.data.order_reference || firstTry.data.id || generatedRef);
        }

        if (
          firstTry.error &&
          (firstTry.error.code === 'PGRST204' ||
            /order_reference|delivery_status|column/i.test(firstTry.error.message))
        ) {
          const coreInsert = {
            pack_id: itemId,
            product_name: itemTitle,
            customer_name: customerName.trim(),
            customer_email: normalizedEmail,
            customer_phone: customerPhone.trim(),
            amount: price.amount,
            currency: price.currency,
            status: 'pending',
          };
          const retry = await adminSupabase
            .from('payment_orders')
            .insert(coreInsert)
            .select('id')
            .maybeSingle();
          if (!retry.error && retry.data?.id) {
            return String(retry.data.id);
          }
        }
        return generatedRef;
      };

      const checkoutCurrency = resolvedCapabilitiesCurrency || price.currency;
      try {
        const fnRes = await fetch(`${SUPABASE_URL}/functions/v1/bright-service`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            ...(isBundleCheckout
              ? { bundle_id: itemId, item_type: 'mega_bundle' }
              : { pack_id: itemId, item_type: 'product' }),
            customer_name: customerName.trim(),
            customer_email: normalizedEmail,
            customer_phone: customerPhone.trim(),
            currency: checkoutCurrency,
            ...(paymentMethod ? { payment_method: paymentMethod } : {}),
            return_url: `${requestOrigin.replace(/\/+$/, '')}/order-status`,
          }),
        });

        const fnBody = (await fnRes.json().catch(() => ({}))) as {
          success?: boolean;
          payment_url?: string;
          order_reference?: string;
          order_id?: string;
          error?: string;
          details?: string;
          message?: string;
        };

        if (fnRes.ok && fnBody.success && fnBody.payment_url) {
          res.json({
            success: true,
            mode: 'jjuma_session',
            payment_url: fnBody.payment_url,
            order_reference: fnBody.order_reference || fnBody.order_id || generatedRef,
            item_type: isBundleCheckout ? 'mega_bundle' : 'product',
            status: 'pending',
          });
          return;
        }

        if (!isBundleCheckout && fallbackOrderLink && adminSupabase) {
          const createdRef = await insertTrackedOrder();
          res.json({
            success: true,
            mode: 'payment_link',
            payment_url: fallbackOrderLink,
            order_reference: createdRef,
            item_type: 'product',
            status: 'pending',
          });
          return;
        }

        const detailedError =
          fnBody.error && fnBody.details
            ? `${fnBody.error} (${fnBody.details})`
            : fnBody.error || fnBody.message;

        res.status(502).json({
          success: false,
          error:
            detailedError ||
            'Unable to initialize JJuma payment session. Ensure bright-service or SUPABASE_SERVICE_ROLE_KEY is configured.',
        });
        return;
      } catch {
        if (!isBundleCheckout && fallbackOrderLink && adminSupabase) {
          const createdRef = await insertTrackedOrder();
          res.json({
            success: true,
            mode: 'payment_link',
            payment_url: fallbackOrderLink,
            order_reference: createdRef,
            item_type: 'product',
            status: 'pending',
          });
          return;
        }

        res.status(502).json({
          success: false,
          error: 'Could not reach the JJuma payment gateway. Please try again shortly.',
        });
        return;
      }
    } catch (err) {
      res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Internal checkout error.',
      });
    }
  });

  // Secure Customer Order Verification
  app.get('/api/orders/lookup', async (req: Request, res: Response) => {
    const ref = String(
      req.query.ref ||
        req.query.order_reference ||
        req.query.transaction_id ||
        req.query.tx_ref ||
        req.query.reference ||
        '',
    ).trim();
    const email = String(req.query.email || '').trim().toLowerCase();

    if (!ref || !email) {
      res.status(400).json({ found: false, error: 'Order reference and email are required.' });
      return;
    }

    if (!adminSupabase) {
      res.status(503).json({
        found: false,
        error:
          'Order verification requires SUPABASE_SERVICE_ROLE_KEY on the server. Contact support with your payment receipt.',
      });
      return;
    }

    try {
      const safeRef = ref.replace(/[^a-zA-Z0-9_.:-]/g, '');
      const escapedRef = escapeIlikeExact(safeRef);
      const escapedEmail = escapeIlikeExact(email);
      const orParts: string[] = [];
      if (escapedRef) {
        orParts.push(`order_reference.ilike.${escapedRef}`);
        orParts.push(`jjuma_transaction_id.ilike.${escapedRef}`);
      }
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safeRef)) {
        orParts.push(`id.eq.${safeRef}`);
      }

      if (orParts.length === 0) {
        res.status(400).json({ found: false, error: 'Invalid order reference format.' });
        return;
      }

      let { data: orders, error } = await adminSupabase
        .from('payment_orders')
        .select('*')
        .ilike('customer_email', escapedEmail)
        .or(orParts.join(','))
        .limit(1);

      if (error && /order_reference/i.test(error.message)) {
        const fallbackParts: string[] = [];
        if (escapedRef) fallbackParts.push(`jjuma_transaction_id.ilike.${escapedRef}`);
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safeRef)) {
          fallbackParts.push(`id.eq.${safeRef}`);
        }
        if (fallbackParts.length > 0) {
          const retry = await adminSupabase
            .from('payment_orders')
            .select('*')
            .ilike('customer_email', escapedEmail)
            .or(fallbackParts.join(','))
            .limit(1);
          orders = retry.data;
          error = retry.error;
        }
      }

      if (error || !orders || orders.length === 0) {
        res.json({ found: false });
        return;
      }

      const order = orders[0] as Record<string, unknown>;
      let isPaid = isConfirmedPaidStatus(order.status);

      // Direct JJuma API verification fallback while order is pending and has a TXN-* ID
      const orderTxId = String(order.jjuma_transaction_id || '').trim();
      if (
        !isPaid &&
        String(order.status || 'pending').toLowerCase() === 'pending' &&
        /^TXN-[A-Za-z0-9_-]+$/i.test(orderTxId)
      ) {
        try {
          const linkRes = await fetch(
            `https://api.jjuma.com/api/pay/${encodeURIComponent(orderTxId)}`,
            { headers: { Accept: 'application/json' } },
          );
          if (linkRes.ok) {
            const linkJson = (await linkRes.json().catch(() => ({}))) as {
              link?: {
                is_system_link?: boolean;
                transaction_id?: string;
                external_order_id?: string;
                metadata?: { order_id?: string };
                customer_email?: string;
                reference_code?: string;
              };
            };
            const link = linkJson.link;
            const orderEmailLower = String(order.customer_email || '').trim().toLowerCase();
            const linkEmailLower = String(link?.customer_email || '').trim().toLowerCase();
            const ownerMatches = Boolean(
              link &&
                link.is_system_link === true &&
                String(link.transaction_id || '').toUpperCase() === orderTxId.toUpperCase() &&
                ((link.external_order_id && String(link.external_order_id) === String(order.id)) ||
                  (link.metadata?.order_id && String(link.metadata.order_id) === String(order.id)) ||
                  (linkEmailLower && linkEmailLower === orderEmailLower)),
            );

            if (ownerMatches && link?.reference_code) {
              const cbRes = await fetch(
                `https://api.jjuma.com/api/pay/${encodeURIComponent(orderTxId)}/callback?ref=${encodeURIComponent(link.reference_code)}`,
                { headers: { Accept: 'application/json' } },
              );
              if (cbRes.ok) {
                const cbJson = (await cbRes.json().catch(() => ({}))) as {
                  status?: string;
                  provider_verification_required?: boolean;
                  provider_verified?: boolean;
                  completion_verified?: boolean;
                  transaction?: {
                    transaction_id?: string;
                    amount?: number;
                    currency?: string;
                    status?: string;
                    payment_status?: string;
                  };
                };
                const tx = cbJson.transaction;
                const txStatus = tx?.payment_status || tx?.status || cbJson.status;
                const verifiedAmount = Number(tx?.amount ?? 0);
                const verifiedCurrency = String(tx?.currency || '').trim().toUpperCase();
                const expectedCurrency = String(order.currency || 'UGX').trim().toUpperCase();

                const isGatewayPaid =
                  Boolean(tx) &&
                  String(tx?.transaction_id || '').toUpperCase() === orderTxId.toUpperCase() &&
                  cbJson.completion_verified === true &&
                  (cbJson.provider_verification_required !== true ||
                    cbJson.provider_verified === true) &&
                  isConfirmedPaidStatus(txStatus) &&
                  Math.abs(Number(order.amount || 0) - verifiedAmount) <= 0.01 &&
                  verifiedCurrency === expectedCurrency;

                if (isGatewayPaid) {
                  const upd = await adminSupabase
                    .from('payment_orders')
                    .update({
                      status: 'paid',
                      delivery_status: 'unlocked_on_site',
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', order.id);

                  if (
                    upd.error &&
                    /column|delivery_status|updated_at/i.test(upd.error.message)
                  ) {
                    await adminSupabase
                      .from('payment_orders')
                      .update({ status: 'paid' })
                      .eq('id', order.id);
                  }

                  await adminSupabase
                    .from('payment_events')
                    .insert({
                      order_id: order.id,
                      jjuma_transaction_id: orderTxId,
                      event_type: 'jjuma.api_verified',
                      processing_status: 'processed_paid',
                      diagnostic_info: `Verified directly via JJuma API (${link.reference_code})`,
                    })
                    .then(() => undefined, () => undefined);

                  order.status = 'paid';
                  order.delivery_status = 'unlocked_on_site';
                  isPaid = true;
                }
              }
            }
          }
        } catch {
          // keep current DB state on transient JJuma verification timeout
        }
      }

      const resolvedRef = String(order.order_reference || order.jjuma_transaction_id || order.id);
      const isBundleOrder =
        String(order.item_type || '').trim() === 'mega_bundle' || Boolean(order.bundle_id);

      let productName =
        typeof order.product_name === 'string' && order.product_name.trim()
          ? order.product_name.trim()
          : typeof order.pack_name === 'string' && order.pack_name.trim()
            ? order.pack_name.trim()
            : '';
      let authorizedDownloadEndpoint: string | null = null;
      let deliveryInstructions: string | null = null;
      let hasDownloadFile = false;
      let hasStorageFile = false;
      let isExternalRedirect = false;
      let directRedirectUrl: string | null = null;
      let deliveryLinks: DeliveryLinkItem[] = [];

      if (isBundleOrder && order.bundle_id && (isPaid || !productName)) {
        const { data: bundleRow } = await adminSupabase
          .from('mega_bundles')
          .select('id, name, description')
          .eq('id', order.bundle_id)
          .maybeSingle();

        if (bundleRow && !productName && typeof bundleRow.name === 'string' && bundleRow.name.trim()) {
          productName = bundleRow.name.trim();
        }

        if (isPaid) {
          const { data: linkRows } = await adminSupabase
            .from('mega_bundle_links')
            .select('id, link_name, drive_url, sort_order')
            .eq('bundle_id', order.bundle_id)
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: true });

          deliveryLinks = (linkRows || [])
            .map((row, idx): DeliveryLinkItem | null => {
              const rec = row as Record<string, unknown>;
              const url = sanitizeDeliveryUrl(typeof rec.drive_url === 'string' ? rec.drive_url : '');
              const name = String(rec.link_name || '').trim() || `Google Drive Folder ${idx + 1}`;
              return url
                ? {
                    id: String(rec.id || `bundle-link-${idx + 1}`),
                    name,
                    url,
                    sort_order: Number.isFinite(Number(rec.sort_order)) ? Number(rec.sort_order) : idx,
                  }
                : null;
            })
            .filter((item): item is DeliveryLinkItem => item !== null);

          hasDownloadFile = deliveryLinks.length > 0;
          isExternalRedirect = false;
          directRedirectUrl = null;
        }
      } else if (order.pack_id && (isPaid || !productName)) {
        const { data: product } = await adminSupabase
          .from('music_packs')
          .select('*')
          .eq('id', order.pack_id)
          .maybeSingle();
        if (product) {
          const pRec = product as Record<string, unknown>;
          if (!productName && typeof pRec.name === 'string' && pRec.name.trim()) {
            productName = pRec.name.trim();
          }
          if (isPaid) {
            if (typeof pRec.delivery_instructions === 'string') {
              deliveryInstructions = pRec.delivery_instructions;
            }
            hasStorageFile = Boolean(
              typeof pRec.download_path === 'string' && pRec.download_path.trim(),
            );
            const fallbackDriveUrl =
              typeof pRec.drive === 'string' ? sanitizeDeliveryUrl(pRec.drive) : '';
            deliveryLinks = parseProductDeliveryLinks(
              pRec.delivery_links,
              fallbackDriveUrl,
              productName ? `${productName} — Google Drive` : 'Primary Google Drive Link',
            );
            hasDownloadFile = hasStorageFile || deliveryLinks.length > 0;
            // Named Download + Copy Link UI renders deliveryLinks directly instead of redirecting away
            isExternalRedirect = false;
            directRedirectUrl = null;
          }
        }
      }

      if (isPaid) {
        await upsertPurchaseEntitlement(adminSupabase, order);
        await recordServerPaymentConfirmedEvent(adminSupabase, order);
        if (hasStorageFile || (!isBundleOrder && deliveryLinks.length > 0)) {
          const dlToken = signDownloadToken(resolvedRef, email, 900);
          authorizedDownloadEndpoint = `/api/downloads/${encodeURIComponent(resolvedRef)}?token=${encodeURIComponent(dlToken)}`;
        }
        await notifyWhatsAppAfterPayment(runtimeFallbackOrder(order, productName), productName || undefined);
      }

      res.json({
        found: true,
        order: {
          order_reference: resolvedRef,
          item_type: isBundleOrder ? 'mega_bundle' : 'product',
          pack_id: !isBundleOrder && order.pack_id ? String(order.pack_id) : null,
          bundle_id: isBundleOrder && order.bundle_id ? String(order.bundle_id) : null,
          product_name: productName || (isBundleOrder ? 'Custom Mega Bundle' : 'Digital Purchase'),
          amount: order.amount || 0,
          currency: order.currency || 'UGX',
          status: isPaid ? 'paid' : String(order.status || 'pending').toLowerCase(),
          download_locked: !isPaid,
          has_download_file: isPaid ? hasDownloadFile : false,
          has_storage_file: isPaid ? hasStorageFile : false,
          is_external_redirect: isPaid ? isExternalRedirect : false,
          direct_redirect_url: isPaid ? directRedirectUrl : null,
          delivery_links: isPaid ? deliveryLinks : [],
          delivery_status: isPaid
            ? String(order.delivery_status || 'unlocked_on_site')
            : String(order.delivery_status || 'pending'),
          download_url: authorizedDownloadEndpoint,
          delivery_instructions: isPaid ? deliveryInstructions : null,
          customer_name: isPaid ? String(order.customer_name || '') : undefined,
          customer_email: isPaid ? String(order.customer_email || email) : undefined,
          customer_phone: isPaid ? String(order.customer_phone || '') : undefined,
          created_at: order.created_at,
        },
      });
    } catch {
      res.status(500).json({ found: false, error: 'Unable to look up order status right now.' });
    }
  });

  function runtimeFallbackOrder(order: Record<string, unknown>, resolvedName: string) {
    if (order.product_name || !resolvedName) return order;
    return { ...order, product_name: resolvedName };
  }

  // Protected Backend Download Endpoint
  app.get('/api/downloads/:orderRef', async (req: Request, res: Response) => {
    const orderRef = String(req.params.orderRef || '').trim();
    const token = String(req.query.token || '').trim();
    const emailParam = String(req.query.email || '').trim().toLowerCase();

    if (!adminSupabase) {
      res.status(503).json({ error: 'Server download authorization is not configured.' });
      return;
    }

    let verifiedEmail = '';
    if (token) {
      const check = verifyDownloadToken(token, orderRef);
      if (!check.valid || !check.email) {
        res.status(403).json({ error: check.reason || 'Invalid or expired download authorization.' });
        return;
      }
      verifiedEmail = check.email;
    } else if (emailParam) {
      verifiedEmail = emailParam;
    } else {
      res.status(401).json({ error: 'Download authorization token or matching email is required.' });
      return;
    }

    const safeOrderRef = orderRef.replace(/[^a-zA-Z0-9_.:-]/g, '');
    const escapedOrderRef = escapeIlikeExact(safeOrderRef);
    const escapedVerifiedEmail = escapeIlikeExact(verifiedEmail);
    const dlOrParts: string[] = [];
    if (escapedOrderRef) {
      dlOrParts.push(`order_reference.ilike.${escapedOrderRef}`);
      dlOrParts.push(`jjuma_transaction_id.ilike.${escapedOrderRef}`);
    }
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safeOrderRef)) {
      dlOrParts.push(`id.eq.${safeOrderRef}`);
    }

    if (dlOrParts.length === 0) {
      res.status(400).json({ error: 'Invalid order reference.' });
      return;
    }

    let { data: orders, error } = await adminSupabase
      .from('payment_orders')
      .select('*')
      .ilike('customer_email', escapedVerifiedEmail)
      .or(dlOrParts.join(','))
      .limit(1);

    if (error && /order_reference/i.test(error.message)) {
      const fallbackParts: string[] = [];
      if (escapedOrderRef) fallbackParts.push(`jjuma_transaction_id.ilike.${escapedOrderRef}`);
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safeOrderRef)) {
        fallbackParts.push(`id.eq.${safeOrderRef}`);
      }
      if (fallbackParts.length > 0) {
        const retry = await adminSupabase
          .from('payment_orders')
          .select('*')
          .ilike('customer_email', escapedVerifiedEmail)
          .or(fallbackParts.join(','))
          .limit(1);
        orders = retry.data;
        error = retry.error;
      }
    }

    if (error || !orders || orders.length === 0) {
      res.status(404).json({ error: 'No matching order found for this account.' });
      return;
    }

    const order = orders[0] as Record<string, unknown>;
    if (!isConfirmedPaidStatus(order.status)) {
      res.status(403).json({
        error: `Download locked. Current order status is "${order.status}".`,
      });
      return;
    }

    const isBundleOrder =
      String(order.item_type || '').trim() === 'mega_bundle' || Boolean(order.bundle_id);

    if (isBundleOrder && order.bundle_id) {
      const { data: linkRows } = await adminSupabase
        .from('mega_bundle_links')
        .select('id, link_name, drive_url, sort_order')
        .eq('bundle_id', order.bundle_id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });

      const links = (linkRows || [])
        .map((row, idx) => {
          const rec = row as Record<string, unknown>;
          const url = sanitizeDeliveryUrl(typeof rec.drive_url === 'string' ? rec.drive_url : '');
          return url
            ? {
                id: String(rec.id || `bundle-link-${idx + 1}`),
                name: String(rec.link_name || '').trim() || `Google Drive Folder ${idx + 1}`,
                url,
              }
            : null;
        })
        .filter((x): x is { id: string; name: string; url: string } => Boolean(x));

      if (links.length === 0) {
        res.status(404).json({ error: 'No delivery links attached to this Mega Bundle yet.' });
        return;
      }

      const requestedLinkId = String(req.query.linkId || '').trim();
      const chosen = requestedLinkId
        ? links.find((l) => l.id === requestedLinkId) || links[0]
        : links[0];

      if (req.query.format === 'json') {
        res.json({
          downloadUrl: chosen.url,
          isExternalLink: true,
          deliveryLinks: links,
          expiresInSeconds: 900,
        });
        return;
      }
      res.redirect(302, chosen.url);
      return;
    }

    if (!order.pack_id) {
      res.status(404).json({ error: 'No downloadable product linked to this order.' });
      return;
    }

    const { data: product } = await adminSupabase
      .from('music_packs')
      .select('*')
      .eq('id', order.pack_id)
      .single();

    if (!product) {
      res.status(404).json({ error: 'Purchased product record no longer exists.' });
      return;
    }

    const target = await resolveDownloadTargetForProduct(product);
    if (!target) {
      res.status(404).json({
        error:
          'No downloadable file or Google Drive link has been attached to this product yet. Contact support.',
      });
      return;
    }

    if (req.query.format === 'json') {
      res.json({
        downloadUrl: target.url,
        isExternalLink: target.isExternalLink,
        expiresInSeconds: 900,
        deliveryInstructions: product.delivery_instructions || null,
      });
      return;
    }

    res.redirect(302, target.url);
  });

  // =========================================================================
  // PROTECTED ADMIN ROUTES (Every endpoint below verifies JWT + admin RBAC)
  // =========================================================================

  app.get('/api/admin/session', requireAdmin, (req: AdminRequest, res: Response) => {
    res.json({
      authenticated: true,
      authorized: true,
      role: 'admin',
      email: req.admin?.email || '',
    });
  });

  app.get('/api/admin/products', requireAdmin, async (req: AdminRequest, res: Response) => {
    const db = getPrivilegedAdminClient(req);
    const { data, error } = await db
      .from('music_packs')
      .select('*')
      .order('sort_order', { ascending: true });
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    const demoMap = await readDemoFallbackMap(db);
    res.json({
      products: mergeDemoFallback((data || []) as Record<string, unknown>[], demoMap),
    });
  });

  // Admin Mega Bundle Manager CRUD Routes
  app.get('/api/admin/mega-bundles', requireAdmin, async (req: AdminRequest, res: Response) => {
    const db = getPrivilegedAdminClient(req);
    const { data: bundleRows, error: bundleErr } = await db
      .from('mega_bundles')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });

    if (bundleErr) {
      if (isMissingMegaBundleSchemaError(bundleErr)) {
        res.json({
          bundles: [],
          migrationRequired: true,
          migrationFile: 'supabase/migrations/20261208_mega_bundles.sql',
        });
        return;
      }
      res.status(400).json({ error: bundleErr.message });
      return;
    }

    const rawBundles = (bundleRows || []) as Array<Record<string, unknown> & { id: string }>;
    if (rawBundles.length === 0) {
      res.json({ bundles: [] });
      return;
    }

    const { data: linkRows, error: linkErr } = await db
      .from('mega_bundle_links')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (linkErr && !isMissingMegaBundleSchemaError(linkErr)) {
      res.status(400).json({ error: linkErr.message });
      return;
    }

    const linksByBundle = new Map<string, Array<Record<string, unknown>>>();
    for (const row of (linkRows || []) as Array<Record<string, unknown>>) {
      const bid = String(row.bundle_id || '');
      if (!bid) continue;
      if (!linksByBundle.has(bid)) linksByBundle.set(bid, []);
      linksByBundle.get(bid)!.push(row);
    }

    res.json({
      bundles: rawBundles.map((b) =>
        normalizeMegaBundleAdmin(b, linksByBundle.get(String(b.id)) || []),
      ),
    });
  });

  app.post('/api/admin/mega-bundles', requireAdmin, async (req: AdminRequest, res: Response) => {
    const db = getPrivilegedAdminClient(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const validation = validateMegaBundleInput(body);
    if (!validation.valid || !validation.sanitized) {
      res.status(400).json({
        error: validation.errors[0] || 'Invalid Mega Bundle details.',
        errors: validation.errors,
      });
      return;
    }

    const data = validation.sanitized;
    const insertPayload: Record<string, unknown> = {
      name: data.name,
      description: data.description,
      price_ugx: data.price_ugx,
      cover_url: data.cover_url,
      link_count: data.links.length,
      is_active: data.is_active,
      show_on_storefront: data.show_on_storefront,
      sort_order: data.sort_order,
      updated_at: new Date().toISOString(),
    };

    let createdBundle: Record<string, unknown> | null = null;
    let bundleErr: { code?: string; message?: string } | null = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const resInsert = await db
        .from('mega_bundles')
        .insert(insertPayload)
        .select('*')
        .single();
      if (!resInsert.error && resInsert.data) {
        createdBundle = resInsert.data as Record<string, unknown>;
        bundleErr = null;
        break;
      }
      bundleErr = resInsert.error;
      const nullCol = extractNullColumnFromError(bundleErr);
      if (nullCol && !(nullCol in insertPayload)) {
        insertPayload[nullCol] = buildMegaBundleLegacyColumnValue(nullCol, data, req.admin?.userId);
        continue;
      }
      const missingCol = extractMissingColumnFromError(bundleErr);
      if (
        missingCol &&
        missingCol in insertPayload &&
        !['name', 'price_ugx'].includes(missingCol)
      ) {
        delete insertPayload[missingCol];
        continue;
      }
      break;
    }

    if (bundleErr || !createdBundle) {
      if (isMissingMegaBundleSchemaError(bundleErr)) {
        res.status(503).json({
          error:
            'Run supabase/migrations/20261208_mega_bundles.sql in Supabase SQL Editor before creating Mega Bundles.',
          migrationRequired: true,
        });
        return;
      }
      if (
        bundleErr?.code === '42501' ||
        /row-level security|permission denied/i.test(bundleErr?.message || '')
      ) {
        res.status(403).json({
          error:
            'Database permission error saving Mega Bundle. Confirm SUPABASE_SERVICE_ROLE_KEY is set or your account is an active admin in public.admin_users.',
        });
        return;
      }
      res.status(400).json({ error: bundleErr?.message || 'Unable to create Mega Bundle.' });
      return;
    }

    const bundleId = String(createdBundle.id);
    const linkPayloads: Array<Record<string, unknown>> = data.links.map((link, idx) => ({
      bundle_id: bundleId,
      link_name: link.link_name,
      drive_url: link.drive_url,
      sort_order: idx,
    }));

    let insertedLinks: Array<Record<string, unknown>> | null = null;
    let linksErr: { code?: string; message?: string } | null = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const resLinks = await db
        .from('mega_bundle_links')
        .insert(linkPayloads)
        .select('*')
        .order('sort_order', { ascending: true });
      if (!resLinks.error) {
        insertedLinks = (resLinks.data || []) as Array<Record<string, unknown>>;
        linksErr = null;
        break;
      }
      linksErr = resLinks.error;
      const nullCol = extractNullColumnFromError(linksErr);
      if (nullCol && linkPayloads[0] && !(nullCol in linkPayloads[0])) {
        linkPayloads.forEach((row, idx) => {
          row[nullCol] = buildMegaBundleLinkLegacyColumnValue(
            nullCol,
            data.links[idx],
            bundleId,
            idx,
          );
        });
        continue;
      }
      const missingLinkCol = extractMissingColumnFromError(linksErr);
      if (
        missingLinkCol &&
        linkPayloads[0] &&
        missingLinkCol in linkPayloads[0] &&
        !['bundle_id', 'link_name', 'drive_url'].includes(missingLinkCol)
      ) {
        linkPayloads.forEach((row) => {
          delete row[missingLinkCol];
        });
        continue;
      }
      break;
    }

    if (linksErr) {
      await db.from('mega_bundles').delete().eq('id', bundleId);
      res.status(400).json({ error: linksErr.message || 'Unable to save Mega Bundle links.' });
      return;
    }

    res.status(201).json({
      bundle: normalizeMegaBundleAdmin(
        createdBundle as Record<string, unknown> & { id: string },
        insertedLinks || [],
      ),
    });
  });

  app.patch('/api/admin/mega-bundles/:id', requireAdmin, async (req: AdminRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'Mega Bundle ID is required.' });
      return;
    }

    const db = getPrivilegedAdminClient(req);
    const body = (req.body || {}) as Record<string, unknown>;

    const isToggleOnlyPatch =
      !('name' in body) &&
      !('price_ugx' in body) &&
      !('links' in body) &&
      ('is_active' in body || 'show_on_storefront' in body || 'sort_order' in body);

    if (isToggleOnlyPatch) {
      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if ('is_active' in body) updates.is_active = Boolean(body.is_active);
      if ('show_on_storefront' in body) updates.show_on_storefront = Boolean(body.show_on_storefront);
      if ('sort_order' in body) updates.sort_order = Math.round(Number(body.sort_order || 0));

      const { data: updatedRow, error: updErr } = await db
        .from('mega_bundles')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (updErr || !updatedRow) {
        if (isMissingMegaBundleSchemaError(updErr)) {
          res.status(503).json({
            error: 'Run supabase/migrations/20261208_mega_bundles.sql first.',
            migrationRequired: true,
          });
          return;
        }
        res.status(400).json({ error: updErr?.message || 'Unable to update Mega Bundle.' });
        return;
      }

      const { data: linkRows } = await db
        .from('mega_bundle_links')
        .select('*')
        .eq('bundle_id', id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });

      res.json({
        bundle: normalizeMegaBundleAdmin(
          updatedRow as Record<string, unknown> & { id: string },
          (linkRows || []) as Array<Record<string, unknown>>,
        ),
      });
      return;
    }

    const validation = validateMegaBundleInput(body);
    if (!validation.valid || !validation.sanitized) {
      res.status(400).json({
        error: validation.errors[0] || 'Invalid Mega Bundle details.',
        errors: validation.errors,
      });
      return;
    }

    const data = validation.sanitized;
    const { data: updatedBundle, error: bundleErr } = await db
      .from('mega_bundles')
      .update({
        name: data.name,
        description: data.description,
        price_ugx: data.price_ugx,
        cover_url: data.cover_url,
        link_count: data.links.length,
        is_active: data.is_active,
        show_on_storefront: data.show_on_storefront,
        sort_order: data.sort_order,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single();

    if (bundleErr || !updatedBundle) {
      res.status(400).json({ error: bundleErr?.message || 'Unable to update Mega Bundle.' });
      return;
    }

    const { error: delErr } = await db.from('mega_bundle_links').delete().eq('bundle_id', id);
    if (delErr) {
      res.status(400).json({ error: delErr.message || 'Unable to update bundle links.' });
      return;
    }

    const linkPayloads: Array<Record<string, unknown>> = data.links.map((link, idx) => ({
      bundle_id: id,
      link_name: link.link_name,
      drive_url: link.drive_url,
      sort_order: idx,
    }));

    let insertedLinks: Array<Record<string, unknown>> | null = null;
    let insErr: { code?: string; message?: string } | null = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const resLinks = await db
        .from('mega_bundle_links')
        .insert(linkPayloads)
        .select('*')
        .order('sort_order', { ascending: true });
      if (!resLinks.error) {
        insertedLinks = (resLinks.data || []) as Array<Record<string, unknown>>;
        insErr = null;
        break;
      }
      insErr = resLinks.error;
      const nullCol = extractNullColumnFromError(insErr);
      if (nullCol && linkPayloads[0] && !(nullCol in linkPayloads[0])) {
        linkPayloads.forEach((row, idx) => {
          row[nullCol] = buildMegaBundleLinkLegacyColumnValue(
            nullCol,
            data.links[idx],
            id,
            idx,
          );
        });
        continue;
      }
      break;
    }

    if (insErr) {
      res.status(400).json({ error: insErr.message || 'Unable to save reordered links.' });
      return;
    }

    res.json({
      bundle: normalizeMegaBundleAdmin(
        updatedBundle as Record<string, unknown> & { id: string },
        insertedLinks || [],
      ),
    });
  });

  app.delete('/api/admin/mega-bundles/:id', requireAdmin, async (req: AdminRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'Mega Bundle ID is required.' });
      return;
    }
    const db = getPrivilegedAdminClient(req);
    const { error } = await db.from('mega_bundles').delete().eq('id', id);
    if (error) {
      if (isMissingMegaBundleSchemaError(error)) {
        res.status(503).json({
          error: 'Run supabase/migrations/20261208_mega_bundles.sql first.',
          migrationRequired: true,
        });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ ok: true, id });
  });

  app.post('/api/admin/products', requireAdmin, async (req: AdminRequest, res: Response) => {
    const db = getPrivilegedAdminClient(req);
    const body = req.body as Record<string, unknown>;
    const name = String(body.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Product name is required.' });
      return;
    }

    const rawDemoInput = typeof body.youtube_demo_url === 'string' ? body.youtube_demo_url : '';
    const parsedDemo = parseYouTubeUrl(rawDemoInput);
    if (rawDemoInput.trim() && parsedDemo.status === 'invalid') {
      res.status(400).json({
        error: parsedDemo.error || 'Please enter a valid YouTube video URL.',
      });
      return;
    }
    const cleanDemoUrl = parsedDemo.canonicalUrl || '';

    const deliveryLinksCheck = sanitizeOptionalProductDeliveryLinks(body.delivery_links);
    if (!deliveryLinksCheck.valid) {
      res.status(400).json({ error: deliveryLinksCheck.error || 'Invalid delivery links.' });
      return;
    }

    const corePayload = {
      name,
      category: String(body.category || 'Other'),
      price: String(body.price || ''),
      usd_price: String(body.usd_price || ''),
      cover: sanitizeHttpUrl(String(body.cover || '')),
      description: String(body.description || ''),
      drive: sanitizeHttpUrl(String(body.drive || '')),
      order_link: sanitizeHttpUrl(String(body.order_link || '')),
      audio_url: sanitizeHttpUrl(String(body.audio_url || '')),
      published: Boolean(body.published),
      sort_order: Number(body.sort_order || 0),
    };

    const extendedPayload = {
      ...corePayload,
      youtube_demo_url: cleanDemoUrl,
      delivery_links: deliveryLinksCheck.links,
      slug: String(body.slug || ''),
      track_count: typeof body.track_count === 'number' ? body.track_count : null,
      ordering_enabled: body.ordering_enabled !== false,
      download_path: body.download_path ? String(body.download_path) : null,
      delivery_instructions: body.delivery_instructions ? String(body.delivery_instructions) : null,
    };

    const isMissingColErr = (err: { code?: string; message?: string } | null) =>
      Boolean(err && (err.code === 'PGRST204' || err.code === '42703' || /column/i.test(err.message || '')));

    let result = await db.from('music_packs').insert(extendedPayload).select().single();
    let savedDemoColumn = !result.error;
    let warning: string | undefined;

    if (isMissingColErr(result.error)) {
      result = await db
        .from('music_packs')
        .insert({ ...corePayload, youtube_demo_url: cleanDemoUrl })
        .select()
        .single();
      savedDemoColumn = !result.error;

      if (isMissingColErr(result.error)) {
        result = await db.from('music_packs').insert(corePayload).select().single();
        savedDemoColumn = false;
      }

      if (!result.error) {
        warning =
          'Saved core fields. Run the SQL migration to enable Multi-Link Delivery, Track Count, Private File Path, and Ordering Toggle.';
      }
    }

    if (result.error || !result.data) {
      res.status(400).json({ error: result.error?.message || 'Unable to create product.' });
      return;
    }

    const savedId = String((result.data as Record<string, unknown>).id || '');
    if (savedId) {
      if (savedDemoColumn) {
        await syncDemoFallbackEntry(db, savedId, '', true);
      } else {
        const fbSync = await syncDemoFallbackEntry(db, savedId, cleanDemoUrl, false);
        if (!fbSync.ok && cleanDemoUrl) {
          warning = fbSync.error || 'Product saved, but YouTube demo link could not be saved.';
        }
      }
    }

    const finalProduct = {
      ...(result.data as Record<string, unknown>),
      youtube_demo_url:
        typeof (result.data as Record<string, unknown>).youtube_demo_url === 'string'
          ? (result.data as Record<string, unknown>).youtube_demo_url
          : cleanDemoUrl,
    };

    res.status(201).json({ product: finalProduct, warning });
  });

  app.patch('/api/admin/products/:id', requireAdmin, async (req: AdminRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'Product id is required.' });
      return;
    }
    const db = getPrivilegedAdminClient(req);
    const body = req.body as Record<string, unknown>;

    const hasDemoField = 'youtube_demo_url' in body;
    let cleanDemoUrl = '';
    if (hasDemoField) {
      const rawDemoInput = typeof body.youtube_demo_url === 'string' ? body.youtube_demo_url : '';
      const parsedDemo = parseYouTubeUrl(rawDemoInput);
      if (rawDemoInput.trim() && parsedDemo.status === 'invalid') {
        res.status(400).json({
          error: parsedDemo.error || 'Please enter a valid YouTube video URL.',
        });
        return;
      }
      cleanDemoUrl = parsedDemo.canonicalUrl || '';
    }

    const hasDeliveryLinks = 'delivery_links' in body;
    let sanitizedDeliveryLinks: DeliveryLinkItem[] = [];
    if (hasDeliveryLinks) {
      const deliveryLinksCheck = sanitizeOptionalProductDeliveryLinks(body.delivery_links);
      if (!deliveryLinksCheck.valid) {
        res.status(400).json({ error: deliveryLinksCheck.error || 'Invalid delivery links.' });
        return;
      }
      sanitizedDeliveryLinks = deliveryLinksCheck.links;
    }

    const coreUpdates: Record<string, unknown> = {};
    if ('name' in body) coreUpdates.name = String(body.name || '').trim();
    if ('category' in body) coreUpdates.category = String(body.category || 'Other');
    if ('price' in body) coreUpdates.price = String(body.price || '');
    if ('usd_price' in body) coreUpdates.usd_price = String(body.usd_price || '');
    if ('cover' in body) coreUpdates.cover = sanitizeHttpUrl(String(body.cover || ''));
    if ('description' in body) coreUpdates.description = String(body.description || '');
    if ('drive' in body) coreUpdates.drive = sanitizeHttpUrl(String(body.drive || ''));
    if ('order_link' in body) coreUpdates.order_link = sanitizeHttpUrl(String(body.order_link || ''));
    if ('audio_url' in body) coreUpdates.audio_url = sanitizeHttpUrl(String(body.audio_url || ''));
    if ('published' in body) coreUpdates.published = Boolean(body.published);
    if ('sort_order' in body) coreUpdates.sort_order = Number(body.sort_order || 0);

    const extendedUpdates: Record<string, unknown> = { ...coreUpdates };
    if (hasDemoField) extendedUpdates.youtube_demo_url = cleanDemoUrl;
    if (hasDeliveryLinks) extendedUpdates.delivery_links = sanitizedDeliveryLinks;
    if ('slug' in body) extendedUpdates.slug = String(body.slug || '');
    if ('track_count' in body)
      extendedUpdates.track_count = typeof body.track_count === 'number' ? body.track_count : null;
    if ('ordering_enabled' in body)
      extendedUpdates.ordering_enabled = body.ordering_enabled !== false;
    if ('download_path' in body)
      extendedUpdates.download_path = body.download_path ? String(body.download_path) : null;
    if ('delivery_instructions' in body)
      extendedUpdates.delivery_instructions = body.delivery_instructions
        ? String(body.delivery_instructions)
        : null;

    const isMissingColErr = (err: { code?: string; message?: string } | null) =>
      Boolean(err && (err.code === 'PGRST204' || err.code === '42703' || /column/i.test(err.message || '')));

    let result = await db
      .from('music_packs')
      .update(extendedUpdates)
      .eq('id', id)
      .select()
      .single();
    let savedDemoColumn = !result.error && hasDemoField;
    let warning: string | undefined;

    if (isMissingColErr(result.error)) {
      if (hasDemoField) {
        result = await db
          .from('music_packs')
          .update({ ...coreUpdates, youtube_demo_url: cleanDemoUrl })
          .eq('id', id)
          .select()
          .single();
        savedDemoColumn = !result.error;
      }

      if (!hasDemoField || isMissingColErr(result.error)) {
        result = await db
          .from('music_packs')
          .update(coreUpdates)
          .eq('id', id)
          .select()
          .single();
        savedDemoColumn = false;
      }

      if (!result.error) {
        warning =
          'Updated core fields. Run the SQL migration to enable extended catalog columns.';
      }
    }

    if (result.error || !result.data) {
      res.status(400).json({ error: result.error?.message || 'Unable to update product.' });
      return;
    }

    if (hasDemoField) {
      if (savedDemoColumn) {
        await syncDemoFallbackEntry(db, id, '', true);
      } else {
        const fbSync = await syncDemoFallbackEntry(db, id, cleanDemoUrl, false);
        if (!fbSync.ok) {
          res.status(400).json({ error: fbSync.error || 'Could not update YouTube demo URL.' });
          return;
        }
      }
    }

    const demoMap = hasDemoField ? null : await readDemoFallbackMap(db);
    const existingDemo = (result.data as Record<string, unknown>).youtube_demo_url;
    const resolvedDemo = hasDemoField
      ? cleanDemoUrl
      : typeof existingDemo === 'string'
        ? existingDemo
        : demoMap?.[id] || '';

    res.json({
      product: { ...(result.data as Record<string, unknown>), youtube_demo_url: resolvedDemo },
      warning,
    });
  });

  app.delete('/api/admin/products/:id', requireAdmin, async (req: AdminRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'Product id is required.' });
      return;
    }
    const db = getPrivilegedAdminClient(req);
    const { error } = await db.from('music_packs').delete().eq('id', id);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    await syncDemoFallbackEntry(db, id, '', true);
    res.json({ ok: true });
  });

  app.delete('/api/admin/products', requireAdmin, async (req: AdminRequest, res: Response) => {
    const { confirm } = (req.body || {}) as { confirm?: string };
    if (confirm !== 'DELETE ALL') {
      res.status(400).json({ error: 'Explicit confirmation phrase "DELETE ALL" is required.' });
      return;
    }
    const db = getPrivilegedAdminClient(req);
    const { error } = await db.from('music_packs').delete().not('id', 'is', null);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    await clearAllDemoFallbacks(db);
    res.json({ ok: true });
  });

  app.delete('/api/admin/storage', requireAdmin, async (req: AdminRequest, res: Response) => {
    const { bucket, objectPath } = (req.body || {}) as {
      bucket?: string;
      objectPath?: string;
    };
    if (!bucket || !objectPath) {
      res.status(400).json({ error: 'bucket and objectPath are required.' });
      return;
    }
    if (![PRIMARY_ASSET_BUCKET, FALLBACK_ASSET_BUCKET, PRIVATE_DOWNLOAD_BUCKET].includes(bucket)) {
      res.status(400).json({ error: 'Invalid storage bucket.' });
      return;
    }
    const db = getPrivilegedAdminClient(req);
    const { error } = await db.storage.from(bucket).remove([objectPath]);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ ok: true });
  });

  app.put('/api/admin/settings', requireAdmin, async (req: AdminRequest, res: Response) => {
    const entries = (req.body?.settings || []) as Array<{ key: string; value: unknown }>;
    if (!Array.isArray(entries) || entries.length === 0) {
      res.status(400).json({ error: 'settings array is required.' });
      return;
    }
    const allowedKeys = new Set([
      'whatsapp',
      'accent',
      'preview_link',
      'preview_enabled',
      'private_notes',
      'default_sort_mode',
    ]);
    const db = getPrivilegedAdminClient(req);
    for (const entry of entries) {
      if (!allowedKeys.has(entry.key)) {
        res.status(400).json({ error: `Disallowed setting key: ${entry.key}` });
        return;
      }
      if (entry.key === 'default_sort_mode') {
        if (
          typeof entry.value !== 'string' ||
          !VALID_SORT_MODES.includes(entry.value as (typeof VALID_SORT_MODES)[number])
        ) {
          res.status(400).json({ error: `Invalid default_sort_mode: ${String(entry.value)}` });
          return;
        }
      }
      const { error } = await db
        .from('store_settings')
        .upsert(
          { key: entry.key, value: entry.value, updated_at: new Date().toISOString() },
          { onConflict: 'key' },
        );
      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/analytics/summary', requireAdmin, async (req: AdminRequest, res: Response) => {
    const db = getPrivilegedAdminClient(req);
    const range = normalizeAnalyticsRange(
      typeof req.query.range === 'string' ? req.query.range : undefined,
    );
    const itemId = typeof req.query.itemId === 'string' ? req.query.itemId.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const eventType = typeof req.query.eventType === 'string' ? req.query.eventType.trim() : '';
    const window = getAnalyticsRangeWindow(range);

    let eventsQuery = db
      .from('analytics_events')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(5000);
    if (window.startIso) {
      eventsQuery = eventsQuery.gte('created_at', window.startIso);
    }

    let sessionsQuery = db
      .from('analytics_sessions')
      .select('*')
      .order('last_seen_at', { ascending: false })
      .limit(5000);
    if (window.startIso) {
      sessionsQuery = sessionsQuery.gte('last_seen_at', window.startIso);
    }

    const prevEventsPromise =
      window.prevStartIso && window.prevEndIso
        ? db
            .from('analytics_events')
            .select('*')
            .gte('created_at', window.prevStartIso)
            .lt('created_at', window.prevEndIso)
            .order('created_at', { ascending: false })
            .limit(5000)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>>, error: null });

    const [eventsRes, prevEventsRes, sessionsRes, ordersRes, productsRes, bundlesRes, linksRes] =
      await Promise.all([
        eventsQuery,
        prevEventsPromise,
        sessionsQuery,
        db.from('payment_orders').select('*').order('created_at', { ascending: false }).limit(2000),
        db.from('music_packs').select('*').order('sort_order', { ascending: true }),
        db.from('mega_bundles').select('*').order('sort_order', { ascending: true }),
        db.from('mega_bundle_links').select('*').order('sort_order', { ascending: true }),
      ]);

    const migrationRequired =
      isMissingAnalyticsSchemaError(eventsRes.error) ||
      isMissingAnalyticsSchemaError(sessionsRes.error);

    const summary = aggregateAnalyticsSummary({
      range,
      itemId: itemId || null,
      category: category || null,
      eventType: eventType || null,
      events: eventsRes.error ? [] : ((eventsRes.data || []) as Array<Record<string, unknown>>),
      prevEvents: prevEventsRes.error
        ? []
        : ((prevEventsRes.data || []) as Array<Record<string, unknown>>),
      sessions: sessionsRes.error
        ? []
        : ((sessionsRes.data || []) as Array<Record<string, unknown>>),
      orders: ordersRes.error ? [] : ((ordersRes.data || []) as Array<Record<string, unknown>>),
      products: productsRes.error
        ? []
        : ((productsRes.data || []) as Array<Record<string, unknown>>),
      bundles: bundlesRes.error ? [] : ((bundlesRes.data || []) as Array<Record<string, unknown>>),
      bundleLinks: linksRes.error ? [] : ((linksRes.data || []) as Array<Record<string, unknown>>),
      migrationRequired,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.json(summary);
  });

  app.get('/api/admin/analytics/activity', requireAdmin, async (req: AdminRequest, res: Response) => {
    const db = getPrivilegedAdminClient(req);
    const range = normalizeAnalyticsRange(
      typeof req.query.range === 'string' ? req.query.range : undefined,
    );
    const pageRaw = Number(req.query.page || 1);
    const pageSizeRaw = Number(req.query.pageSize || 25);
    const page = Number.isFinite(pageRaw) ? Math.max(1, Math.floor(pageRaw)) : 1;
    const pageSize = Number.isFinite(pageSizeRaw)
      ? Math.min(50, Math.max(1, Math.floor(pageSizeRaw)))
      : 25;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    const itemId = typeof req.query.itemId === 'string' ? req.query.itemId.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const eventType = typeof req.query.eventType === 'string' ? req.query.eventType.trim() : '';
    const window = getAnalyticsRangeWindow(range);

    let query = db
      .from('analytics_events')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (window.startIso) {
      query = query.gte('created_at', window.startIso);
    }
    if (eventType) {
      query = query.eq('event_type', eventType);
    }
    if (itemId) {
      const cleanId = itemId.includes(':') ? itemId.split(':').slice(1).join(':') : itemId;
      query = query.eq('item_id', cleanId);
    }
    if (category) {
      query = query.eq('category', category);
    }

    const { data, count, error } = await query;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');

    if (error) {
      if (isMissingAnalyticsSchemaError(error)) {
        res.json(
          buildActivityFeedResponse({
            events: [],
            total: 0,
            page,
            pageSize,
            migrationRequired: true,
          }),
        );
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    res.json(
      buildActivityFeedResponse({
        events: (data || []) as Array<Record<string, unknown>>,
        total: typeof count === 'number' ? count : (data || []).length,
        page,
        pageSize,
        migrationRequired: false,
      }),
    );
  });

  app.get('/api/admin/system-status', requireAdmin, (_req: AdminRequest, res: Response) => {
    res.json({
      deliveryMode: 'on_site_download',
      serviceRoleConfigured: Boolean(SUPABASE_SERVICE_ROLE_KEY),
      jjumaWebhookSecretConfigured: Boolean(JJUMA_WEBHOOK_SECRET),
      supabaseUrlConfigured: Boolean(SUPABASE_URL),
      emailServiceConfigured: Boolean(RESEND_API_KEY && isValidSenderAddress(EMAIL_FROM)),
      emailProvider: 'resend',
    });
  });

  app.get('/api/admin/orders', requireAdmin, async (req: AdminRequest, res: Response) => {
    const db = getPrivilegedAdminClient(req);
    const [ordersRes, eventsRes] = await Promise.all([
      db.from('payment_orders').select('*').order('created_at', { ascending: false }).limit(100),
      db.from('payment_events').select('*').order('created_at', { ascending: false }).limit(50),
    ]);

    res.json({
      orders: ordersRes.data || [],
      events: eventsRes.error ? [] : eventsRes.data || [],
    });
  });

  app.post('/api/admin/orders/:id/email', requireAdmin, async (req: AdminRequest, res: Response) => {
    const orderId = String(req.params.id || '').trim();
    if (!orderId) {
      res.status(400).json({ error: 'Order ID is required.' });
      return;
    }

    const db = getPrivilegedAdminClient(req);
    const { data: order, error: orderErr } = await db
      .from('payment_orders')
      .select('*')
      .eq('id', orderId)
      .single();

    if (orderErr || !order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const authoritativeRecipient = normalizeCustomerEmail(
      typeof order.customer_email === 'string' ? order.customer_email : '',
    );
    const body = (req.body || {}) as {
      recipient?: unknown;
      subject?: unknown;
      message?: unknown;
    };

    if (
      typeof body.recipient === 'string' &&
      body.recipient.trim() &&
      normalizeCustomerEmail(body.recipient) !== authoritativeRecipient
    ) {
      res.status(400).json({
        error: 'Recipient address must match the customer email stored on this order.',
      });
      return;
    }

    const validation = validateOrderEmailPayload({
      recipient: authoritativeRecipient,
      subject: body.subject,
      message: body.message,
    });
    if (!validation.valid || !validation.recipient || !validation.subject || !validation.message) {
      res.status(400).json({ error: validation.error || 'Invalid email fields.' });
      return;
    }

    const sendResult = await sendEmailViaResend({
      apiKey: RESEND_API_KEY,
      from: EMAIL_FROM,
      replyTo: EMAIL_REPLY_TO || req.admin?.email || DEFAULT_ADMIN_EMAIL,
      to: validation.recipient,
      subject: validation.subject,
      text: validation.message,
    });

    const orderReference = String(order.order_reference || order.id).slice(0, 64);

    if (sendResult.configured) {
      const eventClient = adminSupabase || db;
      await eventClient
        .from('payment_events')
        .insert({
          order_id: order.id,
          jjuma_transaction_id: order.jjuma_transaction_id ? String(order.jjuma_transaction_id) : null,
          event_type: sendResult.ok ? 'admin_email_sent' : 'admin_email_failed',
          processing_status: sendResult.ok ? 'sent' : 'failed',
          diagnostic_info: buildEmailAuditDiagnosticInfo({
            orderReference,
            recipient: validation.recipient,
            subject: validation.subject,
            status: sendResult.ok ? 'sent' : 'failed',
            providerMessageId: sendResult.messageId,
            error: sendResult.error,
          }),
        })
        .then(() => undefined, () => undefined);
    }

    if (!sendResult.ok) {
      res.status(sendResult.statusCode).json({
        error: sendResult.error || 'Unable to send email.',
        emailServiceConfigured: sendResult.configured,
      });
      return;
    }

    const sentAt = new Date().toISOString();
    res.json({
      ok: true,
      orderId: order.id,
      orderReference,
      recipient: validation.recipient,
      subject: validation.subject,
      messageId: sendResult.messageId,
      sentAt,
    });
  });

  app.post('/api/admin/retry-delivery', requireAdmin, async (req: AdminRequest, res: Response) => {
    const { orderId } = req.body as { orderId?: string };
    if (!orderId) {
      res.status(400).json({ error: 'orderId is required.' });
      return;
    }

    if (!adminSupabase) {
      res.status(503).json({
        error: 'SUPABASE_SERVICE_ROLE_KEY is required on the server to generate signed download links.',
      });
      return;
    }

    const { data: order, error: orderErr } = await adminSupabase
      .from('payment_orders')
      .select('*')
      .eq('id', orderId)
      .single();

    if (orderErr || !order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (!isConfirmedPaidStatus(order.status)) {
      res.status(400).json({ error: 'Only verified paid orders can generate download links.' });
      return;
    }

    let downloadUrl: string | null = null;
    if (order.bundle_id || String(order.item_type || '').trim() === 'mega_bundle') {
      const { data: linkRows } = await adminSupabase
        .from('mega_bundle_links')
        .select('drive_url')
        .eq('bundle_id', order.bundle_id)
        .order('sort_order', { ascending: true })
        .limit(1);
      const firstUrl = linkRows?.[0] ? sanitizeDeliveryUrl(String((linkRows[0] as Record<string, unknown>).drive_url || '')) : '';
      downloadUrl = firstUrl || null;
    } else if (order.pack_id) {
      const { data: pack } = await adminSupabase
        .from('music_packs')
        .select('*')
        .eq('id', order.pack_id)
        .single();
      if (pack) {
        const target = await resolveDownloadTargetForProduct(pack);
        downloadUrl = target?.url || null;
      }
    }

    if (!downloadUrl) {
      res.status(404).json({
        error: 'No downloadable file or delivery link is attached to this product yet.',
      });
      return;
    }

    await upsertPurchaseEntitlement(adminSupabase, order);

    await adminSupabase
      .from('payment_orders')
      .update({
        delivery_status: 'unlocked_on_site',
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id);

    res.json({
      success: true,
      downloadUrl,
      message: 'Verified purchase entitlement and refreshed download link for this paid order.',
    });
  });

  app.get('/api/admin/webhook-diagnostics', requireAdmin, async (_req: AdminRequest, res: Response) => {
    const hostname = `${SUPABASE_PROJECT_REF}.supabase.co`;
    let resolvedIps: string[] = [];
    let dnsResolved = false;

    try {
      const addrs = await dns.resolve4(hostname);
      resolvedIps = addrs;
      dnsResolved = addrs.length > 0;
    } catch {
      dnsResolved = false;
    }

    const webhookEndpoint = `https://${hostname}/functions/v1/jjuma-webhook`;
    const brightEndpoint = `https://${hostname}/functions/v1/bright-service`;

    let webhookStatus: number | null = null;
    let webhookReachable = false;
    try {
      const wr = await fetch(webhookEndpoint, { method: 'OPTIONS' });
      webhookStatus = wr.status;
      webhookReachable = wr.status < 500;
    } catch {
      webhookReachable = false;
    }

    let brightServiceStatus: number | null = null;
    let brightServiceReachable = false;
    try {
      const br = await fetch(brightEndpoint, { method: 'OPTIONS' });
      brightServiceStatus = br.status;
      brightServiceReachable = br.status < 500;
    } catch {
      brightServiceReachable = false;
    }

    res.json({
      dnsResolved,
      resolvedIps,
      webhookEndpoint,
      webhookReachable,
      webhookStatus,
      brightServiceReachable,
      brightServiceStatus,
      checkedAt: new Date().toISOString(),
      note: 'Use https://uohlrkrrykqzzudsejmd.supabase.co/functions/v1/jjuma-webhook in JJuma.',
    });
  });

  // SEO: robots.txt & sitemap.xml (strictly excludes /admin)
  app.get('/robots.txt', (req: Request, res: Response) => {
    const base = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${base.replace(/\/+$/, '')}/sitemap.xml\n`,
    );
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const base = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(
      /\/+$/,
      '',
    );
    const routes = ['/', '/dj-drops', '/music-library', '/dj-software', '/support'];
    const urls = routes
      .map(
        (r) =>
          `  <url>\n    <loc>${base}${r}</loc>\n    <changefreq>weekly</changefreq>\n  </url>`,
      )
      .join('\n');
    res
      .type('application/xml')
      .send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`,
      );
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`One Music Store listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
