import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set([
  "https://onespencer.com.de",
  "https://www.onespencer.com.de",
]);

function buildCorsHeaders(origin: string | null) {
  const allowedOrigin =
    origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://onespencer.com.de";
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

const ZERO_DECIMAL_CURRENCIES = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "JPY",
  "KMF",
  "KRW",
  "MGA",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);

const SYMBOL_TO_CURRENCY: Array<[RegExp, string]> = [
  [/\bUGX\b|USh/i, "UGX"],
  [/\bKES\b|KSh/i, "KES"],
  [/\bTZS\b|TSh/i, "TZS"],
  [/\bRWF\b|FRw/i, "RWF"],
  [/\bGHS\b|GH₵/i, "GHS"],
  [/\bNGN\b|₦/i, "NGN"],
  [/\bZAR\b/i, "ZAR"],
  [/\bUSD\b|\$|US\$/i, "USD"],
  [/\bEUR\b|€/i, "EUR"],
  [/\bGBP\b|£/i, "GBP"],
];

function roundForCurrency(value: number, currency: string): number {
  if (ZERO_DECIMAL_CURRENCIES.has(currency)) {
    return Math.round(value);
  }
  return Math.round(value * 100) / 100;
}

function normalizeCurrencyCode(raw?: unknown): string | null {
  const clean = String(raw ?? "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(clean) ? clean : null;
}

function parseStoredPrice(
  rawValue?: unknown,
  fallbackCurrency = "UGX",
): { amount: number; currency: string } | null {
  const raw = String(rawValue ?? "").trim();
  if (!raw) return null;

  let detectedCurrency: string | null = null;
  for (const [pattern, code] of SYMBOL_TO_CURRENCY) {
    if (pattern.test(raw)) {
      detectedCurrency = code;
      break;
    }
  }

  if (!detectedCurrency) {
    const isoMatch = raw.match(/\b([A-Z]{3})\b/);
    if (isoMatch?.[1]) {
      detectedCurrency = isoMatch[1];
    }
  }

  const currency = detectedCurrency || fallbackCurrency;
  const cleanedNumeric = raw.replace(/,/g, "").replace(/[^\d.]/g, "");
  const numericAmount = cleanedNumeric ? Number(cleanedNumeric) : NaN;

  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return null;
  }

  const amount = roundForCurrency(numericAmount, currency);
  if (!Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  return { amount, currency };
}

async function convertAmountServerSide(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
): Promise<number | null> {
  if (fromCurrency === toCurrency) {
    return roundForCurrency(amount, toCurrency);
  }

  try {
    const res = await fetch(
      `https://open.er-api.com/v6/latest/${encodeURIComponent(fromCurrency)}`,
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(3500),
      },
    );
    if (!res.ok) return null;

    const json = (await res.json().catch(() => ({}))) as {
      result?: string;
      rates?: Record<string, number>;
    };
    const rate = json?.rates?.[toCurrency];
    if (!Number.isFinite(rate) || !rate || rate <= 0) {
      return null;
    }

    const converted = roundForCurrency(amount * rate, toCurrency);
    return Number.isFinite(converted) && converted > 0 ? converted : null;
  } catch {
    return null;
  }
}

async function safeParseJson(res: Response): Promise<Record<string, any> | null> {
  const raw = await res.text().catch(() => "");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, any>;
  } catch {
    return { rawMessage: raw.slice(0, 300) };
  }
}

function sanitizeReturnUrl(raw?: unknown): string {
  const fallback = "https://onespencer.com.de/";
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    const u = new URL(raw.trim());
    if (
      u.protocol === "https:" &&
      (u.hostname === "onespencer.com.de" || u.hostname === "www.onespencer.com.de")
    ) {
      return u.toString();
    }
  } catch {
    // keep fallback
  }
  return fallback;
}

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req.headers.get("origin"));

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const respond = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    });

  if (req.method !== "POST") {
    return respond({ error: "POST required" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const jjumaKey = Deno.env.get("JJUMA_PUBLIC_KEY");

    if (!supabaseUrl || !serviceKey || !jjumaKey) {
      return respond({ error: "Required server secrets are missing." }, 500);
    }

    const db = createClient(supabaseUrl, serviceKey);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return respond({ error: "Invalid JSON request body." }, 400);
    }

    const {
      pack_id,
      bundle_id,
      item_type: rawItemType,
      customer_name,
      customer_email,
      customer_phone,
      currency: rawRequestedCurrency,
      payment_method,
      return_url,
    } = body as Record<string, unknown>;

    const isMegaBundle =
      Boolean(bundle_id && typeof bundle_id === "string" && bundle_id.trim()) ||
      String(rawItemType || "").trim() === "mega_bundle";

    if (
      (!pack_id && !bundle_id) ||
      typeof customer_name !== "string" ||
      !customer_name.trim()
    ) {
      return respond(
        { error: "Product or Mega Bundle ID and customer name are required." },
        400,
      );
    }

    if (
      rawRequestedCurrency !== undefined &&
      rawRequestedCurrency !== null &&
      String(rawRequestedCurrency).trim() !== "" &&
      !normalizeCurrencyCode(rawRequestedCurrency)
    ) {
      return respond(
        { error: "Currency must be a valid 3-letter ISO code (e.g. UGX, USD, KES)." },
        400,
      );
    }

    const requestedCurrency = normalizeCurrencyCode(rawRequestedCurrency);

    let itemTitle = "";
    let itemId = "";
    let itemType: "product" | "mega_bundle" = "product";
    let primaryPrice: { amount: number; currency: string } | null = null;
    let usdFallbackPrice: { amount: number; currency: string } | null = null;

    if (isMegaBundle) {
      const targetBundleId = String(bundle_id || "").trim();
      const { data: bundleRow, error: bundleErr } = await db
        .from("mega_bundles")
        .select("id, name, price_ugx, is_active")
        .eq("id", targetBundleId)
        .eq("is_active", true)
        .maybeSingle();

      if (bundleErr || !bundleRow) {
        return respond({ error: "Mega Bundle not found or inactive." }, 404);
      }

      const { count: linkCount, error: linkErr } = await db
        .from("mega_bundle_links")
        .select("id", { count: "exact", head: true })
        .eq("bundle_id", targetBundleId);

      if (linkErr || !linkCount || linkCount < 1) {
        return respond(
          { error: "This Mega Bundle has no download links configured yet." },
          400,
        );
      }

      const bundlePriceUgx = Math.round(Number(bundleRow.price_ugx || 0));
      if (!Number.isFinite(bundlePriceUgx) || bundlePriceUgx <= 0) {
        return respond(
          { error: "This Mega Bundle does not have a valid UGX price configured." },
          400,
        );
      }

      itemType = "mega_bundle";
      itemId = String(bundleRow.id);
      itemTitle = String(bundleRow.name || "Custom Mega Bundle").trim();
      primaryPrice = { amount: bundlePriceUgx, currency: "UGX" };
    } else {
      let pack: Record<string, unknown> | null = null;
      let packError: { message?: string } | null = null;

      const fullPackLookup = await db
        .from("music_packs")
        .select("id, name, price, usd_price, published")
        .eq("id", pack_id)
        .eq("published", true)
        .single();

      if (!fullPackLookup.error && fullPackLookup.data) {
        pack = fullPackLookup.data as Record<string, unknown>;
      } else if (fullPackLookup.error && /usd_price|column/i.test(fullPackLookup.error.message)) {
        const legacyLookup = await db
          .from("music_packs")
          .select("id, name, price, published")
          .eq("id", pack_id)
          .eq("published", true)
          .single();
        pack = (legacyLookup.data as Record<string, unknown> | null) || null;
        packError = legacyLookup.error;
      } else {
        packError = fullPackLookup.error;
      }

      if (packError || !pack) {
        return respond({ error: "Music pack not found." }, 404);
      }

      itemType = "product";
      itemId = String(pack.id);
      itemTitle = String(pack.name || "Digital Pack").trim();
      primaryPrice = parseStoredPrice(pack.price, "UGX");
      usdFallbackPrice = parseStoredPrice(pack.usd_price, "USD");
    }

    const basePrice = primaryPrice || usdFallbackPrice;

    if (!basePrice) {
      return respond(
        { error: "This item does not have a valid checkout price configured." },
        400,
      );
    }

    let finalCurrency = basePrice.currency;
    let finalAmount = basePrice.amount;

    if (requestedCurrency) {
      if (requestedCurrency === "USD" && usdFallbackPrice) {
        finalCurrency = "USD";
        finalAmount = usdFallbackPrice.amount;
      } else if (primaryPrice && requestedCurrency === primaryPrice.currency) {
        finalCurrency = primaryPrice.currency;
        finalAmount = primaryPrice.amount;
      } else if (requestedCurrency !== basePrice.currency) {
        const converted = await convertAmountServerSide(
          basePrice.amount,
          basePrice.currency,
          requestedCurrency,
        );
        if (converted) {
          finalCurrency = requestedCurrency;
          finalAmount = converted;
        }
      }
    }

    const buildOrderRow = (amt: number, curr: string, legacyMinimal = false) => {
      const base: Record<string, unknown> = {
        pack_id: itemType === "product" ? itemId : null,
        pack_name: itemTitle,
        amount: amt,
        currency: curr,
        customer_name: customer_name.trim(),
        customer_email: customer_email ? String(customer_email).trim() : null,
        customer_phone: customer_phone ? String(customer_phone).trim() : null,
      };
      if (!legacyMinimal) {
        base.product_name = itemTitle;
        base.item_type = itemType;
        if (itemType === "mega_bundle") {
          base.bundle_id = itemId;
        }
      }
      return base;
    };

    let orderInsert = await db
      .from("payment_orders")
      .insert(buildOrderRow(finalAmount, finalCurrency, false))
      .select("id")
      .single();

    if (
      orderInsert.error &&
      /product_name|bundle_id|item_type|PGRST204|column/i.test(orderInsert.error.message || "")
    ) {
      orderInsert = await db
        .from("payment_orders")
        .insert(buildOrderRow(finalAmount, finalCurrency, true))
        .select("id")
        .single();
    }

    // Handle legacy Supabase schemas where payment_orders.amount is integer/bigint
    if (
      orderInsert.error &&
      /integer|bigint|22P02|invalid input syntax/i.test(orderInsert.error.message || "")
    ) {
      const wholeAmount = Math.max(1, Math.round(finalAmount));
      finalAmount = wholeAmount;
      orderInsert = await db
        .from("payment_orders")
        .insert(buildOrderRow(finalAmount, finalCurrency, false))
        .select("id")
        .single();
    }

    // Handle schemas where payment_orders.currency has a check constraint rejecting non-base currencies
    if (
      orderInsert.error &&
      finalCurrency !== basePrice.currency &&
      /currency|constraint|check/i.test(orderInsert.error.message || "")
    ) {
      finalCurrency = basePrice.currency;
      finalAmount = Math.max(1, Math.round(basePrice.amount));
      orderInsert = await db
        .from("payment_orders")
        .insert(buildOrderRow(finalAmount, finalCurrency, false))
        .select("id")
        .single();
    }

    if (orderInsert.error || !orderInsert.data) {
      console.error("Order save failed:", orderInsert.error);
      return respond(
        {
          error: "Could not save the order.",
          details: orderInsert.error?.message || "Database insert rejected.",
        },
        500,
      );
    }

    const order = orderInsert.data;
    const safeReturnUrl = sanitizeReturnUrl(return_url);
    const cleanMethod =
      typeof payment_method === "string" && payment_method.trim()
        ? payment_method.trim().toLowerCase()
        : undefined;

    const buildJjumaPayload = (amt: number, curr: string) =>
      JSON.stringify({
        amount: amt,
        currency: curr,
        description: `One Music Store - ${itemTitle}`,
        customer_name: customer_name.trim(),
        customer_email: customer_email ? String(customer_email).trim() : undefined,
        customer_phone: customer_phone ? String(customer_phone).trim() : undefined,
        return_url: safeReturnUrl,
        external_order_id: order.id,
        metadata: {
          order_id: order.id,
          item_type: itemType,
          ...(itemType === "mega_bundle" ? { bundle_id: itemId } : { pack_id: itemId }),
          ...(cleanMethod ? { payment_method: cleanMethod } : {}),
        },
      });

    let paymentResponse = await fetch(
      "https://api.jjuma.com/api/v1/payments/create",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${jjumaKey}`,
          "Content-Type": "application/json",
        },
        body: buildJjumaPayload(finalAmount, finalCurrency),
      },
    );

    let result = await safeParseJson(paymentResponse);
    let payment = result?.data;
    let paymentUrl = payment?.payment_url;
    let transactionId = payment?.transaction_id;

    // If JJuma rejects a converted currency directly at /payments/create, fall back to the pack's base currency
    if (
      (!paymentResponse.ok ||
        result?.status !== "success" ||
        !paymentUrl ||
        !transactionId) &&
      finalCurrency !== basePrice.currency
    ) {
      const retryResponse = await fetch(
        "https://api.jjuma.com/api/v1/payments/create",
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${jjumaKey}`,
            "Content-Type": "application/json",
          },
          body: buildJjumaPayload(basePrice.amount, basePrice.currency),
        },
      );
      const retryResult = await safeParseJson(retryResponse);
      if (
        retryResponse.ok &&
        retryResult?.status === "success" &&
        retryResult?.data?.payment_url &&
        retryResult?.data?.transaction_id
      ) {
        paymentResponse = retryResponse;
        result = retryResult;
        payment = retryResult.data;
        paymentUrl = retryResult.data.payment_url;
        transactionId = retryResult.data.transaction_id;
        finalCurrency = basePrice.currency;
        finalAmount = basePrice.amount;
        await db
          .from("payment_orders")
          .update({ amount: finalAmount, currency: finalCurrency })
          .eq("id", order.id);
      }
    }

    if (
      !paymentResponse.ok ||
      result?.status !== "success" ||
      !paymentUrl ||
      !transactionId
    ) {
      console.error("JJuma payment creation failed:", result);

      await db
        .from("payment_orders")
        .update({ status: "payment_creation_failed" })
        .eq("id", order.id);

      return respond(
        {
          error: "JJuma could not create the payment.",
          details:
            result?.message ||
            result?.error ||
            result?.rawMessage ||
            "Check the JJuma API response.",
        },
        502,
      );
    }

    const { error: updateError } = await db
      .from("payment_orders")
      .update({
        jjuma_transaction_id: transactionId,
        payment_url: paymentUrl,
      })
      .eq("id", order.id);

    if (updateError) {
      console.error("Could not save payment details:", updateError);

      return respond(
        {
          error:
            "Payment was created, but saving its details failed. Contact the store administrator.",
          details: updateError.message,
        },
        500,
      );
    }

    return respond({
      success: true,
      order_id: order.id,
      order_reference: order.id,
      item_type: itemType,
      transaction_id: transactionId,
      currency: finalCurrency,
      amount: finalAmount,
      payment_url: paymentUrl,
    });
  } catch (error) {
    console.error("Checkout error:", error);

    return respond(
      {
        error:
          error instanceof Error
            ? `Checkout setup failed: ${error.message}`
            : "Checkout setup failed. Check the function logs.",
      },
      500,
    );
  }
});
