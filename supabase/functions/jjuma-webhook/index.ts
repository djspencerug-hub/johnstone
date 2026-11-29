// Supabase Edge Function: jjuma-webhook
// Deploy to project uohlrkrrykqzzudsejmd:
//   supabase functions deploy jjuma-webhook --no-verify-jwt
// Configure webhook URL in JJuma dashboard as:
//   https://uohlrkrrykqzzudsejmd.supabase.co/functions/v1/jjuma-webhook

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const JJUMA_WEBHOOK_SECRET = Deno.env.get('JJUMA_WEBHOOK_SECRET') ?? '';
const MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function parseTimestampMs(rawTs: string): number | null {
  const num = Number(rawTs);
  if (!Number.isFinite(num) || num <= 0) return null;
  // Support both Unix seconds (10 digits) and milliseconds (13 digits)
  return num < 1e12 ? num * 1000 : num;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200 });
  }

  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  // Read raw body exactly once
  const rawBody = await req.text();
  const timestampHeader = req.headers.get('x-jjuma-timestamp') || '';
  const signatureHeader = (req.headers.get('x-jjuma-signature') || '').replace(/^sha256=/i, '').toLowerCase();
  const deliveryId = req.headers.get('x-jjuma-delivery-id') || null;

  if (!rawBody || !timestampHeader || !signatureHeader) {
    return Response.json({ error: 'Missing signature, timestamp, or body' }, { status: 401 });
  }

  if (!JJUMA_WEBHOOK_SECRET) {
    return Response.json({ error: 'Webhook signing secret not configured' }, { status: 500 });
  }

  // Validate timestamp independently
  const tsMs = parseTimestampMs(timestampHeader);
  const ageMs = tsMs ? Math.abs(Date.now() - tsMs) : Infinity;
  if (!tsMs || ageMs > MAX_AGE_MS) {
    console.warn('jjuma-webhook timestamp rejected', { ageMs });
    return Response.json({ error: 'Webhook timestamp invalid or outside allowed window', ageMs }, { status: 401 });
  }

  // Verify HMAC-SHA256 over `${timestamp}.${rawBody}`
  const expectedSig = await computeHmacHex(JJUMA_WEBHOOK_SECRET, `${timestampHeader}.${rawBody}`);
  if (!timingSafeEqualHex(expectedSig, signatureHeader)) {
    console.warn('jjuma-webhook signature mismatch');
    return Response.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  const payload = JSON.parse(rawBody);
  const eventType = String(payload.event || payload.type || '');
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  if (eventType === 'webhook.test') {
    await supabase.from('payment_events').insert({
      delivery_id: deliveryId,
      event_type: eventType,
      processing_status: 'verified_test',
      diagnostic_info: 'Test webhook verified successfully.',
    });
    return Response.json({ ok: true, event: 'webhook.test' });
  }

  const txId = String(payload.data?.transaction_id || payload.transaction_id || '');
  const orderRef = String(payload.data?.order_reference || payload.order_reference || '');
  const amount = Number(payload.data?.amount ?? payload.amount ?? 0);
  const currency = String(payload.data?.currency || payload.currency || 'UGX').toUpperCase();

  // Idempotency check
  if (deliveryId) {
    const { data: existingEvent } = await supabase
      .from('payment_events')
      .select('id')
      .eq('delivery_id', deliveryId)
      .maybeSingle();
    if (existingEvent) {
      return Response.json({ ok: true, idempotent: true });
    }
  }

  // Find matching order
  const { data: order } = await supabase
    .from('payment_orders')
    .select('*')
    .or(`order_reference.eq.${orderRef},jjuma_transaction_id.eq.${txId}`)
    .maybeSingle();

  if (!order) {
    await supabase.from('payment_events').insert({
      delivery_id: deliveryId,
      jjuma_transaction_id: txId || null,
      event_type: eventType,
      processing_status: 'order_not_found',
      diagnostic_info: `No order found for ref=${orderRef} tx=${txId}`,
    });
    return Response.json({ error: 'Order not found' }, { status: 404 });
  }

  let nextStatus = order.status;
  if (eventType === 'payment.completed' || eventType === 'payment.successful') {
    if (Number(order.amount) !== amount || String(order.currency).toUpperCase() !== currency) {
      await supabase.from('payment_events').insert({
        delivery_id: deliveryId,
        order_id: order.id,
        jjuma_transaction_id: txId || null,
        event_type: eventType,
        processing_status: 'amount_mismatch',
        diagnostic_info: `Expected ${order.currency} ${order.amount}, got ${currency} ${amount}`,
      });
      return Response.json({ error: 'Amount or currency mismatch' }, { status: 400 });
    }
    nextStatus = 'paid';
  } else if (eventType === 'payment.failed') {
    if (order.status !== 'paid') nextStatus = 'failed';
  } else if (eventType === 'payment.cancelled') {
    if (order.status !== 'paid') nextStatus = 'cancelled';
  }

  const transitionedToPaid = nextStatus === 'paid' && order.status !== 'paid';

  await supabase
    .from('payment_orders')
    .update({
      status: nextStatus,
      jjuma_transaction_id: txId || order.jjuma_transaction_id,
      ...(transitionedToPaid && (!order.delivery_status || order.delivery_status === 'pending')
        ? { delivery_status: 'unlocked_on_site' }
        : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', order.id);

  await supabase.from('payment_events').insert({
    delivery_id: deliveryId,
    order_id: order.id,
    jjuma_transaction_id: txId || null,
    event_type: eventType,
    processing_status: `processed_${nextStatus}`,
    diagnostic_info: `Order ${order.id} updated to ${nextStatus}`,
  });

  return Response.json({ ok: true, status: nextStatus });
});
