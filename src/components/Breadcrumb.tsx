import React, { useEffect } from 'react';
import { ChevronRight, Home } from 'lucide-react';
import type { SectionSlug } from '../types/store';

export interface BreadcrumbItem {
  label: string;
  href: string;
  route?: SectionSlug;
  onClick?: () => void;
}

interface BreadcrumbProps {
  items: BreadcrumbItem[];
  onNavigate: (route: SectionSlug, query?: string) => void;
}

export function Breadcrumb({ items, onNavigate }: BreadcrumbProps) {
  useEffect(() => {
    if (typeof document === 'undefined' || items.length === 0) return;

    const origin = window.location.origin;
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: items.map((item, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: item.label,
        item: `${origin}${item.href}`,
      })),
    };

    let script = document.querySelector(
      'script[data-oms-breadcrumb="true"]',
    ) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.setAttribute('data-oms-breadcrumb', 'true');
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(jsonLd);

    return () => {
      script?.remove();
    };
  }, [items]);

  if (items.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className="mb-4">
      <ol className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
        {items.map((item, index) => {
          const isFirst = index === 0;
          const isLast = index === items.length - 1;

          return (
            <li key={`${item.href}-${index}`} className="inline-flex items-center gap-1.5">
              {!isFirst && (
                <ChevronRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-zinc-600"
                />
              )}

              {isLast ? (
                <span
                  aria-current="page"
                  className="inline-flex items-center gap-1.5 font-medium text-zinc-200"
                >
                  {isFirst && <Home aria-hidden="true" className="h-3.5 w-3.5 text-zinc-400" />}
                  <span>{item.label}</span>
                </span>
              ) : (
                <a
                  href={item.href}
                  onClick={(e) => {
                    e.preventDefault();
                    if (item.onClick) {
                      item.onClick();
                    } else if (item.route) {
                      onNavigate(item.route);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded py-0.5 text-zinc-400 transition-colors hover:text-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  {isFirst && <Home aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
                  <span>{item.label}</span>
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
