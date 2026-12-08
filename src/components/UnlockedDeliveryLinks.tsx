import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Copy, ExternalLink, FolderDown } from 'lucide-react';
import { trackAnalyticsEvent } from '../lib/analytics';
import { sanitizeHttpUrl } from '../lib/supabase';
import type { DeliveryLinkItem } from '../types/store';

interface UnlockedDeliveryLinksProps {
  links: DeliveryLinkItem[];
  itemName?: string | null;
  itemId?: string | null;
  itemType?: 'product' | 'mega_bundle';
  orderReference?: string | null;
  isMegaBundle?: boolean;
  compact?: boolean;
}

export function UnlockedDeliveryLinks({
  links,
  itemName,
  itemId,
  itemType,
  orderReference,
  isMegaBundle = false,
  compact = false,
}: UnlockedDeliveryLinksProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [manualFallbackId, setManualFallbackId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const resolvedItemType: 'product' | 'mega_bundle' =
    itemType || (isMegaBundle ? 'mega_bundle' : 'product');

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const validLinks = links
    .map((item, idx) => {
      const safeUrl = sanitizeHttpUrl(item.url);
      if (!safeUrl) return null;
      return {
        id: item.id || `delivery-link-${idx + 1}`,
        name: String(item.name || '').trim() || `Google Drive Folder ${idx + 1}`,
        url: safeUrl,
      };
    })
    .filter((entry): entry is { id: string; name: string; url: string } => Boolean(entry));

  if (validLinks.length === 0) return null;

  const handleDownloadLinkClick = (link: { id: string; name: string }) => {
    trackAnalyticsEvent(
      {
        event_type: 'download_click',
        item_type: resolvedItemType,
        item_id: itemId || undefined,
        item_name: itemName || undefined,
        link_id: link.id,
        link_name: link.name,
        category: isMegaBundle ? 'Mega Bundle' : undefined,
        metadata: orderReference ? { order_reference: orderReference } : undefined,
      },
      { flushNow: true },
    );

    if (isMegaBundle || resolvedItemType === 'mega_bundle') {
      trackAnalyticsEvent(
        {
          event_type: 'bundle_folder_click',
          item_type: 'mega_bundle',
          item_id: itemId || undefined,
          item_name: itemName || undefined,
          link_id: link.id,
          link_name: link.name,
          category: 'Mega Bundle',
          metadata: orderReference ? { order_reference: orderReference } : undefined,
        },
        { flushNow: true },
      );
    }
  };

  const handleCopy = async (link: { id: string; name: string; url: string }) => {
    const rowId = link.id;
    const url = link.url;
    trackAnalyticsEvent(
      {
        event_type: 'copy_link_click',
        item_type: resolvedItemType,
        item_id: itemId || undefined,
        item_name: itemName || undefined,
        link_id: link.id,
        link_name: link.name,
        category: isMegaBundle ? 'Mega Bundle' : undefined,
        metadata: orderReference ? { order_reference: orderReference } : undefined,
      },
      { flushNow: true },
    );

    let copied = false;

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.setAttribute('readonly', 'true');
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        textarea.style.top = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = document.execCommand('copy');
        textarea.remove();
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setManualFallbackId(null);
      setCopiedId(rowId);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopiedId((prev) => (prev === rowId ? null : prev));
      }, 2500);
    } else {
      setManualFallbackId((prev) => (prev === rowId ? null : rowId));
    }
  };

  return (
    <div className="rounded-xl border border-emerald-500/35 bg-[#0A1310] p-4 space-y-3.5">
      <div className="flex items-start gap-2.5 border-b border-emerald-500/20 pb-3">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
        <div className="min-w-0">
          <h3 className="font-display text-sm sm:text-base font-bold text-white">
            {isMegaBundle
              ? 'Your Mega Bundle — Payment Successful'
              : 'Payment Successful — Download Links'}
          </h3>
          <p className="mt-0.5 text-xs text-emerald-200/80">
            {itemName ? (
              <>
                <strong className="text-white">{itemName}</strong> ·{' '}
              </>
            ) : null}
            {validLinks.length} {validLinks.length === 1 ? 'link unlocked' : 'links unlocked'}
          </p>
        </div>
      </div>

      <ul className="space-y-2.5">
        {validLinks.map((item, idx) => {
          const isCopied = copiedId === item.id;
          const showManual = manualFallbackId === item.id;
          return (
            <li
              key={item.id}
              className="rounded-lg border border-[#232B38] bg-[#11151E] p-3 transition-colors"
            >
              <div
                className={`flex gap-3 ${
                  compact
                    ? 'flex-col'
                    : 'flex-col sm:flex-row sm:items-center sm:justify-between'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-blue-500/25 bg-blue-500/10 text-xs font-semibold text-blue-400">
                    {validLinks.length > 1 ? idx + 1 : <FolderDown className="h-3.5 w-3.5" />}
                  </span>
                  <span className="truncate text-sm font-semibold text-zinc-100" title={item.name}>
                    {item.name}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => handleDownloadLinkClick(item)}
                    className="inline-flex min-h-[40px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopy(item)}
                    aria-label={`Copy link for ${item.name}`}
                    className={`inline-flex min-h-[40px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                      isCopied
                        ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                        : 'border-[#2A3244] bg-[#171C28] text-zinc-100 hover:border-blue-500/60 hover:text-white'
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Link copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-blue-400" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {showManual && (
                <div className="mt-2.5 space-y-1 border-t border-[#1D2432] pt-2">
                  <p className="text-[11px] text-amber-300">
                    Clipboard access is blocked here — select and copy this URL manually:
                  </p>
                  <input
                    type="text"
                    readOnly
                    value={item.url}
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.currentTarget.select()}
                    aria-label={`Manual copy URL for ${item.name}`}
                    className="w-full rounded-md border border-[#2A3244] bg-[#0B0C10] px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
