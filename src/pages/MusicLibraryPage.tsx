import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Disc3, ExternalLink } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { trackSearchQuery } from '../lib/analytics';
import { normalizeSortMode, sortCatalogProducts, sortMegaBundles } from '../lib/popularity';
import {
  isMusicLibraryProduct,
  matchesProductSearch,
  sanitizeHttpUrl,
} from '../lib/supabase';
import { Breadcrumb, type BreadcrumbItem } from '../components/Breadcrumb';
import { MegaBundleCard } from '../components/MegaBundleCard';
import { ProductCard } from '../components/ProductCard';
import {
  CatalogFilterBar,
  type FilterOption,
  type SortOption,
} from '../components/CatalogFilterBar';
import type { MegaBundlePublic, Product, SectionSlug } from '../types/store';

interface MusicLibraryPageProps {
  onNavigate: (route: SectionSlug, query?: string) => void;
  onOrder: (product: Product) => void;
  onOrderBundle?: (bundle: MegaBundlePublic) => void;
}

export function MusicLibraryPage({
  onNavigate,
  onOrder,
  onOrderBundle,
}: MusicLibraryPageProps) {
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
  const [search, setSearch] = useState('');
  const [selectedGenre, setSelectedGenre] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('genre') || 'All';
    }
    return 'All';
  });
  const [sortBy, setSortBy] = useState<SortOption>(() =>
    normalizeSortMode(settings.default_sort_mode),
  );
  const userChangedSortRef = useRef(false);

  useEffect(() => {
    if (!userChangedSortRef.current) {
      setSortBy(normalizeSortMode(settings.default_sort_mode));
    }
  }, [settings.default_sort_mode]);

  const libraryProducts = useMemo(
    () => products.filter((p) => p.published && isMusicLibraryProduct(p)),
    [products],
  );

  const genreFilters = useMemo<FilterOption[]>(() => {
    const counts = new Map<string, number>();
    let withAudioCount = 0;

    for (const item of libraryProducts) {
      const cat = item.category?.trim() || 'Other';
      counts.set(cat, (counts.get(cat) || 0) + 1);
      if (sanitizeHttpUrl(item.audio_url)) {
        withAudioCount += 1;
      }
    }

    const sortedGenres: FilterOption[] = Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([genre, count]) => ({ id: genre, label: genre, count }));

    const list: FilterOption[] = [
      { id: 'All', label: 'All Genres', count: libraryProducts.length },
      ...sortedGenres,
    ];

    if (withAudioCount > 0) {
      list.push({ id: '__with_preview', label: 'With Audio Preview', count: withAudioCount });
    }

    return list;
  }, [libraryProducts]);

  // Reset invalid URL genre param once catalog finishes loading
  useEffect(() => {
    if (loading || selectedGenre === 'All' || selectedGenre === '__with_preview') return;
    const exists = genreFilters.some((f) => f.id === selectedGenre);
    if (!exists && libraryProducts.length > 0) {
      setSelectedGenre('All');
    }
  }, [loading, selectedGenre, genreFilters, libraryProducts.length]);

  const handleGenreChange = (genreId: string) => {
    setSelectedGenre(genreId);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (genreId === 'All') {
        url.searchParams.delete('genre');
      } else {
        url.searchParams.set('genre', genreId);
      }
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = libraryProducts.filter((p) => {
      const matchesGenre =
        selectedGenre === 'All'
          ? true
          : selectedGenre === '__with_preview'
            ? Boolean(sanitizeHttpUrl(p.audio_url))
            : (p.category?.trim() || 'Other') === selectedGenre;
      const matchesLocal =
        !q || `${p.name} ${p.category} ${p.description}`.toLowerCase().includes(q);
      const matchesGlobal = matchesProductSearch(p, searchQuery);
      return matchesGenre && matchesLocal && matchesGlobal;
    });

    return sortCatalogProducts(list, sortBy);
  }, [libraryProducts, search, searchQuery, selectedGenre, sortBy]);

  const filteredBundles = useMemo(() => {
    if (selectedGenre !== 'All') return [];
    const q = search.trim().toLowerCase();
    const gq = searchQuery.trim().toLowerCase();
    const list = megaBundles.filter((b) => {
      if (!b.is_active || !b.show_on_storefront || b.price_ugx <= 0 || b.link_count <= 0) {
        return false;
      }
      const haystack = `${b.name} ${b.description} mega bundle`.toLowerCase();
      const matchesLocal = !q || haystack.includes(q);
      const matchesGlobal = !gq || haystack.includes(gq);
      return matchesLocal && matchesGlobal;
    });
    return sortMegaBundles(list, sortBy);
  }, [megaBundles, search, searchQuery, selectedGenre, sortBy]);

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed.length < 2) return;
    const timer = window.setTimeout(() => {
      trackSearchQuery(trimmed, filtered.length + filteredBundles.length, '/music-library');
    }, 700);
    return () => window.clearTimeout(timer);
  }, [search, filtered.length, filteredBundles.length]);

  const previewUrl = sanitizeHttpUrl(settings.preview_link);
  const showPreview = settings.preview_enabled && Boolean(previewUrl);

  const breadcrumbItems = useMemo<BreadcrumbItem[]>(() => {
    const base: BreadcrumbItem[] = [
      { label: 'Home', href: '/', route: 'home' },
      {
        label: 'Music Library',
        href: '/music-library',
        route: 'music-library',
        onClick: selectedGenre !== 'All' ? () => handleGenreChange('All') : undefined,
      },
    ];
    if (selectedGenre !== 'All') {
      const activeOption = genreFilters.find((f) => f.id === selectedGenre);
      base.push({
        label: activeOption?.label || selectedGenre,
        href: `/music-library?genre=${encodeURIComponent(selectedGenre)}`,
      });
    }
    return base;
  }, [selectedGenre, genreFilters]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-[#232734] pb-6">
        <Breadcrumb items={breadcrumbItems} onNavigate={onNavigate} />
        <p className="text-xs font-semibold tracking-wider text-blue-400 uppercase">
          Downloadable DJ Collections
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold text-zinc-100">Music Library</h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-400">
          Curated genre bundles and DJ-ready music collections unlocked after verified payment.
        </p>

        <CatalogFilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search music packs, genres, or collections..."
          searchAriaLabel="Search music library"
          sortBy={sortBy}
          onSortChange={(nextSort) => {
            userChangedSortRef.current = true;
            setSortBy(nextSort);
          }}
          filters={genreFilters}
          activeFilter={selectedGenre}
          onFilterChange={handleGenreChange}
          filterGroupLabel="Filter music library by genre"
          totalVisible={filtered.length + filteredBundles.length}
          itemNounSingular="item"
          itemNounPlural="items"
        />

        {searchQuery.trim() && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span>Global search active: &ldquo;{searchQuery.trim()}&rdquo;</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="font-semibold text-blue-400 hover:text-blue-300 cursor-pointer"
            >
              Clear global search
            </button>
          </div>
        )}
      </div>

      {showPreview && (
        <div className="mt-6 flex flex-col items-start justify-between gap-4 rounded-xl border border-blue-500/30 bg-[#111520] p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-semibold text-blue-400">Free Sample Folder</p>
            <p className="mt-1 text-sm text-zinc-300">
              Audition sample audio files from our public preview folder before purchasing a pack.
            </p>
          </div>
          <a
            href={previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <span>Open Free Preview</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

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
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="h-80 animate-pulse rounded-xl border border-[#232734] bg-[#111217]"
            />
          ))}
        </div>
      ) : filtered.length > 0 || filteredBundles.length > 0 ? (
        <div className="mt-8 space-y-10">
          {filteredBundles.length > 0 && onOrderBundle && (
            <div>
              <div className="mb-4 flex items-baseline justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-zinc-100">Mega Bundles</h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Multi-folder DJ bundles — pay once to unlock every included Google Drive folder.
                  </p>
                </div>
                <span className="font-mono-tabular text-xs text-zinc-400">
                  {filteredBundles.length} {filteredBundles.length === 1 ? 'bundle' : 'bundles'}
                </span>
              </div>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filteredBundles.map((bundle, index) => (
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

          {filtered.length > 0 && (
            <div>
              {filteredBundles.length > 0 && (
                <div className="mb-4 flex items-baseline justify-between gap-4 border-t border-[#232734] pt-8">
                  <div>
                    <h2 className="font-display text-xl font-bold text-zinc-100">
                      Individual Music Packs
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Pick a specific genre pack or curated DJ collection.
                    </p>
                  </div>
                  <span className="font-mono-tabular text-xs text-zinc-400">
                    {filtered.length} {filtered.length === 1 ? 'pack' : 'packs'}
                  </span>
                </div>
              )}
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filtered.map((product, index) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onOrder={onOrder}
                    index={index}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-8 rounded-xl border border-dashed border-[#2A2F3F] bg-[#111217] p-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600/15 text-blue-400">
            <Disc3 className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-zinc-100">
            {search || searchQuery.trim() || selectedGenre !== 'All'
              ? 'No music packs match your filter'
              : 'Music Library is currently empty'}
          </h2>
          <p className="mt-2 text-sm text-zinc-400">
            {search || searchQuery.trim() || selectedGenre !== 'All'
              ? 'Try another genre tab or clear your search filter.'
              : 'Music packs added by the administrator will appear here automatically.'}
          </p>
          {(search || searchQuery.trim() || selectedGenre !== 'All') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSearchQuery('');
                handleGenreChange('All');
              }}
              className="mt-4 inline-flex min-h-[38px] items-center rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              Show All Genres
            </button>
          )}
        </div>
      )}
    </div>
  );
}
