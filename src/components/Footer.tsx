import React from 'react';
import type { SectionSlug } from '../types/store';

interface FooterProps {
  onNavigate: (route: SectionSlug) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  const go = (e: React.MouseEvent, route: SectionSlug) => {
    e.preventDefault();
    onNavigate(route);
  };

  return (
    <footer className="border-t border-[#232734] bg-[#09090B] py-10">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-display text-sm font-semibold text-zinc-100">
              One Music Store by One Spencer
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Digital DJ drops, curated music packs, and authorized DJ tools.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-zinc-400">
            <a href="/dj-drops" onClick={(e) => go(e, 'dj-drops')} className="hover:text-zinc-100">
              DJ Drops &amp; Voiceovers
            </a>
            <a
              href="/music-library"
              onClick={(e) => go(e, 'music-library')}
              className="hover:text-zinc-100"
            >
              Music Library
            </a>
            <a
              href="/dj-software"
              onClick={(e) => go(e, 'dj-software')}
              className="hover:text-zinc-100"
            >
              DJ Software
            </a>
            <a href="/support" onClick={(e) => go(e, 'support')} className="hover:text-zinc-100">
              Support &amp; Order Lookup
            </a>
          </div>
        </div>

        <div className="mt-8 flex items-center justify-between border-t border-[#1B1E28] pt-6 text-xs text-zinc-500">
          <span>&copy; {new Date().getFullYear()} One Music Store · onespencer.com.de</span>
        </div>
      </div>
    </footer>
  );
}
