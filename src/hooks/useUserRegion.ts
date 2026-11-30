import { useCallback, useEffect, useState } from 'react';

export type RegionDetectionSource = 'ip' | 'timezone' | 'browser_locale' | 'default';

export interface UserRegionState {
  /** ISO-3166-1 alpha-2 country code (e.g., "UG", "KE", "US") or null if still unresolved */
  countryCode: string | null;
  /** Human-readable region/country name when provided by IP lookup or Intl.DisplayNames */
  countryName: string | null;
  /** Which signal resolved the current countryCode */
  source: RegionDetectionSource;
  /** True while external IP lookup is still in flight */
  isDetecting: boolean;
  /** Manually trigger a fresh IP + browser location check */
  refreshRegion: () => void;
}

const SESSION_CACHE_KEY = 'oms_user_region_v1';
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  'Africa/Kampala': 'UG',
  'Africa/Nairobi': 'KE',
  'Africa/Dar_es_Salaam': 'TZ',
  'Africa/Kigali': 'RW',
  'Africa/Accra': 'GH',
  'Africa/Lagos': 'NG',
  'Africa/Johannesburg': 'ZA',
  'Africa/Addis_Ababa': 'ET',
  'Africa/Bujumbura': 'BI',
  'Africa/Juba': 'SS',
  'Africa/Kinshasa': 'CD',
  'Africa/Lubumbashi': 'CD',
  'Africa/Lusaka': 'ZM',
  'Africa/Cairo': 'EG',
  'Europe/London': 'GB',
  'Europe/Berlin': 'DE',
  'Europe/Paris': 'FR',
  'Europe/Amsterdam': 'NL',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'Asia/Dubai': 'AE',
  'Australia/Sydney': 'AU',
};

function normalizeIsoCountry(raw?: string | null): string | null {
  const clean = String(raw || '').trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(clean) && clean !== 'XX' && clean !== 'T1') {
    return clean;
  }
  return null;
}

export function resolveCountryName(countryCode: string | null): string | null {
  if (!countryCode) return null;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const display = new Intl.DisplayNames(['en'], { type: 'region' });
      const label = display.of(countryCode);
      if (label && label.toUpperCase() !== countryCode) {
        return label;
      }
    }
  } catch {
    // ignore Intl.DisplayNames failures in older browsers
  }
  return countryCode;
}

function detectFromTimezone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    return normalizeIsoCountry(TIMEZONE_TO_COUNTRY[tz]);
  } catch {
    return null;
  }
}

function detectFromBrowserLocale(): string | null {
  if (typeof navigator === 'undefined') return null;
  const candidates = [
    ...(Array.isArray(navigator.languages) ? navigator.languages : []),
    navigator.language,
  ].filter(Boolean);

  for (const tag of candidates) {
    const str = String(tag).trim();
    // Use Intl.Locale when supported so scripts like zh-Hans-SG resolve "SG"
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.Locale === 'function') {
        const loc = new Intl.Locale(str);
        const region = normalizeIsoCountry(loc.region);
        if (region) return region;
      }
    } catch {
      // fallback to regex parsing
    }

    const match = str.match(/^[a-z]{2,3}(?:-[A-Za-z]{4})?-([A-Za-z]{2})\b/);
    if (match?.[1]) {
      const region = normalizeIsoCountry(match[1]);
      if (region) return region;
    }
  }
  return null;
}

function readCachedIpRegion(): { countryCode: string; countryName: string | null } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      countryCode?: string;
      countryName?: string | null;
      cachedAt?: number;
    };
    const code = normalizeIsoCountry(parsed.countryCode);
    if (!code || !parsed.cachedAt || Date.now() - parsed.cachedAt > CACHE_TTL_MS) {
      window.sessionStorage.removeItem(SESSION_CACHE_KEY);
      return null;
    }
    return {
      countryCode: code,
      countryName: parsed.countryName || resolveCountryName(code),
    };
  } catch {
    return null;
  }
}

function writeCachedIpRegion(countryCode: string, countryName: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      SESSION_CACHE_KEY,
      JSON.stringify({
        countryCode,
        countryName,
        cachedAt: Date.now(),
      }),
    );
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

async function fetchExternalIpCountry(
  signal: AbortSignal,
): Promise<{ countryCode: string; countryName: string | null } | null> {
  // Primary: ipapi.co (returns country_code + country_name over HTTPS with CORS)
  try {
    const res = await fetch('https://ipapi.co/json/', {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (res.ok) {
      const json = (await res.json().catch(() => ({}))) as {
        country_code?: string;
        country?: string;
        country_name?: string;
      };
      const code = normalizeIsoCountry(json.country_code || json.country);
      if (code) {
        return {
          countryCode: code,
          countryName: json.country_name?.trim() || resolveCountryName(code),
        };
      }
    }
  } catch {
    // fall through to backup IP lookup
  }

  if (signal.aborted) return null;

  // Secondary: ipwho.is (HTTPS JSON CORS, no API key required)
  try {
    const res = await fetch('https://ipwho.is/', {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (res.ok) {
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        country_code?: string;
        country?: string;
      };
      if (json.success !== false) {
        const code = normalizeIsoCountry(json.country_code);
        if (code) {
          return {
            countryCode: code,
            countryName: json.country?.trim() || resolveCountryName(code),
          };
        }
      }
    }
  } catch {
    // fall through to tertiary IP lookup
  }

  if (signal.aborted) return null;

  // Tertiary: api.country.is (lightweight HTTPS JSON CORS endpoint)
  try {
    const res = await fetch('https://api.country.is/', {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (res.ok) {
      const json = (await res.json().catch(() => ({}))) as { country?: string };
      const code = normalizeIsoCountry(json.country);
      if (code) {
        return {
          countryCode: code,
          countryName: resolveCountryName(code),
        };
      }
    }
  } catch {
    // ignore network/ad-blocker error and keep browser timezone/locale fallback
  }

  return null;
}

function getInitialBrowserRegion(): {
  countryCode: string | null;
  countryName: string | null;
  source: RegionDetectionSource;
  hasCachedIp: boolean;
} {
  const cached = readCachedIpRegion();
  if (cached) {
    return {
      countryCode: cached.countryCode,
      countryName: cached.countryName,
      source: 'ip',
      hasCachedIp: true,
    };
  }

  const tzCode = detectFromTimezone();
  if (tzCode) {
    return {
      countryCode: tzCode,
      countryName: resolveCountryName(tzCode),
      source: 'timezone',
      hasCachedIp: false,
    };
  }

  const localeCode = detectFromBrowserLocale();
  if (localeCode) {
    return {
      countryCode: localeCode,
      countryName: resolveCountryName(localeCode),
      source: 'browser_locale',
      hasCachedIp: false,
    };
  }

  return {
    countryCode: null,
    countryName: null,
    source: 'default',
    hasCachedIp: false,
  };
}

export function useUserRegion(): UserRegionState {
  const [initial] = useState(getInitialBrowserRegion);
  const [countryCode, setCountryCode] = useState<string | null>(initial.countryCode);
  const [countryName, setCountryName] = useState<string | null>(initial.countryName);
  const [source, setSource] = useState<RegionDetectionSource>(initial.source);
  const [isDetecting, setIsDetecting] = useState<boolean>(!initial.hasCachedIp);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const refreshRegion = useCallback(() => {
    try {
      window.sessionStorage.removeItem(SESSION_CACHE_KEY);
    } catch {
      // ignore
    }
    setIsDetecting(true);
    setRefreshNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (initial.hasCachedIp && refreshNonce === 0) {
      setIsDetecting(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 2400);

    setIsDetecting(true);

    void fetchExternalIpCountry(controller.signal)
      .then((ipResult) => {
        if (cancelled || !ipResult) return;
        writeCachedIpRegion(ipResult.countryCode, ipResult.countryName);
        setCountryCode(ipResult.countryCode);
        setCountryName(ipResult.countryName);
        setSource('ip');
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (!cancelled) {
          setIsDetecting(false);
        }
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [initial.hasCachedIp, refreshNonce]);

  return {
    countryCode,
    countryName,
    source,
    isDetecting,
    refreshRegion,
  };
}
