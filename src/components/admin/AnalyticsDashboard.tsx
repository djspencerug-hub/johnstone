import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  Layers,
  Loader2,
  MousePointerClick,
  RefreshCw,
  Search,
  ShoppingBag,
  TrendingUp,
  Users,
} from 'lucide-react';
import analyticsMigrationSql from '../../../supabase/migrations/20261209_analytics_and_popularity.sql?raw';
import type {
  AnalyticsActivityResponse,
  AnalyticsRange,
  AnalyticsSummaryResponse,
  AnalyticsTimeSeriesPoint,
  PopularityRankItem,
} from '../../types/store';

interface AnalyticsDashboardProps {
  accessToken: string;
}

const RANGE_OPTIONS: Array<{ id: AnalyticsRange; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
  { id: 'all', label: 'All Time' },
];

const EVENT_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All Event Types' },
  { value: 'page_view', label: 'Page Views' },
  { value: 'product_impression', label: 'Card Impressions' },
  { value: 'product_click', label: 'Product / Bundle Clicks' },
  { value: 'audio_preview', label: 'Audio Previews' },
  { value: 'buy_now_click', label: 'Download Now / Buy Clicks' },
  { value: 'checkout_start', label: 'Checkout Starts' },
  { value: 'payment_confirmed', label: 'Confirmed Payments' },
  { value: 'download_click', label: 'Download Link Clicks' },
  { value: 'copy_link_click', label: 'Copy Link Clicks' },
  { value: 'bundle_folder_click', label: 'Mega Bundle Folder Clicks' },
  { value: 'search', label: 'Searches' },
];

type ChartMetricKey = 'visitors' | 'pageViews' | 'downloadClicks' | 'paidOrders';

const CHART_METRIC_OPTIONS: Array<{ key: ChartMetricKey; label: string }> = [
  { key: 'visitors', label: 'Visitors' },
  { key: 'pageViews', label: 'Page Views' },
  { key: 'downloadClicks', label: 'Download Clicks' },
  { key: 'paidOrders', label: 'Paid Orders' },
];

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0s';
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  if (mins === 0) return `${rem}s`;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

function formatRevenueMap(rev: Record<string, number>): string {
  const entries = Object.entries(rev || {}).filter(([, val]) => val > 0);
  if (entries.length === 0) return 'UGX 0';
  return entries
    .sort(([a], [b]) => (a === 'UGX' ? -1 : b === 'UGX' ? 1 : a.localeCompare(b)))
    .map(([cur, amt]) => `${cur} ${Math.round(amt).toLocaleString('en-US')}`)
    .join(' · ');
}

function formatTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatEventLabel(eventType: string): string {
  const map: Record<string, string> = {
    page_view: 'Page View',
    product_impression: 'Impression',
    product_view: 'Product View',
    product_click: 'Item Click',
    search: 'Search',
    audio_preview: 'Audio Preview',
    buy_now_click: 'Download CTA',
    checkout_start: 'Checkout Start',
    payment_confirmed: 'Paid Confirmed',
    download_click: 'Download Click',
    copy_link_click: 'Copy Link',
    bundle_folder_click: 'Bundle Folder',
  };
  return map[eventType] || eventType;
}

export function AnalyticsDashboard({ accessToken }: AnalyticsDashboardProps) {
  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [itemFilter, setItemFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [eventTypeFilter, setEventTypeFilter] = useState('');
  const [chartMetric, setChartMetric] = useState<ChartMetricKey>('pageViews');
  const [hoveredBucket, setHoveredBucket] = useState<AnalyticsTimeSeriesPoint | null>(null);
  const [expandedBundles, setExpandedBundles] = useState<Record<string, boolean>>({});
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [summary, setSummary] = useState<AnalyticsSummaryResponse | null>(null);
  const [activity, setActivity] = useState<AnalyticsActivityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activityLoading, setActivityLoading] = useState(false);
  const [copiedAnalyticsSql, setCopiedAnalyticsSql] = useState(false);
  const [showAnalyticsSqlPreview, setShowAnalyticsSqlPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildQueryString = useCallback(
    (includePagination: boolean) => {
      const params = new URLSearchParams();
      params.set('range', range);
      if (itemFilter) params.set('itemId', itemFilter);
      if (categoryFilter) params.set('category', categoryFilter);
      if (eventTypeFilter) params.set('eventType', eventTypeFilter);
      if (includePagination) {
        params.set('page', String(page));
        params.set('pageSize', String(pageSize));
      }
      return params.toString();
    },
    [range, itemFilter, categoryFilter, eventTypeFilter, page],
  );

  const fetchSummaryAndActivity = useCallback(
    async (resetLoading = true) => {
      if (!accessToken) return;
      if (resetLoading) setLoading(true);
      setError(null);
      try {
        const [sumRes, actRes] = await Promise.all([
          fetch(`/api/admin/analytics/summary?${buildQueryString(false)}`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            cache: 'no-store',
          }),
          fetch(`/api/admin/analytics/activity?${buildQueryString(true)}`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            cache: 'no-store',
          }),
        ]);

        if (!sumRes.ok) {
          const errJson = (await sumRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Could not load website analytics.');
        }

        const sumData = (await sumRes.json()) as AnalyticsSummaryResponse;
        setSummary(sumData);

        if (actRes.ok) {
          const actData = (await actRes.json()) as AnalyticsActivityResponse;
          setActivity(actData);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to fetch analytics data.');
      } finally {
        setLoading(false);
      }
    },
    [accessToken, buildQueryString],
  );

  useEffect(() => {
    fetchSummaryAndActivity(true);
  }, [fetchSummaryAndActivity]);

  const fetchActivityOnly = useCallback(
    async (targetPage: number) => {
      if (!accessToken) return;
      setActivityLoading(true);
      try {
        const params = new URLSearchParams();
        params.set('range', range);
        if (itemFilter) params.set('itemId', itemFilter);
        if (categoryFilter) params.set('category', categoryFilter);
        if (eventTypeFilter) params.set('eventType', eventTypeFilter);
        params.set('page', String(targetPage));
        params.set('pageSize', String(pageSize));
        const res = await fetch(`/api/admin/analytics/activity?${params.toString()}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store',
        });
        if (res.ok) {
          setActivity((await res.json()) as AnalyticsActivityResponse);
        }
      } finally {
        setActivityLoading(false);
      }
    },
    [accessToken, range, itemFilter, categoryFilter, eventTypeFilter],
  );

  const handleFilterChange = (updater: () => void) => {
    setPage(1);
    updater();
  };

  const chartSeries = summary?.timeSeries || [];
  const maxChartVal = useMemo(() => {
    if (chartSeries.length === 0) return 1;
    return Math.max(
      1,
      ...chartSeries.map((pt) => Number(pt[chartMetric] || 0)),
    );
  }, [chartSeries, chartMetric]);

  const totalActivityPages = activity ? Math.max(1, Math.ceil(activity.total / activity.pageSize)) : 1;

  const toggleBundleExpand = (id: string) => {
    setExpandedBundles((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <div className="rounded-xl border border-[#232734] bg-[#111217] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-zinc-100">
              Website Analytics &amp; Popularity Engine
            </h2>
            <p className="text-xs text-zinc-400">
              First-party storefront activity, search demand, verified order conversion, and live Download Clicks ranking.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {summary?.generatedAt && (
              <span className="font-mono-tabular text-[11px] text-zinc-500">
                Updated {formatTimestamp(summary.generatedAt)}
              </span>
            )}
            <button
              type="button"
              onClick={() => fetchSummaryAndActivity(false)}
              disabled={loading}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-blue-500/50 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Single-row Filter Controls */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#1D202C] pt-4">
          <div className="inline-flex rounded-lg border border-[#232734] bg-[#0B0C10] p-0.5">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleFilterChange(() => setRange(opt.id))}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  range === opt.id
                    ? 'bg-blue-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by product or bundle"
            value={itemFilter}
            onChange={(e) => handleFilterChange(() => setItemFilter(e.target.value))}
            className="min-h-[34px] rounded-lg border border-[#232734] bg-[#0B0C10] px-3 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="">All Products &amp; Bundles</option>
            {(summary?.catalogFilterOptions || []).map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.name} ({opt.itemType === 'mega_bundle' ? 'Bundle' : opt.category})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => handleFilterChange(() => setCategoryFilter(e.target.value))}
            className="min-h-[34px] rounded-lg border border-[#232734] bg-[#0B0C10] px-3 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="">All Categories</option>
            {(summary?.categories || []).map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by event type"
            value={eventTypeFilter}
            onChange={(e) => handleFilterChange(() => setEventTypeFilter(e.target.value))}
            className="min-h-[34px] rounded-lg border border-[#232734] bg-[#0B0C10] px-3 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
          >
            {EVENT_TYPE_OPTIONS.map((ev) => (
              <option key={ev.value} value={ev.value}>
                {ev.label}
              </option>
            ))}
          </select>

          {(itemFilter || categoryFilter || eventTypeFilter) && (
            <button
              type="button"
              onClick={() =>
                handleFilterChange(() => {
                  setItemFilter('');
                  setCategoryFilter('');
                  setEventTypeFilter('');
                })
              }
              className="min-h-[34px] rounded-lg border border-[#2A2F3F] px-2.5 py-1.5 text-xs text-zinc-400 hover:text-zinc-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Migration Notice if SQL migration hasn't been executed */}
      {summary?.migrationRequired && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 space-y-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="space-y-1 flex-1">
              <p className="font-semibold text-amber-100">
                Analytics Database Migration Pending in Supabase
              </p>
              <p className="text-amber-200/90 leading-relaxed">
                Verified paid orders and catalog items are displayed below, but first-party event tracking and persistent download-click counters require running the analytics SQL migration in your Supabase SQL Editor.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pl-7">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(analyticsMigrationSql);
                  setCopiedAnalyticsSql(true);
                  window.setTimeout(() => setCopiedAnalyticsSql(false), 2500);
                } catch {
                  setShowAnalyticsSqlPreview(true);
                }
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              {copiedAnalyticsSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedAnalyticsSql ? 'Copied SQL!' : 'Copy Analytics SQL'}</span>
            </button>

            <a
              href="https://supabase.com/dashboard/project/uohlrkrrykqzzudsejmd/sql/new"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3 py-1.5 text-xs font-semibold text-zinc-100 hover:border-blue-500/50"
            >
              <ExternalLink className="h-3.5 w-3.5 text-blue-400" />
              <span>Open Supabase SQL Editor</span>
            </a>

            <button
              type="button"
              onClick={() => void fetchSummaryAndActivity(false)}
              disabled={loading}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-[#0B0C10] px-3 py-1.5 text-xs font-semibold text-amber-100 hover:border-amber-400 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Check &amp; Sync</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAnalyticsSqlPreview((prev) => !prev)}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-amber-200/80 hover:text-amber-100 underline cursor-pointer"
            >
              {showAnalyticsSqlPreview ? 'Hide SQL' : 'View SQL'}
            </button>
          </div>

          {showAnalyticsSqlPreview && (
            <div className="pl-7">
              <pre className="max-h-64 overflow-auto rounded-lg border border-[#232734] bg-[#0B0C10] p-3 font-mono-tabular text-[11px] leading-relaxed text-zinc-200 select-all">
                {analyticsMigrationSql}
              </pre>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading && !summary ? (
        <div className="flex min-h-[240px] items-center justify-center rounded-xl border border-[#232734] bg-[#111217]">
          <Loader2 className="h-6 w-6 animate-spin text-blue-400" />
        </div>
      ) : summary ? (
        <>
          {/* Section A: Visitors & Traffic KPIs */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-xl border border-[#232734] bg-[#111217] p-4">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Total Visits</span>
                <Users className="h-3.5 w-3.5 text-blue-400" />
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-zinc-100">
                {summary.overview.totalVisits.toLocaleString('en-US')}
              </div>
              <div className="mt-1 font-mono-tabular text-[11px] text-zinc-500">
                Avg {formatDuration(summary.overview.avgSessionDurationSec)} / visit
              </div>
            </div>

            <div className="rounded-xl border border-[#232734] bg-[#111217] p-4">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Est. Unique Visitors (Anon)</span>
                <Globe className="h-3.5 w-3.5 text-blue-400" />
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-zinc-100">
                {summary.overview.estimatedUniqueVisitors.toLocaleString('en-US')}
              </div>
              <div className="mt-1 font-mono-tabular text-[11px] text-zinc-500">
                {summary.overview.newVisitors} new · {summary.overview.returningVisitors} returning
              </div>
            </div>

            <div className="rounded-xl border border-[#232734] bg-[#111217] p-4">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Total Page Views</span>
                <MousePointerClick className="h-3.5 w-3.5 text-blue-400" />
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-zinc-100">
                {summary.overview.totalPageViews.toLocaleString('en-US')}
              </div>
              <div className="mt-1 font-mono-tabular text-[11px] text-zinc-500">
                {summary.funnel.productClicks.toLocaleString('en-US')} product clicks
              </div>
            </div>

            <div className="rounded-xl border border-[#232734] bg-[#111217] p-4">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Download Clicks (Lifetime)</span>
                <Download className="h-3.5 w-3.5 text-blue-400" />
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-blue-400">
                {summary.funnel.totalDownloadClicksLifetime.toLocaleString('en-US')}
              </div>
              <div className="mt-1 font-mono-tabular text-[11px] text-zinc-500">
                +{summary.funnel.totalDownloadClicksPeriod.toLocaleString('en-US')} this period ·{' '}
                {summary.funnel.totalCopyLinkClicksPeriod.toLocaleString('en-US')} copies
              </div>
            </div>

            <div className="col-span-2 rounded-xl border border-[#232734] bg-[#111217] p-4 sm:col-span-1">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Confirmed Paid Revenue</span>
                <ShoppingBag className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <div className="mt-2 font-mono-tabular text-xl font-bold text-emerald-400 truncate">
                {formatRevenueMap(summary.funnel.revenueByCurrency)}
              </div>
              <div className="mt-1 font-mono-tabular text-[11px] text-zinc-500">
                {summary.funnel.confirmedPayments} paid orders · {summary.funnel.checkoutToPaidRatePct}% conv
              </div>
            </div>
          </div>

          {/* Time Series Chart */}
          <div className="rounded-xl border border-[#232734] bg-[#111217] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-zinc-100">
                  Activity Over Time
                </h3>
                <p className="font-mono-tabular text-xs text-zinc-400">
                  {hoveredBucket
                    ? `${hoveredBucket.label}: ${hoveredBucket[chartMetric].toLocaleString('en-US')} ${
                        CHART_METRIC_OPTIONS.find((m) => m.key === chartMetric)?.label || ''
                      }`
                    : 'Hover or tap any bar to inspect interval values'}
                </p>
              </div>
              <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[#232734] bg-[#0B0C10] p-0.5">
                {CHART_METRIC_OPTIONS.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setChartMetric(m.key)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      chartMetric === m.key
                        ? 'bg-blue-600 text-white'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5 flex h-44 items-end gap-1 border-b border-[#232734] pb-1">
              {chartSeries.map((pt) => {
                const val = Number(pt[chartMetric] || 0);
                const heightPct = val > 0 ? Math.max(6, Math.round((val / maxChartVal) * 100)) : 2;
                return (
                  <div
                    key={pt.bucket}
                    onMouseEnter={() => setHoveredBucket(pt)}
                    onMouseLeave={() => setHoveredBucket(null)}
                    title={`${pt.label}: ${val}`}
                    className="group relative flex h-full flex-1 flex-col items-center justify-end"
                  >
                    <div
                      className={`w-full max-w-[18px] rounded-t transition-colors ${
                        val > 0
                          ? 'bg-blue-500/80 group-hover:bg-blue-400'
                          : 'bg-[#1B1E29]'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex items-center justify-between font-mono-tabular text-[11px] text-zinc-500">
              <span>{chartSeries[0]?.label || ''}</span>
              <span>Peak: {maxChartVal.toLocaleString('en-US')}</span>
              <span>{chartSeries[chartSeries.length - 1]?.label || ''}</span>
            </div>
          </div>

          {/* Traffic Breakdowns: Pages, Sources, Devices, Countries */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#232734] bg-[#111217] p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Top Pages
              </h4>
              <div className="mt-3 space-y-2 text-xs">
                {summary.breakdowns.topPages.length === 0 ? (
                  <p className="text-zinc-500">No page views recorded yet.</p>
                ) : (
                  summary.breakdowns.topPages.map((pg) => (
                    <div key={pg.path} className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono-tabular text-zinc-200">{pg.path}</span>
                      <span className="font-mono-tabular text-zinc-400 shrink-0">
                        {pg.views.toLocaleString('en-US')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[#232734] bg-[#111217] p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Traffic Sources
              </h4>
              <div className="mt-3 space-y-2 text-xs">
                {summary.breakdowns.trafficSources.length === 0 ? (
                  <p className="text-zinc-500">No referrer data recorded yet.</p>
                ) : (
                  summary.breakdowns.trafficSources.map((src) => (
                    <div key={src.source} className="flex items-center justify-between gap-2">
                      <span className="truncate text-zinc-200">{src.source}</span>
                      <span className="font-mono-tabular text-zinc-400 shrink-0">
                        {src.visits.toLocaleString('en-US')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[#232734] bg-[#111217] p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Devices
              </h4>
              <div className="mt-3 space-y-2 text-xs">
                {summary.breakdowns.devices.length === 0 ? (
                  <p className="text-zinc-500">No device telemetry recorded yet.</p>
                ) : (
                  summary.breakdowns.devices.map((dev) => (
                    <div key={dev.device} className="flex items-center justify-between gap-2">
                      <span className="capitalize text-zinc-200">{dev.device}</span>
                      <span className="font-mono-tabular text-zinc-400 shrink-0">
                        {dev.sessions} ({dev.pct}%)
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[#232734] bg-[#111217] p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Countries
              </h4>
              <div className="mt-3 space-y-2 text-xs">
                {summary.breakdowns.countries.length === 0 ? (
                  <p className="text-zinc-500">No country data recorded yet.</p>
                ) : (
                  summary.breakdowns.countries.map((c) => (
                    <div key={c.country} className="flex items-center justify-between gap-2">
                      <span className="text-zinc-200">{c.country}</span>
                      <span className="font-mono-tabular text-zinc-400 shrink-0">
                        {c.sessions.toLocaleString('en-US')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Section B: Conversion Funnel & Search Behavior */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Funnel */}
            <div className="rounded-xl border border-[#232734] bg-[#111217] p-5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-zinc-100">
                  Checkout &amp; Delivery Funnel
                </h3>
                <span className="font-mono-tabular text-xs text-emerald-400">
                  {summary.funnel.checkoutToPaidRatePct}% Checkout → Paid
                </span>
              </div>

              <div className="mt-4 space-y-3">
                {[
                  { label: 'Item Card Clicks', value: summary.funnel.productClicks },
                  { label: 'Download Now / Buy Clicks', value: summary.funnel.buyNowClicks },
                  { label: 'Checkout Submissions', value: summary.funnel.checkoutStarts },
                  { label: 'Confirmed Paid Orders', value: summary.funnel.confirmedPayments },
                  { label: 'Post-Purchase Download Clicks', value: summary.funnel.totalDownloadClicksPeriod },
                ].map((stage, idx, arr) => {
                  const top = Math.max(1, ...arr.map((s) => s.value));
                  const widthPct = stage.value > 0 ? Math.max(4, Math.round((stage.value / top) * 100)) : 0;
                  return (
                    <div key={stage.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-zinc-300">
                          {idx + 1}. {stage.label}
                        </span>
                        <span className="font-mono-tabular font-semibold text-zinc-100">
                          {stage.value.toLocaleString('en-US')}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded bg-[#0B0C10]">
                        <div
                          className={`h-full rounded ${
                            idx === 3 ? 'bg-emerald-500' : 'bg-blue-500'
                          }`}
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Search Insights */}
            <div className="rounded-xl border border-[#232734] bg-[#111217] p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Search className="h-4 w-4 text-blue-400" />
                  <h3 className="font-display text-sm font-semibold text-zinc-100">
                    Search Queries &amp; Conversion Attribution
                  </h3>
                </div>
                <span className="font-mono-tabular text-xs text-zinc-400">
                  {summary.searchStats.totalSearches} searches
                </span>
              </div>

              <div className="mt-4 grid grid-cols-4 gap-2 border-b border-[#1D202C] pb-4 text-center">
                <div>
                  <div className="font-mono-tabular text-base font-bold text-zinc-100">
                    {summary.searchStats.totalSearches}
                  </div>
                  <div className="text-[11px] text-zinc-500">Searches</div>
                </div>
                <div>
                  <div className="font-mono-tabular text-base font-bold text-amber-400">
                    {summary.searchStats.zeroResultCount}
                  </div>
                  <div className="text-[11px] text-zinc-500">Zero Results</div>
                </div>
                <div>
                  <div className="font-mono-tabular text-base font-bold text-zinc-100">
                    {summary.searchStats.postSearchOpens}
                  </div>
                  <div className="text-[11px] text-zinc-500">Opened</div>
                </div>
                <div>
                  <div className="font-mono-tabular text-base font-bold text-emerald-400">
                    {summary.searchStats.postSearchPurchases}
                  </div>
                  <div className="text-[11px] text-zinc-500">Purchased</div>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Top Queries
                  </h4>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {summary.searchStats.topQueries.length === 0 ? (
                      <p className="text-zinc-500">No search queries tracked yet.</p>
                    ) : (
                      summary.searchStats.topQueries.slice(0, 6).map((q) => (
                        <div key={q.query} className="flex items-center justify-between gap-2">
                          <span className="truncate text-zinc-200">{q.query}</span>
                          <span className="font-mono-tabular text-zinc-400 shrink-0">
                            {q.searches}x · {q.avgResults} hits
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div>
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Zero-Result Demand
                  </h4>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {summary.searchStats.zeroResultQueries.length === 0 ? (
                      <p className="text-zinc-500">No missed searches in this range.</p>
                    ) : (
                      summary.searchStats.zeroResultQueries.slice(0, 6).map((q) => (
                        <div key={q.query} className="flex items-center justify-between gap-2">
                          <span className="truncate text-amber-300">{q.query}</span>
                          <span className="font-mono-tabular text-amber-400/90 shrink-0">
                            {q.searches}x
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Section C: Automatic Popularity Ranking Table */}
          <div className="rounded-xl border border-[#232734] bg-[#111217]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232734] px-5 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-blue-400" />
                  <h3 className="font-display text-sm font-semibold text-zinc-100">
                    Product &amp; Mega Bundle Popularity Ranking
                  </h3>
                </div>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Sorted automatically by accumulated{' '}
                  <strong className="text-zinc-200">Download Clicks</strong> (Download button &amp; Google Drive link clicks tracked on-site; third-party Google Drive file transfer completion is not observable).
                </p>
              </div>
              <span className="font-mono-tabular text-xs text-zinc-400">
                {summary.ranking.length} catalog items
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#232734] bg-[#0D0E13] text-zinc-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Rank</th>
                    <th className="px-4 py-3 font-medium">Product / Mega Bundle</th>
                    <th className="px-3 py-3 font-medium text-right">Impr.</th>
                    <th className="px-3 py-3 font-medium text-right">Clicks</th>
                    <th className="px-3 py-3 font-medium text-right">Audio</th>
                    <th className="px-3 py-3 font-medium text-right">Checkout</th>
                    <th className="px-3 py-3 font-medium text-right">Paid</th>
                    <th className="px-3 py-3 font-medium text-right">Revenue</th>
                    <th className="px-3 py-3 font-medium text-right">Conv %</th>
                    <th className="px-3 py-3 font-medium text-right">Historical</th>
                    <th className="px-3 py-3 font-medium text-right">New</th>
                    <th className="px-4 py-3 font-medium text-right text-blue-300">
                      Download Clicks
                    </th>
                    <th className="px-3 py-3 font-medium text-right">Copy Clicks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D202C]">
                  {summary.ranking.map((item: PopularityRankItem) => {
                    const isBundle = item.itemType === 'mega_bundle';
                    const hasFolders = Boolean(item.folderStats && item.folderStats.length > 0);
                    const expanded = Boolean(expandedBundles[item.itemId]);
                    return (
                      <React.Fragment key={`${item.itemType}:${item.itemId}`}>
                        <tr className="hover:bg-[#151720]">
                          <td className="px-4 py-3 font-mono-tabular whitespace-nowrap">
                            <span className="font-semibold text-zinc-100">#{item.rank}</span>
                            {typeof item.periodRankDelta === 'number' &&
                              item.periodRankDelta !== 0 && (
                                <span
                                  className={`ml-1.5 inline-flex items-center text-[11px] ${
                                    item.periodRankDelta > 0
                                      ? 'text-emerald-400'
                                      : 'text-rose-400'
                                  }`}
                                >
                                  {item.periodRankDelta > 0 ? (
                                    <>
                                      <ArrowUp className="h-3 w-3" />
                                      {item.periodRankDelta}
                                    </>
                                  ) : (
                                    <>
                                      <ArrowDown className="h-3 w-3" />
                                      {Math.abs(item.periodRankDelta)}
                                    </>
                                  )}
                                </span>
                              )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-zinc-100">{item.name}</span>
                              {hasFolders && (
                                <button
                                  type="button"
                                  onClick={() => toggleBundleExpand(item.itemId)}
                                  className="inline-flex items-center gap-1 rounded border border-[#2A2F3F] bg-[#0B0C10] px-1.5 py-0.5 text-[10px] font-medium text-blue-300 hover:border-blue-500/50 cursor-pointer"
                                >
                                  <Layers className="h-2.5 w-2.5" />
                                  <span>{item.folderStats!.length} folders</span>
                                  {expanded ? (
                                    <ChevronUp className="h-2.5 w-2.5" />
                                  ) : (
                                    <ChevronDown className="h-2.5 w-2.5" />
                                  )}
                                </button>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-zinc-500">
                              {isBundle ? 'Mega Bundle' : item.category} ·{' '}
                              <span className={item.published ? 'text-emerald-400/90' : 'text-zinc-500'}>
                                {item.published ? 'Live' : 'Hidden'}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular text-zinc-300">
                            {item.impressions.toLocaleString('en-US')}
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular text-zinc-300">
                            {item.productClicks.toLocaleString('en-US')}
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular text-zinc-400">
                            {item.audioPreviews.toLocaleString('en-US')}
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular text-zinc-300">
                            {item.checkoutStarts.toLocaleString('en-US')}
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular font-semibold text-emerald-400">
                            {item.confirmedOrders.toLocaleString('en-US')}
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular text-zinc-200 whitespace-nowrap">
                            {formatRevenueMap(item.revenueByCurrency)}
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular text-zinc-300">
                            {item.conversionRatePct}%
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular text-zinc-400">
                            {item.historicalClicks.toLocaleString('en-US')}
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular text-zinc-300">
                            {item.newClicks.toLocaleString('en-US')}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular font-bold text-blue-400">
                            {item.totalDownloadClicks.toLocaleString('en-US')}
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular text-zinc-400">
                            {item.copyLinkClicks.toLocaleString('en-US')}
                          </td>
                        </tr>
                        {hasFolders && expanded && (
                          <tr className="bg-[#0B0C10]">
                            <td colSpan={13} className="px-6 py-3">
                              <div className="space-y-1.5">
                                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                                  Mega Bundle Folder Engagement Breakdown
                                </div>
                                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                  {item.folderStats!.map((f) => (
                                    <div
                                      key={f.linkId}
                                      className="flex items-center justify-between gap-3 rounded-lg border border-[#232734] bg-[#111217] px-3 py-2 text-xs"
                                    >
                                      <span className="flex items-center gap-1.5 truncate text-zinc-200">
                                        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                                        <span className="truncate">{f.linkName}</span>
                                      </span>
                                      <span className="flex items-center gap-3 font-mono-tabular text-[11px] shrink-0">
                                        <span className="inline-flex items-center gap-1 text-blue-300">
                                          <ExternalLink className="h-3 w-3" />
                                          {f.downloadClicks}
                                        </span>
                                        <span className="inline-flex items-center gap-1 text-zinc-400">
                                          <Copy className="h-3 w-3" />
                                          {f.copyLinkClicks}
                                        </span>
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section D: Live / Recent Activity Feed */}
          <div className="rounded-xl border border-[#232734] bg-[#111217]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232734] px-5 py-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-zinc-100">
                  Recent Storefront Activity Feed
                </h3>
                <p className="text-xs text-zinc-400">
                  Timestamped anonymous customer events across pages, searches, checkouts, and download clicks.
                </p>
              </div>
              <span className="font-mono-tabular text-xs text-zinc-400">
                {activity ? `${activity.total.toLocaleString('en-US')} total events` : '—'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#232734] bg-[#0D0E13] text-zinc-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Time</th>
                    <th className="px-4 py-3 font-medium">Event</th>
                    <th className="px-4 py-3 font-medium">Item / Folder / Page</th>
                    <th className="px-4 py-3 font-medium">Search Query</th>
                    <th className="px-4 py-3 font-medium">Visitor (Anon)</th>
                    <th className="px-4 py-3 font-medium">Device · Country</th>
                    <th className="px-4 py-3 font-medium">Referrer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D202C]">
                  {!activity || activity.events.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-zinc-500">
                        No tracked storefront events match the active filters yet.
                      </td>
                    </tr>
                  ) : (
                    activity.events.map((ev) => (
                      <tr key={ev.id || ev.eventId || `${ev.createdAt}-${ev.eventType}`} className="hover:bg-[#151720]">
                        <td className="px-4 py-2.5 font-mono-tabular text-zinc-400 whitespace-nowrap">
                          {formatTimestamp(ev.createdAt)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap font-medium text-zinc-200">
                          {formatEventLabel(ev.eventType)}
                        </td>
                        <td className="px-4 py-2.5 max-w-[260px]">
                          <div className="truncate text-zinc-100">
                            {ev.itemName || ev.pagePath}
                            {ev.linkName ? ` · ${ev.linkName}` : ''}
                          </div>
                          {ev.itemName && (
                            <div className="truncate font-mono-tabular text-[11px] text-zinc-500">
                              {ev.pagePath}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-300">
                          {ev.searchQuery ? (
                            <span className="font-mono-tabular">
                              &ldquo;{ev.searchQuery}&rdquo;
                              {typeof ev.resultsCount === 'number' ? ` (${ev.resultsCount})` : ''}
                            </span>
                          ) : (
                            <span className="text-zinc-600">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono-tabular text-[11px] text-zinc-400">
                          {ev.visitorId ? ev.visitorId.slice(0, 14) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-300 capitalize whitespace-nowrap">
                          {ev.deviceType} · {ev.countryCode || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-400 truncate max-w-[160px]">
                          {ev.referrer || 'Direct'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {activity && activity.total > activity.pageSize && (
              <div className="flex items-center justify-between border-t border-[#232734] px-5 py-3 text-xs">
                <span className="font-mono-tabular text-zinc-400">
                  Page {activity.page} of {totalActivityPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={activity.page <= 1 || activityLoading}
                    onClick={() => {
                      const next = Math.max(1, activity.page - 1);
                      setPage(next);
                      fetchActivityOnly(next);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2A2F3F] bg-[#171922] px-2.5 py-1 text-zinc-200 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    disabled={activity.page >= totalActivityPages || activityLoading}
                    onClick={() => {
                      const next = Math.min(totalActivityPages, activity.page + 1);
                      setPage(next);
                      fetchActivityOnly(next);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2A2F3F] bg-[#171922] px-2.5 py-1 text-zinc-200 disabled:opacity-40 cursor-pointer"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
