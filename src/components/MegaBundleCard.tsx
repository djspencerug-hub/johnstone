import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Layers } from 'lucide-react';
import { trackAnalyticsEvent } from '../lib/analytics';
import { formatUgx } from '../lib/megaBundles';
import { sanitizeHttpUrl } from '../lib/supabase';
import type { MegaBundlePublic } from '../types/store';

interface MegaBundleCardProps {
  bundle: MegaBundlePublic;
  onOrder: (bundle: MegaBundlePublic) => void;
  index?: number;
}

export function MegaBundleCard({ bundle, onOrder, index = 0 }: MegaBundleCardProps) {
  const prefersReducedMotion = useReducedMotion();
  const [imgFailed, setImgFailed] = useState(false);
  const cardRef = useRef<HTMLElement | null>(null);
  const coverUrl = sanitizeHttpUrl(bundle.cover_url);
  const folderCount = Math.max(0, Number(bundle.link_count || 0));

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          trackAnalyticsEvent({
            event_type: 'product_impression',
            item_type: 'mega_bundle',
            item_id: bundle.id,
            item_name: bundle.name,
            category: 'Mega Bundle',
          });
          observer.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [bundle.id, bundle.name]);

  const handleOrderClick = () => {
    trackAnalyticsEvent(
      {
        event_type: 'product_click',
        item_type: 'mega_bundle',
        item_id: bundle.id,
        item_name: bundle.name,
        category: 'Mega Bundle',
        amount: bundle.price_ugx,
        currency: 'UGX',
      },
      { flushNow: true },
    );
    trackAnalyticsEvent(
      {
        event_type: 'buy_now_click',
        item_type: 'mega_bundle',
        item_id: bundle.id,
        item_name: bundle.name,
        category: 'Mega Bundle',
        amount: bundle.price_ugx,
        currency: 'UGX',
      },
      { flushNow: true },
    );
    onOrder(bundle);
  };

  return (
    <motion.article
      ref={cardRef}
      initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
      whileInView={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
      whileHover={prefersReducedMotion ? undefined : { y: -2 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{
        duration: 0.3,
        ease: [0.22, 1, 0.36, 1],
        delay: prefersReducedMotion ? 0 : Math.min(index, 6) * 0.045,
      }}
      className="group flex flex-col overflow-hidden rounded-xl border border-[#232734] bg-[#111217] transition-colors duration-200 hover:border-blue-500/40"
    >
      {/* Cover / Artwork Area */}
      <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-[#232734] bg-[#171922]">
        {coverUrl && !imgFailed ? (
          <img
            src={coverUrl}
            alt={`${bundle.name} bundle artwork`}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#141926] via-[#11131B] to-[#0D1017] p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-blue-500/25 bg-blue-500/10 text-blue-400">
              <Layers className="h-6 w-6" />
            </div>
            <span className="max-w-[20ch] truncate font-display text-xs font-medium tracking-wide text-zinc-400">
              Mega Bundle
            </span>
          </div>
        )}
      </div>

      {/* Card Body */}
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center gap-2 text-xs font-medium text-blue-400">
          <span className="truncate">Mega Bundle</span>
          {folderCount > 0 && (
            <>
              <span aria-hidden="true" className="text-zinc-600">
                ·
              </span>
              <span className="tabular-nums text-zinc-400">
                {folderCount} {folderCount === 1 ? 'Folder' : 'Folders'}
              </span>
            </>
          )}
        </div>

        <h3 className="mt-1.5 font-display text-lg font-semibold leading-snug text-zinc-100">
          {bundle.name}
        </h3>

        <p className="mt-2 flex-1 text-sm leading-relaxed text-zinc-400 line-clamp-3">
          {bundle.description?.trim() ||
            'Custom curated multi-folder DJ music bundle delivered instantly after payment.'}
        </p>

        <div className="mt-5 flex items-center justify-between gap-4 border-t border-[#1D202C] pt-4">
          <div className="min-w-0">
            <span className="block text-[11px] text-zinc-500">Bundle Price</span>
            <span className="font-mono-tabular text-base font-semibold text-zinc-100">
              {formatUgx(bundle.price_ugx)}
            </span>
          </div>

          <button
            type="button"
            onClick={handleOrderClick}
            className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            Buy Now
          </button>
        </div>
      </div>
    </motion.article>
  );
}
