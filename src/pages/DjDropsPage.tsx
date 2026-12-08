import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { trackSearchQuery } from '../lib/analytics';
import { normalizeSortMode, sortCatalogProducts } from '../lib/popularity';
import {
  isDjDropsProduct,
  matchesProductSearch,
  sanitizeHttpUrl,
} from '../lib/supabase';
import { Breadcrumb, type BreadcrumbItem } from '../components/Breadcrumb';
import { ProductCard } from '../components/ProductCard';
import {
  CatalogFilterBar,
  type FilterOption,
  type SortOption,
} from '../components/CatalogFilterBar';
import type { Product, SectionSlug } from '../types/store';

interface DjDropsPageProps {
  onNavigate: (route: SectionSlug, query?: string) => void;
  onOrder: (product: Product) => void;
}

export function DjDropsPage({ onNavigate, onOrder }: DjDropsPageProps) {
  const { products, settings, loading, error, searchQuery, setSearchQuery, refreshStore } = useStore();
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<string>('All');
  const [sortBy, setSortBy] = useState<SortOption>(() =>
    normalizeSortMode(settings.default_sort_mode),
  );
  const userChangedSortRef = useRef(false);

  useEffect(() => {
    if (!userChangedSortRef.current) {
      setSortBy(normalizeSortMode(settings.default_sort_mode));
    }
  }, [settings.default_sort_mode]);

  const allDrops = useMemo(
    () => products.filter((p) => p.published && isDjDropsProduct(p)),
    [products],
  );

  const filters = useMemo<FilterOption[]>(() => {
    const categoryCounts = new Map<string, number>();
    let withAudio = 0;

    for (const item of allDrops) {
      const cat = item.category?.trim() || 'DJ Drops';
      categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
      if (sanitizeHttpUrl(item.audio_url)) {
        withAudio += 1;
      }
    }

    const list: FilterOption[] = [
      { id: 'All', label: 'All Drops', count: allDrops.length },
    ];

    if (categoryCounts.size > 1) {
      for (const [cat, count] of Array.from(categoryCounts.entries()).sort(([a], [b]) =>
        a.localeCompare(b),
      )) {
        list.push({ id: cat, label: cat, count });
      }
    }

    if (withAudio > 0) {
      list.push({ id: '__with_preview', label: 'With Audio Preview', count: withAudio });
    }

    return list;
  }, [allDrops]);

  const drops = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allDrops.filter((p) => {
      const matchesFilter =
        activeFilter === 'All'
          ? true
          : activeFilter === '__with_preview'
            ? Boolean(sanitizeHttpUrl(p.audio_url))
            : (p.category?.trim() || 'DJ Drops') === activeFilter;
      const matchesLocal =
        !q || `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(q);
      const matchesGlobal = matchesProductSearch(p, searchQuery);
      return matchesFilter && matchesLocal && matchesGlobal;
    });

    return sortCatalogProducts(list, sortBy);
  }, [allDrops, search, searchQuery, activeFilter, sortBy]);

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed.length < 2) return;
    const timer = window.setTimeout(() => {
      trackSearchQuery(trimmed, drops.length, '/dj-drops');
    }, 700);
    return () => window.clearTimeout(timer);
  }, [search, drops.length]);

  const breadcrumbItems = useMemo<BreadcrumbItem[]>(() => {
    const base: BreadcrumbItem[] = [
      { label: 'Home', href: '/', route: 'home' },
      {
        label: 'DJ Drops & Voiceovers',
        href: '/dj-drops',
        route: 'dj-drops',
        onClick: activeFilter !== 'All' ? () => setActiveFilter('All') : undefined,
      },
    ];
    if (activeFilter !== 'All') {
      const activeOption = filters.find((f) => f.id === activeFilter);
      base.push({
        label: activeOption?.label || activeFilter,
        href: '/dj-drops',
      });
    }
    return base;
  }, [activeFilter, filters]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-[#232734] pb-6">
        <Breadcrumb items={breadcrumbItems} onNavigate={onNavigate} />
        <p className="text-xs font-semibold tracking-wider text-blue-400 uppercase">
          Studio Voiceovers &amp; Tags
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold text-zinc-100">
          DJ Drops &amp; Voiceovers
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-400">
          Preview studio-produced DJ drops directly on the page before ordering. Only one audio
          preview plays at a time.
        </p>

        <CatalogFilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search DJ drops & voiceover packages..."
          searchAriaLabel="Search DJ drops"
          sortBy={sortBy}
          onSortChange={(nextSort) => {
            userChangedSortRef.current = true;
            setSortBy(nextSort);
          }}
          filters={filters}
          activeFilter={activeFilter}
          onFilterChange={setActiveFilter}
          filterGroupLabel="Filter DJ drops"
          totalVisible={drops.length}
          itemNounSingular="package"
          itemNounPlural="packages"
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
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-80 animate-pulse rounded-xl border border-[#232734] bg-[#111217]"
            />
          ))}
        </div>
      ) : drops.length > 0 ? (
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {drops.map((product, index) => (
            <ProductCard key={product.id} product={product} onOrder={onOrder} index={index} />
          ))}
        </div>
      ) : (
        <div className="mt-8 rounded-xl border border-dashed border-[#2A2F3F] bg-[#111217] p-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600/15 text-blue-400">
            <Mic2 className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-zinc-100">
            {search || searchQuery.trim() || activeFilter !== 'All'
              ? 'No matching DJ drops found'
              : 'No DJ Drops packages listed yet'}
          </h2>
          <p className="mt-2 text-sm text-zinc-400">
            {search || searchQuery.trim() || activeFilter !== 'All'
              ? 'Try clearing your search or category filter.'
              : 'Packages added under DJ Drops in the administrator dashboard will appear here automatically.'}
          </p>
          {(search || searchQuery.trim() || activeFilter !== 'All') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSearchQuery('');
                setActiveFilter('All');
              }}
              className="mt-4 inline-flex min-h-[38px] items-center rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      )}
    </div>
  );
}
