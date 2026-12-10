import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  buildPaymentCapabilities,
  detectCountryFromRequest,
  type JjumaGatewayMetadata,
} from '../src/lib/jjumaCapabilities.ts';
import { parseYouTubeUrl, sanitizeYouTubeDemoUrl } from '../src/lib/youtube.ts';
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
} from '../src/lib/megaBundles.ts';
import {
  aggregateAnalyticsSummary,
  buildActivityFeedResponse,
  getAnalyticsRangeWindow,
  ingestAnalyticsBatch,
  isMissingAnalyticsSchemaError,
  normalizeAnalyticsRange,
  recordServerPaymentConfirmedEvent,
  validateAndSanitizeAnalyticsBatch,
} from '../src/lib/analyticsServer.ts';
import { VALID_SORT_MODES } from '../src/lib/popularity.ts';
import {
  buildEmailAuditDiagnosticInfo,
  isValidSenderAddress,
  normalizeCustomerEmail,
  sendEmailViaResend,
  validateOrderEmailPayload,
} from '../src/lib/adminEmail.ts';
import type { DeliveryLinkItem } from '../src/types/store.ts';

export interface AssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS?: AssetsBinding;
  APP_URL?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  JJUMA_WEBHOOK_SECRET?: string;
  DOWNLOAD_TOKEN_SECRET?: string;
  ADMIN_EMAIL?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_NOTIFY_TO?: string;
  WHATSAPP_WEBHOOK_URL?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_REPLY_TO?: string;
}

const SUPABASE_PROJECT_REF = 'uohlrkrrykqzzudsejmd';
const DEFAULT_SUPABASE_URL = `https://${SUPABASE_PROJECT_REF}.supabase.co`;
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVvaGxya3JyeWtxenp1ZHNlam1kIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3ODIzNTQsImV4cCI6MjExMDM1ODM1NH0.joVRwj_45xHV5DUtf_tePqstfr0VChyNaoXs7WNttsA';

const PRIMARY_ASSET_BUCKET = 'oms-assets';
const FALLBACK_ASSET_BUCKET = 'store-assets';
const PRIVATE_DOWNLOAD_BUCKET = 'private-downloads';
const WEBHOOK_MAX_AGE_MS = 5 * 60 * 1000;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = textEncoder.encode(a);
  const bb = textEncoder.encode(b);
  let diff = ab.length ^ bb.length;
  const len = Math.min(ab.length, bb.length);
  for (let i = 0; i < len; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

async function hmacSha256Bytes(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(message));
  return new Uint8Array(sig);
}

function randomHex(byteLength = 3): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf).toUpperCase();
}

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
    // ignore invalid URL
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
      const payload = JSON.parse(textDecoder.decode(base64UrlToBytes(parts[1]))) as {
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

function isValidServiceRoleKey(key: string): boolean {
  if (!key || key.startsWith('MY_') || key === 'undefined' || key === 'null') {
    return false;
  }
  if (key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length === 3 && key.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(textDecoder.decode(base64UrlToBytes(parts[1]))) as {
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

function createRuntimeClients(env: WorkerEnv) {
  const supabaseUrl = resolveSupabaseUrl(env.SUPABASE_URL);
  const supabaseAnonKey = resolveAnonKey(env.SUPABASE_ANON_KEY);
  const rawServiceKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const serviceRoleKey = isValidServiceRoleKey(rawServiceKey) ? rawServiceKey : '';
  const jjumaWebhookSecret = (env.JJUMA_WEBHOOK_SECRET || '').trim();
  const downloadTokenSecret =
    (env.DOWNLOAD_TOKEN_SECRET || '').trim() || jjumaWebhookSecret || serviceRoleKey;
  const configuredAdmins = (env.ADMIN_EMAIL || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const adminAllowlist =
    configuredAdmins.length > 0 ? configuredAdmins : ['djspencerug@gmail.com'];

  const publicSupabase = createClient(supabaseUrl, supabaseAnonKey);
  const adminSupabase = serviceRoleKey
    ? createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
    : null;

  return {
    supabaseUrl,
    supabaseAnonKey,
    serviceRoleKey,
    jjumaWebhookSecret,
    downloadTokenSecret,
    adminAllowlist,
    publicSupabase,
    adminSupabase,
    whatsappAccessToken: (env.WHATSAPP_ACCESS_TOKEN || '').trim(),
    whatsappPhoneNumberId: (env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
    whatsappNotifyTo: (env.WHATSAPP_NOTIFY_TO || '').trim(),
    whatsappWebhookUrl: (env.WHATSAPP_WEBHOOK_URL || '').trim(),
    resendApiKey: (env.RESEND_API_KEY || '').trim(),
    emailFrom: (env.EMAIL_FROM || '').trim(),
    emailReplyTo: (env.EMAIL_REPLY_TO || '').trim(),
  };
}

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

function parseTimestampMs(rawTs: string): number | null {
  const num = Number(rawTs);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num < 1e12 ? num * 1000 : num;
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
  runtime: ReturnType<typeof createRuntimeClients>,
  order: Record<string, unknown>,
  productNameFallback?: string,
): Promise<void> {
  if (!runtime.adminSupabase || !order?.id) return;
  const hasCloudApi = Boolean(runtime.whatsappAccessToken && runtime.whatsappPhoneNumberId);
  const webhookTarget = sanitizePublicHttpsWebhookUrl(runtime.whatsappWebhookUrl);
  if (!hasCloudApi && !webhookTarget) return;

  try {
    const { data: existingNotice } = await runtime.adminSupabase
      .from('payment_events')
      .select('id')
      .eq('order_id', order.id)
      .eq('event_type', 'whatsapp.notified')
      .limit(1);
    if (existingNotice && existingNotice.length > 0) return;

    let recipient = runtime.whatsappNotifyTo.replace(/[^0-9]/g, '');
    if (!recipient) {
      const { data: waRow } = await runtime.adminSupabase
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
        `https://graph.facebook.com/v21.0/${encodeURIComponent(runtime.whatsappPhoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${runtime.whatsappAccessToken}`,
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

    await runtime.adminSupabase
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
    await runtime.adminSupabase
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

async function signDownloadToken(
  secret: string,
  orderRef: string,
  email: string,
  ttlSeconds = 900,
): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = bytesToBase64Url(
    textEncoder.encode(JSON.stringify({ ref: orderRef, email: email.toLowerCase(), exp })),
  );
  const sigBytes = await hmacSha256Bytes(`oms-dl-v1:${secret}`, payload);
  return `${payload}.${bytesToBase64Url(sigBytes)}`;
}

async function verifyDownloadToken(
  secret: string,
  token: string,
  expectedRef: string,
): Promise<{ valid: boolean; email?: string; reason?: string }> {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, reason: 'Malformed download token.' };
  const [payload, sig] = parts;
  const expectedSigBytes = await hmacSha256Bytes(`oms-dl-v1:${secret}`, payload);
  const expectedSig = bytesToBase64Url(expectedSigBytes);

  if (!timingSafeEqualStr(sig, expectedSig)) {
    return { valid: false, reason: 'Invalid download signature.' };
  }

  try {
    const decoded = JSON.parse(textDecoder.decode(base64UrlToBytes(payload))) as {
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

async function verifyAdminBearer(
  request: Request,
  runtime: ReturnType<typeof createRuntimeClients>,
): Promise<VerifiedAdminContext> {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { status: 401, error: 'Authentication required.' };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { status: 401, error: 'Authentication required.' };
  }

  const { data, error } = await runtime.publicSupabase.auth.getUser(token);
  if (error || !data.user) {
    return { status: 401, error: 'Invalid or expired session.' };
  }

  const user = data.user;
  const userEmail = (user.email || '').toLowerCase();

  const dbForCheck =
    runtime.adminSupabase ||
    createClient(runtime.supabaseUrl, runtime.supabaseAnonKey, {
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
    if (runtime.adminSupabase) {
      const { count } = await runtime.adminSupabase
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

  const appRole = (user.app_metadata as Record<string, unknown> | undefined)?.role;
  if (appRole === 'admin') {
    return { status: 200, userId: user.id, email: user.email || '', token };
  }

  if (userEmail && runtime.adminAllowlist.includes(userEmail)) {
    return { status: 200, userId: user.id, email: user.email || '', token };
  }

  return {
    status: 403,
    error: 'Access denied. This account is not registered as a store administrator.',
  };
}

function getPrivilegedAdminClient(
  adminCtx: VerifiedAdminContext,
  runtime: ReturnType<typeof createRuntimeClients>,
) {
  if (runtime.adminSupabase) return runtime.adminSupabase;
  return createClient(runtime.supabaseUrl, runtime.supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${adminCtx.token || ''}` } },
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
  runtime: ReturnType<typeof createRuntimeClients>,
  product: Record<string, unknown>,
): Promise<{ url: string; isExternalLink: boolean } | null> {
  const downloadPath =
    typeof product.download_path === 'string' ? product.download_path.trim() : '';
  if (downloadPath && runtime.adminSupabase) {
    const slashIdx = downloadPath.indexOf('/');
    const bucket = slashIdx > 0 ? downloadPath.slice(0, slashIdx) : PRIVATE_DOWNLOAD_BUCKET;
    const objectPath = slashIdx > 0 ? downloadPath.slice(slashIdx + 1) : downloadPath;
    const { data, error } = await runtime.adminSupabase.storage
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

function jsonResponse(payload: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(extraHeaders || {}),
    },
  });
}

function sanitizeBaseFilename(raw: string): string {
  const normalized = raw.replace(/\\/g, '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1) || 'upload.bin';
  return base.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
}

function applyAdminHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  const body = [204, 205, 304].includes(res.status) ? null : res.body;
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

const CAPABILITIES_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedJjumaMeta: {
  data: JjumaGatewayMetadata | null;
  source: 'live' | 'fallback';
  fetchedAt: number;
} | null = null;

async function getLiveJjumaGatewayMetadata(
  runtime: ReturnType<typeof createRuntimeClients>,
): Promise<{
  metadata: JjumaGatewayMetadata | null;
  source: 'live' | 'fallback';
}> {
  if (cachedJjumaMeta && Date.now() - cachedJjumaMeta.fetchedAt < CAPABILITIES_CACHE_TTL_MS) {
    return { metadata: cachedJjumaMeta.data, source: cachedJjumaMeta.source };
  }

  if (!runtime.adminSupabase) {
    return { metadata: null, source: 'fallback' };
  }

  try {
    const { data: rows } = await runtime.adminSupabase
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

async function handleApi(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const runtime = createRuntimeClients(env);

  // 1. Verified JJuma Webhook
  if (pathname === '/api/webhooks/jjuma' && method === 'POST') {
    if (!runtime.jjumaWebhookSecret) {
      return jsonResponse(
        { error: 'JJUMA_WEBHOOK_SECRET is not configured on this server.' },
        503,
      );
    }
    if (!runtime.adminSupabase) {
      return jsonResponse(
        { error: 'SUPABASE_SERVICE_ROLE_KEY is required on the server to process verified webhooks.' },
        503,
      );
    }

    const rawBody = await request.text();
    const timestampHeader = String(request.headers.get('x-jjuma-timestamp') || '');
    const signatureHeader = String(request.headers.get('x-jjuma-signature') || '')
      .replace(/^sha256=/i, '')
      .toLowerCase();
    const deliveryId = String(request.headers.get('x-jjuma-delivery-id') || '').trim() || null;

    if (!rawBody || !timestampHeader || !signatureHeader) {
      return jsonResponse({ error: 'Missing signature, timestamp, or body.' }, 401);
    }

    const tsMs = parseTimestampMs(timestampHeader);
    const ageMs = tsMs ? Math.abs(Date.now() - tsMs) : Infinity;
    if (!tsMs || ageMs > WEBHOOK_MAX_AGE_MS) {
      return jsonResponse(
        { error: 'Webhook timestamp invalid or outside allowed window.', ageMs },
        401,
      );
    }

    const expectedHex = bytesToHex(
      await hmacSha256Bytes(runtime.jjumaWebhookSecret, `${timestampHeader}.${rawBody}`),
    );
    if (!timingSafeEqualStr(signatureHeader, expectedHex)) {
      return jsonResponse({ error: 'Invalid webhook signature.' }, 401);
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
    }

    const eventType = String(payload.event || payload.type || '').trim().toLowerCase();
    if (eventType === 'webhook.test') {
      await runtime.adminSupabase
        .from('payment_events')
        .insert({
          delivery_id: deliveryId,
          event_type: eventType,
          processing_status: 'verified_test',
          diagnostic_info: 'Test webhook verified successfully.',
        })
        .then(() => undefined, () => undefined);
      return jsonResponse({ ok: true, event: 'webhook.test' });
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
      const { data: existingEv } = await runtime.adminSupabase
        .from('payment_events')
        .select('id')
        .eq('delivery_id', deliveryId)
        .maybeSingle();
      if (existingEv) {
        return jsonResponse({ ok: true, idempotent: true });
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
      return jsonResponse({ ok: true, ignored: true, event: eventType });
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
      const resByRef = await runtime.adminSupabase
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
          const fbRes = await runtime.adminSupabase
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

    if (!order && webhookEmail && amount > 0) {
      const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: candidates } = await runtime.adminSupabase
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
        return jsonResponse(
          { error: 'Missing order_reference, transaction_id, and email.' },
          400,
        );
      }
      return jsonResponse({ error: 'Matching order not found.' }, 404);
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
        await runtime.adminSupabase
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
        return jsonResponse({ error: 'Amount or currency mismatch.' }, 400);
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
      return jsonResponse({ ok: true, ignored: true, event: eventType || 'unknown' });
    }

    const deliveryStatus =
      nextStatus === 'paid' ? 'unlocked_on_site' : String(order.delivery_status || 'pending');

    const updateRes = await runtime.adminSupabase
      .from('payment_orders')
      .update({
        status: nextStatus,
        jjuma_transaction_id: txId || order.jjuma_transaction_id,
        delivery_status: deliveryStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id);

    if (updateRes.error && /column|delivery_status|updated_at/i.test(updateRes.error.message)) {
      await runtime.adminSupabase
        .from('payment_orders')
        .update({
          status: nextStatus,
          jjuma_transaction_id: txId || order.jjuma_transaction_id,
        })
        .eq('id', order.id);
    }

    await runtime.adminSupabase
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
      await upsertPurchaseEntitlement(runtime.adminSupabase, order);
      await recordServerPaymentConfirmedEvent(runtime.adminSupabase, order);
      await notifyWhatsAppAfterPayment(runtime, {
        ...order,
        status: 'paid',
        jjuma_transaction_id: txId || order.jjuma_transaction_id,
      });
    }

    return jsonResponse({ ok: true, status: nextStatus, deliveryStatus });
  }

  // 1b. First-Party Storefront Telemetry Ingest
  if (pathname === '/api/analytics/track' && method === 'POST') {
    const headerCountry =
      request.headers.get('CF-IPCountry') ||
      request.headers.get('X-Vercel-IP-Country') ||
      request.headers.get('X-Country') ||
      undefined;
    const payload = await request.json().catch(() => null);
    const validation = validateAndSanitizeAnalyticsBatch(payload, headerCountry);
    if (!validation.valid) {
      return jsonResponse(
        { ok: false, error: validation.error || 'Invalid analytics payload.' },
        400,
      );
    }
    if (validation.events.length === 0) {
      return jsonResponse({ ok: true, accepted: 0, deduped: 0 });
    }
    const result = await ingestAnalyticsBatch(runtime.adminSupabase, validation.events);
    return jsonResponse(result);
  }

  // 2. Health check
  if (pathname === '/api/health' && method === 'GET') {
    return jsonResponse({
      ok: true,
      runtime: 'cloudflare-worker',
      projectRef: SUPABASE_PROJECT_REF,
      supabaseHost: new URL(runtime.supabaseUrl).hostname,
      serviceRoleConfigured: Boolean(runtime.adminSupabase),
      deliveryMode: 'on_site_download',
    });
  }

  // 2b. Live Country & JJuma Pay Payment Capabilities
  if (pathname === '/api/payment-capabilities' && method === 'GET') {
    const tzHint = url.searchParams.get('tz');
    const detectedHint = url.searchParams.get('detected');
    const detectedCountry = detectCountryFromRequest(
      undefined,
      (name) => request.headers.get(name),
      tzHint,
      detectedHint,
    );
    const explicitCountry = url.searchParams.get('country');
    const { metadata, source } = await getLiveJjumaGatewayMetadata(runtime);
    const capabilities = buildPaymentCapabilities({
      detectedCountry,
      selectedCountry: explicitCountry,
      gatewayMetadata: metadata,
      gatewaySource: source,
    });
    return jsonResponse(capabilities);
  }

  // 3. Public catalog fallback
  if (pathname === '/api/products' && method === 'GET') {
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
      let lastError: { code?: string; message?: string } | null = null;

      for (const columns of tiers) {
        const resQuery = await runtime.publicSupabase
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
        const demoMap = await readDemoFallbackMap(runtime.publicSupabase);
        return jsonResponse({ products: mergeDemoFallback(loadedRows, demoMap) });
      }

      return jsonResponse({ error: lastError?.message || 'Unable to fetch catalog.', products: [] }, 502);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Unable to fetch catalog.', products: [] },
        502,
      );
    }
  }

  // 3b. Public Storefront Active Mega Bundles (strictly non-sensitive fields; NEVER returns drive_url)
  if (pathname === '/api/mega-bundles' && method === 'GET') {
    try {
      const db = runtime.adminSupabase || runtime.publicSupabase;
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
          return jsonResponse({ bundles: [], migrationRequired: true });
        }
        return jsonResponse({ error: error.message || 'Unable to load mega bundles.', bundles: [] }, 502);
      }

      const safeRows = (rows || []) as Array<Record<string, unknown> & { id: string }>;
      const countMap = new Map<string, number>();

      if (runtime.adminSupabase && safeRows.length > 0) {
        const ids = safeRows.map((r) => String(r.id));
        const { data: linkRows } = await runtime.adminSupabase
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
        .filter((b) => b.price_ugx > 0 && (b.link_count > 0 || !runtime.adminSupabase));

      return jsonResponse({ bundles });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Unable to load mega bundles.', bundles: [] },
        502,
      );
    }
  }

  // 4. Authoritative Server-Side Checkout (supports both individual music_packs and custom mega_bundles)
  if (pathname === '/api/checkout' && method === 'POST') {
    try {
      const { packId, bundleId, customerName, customerEmail, customerPhone, paymentMethod, countryCode } =
        (await request.json().catch(() => ({}))) as {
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
        return jsonResponse(
          {
            success: false,
            error: 'Product or bundle ID, customer name, email, and phone number are required.',
          },
          400,
        );
      }

      if (!isValidEmail(customerEmail)) {
        return jsonResponse(
          { success: false, error: 'Please enter a valid email address.' },
          400,
        );
      }

      let resolvedCapabilitiesCurrency: string | null = null;
      if (paymentMethod || countryCode) {
        const detected = detectCountryFromRequest(undefined, (name) => request.headers.get(name));
        const { metadata, source } = await getLiveJjumaGatewayMetadata(runtime);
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
          return jsonResponse(
            {
              success: false,
              error:
                caps.notice ||
                'The selected payment method is not currently supported by JJuma Pay for this country.',
            },
            400,
          );
        }
        resolvedCapabilitiesCurrency = caps.currency;
      }

      let itemId = '';
      let itemTitle = '';
      let price: { currency: 'USD' | 'UGX'; amount: number | null } = { currency: 'UGX', amount: null };
      let fallbackOrderLink = '';

      if (isBundleCheckout) {
        const db = runtime.adminSupabase || runtime.publicSupabase;
        const { data: bundle, error: bundleError } = await db
          .from('mega_bundles')
          .select('id, name, price_ugx, is_active, show_on_storefront, link_count')
          .eq('id', cleanBundleId)
          .eq('is_active', true)
          .maybeSingle();

        if (bundleError) {
          if (isMissingMegaBundleSchemaError(bundleError)) {
            return jsonResponse(
              { success: false, error: 'Mega Bundle tables are not initialized yet in the database.' },
              503,
            );
          }
          return jsonResponse(
            { success: false, error: 'Store database connection error. Please try again in a moment.' },
            502,
          );
        }

        if (!bundle) {
          return jsonResponse(
            { success: false, error: 'This Mega Bundle is unavailable or has been deactivated.' },
            404,
          );
        }

        if (runtime.adminSupabase) {
          const { count } = await runtime.adminSupabase
            .from('mega_bundle_links')
            .select('id', { count: 'exact', head: true })
            .eq('bundle_id', cleanBundleId);
          if (!count || count < 1) {
            return jsonResponse(
              { success: false, error: 'This Mega Bundle has no download links attached yet.' },
              400,
            );
          }
        }

        const ugxAmount = Math.round(Number((bundle as Record<string, unknown>).price_ugx || 0));
        if (!Number.isFinite(ugxAmount) || ugxAmount <= 0) {
          return jsonResponse(
            { success: false, error: 'This Mega Bundle does not have a valid UGX price configured.' },
            400,
          );
        }

        itemId = String(bundle.id);
        itemTitle = String((bundle as Record<string, unknown>).name || 'Custom Mega Bundle').trim();
        price = { currency: 'UGX', amount: ugxAmount };
      } else {
        let pack: Record<string, unknown> | null = null;
        let packError: { message?: string } | null = null;

        if (runtime.adminSupabase) {
          const adminLookup = await runtime.adminSupabase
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
          const publicLookup = await runtime.publicSupabase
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
            return jsonResponse(
              {
                success: false,
                error: 'Store database connection error. Please try again in a moment.',
              },
              502,
            );
          }
          return jsonResponse(
            { success: false, error: 'This product is unavailable or could not be found.' },
            404,
          );
        }

        if (pack.ordering_enabled === false) {
          return jsonResponse(
            { success: false, error: 'Ordering is currently disabled for this product.' },
            403,
          );
        }

        price = parsePriceServer(
          typeof pack.price === 'string' ? pack.price : null,
          typeof pack.usd_price === 'string' ? pack.usd_price : null,
        );
        if (!price.amount) {
          return jsonResponse(
            { success: false, error: 'This product does not have a valid checkout price configured.' },
            400,
          );
        }

        itemId = String(pack.id);
        itemTitle = String(pack.name || 'Digital Pack').trim();
        fallbackOrderLink = sanitizeHttpUrl(
          typeof pack.order_link === 'string' ? pack.order_link : '',
        );
      }

      const generatedRef = `OMS-${Date.now()}-${randomHex(3)}`;
      const normalizedEmail = customerEmail.trim().toLowerCase();
      const requestOrigin = (env.APP_URL || url.origin).replace(/\/+$/, '');

      const insertTrackedOrder = async (): Promise<string> => {
        if (!runtime.adminSupabase || isBundleCheckout) return generatedRef;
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
        const firstTry = await runtime.adminSupabase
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
          const retry = await runtime.adminSupabase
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
        const fnRes = await fetch(`${runtime.supabaseUrl}/functions/v1/bright-service`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: runtime.supabaseAnonKey,
            Authorization: `Bearer ${runtime.supabaseAnonKey}`,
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
            return_url: `${requestOrigin}/order-status`,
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
          return jsonResponse({
            success: true,
            mode: 'jjuma_session',
            payment_url: fnBody.payment_url,
            order_reference: fnBody.order_reference || fnBody.order_id || generatedRef,
            item_type: isBundleCheckout ? 'mega_bundle' : 'product',
            status: 'pending',
          });
        }

        if (!isBundleCheckout && fallbackOrderLink && runtime.adminSupabase) {
          const createdRef = await insertTrackedOrder();
          return jsonResponse({
            success: true,
            mode: 'payment_link',
            payment_url: fallbackOrderLink,
            order_reference: createdRef,
            item_type: 'product',
            status: 'pending',
          });
        }

        const detailedError =
          fnBody.error && fnBody.details
            ? `${fnBody.error} (${fnBody.details})`
            : fnBody.error || fnBody.message;

        return jsonResponse(
          {
            success: false,
            error:
              detailedError ||
              'Unable to initialize JJuma payment session. Ensure bright-service or SUPABASE_SERVICE_ROLE_KEY is configured.',
          },
          502,
        );
      } catch {
        if (!isBundleCheckout && fallbackOrderLink && runtime.adminSupabase) {
          const createdRef = await insertTrackedOrder();
          return jsonResponse({
            success: true,
            mode: 'payment_link',
            payment_url: fallbackOrderLink,
            order_reference: createdRef,
            item_type: 'product',
            status: 'pending',
          });
        }

        return jsonResponse(
          {
            success: false,
            error: 'Could not reach the JJuma payment gateway. Please try again shortly.',
          },
          502,
        );
      }
    } catch (err) {
      return jsonResponse(
        {
          success: false,
          error: err instanceof Error ? err.message : 'Internal checkout error.',
        },
        500,
      );
    }
  }

  // 5. Secure Customer Order Verification
  if (pathname === '/api/orders/lookup' && method === 'GET') {
    const ref = String(
      url.searchParams.get('ref') ||
        url.searchParams.get('order_reference') ||
        url.searchParams.get('transaction_id') ||
        url.searchParams.get('tx_ref') ||
        url.searchParams.get('reference') ||
        '',
    ).trim();
    const email = String(url.searchParams.get('email') || '').trim().toLowerCase();

    if (!ref || !email) {
      return jsonResponse({ found: false, error: 'Order reference and email are required.' }, 400);
    }

    if (!runtime.adminSupabase || !runtime.downloadTokenSecret) {
      return jsonResponse(
        {
          found: false,
          error:
            'Order verification requires SUPABASE_SERVICE_ROLE_KEY on the server. Contact support with your payment receipt.',
        },
        503,
      );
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
        return jsonResponse({ found: false, error: 'Invalid order reference format.' }, 400);
      }

      let { data: orders, error } = await runtime.adminSupabase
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
          const retry = await runtime.adminSupabase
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
        return jsonResponse({ found: false });
      }

      const order = orders[0] as Record<string, unknown>;
      let isPaid = isConfirmedPaidStatus(order.status);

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
                  const upd = await runtime.adminSupabase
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
                    await runtime.adminSupabase
                      .from('payment_orders')
                      .update({ status: 'paid' })
                      .eq('id', order.id);
                  }

                  await runtime.adminSupabase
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
        const { data: bundleRow } = await runtime.adminSupabase
          .from('mega_bundles')
          .select('id, name, description')
          .eq('id', order.bundle_id)
          .maybeSingle();

        if (bundleRow && !productName && typeof bundleRow.name === 'string' && bundleRow.name.trim()) {
          productName = bundleRow.name.trim();
        }

        if (isPaid) {
          const { data: linkRows } = await runtime.adminSupabase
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
        const { data: product } = await runtime.adminSupabase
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
            isExternalRedirect = false;
            directRedirectUrl = null;
          }
        }
      }

      if (isPaid) {
        await upsertPurchaseEntitlement(runtime.adminSupabase, order);
        await recordServerPaymentConfirmedEvent(runtime.adminSupabase, order);
        if (hasStorageFile || (!isBundleOrder && deliveryLinks.length > 0)) {
          const dlToken = await signDownloadToken(runtime.downloadTokenSecret, resolvedRef, email, 900);
          authorizedDownloadEndpoint = `/api/downloads/${encodeURIComponent(resolvedRef)}?token=${encodeURIComponent(dlToken)}`;
        }
        const orderForNotify =
          order.product_name || !productName ? order : { ...order, product_name: productName };
        await notifyWhatsAppAfterPayment(runtime, orderForNotify, productName || undefined);
      }

      return jsonResponse({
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
      return jsonResponse(
        { found: false, error: 'Unable to look up order status right now.' },
        500,
      );
    }
  }

  // 6. Protected Backend Download Endpoint
  if (pathname.startsWith('/api/downloads/') && method === 'GET') {
    const orderRef = decodeURIComponent(pathname.slice('/api/downloads/'.length)).trim();
    const token = String(url.searchParams.get('token') || '').trim();
    const emailParam = String(url.searchParams.get('email') || '').trim().toLowerCase();

    if (!runtime.adminSupabase || !runtime.downloadTokenSecret) {
      return jsonResponse({ error: 'Server download authorization is not configured.' }, 503);
    }

    let verifiedEmail = '';
    if (token) {
      const check = await verifyDownloadToken(runtime.downloadTokenSecret, token, orderRef);
      if (!check.valid || !check.email) {
        return jsonResponse(
          { error: check.reason || 'Invalid or expired download authorization.' },
          403,
        );
      }
      verifiedEmail = check.email;
    } else if (emailParam) {
      verifiedEmail = emailParam;
    } else {
      return jsonResponse(
        { error: 'Download authorization token or matching email is required.' },
        401,
      );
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
      return jsonResponse({ error: 'Invalid order reference.' }, 400);
    }

    let { data: orders, error } = await runtime.adminSupabase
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
        const retry = await runtime.adminSupabase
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
      return jsonResponse({ error: 'No matching order found for this account.' }, 404);
    }

    const order = orders[0] as Record<string, unknown>;
    if (!isConfirmedPaidStatus(order.status)) {
      return jsonResponse(
        { error: `Download locked. Current order status is "${order.status}".` },
        403,
      );
    }

    const isBundleOrder =
      String(order.item_type || '').trim() === 'mega_bundle' || Boolean(order.bundle_id);

    if (isBundleOrder && order.bundle_id) {
      const { data: linkRows } = await runtime.adminSupabase
        .from('mega_bundle_links')
        .select('id, link_name, drive_url, sort_order')
        .eq('bundle_id', order.bundle_id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });

      const links = (linkRows || [])
        .map((row, idx) => {
          const rec = row as Record<string, unknown>;
          const urlVal = sanitizeDeliveryUrl(typeof rec.drive_url === 'string' ? rec.drive_url : '');
          return urlVal
            ? {
                id: String(rec.id || `bundle-link-${idx + 1}`),
                name: String(rec.link_name || '').trim() || `Google Drive Folder ${idx + 1}`,
                url: urlVal,
              }
            : null;
        })
        .filter((x): x is { id: string; name: string; url: string } => Boolean(x));

      if (links.length === 0) {
        return jsonResponse({ error: 'No delivery links attached to this Mega Bundle yet.' }, 404);
      }

      const requestedLinkId = String(url.searchParams.get('linkId') || '').trim();
      const chosen = requestedLinkId
        ? links.find((l) => l.id === requestedLinkId) || links[0]
        : links[0];

      if (url.searchParams.get('format') === 'json') {
        return jsonResponse({
          downloadUrl: chosen.url,
          isExternalLink: true,
          deliveryLinks: links,
          expiresInSeconds: 900,
        });
      }

      return Response.redirect(chosen.url, 302);
    }

    if (!order.pack_id) {
      return jsonResponse({ error: 'No downloadable product linked to this order.' }, 404);
    }

    const { data: product } = await runtime.adminSupabase
      .from('music_packs')
      .select('*')
      .eq('id', order.pack_id)
      .single();

    if (!product) {
      return jsonResponse({ error: 'Purchased product record no longer exists.' }, 404);
    }

    const target = await resolveDownloadTargetForProduct(runtime, product);
    if (!target) {
      return jsonResponse(
        {
          error:
            'No downloadable file or Google Drive link has been attached to this product yet. Contact support.',
        },
        404,
      );
    }

    if (url.searchParams.get('format') === 'json') {
      return jsonResponse({
        downloadUrl: target.url,
        isExternalLink: target.isExternalLink,
        expiresInSeconds: 900,
        deliveryInstructions: product.delivery_instructions || null,
      });
    }

    return Response.redirect(target.url, 302);
  }

  // 7. Protected Admin Routes (/api/admin/*)
  if (pathname.startsWith('/api/admin/')) {
    const adminCtx = await verifyAdminBearer(request, runtime);
    if (adminCtx.status !== 200) {
      return jsonResponse(
        {
          authenticated: adminCtx.status === 403,
          authorized: false,
          error: adminCtx.error || 'Unauthorized.',
        },
        adminCtx.status,
      );
    }

    const db = getPrivilegedAdminClient(adminCtx, runtime);

    if (pathname === '/api/admin/session' && method === 'GET') {
      return jsonResponse({
        authenticated: true,
        authorized: true,
        role: 'admin',
        email: adminCtx.email || '',
      });
    }

    if (pathname === '/api/admin/upload' && method === 'POST') {
      try {
        const kind = String(request.headers.get('x-upload-kind') || '');
        const rawFilename = String(request.headers.get('x-file-name') || 'upload.bin');
        const mimeType = String(request.headers.get('content-type') || 'application/octet-stream');
        const contentLength = Number(request.headers.get('content-length') || 0);
        if (Number.isFinite(contentLength) && contentLength > 95 * 1024 * 1024) {
          return jsonResponse(
            { error: 'File exceeds the 95 MB Cloudflare Worker upload limit. Paste a direct link instead.' },
            413,
          );
        }
        const fileBuffer = await request.arrayBuffer();

        if (!fileBuffer || fileBuffer.byteLength === 0) {
          return jsonResponse({ error: 'Empty upload payload.' }, 400);
        }

        const safeName = sanitizeBaseFilename(rawFilename);

        if (kind === 'cover') {
          if (!mimeType.startsWith('image/')) {
            return jsonResponse(
              { error: 'Cover artwork must be a JPG, PNG, or WebP image.' },
              400,
            );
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
            return jsonResponse({ error: up.error?.message || 'Cover upload failed.' }, 400);
          }
          const { data: pub } = db.storage.from(bucket).getPublicUrl(up.data.path);
          return jsonResponse({ publicUrl: pub.publicUrl, path: `${bucket}/${up.data.path}` });
        }

        if (kind === 'audio') {
          if (!mimeType.startsWith('audio/')) {
            return jsonResponse({ error: 'Audio preview must be an audio file.' }, 400);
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
            return jsonResponse(
              { error: up.error?.message || 'Audio preview upload failed.' },
              400,
            );
          }
          const { data: pub } = db.storage.from(bucket).getPublicUrl(up.data.path);
          return jsonResponse({ publicUrl: pub.publicUrl, path: `${bucket}/${up.data.path}` });
        }

        if (kind === 'download') {
          const objectPath = `products/${Date.now()}-${safeName}`;
          const up = await db.storage
            .from(PRIVATE_DOWNLOAD_BUCKET)
            .upload(objectPath, fileBuffer, { upsert: false, contentType: mimeType });
          if (up.error || !up.data) {
            return jsonResponse(
              {
                error:
                  up.error?.message ||
                  'Private file upload failed. Ensure private-downloads bucket exists.',
              },
              400,
            );
          }
          return jsonResponse({ storagePath: `${PRIVATE_DOWNLOAD_BUCKET}/${up.data.path}` });
        }

        return jsonResponse({ error: 'Invalid upload kind.' }, 400);
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : 'Upload failed.' },
          500,
        );
      }
    }

    if (pathname === '/api/admin/products' && method === 'GET') {
      const { data, error } = await db
        .from('music_packs')
        .select('*')
        .order('sort_order', { ascending: true });
      if (error) {
        return jsonResponse({ error: error.message }, 400);
      }
      const demoMap = await readDemoFallbackMap(db);
      return jsonResponse({
        products: mergeDemoFallback((data || []) as Record<string, unknown>[], demoMap),
      });
    }

    if (pathname === '/api/admin/mega-bundles' && method === 'GET') {
      const { data: bundleRows, error: bundleErr } = await db
        .from('mega_bundles')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false });

      if (bundleErr) {
        if (isMissingMegaBundleSchemaError(bundleErr)) {
          return jsonResponse({
            bundles: [],
            migrationRequired: true,
            migrationFile: 'supabase/migrations/20261208_mega_bundles.sql',
          });
        }
        return jsonResponse({ error: bundleErr.message }, 400);
      }

      const rawBundles = (bundleRows || []) as Array<Record<string, unknown> & { id: string }>;
      if (rawBundles.length === 0) {
        return jsonResponse({ bundles: [] });
      }

      const { data: linkRows, error: linkErr } = await db
        .from('mega_bundle_links')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });

      if (linkErr && !isMissingMegaBundleSchemaError(linkErr)) {
        return jsonResponse({ error: linkErr.message }, 400);
      }

      const linksByBundle = new Map<string, Array<Record<string, unknown>>>();
      for (const row of (linkRows || []) as Array<Record<string, unknown>>) {
        const bid = String(row.bundle_id || '');
        if (!bid) continue;
        if (!linksByBundle.has(bid)) linksByBundle.set(bid, []);
        linksByBundle.get(bid)!.push(row);
      }

      return jsonResponse({
        bundles: rawBundles.map((b) =>
          normalizeMegaBundleAdmin(b, linksByBundle.get(String(b.id)) || []),
        ),
      });
    }

    if (pathname === '/api/admin/mega-bundles' && method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const validation = validateMegaBundleInput(body);
      if (!validation.valid || !validation.sanitized) {
        return jsonResponse(
          {
            error: validation.errors[0] || 'Invalid Mega Bundle details.',
            errors: validation.errors,
          },
          400,
        );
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
          insertPayload[nullCol] = buildMegaBundleLegacyColumnValue(nullCol, data, adminCtx.userId);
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
          return jsonResponse(
            {
              error:
                'Run supabase/migrations/20261208_mega_bundles.sql in Supabase SQL Editor before creating Mega Bundles.',
              migrationRequired: true,
            },
            503,
          );
        }
        if (
          bundleErr?.code === '42501' ||
          /row-level security|permission denied/i.test(bundleErr?.message || '')
        ) {
          return jsonResponse(
            {
              error:
                'Database permission error saving Mega Bundle. Confirm SUPABASE_SERVICE_ROLE_KEY is set or your account is an active admin in public.admin_users.',
            },
            403,
          );
        }
        return jsonResponse({ error: bundleErr?.message || 'Unable to create Mega Bundle.' }, 400);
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
        return jsonResponse({ error: linksErr.message || 'Unable to save Mega Bundle links.' }, 400);
      }

      return jsonResponse(
        {
          bundle: normalizeMegaBundleAdmin(
            createdBundle as Record<string, unknown> & { id: string },
            insertedLinks || [],
          ),
        },
        201,
      );
    }

    if (pathname.startsWith('/api/admin/mega-bundles/') && method === 'PATCH') {
      const id = decodeURIComponent(pathname.slice('/api/admin/mega-bundles/'.length)).trim();
      if (!id) {
        return jsonResponse({ error: 'Mega Bundle ID is required.' }, 400);
      }
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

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
            return jsonResponse(
              {
                error: 'Run supabase/migrations/20261208_mega_bundles.sql first.',
                migrationRequired: true,
              },
              503,
            );
          }
          return jsonResponse({ error: updErr?.message || 'Unable to update Mega Bundle.' }, 400);
        }

        const { data: linkRows } = await db
          .from('mega_bundle_links')
          .select('*')
          .eq('bundle_id', id)
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: true });

        return jsonResponse({
          bundle: normalizeMegaBundleAdmin(
            updatedRow as Record<string, unknown> & { id: string },
            (linkRows || []) as Array<Record<string, unknown>>,
          ),
        });
      }

      const validation = validateMegaBundleInput(body);
      if (!validation.valid || !validation.sanitized) {
        return jsonResponse(
          {
            error: validation.errors[0] || 'Invalid Mega Bundle details.',
            errors: validation.errors,
          },
          400,
        );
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
        return jsonResponse({ error: bundleErr?.message || 'Unable to update Mega Bundle.' }, 400);
      }

      const { error: delErr } = await db.from('mega_bundle_links').delete().eq('bundle_id', id);
      if (delErr) {
        return jsonResponse({ error: delErr.message || 'Unable to update bundle links.' }, 400);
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
        return jsonResponse({ error: insErr.message || 'Unable to save reordered links.' }, 400);
      }

      return jsonResponse({
        bundle: normalizeMegaBundleAdmin(
          updatedBundle as Record<string, unknown> & { id: string },
          insertedLinks || [],
        ),
      });
    }

    if (pathname.startsWith('/api/admin/mega-bundles/') && method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/admin/mega-bundles/'.length)).trim();
      if (!id) {
        return jsonResponse({ error: 'Mega Bundle ID is required.' }, 400);
      }
      const { error } = await db.from('mega_bundles').delete().eq('id', id);
      if (error) {
        if (isMissingMegaBundleSchemaError(error)) {
          return jsonResponse(
            {
              error: 'Run supabase/migrations/20261208_mega_bundles.sql first.',
              migrationRequired: true,
            },
            503,
          );
        }
        return jsonResponse({ error: error.message }, 400);
      }
      return jsonResponse({ ok: true, id });
    }

    if (pathname === '/api/admin/products' && method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const name = String(body.name || '').trim();
      if (!name) {
        return jsonResponse({ error: 'Product name is required.' }, 400);
      }

      const rawDemoInput = typeof body.youtube_demo_url === 'string' ? body.youtube_demo_url : '';
      const parsedDemo = parseYouTubeUrl(rawDemoInput);
      if (rawDemoInput.trim() && parsedDemo.status === 'invalid') {
        return jsonResponse(
          { error: parsedDemo.error || 'Please enter a valid YouTube video URL.' },
          400,
        );
      }
      const cleanDemoUrl = parsedDemo.canonicalUrl || '';

      const deliveryLinksCheck = sanitizeOptionalProductDeliveryLinks(body.delivery_links);
      if (!deliveryLinksCheck.valid) {
        return jsonResponse({ error: deliveryLinksCheck.error || 'Invalid delivery links.' }, 400);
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
        return jsonResponse({ error: result.error?.message || 'Unable to create product.' }, 400);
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

      return jsonResponse({ product: finalProduct, warning }, 201);
    }

    if (pathname.startsWith('/api/admin/products/') && method === 'PATCH') {
      const id = decodeURIComponent(pathname.slice('/api/admin/products/'.length)).trim();
      if (!id) {
        return jsonResponse({ error: 'Product id is required.' }, 400);
      }
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

      const hasDemoField = 'youtube_demo_url' in body;
      let cleanDemoUrl = '';
      if (hasDemoField) {
        const rawDemoInput = typeof body.youtube_demo_url === 'string' ? body.youtube_demo_url : '';
        const parsedDemo = parseYouTubeUrl(rawDemoInput);
        if (rawDemoInput.trim() && parsedDemo.status === 'invalid') {
          return jsonResponse(
            { error: parsedDemo.error || 'Please enter a valid YouTube video URL.' },
            400,
          );
        }
        cleanDemoUrl = parsedDemo.canonicalUrl || '';
      }

      const hasDeliveryLinks = 'delivery_links' in body;
      let sanitizedDeliveryLinks: DeliveryLinkItem[] = [];
      if (hasDeliveryLinks) {
        const deliveryLinksCheck = sanitizeOptionalProductDeliveryLinks(body.delivery_links);
        if (!deliveryLinksCheck.valid) {
          return jsonResponse({ error: deliveryLinksCheck.error || 'Invalid delivery links.' }, 400);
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
          warning = 'Updated core fields. Run the SQL migration to enable extended catalog columns.';
        }
      }

      if (result.error || !result.data) {
        return jsonResponse({ error: result.error?.message || 'Unable to update product.' }, 400);
      }

      if (hasDemoField) {
        if (savedDemoColumn) {
          await syncDemoFallbackEntry(db, id, '', true);
        } else {
          const fbSync = await syncDemoFallbackEntry(db, id, cleanDemoUrl, false);
          if (!fbSync.ok) {
            return jsonResponse(
              { error: fbSync.error || 'Could not update YouTube demo URL.' },
              400,
            );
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

      return jsonResponse({
        product: { ...(result.data as Record<string, unknown>), youtube_demo_url: resolvedDemo },
        warning,
      });
    }

    if (pathname.startsWith('/api/admin/products/') && method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/admin/products/'.length)).trim();
      if (!id) {
        return jsonResponse({ error: 'Product id is required.' }, 400);
      }
      const { error } = await db.from('music_packs').delete().eq('id', id);
      if (error) {
        return jsonResponse({ error: error.message }, 400);
      }
      await syncDemoFallbackEntry(db, id, '', true);
      return jsonResponse({ ok: true });
    }

    if (pathname === '/api/admin/products' && method === 'DELETE') {
      const { confirm } = (await request.json().catch(() => ({}))) as { confirm?: string };
      if (confirm !== 'DELETE ALL') {
        return jsonResponse(
          { error: 'Explicit confirmation phrase "DELETE ALL" is required.' },
          400,
        );
      }
      const { error } = await db.from('music_packs').delete().not('id', 'is', null);
      if (error) {
        return jsonResponse({ error: error.message }, 400);
      }
      await clearAllDemoFallbacks(db);
      return jsonResponse({ ok: true });
    }

    if (pathname === '/api/admin/storage' && method === 'DELETE') {
      const { bucket, objectPath } = (await request.json().catch(() => ({}))) as {
        bucket?: string;
        objectPath?: string;
      };
      if (!bucket || !objectPath) {
        return jsonResponse({ error: 'bucket and objectPath are required.' }, 400);
      }
      if (![PRIMARY_ASSET_BUCKET, FALLBACK_ASSET_BUCKET, PRIVATE_DOWNLOAD_BUCKET].includes(bucket)) {
        return jsonResponse({ error: 'Invalid storage bucket.' }, 400);
      }
      const { error } = await db.storage.from(bucket).remove([objectPath]);
      if (error) {
        return jsonResponse({ error: error.message }, 400);
      }
      return jsonResponse({ ok: true });
    }

    if (pathname === '/api/admin/settings' && method === 'PUT') {
      const entries = ((await request.json().catch(() => ({}))) as {
        settings?: Array<{ key: string; value: unknown }>;
      }).settings;
      if (!Array.isArray(entries) || entries.length === 0) {
        return jsonResponse({ error: 'settings array is required.' }, 400);
      }
      const allowedKeys = new Set([
        'whatsapp',
        'accent',
        'preview_link',
        'preview_enabled',
        'private_notes',
        'default_sort_mode',
      ]);
      for (const entry of entries) {
        if (!allowedKeys.has(entry.key)) {
          return jsonResponse({ error: `Disallowed setting key: ${entry.key}` }, 400);
        }
        if (entry.key === 'default_sort_mode') {
          if (
            typeof entry.value !== 'string' ||
            !VALID_SORT_MODES.includes(entry.value as (typeof VALID_SORT_MODES)[number])
          ) {
            return jsonResponse({ error: `Invalid default_sort_mode: ${String(entry.value)}` }, 400);
          }
        }
        const { error } = await db
          .from('store_settings')
          .upsert(
            { key: entry.key, value: entry.value, updated_at: new Date().toISOString() },
            { onConflict: 'key' },
          );
        if (error) {
          return jsonResponse({ error: error.message }, 400);
        }
      }
      return jsonResponse({ ok: true });
    }

    if (pathname === '/api/admin/analytics/summary' && method === 'GET') {
      const range = normalizeAnalyticsRange(url.searchParams.get('range'));
      const itemId = String(url.searchParams.get('itemId') || '').trim();
      const category = String(url.searchParams.get('category') || '').trim();
      const eventType = String(url.searchParams.get('eventType') || '').trim();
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

      return jsonResponse(summary, 200, { 'X-Robots-Tag': 'noindex, nofollow' });
    }

    if (pathname === '/api/admin/analytics/activity' && method === 'GET') {
      const range = normalizeAnalyticsRange(url.searchParams.get('range'));
      const pageRaw = Number(url.searchParams.get('page') || 1);
      const pageSizeRaw = Number(url.searchParams.get('pageSize') || 25);
      const page = Number.isFinite(pageRaw) ? Math.max(1, Math.floor(pageRaw)) : 1;
      const pageSize = Number.isFinite(pageSizeRaw)
        ? Math.min(50, Math.max(1, Math.floor(pageSizeRaw)))
        : 25;
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      const itemId = String(url.searchParams.get('itemId') || '').trim();
      const category = String(url.searchParams.get('category') || '').trim();
      const eventType = String(url.searchParams.get('eventType') || '').trim();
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
      if (error) {
        if (isMissingAnalyticsSchemaError(error)) {
          return jsonResponse(
            buildActivityFeedResponse({
              events: [],
              total: 0,
              page,
              pageSize,
              migrationRequired: true,
            }),
            200,
            { 'X-Robots-Tag': 'noindex, nofollow' },
          );
        }
        return jsonResponse({ error: error.message }, 400, { 'X-Robots-Tag': 'noindex, nofollow' });
      }

      return jsonResponse(
        buildActivityFeedResponse({
          events: (data || []) as Array<Record<string, unknown>>,
          total: typeof count === 'number' ? count : (data || []).length,
          page,
          pageSize,
          migrationRequired: false,
        }),
        200,
        { 'X-Robots-Tag': 'noindex, nofollow' },
      );
    }

    if (pathname === '/api/admin/system-status' && method === 'GET') {
      return jsonResponse({
        deliveryMode: 'on_site_download',
        serviceRoleConfigured: Boolean(runtime.serviceRoleKey),
        jjumaWebhookSecretConfigured: Boolean(runtime.jjumaWebhookSecret),
        supabaseUrlConfigured: Boolean(runtime.supabaseUrl),
        emailServiceConfigured: Boolean(
          runtime.resendApiKey && isValidSenderAddress(runtime.emailFrom),
        ),
        emailProvider: 'resend',
      });
    }

    if (pathname === '/api/admin/orders' && method === 'GET') {
      const [ordersRes, eventsRes] = await Promise.all([
        db.from('payment_orders').select('*').order('created_at', { ascending: false }).limit(100),
        db.from('payment_events').select('*').order('created_at', { ascending: false }).limit(50),
      ]);

      return jsonResponse({
        orders: ordersRes.data || [],
        events: eventsRes.error ? [] : eventsRes.data || [],
      });
    }

    const orderEmailMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/email$/);
    if (orderEmailMatch && method === 'POST') {
      const orderId = decodeURIComponent(orderEmailMatch[1] || '').trim();
      if (!orderId) {
        return jsonResponse({ error: 'Order ID is required.' }, 400);
      }

      const { data: order, error: orderErr } = await db
        .from('payment_orders')
        .select('*')
        .eq('id', orderId)
        .single();

      if (orderErr || !order) {
        return jsonResponse({ error: 'Order not found.' }, 404);
      }

      const authoritativeRecipient = normalizeCustomerEmail(
        typeof order.customer_email === 'string' ? order.customer_email : '',
      );
      const body = (await request.json().catch(() => ({}))) as {
        recipient?: unknown;
        subject?: unknown;
        message?: unknown;
      };

      if (
        typeof body.recipient === 'string' &&
        body.recipient.trim() &&
        normalizeCustomerEmail(body.recipient) !== authoritativeRecipient
      ) {
        return jsonResponse(
          { error: 'Recipient address must match the customer email stored on this order.' },
          400,
        );
      }

      const validation = validateOrderEmailPayload({
        recipient: authoritativeRecipient,
        subject: body.subject,
        message: body.message,
      });
      if (!validation.valid || !validation.recipient || !validation.subject || !validation.message) {
        return jsonResponse({ error: validation.error || 'Invalid email fields.' }, 400);
      }

      const sendResult = await sendEmailViaResend({
        apiKey: runtime.resendApiKey,
        from: runtime.emailFrom,
        replyTo: runtime.emailReplyTo || adminCtx.email || 'djspencerug@gmail.com',
        to: validation.recipient,
        subject: validation.subject,
        text: validation.message,
      });

      const orderReference = String(order.order_reference || order.id).slice(0, 64);

      if (sendResult.configured) {
        const eventClient = runtime.adminSupabase || db;
        await eventClient
          .from('payment_events')
          .insert({
            order_id: order.id,
            jjuma_transaction_id: order.jjuma_transaction_id
              ? String(order.jjuma_transaction_id)
              : null,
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
        return jsonResponse(
          {
            error: sendResult.error || 'Unable to send email.',
            emailServiceConfigured: sendResult.configured,
          },
          sendResult.statusCode,
        );
      }

      return jsonResponse({
        ok: true,
        orderId: order.id,
        orderReference,
        recipient: validation.recipient,
        subject: validation.subject,
        messageId: sendResult.messageId,
        sentAt: new Date().toISOString(),
      });
    }

    if (pathname === '/api/admin/retry-delivery' && method === 'POST') {
      const { orderId } = (await request.json().catch(() => ({}))) as { orderId?: string };
      if (!orderId) {
        return jsonResponse({ error: 'orderId is required.' }, 400);
      }
      if (!runtime.adminSupabase) {
        return jsonResponse(
          {
            error:
              'SUPABASE_SERVICE_ROLE_KEY is required on the server to generate signed download links.',
          },
          503,
        );
      }

      const { data: order, error: orderErr } = await runtime.adminSupabase
        .from('payment_orders')
        .select('*')
        .eq('id', orderId)
        .single();

      if (orderErr || !order) {
        return jsonResponse({ error: 'Order not found.' }, 404);
      }

      if (!isConfirmedPaidStatus(order.status)) {
        return jsonResponse(
          { error: 'Only verified paid orders can generate download links.' },
          400,
        );
      }

      let downloadUrl: string | null = null;
      if (order.bundle_id || String(order.item_type || '').trim() === 'mega_bundle') {
        const { data: linkRows } = await runtime.adminSupabase
          .from('mega_bundle_links')
          .select('drive_url')
          .eq('bundle_id', order.bundle_id)
          .order('sort_order', { ascending: true })
          .limit(1);
        const firstUrl = linkRows?.[0]
          ? sanitizeDeliveryUrl(String((linkRows[0] as Record<string, unknown>).drive_url || ''))
          : '';
        downloadUrl = firstUrl || null;
      } else if (order.pack_id) {
        const { data: pack } = await runtime.adminSupabase
          .from('music_packs')
          .select('*')
          .eq('id', order.pack_id)
          .single();
        if (pack) {
          const target = await resolveDownloadTargetForProduct(runtime, pack);
          downloadUrl = target?.url || null;
        }
      }

      if (!downloadUrl) {
        return jsonResponse(
          { error: 'No downloadable file or delivery link is attached to this product yet.' },
          404,
        );
      }

      await upsertPurchaseEntitlement(runtime.adminSupabase, order);

      await runtime.adminSupabase
        .from('payment_orders')
        .update({
          delivery_status: 'unlocked_on_site',
          updated_at: new Date().toISOString(),
        })
        .eq('id', order.id);

      return jsonResponse({
        success: true,
        downloadUrl,
        message: 'Verified purchase entitlement and refreshed download link for this paid order.',
      });
    }

    if (pathname === '/api/admin/webhook-diagnostics' && method === 'GET') {
      const hostname = `${SUPABASE_PROJECT_REF}.supabase.co`;
      let resolvedIps: string[] = [];
      let dnsResolved = false;

      try {
        const dnsRes = await fetch(
          `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=A`,
          { headers: { Accept: 'application/dns-json' } },
        );
        if (dnsRes.ok) {
          const dnsJson = (await dnsRes.json()) as {
            Answer?: Array<{ type?: number; data?: string }>;
          };
          resolvedIps = (dnsJson.Answer || [])
            .filter((a) => a.type === 1 && typeof a.data === 'string')
            .map((a) => a.data as string);
          dnsResolved = resolvedIps.length > 0;
        }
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

      return jsonResponse({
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
    }

    return jsonResponse({ error: 'Admin endpoint not found.' }, 404);
  }

  return jsonResponse({ error: 'API endpoint not found.' }, 404);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const isAdminPath = pathname === '/admin' || pathname === '/admin.html';

    if (isSensitiveDotfilePath(pathname)) {
      return new Response('Not Found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    if (pathname.startsWith('/api/')) {
      return handleApi(request, env);
    }

    if (pathname === '/robots.txt') {
      const base = (env.APP_URL || url.origin).replace(/\/+$/, '');
      return new Response(
        `User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${base}/sitemap.xml\n`,
        {
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        },
      );
    }

    if (pathname === '/sitemap.xml') {
      const base = (env.APP_URL || url.origin).replace(/\/+$/, '');
      const routes = ['/', '/dj-drops', '/music-library', '/dj-software', '/support'];
      const urls = routes
        .map(
          (r) =>
            `  <url>\n    <loc>${base}${r}</loc>\n    <changefreq>weekly</changefreq>\n  </url>`,
        )
        .join('\n');
      return new Response(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`,
        {
          headers: { 'Content-Type': 'application/xml; charset=utf-8' },
        },
      );
    }

    if (!env.ASSETS) {
      return new Response('Static assets binding (ASSETS) is not configured.', { status: 500 });
    }

    let assetRes = await env.ASSETS.fetch(request);
    if (
      assetRes.status === 404 &&
      (request.method === 'GET' || request.method === 'HEAD') &&
      !pathname.startsWith('/assets/') &&
      !pathname.startsWith('/src/')
    ) {
      const indexUrl = new URL('/index.html', url.origin);
      assetRes = await env.ASSETS.fetch(
        new Request(indexUrl.toString(), {
          method: request.method,
          headers: request.headers,
        }),
      );
    }

    if (isAdminPath) {
      return applyAdminHeaders(assetRes);
    }

    return assetRes;
  },
};
