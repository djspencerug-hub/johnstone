import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAccumulatedDownloadClicks,
  normalizeSortMode,
  sortCatalogProducts,
  sortMegaBundles,
} from '../src/lib/popularity.ts';
import {
  aggregateAnalyticsSummary,
  buildActivityFeedResponse,
  validateAndSanitizeAnalyticsBatch,
} from '../src/lib/analyticsServer.ts';
import type { MegaBundlePublic, Product } from '../src/types/store.ts';

function makeProduct(overrides: Partial<Product> & { id: string; name: string }): Product {
  return {
    category: 'Music Library',
    price: 'UGX 50,000',
    cover: '',
    description: '',
    published: true,
    sort_order: 10,
    ...overrides,
  };
}

function makeBundle(
  overrides: Partial<MegaBundlePublic> & { id: string; name: string },
): MegaBundlePublic {
  return {
    description: '',
    price_ugx: 150000,
    cover_url: '',
    link_count: 3,
    is_active: true,
    show_on_storefront: true,
    sort_order: 10,
    ...overrides,
  };
}

test('popularity: sums historical + new download clicks and preserves zero-click products', () => {
  const pA = makeProduct({
    id: 'a',
    name: 'Pack Alpha',
    sort_order: 1,
    historical_download_clicks: 0,
    new_download_clicks: 2,
    download_clicks_total: 2,
    price: 'UGX 40,000',
    created_at: '2026-10-01T00:00:00Z',
  });
  const pB = makeProduct({
    id: 'b',
    name: 'Pack Bravo',
    sort_order: 2,
    historical_download_clicks: 5,
    new_download_clicks: 3,
    download_clicks_total: 8,
    price: 'UGX 80,000',
    created_at: '2026-11-01T00:00:00Z',
  });
  const pZero1 = makeProduct({
    id: 'z1',
    name: 'Zero One',
    sort_order: 3,
    download_clicks_total: 0,
    price: 'UGX 25,000',
    created_at: '2026-12-01T00:00:00Z',
  });
  const pZero2 = makeProduct({
    id: 'z2',
    name: 'Zero Two',
    sort_order: 4,
    price: 'UGX 120,000',
    created_at: '2026-09-01T00:00:00Z',
  });

  assert.equal(getAccumulatedDownloadClicks(pB), 8);
  assert.equal(normalizeSortMode('unknown_value'), 'most_popular');
  assert.equal(normalizeSortMode('manual'), 'manual');

  const byPopularity = sortCatalogProducts([pZero2, pA, pZero1, pB], 'most_popular');
  assert.deepEqual(
    byPopularity.map((p) => p.id),
    ['b', 'a', 'z1', 'z2'],
  );

  const byManual = sortCatalogProducts([pB, pZero2, pA, pZero1], 'manual');
  assert.deepEqual(
    byManual.map((p) => p.id),
    ['a', 'b', 'z1', 'z2'],
  );

  const byNewest = sortCatalogProducts([pA, pZero2, pB, pZero1], 'newest');
  assert.deepEqual(
    byNewest.map((p) => p.id),
    ['z1', 'b', 'a', 'z2'],
  );

  const byPriceAsc = sortCatalogProducts([pZero2, pB, pA, pZero1], 'price_asc');
  assert.deepEqual(
    byPriceAsc.map((p) => p.id),
    ['z1', 'a', 'b', 'z2'],
  );

  const byPriceDesc = sortCatalogProducts([pZero1, pA, pB, pZero2], 'price_desc');
  assert.deepEqual(
    byPriceDesc.map((p) => p.id),
    ['z2', 'b', 'a', 'z1'],
  );
});

test('popularity: sorts Mega Bundles deterministically by accumulated download clicks', () => {
  const b1 = makeBundle({
    id: 'b1',
    name: 'Starter Bundle',
    sort_order: 1,
    historical_download_clicks: 1,
    new_download_clicks: 1,
    download_clicks_total: 2,
  });
  const b2 = makeBundle({
    id: 'b2',
    name: 'DJ Mega Vault',
    sort_order: 2,
    historical_download_clicks: 4,
    new_download_clicks: 6,
    download_clicks_total: 10,
  });
  const b3 = makeBundle({
    id: 'b3',
    name: 'Zero Bundle',
    sort_order: 3,
    download_clicks_total: 0,
  });

  const sorted = sortMegaBundles([b3, b1, b2], 'most_popular');
  assert.deepEqual(
    sorted.map((b) => b.id),
    ['b2', 'b1', 'b3'],
  );
});

test('analyticsServer: rejects spoofed payment_confirmed, invalid batches, and scrubs email PII', () => {
  const spoofed = validateAndSanitizeAnalyticsBatch({
    events: [
      {
        event_id: 'ev-spoof-1',
        session_id: 'sess_abcdef123',
        visitor_id: 'vis_abcdef123',
        event_type: 'payment_confirmed',
      },
    ],
  });
  assert.equal(spoofed.valid, false);

  const oversized = validateAndSanitizeAnalyticsBatch({
    events: Array.from({ length: 26 }, (_, idx) => ({
      event_id: `ev-${idx}`,
      session_id: 'sess_abcdef123',
      visitor_id: 'vis_abcdef123',
      event_type: 'page_view',
    })),
  });
  assert.equal(oversized.valid, false);

  const shortIds = validateAndSanitizeAnalyticsBatch({
    events: [
      {
        session_id: '123',
        visitor_id: 'vis',
        event_type: 'page_view',
      },
    ],
  });
  assert.equal(shortIds.valid, false);

  const valid = validateAndSanitizeAnalyticsBatch(
    {
      events: [
        {
          event_id: 'ev-search-1',
          session_id: 'sess_abcdef123',
          visitor_id: 'vis_abcdef123',
          event_type: 'search',
          page_path: '/music-library?token=secret',
          search_query: 'amapiano for user@example.com',
          results_count: 3,
          device_type: 'mobile',
        },
      ],
    },
    'UG',
  );
  assert.equal(valid.valid, true);
  if (valid.valid) {
    assert.equal(valid.events[0].page_path, '/music-library');
    assert.equal(valid.events[0].search_query, 'amapiano for [redacted]');
    assert.equal(valid.events[0].country_code, 'UG');
  }
});

test('analyticsServer: aggregates funnel strictly from paid orders, search attribution, and Mega Bundle folder stats', () => {
  const nowIso = '2026-12-08T10:00:00.000Z';
  const nowMs = Date.parse(nowIso);

  const summary = aggregateAnalyticsSummary({
    range: '30d',
    nowMs,
    events: [
      {
        id: '1',
        event_id: 'e1',
        session_id: 's1',
        visitor_id: 'v1',
        event_type: 'page_view',
        page_path: '/music-library',
        device_type: 'desktop',
        country_code: 'UG',
        created_at: nowIso,
      },
      {
        id: '2',
        event_id: 'e2',
        session_id: 's1',
        visitor_id: 'v1',
        event_type: 'search',
        page_path: '/music-library',
        search_query: 'dancehall',
        results_count: 2,
        created_at: nowIso,
      },
      {
        id: '3',
        event_id: 'e3',
        session_id: 's1',
        visitor_id: 'v1',
        event_type: 'search',
        page_path: '/music-library',
        search_query: 'nonexistent pack',
        results_count: 0,
        created_at: nowIso,
      },
      {
        id: '4',
        event_id: 'e4',
        session_id: 's1',
        visitor_id: 'v1',
        event_type: 'product_click',
        item_type: 'product',
        item_id: 'p1',
        item_name: 'Dancehall Vol 1',
        category: 'Music Library',
        search_query: 'dancehall',
        metadata: { via_search: true },
        created_at: nowIso,
      },
      {
        id: '5',
        event_id: 'e5',
        session_id: 's1',
        visitor_id: 'v1',
        event_type: 'checkout_start',
        item_type: 'product',
        item_id: 'p1',
        item_name: 'Dancehall Vol 1',
        category: 'Music Library',
        search_query: 'dancehall',
        metadata: { via_search: true },
        created_at: nowIso,
      },
      {
        id: '6',
        event_id: 'e6',
        session_id: 's2',
        visitor_id: 'v2',
        event_type: 'download_click',
        item_type: 'mega_bundle',
        item_id: 'b1',
        item_name: 'Uganda Club Mega Bundle',
        link_id: 'l1',
        link_name: 'Afrobeats Folder',
        category: 'Mega Bundle',
        created_at: nowIso,
      },
      {
        id: '7',
        event_id: 'e7',
        session_id: 's2',
        visitor_id: 'v2',
        event_type: 'copy_link_click',
        item_type: 'mega_bundle',
        item_id: 'b1',
        item_name: 'Uganda Club Mega Bundle',
        link_id: 'l1',
        link_name: 'Afrobeats Folder',
        category: 'Mega Bundle',
        created_at: nowIso,
      },
    ],
    prevEvents: [],
    sessions: [
      {
        session_id: 's1',
        visitor_id: 'v1',
        first_seen_at: '2026-12-08T09:58:00.000Z',
        last_seen_at: nowIso,
        device_type: 'desktop',
        country_code: 'UG',
        referrer: 'google.com',
        is_returning: false,
      },
      {
        session_id: 's2',
        visitor_id: 'v2',
        first_seen_at: '2026-12-08T09:59:00.000Z',
        last_seen_at: nowIso,
        device_type: 'mobile',
        country_code: 'KE',
        referrer: '',
        is_returning: true,
      },
    ],
    orders: [
      {
        id: 'ord-paid-1',
        item_type: 'product',
        pack_id: 'p1',
        amount: 50000,
        currency: 'UGX',
        status: 'paid',
        created_at: nowIso,
      },
      {
        id: 'ord-pending-1',
        item_type: 'product',
        pack_id: 'p1',
        amount: 999999,
        currency: 'UGX',
        status: 'pending',
        created_at: nowIso,
      },
    ],
    products: [
      {
        id: 'p1',
        name: 'Dancehall Vol 1',
        category: 'Music Library',
        published: true,
        sort_order: 1,
        historical_download_clicks: 0,
        new_download_clicks: 0,
        download_clicks_total: 0,
      },
    ],
    bundles: [
      {
        id: 'b1',
        name: 'Uganda Club Mega Bundle',
        is_active: true,
        show_on_storefront: true,
        sort_order: 1,
        historical_download_clicks: 2,
        new_download_clicks: 1,
        download_clicks_total: 3,
        copy_link_clicks_total: 1,
      },
    ],
    bundleLinks: [
      {
        id: 'l1',
        bundle_id: 'b1',
        link_name: 'Afrobeats Folder',
        download_clicks: 1,
        copy_link_clicks: 1,
      },
    ],
  });

  // Paid revenue must ONLY count 'paid', never 'pending' (999,999 UGX excluded)
  assert.equal(summary.funnel.confirmedPayments, 1);
  assert.equal(summary.funnel.revenueByCurrency.UGX, 50000);
  assert.equal(summary.searchStats.totalSearches, 2);
  assert.equal(summary.searchStats.zeroResultCount, 1);
  assert.equal(summary.searchStats.postSearchOpens, 1);
  assert.equal(summary.searchStats.postSearchPurchases, 1);

  // Mega Bundle ranks #1 (3 total download clicks vs 0) and exposes folder breakdown
  assert.equal(summary.ranking[0].itemId, 'b1');
  assert.equal(summary.ranking[0].totalDownloadClicks, 3);
  assert.equal(summary.ranking[0].folderStats?.[0]?.linkName, 'Afrobeats Folder');
  assert.equal(summary.ranking[0].folderStats?.[0]?.downloadClicks, 1);
  assert.equal(summary.ranking[0].folderStats?.[0]?.copyLinkClicks, 1);

  const activity = buildActivityFeedResponse({
    events: [],
    total: 0,
    page: 1,
    pageSize: 25,
    migrationRequired: false,
  });
  assert.equal(activity.ok, true);
  assert.equal(activity.events.length, 0);
});
