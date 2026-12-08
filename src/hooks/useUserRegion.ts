import { useCallback, useEffect, useState } from 'react';
import { AFRICAN_COUNTRIES_BY_CODE } from '../lib/africanCatalog';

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
  'Africa/Algiers': 'DZ',
  'Africa/Luanda': 'AO',
  'Africa/Porto-Novo': 'BJ',
  'Africa/Gaborone': 'BW',
  'Africa/Ouagadougou': 'BF',
  'Africa/Bujumbura': 'BI',
  'Atlantic/Cape_Verde': 'CV',
  'Africa/Douala': 'CM',
  'Africa/Bangui': 'CF',
  'Africa/Ndjamena': 'TD',
  'Indian/Comoro': 'KM',
  'Africa/Brazzaville': 'CG',
  'Africa/Kinshasa': 'CD',
  'Africa/Lubumbashi': 'CD',
  'Africa/Abidjan': 'CI',
  'Africa/Djibouti': 'DJ',
  'Africa/Cairo': 'EG',
  'Africa/Malabo': 'GQ',
  'Africa/Asmara': 'ER',
  'Africa/Mbabane': 'SZ',
  'Africa/Addis_Ababa': 'ET',
  'Africa/Libreville': 'GA',
  'Africa/Banjul': 'GM',
  'Africa/Accra': 'GH',
  'Africa/Conakry': 'GN',
  'Africa/Bissau': 'GW',
  'Africa/Nairobi': 'KE',
  'Africa/Maseru': 'LS',
  'Africa/Monrovia': 'LR',
  'Africa/Tripoli': 'LY',
  'Indian/Antananarivo': 'MG',
  'Africa/Blantyre': 'MW',
  'Africa/Bamako': 'ML',
  'Africa/Nouakchott': 'MR',
  'Indian/Mauritius': 'MU',
  'Africa/Casablanca': 'MA',
  'Africa/Maputo': 'MZ',
  'Africa/Windhoek': 'NA',
  'Africa/Niamey': 'NE',
  'Africa/Lagos': 'NG',
  'Africa/Kigali': 'RW',
  'Africa/Sao_Tome': 'ST',
  'Africa/Dakar': 'SN',
  'Indian/Mahe': 'SC',
  'Africa/Freetown': 'SL',
  'Africa/Mogadishu': 'SO',
  'Africa/Johannesburg': 'ZA',
  'Africa/Juba': 'SS',
  'Africa/Khartoum': 'SD',
  'Africa/Dar_es_Salaam': 'TZ',
  'Africa/Lome': 'TG',
  'Africa/Tunis': 'TN',
  'Africa/Kampala': 'UG',
  'Africa/Lusaka': 'ZM',
  'Africa/Harare': 'ZW',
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
  if (countryCode.toUpperCase() === 'INTL') return 'International / Card';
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

export function detectAfricanTimezoneCountry(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    return normalizeIsoCountry(TIMEZONE_TO_COUNTRY[tz]);
  } catch {
    return null;
  }
}

function isAfricanIsoCountry(code?: string | null): boolean {
  const norm = normalizeIsoCountry(code);
  return Boolean(norm && AFRICAN_COUNTRIES_BY_CODE[norm]);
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
    // ignore network/ad-blocker error and leave unresolved unless Africa timezone matched
  }

  return null;
}

function getInitialBrowserRegion(): {
  countryCode: string | null;
  countryName: string | null;
  source: RegionDetectionSource;
  hasCachedIp: boolean;
} {
  const tzCode = detectAfricanTimezoneCountry();
  const cached = readCachedIpRegion();
  if (cached && (isAfricanIsoCountry(cached.countryCode) || !tzCode)) {
    return {
      countryCode: cached.countryCode,
      countryName: cached.countryName,
      source: 'ip',
      hasCachedIp: true,
    };
  }

  if (tzCode) {
    return {
      countryCode: tzCode,
      countryName: resolveCountryName(tzCode),
      source: 'timezone',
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
        const tzFallback = detectAfricanTimezoneCountry();
        // If visitor has an African browser timezone (e.g. Africa/Kampala) while IP geolocates outside Africa (VPN/proxy), preserve the African timezone suggestion.
        if (tzFallback && !isAfricanIsoCountry(ipResult.countryCode)) {
          setCountryCode(tzFallback);
          setCountryName(resolveCountryName(tzFallback));
          setSource('timezone');
          return;
        }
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
