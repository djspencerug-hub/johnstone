import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Monitor } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { trackSearchQuery } from '../lib/analytics';
import { normalizeSortMode, sortCatalogProducts } from '../lib/popularity';
import { isDjSoftwareProduct, matchesProductSearch } from '../lib/supabase';
import { Breadcrumb, type BreadcrumbItem } from '../components/Breadcrumb';
import { ProductCard } from '../components/ProductCard';
import {
  CatalogFilterBar,
  type FilterOption,
  type SortOption,
} from '../components/CatalogFilterBar';
import type { Product, SectionSlug } from '../types/store';

interface DjSoftwarePageProps {
  onNavigate: (route: SectionSlug, query?: string) => void;
  onOrder: (product: Product) => void;
}

export function DjSoftwarePage({ onNavigate, onOrder }: DjSoftwarePageProps) {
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

  const allSoftware = useMemo(
    () => products.filter((p) => p.published && isDjSoftwareProduct(p)),
    [products],
  );

  const filters = useMemo<FilterOption[]>(() => {
    const categoryCounts = new Map<string, number>();
    let availableCount = 0;

    for (const item of allSoftware) {
      const cat = item.category?.trim() || 'DJ Software';
      categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
      if (item.ordering_enabled !== false) {
        availableCount += 1;
      }
    }

    const list: FilterOption[] = [
      { id: 'All', label: 'All Software', count: allSoftware.length },
    ];

    if (categoryCounts.size > 1) {
      for (const [cat, count] of Array.from(categoryCounts.entries()).sort(([a], [b]) =>
        a.localeCompare(b),
      )) {
        list.push({ id: cat, label: cat, count });
      }
    }

    if (availableCount > 0 && availableCount < allSoftware.length) {
      list.push({ id: '__available', label: 'Available Now', count: availableCount });
    }

    return list;
  }, [allSoftware]);

  const softwareItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allSoftware.filter((p) => {
      const matchesFilter =
        activeFilter === 'All'
          ? true
          : activeFilter === '__available'
            ? p.ordering_enabled !== false
            : (p.category?.trim() || 'DJ Software') === activeFilter;
      const matchesLocal =
        !q || `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(q);
      const matchesGlobal = matchesProductSearch(p, searchQuery);
      return matchesFilter && matchesLocal && matchesGlobal;
    });

    return sortCatalogProducts(list, sortBy);
  }, [allSoftware, search, searchQuery, activeFilter, sortBy]);

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed.length < 2) return;
    const timer = window.setTimeout(() => {
      trackSearchQuery(trimmed, softwareItems.length, '/dj-software');
    }, 700);
    return () => window.clearTimeout(timer);
  }, [search, softwareItems.length]);

  const breadcrumbItems = useMemo<BreadcrumbItem[]>(() => {
    const base: BreadcrumbItem[] = [
      { label: 'Home', href: '/', route: 'home' },
      {
        label: 'DJ Software',
        href: '/dj-software',
        route: 'dj-software',
        onClick: activeFilter !== 'All' ? () => setActiveFilter('All') : undefined,
      },
    ];
    if (activeFilter !== 'All') {
      const activeOption = filters.find((f) => f.id === activeFilter);
      base.push({
        label: activeOption?.label || activeFilter,
        href: '/dj-software',
      });
    }
    return base;
  }, [activeFilter, filters]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-[#232734] pb-6">
        <Breadcrumb items={breadcrumbItems} onNavigate={onNavigate} />
        <p className="text-xs font-semibold tracking-wider text-blue-400 uppercase">
          Authorized Digital Tools
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold text-zinc-100">DJ Software</h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-400">
          Licensed DJ software tools, utilities, and authorized digital resources distributed by One
          Music Store.
        </p>

        <CatalogFilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search DJ software..."
          searchAriaLabel="Search DJ software"
          sortBy={sortBy}
          onSortChange={(nextSort) => {
            userChangedSortRef.current = true;
            setSortBy(nextSort);
          }}
          filters={filters}
          activeFilter={activeFilter}
          onFilterChange={setActiveFilter}
          filterGroupLabel="Filter DJ software"
          totalVisible={softwareItems.length}
          itemNounSingular="listing"
          itemNounPlural="listings"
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
      ) : softwareItems.length > 0 ? (
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {softwareItems.map((product, index) => (
            <ProductCard key={product.id} product={product} onOrder={onOrder} index={index} />
          ))}
        </div>
      ) : (
        <div className="mt-8 rounded-xl border border-dashed border-[#2A2F3F] bg-[#111217] p-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600/15 text-blue-400">
            <Monitor className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-zinc-100">
            {search || searchQuery.trim() || activeFilter !== 'All'
              ? 'No software matched your filter'
              : 'No DJ Software listings yet'}
          </h2>
          <p className="mt-2 text-sm text-zinc-400">
            {search || searchQuery.trim() || activeFilter !== 'All'
              ? 'Try clearing your search or category filter.'
              : 'Authorized DJ software products added through the admin dashboard will appear here.'}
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
