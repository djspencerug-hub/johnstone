import React, { useEffect, useState } from 'react';
import { Menu, Search, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { trackSearchQuery } from '../lib/analytics';
import { matchesProductSearch } from '../lib/supabase';
import type { SectionSlug } from '../types/store';

interface NavbarProps {
  currentRoute: SectionSlug;
  onNavigate: (route: SectionSlug) => void;
}

const NAV_ITEMS: { id: SectionSlug; label: string; href: string }[] = [
  { id: 'home', label: 'Home', href: '/' },
  { id: 'dj-drops', label: 'DJ Drops', href: '/dj-drops' },
  { id: 'music-library', label: 'Music Library', href: '/music-library' },
  { id: 'dj-software', label: 'DJ Software', href: '/dj-software' },
  { id: 'support', label: 'Support', href: '/support' },
];

export function Navbar({ currentRoute, onNavigate }: NavbarProps) {
  const { searchQuery, setSearchQuery, products, megaBundles } = useStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [expandableSearchOpen, setExpandableSearchOpen] = useState(false);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2 || currentRoute === 'admin') return;
    const timer = window.setTimeout(() => {
      const q = trimmed.toLowerCase();
      const matchedProducts = products.filter(
        (p) => p.published && matchesProductSearch(p, trimmed),
      ).length;
      const matchedBundles = megaBundles.filter(
        (b) =>
          b.is_active &&
          b.show_on_storefront &&
          b.price_ugx > 0 &&
          b.link_count > 0 &&
          `${b.name} ${b.description} mega bundle`.toLowerCase().includes(q),
      ).length;
      trackSearchQuery(trimmed, matchedProducts + matchedBundles);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [searchQuery, products, megaBundles, currentRoute]);

  useEffect(() => {
    if (!mobileOpen && !expandableSearchOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
        setExpandableSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, expandableSearchOpen]);

  const handleLinkClick = (e: React.MouseEvent, route: SectionSlug) => {
    e.preventDefault();
    setMobileOpen(false);
    setExpandableSearchOpen(false);
    onNavigate(route);
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setMobileOpen(false);

    if (currentRoute === 'support' || currentRoute === 'order-status' || currentRoute === 'checkout') {
      onNavigate('home');
      window.setTimeout(() => {
        document.getElementById('catalog-results')?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return;
    }

    if (currentRoute === 'home' && searchQuery.trim()) {
      document.getElementById('catalog-results')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#232734] bg-[#09090B]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Left Cluster: Brand Wordmark + Horizontal Primary Navigation */}
        <div className="flex min-w-0 items-center gap-5 lg:gap-7">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, 'home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-lg font-bold tracking-tight text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
          >
            <span
              aria-hidden="true"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm shadow-blue-600/30"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                <rect x="3" y="10" width="2.5" height="8" rx="1" />
                <rect x="7.5" y="6" width="2.5" height="12" rx="1" />
                <rect x="12" y="3" width="2.5" height="15" rx="1" />
                <rect x="16.5" y="8" width="2.5" height="10" rx="1" />
              </svg>
            </span>
            <span>
              One Music <span className="text-blue-500">Store</span>
            </span>
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-1 lg:gap-1.5"
          >
            {NAV_ITEMS.map((item) => {
              const active = currentRoute === item.id;
              return (
                <a
                  key={item.id}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => handleLinkClick(e, item.id)}
                  className={`whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1.5 lg:px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    active
                      ? 'border-blue-500/40 bg-blue-600/15 text-white shadow-[inset_0_-2px_0_0_#3b82f6]'
                      : 'border-transparent text-zinc-300 hover:bg-[#171922] hover:text-white'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>
        </div>

        {/* Right Cluster: Global Search + Mobile Menu Trigger */}
        <div className="flex items-center gap-2.5 shrink-0">
          <form
            onSubmit={handleSearchSubmit}
            role="search"
            aria-label="Global catalog search"
            className="relative hidden lg:block w-52 xl:w-64"
          >
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search name or category..."
              aria-label="Search products globally by name or category"
              className="h-10 w-full rounded-lg border border-[#232734] bg-[#111217] pl-9 pr-8 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-blue-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear global search"
                className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-zinc-400 hover:bg-[#1A1D27] hover:text-zinc-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </form>

          <a
            href="/music-library"
            onClick={(e) => handleLinkClick(e, 'music-library')}
            className="hidden xl:inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-blue-500 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            Browse Catalog
          </a>

          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              setExpandableSearchOpen((prev) => !prev);
            }}
            aria-expanded={expandableSearchOpen}
            aria-label={expandableSearchOpen ? 'Close search bar' : 'Open search bar'}
            className={`inline-flex lg:hidden h-10 w-10 items-center justify-center rounded-lg border border-[#232734] bg-[#111217] transition-colors hover:border-blue-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer ${
              searchQuery.trim() ? 'text-blue-400' : 'text-zinc-200 hover:text-white'
            }`}
          >
            {expandableSearchOpen ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setExpandableSearchOpen(false);
              setMobileOpen((prev) => !prev);
            }}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex md:hidden h-10 w-10 items-center justify-center rounded-lg border border-[#232734] bg-[#111217] text-zinc-200 hover:border-blue-500/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Expandable Search Bar Row for Tablet & Mobile */}
      {expandableSearchOpen && (
        <div className="border-t border-[#232734] bg-[#0D0E13] px-4 py-3 sm:px-6 lg:hidden">
          <form onSubmit={handleSearchSubmit} role="search" className="relative mx-auto max-w-7xl">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
            />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search name or category..."
              aria-label="Search products globally by name or category"
              className="h-11 w-full rounded-lg border border-[#232734] bg-[#111217] pl-9 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear global search"
                className="absolute right-2.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </form>
        </div>
      )}

      {/* Responsive Hamburger Menu Drawer for Mobile (< 768px) */}
      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-[#232734] bg-[#111217] px-4 py-4 md:hidden"
        >
          <div className="flex flex-col gap-1.5">
            {NAV_ITEMS.map((item) => {
              const active = currentRoute === item.id;
              return (
                <a
                  key={item.id}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => handleLinkClick(e, item.id)}
                  className={`flex min-h-[44px] items-center rounded-lg border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    active
                      ? 'border-blue-500/40 bg-blue-600/15 text-white'
                      : 'border-transparent text-zinc-300 hover:bg-[#171922] hover:text-white'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
}
