import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Disc3, Loader2, Mic2, Monitor, Pause, Play, AlertCircle } from 'lucide-react';
import { useAudioPlayer } from '../context/AudioContext';
import { trackAnalyticsEvent } from '../lib/analytics';
import {
  isDjDropsProduct,
  isDjSoftwareProduct,
  parsePriceInfo,
  sanitizeHttpUrl,
} from '../lib/supabase';
import type { Product } from '../types/store';

interface ProductCardProps {
  product: Product;
  onOrder: (product: Product) => void;
  index?: number;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function ProductCard({ product, onOrder, index = 0 }: ProductCardProps) {
  const prefersReducedMotion = useReducedMotion();
  const { currentTrack, isPlaying, isLoading, error, currentTime, duration, playTrack, seek } =
    useAudioPlayer();
  const [imgFailed, setImgFailed] = useState(false);
  const cardRef = useRef<HTMLElement | null>(null);

  const coverUrl = sanitizeHttpUrl(product.cover);
  const audioUrl = sanitizeHttpUrl(product.audio_url);
  const isDrop = isDjDropsProduct(product);
  const isSoftware = isDjSoftwareProduct(product);
  const priceInfo = parsePriceInfo(product.price, product.usd_price);
  const orderingEnabled = product.ordering_enabled !== false;

  const isThisTrack = currentTrack?.id === product.id;
  const isThisPlaying = isThisTrack && isPlaying;
  const isThisLoading = isThisTrack && isLoading;
  const hasTrackError = isThisTrack && Boolean(error);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          trackAnalyticsEvent({
            event_type: 'product_impression',
            item_type: 'product',
            item_id: product.id,
            item_name: product.name,
            category: product.category,
          });
          observer.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [product.id, product.name, product.category]);

  const handleToggleAudio = () => {
    if (!audioUrl) return;
    if (!isThisPlaying) {
      trackAnalyticsEvent({
        event_type: 'audio_preview',
        item_type: 'product',
        item_id: product.id,
        item_name: product.name,
        category: product.category,
      });
    }
    playTrack({
      id: product.id,
      title: product.name,
      subtitle: product.category,
      url: audioUrl,
      cover: coverUrl,
    });
  };

  const handleOrderClick = () => {
    trackAnalyticsEvent(
      {
        event_type: 'product_click',
        item_type: 'product',
        item_id: product.id,
        item_name: product.name,
        category: product.category,
        amount: priceInfo.amount ?? undefined,
        currency: priceInfo.currency,
      },
      { flushNow: true },
    );
    trackAnalyticsEvent(
      {
        event_type: 'buy_now_click',
        item_type: 'product',
        item_id: product.id,
        item_name: product.name,
        category: product.category,
        amount: priceInfo.amount ?? undefined,
        currency: priceInfo.currency,
      },
      { flushNow: true },
    );
    onOrder(product);
  };

  const progressPct =
    isThisTrack && duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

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
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#171922] border-b border-[#232734]">
        {coverUrl && !imgFailed ? (
          <img
            src={coverUrl}
            alt={`${product.name} cover artwork`}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#141926] via-[#11131B] to-[#0D1017] p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-blue-500/25 bg-blue-500/10 text-blue-400">
              {isDrop ? (
                <Mic2 className="h-6 w-6" />
              ) : isSoftware ? (
                <Monitor className="h-6 w-6" />
              ) : (
                <Disc3 className="h-6 w-6" />
              )}
            </div>
            <span className="max-w-[18ch] truncate font-display text-xs font-medium tracking-wide text-zinc-400">
              {product.category}
            </span>
          </div>
        )}
      </div>

      {/* Card Body */}
      <div className="flex flex-1 flex-col p-5">
        {/* Clean unboxed metadata row */}
        <div className="flex items-center gap-2 text-xs font-medium text-blue-400">
          <span className="truncate">{product.category || 'Music Pack'}</span>
          {typeof product.track_count === 'number' && product.track_count > 0 && (
            <>
              <span aria-hidden="true" className="text-zinc-600">
                ·
              </span>
              <span className="tabular-nums text-zinc-400">{product.track_count} Tracks</span>
            </>
          )}
        </div>

        <h3 className="mt-1.5 font-display text-lg font-semibold leading-snug text-zinc-100">
          {product.name}
        </h3>

        <p className="mt-2 flex-1 text-sm leading-relaxed text-zinc-400 line-clamp-3">
          {product.description?.trim() ||
            (isDrop
              ? 'Custom DJ drop / voiceover package.'
              : isSoftware
                ? 'Authorized DJ software digital license & access.'
                : 'Curated DJ collection ready for live performance.')}
        </p>

        {/* Inline Audio Preview Control (for DJ Drops or any product with preview audio) */}
        {(audioUrl || isDrop) && (
          <div className="mt-4 rounded-lg border border-[#232734] bg-[#0C0D12] p-3">
            {audioUrl ? (
              <div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleToggleAudio}
                    aria-label={isThisPlaying ? `Pause ${product.name}` : `Play ${product.name}`}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white transition-colors hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                  >
                    {isThisLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : isThisPlaying ? (
                      <Pause className="h-4 w-4" />
                    ) : (
                      <Play className="h-4 w-4 translate-x-0.5" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-medium text-zinc-200">
                        {isThisPlaying ? 'Playing preview' : 'Audio preview'}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-zinc-400">
                        {isThisTrack ? `${formatTime(currentTime)} / ${formatTime(duration)}` : 'MP3 / WAV'}
                      </span>
                    </div>

                    <div
                      role="slider"
                      tabIndex={isThisTrack && duration > 0 ? 0 : -1}
                      aria-label="Audio preview progress"
                      aria-valuemin={0}
                      aria-valuemax={duration || 100}
                      aria-valuenow={isThisTrack ? Math.round(currentTime) : 0}
                      onClick={(e) => {
                        if (!isThisTrack || duration <= 0) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        seek(ratio * duration);
                      }}
                      className="mt-2 h-1.5 w-full cursor-pointer overflow-hidden rounded-full bg-[#232734]"
                    >
                      <div
                        className="h-full bg-blue-500 transition-[width] duration-100"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {hasTrackError && (
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-rose-400" role="alert">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{error}</span>
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">Audio preview will be available soon.</p>
            )}
          </div>
        )}

        {/* Price + Order Action */}
        <div className="mt-5 flex items-center justify-between gap-4 border-t border-[#1D202C] pt-4">
          <div className="min-w-0">
            <span className="block text-[11px] text-zinc-500">Price</span>
            <span className="font-mono-tabular text-base font-semibold text-zinc-100">
              {priceInfo.formatted}
            </span>
          </div>

          <button
            type="button"
            disabled={!orderingEnabled}
            onClick={handleOrderClick}
            className={`inline-flex min-h-[40px] items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
              orderingEnabled
                ? 'bg-blue-600 text-white hover:bg-blue-500 cursor-pointer'
                : 'bg-[#1A1D27] text-zinc-500 cursor-not-allowed'
            }`}
          >
            {orderingEnabled ? 'Download Now' : 'Unavailable'}
          </button>
        </div>
      </div>
    </motion.article>
  );
}
