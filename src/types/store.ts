export type SectionSlug =
  | 'home'
  | 'dj-drops'
  | 'music-library'
  | 'dj-software'
  | 'checkout'
  | 'support'
  | 'order-status'
  | 'admin';

export type OrderStatus = 'pending' | 'paid' | 'failed' | 'cancelled';

export type StoreSortMode =
  | 'most_popular'
  | 'newest'
  | 'price_asc'
  | 'price_desc'
  | 'manual';

export interface DeliveryLinkItem {
  id: string;
  name: string;
  url: string;
  sort_order?: number;
}

export interface MegaBundleLink {
  id: string;
  bundle_id: string;
  link_name: string;
  drive_url: string;
  sort_order: number;
  download_clicks?: number;
  copy_link_clicks?: number;
  created_at?: string;
  updated_at?: string;
}

export interface MegaBundlePublic {
  id: string;
  name: string;
  description: string;
  price_ugx: number;
  cover_url: string;
  link_count: number;
  is_active: boolean;
  show_on_storefront: boolean;
  sort_order: number;
  historical_download_clicks?: number;
  new_download_clicks?: number;
  download_clicks_total?: number;
  copy_link_clicks_total?: number;
  created_at?: string;
  updated_at?: string;
}

export interface MegaBundle extends MegaBundlePublic {
  links: MegaBundleLink[];
}

export interface Product {
  id: string;
  name: string;
  slug?: string;
  category: string;
  price: string;
  usd_price?: string | null;
  currency?: 'UGX' | 'USD' | string;
  cover: string;
  description: string;
  drive?: string;
  delivery_links?: DeliveryLinkItem[];
  order_link?: string | null;
  audio_url?: string | null;
  audio_path?: string | null;
  youtube_demo_url?: string | null;
  download_path?: string | null;
  delivery_instructions?: string | null;
  track_count?: number | null;
  ordering_enabled?: boolean;
  published: boolean;
  sort_order: number;
  historical_download_clicks?: number;
  new_download_clicks?: number;
  download_clicks_total?: number;
  copy_link_clicks_total?: number;
  created_at?: string;
  updated_at?: string;
}

export interface StoreSettings {
  whatsapp: string;
  accent: string;
  preview_link: string;
  preview_enabled: boolean;
  private_notes?: string;
  support_email?: string;
  price_pdf_url?: string;
  default_sort_mode?: StoreSortMode;
}

export interface PaymentOrder {
  id: string;
  order_reference?: string | null;
  pack_id?: string | null;
  bundle_id?: string | null;
  item_type?: 'product' | 'mega_bundle' | string;
  product_name?: string | null;
  customer_name?: string | null;
  customer_email?: string | null;
  customer_phone?: string | null;
  amount?: number | null;
  currency?: string | null;
  status: OrderStatus | string;
  jjuma_transaction_id?: string | null;
  delivery_status?: 'pending' | 'sent' | 'failed' | 'skipped_no_smtp' | 'not_applicable' | string;
  delivery_error?: string | null;
  download_url?: string | null;
  delivery_links?: DeliveryLinkItem[];
  created_at: string;
  updated_at?: string;
}

export interface PaymentEvent {
  id: string;
  delivery_id?: string | null;
  order_id?: string | null;
  jjuma_transaction_id?: string | null;
  event_type: string;
  processing_status: string;
  diagnostic_info?: string | null;
  created_at: string;
}

export interface SystemStatus {
  deliveryMode: 'on_site_download';
  serviceRoleConfigured: boolean;
  jjumaWebhookSecretConfigured: boolean;
  supabaseUrlConfigured: boolean;
}

export interface AudioTrack {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  cover?: string;
}

export interface CheckoutPayload {
  packId?: string;
  bundleId?: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  paymentMethod?: string;
  countryCode?: string;
}

export interface CheckoutResult {
  success: boolean;
  mode?: 'jjuma_session' | 'payment_link';
  payment_url?: string;
  order_reference?: string;
  item_type?: 'product' | 'mega_bundle';
  status?: OrderStatus;
  message?: string;
  error?: string;
}

export type AnalyticsEventType =
  | 'page_view'
  | 'product_impression'
  | 'product_view'
  | 'product_click'
  | 'search'
  | 'audio_preview'
  | 'buy_now_click'
  | 'checkout_start'
  | 'payment_confirmed'
  | 'download_click'
  | 'copy_link_click'
  | 'bundle_folder_click';

export type AnalyticsRange = 'today' | '7d' | '30d' | '90d' | 'all';

export interface AnalyticsBundleFolderStat {
  linkId: string;
  linkName: string;
  downloadClicks: number;
  copyLinkClicks: number;
}

export interface PopularityRankItem {
  rank: number;
  periodRankDelta: number | null;
  itemType: 'product' | 'mega_bundle';
  itemId: string;
  name: string;
  category: string;
  published: boolean;
  impressions: number;
  productClicks: number;
  audioPreviews: number;
  buyNowClicks: number;
  checkoutStarts: number;
  confirmedOrders: number;
  revenueByCurrency: Record<string, number>;
  conversionRatePct: number;
  historicalClicks: number;
  newClicks: number;
  totalDownloadClicks: number;
  recentPeriodClicks: number;
  copyLinkClicks: number;
  lastActivityAt: string | null;
  folderStats?: AnalyticsBundleFolderStat[];
}

export interface AnalyticsTimeSeriesPoint {
  bucket: string;
  label: string;
  visitors: number;
  pageViews: number;
  downloadClicks: number;
  paidOrders: number;
  revenueUgx: number;
}

export interface AnalyticsSummaryResponse {
  ok: boolean;
  migrationRequired?: boolean;
  range: AnalyticsRange;
  generatedAt: string;
  overview: {
    totalVisits: number;
    estimatedUniqueVisitors: number;
    newVisitors: number;
    returningVisitors: number;
    totalPageViews: number;
    avgSessionDurationSec: number;
  };
  funnel: {
    productClicks: number;
    buyNowClicks: number;
    checkoutStarts: number;
    confirmedPayments: number;
    checkoutToPaidRatePct: number;
    revenueByCurrency: Record<string, number>;
    totalDownloadClicksPeriod: number;
    totalDownloadClicksLifetime: number;
    totalCopyLinkClicksPeriod: number;
  };
  searchStats: {
    totalSearches: number;
    zeroResultCount: number;
    postSearchOpens: number;
    postSearchPurchases: number;
    topQueries: Array<{
      query: string;
      searches: number;
      avgResults: number;
      zeroResult: boolean;
    }>;
    zeroResultQueries: Array<{
      query: string;
      searches: number;
    }>;
  };
  breakdowns: {
    topPages: Array<{ path: string; views: number; visitors: number }>;
    trafficSources: Array<{ source: string; visits: number }>;
    devices: Array<{ device: string; sessions: number; pct: number }>;
    countries: Array<{ country: string; sessions: number }>;
  };
  timeSeries: AnalyticsTimeSeriesPoint[];
  ranking: PopularityRankItem[];
  catalogFilterOptions: Array<{
    key: string;
    itemId: string;
    itemType: 'product' | 'mega_bundle';
    name: string;
    category: string;
  }>;
  categories: string[];
}

export interface AnalyticsActivityRow {
  id: string;
  eventId: string | null;
  createdAt: string;
  eventType: AnalyticsEventType | string;
  itemType: 'product' | 'mega_bundle' | null;
  itemId: string | null;
  itemName: string | null;
  linkName: string | null;
  category: string | null;
  pagePath: string;
  searchQuery: string | null;
  resultsCount: number | null;
  deviceType: string;
  countryCode: string;
  referrer: string;
  sessionId: string;
  visitorId: string;
  amount: number | null;
  currency: string | null;
  viaSearch: boolean;
}

export interface AnalyticsActivityResponse {
  ok: boolean;
  migrationRequired?: boolean;
  events: AnalyticsActivityRow[];
  total: number;
  page: number;
  pageSize: number;
}
