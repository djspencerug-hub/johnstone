import React from 'react';
import { Search, X } from 'lucide-react';
import type { CatalogSortOption } from '../lib/popularity';

export interface FilterOption {
  id: string;
  label: string;
  count: number;
}

export type SortOption = CatalogSortOption;

interface CatalogFilterBarProps {
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  searchAriaLabel: string;
  sortBy: SortOption;
  onSortChange: (value: SortOption) => void;
  filters: FilterOption[];
  activeFilter: string;
  onFilterChange: (filterId: string) => void;
  filterGroupLabel: string;
  totalVisible: number;
  itemNounSingular: string;
  itemNounPlural: string;
}

export function CatalogFilterBar({
  search,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel,
  sortBy,
  onSortChange,
  filters,
  activeFilter,
  onFilterChange,
  filterGroupLabel,
  totalVisible,
  itemNounSingular,
  itemNounPlural,
}: CatalogFilterBarProps) {
  const hasActiveControls = Boolean(search.trim()) || activeFilter !== 'All';

  return (
    <div className="mt-6 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchAriaLabel}
            className="w-full rounded-lg border border-[#232734] bg-[#111217] py-2.5 pl-10 pr-4 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-3">
          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as SortOption)}
            aria-label="Sort products"
            className="min-h-[42px] rounded-lg border border-[#232734] bg-[#111217] px-3.5 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none sm:w-52"
          >
            <option value="most_popular">Most Popular</option>
            <option value="newest">Newest First</option>
            <option value="price_asc">Price (Low–High)</option>
            <option value="price_desc">Price (High–Low)</option>
            <option value="manual">Featured / Manual</option>
            <option value="az">Name (A–Z)</option>
          </select>

          {hasActiveControls && (
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                onFilterChange('All');
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#232734] bg-[#111217] px-3 py-2 text-xs font-medium text-zinc-300 hover:border-blue-500/50 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap gap-2"
          role="tablist"
          aria-label={filterGroupLabel}
        >
          {filters.map((filter) => {
            const active = activeFilter === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onFilterChange(filter.id)}
                className={`inline-flex min-h-[36px] items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'border border-[#232734] bg-[#111217] text-zinc-300 hover:border-blue-500/40 hover:text-white'
                }`}
              >
                <span>{filter.label}</span>
                <span
                  className={`font-mono-tabular text-[11px] ${
                    active ? 'text-blue-100' : 'text-zinc-500'
                  }`}
                >
                  {filter.count}
                </span>
              </button>
            );
          })}
        </div>

        <span className="font-mono-tabular text-xs text-zinc-400 whitespace-nowrap shrink-0">
          Showing {totalVisible} {totalVisible === 1 ? itemNounSingular : itemNounPlural}
        </span>
      </div>
    </div>
  );
}
