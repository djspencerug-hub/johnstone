import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Disc3,
  Download,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  Lock,
  MessageCircle,
  Mic2,
  Monitor,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { trackAnalyticsEvent } from '../lib/analytics';
import { useUserRegion, type RegionDetectionSource } from '../hooks/useUserRegion';
import { PaymentMethodLogo } from '../components/PaymentMethodLogos';
import { UnlockedDeliveryLinks } from '../components/UnlockedDeliveryLinks';
import {
  buildPaymentCapabilities,
  filterMethodsForRegion,
  getCountryDisplayName,
  type PaymentCapabilitiesResponse,
  type PaymentMethodId,
} from '../lib/jjumaCapabilities';
import { formatUgx } from '../lib/megaBundles';
import {
  clearPendingOrder,
  loadPendingOrder,
  savePendingOrder,
  updatePendingOrder,
} from '../lib/pendingOrder';
import {
  buildPaymentConfirmedWhatsAppUrl,
  buildWhatsAppUrl,
  isDjDropsProduct,
  isDjSoftwareProduct,
  parsePriceInfo,
  sanitizeHttpUrl,
} from '../lib/supabase';
import type {
  CheckoutResult,
  DeliveryLinkItem,
  MegaBundlePublic,
  Product,
  SectionSlug,
} from '../types/store';

interface CheckoutPageProps {
  initialProduct: Product | null;
  initialBundle?: MegaBundlePublic | null;
  onNavigate: (route: SectionSlug, query?: string) => void;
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
  if (
    s === 'paid' ||
    s === 'completed' ||
    s === 'successful' ||
    s === 'succeeded' ||
    s === 'confirmed'
  ) {
    return 'paid';
  }
  if (s === 'failed') return 'failed';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  return 'pending';
}

function getPackIdFromSearch(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('pack') || params.get('id') || '').trim();
}

function getBundleIdFromSearch(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('bundle') || '').trim();
}

function formatRegionSourceLabel(source: RegionDetectionSource): string {
  switch (source) {
    case 'ip':
      return 'IP lookup';
    case 'timezone':
      return 'browser timezone';
    case 'browser_locale':
      return 'browser language';
    default:
      return 'auto';
  }
}

export function CheckoutPage({
  initialProduct,
  initialBundle = null,
  onNavigate,
}: CheckoutPageProps) {
  const { products, megaBundles, settings, loading: catalogLoading } = useStore();
  const [packIdFromUrl, setPackIdFromUrl] = useState<string>(getPackIdFromSearch);
  const [bundleIdFromUrl, setBundleIdFromUrl] = useState<string>(getBundleIdFromSearch);

  useEffect(() => {
    const onPop = () => {
      setPackIdFromUrl(getPackIdFromSearch());
      setBundleIdFromUrl(getBundleIdFromSearch());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const selectedBundle = useMemo<MegaBundlePublic | null>(() => {
    if (packIdFromUrl) return null;
    if (initialBundle && (!bundleIdFromUrl || initialBundle.id === bundleIdFromUrl)) {
      return initialBundle;
    }
    if (bundleIdFromUrl) {
      const found = megaBundles.find((b) => b.id === bundleIdFromUrl);
      if (found) return found;
    }
    if (initialBundle) return initialBundle;
    const saved = loadPendingOrder();
    if (saved && (saved.item_type === 'mega_bundle' || saved.bundle_id)) {
      const targetId = saved.bundle_id || saved.product_id;
      if (targetId) {
        return megaBundles.find((b) => b.id === targetId) || null;
      }
    }
    return null;
  }, [initialBundle, bundleIdFromUrl, packIdFromUrl, megaBundles]);

  const product = useMemo<Product | null>(() => {
    if (bundleIdFromUrl || selectedBundle) return null;
    if (initialProduct && (!packIdFromUrl || initialProduct.id === packIdFromUrl)) {
      return initialProduct;
    }
    if (packIdFromUrl) {
      const found = products.find((p) => p.id === packIdFromUrl || p.slug === packIdFromUrl);
      if (found) return found;
    }
    if (initialProduct) return initialProduct;
    const saved = loadPendingOrder();
    if (saved?.product_id && saved.item_type !== 'mega_bundle') {
      return products.find((p) => p.id === saved.product_id) || null;
    }
    return null;
  }, [bundleIdFromUrl, selectedBundle, initialProduct, packIdFromUrl, products]);

  const isBundleItem = Boolean(selectedBundle);
  const checkoutItemId = selectedBundle?.id || product?.id || '';
  const checkoutItemName = selectedBundle?.name || product?.name || '';
  const checkoutItemCategory = selectedBundle ? 'Mega Bundle' : product?.category || '';

  useEffect(() => {
    if (!checkoutItemId || !checkoutItemName) return;
    trackAnalyticsEvent({
      event_type: 'product_view',
      item_type: isBundleItem ? 'mega_bundle' : 'product',
      item_id: checkoutItemId,
      item_name: checkoutItemName,
      category: checkoutItemCategory,
    });
  }, [checkoutItemId, checkoutItemName, checkoutItemCategory, isBundleItem]);

  const userRegion = useUserRegion();
  const [detectedLocation, setDetectedLocation] = useState<{
    countryCode: string | null;
    countryName: string | null;
    source: RegionDetectionSource;
  }>({
    countryCode: userRegion.countryCode,
    countryName: userRegion.countryName,
    source: userRegion.source,
  });
  const [capabilities, setCapabilities] = useState<PaymentCapabilitiesResponse | null>(null);
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(true);
  const [selectedCountry, setSelectedCountry] = useState<string>('');
  const [manualCountryOverride, setManualCountryOverride] = useState<string | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodId | null>(null);

  useEffect(() => {
    setDetectedLocation({
      countryCode: userRegion.countryCode,
      countryName: userRegion.countryName,
      source: userRegion.source,
    });
  }, [userRegion.countryCode, userRegion.countryName, userRegion.source]);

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

  const fetchCapabilities = useCallback(
    async (countryOverride?: string | null, detectedHint?: string | null) => {
      setCapabilitiesLoading(true);
      try {
        const params = new URLSearchParams();
        if (countryOverride) params.set('country', countryOverride);
        if (detectedHint) params.set('detected', detectedHint);
        const qs = params.toString() ? `?${params.toString()}` : '';
        const res = await fetch(`/api/payment-capabilities${qs}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('Unable to inspect live payment capabilities.');
        const data = (await res.json()) as PaymentCapabilitiesResponse;
        setCapabilities(data);
        setSelectedCountry(data.selectedCountry);
        setSelectedMethod((prev) => {
          if (prev && data.methods.some((m) => m.id === prev)) return prev;
          return data.methods[0]?.id ?? null;
        });
      } catch {
        const fallbackCaps = buildPaymentCapabilities({
          detectedCountry: 'UG',
          selectedCountry: 'UG',
          gatewayMetadata: null,
          gatewaySource: 'fallback',
        });
        setCapabilities(fallbackCaps);
        setSelectedCountry(fallbackCaps.selectedCountry);
        setSelectedMethod((prev) => prev || fallbackCaps.methods[0]?.id || 'mtn_momo');
      } finally {
        setCapabilitiesLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void fetchCapabilities(manualCountryOverride, detectedLocation.countryCode);
  }, [fetchCapabilities, manualCountryOverride, detectedLocation.countryCode]);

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

    if (!checkoutItemId) {
      setResult(null);
      setOrderLookup(null);
      return;
    }

    const saved = loadPendingOrder();
    const matchesSavedOrder = Boolean(
      saved &&
        saved.order_reference &&
        saved.email &&
        saved.payment_url &&
        (isBundleItem
          ? saved.bundle_id === checkoutItemId ||
            (saved.item_type === 'mega_bundle' && saved.product_id === checkoutItemId)
          : saved.item_type !== 'mega_bundle' && saved.product_id === checkoutItemId),
    );

    if (matchesSavedOrder && saved) {
      setCustomerEmail(saved.email);
      if (saved.customer_name) setCustomerName(saved.customer_name);
      if (saved.customer_phone) setCustomerPhone(saved.customer_phone);
      setResult({
        success: true,
        order_reference: saved.order_reference,
        payment_url: saved.payment_url,
        item_type: isBundleItem ? 'mega_bundle' : 'product',
        status: normalizePaymentState(saved.status),
      });
      setOrderLookup({
        status: normalizePaymentState(saved.status),
        downloadLocked: normalizePaymentState(saved.status) !== 'paid',
        hasDownloadFile: true,
        hasStorageFile: false,
        itemType: isBundleItem ? 'mega_bundle' : 'product',
        productName: saved.product_name || checkoutItemName,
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
  }, [checkoutItemId, checkoutItemName, isBundleItem]);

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
              'Waiting for JJuma Pay transaction sync. Complete payment or try checking again in a few seconds.',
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
        const resolvedItemType: 'product' | 'mega_bundle' =
          body.order.item_type === 'mega_bundle' ? 'mega_bundle' : 'product';

        const nextLookup: OrderLookupStatus = {
          status: normalizedStatus,
          downloadLocked: locked,
          hasDownloadFile: hasFile,
          hasStorageFile,
          itemType: resolvedItemType,
          productName: body.order.product_name || checkoutItemName,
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

        const hasUnlockedPayload = Boolean(
          nextLookup.directRedirectUrl ||
            nextLookup.downloadUrl ||
            nextLookup.deliveryLinks.length > 0,
        );

        if (!locked && hasUnlockedPayload) {
          setStatusFeedback(null);
          if (hasFile) {
            setDownloadStage((prev) => (prev === 'locked' || prev === 'error' ? 'ready' : prev));
          }
        } else {
          setDownloadStage('locked');
          if (manual && normalizedStatus === 'pending') {
            setStatusFeedback(
              'Payment is still pending confirmation from JJuma Pay. Complete payment in the JJuma window — your pack will unlock automatically once confirmed.',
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
    [result?.order_reference, customerEmail, checkoutItemName],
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

  useEffect(() => {
    if (
      !checkoutItemName ||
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
      checkoutItemName,
      orderLookup.directRedirectUrl,
    );
  }, [checkoutItemName, result?.order_reference, orderLookup, startDownload]);

  const priceInfo = selectedBundle
    ? {
        currency: 'UGX' as const,
        amount: selectedBundle.price_ugx > 0 ? selectedBundle.price_ugx : null,
        formatted: formatUgx(selectedBundle.price_ugx),
        hasPrice: selectedBundle.price_ugx > 0,
      }
    : product
      ? parsePriceInfo(product.price, product.usd_price)
      : { currency: 'UGX' as const, amount: null, formatted: 'Price on request', hasPrice: false };

  const activeRegionCode =
    selectedCountry || capabilities?.selectedCountry || detectedLocation.countryCode || 'UG';

  const visibleRegionalMethods = useMemo(
    () => filterMethodsForRegion(capabilities?.methods || [], activeRegionCode),
    [capabilities?.methods, activeRegionCode],
  );

  const activeMethodOption =
    visibleRegionalMethods.find((m) => m.id === selectedMethod) ||
    visibleRegionalMethods[0] ||
    null;

  const handleCountryChange = (nextCode: string) => {
    setManualCountryOverride(nextCode);
    setSelectedCountry(nextCode);
    setSelectedMethod(null);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutItemId) return;
    setError(null);
    setStatusFeedback(null);

    if (!capabilities?.checkoutAvailable || !activeMethodOption) {
      setError(
        capabilities?.notice ||
          'No supported JJuma Pay payment method is active for the selected country.',
      );
      return;
    }

    if (!customerName.trim() || !customerEmail.trim() || !customerPhone.trim()) {
      setError('Please enter your full name, email address, and phone number.');
      return;
    }

    setSubmitting(true);
    trackAnalyticsEvent(
      {
        event_type: 'checkout_start',
        item_type: selectedBundle ? 'mega_bundle' : 'product',
        item_id: checkoutItemId,
        item_name: checkoutItemName,
        category: checkoutItemCategory,
        amount: priceInfo.amount ?? undefined,
        currency: priceInfo.currency,
        metadata: {
          payment_method: activeMethodOption.id,
          country_code: capabilities.selectedCountry,
        },
      },
      { flushNow: true },
    );
    try {
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(selectedBundle ? { bundleId: selectedBundle.id } : { packId: checkoutItemId }),
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          customerPhone: customerPhone.trim(),
          paymentMethod: activeMethodOption.id,
          countryCode: capabilities.selectedCountry,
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
          product_id: checkoutItemId,
          ...(selectedBundle ? { bundle_id: selectedBundle.id } : {}),
          item_type: selectedBundle ? 'mega_bundle' : 'product',
          product_name: checkoutItemName,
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
        itemType: selectedBundle ? 'mega_bundle' : 'product',
        productName: checkoutItemName,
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
    setError(null);
  };

  const handleStartDownload = async () => {
    if ((!orderLookup?.downloadUrl && !orderLookup?.directRedirectUrl) || !checkoutItemId) return;
    trackAnalyticsEvent(
      {
        event_type: 'download_click',
        item_type: selectedBundle ? 'mega_bundle' : 'product',
        item_id: checkoutItemId,
        item_name: checkoutItemName,
        category: checkoutItemCategory,
        metadata: result?.order_reference ? { order_reference: result.order_reference } : undefined,
      },
      { flushNow: true },
    );
    await startDownload(
      orderLookup.downloadUrl || '',
      checkoutItemName,
      orderLookup.directRedirectUrl,
    );
  };

  if (catalogLoading && !selectedBundle && !product) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="h-5 w-32 rounded bg-[#171922] animate-pulse" />
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="h-96 rounded-xl border border-[#232734] bg-[#111217] animate-pulse lg:col-span-7" />
          <div className="h-72 rounded-xl border border-[#232734] bg-[#111217] animate-pulse lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (!selectedBundle && !product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="rounded-xl border border-[#232734] bg-[#111217] p-8 text-center">
          <h1 className="font-display text-2xl font-bold text-zinc-100">
            Select a pack to check out
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Choose a music pack, DJ drop, or software license from the catalog, or track an existing
            order.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('music-library')}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              Browse Music Library
            </button>
            <button
              type="button"
              onClick={() => onNavigate('order-status')}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#2A2F3F] bg-[#171922] px-5 py-2.5 text-sm font-semibold text-zinc-200 hover:border-blue-500/50 cursor-pointer"
            >
              Check Existing Order
            </button>
          </div>
        </div>
      </div>
    );
  }

  const coverUrl = sanitizeHttpUrl(
    selectedBundle ? selectedBundle.cover_url : product?.cover,
  );
  const directOrderLink = product ? sanitizeHttpUrl(product.order_link) : '';
  const isDrop = product ? isDjDropsProduct(product) : false;
  const isSoftware = product ? isDjSoftwareProduct(product) : false;
  const currentPaymentStatus: OrderPaymentState = orderLookup?.status || 'pending';
  const hasDeliveryLinks = (orderLookup?.deliveryLinks?.length || 0) > 0;
  const isPaidUnlocked =
    currentPaymentStatus === 'paid' &&
    !orderLookup?.downloadLocked &&
    Boolean(orderLookup?.downloadUrl || orderLookup?.directRedirectUrl || hasDeliveryLinks);
  const hasDownloadFile = orderLookup?.hasDownloadFile !== false || hasDeliveryLinks;
  const hasStorageFile = Boolean(orderLookup?.hasStorageFile);
  const isDriveRedirect = Boolean(orderLookup?.isExternalRedirect || orderLookup?.directRedirectUrl);

  const whatsappContact = buildWhatsAppUrl(
    settings.whatsapp,
    `Hello One Music Store, I want to order "${checkoutItemName}" (${priceInfo.formatted}).`,
  );

  const confirmedWhatsAppUrl = buildPaymentConfirmedWhatsAppUrl(settings.whatsapp, {
    order_reference: result?.order_reference,
    product_name: checkoutItemName,
    amount: orderLookup?.amount ?? priceInfo.amount,
    currency: orderLookup?.currency ?? priceInfo.currency,
    customer_name: orderLookup?.customerName || customerName,
    customer_email: orderLookup?.customerEmail || customerEmail,
    customer_phone: orderLookup?.customerPhone || customerPhone,
  });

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
    currentPaymentStatus === 'failed' ||
    currentPaymentStatus === 'cancelled' ||
    downloadStage === 'error'
      ? 'bg-rose-500'
      : downloadStage === 'completed' || isPaidUnlocked
        ? 'bg-emerald-500'
        : 'bg-blue-500';

  const backTarget: SectionSlug = isBundleItem
    ? 'music-library'
    : isDrop
      ? 'dj-drops'
      : isSoftware
        ? 'dj-software'
        : 'music-library';

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232734] pb-5">
        <div>
          <button
            type="button"
            onClick={() => onNavigate(backTarget)}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Store</span>
          </button>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Checkout
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Secure payment powered by JJuma Pay with webhook-verified instant digital delivery.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <ShieldCheck className="h-4 w-4 text-blue-400" />
          <span>256-bit TLS · Server-verified unlock</span>
        </div>
      </div>

      <div className="mt-7 grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left Column: Unified Regional Payment Selection + Checkout Flow */}
        <div className="space-y-6 lg:col-span-7">
          <section className="rounded-xl border border-[#232734] bg-[#111217] p-5 sm:p-6">
          {result?.success && result.payment_url ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#1D202C] pb-4">
                <div>
                  <p className="text-xs font-medium text-blue-400">Order Tracking &amp; Delivery</p>
                  <h2 className="mt-0.5 font-display text-lg font-semibold text-white">
                    {isPaidUnlocked
                      ? 'Payment Confirmed'
                      : currentPaymentStatus === 'failed'
                        ? 'Payment Failed'
                        : currentPaymentStatus === 'cancelled'
                          ? 'Payment Cancelled'
                          : 'Complete Payment on JJuma Pay'}
                  </h2>
                </div>
                <span className="font-mono-tabular text-xs font-semibold text-zinc-300">
                  {overallProgressPercent}%
                </span>
              </div>

              <div className="rounded-xl border border-[#232734] bg-[#0B0C10] p-4 space-y-3">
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
                      ? isDriveRedirect
                        ? 'Redirecting to Google Drive Pack'
                        : 'Download Complete'
                      : downloadStage === 'downloading'
                        ? 'Downloading Digital Files'
                        : downloadStage === 'preparing'
                          ? 'Preparing Secure Link'
                          : downloadStage === 'error'
                            ? 'Download Error'
                            : isPaidUnlocked
                              ? hasDownloadFile
                                ? 'Payment Verified · Pack Unlocked'
                                : 'Payment Verified · Delivery Pending'
                              : currentPaymentStatus === 'failed'
                                ? 'Payment Failed · Delivery Locked'
                                : currentPaymentStatus === 'cancelled'
                                  ? 'Payment Cancelled · Delivery Locked'
                                  : 'Awaiting JJuma Pay Confirmation'}
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-label="Order verification and download progress"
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
                    3.{' '}
                    {downloadStage === 'completed'
                      ? 'Delivered'
                      : isPaidUnlocked
                        ? 'Unlocked'
                        : 'Locked'}
                  </span>
                </div>

                {downloadStage === 'downloading' && (
                  <p className="font-mono-tabular text-[11px] text-blue-300">
                    Transferred {formatBytes(downloadedBytes)}
                    {totalBytes ? ` of ${formatBytes(totalBytes)}` : ''}
                  </p>
                )}

                {result.order_reference && (
                  <p className="border-t border-[#1D202C] pt-2.5 font-mono-tabular text-xs text-zinc-300">
                    Order Reference: <strong className="text-white">{result.order_reference}</strong>
                  </p>
                )}

                {!isPaidUnlocked && currentPaymentStatus === 'pending' && (
                  <p className="flex items-start gap-1.5 text-xs leading-relaxed text-zinc-400">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>
                      Complete your payment in JJuma Pay. This page checks automatically every 3
                      seconds and unlocks your Google Drive pack as soon as payment is confirmed.
                    </span>
                  </p>
                )}

                {(currentPaymentStatus === 'failed' || currentPaymentStatus === 'cancelled') && (
                  <p className="text-xs leading-relaxed text-rose-300">
                    {currentPaymentStatus === 'failed'
                      ? 'Your mobile money or payment transaction did not go through. No files were unlocked — you can retry below.'
                      : 'This payment was cancelled before completion. Start a fresh checkout attempt when ready.'}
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
                  <p className="rounded-lg border border-[#1D202C] bg-[#111217] p-3 text-xs text-zinc-300 whitespace-pre-wrap">
                    {orderLookup.deliveryInstructions}
                  </p>
                )}
              </div>

              {isPaidUnlocked ? (
                <div className="space-y-3">
                  {hasDeliveryLinks && orderLookup?.deliveryLinks && (
                    <UnlockedDeliveryLinks
                      links={orderLookup.deliveryLinks}
                      itemName={orderLookup.productName || checkoutItemName}
                      itemId={checkoutItemId}
                      itemType={isBundleItem || orderLookup.itemType === 'mega_bundle' ? 'mega_bundle' : 'product'}
                      orderReference={result.order_reference}
                      isMegaBundle={isBundleItem || orderLookup.itemType === 'mega_bundle'}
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
                              item_type: isBundleItem ? 'mega_bundle' : 'product',
                              item_id: checkoutItemId,
                              item_name: checkoutItemName,
                              category: checkoutItemCategory,
                              metadata: result?.order_reference
                                ? { order_reference: result.order_reference }
                                : undefined,
                            },
                            { flushNow: true },
                          )
                        }
                        className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-500"
                      >
                        <ExternalLink className="h-4 w-4" />
                        <span>Open Google Drive Pack</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartDownload}
                        disabled={downloadStage === 'preparing' || downloadStage === 'downloading'}
                        className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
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
                      Payment confirmed! Click the WhatsApp link below with your customer &amp; order
                      details to receive your pack link immediately.
                    </div>
                  )}

                  <a
                    href={confirmedWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25"
                  >
                    <MessageCircle className="h-4 w-4 text-emerald-400" />
                    <span>Send Payment &amp; Customer Details on WhatsApp</span>
                  </a>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {currentPaymentStatus === 'pending' && (
                    <a
                      href={result.payment_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => updatePendingOrder({ opened_gateway_at: Date.now() })}
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
                    >
                      <span>Proceed to JJuma Pay</span>
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => void checkOrderProgress(true)}
                    disabled={checkingStatus}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#2A2F3F] bg-[#171922] px-4 py-2.5 text-xs font-semibold text-zinc-200 hover:border-blue-500/50 disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                    <span>
                      {checkingStatus
                        ? 'Checking JJuma Pay status...'
                        : 'I Paid on JJuma Pay — Verify & Unlock'}
                    </span>
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleResetOrder}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#232734] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-[#171922] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Start New Payment</span>
                </button>
                {result.order_reference && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(
                        'order-status',
                        `ref=${encodeURIComponent(result.order_reference!)}`,
                      )
                    }
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-lg border border-[#232734] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-[#171922] cursor-pointer"
                  >
                    Order Status Page
                  </button>
                )}
              </div>
            </div>
          ) : !priceInfo.hasPrice ? (
            <div className="space-y-4">
              <h2 className="font-display text-lg font-semibold text-white">
                Complete Order
              </h2>
              {directOrderLink ? (
                <>
                  <p className="text-sm text-zinc-300">
                    Continue to JJuma Pay to complete payment for <strong>{checkoutItemName}</strong>,
                    or reach out on WhatsApp if you need assistance.
                  </p>
                  <a
                    href={directOrderLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
                  >
                    <span>Proceed to JJuma Pay</span>
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </>
              ) : (
                <p className="text-sm text-zinc-300">
                  Online checkout requires a configured price for this item. Contact One Music Store
                  on WhatsApp to order directly.
                </p>
              )}
              <a
                href={whatsappContact}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#2A2F3F] bg-[#171922] px-4 py-2.5 text-xs font-semibold text-zinc-200 hover:border-blue-500/50"
              >
                <MessageCircle className="h-4 w-4 text-emerald-400" />
                <span>Order via WhatsApp</span>
              </a>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Step 1: Location-Detected Regional Payment Options */}
              <div>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2
                      id="supported-payment-methods-heading"
                      className="font-display text-base font-semibold text-white"
                    >
                      1. Payment Methods ·{' '}
                      {capabilities?.countryName || detectedLocation.countryName || 'Detecting region...'}
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {capabilities ? (
                        capabilities.selectedCountry === capabilities.detectedCountry ? (
                          <>
                            Showing methods active in{' '}
                            <span className="text-zinc-200">{capabilities.countryName}</span> (
                            {formatRegionSourceLabel(detectedLocation.source)} · {capabilities.currency})
                          </>
                        ) : (
                          <>
                            Viewing <span className="text-zinc-200">{capabilities.countryName}</span>{' '}
                            ({capabilities.currency})
                            <span aria-hidden="true"> · </span>
                            <button
                              type="button"
                              onClick={() => {
                                setManualCountryOverride(null);
                                setError(null);
                              }}
                              className="text-blue-400 hover:text-blue-300 underline cursor-pointer"
                            >
                              Use detected ({getCountryDisplayName(capabilities.detectedCountry)})
                            </button>
                          </>
                        )
                      ) : (
                        'Detecting your region and loading supported JJuma Pay options...'
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Globe
                      className={`h-4 w-4 ${userRegion.isDetecting ? 'animate-pulse text-blue-400' : 'text-zinc-400'}`}
                      aria-hidden="true"
                    />
                    <label htmlFor="checkout-region-select" className="sr-only">
                      Select country or region
                    </label>
                    <select
                      id="checkout-region-select"
                      value={selectedCountry || capabilities?.selectedCountry || 'UG'}
                      onChange={(e) => handleCountryChange(e.target.value)}
                      disabled={capabilitiesLoading}
                      className="h-9 rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-2.5 text-xs font-medium text-zinc-100 focus:border-blue-500 focus:outline-none"
                    >
                      {(capabilities?.allCountryOptions || [
                        { code: 'UG', name: 'Uganda', currency: 'UGX', checkoutAvailable: true },
                      ]).map((country) => (
                        <option key={country.code} value={country.code}>
                          {country.name} ({country.currency})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setManualCountryOverride(null);
                        userRegion.refreshRegion();
                      }}
                      disabled={userRegion.isDetecting || capabilitiesLoading}
                      title="Re-detect location via IP lookup"
                      aria-label="Re-detect location via IP lookup"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#2A2F3F] bg-[#0B0C10] text-zinc-300 transition-colors hover:border-blue-500/50 hover:text-white disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${userRegion.isDetecting ? 'animate-spin text-blue-400' : ''}`}
                      />
                    </button>
                  </div>
                </div>

                {capabilitiesLoading ? (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div className="h-[76px] rounded-xl border border-[#232734] bg-[#0B0C10] animate-pulse" />
                    <div className="h-[76px] rounded-xl border border-[#232734] bg-[#0B0C10] animate-pulse" />
                  </div>
                ) : capabilities &&
                  capabilities.checkoutAvailable &&
                  visibleRegionalMethods.length > 0 ? (
                  <div
                    role="radiogroup"
                    aria-labelledby="supported-payment-methods-heading"
                    className="mt-4 grid gap-3 sm:grid-cols-2"
                  >
                    {visibleRegionalMethods.map((method) => {
                      const isSelected = activeMethodOption?.id === method.id;
                      return (
                        <button
                          key={method.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => setSelectedMethod(method.id)}
                          className={`flex min-h-[76px] items-center gap-3.5 rounded-xl border p-3.5 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                            isSelected
                              ? 'border-blue-500 bg-blue-500/12 ring-1 ring-blue-500/40'
                              : 'border-[#2B3142] bg-[#0B0C10] hover:border-blue-500/50'
                          }`}
                        >
                          <PaymentMethodLogo id={method.id} className="h-9 w-14 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold text-white">
                                {method.name}
                              </span>
                            </div>
                            <span className="mt-0.5 block text-[11px] leading-snug text-zinc-400">
                              {method.subtitle}
                            </span>
                            <span className="mt-1 block text-[10px] font-medium text-emerald-400">
                              {isSelected
                                ? `Selected · Supported in ${capabilities.countryName}`
                                : `Supported in ${capabilities.countryName}`}
                            </span>
                          </div>
                          <span
                            aria-hidden="true"
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              isSelected
                                ? 'border-blue-400 bg-blue-500'
                                : 'border-zinc-600 bg-transparent'
                            }`}
                          >
                            {isSelected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-3">
                    <p className="text-xs leading-relaxed text-amber-200">
                      {capabilities?.notice ||
                        'No local payment methods are active on JJuma Pay for this country yet.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(capabilities?.supportedCountries || []).map((sc) => (
                        <button
                          key={sc.code}
                          type="button"
                          onClick={() => handleCountryChange(sc.code)}
                          className="inline-flex min-h-[38px] items-center justify-center rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
                        >
                          Switch to {sc.name} ({sc.currency})
                        </button>
                      ))}
                      <a
                        href={whatsappContact}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-blue-500/50"
                      >
                        <MessageCircle className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Order on WhatsApp</span>
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {/* Step 2: Customer Details */}
              <div className="border-t border-[#1D202C] pt-5 space-y-4">
                <h2 className="font-display text-base font-semibold text-white">
                  2. Your Delivery Details
                </h2>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="checkout-page-name"
                      className="block text-xs font-medium text-zinc-300"
                    >
                      Full name
                    </label>
                    <input
                      id="checkout-page-name"
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="DJ / Customer name"
                      className="mt-1.5 h-11 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="checkout-page-phone"
                      className="block text-xs font-medium text-zinc-300"
                    >
                      {activeMethodOption?.category === 'card'
                        ? 'Phone number'
                        : `${activeMethodOption?.name || 'Mobile Money'} number`}
                    </label>
                    <input
                      id="checkout-page-phone"
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder={capabilities?.phoneExample || '+256 760 000 000'}
                      className="mt-1.5 h-11 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="checkout-page-email"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    Email address (verifies your purchase &amp; download access)
                  </label>
                  <input
                    id="checkout-page-email"
                    type="email"
                    required
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1.5 h-11 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>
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
                disabled={submitting || !capabilities?.checkoutAvailable || !activeMethodOption}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Connecting to JJuma Pay...</span>
                  </>
                ) : activeMethodOption ? (
                  <span>
                    Pay {priceInfo.formatted} with {activeMethodOption.name}
                  </span>
                ) : (
                  <span>Select a Supported Country to Continue</span>
                )}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-blue-400" />
                  Webhook verified before unlocking Google Drive pack
                </span>
                <a
                  href={whatsappContact}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-zinc-400 hover:text-zinc-200 underline"
                >
                  Need help ordering?
                </a>
              </div>
            </form>
          )}
          </section>
        </div>

        {/* Right Column: Order Summary */}
        <aside className="rounded-xl border border-[#232734] bg-[#111217] p-5 sm:p-6 lg:col-span-5 lg:sticky lg:top-24">
          <div className="overflow-hidden rounded-lg border border-[#232734] bg-[#0B0C10]">
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={`${checkoutItemName} artwork`}
                referrerPolicy="no-referrer"
                className="aspect-[4/3] w-full object-cover"
              />
            ) : (
              <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 text-blue-400">
                {selectedBundle ? (
                  <Layers className="h-8 w-8" />
                ) : isDrop ? (
                  <Mic2 className="h-8 w-8" />
                ) : isSoftware ? (
                  <Monitor className="h-8 w-8" />
                ) : (
                  <Disc3 className="h-8 w-8" />
                )}
                <span className="text-xs text-zinc-400">
                  {selectedBundle ? 'Mega Bundle' : product?.category || 'Music Pack'}
                </span>
              </div>
            )}
          </div>

          <div className="mt-4">
            <div className="flex items-center gap-2 text-xs font-medium text-blue-400">
              <span>{selectedBundle ? 'Mega Bundle' : product?.category || 'Music Pack'}</span>
              {selectedBundle ? (
                <>
                  <span aria-hidden="true" className="text-zinc-600">
                    ·
                  </span>
                  <span className="tabular-nums text-zinc-400">
                    {selectedBundle.link_count}{' '}
                    {selectedBundle.link_count === 1 ? 'Folder' : 'Folders'}
                  </span>
                </>
              ) : (
                typeof product?.track_count === 'number' &&
                product.track_count > 0 && (
                  <>
                    <span aria-hidden="true" className="text-zinc-600">
                      ·
                    </span>
                    <span className="tabular-nums text-zinc-400">{product.track_count} Tracks</span>
                  </>
                )
              )}
            </div>

            <h2 className="mt-1 font-display text-lg font-semibold text-white">
              {checkoutItemName}
            </h2>

            {(selectedBundle?.description || product?.description) && (
              <p className="mt-2 text-xs leading-relaxed text-zinc-400 line-clamp-3">
                {selectedBundle?.description || product?.description}
              </p>
            )}
          </div>

          <div className="mt-5 space-y-2.5 border-t border-[#1D202C] pt-4 text-sm">
            <div className="flex items-center justify-between text-zinc-400">
              <span>{selectedBundle ? 'Bundle price' : 'Pack price'}</span>
              <span className="font-mono-tabular text-zinc-200">{priceInfo.formatted}</span>
            </div>
            <div className="flex items-center justify-between text-zinc-400">
              <span>Delivery</span>
              <span className="text-emerald-400 font-medium">
                {selectedBundle
                  ? `${selectedBundle.link_count} Google Drive ${
                      selectedBundle.link_count === 1 ? 'link' : 'links'
                    }`
                  : 'Instant digital link'}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-[#1D202C] pt-3">
              <span className="font-semibold text-white">Total due</span>
              <span className="font-mono-tabular text-xl font-bold text-blue-400">
                {priceInfo.formatted}
              </span>
            </div>
          </div>

          <div className="mt-5 rounded-lg border border-[#1D202C] bg-[#0B0C10] p-3.5 text-xs text-zinc-400 space-y-1.5">
            <p className="font-semibold text-zinc-200">How instant delivery works</p>
            <p>1. Pay securely using your regional JJuma Pay payment option.</p>
            <p>2. JJuma Pay confirms payment with our backend webhook.</p>
            <p>
              3.{' '}
              {selectedBundle
                ? 'All included Google Drive folder links & copy buttons unlock right on screen.'
                : 'Your verified Google Drive download & copy links unlock right on screen.'}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
