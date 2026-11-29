import { SUPABASE_URL, supabase } from '../lib/supabase';

export interface TableDiagnosticReport {
  table: string;
  ok: boolean;
  status: number | null;
  statusText: string | null;
  count: number | null;
  record: Record<string, unknown> | null;
  rlsViolation: boolean;
  missingTable: boolean;
  error: {
    code: string | null;
    message: string;
    details: string | null;
    hint: string | null;
  } | null;
}

export interface ConnectionDiagnosticResult {
  supabaseHost: string;
  productsTable: TableDiagnosticReport;
  musicPacksTable: TableDiagnosticReport;
  durationMs: number;
}

function isRlsViolation(
  err: { code?: string | null; message?: string | null } | null,
  status: number | null,
): boolean {
  if (!err && status !== 401 && status !== 403) return false;
  const code = String(err?.code || '');
  const message = String(err?.message || '');
  return (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 401 ||
    status === 403 ||
    /row-level security|permission denied|insufficient_privilege|not authorized/i.test(
      message,
    )
  );
}

function isMissingTableError(
  err: { code?: string | null; message?: string | null } | null,
  status: number | null,
): boolean {
  if (!err && status !== 404) return false;
  const code = String(err?.code || '');
  const message = String(err?.message || '');
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    status === 404 ||
    /could not find the table|relation .* does not exist|schema cache/i.test(message)
  );
}

async function probeTable(
  table: 'products' | 'music_packs',
  columns: string,
  publishedOnly = false,
): Promise<TableDiagnosticReport> {
  try {
    let query = supabase.from(table).select(columns, { count: 'exact' });
    if (publishedOnly) {
      query = query.eq('published', true);
    }

    const res = await query.limit(1);
    const rows = res.data as unknown as Array<Record<string, unknown>> | null;
    const record = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
    const status = res.status ?? null;
    const rlsViolation = Boolean(res.error && isRlsViolation(res.error, status));
    const missingTable = Boolean(res.error && isMissingTableError(res.error, status));

    const report: TableDiagnosticReport = {
      table,
      ok: !res.error,
      status,
      statusText: res.statusText ?? null,
      count: res.count ?? (Array.isArray(rows) ? rows.length : null),
      record,
      rlsViolation,
      missingTable,
      error: res.error
        ? {
            code: res.error.code ?? null,
            message: res.error.message,
            details: res.error.details ?? null,
            hint: res.error.hint ?? null,
          }
        : null,
    };

    if (res.error) {
      if (rlsViolation) {
        console.error(`[DiagnosticTest] RLS policy violation on table "${table}":`, report);
      } else if (missingTable) {
        console.warn(`[DiagnosticTest] Table "${table}" not found in Supabase schema:`, report);
      } else {
        console.error(`[DiagnosticTest] Query error on table "${table}":`, report);
      }
    } else {
      console.info(`[DiagnosticTest] Successfully fetched sample from "${table}":`, report);
    }

    return report;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const rlsViolation = isRlsViolation({ message }, null);
    const report: TableDiagnosticReport = {
      table,
      ok: false,
      status: null,
      statusText: null,
      count: null,
      record: null,
      rlsViolation,
      missingTable: false,
      error: {
        code: null,
        message,
        details: err instanceof Error ? (err.stack ?? null) : null,
        hint: null,
      },
    };
    console.error(`[DiagnosticTest] Network or client exception querying "${table}":`, report);
    return report;
  }
}

export async function runDiagnosticTest(): Promise<ConnectionDiagnosticResult> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let supabaseHost = SUPABASE_URL;
  try {
    supabaseHost = new URL(SUPABASE_URL).hostname;
  } catch {
    // keep raw string
  }

  // 1. Probe 'products' table as requested to check existence, RLS, or connection errors
  const productsTable = await probeTable('products', '*');

  // 2. Probe the store's live catalog table ('music_packs') using strictly public columns
  const musicPacksTable = await probeTable(
    'music_packs',
    'id, name, category, price, published',
    true,
  );

  const durationMs = Math.round(
    (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt,
  );

  const summary: ConnectionDiagnosticResult = {
    supabaseHost,
    productsTable,
    musicPacksTable,
    durationMs,
  };

  console.info('[DiagnosticTest] Connection diagnostic completed:', summary);
  return summary;
}
