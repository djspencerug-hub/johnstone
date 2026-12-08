// Supabase Edge Function: jjuma-webhook
// Deploy to project uohlrkrrykqzzudsejmd:
//   supabase functions deploy jjuma-webhook --no-verify-jwt
// Configure webhook URL in JJuma dashboard as:
//   https://uohlrkrrykqzzudsejmd.supabase.co/functions/v1/jjuma-webhook

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const JJUMA_WEBHOOK_SECRET = Deno.env.get('JJUMA_WEBHOOK_SECRET') ?? '';
const WHATSAPP_ACCESS_TOKEN = (Deno.env.get('WHATSAPP_ACCESS_TOKEN') ?? '').trim();
const WHATSAPP_PHONE_NUMBER_ID = (Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') ?? '').trim();
const WHATSAPP_NOTIFY_TO = (Deno.env.get('WHATSAPP_NOTIFY_TO') ?? '').trim();
const WHATSAPP_WEBHOOK_URL = (Deno.env.get('WHATSAPP_WEBHOOK_URL') ?? '').trim();
const MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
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
  return num < 1e12 ? num * 1000 : num;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200 });
  }

  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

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

  const tsMs = parseTimestampMs(timestampHeader);
  const ageMs = tsMs ? Math.abs(Date.now() - tsMs) : Infinity;
  if (!tsMs || ageMs > MAX_AGE_MS) {
    console.warn('jjuma-webhook timestamp rejected', { ageMs });
    return Response.json({ error: 'Webhook timestamp invalid or outside allowed window', ageMs }, { status: 401 });
  }

  const expectedSig = await computeHmacHex(JJUMA_WEBHOOK_SECRET, `${timestampHeader}.${rawBody}`);
  if (!timingSafeEqualHex(expectedSig, signatureHeader)) {
    console.warn('jjuma-webhook signature mismatch');
    return Response.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  const payload = JSON.parse(rawBody);
  const eventType = String(payload.event || payload.type || '').trim().toLowerCase();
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
    const { data: existingEvent } = await supabase
      .from('payment_events')
      .select('id')
      .eq('delivery_id', deliveryId)
      .maybeSingle();
    if (existingEvent) {
      return Response.json({ ok: true, idempotent: true });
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
    return Response.json({ ok: true, ignored: true, event: eventType });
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
    const { data: foundByRef } = await supabase
      .from('payment_orders')
      .select('*')
      .or(orFilters.join(','))
      .limit(1);
    if (foundByRef && foundByRef.length > 0) {
      order = foundByRef[0] as Record<string, unknown>;
    }
  }

  if (!order && webhookEmail && amount > 0) {
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: candidates } = await supabase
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
    await supabase.from('payment_events').insert({
      delivery_id: deliveryId,
      jjuma_transaction_id: txId || null,
      event_type: eventType || 'unknown',
      processing_status: 'order_not_found',
      diagnostic_info: `No order found for ref=${orderRef} tx=${txId} email=${webhookEmail}`,
    });
    return Response.json({ error: 'Order not found' }, { status: 404 });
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
      await supabase.from('payment_events').insert({
        delivery_id: deliveryId,
        order_id: order.id,
        jjuma_transaction_id: txId || null,
        event_type: eventType || 'payment.completed',
        processing_status: 'amount_mismatch',
        diagnostic_info: `Expected ${order.currency} ${order.amount}, got ${currency} ${amount}`,
      });
      return Response.json({ error: 'Amount or currency mismatch' }, { status: 400 });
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
  }

  const transitionedToPaid = nextStatus === 'paid' && !isConfirmedPaidStatus(order.status);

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
    event_type: eventType || 'payment.completed',
    processing_status: `processed_${nextStatus}`,
    diagnostic_info: `Order ${order.id} updated to ${nextStatus}`,
  });

  if (nextStatus === 'paid') {
    try {
      const itemType =
        String(order.item_type || '').trim() === 'mega_bundle' || Boolean(order.bundle_id)
          ? 'mega_bundle'
          : 'product';
      const entitlementRes = await supabase
        .from('purchase_entitlements')
        .upsert(
          {
            order_id: order.id,
            item_type: itemType,
            pack_id: itemType === 'product' ? order.pack_id || null : null,
            bundle_id: itemType === 'mega_bundle' ? order.bundle_id || null : null,
            customer_email: String(order.customer_email || webhookEmail || '').trim() || 'customer@onespencer.com.de',
            granted_at: new Date().toISOString(),
          },
          { onConflict: 'order_id' },
        );
      if (entitlementRes.error && !/purchase_entitlements|PGRST205|42P01/i.test(entitlementRes.error.message || '')) {
        console.warn('jjuma-webhook purchase_entitlements upsert warning:', entitlementRes.error.message);
      }
      await supabase
        .from('analytics_events')
        .upsert(
          {
            event_id: `payment_confirmed:${order.id}`,
            session_id: `order_${String(order.id).slice(0, 36)}`,
            visitor_id: `cust_${String(order.id).slice(0, 36)}`,
            event_type: 'payment_confirmed',
            item_type: itemType,
            item_id: itemType === 'mega_bundle' ? order.bundle_id || null : order.pack_id || null,
            item_name: String(order.product_name || order.pack_name || (itemType === 'mega_bundle' ? 'Custom Mega Bundle' : 'Digital Product')),
            category: itemType === 'mega_bundle' ? 'Mega Bundle' : null,
            page_path: '/checkout',
            amount: Number.isFinite(Number(order.amount || amount)) ? Number(order.amount || amount) : null,
            currency: String(order.currency || currency || 'UGX').trim().toUpperCase().slice(0, 10),
            metadata: {
              order_reference: order.order_reference ? String(order.order_reference) : undefined,
            },
            created_at: new Date().toISOString(),
          },
          { onConflict: 'event_id', ignoreDuplicates: true },
        );
    } catch {
      // keep webhook resilient if migration has not run yet
    }
  }

  if (nextStatus === 'paid' && (WHATSAPP_ACCESS_TOKEN && WHATSAPP_PHONE_NUMBER_ID || WHATSAPP_WEBHOOK_URL.startsWith('https://'))) {
    try {
      const { data: alreadyNotified } = await supabase
        .from('payment_events')
        .select('id')
        .eq('order_id', order.id)
        .eq('event_type', 'whatsapp.notified')
        .limit(1);
      if (!alreadyNotified || alreadyNotified.length === 0) {
        let recipient = WHATSAPP_NOTIFY_TO.replace(/[^0-9]/g, '');
        if (!recipient) {
          const { data: waRow } = await supabase
            .from('store_settings')
            .select('value')
            .eq('key', 'whatsapp')
            .maybeSingle();
          recipient = String(waRow?.value || '256760831353').replace(/[^0-9]/g, '');
        }
        const ref = String(order.order_reference || txId || order.id);
        const orderTitle = String(order.product_name || order.pack_name || 'Digital Pack');
        const msg = [
          '*One Music Store — Payment Confirmed*',
          `Order Ref: ${ref}`,
          `Product: ${orderTitle}`,
          `Amount: ${currency} ${Number(order.amount || amount).toLocaleString('en-US')}`,
          `Customer: ${String(order.customer_name || 'Customer')}`,
          order.customer_email ? `Email: ${String(order.customer_email)}` : '',
          order.customer_phone ? `Phone: ${String(order.customer_phone)}` : '',
          'Status: PAID',
        ]
          .filter(Boolean)
          .join('\n');

        let delivered = false;
        if (WHATSAPP_ACCESS_TOKEN && WHATSAPP_PHONE_NUMBER_ID) {
          const r = await fetch(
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
                text: { preview_url: false, body: msg },
              }),
            },
          );
          delivered = r.ok;
        } else if (WHATSAPP_WEBHOOK_URL.startsWith('https://')) {
          const r = await fetch(WHATSAPP_WEBHOOK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              event: 'payment.whatsapp_notify',
              to: recipient,
              message: msg,
              order: {
                order_reference: ref,
                product_name: order.product_name || 'Digital Pack',
                amount: order.amount || amount,
                currency,
                customer_name: order.customer_name || '',
                customer_email: order.customer_email || '',
                customer_phone: order.customer_phone || '',
                status: 'paid',
              },
            }),
          });
          delivered = r.ok;
        }

        await supabase.from('payment_events').insert({
          order_id: order.id,
          jjuma_transaction_id: txId || null,
          event_type: delivered ? 'whatsapp.notified' : 'whatsapp.failed',
          processing_status: delivered ? 'sent' : 'failed',
          diagnostic_info: `WhatsApp -> ${recipient}`,
        });
      }
    } catch {
      // do not fail webhook acknowledgement on WhatsApp transport errors
    }
  }

  return Response.json({ ok: true, status: nextStatus });
});
