import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Search, X } from 'lucide-react';
import type { CountryOption } from '../lib/jjumaCapabilities';

interface SearchableCountrySelectProps {
  countries: CountryOption[];
  value: string;
  onChange: (countryCode: string) => void;
  disabled?: boolean;
  suggestedCountryCode?: string | null;
}

export function SearchableCountrySelect({
  countries,
  value,
  onChange,
  disabled = false,
  suggestedCountryCode = null,
}: SearchableCountrySelectProps) {
  const listboxId = useId();
  const inputId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const selectedOption = useMemo(
    () => countries.find((c) => c.code === value) || null,
    [countries, value],
  );

  const filteredCountries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter((c) => {
      if (c.name.toLowerCase().includes(q)) return true;
      if (c.code.toLowerCase().includes(q)) return true;
      if (c.currency.toLowerCase().includes(q)) return true;
      if (c.dialCode.toLowerCase().includes(q)) return true;
      if (c.region.toLowerCase().includes(q)) return true;
      if (c.aliases?.some((a) => a.toLowerCase().includes(q))) return true;
      return false;
    });
  }, [countries, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const handleSelect = (code: string) => {
    onChange(code);
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredCountries.length === 0 ? 0 : (prev + 1) % filteredCountries.length,
        );
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredCountries.length === 0
            ? 0
            : (prev - 1 + filteredCountries.length) % filteredCountries.length,
        );
        break;
      case 'Home':
        e.preventDefault();
        setActiveIndex(0);
        break;
      case 'End':
        e.preventDefault();
        setActiveIndex(Math.max(0, filteredCountries.length - 1));
        break;
      case 'Enter':
        e.preventDefault();
        if (filteredCountries[activeIndex]) {
          handleSelect(filteredCountries[activeIndex].code);
        }
        break;
      case 'Escape':
        e.preventDefault();
        setOpen(false);
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  };

  const activeOptionId =
    open && filteredCountries[activeIndex]
      ? `${listboxId}-opt-${filteredCountries[activeIndex].code}`
      : undefined;

  return (
    <div ref={containerRef} className="relative w-full" onKeyDown={handleKeyDown}>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-label="Select African country"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`flex min-h-[46px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 ${
          open
            ? 'border-blue-500 bg-[#0B0C10]'
            : 'border-[#2A2F3F] bg-[#0B0C10] hover:border-blue-500/50'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {selectedOption ? (
            <>
              <span className="text-xl leading-none" aria-hidden="true">
                {selectedOption.flag}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-white">
                    {selectedOption.name}
                  </span>
                  <span className="shrink-0 font-mono-tabular text-xs font-semibold text-zinc-400">
                    {selectedOption.code}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400">
                  <span>{selectedOption.dialCode}</span>
                  <span aria-hidden="true">·</span>
                  <span>Currency: {selectedOption.currency}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      selectedOption.checkoutAvailable ? 'text-emerald-400' : 'text-amber-400'
                    }
                  >
                    {selectedOption.checkoutAvailable
                      ? `${selectedOption.availableMethodCount} online ${
                          selectedOption.availableMethodCount === 1 ? 'method' : 'methods'
                        }`
                      : 'Gateway unavailable'}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <>
              <Globe className="h-5 w-5 shrink-0 text-blue-400" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-zinc-200">
                  {countries.length > 0
                    ? `Select your African country (${countries.length} countries)`
                    : 'Loading African countries...'}
                </span>
                <span className="block text-[11px] text-zinc-400">
                  Search by country name, ISO code, dial code, or currency
                </span>
              </div>
            </>
          )}
        </div>

        <ChevronDown
          className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${open ? 'rotate-180 text-blue-400' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-50 mt-2 overflow-hidden rounded-xl border border-[#2A2F3F] bg-[#111217] shadow-2xl shadow-black/70">
          <div className="border-b border-[#1D202C] p-2.5">
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-400"
                aria-hidden="true"
              />
              <label htmlFor={inputId} className="sr-only">
                Search African countries
              </label>
              <input
                ref={searchInputRef}
                id={inputId}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type country name, ISO code (UG, KE, NG), or +256..."
                aria-autocomplete="list"
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                className="h-10 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] pl-9 pr-8 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear country search"
                  className="absolute right-2 rounded p-1 text-zinc-400 hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-label="African countries"
            className="max-h-72 overflow-y-auto divide-y divide-[#1A1D28]"
          >
            {filteredCountries.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-zinc-400">
                No matching African country found for "{query}".
              </div>
            ) : (
              filteredCountries.map((country, index) => {
                const isSelected = country.code === value;
                const isActive = index === activeIndex;
                const isSuggested = suggestedCountryCode === country.code;

                return (
                  <button
                    key={country.code}
                    id={`${listboxId}-opt-${country.code}`}
                    data-option-index={index}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => handleSelect(country.code)}
                    className={`flex min-h-[46px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600/20 text-white'
                        : isActive
                          ? 'bg-[#1A1D28] text-zinc-100'
                          : 'text-zinc-200 hover:bg-[#171923]'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span className="text-lg leading-none shrink-0" aria-hidden="true">
                        {country.flag}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <span className="truncate text-sm font-medium text-zinc-100">
                            {country.name}
                          </span>
                          <span className="font-mono-tabular text-[11px] font-semibold text-zinc-400">
                            {country.code}
                          </span>
                          {isSuggested && (
                            <span className="text-[10px] font-semibold text-blue-400">
                              Suggested
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-400">
                          <span className="font-mono-tabular">{country.dialCode}</span>
                          <span aria-hidden="true">·</span>
                          <span>{country.currency}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              country.checkoutAvailable ? 'text-emerald-400' : 'text-zinc-500'
                            }
                          >
                            {country.checkoutAvailable
                              ? `${country.activeProviderName || 'JJuma Pay'} active`
                              : 'Coming soon / Unavailable'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {isSelected && (
                      <Check className="h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
