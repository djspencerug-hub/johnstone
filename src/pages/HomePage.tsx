import React from 'react';
import { ArrowRight, Disc3, ExternalLink, Mic2, Monitor, MessageCircle } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  buildWhatsAppUrl,
  isDjDropsProduct,
  isDjSoftwareProduct,
  isMusicLibraryProduct,
  matchesProductSearch,
  sanitizeHttpUrl,
} from '../lib/supabase';
import heroDjStudioImg from '../assets/images/hero_dj_studio_1795917097677.jpg';
import { MegaBundleCard } from '../components/MegaBundleCard';
import { ProductCard } from '../components/ProductCard';
import { normalizeSortMode, sortCatalogProducts, sortMegaBundles } from '../lib/popularity';
import type { MegaBundlePublic, Product, SectionSlug } from '../types/store';

interface HomePageProps {
  onNavigate: (route: SectionSlug) => void;
  onOrder: (product: Product) => void;
  onOrderBundle?: (bundle: MegaBundlePublic) => void;
}

export function HomePage({ onNavigate, onOrder, onOrderBundle }: HomePageProps) {
  const {
    products,
    megaBundles,
    settings,
    loading,
    error,
    searchQuery,
    setSearchQuery,
    refreshStore,
  } = useStore();

  const published = products.filter((p) => p.published);
  const libraryProducts = published.filter(isMusicLibraryProduct);
  const hasGlobalSearch = Boolean(searchQuery.trim());
  const matchingProducts = hasGlobalSearch
    ? published.filter((p) => matchesProductSearch(p, searchQuery))
    : published;

  const dropsCount = matchingProducts.filter(isDjDropsProduct).length;
  const libraryCount = matchingProducts.filter(isMusicLibraryProduct).length;
  const softwareCount = matchingProducts.filter(isDjSoftwareProduct).length;

  const defaultSortMode = normalizeSortMode(settings.default_sort_mode);
  const gq = searchQuery.trim().toLowerCase();
  const displayedBundles = sortMegaBundles(
    megaBundles.filter((b) => {
      if (!b.is_active || !b.show_on_storefront || b.price_ugx <= 0 || b.link_count <= 0) {
        return false;
      }
      if (!hasGlobalSearch) return true;
      return `${b.name} ${b.description} mega bundle`.toLowerCase().includes(gq);
    }),
    defaultSortMode,
  );

  const displayedProducts = sortCatalogProducts(
    hasGlobalSearch ? matchingProducts : libraryProducts,
    defaultSortMode,
  );
  const previewUrl = sanitizeHttpUrl(settings.preview_link);
  const showPreview = settings.preview_enabled && Boolean(previewUrl);
  const whatsappUrl = buildWhatsAppUrl(
    settings.whatsapp,
    'Hello One Music Store, I would like to ask about your music packs and DJ services.',
  );

  return (
    <div>
      {/* Hero Banner */}
      <section className="relative overflow-hidden border-b border-[#232734]">
        <div className="absolute inset-0">
          <img
            src={heroDjStudioImg}
            alt="One Music Store professional DJ mixing console and production studio"
            className="h-full w-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#09090B] via-[#09090B]/85 to-[#09090B]/45" />
        </div>

        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-widest text-blue-400 uppercase">
              One Music Store · One Spencer
            </p>
            <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-white sm:text-5xl leading-[1.1]">
              Your sound. Your next crowd mover.
            </h1>
            <p className="mt-4 text-base leading-relaxed text-zinc-300 sm:text-lg">
              Curated DJ music packs, custom DJ drops &amp; voiceovers, and authorized DJ software
              built for working selectors and producers.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('music-library')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 cursor-pointer"
              >
                <span>Explore Music Library</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('dj-drops')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#2C3244] bg-[#111217]/90 px-5 py-2.5 text-sm font-semibold text-zinc-100 transition-colors hover:border-blue-500/60 hover:text-white cursor-pointer"
              >
                <span>Preview DJ Drops</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Three Store Departments */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-6 md:grid-cols-3">
          <button
            type="button"
            onClick={() => onNavigate('dj-drops')}
            className="group flex flex-col justify-between rounded-xl border border-[#232734] bg-[#111217] p-6 text-left transition-colors hover:border-blue-500/50 cursor-pointer"
          >
            <div>
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-blue-600/15 text-blue-400">
                <Mic2 className="h-5 w-5" />
              </div>
              <h2 className="mt-4 font-display text-lg font-semibold text-zinc-100">
                DJ Drops &amp; Voiceovers
              </h2>
              <p className="mt-2 text-sm text-zinc-400">
                Studio-voiced tags, intros, and custom drops with instant audio previews.
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between border-t border-[#1D202C] pt-4 text-xs font-medium text-blue-400">
              <span className="tabular-nums">
                {loading ? 'Loading...' : `${dropsCount} ${dropsCount === 1 ? 'package' : 'packages'}`}
              </span>
              <span className="inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                Open <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('music-library')}
            className="group flex flex-col justify-between rounded-xl border border-[#232734] bg-[#111217] p-6 text-left transition-colors hover:border-blue-500/50 cursor-pointer"
          >
            <div>
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-blue-600/15 text-blue-400">
                <Disc3 className="h-5 w-5" />
              </div>
              <h2 className="mt-4 font-display text-lg font-semibold text-zinc-100">
                Music Library
              </h2>
              <p className="mt-2 text-sm text-zinc-400">
                Afrobeats, Amapiano, Dancehall, Reggae, Hip-Hop, R&amp;B, and extended DJ collections.
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between border-t border-[#1D202C] pt-4 text-xs font-medium text-blue-400">
              <span className="tabular-nums">
                {loading
                  ? 'Loading...'
                  : `${libraryCount} ${libraryCount === 1 ? 'pack' : 'packs'}`}
              </span>
              <span className="inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                Open <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('dj-software')}
            className="group flex flex-col justify-between rounded-xl border border-[#232734] bg-[#111217] p-6 text-left transition-colors hover:border-blue-500/50 cursor-pointer"
          >
            <div>
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-blue-600/15 text-blue-400">
                <Monitor className="h-5 w-5" />
              </div>
              <h2 className="mt-4 font-display text-lg font-semibold text-zinc-100">
                DJ Software
              </h2>
              <p className="mt-2 text-sm text-zinc-400">
                Authorized DJ utilities, performance tools, and digital software resources.
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between border-t border-[#1D202C] pt-4 text-xs font-medium text-blue-400">
              <span className="tabular-nums">
                {loading
                  ? 'Loading...'
                  : `${softwareCount} ${softwareCount === 1 ? 'listing' : 'listings'}`}
              </span>
              <span className="inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                Open <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>
        </div>

        {/* Optional Free Preview Folder Banner */}
        {showPreview && (
          <div className="mt-8 flex flex-col items-start justify-between gap-4 rounded-xl border border-blue-500/30 bg-[#111520] p-6 sm:flex-row sm:items-center">
            <div>
              <p className="text-xs font-semibold text-blue-400">Free Sample Folder</p>
              <h2 className="mt-1 font-display text-lg font-semibold text-zinc-100">
                Preview sample tracks before purchasing
              </h2>
              <p className="mt-1 text-sm text-zinc-400">
                Listen to quality samples from our live library via our public preview folder.
              </p>
            </div>
            <a
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
            >
              <span>Open Free Preview</span>
              <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        )}
      </section>

      {/* Music Library Catalog / Global Search Results */}
      <section id="catalog-results" className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#232734] pb-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-zinc-100">
              {hasGlobalSearch ? 'Search Results' : 'Music Library'}
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              {hasGlobalSearch
                ? `Showing ${displayedProducts.length + displayedBundles.length} ${
                    displayedProducts.length + displayedBundles.length === 1 ? 'item' : 'items'
                  } matching "${searchQuery.trim()}" across all categories.`
                : 'Live DJ music packs and Mega Bundles synced directly with the One Music Store Music Library catalog.'}
            </p>
          </div>
          {hasGlobalSearch ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-sm font-semibold text-blue-400 hover:text-blue-300 cursor-pointer"
            >
              Clear search
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('music-library')}
              className="text-sm font-semibold text-blue-400 hover:text-blue-300 cursor-pointer"
            >
              Filter by genre
            </button>
          )}
        </div>

        {error && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => refreshStore()}
              className="rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/30 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-80 animate-pulse rounded-xl border border-[#232734] bg-[#111217]"
              />
            ))}
          </div>
        ) : displayedProducts.length > 0 || displayedBundles.length > 0 ? (
          <div className="mt-6 space-y-8">
            {displayedBundles.length > 0 && onOrderBundle && (
              <div>
                <div className="mb-3 flex items-baseline justify-between gap-4">
                  <h3 className="font-display text-lg font-semibold text-zinc-100">Mega Bundles</h3>
                  <span className="font-mono-tabular text-xs text-zinc-400">
                    {displayedBundles.length}{' '}
                    {displayedBundles.length === 1 ? 'bundle' : 'bundles'}
                  </span>
                </div>
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {displayedBundles.map((bundle, index) => (
                    <MegaBundleCard
                      key={bundle.id}
                      bundle={bundle}
                      onOrder={onOrderBundle}
                      index={index}
                    />
                  ))}
                </div>
              </div>
            )}

            {displayedProducts.length > 0 && (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {displayedProducts.map((product, index) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onOrder={onOrder}
                    index={index}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-6 rounded-xl border border-dashed border-[#2A2F3F] bg-[#111217] p-10 text-center">
            <p className="text-sm text-zinc-400">
              {hasGlobalSearch
                ? `No products matched "${searchQuery.trim()}" by name or category.`
                : 'No music packs have been published yet. New releases added by the store administrator will appear here automatically.'}
            </p>
            {hasGlobalSearch && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-4 inline-flex min-h-[38px] items-center rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
              >
                Clear search
              </button>
            )}
          </div>
        )}
      </section>

      {/* Direct Support Callout */}
      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-6 rounded-xl border border-[#232734] bg-[#111217] p-6 sm:flex-row sm:items-center sm:p-8">
          <div className="max-w-xl">
            <h2 className="font-display text-xl font-bold text-zinc-100">
              Need help with an order or custom request?
            </h2>
            <p className="mt-2 text-sm text-zinc-400">
              Check your order payment &amp; download status online or message One Music Store
              directly for custom DJ drop scripts and pack inquiries.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('support')}
              className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-[#2A2F3F] bg-[#171922] px-4 py-2 text-sm font-semibold text-zinc-100 hover:border-blue-500/60 cursor-pointer"
            >
              Order Lookup
            </button>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
            >
              <MessageCircle className="h-4 w-4" />
              <span>WhatsApp Support</span>
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
