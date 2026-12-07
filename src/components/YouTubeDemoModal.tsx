import React, { useEffect, useMemo, useRef } from 'react';
import { AlertCircle, Film, X } from 'lucide-react';
import { useAudioPlayer } from '../context/AudioContext';
import { parseYouTubeUrl } from '../lib/youtube';
import type { Product } from '../types/store';

interface YouTubeDemoModalProps {
  product: Product | null;
  onClose: () => void;
}

export function YouTubeDemoModal({ product, onClose }: YouTubeDemoModalProps) {
  const { pause } = useAudioPlayer();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const parsed = useMemo(
    () => parseYouTubeUrl(product?.youtube_demo_url),
    [product?.youtube_demo_url],
  );

  // Stop any playing inline audio preview when the YouTube demo modal opens
  useEffect(() => {
    if (!product) return;
    pause();
  }, [product, pause]);

  // Manage body scroll lock, Escape key handling, and focus restoration
  useEffect(() => {
    if (!product) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
    };
  }, [product, onClose]);

  // Unmount cleanly on close so YouTube playback stops and iframe resources are released
  if (!product) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="yt-demo-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6 backdrop-blur-sm"
    >
      <div className="w-full max-w-3xl overflow-hidden rounded-2xl border border-[#232734] bg-[#111217] shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-[#232734] px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-blue-400">
              {product.category || 'Music Pack'} · Pack Demo Preview
            </p>
            <h2
              id="yt-demo-title"
              className="truncate font-display text-base sm:text-lg font-bold text-zinc-100"
            >
              {product.name}
            </h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close YouTube demo player"
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3 py-2 text-xs font-semibold text-zinc-200 transition-colors hover:border-blue-500/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 cursor-pointer"
          >
            <X className="h-4 w-4" />
            <span>Close</span>
          </button>
        </div>

        <div className="bg-[#09090B] p-3 sm:p-5">
          {parsed.status === 'valid' && parsed.embedUrl ? (
            <div className="aspect-video w-full overflow-hidden rounded-xl border border-[#232734] bg-black">
              <iframe
                key={`${product.id}:${parsed.embedUrl}`}
                src={parsed.embedUrl}
                title={`${product.name} YouTube demo`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="h-full w-full border-0"
              />
            </div>
          ) : (
            <div className="flex aspect-video w-full flex-col items-center justify-center rounded-xl border border-[#232734] bg-[#0D0F15] p-6 text-center">
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-full border ${
                  parsed.status === 'invalid'
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                    : 'border-blue-500/30 bg-blue-500/10 text-blue-400'
                }`}
              >
                {parsed.status === 'invalid' ? (
                  <AlertCircle className="h-6 w-6" />
                ) : (
                  <Film className="h-6 w-6" />
                )}
              </div>
              <h3 className="mt-4 font-display text-base font-semibold text-zinc-100">
                {parsed.status === 'invalid'
                  ? 'Demo video unavailable'
                  : 'Demo video coming soon'}
              </h3>
              <p className="mt-2 max-w-md text-sm text-zinc-400">
                {parsed.status === 'invalid'
                  ? parsed.error ||
                    'This pack demo link could not be loaded. Contact support or check back shortly.'
                  : 'A YouTube video demo has not been added for this music pack yet. You can still inspect the pack details or check back soon.'}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-5 inline-flex min-h-[38px] items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 cursor-pointer"
              >
                Return to Music Library
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
