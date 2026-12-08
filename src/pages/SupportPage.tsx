import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { trackAnalyticsEvent } from '../lib/analytics';
import { UnlockedDeliveryLinks } from '../components/UnlockedDeliveryLinks';
import {
  clearPendingOrder,
  loadPendingOrder,
  updatePendingOrder,
} from '../lib/pendingOrder';
import {
  buildPaymentConfirmedWhatsAppUrl,
  buildWhatsAppUrl,
  DEFAULT_SUPPORT_EMAIL,
} from '../lib/supabase';
import type { DeliveryLinkItem } from '../types/store';

interface LookupResponse {
  found: boolean;
  order?: {
    order_reference: string;
    item_type?: 'product' | 'mega_bundle' | string;
    pack_id?: string | null;
    bundle_id?: string | null;
    product_name: string;
    amount: number;
    currency: string;
    status: string;
    download_locked?: boolean;
    has_download_file?: boolean;
    has_storage_file?: boolean;
    is_external_redirect?: boolean;
    direct_redirect_url?: string | null;
    delivery_links?: DeliveryLinkItem[];
    delivery_status?: string;
    download_url?: string | null;
    delivery_instructions?: string | null;
    customer_name?: string;
    customer_email?: string;
    customer_phone?: string;
    created_at: string;
  };
  error?: string;
}

type DownloadProgressStage =
  | 'locked'
  | 'ready'
  | 'preparing'
  | 'downloading'
  | 'completed'
  | 'error';

function extractInitialParams(): { ref: string; email: string; paymentUrl: string } {
  const saved = loadPendingOrder();
  if (typeof window === 'undefined') {
    return {
      ref: saved?.order_reference || '',
      email: saved?.email || '',
      paymentUrl: saved?.payment_url || '',
    };
  }

  const params = new URLSearchParams(window.location.search);
  const urlRef = (
    params.get('ref') ||
    params.get('order_reference') ||
    params.get('transaction_id') ||
    params.get('tx_ref') ||
    params.get('reference') ||
    ''
  ).trim();
  const urlEmail = (params.get('email') || params.get('customer_email') || '').trim();

  return {
    ref: urlRef || saved?.order_reference || '',
    email: urlEmail || saved?.email || '',
    paymentUrl: saved?.payment_url || '',
  };
}

function normalizeStatus(raw?: string | null): 'pending' | 'paid' | 'failed' | 'cancelled' {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'paid' || s === 'completed' || s === 'successful' || s === 'succeeded' || s === 'confirmed') {
    return 'paid';
  }
  if (s === 'failed') return 'failed';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  return 'pending';
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SupportPage() {
  const { settings } = useStore();
  const initial = extractInitialParams();

  const [orderRef, setOrderRef] = useState(initial.ref);
  const [email, setEmail] = useState(initial.email);
  const [savedPaymentUrl, setSavedPaymentUrl] = useState(initial.paymentUrl);
  const [activeLookupQuery, setActiveLookupQuery] = useState<{ ref: string; email: string } | null>(
    initial.ref && initial.email ? { ref: initial.ref, email: initial.email } : null,
  );

  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<LookupResponse | null>(null);

  const [downloadStage, setDownloadStage] = useState<DownloadProgressStage>('locked');
  const [downloadPercent, setDownloadPercent] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const autoDownloadedRef = useRef<string | null>(null);
  const sawPendingRef = useRef(false);

  const whatsappUrl = buildWhatsAppUrl(
    settings.whatsapp,
    'Hello One Music Store Support, I need assistance with my order.',
  );

  const performLookup = useCallback(
    async (targetRef: string, targetEmail: string, silent = false) => {
      const cleanRef = targetRef.trim();
      const cleanEmail = targetEmail.trim();
      if (!cleanRef || !cleanEmail) return;

      if (!silent) {
        setLoading(true);
        setLookupError(null);
      }

      try {
        const params = new URLSearchParams({
          ref: cleanRef,
          email: cleanEmail,
        });
        const res = await fetch(`/api/orders/lookup?${params.toString()}`, {
          cache: 'no-store',
        });
        const data = (await res.json()) as LookupResponse;
        if (!res.ok) {
          throw new Error(data.error || 'Could not look up this order.');
        }

        setLookupResult(data);
        setLookupError(null);

        if (data.found && data.order) {
          const normalized = normalizeStatus(data.order.status);
          const resolvedRef = data.order.order_reference || cleanRef;
          if (normalized === 'pending') {
            sawPendingRef.current = true;
          }
          const saved = loadPendingOrder();
          if (
            saved &&
            (saved.order_reference.toLowerCase() === cleanRef.toLowerCase() ||
              saved.order_reference.toLowerCase() === resolvedRef.toLowerCase() ||
              saved.email.toLowerCase() === cleanEmail.toLowerCase())
          ) {
            updatePendingOrder({
              order_reference: resolvedRef,
              status: normalized,
            });
          }

          if (
            normalized === 'paid' &&
            !data.order.download_locked &&
            (data.order.direct_redirect_url ||
              data.order.download_url ||
              (Array.isArray(data.order.delivery_links) && data.order.delivery_links.length > 0)) &&
            (data.order.has_download_file !== false ||
              (Array.isArray(data.order.delivery_links) && data.order.delivery_links.length > 0))
          ) {
            setDownloadStage((prev) => (prev === 'locked' || prev === 'error' ? 'ready' : prev));
          } else if (normalized !== 'paid') {
            setDownloadStage('locked');
          }
        }
      } catch (err) {
        if (!silent) {
          setLookupError(
            err instanceof Error ? err.message : 'Unable to check order status right now.',
          );
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!activeLookupQuery) return;
    void performLookup(activeLookupQuery.ref, activeLookupQuery.email, false);
  }, [activeLookupQuery, performLookup]);

  const currentOrder = lookupResult?.order;
  const currentStatus = normalizeStatus(currentOrder?.status);
  const currentDeliveryLinks = Array.isArray(currentOrder?.delivery_links)
    ? currentOrder.delivery_links
    : [];
  const hasDeliveryLinks = currentDeliveryLinks.length > 0;
  const isVerifiedPaid = Boolean(
    currentOrder &&
      currentStatus === 'paid' &&
      !currentOrder.download_locked &&
      (currentOrder.download_url || currentOrder.direct_redirect_url || hasDeliveryLinks),
  );
  const hasDownloadFile = currentOrder?.has_download_file !== false || hasDeliveryLinks;
  const hasStorageFile = Boolean(currentOrder?.has_storage_file);
  const isDriveRedirect = Boolean(
    currentOrder?.is_external_redirect || currentOrder?.direct_redirect_url,
  );

  useEffect(() => {
    if (!activeLookupQuery) return;
    if (lookupResult?.found && currentStatus !== 'pending') return;

    const timer = window.setInterval(() => {
      void performLookup(activeLookupQuery.ref, activeLookupQuery.email, true);
    }, 3000);

    const handleReturn = () => {
      if (document.visibilityState === 'visible') {
        void performLookup(activeLookupQuery.ref, activeLookupQuery.email, true);
      }
    };

    window.addEventListener('focus', handleReturn);
    document.addEventListener('visibilitychange', handleReturn);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', handleReturn);
      document.removeEventListener('visibilitychange', handleReturn);
    };
  }, [activeLookupQuery, lookupResult?.found, currentStatus, performLookup]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError(null);

    if (!orderRef.trim() || !email.trim()) {
      setLookupError('Please enter both your Order Reference and Checkout Email.');
      return;
    }

    autoDownloadedRef.current = null;
    sawPendingRef.current = false;
    setDownloadStage('locked');
    setDownloadError(null);
    const nextQuery = { ref: orderRef.trim(), email: email.trim() };
    setActiveLookupQuery(nextQuery);
    await performLookup(nextQuery.ref, nextQuery.email, false);
  };

  const handleClearSaved = () => {
    clearPendingOrder();
    autoDownloadedRef.current = null;
    sawPendingRef.current = false;
    setOrderRef('');
    setEmail('');
    setSavedPaymentUrl('');
    setActiveLookupQuery(null);
    setLookupResult(null);
    setLookupError(null);
    setDownloadStage('locked');
    setDownloadError(null);
  };

  const startDownloadForOrder = useCallback(
    async (downloadUrl: string, productName: string, directRedirectUrl?: string | null) => {
      setDownloadError(null);
      setDownloadStage('preparing');
      setDownloadPercent(15);
      setDownloadedBytes(0);
      setTotalBytes(null);

      try {
        if (directRedirectUrl) {
          setDownloadPercent(100);
          setDownloadStage('completed');
          window.location.assign(directRedirectUrl);
          return;
        }

        const sep = downloadUrl.includes('?') ? '&' : '?';
        const metaRes = await fetch(`${downloadUrl}${sep}format=json`, {
          cache: 'no-store',
        });
        const meta = (await metaRes.json().catch(() => ({}))) as {
          downloadUrl?: string;
          isExternalLink?: boolean;
          error?: string;
        };

        if (!metaRes.ok || !meta.downloadUrl) {
          throw new Error(meta.error || 'Unable to prepare your Google Drive / download link.');
        }

        const targetUrl = meta.downloadUrl;
        let isCrossOriginExternal = Boolean(meta.isExternalLink);
        if (!isCrossOriginExternal) {
          try {
            const parsedTarget = new URL(targetUrl, window.location.origin);
            isCrossOriginExternal =
              parsedTarget.origin !== window.location.origin &&
              !parsedTarget.hostname.endsWith('.supabase.co');
          } catch {
            isCrossOriginExternal = false;
          }
        }

        if (isCrossOriginExternal) {
          setDownloadPercent(100);
          setDownloadStage('completed');
          window.location.assign(targetUrl);
          return;
        }

        setDownloadStage('downloading');
        setDownloadPercent(25);

        try {
          const fileRes = await fetch(targetUrl);
          if (!fileRes.ok) {
            throw new Error(`Download failed (${fileRes.status}).`);
          }

          const contentLengthHeader = fileRes.headers.get('content-length');
          const expectedTotal = contentLengthHeader ? Number(contentLengthHeader) : null;
          if (expectedTotal && Number.isFinite(expectedTotal) && expectedTotal > 0) {
            setTotalBytes(expectedTotal);
          }

          const reader = fileRes.body?.getReader();
          if (!reader) {
            const blob = await fileRes.blob();
            setDownloadedBytes(blob.size);
            setTotalBytes(blob.size);
            setDownloadPercent(100);
            const blobUrl = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = blobUrl;
            anchor.download = `${(productName || 'download').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
            setDownloadStage('completed');
            return;
          }

          const chunks: Uint8Array[] = [];
          let received = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              received += value.byteLength;
              setDownloadedBytes(received);
              if (expectedTotal && expectedTotal > 0) {
                const pct = Math.min(99, Math.max(25, Math.round((received / expectedTotal) * 100)));
                setDownloadPercent(pct);
              } else {
                setDownloadPercent((prev) => Math.min(92, prev + 8));
              }
            }
          }

          const blob = new Blob(chunks as BlobPart[], {
            type: fileRes.headers.get('content-type') || 'application/octet-stream',
          });
          const urlPath = new URL(targetUrl).pathname;
          const rawFilename =
            urlPath.slice(urlPath.lastIndexOf('/') + 1) ||
            `${productName || 'pack'}.zip`;
          const blobUrl = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = blobUrl;
          anchor.download = decodeURIComponent(rawFilename);
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
          window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);

          setTotalBytes(received);
          setDownloadPercent(100);
          setDownloadStage('completed');
        } catch {
          setDownloadPercent(100);
          setDownloadStage('completed');
          window.location.assign(targetUrl);
        }
      } catch (err) {
        setDownloadStage('error');
        setDownloadPercent(0);
        setDownloadError(
          err instanceof Error ? err.message : 'Unable to start download. Please retry.',
        );
      }
    },
    [],
  );

  const handleStartDownload = async () => {
    if (!currentOrder?.download_url && !currentOrder?.direct_redirect_url) return;
    const resolvedItemId =
      currentOrder.item_type === 'mega_bundle' ? currentOrder.bundle_id : currentOrder.pack_id;
    trackAnalyticsEvent(
      {
        event_type: 'download_click',
        item_type: currentOrder.item_type === 'mega_bundle' ? 'mega_bundle' : 'product',
        item_id: resolvedItemId || undefined,
        item_name: currentOrder.product_name,
        category: currentOrder.item_type === 'mega_bundle' ? 'Mega Bundle' : undefined,
        metadata: { order_reference: currentOrder.order_reference },
      },
      { flushNow: true },
    );
    await startDownloadForOrder(
      currentOrder.download_url || '',
      currentOrder.product_name || 'pack',
      currentOrder.direct_redirect_url,
    );
  };

  useEffect(() => {
    if (
      !isVerifiedPaid ||
      !hasDownloadFile ||
      hasDeliveryLinks ||
      (!currentOrder?.download_url && !currentOrder?.direct_redirect_url) ||
      !currentOrder?.order_reference
    ) {
      return;
    }

    const orderKey = currentOrder.order_reference;
    if (autoDownloadedRef.current === orderKey) return;

    const saved = loadPendingOrder();
    const isPendingCheckoutMatch = Boolean(
      saved &&
        (saved.order_reference.toLowerCase() === orderKey.toLowerCase() ||
          saved.email.toLowerCase() === email.trim().toLowerCase()),
    );

    if (saved?.auto_downloaded_at && !sawPendingRef.current) {
      autoDownloadedRef.current = orderKey;
      return;
    }

    if (!sawPendingRef.current && !isPendingCheckoutMatch) {
      return;
    }

    autoDownloadedRef.current = orderKey;
    if (isPendingCheckoutMatch) {
      updatePendingOrder({ auto_downloaded_at: Date.now() });
    }
    void startDownloadForOrder(
      currentOrder.download_url || '',
      currentOrder.product_name || 'pack',
      currentOrder.direct_redirect_url,
    );
  }, [
    isVerifiedPaid,
    hasDownloadFile,
    hasDeliveryLinks,
    currentOrder?.download_url,
    currentOrder?.direct_redirect_url,
    currentOrder?.order_reference,
    currentOrder?.product_name,
    email,
    startDownloadForOrder,
  ]);

  const savedForWa = loadPendingOrder();
  const confirmedWhatsAppUrl = currentOrder
    ? buildPaymentConfirmedWhatsAppUrl(settings.whatsapp, {
        order_reference: currentOrder.order_reference,
        product_name: currentOrder.product_name,
        amount: currentOrder.amount,
        currency: currentOrder.currency,
        customer_name: currentOrder.customer_name || savedForWa?.customer_name,
        customer_email: currentOrder.customer_email || email.trim(),
        customer_phone: currentOrder.customer_phone || savedForWa?.customer_phone,
      })
    : '';

  const overallProgressPercent =
    currentStatus === 'failed' || currentStatus === 'cancelled'
      ? 0
      : !isVerifiedPaid
        ? 35
        : downloadStage === 'completed'
          ? 100
          : downloadStage === 'downloading'
            ? Math.max(75, downloadPercent)
            : downloadStage === 'preparing'
              ? 78
              : 75;

  const progressBarColor =
    currentStatus === 'failed' || currentStatus === 'cancelled' || downloadStage === 'error'
      ? 'bg-rose-500'
      : downloadStage === 'completed' || isVerifiedPaid
        ? 'bg-emerald-500'
        : 'bg-blue-500';

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-[#232734] pb-6">
        <p className="text-xs font-semibold tracking-wider text-blue-400 uppercase">
          Customer Support &amp; Order Access
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold text-zinc-100">
          Order Confirmation &amp; Support
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-400">
          Verify your payment status, unlock authorized downloads once JJuma Pay settles, or reach
          the One Music Store team directly.
        </p>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        {/* Order Lookup & Download Verification */}
        <section className="rounded-xl border border-[#232734] bg-[#111217] p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-zinc-100">
                Verify Order &amp; Download Access
              </h2>
              <p className="mt-1.5 text-sm text-zinc-400">
                Downloads stay locked until JJuma Pay confirms payment. This page checks
                automatically and unlocks your Download button as soon as payment settles.
              </p>
            </div>
          </div>

          <form onSubmit={handleLookup} className="mt-5 space-y-4">
            <div>
              <label htmlFor="lookup-ref" className="block text-xs font-medium text-zinc-300">
                Order Reference or Transaction ID
              </label>
              <input
                id="lookup-ref"
                type="text"
                required
                value={orderRef}
                onChange={(e) => setOrderRef(e.target.value)}
                placeholder="e.g. OMS-..."
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="lookup-email" className="block text-xs font-medium text-zinc-300">
                Checkout Email Address
              </label>
              <input
                id="lookup-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="The email entered at checkout"
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={loading}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                <span>Check Order Status</span>
              </button>

              {(orderRef || email) && (
                <button
                  type="button"
                  onClick={handleClearSaved}
                  className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-[#2A2F3F] bg-[#171922] px-4 py-2 text-xs font-semibold text-zinc-300 hover:border-zinc-500 cursor-pointer"
                >
                  Check Another Order
                </button>
              )}
            </div>
          </form>

          {lookupError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{lookupError}</span>
            </div>
          )}

          {lookupResult && !lookupResult.found && (
            <div className="mt-5 rounded-lg border border-[#2A2F3F] bg-[#0B0C10] p-4 text-xs text-zinc-400">
              No matching order was found for that reference and email combination yet. If you just
              completed payment on JJuma Pay, double-check your reference/email or wait a few seconds.
            </div>
          )}

          {lookupResult?.found && currentOrder && (
            <div className="mt-5 rounded-xl border border-[#2A2F3F] bg-[#0B0C10] p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tabular text-xs text-zinc-400">
                  {currentOrder.order_reference}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold uppercase ${
                    isVerifiedPaid
                      ? 'text-emerald-400'
                      : currentStatus === 'pending'
                        ? 'text-amber-400'
                        : 'text-rose-400'
                  }`}
                >
                  {isVerifiedPaid ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : currentStatus === 'pending' ? (
                    <Clock className="h-3.5 w-3.5" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5" />
                  )}
                  {isVerifiedPaid ? 'paid' : currentStatus}
                </span>
              </div>

              <div>
                <p className="font-display text-base font-semibold text-zinc-100">
                  {currentOrder.product_name}
                </p>
                <p className="font-mono-tabular text-xs text-zinc-400 mt-0.5">
                  {currentOrder.currency} {Number(currentOrder.amount || 0).toLocaleString('en-US')}
                </p>
              </div>

              {/* Progress indicator */}
              <div className="space-y-2 border-t border-[#1D202C] pt-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-200">
                    {downloadStage === 'completed'
                      ? 'Download Complete'
                      : downloadStage === 'downloading'
                        ? 'Downloading Digital Files'
                        : downloadStage === 'preparing'
                          ? 'Preparing Secure File'
                          : isVerifiedPaid
                            ? hasDownloadFile
                              ? 'JJuma Pay Confirmed · Ready to Download'
                              : 'JJuma Pay Confirmed · File Pending Upload'
                            : currentStatus === 'pending'
                              ? 'Auto-checking JJuma Pay confirmation...'
                              : `Payment ${currentStatus}`}
                  </span>
                  <span className="font-mono-tabular font-semibold text-zinc-300">
                    {overallProgressPercent}%
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-label="Order and download confirmation progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={overallProgressPercent}
                  className="h-2 w-full overflow-hidden rounded-full bg-[#1D202C]"
                >
                  <div
                    className={`h-full transition-[width] duration-300 ${progressBarColor}`}
                    style={{ width: `${overallProgressPercent}%` }}
                  />
                </div>

                {downloadStage === 'downloading' && (
                  <p className="font-mono-tabular text-[11px] text-blue-300">
                    Transferred {formatBytes(downloadedBytes)}
                    {totalBytes ? ` of ${formatBytes(totalBytes)}` : ''}
                  </p>
                )}

                {downloadError && (
                  <p role="alert" className="text-xs text-rose-300">
                    {downloadError}
                  </p>
                )}
              </div>

              {isVerifiedPaid &&
              (currentOrder.download_url ||
                currentOrder.direct_redirect_url ||
                hasDeliveryLinks) ? (
                <div className="space-y-3 border-t border-[#1D202C] pt-3">
                  {hasDeliveryLinks && (
                    <UnlockedDeliveryLinks
                      links={currentDeliveryLinks}
                      itemName={currentOrder.product_name}
                      itemId={
                        currentOrder.item_type === 'mega_bundle'
                          ? currentOrder.bundle_id
                          : currentOrder.pack_id
                      }
                      itemType={currentOrder.item_type === 'mega_bundle' ? 'mega_bundle' : 'product'}
                      orderReference={currentOrder.order_reference}
                      isMegaBundle={currentOrder.item_type === 'mega_bundle'}
                    />
                  )}

                  {((hasStorageFile && currentOrder.download_url) ||
                    (!hasDeliveryLinks && hasDownloadFile)) && (
                    currentOrder.direct_redirect_url ? (
                      <a
                        href={currentOrder.direct_redirect_url}
                        onClick={() =>
                          trackAnalyticsEvent(
                            {
                              event_type: 'download_click',
                              item_type:
                                currentOrder.item_type === 'mega_bundle' ? 'mega_bundle' : 'product',
                              item_id:
                                (currentOrder.item_type === 'mega_bundle'
                                  ? currentOrder.bundle_id
                                  : currentOrder.pack_id) || undefined,
                              item_name: currentOrder.product_name,
                              category:
                                currentOrder.item_type === 'mega_bundle' ? 'Mega Bundle' : undefined,
                              metadata: { order_reference: currentOrder.order_reference },
                            },
                            { flushNow: true },
                          )
                        }
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-500"
                      >
                        <ExternalLink className="h-4 w-4" />
                        <span>Open Google Drive Pack</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartDownload}
                        disabled={downloadStage === 'preparing' || downloadStage === 'downloading'}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
                      >
                        {downloadStage === 'preparing' || downloadStage === 'downloading' ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>
                              {isDriveRedirect
                                ? 'Opening Google Drive...'
                                : `Downloading (${overallProgressPercent}%)`}
                            </span>
                          </>
                        ) : (
                          <>
                            <Download className="h-4 w-4" />
                            <span>
                              {downloadStage === 'completed'
                                ? 'Download Files Again'
                                : hasDeliveryLinks
                                  ? 'Download Included Archive File'
                                  : 'Download Files Now'}
                            </span>
                          </>
                        )}
                      </button>
                    )
                  )}

                  {!hasDeliveryLinks && !hasDownloadFile && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                      Payment confirmed! No Google Drive link has been attached to{' '}
                      <strong>{currentOrder.product_name}</strong> yet — click the WhatsApp link
                      below with your customer &amp; order details to receive your pack directly.
                    </div>
                  )}

                  {confirmedWhatsAppUrl && (
                    <a
                      href={confirmedWhatsAppUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25"
                    >
                      <MessageCircle className="h-4 w-4 text-emerald-400" />
                      <span>Send Payment &amp; Customer Details on WhatsApp</span>
                    </a>
                  )}

                  {currentOrder.delivery_instructions && (
                    <p className="text-xs text-zinc-300 whitespace-pre-wrap rounded-lg border border-[#1D202C] bg-[#111217] p-3">
                      {currentOrder.delivery_instructions}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5 border-t border-[#1D202C] pt-3">
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#232734] bg-[#171922] px-4 py-2 text-xs font-semibold text-zinc-500 cursor-not-allowed"
                  >
                    <Lock className="h-4 w-4 text-amber-400/80" />
                    <span>
                      {currentStatus === 'pending'
                        ? 'Download Locked — Awaiting JJuma Pay Confirmation'
                        : `Download Locked — Payment ${currentStatus}`}
                    </span>
                  </button>

                  {currentStatus === 'pending' && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void performLookup(
                            currentOrder.order_reference || orderRef,
                            email,
                            false,
                          )
                        }
                        disabled={loading}
                        className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-blue-500/50 cursor-pointer"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                        <span>Refresh Payment Status</span>
                      </button>

                      {savedPaymentUrl && (
                        <a
                          href={savedPaymentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => updatePendingOrder({ opened_gateway_at: Date.now() })}
                          className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                        >
                          <span>Open JJuma Pay</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  )}

                  <p className="text-xs text-zinc-400">
                    {currentStatus === 'pending'
                      ? 'We are polling JJuma Pay confirmation automatically every 3 seconds. Once confirmed, your Download button unlocks right here.'
                      : 'This payment was not completed. Downloads remain locked unless a verified successful payment is received.'}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Direct Support Channels */}
        <section className="space-y-6">
          <div className="rounded-xl border border-[#232734] bg-[#111217] p-6">
            <h2 className="font-display text-xl font-semibold text-zinc-100">Direct Contact</h2>
            <p className="mt-1.5 text-sm text-zinc-400">
              Having trouble with an expired payment link, missing download, or custom DJ drop
              request? Contact One Music Store directly.
            </p>

            <div className="mt-6 space-y-3">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[46px] items-center justify-between rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-500"
              >
                <span className="inline-flex items-center gap-2.5">
                  <MessageCircle className="h-4 w-4" />
                  <span>Message on WhatsApp</span>
                </span>
                <span className="font-mono-tabular text-xs text-blue-100">
                  +{settings.whatsapp}
                </span>
              </a>

              <a
                href={`mailto:${DEFAULT_SUPPORT_EMAIL}?subject=${encodeURIComponent('One Music Store Support Request')}`}
                className="flex min-h-[46px] items-center justify-between rounded-lg border border-[#2A2F3F] bg-[#171922] px-4 py-3 text-sm font-semibold text-zinc-100 hover:border-blue-500/60"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Mail className="h-4 w-4 text-blue-400" />
                  <span>Email Support</span>
                </span>
                <span className="text-xs text-zinc-400">{DEFAULT_SUPPORT_EMAIL}</span>
              </a>
            </div>
          </div>

          <div className="rounded-xl border border-[#232734] bg-[#111217] p-6">
            <h3 className="font-display text-base font-semibold text-zinc-100">
              Payment &amp; Delivery Guidelines
            </h3>
            <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-zinc-400">
              <li>
                · <strong className="text-zinc-200">Pending payments:</strong> Mobile money
                confirmations typically settle within 10–60 seconds.
              </li>
              <li>
                · <strong className="text-zinc-200">Secure downloads:</strong> Download buttons
                unlock automatically on your Order Confirmation page once payment is verified on our
                server.
              </li>
              <li>
                · <strong className="text-zinc-200">Time-limited access:</strong> Generated download
                links expire automatically for security; verify your order again anytime to request
                a fresh link.
              </li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
