import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  DEFAULT_ACCENT,
  DEFAULT_SUPPORT_EMAIL,
  DEFAULT_WHATSAPP,
  SUPABASE_URL,
  normalizeProduct,
  supabase,
} from '../lib/supabase';
import { normalizeMegaBundlePublic } from '../lib/megaBundles';
import { normalizeSortMode } from '../lib/popularity';
import type { MegaBundlePublic, Product, StoreSettings } from '../types/store';
import { runDiagnosticTest } from '../utils/test-connection';

export type AdminAuthStatus = 'unauthenticated' | 'checking' | 'authorized' | 'denied';

export type DiagnosticErrorClassification =
  | 'rls_or_permission'
  | 'schema_or_table'
  | 'auth_or_key'
  | 'network_or_connection'
  | 'unknown';

export interface ProductDiagnosticResult {
  ok: boolean;
  table: string;
  supabaseHost: string;
  schemaTier: 'extended' | 'base_with_demo' | 'base' | 'minimal' | 'none';
  status: number | null;
  statusText: string | null;
  count: number | null;
  sampleProduct: Record<string, unknown> | null;
  schemaWarning: string | null;
  error: {
    code: string | null;
    message: string;
    details: string | null;
    hint: string | null;
    classification: DiagnosticErrorClassification;
  } | null;
  rawResponse: unknown;
  durationMs: number;
}

declare global {
  interface Window {
    __omsProductDiagnostic?: () => Promise<ProductDiagnosticResult>;
  }
}

interface StoreContextValue {
  products: Product[];
  megaBundles: MegaBundlePublic[];
  settings: StoreSettings;
  loading: boolean;
  error: string | null;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  session: Session | null;
  authLoading: boolean;
  adminStatus: AdminAuthStatus;
  adminError: string | null;
  passwordRecoveryMode: boolean;
  clearPasswordRecovery: () => void;
  refreshStore: () => Promise<void>;
  runProductDiagnostic: () => Promise<ProductDiagnosticResult>;
  signInAdmin: (email: string, password: string) => Promise<{ error: string | null }>;
  signOutAdmin: () => Promise<void>;
}

const defaultSettings: StoreSettings = {
  whatsapp: DEFAULT_WHATSAPP,
  accent: DEFAULT_ACCENT,
  preview_link: '',
  preview_enabled: false,
  support_email: DEFAULT_SUPPORT_EMAIL,
  default_sort_mode: 'most_popular',
};

// Public storefront must NEVER select private fulfillment columns (drive, download_path, delivery_instructions)
const PUBLIC_PRODUCT_COLUMNS_EXTENDED =
  'id, name, slug, category, price, usd_price, cover, description, order_link, audio_url, youtube_demo_url, track_count, ordering_enabled, published, sort_order, historical_download_clicks, new_download_clicks, download_clicks_total, copy_link_clicks_total, created_at, updated_at';
const PUBLIC_PRODUCT_COLUMNS_BASE_WITH_DEMO =
  'id, name, category, price, usd_price, cover, description, order_link, audio_url, youtube_demo_url, published, sort_order, created_at, updated_at';
const PUBLIC_PRODUCT_COLUMNS_BASE =
  'id, name, category, price, usd_price, cover, description, order_link, audio_url, published, sort_order, created_at, updated_at';
const PUBLIC_PRODUCT_COLUMNS_MINIMAL =
  'id, name, category, price, cover, description, published, sort_order';

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === 'PGRST204' ||
    err.code === '42703' ||
    /column/i.test(err.message || '')
  );
}

interface QueryErrorDetails {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

function logProductQueryFailure(
  step: string,
  err: QueryErrorDetails | unknown,
  extra?: Record<string, unknown>,
) {
  const details =
    err && typeof err === 'object'
      ? {
          code: (err as QueryErrorDetails).code ?? null,
          message:
            (err as QueryErrorDetails).message ??
            (err instanceof Error ? err.message : String(err)),
          details: (err as QueryErrorDetails).details ?? null,
          hint: (err as QueryErrorDetails).hint ?? null,
        }
      : { message: String(err) };

  console.error('[StoreProvider] Product query failure', {
    table: 'music_packs',
    step,
    ...details,
    ...(extra || {}),
  });
}

function classifySupabaseError(
  err: QueryErrorDetails | unknown,
  status: number | null,
): DiagnosticErrorClassification {
  const code = err && typeof err === 'object' ? String((err as QueryErrorDetails).code || '') : '';
  const msg =
    err && typeof err === 'object'
      ? String(
          (err as QueryErrorDetails).message ||
            (err instanceof Error ? err.message : '') ||
            '',
        )
      : String(err || '');

  if (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 401 ||
    status === 403 ||
    /row-level security|permission denied|insufficient_privilege|not authorized/i.test(msg)
  ) {
    return 'rls_or_permission';
  }

  if (
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    code === '42P01' ||
    code === '42703' ||
    status === 404 ||
    /schema cache|does not exist|column|relation/i.test(msg)
  ) {
    return 'schema_or_table';
  }

  if (/invalid api key|jwt|apikey|signature/i.test(msg)) {
    return 'auth_or_key';
  }

  if (
    status === 0 ||
    (status !== null && status >= 500) ||
    /fetch failed|failed to fetch|network|timeout|enotfound|econnrefused|load failed/i.test(msg)
  ) {
    return 'network_or_connection';
  }

  return 'unknown';
}

export async function testSupabaseProductFetch(): Promise<ProductDiagnosticResult> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let supabaseHost = SUPABASE_URL;
  try {
    supabaseHost = new URL(SUPABASE_URL).hostname;
  } catch {
    // keep raw SUPABASE_URL string
  }

  const tiers: Array<{
    tier: 'extended' | 'base_with_demo' | 'base' | 'minimal';
    columns: string;
  }> = [
    { tier: 'extended', columns: PUBLIC_PRODUCT_COLUMNS_EXTENDED },
    { tier: 'base_with_demo', columns: PUBLIC_PRODUCT_COLUMNS_BASE_WITH_DEMO },
    { tier: 'base', columns: PUBLIC_PRODUCT_COLUMNS_BASE },
    { tier: 'minimal', columns: PUBLIC_PRODUCT_COLUMNS_MINIMAL },
  ];

  const attemptLogs: Array<{ tier: string; response: unknown }> = [];
  let schemaWarning: string | null = null;
  let lastErrorResponse: {
    error: QueryErrorDetails | null;
    status?: number | null;
    statusText?: string | null;
    count?: number | null;
  } | null = null;

  try {
    for (const { tier, columns } of tiers) {
      const response = await supabase
        .from('music_packs')
        .select(columns, { count: 'exact' })
        .eq('published', true)
        .order('sort_order', { ascending: true })
        .limit(1);

      attemptLogs.push({ tier, response });

      if (!response.error) {
        const durationMs = Math.round(
          (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt,
        );
        const rows = response.data as unknown as Array<Record<string, unknown>> | null;
        const sampleProduct = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;

        const result: ProductDiagnosticResult = {
          ok: true,
          table: 'music_packs',
          supabaseHost,
          schemaTier: tier,
          status: response.status ?? 200,
          statusText: response.statusText ?? 'OK',
          count: response.count ?? (Array.isArray(rows) ? rows.length : 0),
          sampleProduct,
          schemaWarning,
          error: null,
          rawResponse: attemptLogs.length === 1 ? response : attemptLogs,
          durationMs,
        };

        console.info('[StoreProvider Diagnostic] Sample product fetch SUCCEEDED', result);
        return result;
      }

      lastErrorResponse = response;
      if (isMissingColumnError(response.error)) {
        schemaWarning = `Column mismatch on ${tier} tier (${response.error.code || 'schema'}): ${response.error.message}`;
        console.warn(`[StoreProvider Diagnostic] ${schemaWarning}`, response);
        continue;
      }

      break;
    }

    const durationMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt,
    );
    const errObj = lastErrorResponse?.error;
    const status = lastErrorResponse?.status ?? null;
    const classification = classifySupabaseError(errObj, status);

    const result: ProductDiagnosticResult = {
      ok: false,
      table: 'music_packs',
      supabaseHost,
      schemaTier: 'none',
      status,
      statusText: lastErrorResponse?.statusText ?? null,
      count: lastErrorResponse?.count ?? null,
      sampleProduct: null,
      schemaWarning,
      error: {
        code: errObj?.code ?? null,
        message: errObj?.message || 'Unknown Supabase query error',
        details: errObj?.details ?? null,
        hint: errObj?.hint ?? null,
        classification,
      },
      rawResponse: attemptLogs.length === 1 ? lastErrorResponse : attemptLogs,
      durationMs,
    };

    console.error('[StoreProvider Diagnostic] Sample product fetch FAILED', {
      ...result,
      diagnosis:
        classification === 'rls_or_permission'
          ? 'Blocked by Supabase Row Level Security (RLS) or missing anon SELECT grant on public.music_packs.'
          : classification === 'schema_or_table'
            ? 'Schema, table, or column mismatch on public.music_packs.'
            : classification === 'auth_or_key'
              ? 'Invalid or mismatched Supabase anon key / JWT.'
              : classification === 'network_or_connection'
                ? 'Database network or connection failure reaching Supabase.'
                : 'Unexpected Supabase query error.',
    });

    return result;
  } catch (err) {
    const durationMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt,
    );
    const classification = classifySupabaseError(err, null);
    const message = err instanceof Error ? err.message : String(err);

    const result: ProductDiagnosticResult = {
      ok: false,
      table: 'music_packs',
      supabaseHost,
      schemaTier: 'none',
      status: null,
      statusText: null,
      count: null,
      sampleProduct: null,
      schemaWarning,
      error: {
        code: null,
        message,
        details: err instanceof Error ? err.stack ?? null : null,
        hint: null,
        classification,
      },
      rawResponse: { error: err, attempts: attemptLogs },
      durationMs,
    };

    console.error('[StoreProvider Diagnostic] Sample product fetch THREW exception', result);
    return result;
  }
}

const StoreContext = createContext<StoreContextValue | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [megaBundles, setMegaBundles] = useState<MegaBundlePublic[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(defaultSettings);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [adminStatus, setAdminStatus] = useState<AdminAuthStatus>('unauthenticated');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);

  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  const productsRef = useRef<Product[]>([]);
  productsRef.current = products;

  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);
  const diagnosticRanRef = useRef(false);

  const verifyAdminToken = useCallback(
    async (
      accessToken: string,
    ): Promise<{ status: AdminAuthStatus; error: string | null; refreshedSession?: Session | null }> => {
      try {
        let tokenToVerify = accessToken;
        let refreshedSession: Session | null | undefined;
        let res = await fetch('/api/admin/session', {
          headers: { Authorization: `Bearer ${tokenToVerify}` },
          cache: 'no-store',
        });

        if (res.status === 401) {
          const { data: refreshed } = await supabase.auth.refreshSession().catch(() => ({
            data: { session: null },
          }));
          if (refreshed?.session?.access_token) {
            refreshedSession = refreshed.session;
            tokenToVerify = refreshed.session.access_token;
            res = await fetch('/api/admin/session', {
              headers: { Authorization: `Bearer ${tokenToVerify}` },
              cache: 'no-store',
            });
          }
        }

        if (res.ok) {
          return { status: 'authorized', error: null, refreshedSession };
        }

        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.status === 401) {
          return {
            status: 'unauthenticated',
            error: body.error || 'Your session expired. Please sign in again.',
          };
        }

        return {
          status: 'denied',
          error:
            body.error ||
            'Access denied. This account does not have administrator privileges.',
          refreshedSession,
        };
      } catch (err) {
        console.error('[StoreProvider] Failed to verify admin session token:', err);
        return {
          status: 'denied',
          error: 'Unable to verify administrator privileges with the server.',
        };
      }
    },
    [],
  );

  const fetchPublicCatalog = useCallback(async (): Promise<Product[]> => {
    let lastSupabaseError: QueryErrorDetails | null = null;

    // 1. Try extended public columns directly via Supabase client (anon/user RLS)
    const tiers: Array<{ name: string; columns: string }> = [
      { name: 'supabase_extended', columns: PUBLIC_PRODUCT_COLUMNS_EXTENDED },
      { name: 'supabase_base_with_demo', columns: PUBLIC_PRODUCT_COLUMNS_BASE_WITH_DEMO },
      { name: 'supabase_base', columns: PUBLIC_PRODUCT_COLUMNS_BASE },
      { name: 'supabase_minimal', columns: PUBLIC_PRODUCT_COLUMNS_MINIMAL },
    ];

    try {
      for (const tier of tiers) {
        const res = await supabase
          .from('music_packs')
          .select(tier.columns)
          .eq('published', true)
          .order('sort_order', { ascending: true });

        if (!res.error && Array.isArray(res.data)) {
          return (res.data as unknown as Array<Partial<Product> & { id: string }>).map(
            normalizeProduct,
          );
        }

        if (res.error) {
          lastSupabaseError = res.error;
          if (isMissingColumnError(res.error)) {
            console.warn(`[StoreProvider] ${tier.name} columns missing; trying fallback tier.`, {
              code: res.error.code,
              message: res.error.message,
            });
            continue;
          }
          logProductQueryFailure(tier.name, res.error);
          break;
        }
      }
    } catch (directErr) {
      logProductQueryFailure('supabase_direct_exception', directErr);
    }

    // Run full client diagnostic when direct Supabase product queries fail
    await testSupabaseProductFetch().catch(() => undefined);

    // 2. Same-origin server fallback if direct browser Supabase fails (RLS/DNS/proxy/adblock)
    try {
      const apiRes = await fetch('/api/products', { cache: 'no-store' });
      if (apiRes.ok) {
        const apiBody = (await apiRes.json()) as {
          products?: Array<Partial<Product> & { id: string }>;
          error?: string;
        };
        if (Array.isArray(apiBody.products)) {
          return apiBody.products.map(normalizeProduct);
        }
        logProductQueryFailure('api_products_invalid_payload', new Error('Missing products array'), {
          status: apiRes.status,
        });
      } else {
        const errBody = (await apiRes.json().catch(() => ({}))) as { error?: string };
        logProductQueryFailure('api_products_http_error', new Error(errBody.error || `HTTP ${apiRes.status}`), {
          status: apiRes.status,
        });
      }
    } catch (fallbackErr) {
      logProductQueryFailure('api_products_network_error', fallbackErr);
    }

    throw new Error(
      lastSupabaseError?.message || 'Unable to load store catalog. Please try again.',
    );
  }, []);

  const fetchPublicMegaBundles = useCallback(async (): Promise<MegaBundlePublic[]> => {
    try {
      const apiRes = await fetch('/api/mega-bundles', { cache: 'no-store' });
      if (apiRes.ok) {
        const body = (await apiRes.json()) as {
          bundles?: Array<Partial<MegaBundlePublic> & { id: string }>;
        };
        if (Array.isArray(body.bundles)) {
          return body.bundles
            .map((row) => normalizeMegaBundlePublic(row))
            .filter((b) => b.is_active && b.show_on_storefront && b.price_ugx > 0 && b.link_count > 0);
        }
      }
    } catch {
      // Fallback cleanly to non-sensitive public table query below
    }

    try {
      const tiers = [
        'id, name, description, price_ugx, cover_url, link_count, is_active, show_on_storefront, sort_order, historical_download_clicks, new_download_clicks, download_clicks_total, copy_link_clicks_total, created_at, updated_at',
        'id, name, description, price_ugx, cover_url, link_count, is_active, show_on_storefront, sort_order, created_at, updated_at',
      ];
      for (const columns of tiers) {
        const res = await supabase
          .from('mega_bundles')
          .select(columns)
          .eq('is_active', true)
          .eq('show_on_storefront', true)
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false });

        if (!res.error && Array.isArray(res.data)) {
          return (res.data as unknown as Array<Partial<MegaBundlePublic> & { id: string }>)
            .map((row) => normalizeMegaBundlePublic(row))
            .filter((b) => b.price_ugx > 0 && b.link_count > 0);
        }
        if (res.error && !isMissingColumnError(res.error)) {
          break;
        }
      }
    } catch {
      // Ignore gracefully when migration is not applied yet
    }

    return [];
  }, []);

  const refreshStore = useCallback(
    async (activeSession?: Session | null, options?: { silent?: boolean }) => {
      const fetchSeq = ++fetchSeqRef.current;
      const shouldShowLoading = !options?.silent || productsRef.current.length === 0;

      if (shouldShowLoading) {
        setLoading(true);
      }
      setError(null);

      try {
        let currentSession =
          activeSession !== undefined ? activeSession : sessionRef.current;

        let resolvedAdminStatus: AdminAuthStatus = 'unauthenticated';
        if (currentSession?.access_token) {
          setAdminStatus('checking');
          setAdminError(null);
          const check = await verifyAdminToken(currentSession.access_token);
          if (!mountedRef.current || fetchSeq !== fetchSeqRef.current) return;

          if (check.refreshedSession) {
            currentSession = check.refreshedSession;
            sessionRef.current = check.refreshedSession;
            setSession(check.refreshedSession);
          }

          resolvedAdminStatus = check.status;
          setAdminStatus(check.status);
          setAdminError(check.error);

          if (check.status === 'unauthenticated') {
            await supabase.auth.signOut().catch(() => undefined);
            sessionRef.current = null;
            setSession(null);
          }
        } else {
          setAdminStatus('unauthenticated');
          setAdminError(null);
        }

        let loadedProducts: Product[] = [];

        if (resolvedAdminStatus === 'authorized' && currentSession?.access_token) {
          try {
            const adminRes = await fetch('/api/admin/products', {
              headers: { Authorization: `Bearer ${currentSession.access_token}` },
              cache: 'no-store',
            });
            if (adminRes.ok) {
              const adminBody = (await adminRes.json()) as {
                products?: Array<Partial<Product> & { id: string }>;
              };
              loadedProducts = (adminBody.products || []).map(normalizeProduct);
            } else {
              const errBody = (await adminRes.json().catch(() => ({}))) as { error?: string };
              logProductQueryFailure(
                'admin_products_http_error',
                new Error(errBody.error || `HTTP ${adminRes.status}`),
                { status: adminRes.status },
              );
              loadedProducts = await fetchPublicCatalog();
            }
          } catch (adminErr) {
            logProductQueryFailure('admin_products_exception', adminErr);
            loadedProducts = await fetchPublicCatalog();
          }
        } else {
          loadedProducts = await fetchPublicCatalog();
        }

        if (!mountedRef.current || fetchSeq !== fetchSeqRef.current) return;
        setProducts(loadedProducts);

        const loadedBundles = await fetchPublicMegaBundles();
        if (!mountedRef.current || fetchSeq !== fetchSeqRef.current) return;
        setMegaBundles(loadedBundles);

        // Load store_settings without allowing non-critical settings errors to hide products
        try {
          const settingsRes = await supabase.from('store_settings').select('key, value');
          if (!mountedRef.current || fetchSeq !== fetchSeqRef.current) return;

          if (settingsRes.error) {
            console.warn('[StoreProvider] Non-critical store_settings query failed:', {
              code: settingsRes.error.code,
              message: settingsRes.error.message,
            });
          } else if (Array.isArray(settingsRes.data)) {
            const nextSettings: StoreSettings = { ...defaultSettings };
            let demoFallbackMap: Record<string, string> | null = null;
            for (const row of settingsRes.data) {
              if (row.key === 'whatsapp' && typeof row.value === 'string') {
                nextSettings.whatsapp = row.value;
              } else if (row.key === 'preview_link' && typeof row.value === 'string') {
                nextSettings.preview_link = row.value;
              } else if (row.key === 'preview_enabled') {
                nextSettings.preview_enabled = Boolean(row.value);
              } else if (row.key === 'default_sort_mode' && typeof row.value === 'string') {
                nextSettings.default_sort_mode = normalizeSortMode(row.value);
              } else if (
                row.key === 'pack_youtube_demos' &&
                row.value &&
                typeof row.value === 'object' &&
                !Array.isArray(row.value)
              ) {
                demoFallbackMap = row.value as Record<string, string>;
              } else if (
                resolvedAdminStatus === 'authorized' &&
                row.key === 'private_notes' &&
                typeof row.value === 'string'
              ) {
                nextSettings.private_notes = row.value;
              } else if (row.key === 'accent' && typeof row.value === 'string') {
                if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(row.value)) {
                  nextSettings.accent =
                    row.value.toLowerCase() === '#ff7900' ||
                    row.value.toLowerCase() === '#d6b35a'
                      ? DEFAULT_ACCENT
                      : row.value;
                }
              }
            }
            if (demoFallbackMap) {
              setProducts((prev) =>
                prev.map((item) =>
                  !item.youtube_demo_url &&
                  typeof demoFallbackMap?.[item.id] === 'string' &&
                  demoFallbackMap[item.id]
                    ? { ...item, youtube_demo_url: demoFallbackMap[item.id] }
                    : item,
                ),
              );
            }
            setSettings(nextSettings);
            document.documentElement.style.setProperty(
              '--oms-accent',
              nextSettings.accent || DEFAULT_ACCENT,
            );
          }
        } catch (settingsErr) {
          console.warn('[StoreProvider] Failed to load store_settings:', settingsErr);
        }
      } catch (err) {
        if (!mountedRef.current || fetchSeq !== fetchSeqRef.current) return;
        const msg =
          err instanceof Error ? err.message : 'Unable to connect to the store catalog.';
        console.error('[StoreProvider] Store catalog refresh failed:', err);
        setError(msg);
      } finally {
        if (mountedRef.current && fetchSeq === fetchSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [verifyAdminToken, fetchPublicCatalog, fetchPublicMegaBundles],
  );

  useEffect(() => {
    mountedRef.current = true;
    let initialLoaded = false;

    if (!diagnosticRanRef.current) {
      diagnosticRanRef.current = true;
      void runDiagnosticTest();
    }

    supabase.auth
      .getSession()
      .then(({ data, error: sessionErr }) => {
        if (!mountedRef.current) return;
        if (sessionErr) {
          console.warn('[StoreProvider] Failed to retrieve auth session:', sessionErr);
        }
        const initSession = data?.session ?? null;
        sessionRef.current = initSession;
        setSession(initSession);
        if (initSession?.access_token) {
          setAdminStatus('checking');
        }
        setAuthLoading(false);
        if (!initialLoaded) {
          initialLoaded = true;
          refreshStore(initSession);
        }
      })
      .catch((sessionErr) => {
        if (!mountedRef.current) return;
        console.error('[StoreProvider] Auth getSession threw an exception:', sessionErr);
        setAuthLoading(false);
        if (!initialLoaded) {
          initialLoaded = true;
          refreshStore(null);
        }
      });

    const { data: authListener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mountedRef.current) return;
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryMode(true);
      }
      if (event === 'INITIAL_SESSION' && initialLoaded) {
        return;
      }
      initialLoaded = true;
      sessionRef.current = nextSession;
      setSession(nextSession);
      if (nextSession?.access_token) {
        setAdminStatus('checking');
      } else {
        setAdminStatus('unauthenticated');
        setAdminError(null);
      }
      setAuthLoading(false);
      refreshStore(nextSession, { silent: productsRef.current.length > 0 });
    });

    const channel = supabase
      .channel('oms-store-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'music_packs' }, () => {
        refreshStore(undefined, { silent: true });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mega_bundles' }, () => {
        refreshStore(undefined, { silent: true });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_settings' }, () => {
        refreshStore(undefined, { silent: true });
      })
      .subscribe();

    window.__omsProductDiagnostic = testSupabaseProductFetch;

    return () => {
      mountedRef.current = false;
      if (window.__omsProductDiagnostic === testSupabaseProductFetch) {
        delete window.__omsProductDiagnostic;
      }
      authListener.subscription.unsubscribe();
      supabase.removeChannel(channel);
    };
  }, [refreshStore]);

  const signInAdmin = useCallback(async (email: string, password: string) => {
    setAdminStatus('checking');
    setAdminError(null);
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (signInError) {
      setAdminStatus('unauthenticated');
      return { error: signInError.message };
    }
    if (data.session) {
      sessionRef.current = data.session;
      setSession(data.session);
    }
    return { error: null };
  }, []);

  const signOutAdmin = useCallback(async () => {
    await supabase.auth.signOut();
    sessionRef.current = null;
    setSession(null);
    setAdminStatus('unauthenticated');
    setAdminError(null);
    setPasswordRecoveryMode(false);
  }, []);

  const clearPasswordRecovery = useCallback(() => {
    setPasswordRecoveryMode(false);
  }, []);

  return (
    <StoreContext.Provider
      value={{
        products,
        megaBundles,
        settings,
        loading,
        error,
        searchQuery,
        setSearchQuery,
        session,
        authLoading,
        adminStatus,
        adminError,
        passwordRecoveryMode,
        clearPasswordRecovery,
        refreshStore: () => refreshStore(),
        runProductDiagnostic: testSupabaseProductFetch,
        signInAdmin,
        signOutAdmin,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error('useStore must be used within StoreProvider');
  }
  return ctx;
}
