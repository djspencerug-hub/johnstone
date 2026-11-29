// Supabase Edge Function: bright-service
// Authoritative checkout session creator for One Music Store.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const JJUMA_PUBLIC_KEY = Deno.env.get('JJUMA_PUBLIC_KEY') ?? '';

const ALLOWED_ORIGINS = new Set([
  'https://onespencer.com.de',
  'https://www.onespencer.com.de',
]);

function corsHeaders(origin: string | null) {
  const allowed = origin && ALLOWED_ORIGINS.has(origin) ? origin : 'https://onespencer.com.de';
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const headers = corsHeaders(origin);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers });
  }

  try {
    const { pack_id, customer_name, customer_email, customer_phone } = await req.json();
    if (!pack_id || !customer_email || !customer_name) {
      return Response.json({ success: false, error: 'Missing required fields' }, { status: 400, headers });
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: pack, error: packErr } = await supabase
      .from('music_packs')
      .select('*')
      .eq('id', pack_id)
      .eq('published', true)
      .single();

    if (packErr || !pack) {
      return Response.json({ success: false, error: 'Product not found' }, { status: 404, headers });
    }

    const numericAmount = Math.round(Number(String(pack.price || '').replace(/[^0-9.]/g, '')));
    if (!numericAmount || numericAmount <= 0) {
      return Response.json({ success: false, error: 'Invalid authoritative product price' }, { status: 400, headers });
    }

    const generatedRef = `OMS-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const normalizedEmail = String(customer_email).trim().toLowerCase();
    let finalOrderRef = generatedRef;

    const fullInsert = await supabase
      .from('payment_orders')
      .insert({
        order_reference: generatedRef,
        pack_id: pack.id,
        product_name: pack.name,
        customer_name: String(customer_name).trim(),
        customer_email: normalizedEmail,
        customer_phone: String(customer_phone || '').trim(),
        amount: numericAmount,
        currency: 'UGX',
        status: 'pending',
        delivery_status: 'pending',
      })
      .select('id, order_reference')
      .maybeSingle();

    if (fullInsert.error && /order_reference|delivery_status|column/i.test(fullInsert.error.message)) {
      const coreInsert = await supabase
        .from('payment_orders')
        .insert({
          pack_id: pack.id,
          product_name: pack.name,
          customer_name: String(customer_name).trim(),
          customer_email: normalizedEmail,
          customer_phone: String(customer_phone || '').trim(),
          amount: numericAmount,
          currency: 'UGX',
          status: 'pending',
        })
        .select('id')
        .maybeSingle();
      if (coreInsert.data?.id) {
        finalOrderRef = String(coreInsert.data.id);
      }
    } else if (fullInsert.data) {
      finalOrderRef = String(fullInsert.data.order_reference || fullInsert.data.id || generatedRef);
    }

    if (pack.order_link) {
      return Response.json(
        {
          success: true,
          payment_url: pack.order_link,
          order_reference: finalOrderRef,
          public_key_configured: Boolean(JJUMA_PUBLIC_KEY),
        },
        { headers },
      );
    }

    return Response.json(
      { success: false, error: 'No JJuma checkout link or API endpoint configured for this pack.' },
      { status: 400, headers },
    );
  } catch (err) {
    return Response.json(
      { success: false, error: err instanceof Error ? err.message : 'Checkout error' },
      { status: 500, headers },
    );
  }
});
