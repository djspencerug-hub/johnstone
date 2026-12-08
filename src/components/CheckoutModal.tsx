import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { trackAnalyticsEvent } from '../lib/analytics';
import { UnlockedDeliveryLinks } from './UnlockedDeliveryLinks';
import {
  clearPendingOrder,
  loadPendingOrder,
  savePendingOrder,
  updatePendingOrder,
} from '../lib/pendingOrder';
import {
  buildPaymentConfirmedWhatsAppUrl,
  buildWhatsAppUrl,
  parsePriceInfo,
  sanitizeHttpUrl,
} from '../lib/supabase';
import type { CheckoutResult, DeliveryLinkItem, Product } from '../types/store';

interface CheckoutModalProps {
  product: Product | null;
  onClose: () => void;
  onViewOrder?: (orderReference: string) => void;
}

type OrderPaymentState = 'pending' | 'paid' | 'failed' | 'cancelled';
type DownloadProgressStage =
  | 'locked'
  | 'ready'
  | 'preparing'
  | 'downloading'
  | 'completed'
  | 'error';

interface OrderLookupStatus {
  status: OrderPaymentState;
  downloadLocked: boolean;
  hasDownloadFile: boolean;
  hasStorageFile: boolean;
  itemType: 'product' | 'mega_bundle';
  productName?: string;
  deliveryLinks: DeliveryLinkItem[];
  isExternalRedirect: boolean;
  directRedirectUrl: string | null;
  downloadUrl: string | null;
  deliveryInstructions: string | null;
  amount?: number;
  currency?: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function normalizePaymentState(rawStatus?: string | null): OrderPaymentState {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'paid' || s === 'completed' || s === 'successful' || s === 'succeeded' || s === 'confirmed') {
    return 'paid';
  }
  if (s === 'failed') return 'failed';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  return 'pending';
}

export function CheckoutModal({ product, onClose, onViewOrder }: CheckoutModalProps) {
  const { settings } = useStore();
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckoutResult | null>(null);

  const [orderLookup, setOrderLookup] = useState<OrderLookupStatus | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [downloadStage, setDownloadStage] = useState<DownloadProgressStage>('locked');
  const [downloadPercent, setDownloadPercent] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const autoDownloadedRef = useRef<string | null>(null);

  useEffect(() => {
    setError(null);
    setStatusFeedback(null);
    setCheckingStatus(false);
    setDownloadStage('locked');
    setDownloadPercent(0);
    setDownloadedBytes(0);
    setTotalBytes(null);
    setDownloadError(null);
    autoDownloadedRef.current = null;

    if (!product?.id) {
      setResult(null);
      setOrderLookup(null);
      return;
    }

    const saved = loadPendingOrder();
    if (
      saved &&
      saved.product_id === product.id &&
      saved.order_reference &&
      saved.email &&
      saved.payment_url
    ) {
      setCustomerEmail(saved.email);
      if (saved.customer_name) setCustomerName(saved.customer_name);
      if (saved.customer_phone) setCustomerPhone(saved.customer_phone);
      setResult({
        success: true,
        order_reference: saved.order_reference,
        payment_url: saved.payment_url,
        status: normalizePaymentState(saved.status),
      });
      setOrderLookup({
        status: normalizePaymentState(saved.status),
        downloadLocked: normalizePaymentState(saved.status) !== 'paid',
        hasDownloadFile: true,
        hasStorageFile: false,
        itemType: saved.item_type === 'mega_bundle' ? 'mega_bundle' : 'product',
        productName: saved.product_name || product.name,
        deliveryLinks: [],
        isExternalRedirect: false,
        directRedirectUrl: null,
        downloadUrl: null,
        deliveryInstructions: null,
        customerName: saved.customer_name,
        customerEmail: saved.email,
        customerPhone: saved.customer_phone,
      });
    } else {
      setResult(null);
      setOrderLookup(null);
    }
  }, [product?.id]);

  const checkOrderProgress = useCallback(
    async (manual = false) => {
      if (!result?.order_reference || !customerEmail.trim()) return;
      if (manual) {
        setCheckingStatus(true);
        setStatusFeedback(null);
      }

      try {
        const params = new URLSearchParams({
          ref: result.order_reference,
          email: customerEmail.trim(),
        });
        const res = await fetch(`/api/orders/lookup?${params.toString()}`, {
          cache: 'no-store',
        });
        const body = (await res.json().catch(() => ({}))) as {
          found?: boolean;
          error?: string;
          order?: {
            order_reference?: string;
            item_type?: 'product' | 'mega_bundle' | string;
            product_name?: string;
            amount?: number;
            currency?: string;
            status?: string;
            download_locked?: boolean;
            has_download_file?: boolean;
            has_storage_file?: boolean;
            is_external_redirect?: boolean;
            direct_redirect_url?: string | null;
            download_url?: string | null;
            delivery_links?: DeliveryLinkItem[];
            delivery_instructions?: string | null;
            customer_name?: string;
            customer_email?: string;
            customer_phone?: string;
          };
        };

        if (!res.ok) {
          if (manual) {
            setStatusFeedback(body.error || 'Unable to verify payment status right now.');
          }
          return;
        }

        if (!body.found || !body.order) {
          if (manual) {
            setStatusFeedback(
              'Waiting for JJuma Pay transaction sync. Keep this tab open or click again in a moment.',
            );
          }
          return;
        }

        const normalizedStatus = normalizePaymentState(body.order.status);
        const locked = normalizedStatus !== 'paid' || body.order.download_locked !== false;
        const deliveryLinks = Array.isArray(body.order.delivery_links)
          ? body.order.delivery_links
          : [];
        const hasStorageFile = Boolean(body.order.has_storage_file);
        const hasFile = body.order.has_download_file !== false || deliveryLinks.length > 0;
        const resolvedOrderRef = body.order.order_reference || result.order_reference;

        const nextLookup: OrderLookupStatus = {
          status: normalizedStatus,
          downloadLocked: locked,
          hasDownloadFile: hasFile,
          hasStorageFile,
          itemType: body.order.item_type === 'mega_bundle' ? 'mega_bundle' : 'product',
          productName: body.order.product_name || product?.name,
          deliveryLinks,
          isExternalRedirect: Boolean(body.order.is_external_redirect),
          directRedirectUrl: body.order.direct_redirect_url || null,
          downloadUrl: body.order.download_url || null,
          deliveryInstructions: body.order.delivery_instructions || null,
          amount: typeof body.order.amount === 'number' ? body.order.amount : undefined,
          currency: body.order.currency || undefined,
          customerName: body.order.customer_name || undefined,
          customerEmail: body.order.customer_email || undefined,
          customerPhone: body.order.customer_phone || undefined,
        };
        setOrderLookup(nextLookup);
        updatePendingOrder({
          order_reference: resolvedOrderRef,
          status: normalizedStatus,
          ...(body.order.customer_name ? { customer_name: body.order.customer_name } : {}),
          ...(body.order.customer_phone ? { customer_phone: body.order.customer_phone } : {}),
        });

        if (
          !locked &&
          (nextLookup.directRedirectUrl ||
            nextLookup.downloadUrl ||
            nextLookup.deliveryLinks.length > 0)
        ) {
          setStatusFeedback(null);
          if (hasFile) {
            setDownloadStage((prev) => (prev === 'locked' || prev === 'error' ? 'ready' : prev));
          }
        } else {
          setDownloadStage('locked');
          if (manual && normalizedStatus === 'pending') {
            setStatusFeedback(
              'Payment is still pending confirmation from JJuma Pay. Complete payment in the JJuma tab — you will be redirected automatically once settled.',
            );
          }
        }
      } catch {
        if (manual) {
          setStatusFeedback('Network hiccup checking payment status. Retrying automatically.');
        }
      } finally {
        if (manual) {
          setCheckingStatus(false);
        }
      }
    },
    [result?.order_reference, customerEmail, product?.name],
  );

  useEffect(() => {
    if (!result?.success || !result.order_reference) return;
    void checkOrderProgress(false);

    if (orderLookup?.status && orderLookup.status !== 'pending' && !orderLookup.downloadLocked) {
      return;
    }

    const timer = window.setInterval(() => {
      void checkOrderProgress(false);
    }, 3000);

    const handleReturnRefresh = () => {
      if (document.visibilityState === 'visible') {
        void checkOrderProgress(false);
      }
    };

    window.addEventListener('focus', handleReturnRefresh);
    document.addEventListener('visibilitychange', handleReturnRefresh);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', handleReturnRefresh);
      document.removeEventListener('visibilitychange', handleReturnRefresh);
    };
  }, [
    result?.success,
    result?.order_reference,
    orderLookup?.status,
    orderLookup?.downloadLocked,
    checkOrderProgress,
  ]);

  const priceInfo = product
    ? parsePriceInfo(product.price, product.usd_price)
    : { currency: 'UGX' as const, amount: null, formatted: 'Price on request', hasPrice: false };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    setError(null);
    setStatusFeedback(null);

    if (!customerName.trim() || !customerEmail.trim() || !customerPhone.trim()) {
      setError('Please enter your name, email address, and phone number.');
      return;
    }

    setSubmitting(true);
    trackAnalyticsEvent(
      {
        event_type: 'checkout_start',
        item_type: 'product',
        item_id: product.id,
        item_name: product.name,
        category: product.category,
        amount: priceInfo.amount ?? undefined,
        currency: priceInfo.currency,
      },
      { flushNow: true },
    );
    try {
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          packId: product.id,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          customerPhone: customerPhone.trim(),
        }),
      });

      const data = (await response.json()) as CheckoutResult;

      if (!response.ok || !data.success || !data.payment_url) {
        throw new Error(
          data.error ||
            data.message ||
            'Could not initialize payment right now. Please try again or contact support.',
        );
      }

      const isTopLevelWindow =
        typeof window !== 'undefined' && window.self === window.top;

      if (data.order_reference) {
        savePendingOrder({
          order_reference: data.order_reference,
          email: customerEmail.trim(),
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim(),
          product_id: product.id,
          product_name: product.name,
          payment_url: data.payment_url,
          amount_formatted: priceInfo.formatted,
          status: 'pending',
          created_at: Date.now(),
          ...(isTopLevelWindow ? { opened_gateway_at: Date.now() } : {}),
        });
      }

      setResult(data);
      setOrderLookup({
        status: 'pending',
        downloadLocked: true,
        hasDownloadFile: true,
        hasStorageFile: false,
        itemType: 'product',
        productName: product.name,
        deliveryLinks: [],
        isExternalRedirect: false,
        directRedirectUrl: null,
        downloadUrl: null,
        deliveryInstructions: null,
        amount: priceInfo.amount ?? undefined,
        currency: priceInfo.currency,
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim(),
        customerPhone: customerPhone.trim(),
      });
      setDownloadStage('locked');
      autoDownloadedRef.current = null;

      if (isTopLevelWindow) {
        window.location.assign(data.payment_url);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to start checkout. Please try again or reach us via WhatsApp.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetOrder = () => {
    clearPendingOrder();
    autoDownloadedRef.current = null;
    setResult(null);
    setOrderLookup(null);
    setStatusFeedback(null);
    setDownloadStage('locked');
    setDownloadError(null);
  };

  const startDownload = useCallback(
    async (downloadUrl: string, packName: string, directRedirectUrl?: string | null) => {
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
            anchor.download = `${packName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'download'}`;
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
          const rawFilename = urlPath.slice(urlPath.lastIndexOf('/') + 1) || `${packName}.zip`;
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
    if ((!orderLookup?.downloadUrl && !orderLookup?.directRedirectUrl) || !product) return;
    trackAnalyticsEvent(
      {
        event_type: 'download_click',
        item_type: orderLookup.itemType,
        item_id: product.id,
        item_name: product.name,
        category: product.category,
        metadata: result?.order_reference ? { order_reference: result.order_reference } : undefined,
      },
      { flushNow: true },
    );
    await startDownload(
      orderLookup.downloadUrl || '',
      product.name,
      orderLookup.directRedirectUrl,
    );
  };

  useEffect(() => {
    if (
      !product?.name ||
      !result?.order_reference ||
      !orderLookup ||
      orderLookup.status !== 'paid' ||
      orderLookup.downloadLocked ||
      orderLookup.deliveryLinks.length > 0 ||
      (!orderLookup.downloadUrl && !orderLookup.directRedirectUrl) ||
      !orderLookup.hasDownloadFile
    ) {
      return;
    }

    const saved = loadPendingOrder();
    if (saved?.auto_downloaded_at) {
      autoDownloadedRef.current = result.order_reference;
      return;
    }
    if (autoDownloadedRef.current === result.order_reference) return;

    autoDownloadedRef.current = result.order_reference;
    updatePendingOrder({ auto_downloaded_at: Date.now() });
    void startDownload(
      orderLookup.downloadUrl || '',
      product.name,
      orderLookup.directRedirectUrl,
    );
  }, [product?.name, result?.order_reference, orderLookup, startDownload]);

  const currentPaymentStatus: OrderPaymentState = orderLookup?.status || 'pending';
  const hasDeliveryLinks = (orderLookup?.deliveryLinks?.length || 0) > 0;
  const isPaidUnlocked =
    currentPaymentStatus === 'paid' &&
    !orderLookup?.downloadLocked &&
    Boolean(orderLookup?.downloadUrl || orderLookup?.directRedirectUrl || hasDeliveryLinks);
  const hasDownloadFile = orderLookup?.hasDownloadFile !== false || hasDeliveryLinks;
  const hasStorageFile = Boolean(orderLookup?.hasStorageFile);
  const isDriveRedirect = Boolean(orderLookup?.isExternalRedirect || orderLookup?.directRedirectUrl);

  const confirmedWhatsAppUrl = buildPaymentConfirmedWhatsAppUrl(settings.whatsapp, {
    order_reference: result?.order_reference,
    product_name: product?.name || '',
    amount: orderLookup?.amount ?? priceInfo.amount,
    currency: orderLookup?.currency ?? priceInfo.currency,
    customer_name: orderLookup?.customerName || customerName,
    customer_email: orderLookup?.customerEmail || customerEmail,
    customer_phone: orderLookup?.customerPhone || customerPhone,
  });

  if (!product) return null;

  const directOrderLink = sanitizeHttpUrl(product.order_link);

  const whatsappContact = buildWhatsAppUrl(
    settings.whatsapp,
    `Hello One Music Store, I want to order "${product.name}" (${priceInfo.formatted}).`,
  );

  const overallProgressPercent =
    currentPaymentStatus === 'failed' || currentPaymentStatus === 'cancelled'
      ? 0
      : !isPaidUnlocked
        ? 35
        : downloadStage === 'completed'
          ? 100
          : downloadStage === 'downloading'
            ? Math.max(75, downloadPercent)
            : downloadStage === 'preparing'
              ? 78
              : 75;

  const progressBarColor =
    currentPaymentStatus === 'failed' || currentPaymentStatus === 'cancelled' || downloadStage === 'error'
      ? 'bg-rose-500'
      : downloadStage === 'completed' || isPaidUnlocked
        ? 'bg-emerald-500'
        : 'bg-blue-500';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm overflow-y-auto"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#232734] bg-[#111217] p-6 shadow-2xl my-auto">
        <div className="flex items-start justify-between gap-4 border-b border-[#232734] pb-4">
          <div>
            <p className="text-xs font-medium text-blue-400">Secure Order Checkout</p>
            <h2 id="checkout-modal-title" className="mt-1 font-display text-lg font-bold text-zinc-100">
              {product.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout modal"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#232734] text-zinc-400 hover:border-zinc-500 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex items-center justify-between rounded-xl border border-[#232734] bg-[#0B0C10] px-4 py-3">
          <div>
            <span className="block text-xs text-zinc-400">{product.category}</span>
            <span className="text-xs text-zinc-500">Authoritative store total</span>
          </div>
          <span className="font-mono-tabular text-lg font-bold text-blue-400">
            {priceInfo.formatted}
          </span>
        </div>

        {result?.success && result.payment_url ? (
          <div className="mt-5 space-y-4">
            {/* Digital Product Download Progress Indicator */}
            <div className="rounded-xl border border-[#232734] bg-[#0B0C10] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
                  {downloadStage === 'completed' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : downloadStage === 'downloading' || downloadStage === 'preparing' ? (
                    <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                  ) : isPaidUnlocked ? (
                    <Download className="h-4 w-4 text-emerald-400" />
                  ) : currentPaymentStatus === 'failed' || currentPaymentStatus === 'cancelled' ? (
                    <AlertCircle className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Clock className="h-4 w-4 text-amber-400" />
                  )}
                  <span>
                    {downloadStage === 'completed'
                      ? 'Download Complete'
                      : downloadStage === 'downloading'
                        ? 'Downloading Digital Files'
                        : downloadStage === 'preparing'
                          ? 'Preparing Secure File'
                          : downloadStage === 'error'
                            ? 'Download Error'
                            : isPaidUnlocked
                              ? hasDownloadFile
                                ? 'Payment Confirmed · Download Unlocked'
                                : 'Payment Confirmed · File Pending Upload'
                              : currentPaymentStatus === 'failed'
                                ? 'Payment Failed · Download Locked'
                                : currentPaymentStatus === 'cancelled'
                                  ? 'Payment Cancelled · Download Locked'
                                  : 'Awaiting JJuma Pay Confirmation'}
                  </span>
                </div>
                <span className="font-mono-tabular text-xs font-semibold text-zinc-300">
                  {overallProgressPercent}%
                </span>
              </div>

              <div
                role="progressbar"
                aria-label="Digital product download progress"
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

              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span className="text-zinc-200">1. Order Created</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    isPaidUnlocked
                      ? 'text-emerald-400'
                      : currentPaymentStatus === 'pending'
                        ? 'text-blue-400'
                        : 'text-rose-400'
                  }
                >
                  2. Payment {isPaidUnlocked ? 'Confirmed' : currentPaymentStatus}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    downloadStage === 'completed'
                      ? 'text-emerald-400'
                      : isPaidUnlocked
                        ? 'text-zinc-200'
                        : 'text-zinc-500'
                  }
                >
                  3. {downloadStage === 'completed' ? 'Downloaded' : isPaidUnlocked ? 'Unlocked' : 'Locked'}
                </span>
              </div>

              {downloadStage === 'downloading' && (
                <p className="font-mono-tabular text-[11px] text-blue-300">
                  Transferred {formatBytes(downloadedBytes)}
                  {totalBytes ? ` of ${formatBytes(totalBytes)}` : ''}
                </p>
              )}

              {result.order_reference && (
                <p className="font-mono-tabular text-xs text-zinc-300 border-t border-[#1D202C] pt-2.5">
                  Order Reference: <strong className="text-white">{result.order_reference}</strong>
                </p>
              )}

              {!isPaidUnlocked && (
                <p className="flex items-start gap-1.5 text-xs leading-relaxed text-zinc-400">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>
                    Complete payment in the JJuma Pay tab. This window checks automatically every 3
                    seconds and starts your download as soon as JJuma Pay confirms.
                  </span>
                </p>
              )}

              {statusFeedback && (
                <p className="text-xs leading-relaxed text-amber-300/90">{statusFeedback}</p>
              )}

              {downloadError && (
                <p role="alert" className="text-xs text-rose-300">
                  {downloadError}
                </p>
              )}

              {isPaidUnlocked && orderLookup?.deliveryInstructions && (
                <p className="rounded-lg border border-[#1D202C] bg-[#111217] p-2.5 text-xs text-zinc-300 whitespace-pre-wrap">
                  {orderLookup.deliveryInstructions}
                </p>
              )}
            </div>

            {isPaidUnlocked ? (
              <div className="space-y-2.5">
                {hasDeliveryLinks && orderLookup?.deliveryLinks && (
                  <UnlockedDeliveryLinks
                    links={orderLookup.deliveryLinks}
                    itemName={orderLookup.productName || product.name}
                    itemId={product.id}
                    itemType={orderLookup.itemType === 'mega_bundle' ? 'mega_bundle' : 'product'}
                    orderReference={result.order_reference}
                    isMegaBundle={orderLookup.itemType === 'mega_bundle'}
                    compact
                  />
                )}

                {((hasStorageFile && orderLookup?.downloadUrl) ||
                  (!hasDeliveryLinks && hasDownloadFile)) && (
                  orderLookup?.directRedirectUrl ? (
                    <a
                      href={orderLookup.directRedirectUrl}
                      onClick={() =>
                        trackAnalyticsEvent(
                          {
                            event_type: 'download_click',
                            item_type: orderLookup.itemType,
                            item_id: product.id,
                            item_name: product.name,
                            category: product.category,
                            metadata: result?.order_reference
                              ? { order_reference: result.order_reference }
                              : undefined,
                          },
                          { flushNow: true },
                        )
                      }
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-500"
                    >
                      <ExternalLink className="h-4 w-4" />
                      <span>Open Google Drive Pack</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStartDownload}
                      disabled={downloadStage === 'preparing' || downloadStage === 'downloading'}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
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
                    <strong>{product.name}</strong> yet — click the WhatsApp link below with your
                    customer &amp; order details to receive your pack directly.
                  </div>
                )}

                <a
                  href={confirmedWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25"
                >
                  <MessageCircle className="h-4 w-4 text-emerald-400" />
                  <span>Send Payment &amp; Customer Details on WhatsApp</span>
                </a>
              </div>
            ) : (
              <>
                <a
                  href={result.payment_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => updatePendingOrder({ opened_gateway_at: Date.now() })}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
                >
                  <span>Proceed to JJuma Pay</span>
                  <ExternalLink className="h-4 w-4" />
                </a>

                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#232734] bg-[#171922] px-4 py-2 text-xs font-semibold text-zinc-500 cursor-not-allowed"
                >
                  <Lock className="h-3.5 w-3.5 text-amber-400/80" />
                  <span>
                    {currentPaymentStatus === 'pending'
                      ? 'Download Locked — Confirming JJuma Pay...'
                      : `Download Locked — Payment ${currentPaymentStatus}`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void checkOrderProgress(true)}
                  disabled={checkingStatus}
                  className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#2A2F3F] bg-[#171922] px-4 py-2 text-xs font-semibold text-zinc-200 hover:border-blue-500/50 disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                  <span>
                    {checkingStatus
                      ? 'Verifying JJuma Pay status...'
                      : 'I Paid on JJuma Pay — Unlock Download'}
                  </span>
                </button>
              </>
            )}

            {result.order_reference && onViewOrder && (
              <button
                type="button"
                onClick={() => onViewOrder(result.order_reference!)}
                className="w-full rounded-lg border border-[#2A2F3F] bg-[#171922] px-4 py-2 text-xs font-semibold text-zinc-200 hover:border-blue-500/50 cursor-pointer"
              >
                Open Order Confirmation &amp; Download Page
              </button>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetOrder}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#232734] px-3 py-2 text-xs font-medium text-zinc-400 hover:bg-[#171922] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Start New Order</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-lg border border-[#232734] px-3 py-2 text-xs font-medium text-zinc-400 hover:bg-[#171922] cursor-pointer"
              >
                Close Window
              </button>
            </div>
          </div>
        ) : !priceInfo.hasPrice ? (
          <div className="mt-5 space-y-3">
            {directOrderLink ? (
              <>
                <p className="text-sm text-zinc-300">
                  Continue to JJuma Pay to complete payment for <strong>{product.name}</strong>, or
                  message One Music Store on WhatsApp if you need assistance.
                </p>
                <a
                  href={directOrderLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
                >
                  <span>Proceed to JJuma Pay</span>
                  <ExternalLink className="h-4 w-4" />
                </a>
                <a
                  href={whatsappContact}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#2A2F3F] bg-[#171922] px-4 py-2 text-xs font-semibold text-zinc-200 hover:border-blue-500/50"
                >
                  <MessageCircle className="h-4 w-4 text-emerald-400" />
                  <span>Inquire via WhatsApp</span>
                </a>
              </>
            ) : (
              <>
                <p className="text-sm text-zinc-300">
                  Online checkout requires a configured price for this item. Contact One Music Store
                  directly to confirm availability and pricing.
                </p>
                <a
                  href={whatsappContact}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
                >
                  <span>Inquire via WhatsApp</span>
                  <ExternalLink className="h-4 w-4" />
                </a>
              </>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="checkout-name" className="block text-xs font-medium text-zinc-300">
                Full name
              </label>
              <input
                id="checkout-name"
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="DJ / Customer name"
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="checkout-email" className="block text-xs font-medium text-zinc-300">
                Email address (used to verify your order &amp; downloads)
              </label>
              <input
                id="checkout-email"
                type="email"
                required
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="checkout-phone" className="block text-xs font-medium text-zinc-300">
                Mobile money / phone number
              </label>
              <input
                id="checkout-phone"
                type="tel"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="e.g. +256 760 000 000"
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <p>{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Connecting to JJuma Pay...</span>
                </>
              ) : (
                <span>Proceed to JJuma Pay</span>
              )}
            </button>

            <div className="flex items-center justify-between text-[11px] text-zinc-500">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-blue-400" />
                Verified by server webhook before unlock
              </span>
              <a
                href={whatsappContact}
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-400 hover:text-zinc-200 underline"
              >
                Need help?
              </a>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
