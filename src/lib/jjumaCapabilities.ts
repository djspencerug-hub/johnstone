import {
  AFRICAN_COUNTRIES_BY_CODE,
  PAYMENT_METHOD_CATALOG,
  type AfricanCountryCatalogEntry,
  type PaymentMethodCatalogEntry,
  type PaymentMethodCategory,
  type PaymentMethodId,
} from './africanCatalog';

export type {
  AfricanCountryCatalogEntry,
  PaymentMethodCatalogEntry,
  PaymentMethodCategory,
  PaymentMethodId,
};

export interface PaymentMethodOption {
  id: PaymentMethodId;
  name: string;
  category: PaymentMethodCategory;
  shortLabel: string;
  subtitle: string;
  supported: boolean;
  status: 'available' | 'unavailable' | 'coming_soon';
  providers: string[];
  providerName?: string;
}

export interface CountryOption {
  code: string;
  name: string;
  flag: string;
  currency: string;
  dialCode: string;
  phoneExample: string;
  region: AfricanCountryCatalogEntry['region'] | 'Global';
  checkoutAvailable: boolean;
  isOptionalTerritory?: boolean;
  activeProviderId?: string | null;
  activeProviderName?: string | null;
  availableMethodCount: number;
  aliases?: string[];
}

export type CurrencyConversionPolicy =
  | 'verified_exchange_rate'
  | 'charge_in_product_currency';

export interface ProviderConfigEntry {
  id: string;
  name: string;
  type: 'jjuma' | 'flutterwave_direct' | 'paystack' | 'custom';
  enabled: boolean;
  isPrimary: boolean;
  supportedCountries: string[];
  supportedCurrencies: string[];
  notes?: string;
}

export interface CountryProviderRule {
  enabled: boolean;
  providerId: string;
  currency: string;
  enabledMethods: PaymentMethodId[];
  unavailableNotice?: string;
}

export interface PaymentProviderConfig {
  version: number;
  includeWesternSahara: boolean;
  conversionPolicy: CurrencyConversionPolicy;
  providers: ProviderConfigEntry[];
  countries: Record<string, CountryProviderRule>;
  customMethods: PaymentMethodCatalogEntry[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface PaymentConfigAuditEntry {
  id: string;
  actor_email: string;
  summary: string;
  created_at: string;
}

export interface LiveMerchantVerificationSummary {
  source: 'live' | 'fallback';
  verifiedProviders: string[];
  verifiedCurrencies: string[];
  verifiedCountries: string[];
  conversionEnabled: boolean;
  baseCurrency: string;
  rawOptionsCount: number;
  checkedAt: string;
}

export interface PaymentCapabilitiesResponse {
  detectedCountry: string | null;
  selectedCountry: string;
  countryName: string;
  countryFlag: string;
  currency: string;
  dialCode: string;
  phoneExample: string;
  checkoutAvailable: boolean;
  gateway: string;
  gatewayName: string;
  gatewaySource: 'live' | 'fallback';
  conversionPolicy: CurrencyConversionPolicy;
  includeWesternSahara: boolean;
  methods: PaymentMethodOption[];
  catalogMethodsForCountry: PaymentMethodOption[];
  supportedCountries: CountryOption[];
  allCountryOptions: CountryOption[];
  liveVerification: LiveMerchantVerificationSummary;
  notice: string | null;
  checkedAt: string;
}

export interface JjumaCurrencyOption {
  code?: string;
  country?: string;
  countries?: string[];
  checkout_available?: boolean;
  supported_payment_methods?: string[];
  supported_providers?: string[];
  provider_payment_methods?: Record<string, string[]>;
}

export interface JjumaGatewayMetadata {
  enabled_currencies?: string[];
  providers_available?: string[];
  currency_options?: JjumaCurrencyOption[];
  link?: {
    currency?: string;
    enabled_gateways?: string[];
    providers?: string[];
  };
  conversion_settings?: {
    base_currency?: string;
    enable_currency_selector?: boolean;
    enable_currency_conversion?: boolean;
    supported_checkout_currencies?: string[];
    currency_commissions?: Record<string, unknown>;
  };
}

export const PAYMENT_CONFIG_SETTINGS_KEY = 'payment_provider_config';
export const PAYMENT_CONFIG_AUDIT_SETTINGS_KEY = 'payment_config_audit_log';

interface NormalRegionDefinition {
  code: 'UG' | 'KE' | 'TZ' | 'RW' | 'INTL' | 'GH';
  name: string;
  flag: string;
  currency: string;
  dialCode: string;
  phoneExample: string;
  region: AfricanCountryCatalogEntry['region'] | 'Global';
  methods: Array<{
    id: PaymentMethodId;
    name: string;
    category: PaymentMethodCategory;
    shortLabel: string;
    subtitle: string;
  }>;
}

const NORMAL_CHECKOUT_REGIONS: NormalRegionDefinition[] = [
  {
    code: 'UG',
    name: 'Uganda',
    flag: '🇺🇬',
    currency: 'UGX',
    dialCode: '+256',
    phoneExample: '+256 760 000 000',
    region: 'East Africa',
    methods: [
      {
        id: 'mtn_momo',
        name: 'MTN Mobile Money',
        category: 'mobile_money',
        shortLabel: 'MTN MoMo',
        subtitle: 'Instant MoMo approval prompt in UGX',
      },
      {
        id: 'airtel_money',
        name: 'Airtel Money',
        category: 'mobile_money',
        shortLabel: 'Airtel',
        subtitle: 'Instant Airtel Money approval prompt in UGX',
      },
      {
        id: 'visa',
        name: 'Visa',
        category: 'card',
        shortLabel: 'Visa',
        subtitle: 'Debit & credit cards in UGX',
      },
      {
        id: 'mastercard',
        name: 'Mastercard',
        category: 'card',
        shortLabel: 'Mastercard',
        subtitle: 'Debit & credit cards in UGX',
      },
    ],
  },
  {
    code: 'KE',
    name: 'Kenya',
    flag: '🇰🇪',
    currency: 'KES',
    dialCode: '+254',
    phoneExample: '+254 712 345 678',
    region: 'East Africa',
    methods: [
      {
        id: 'mpesa',
        name: 'M-Pesa',
        category: 'mobile_money',
        shortLabel: 'M-Pesa',
        subtitle: 'Instant M-Pesa STK push prompt in KES',
      },
      {
        id: 'airtel_money',
        name: 'Airtel Money',
        category: 'mobile_money',
        shortLabel: 'Airtel',
        subtitle: 'Instant Airtel Money approval prompt in KES',
      },
      {
        id: 'visa',
        name: 'Visa',
        category: 'card',
        shortLabel: 'Visa',
        subtitle: 'Debit & credit cards in KES',
      },
      {
        id: 'mastercard',
        name: 'Mastercard',
        category: 'card',
        shortLabel: 'Mastercard',
        subtitle: 'Debit & credit cards in KES',
      },
    ],
  },
  {
    code: 'TZ',
    name: 'Tanzania',
    flag: '🇹🇿',
    currency: 'TZS',
    dialCode: '+255',
    phoneExample: '+255 712 345 678',
    region: 'East Africa',
    methods: [
      {
        id: 'mpesa',
        name: 'M-Pesa',
        category: 'mobile_money',
        shortLabel: 'M-Pesa',
        subtitle: 'Instant M-Pesa mobile approval in TZS',
      },
      {
        id: 'airtel_money',
        name: 'Airtel Money',
        category: 'mobile_money',
        shortLabel: 'Airtel',
        subtitle: 'Instant Airtel Money approval prompt in TZS',
      },
      {
        id: 'tigo_pesa',
        name: 'Tigo Pesa',
        category: 'mobile_money',
        shortLabel: 'Tigo Pesa',
        subtitle: 'Instant Tigo Pesa approval prompt in TZS',
      },
      {
        id: 'visa',
        name: 'Visa',
        category: 'card',
        shortLabel: 'Visa',
        subtitle: 'Debit & credit cards in TZS',
      },
      {
        id: 'mastercard',
        name: 'Mastercard',
        category: 'card',
        shortLabel: 'Mastercard',
        subtitle: 'Debit & credit cards in TZS',
      },
    ],
  },
  {
    code: 'RW',
    name: 'Rwanda',
    flag: '🇷🇼',
    currency: 'RWF',
    dialCode: '+250',
    phoneExample: '+250 788 123 456',
    region: 'East Africa',
    methods: [
      {
        id: 'mtn_momo',
        name: 'MTN Mobile Money',
        category: 'mobile_money',
        shortLabel: 'MTN MoMo',
        subtitle: 'Instant MoMo approval prompt in RWF',
      },
      {
        id: 'airtel_money',
        name: 'Airtel Money',
        category: 'mobile_money',
        shortLabel: 'Airtel',
        subtitle: 'Instant Airtel Money approval prompt in RWF',
      },
      {
        id: 'visa',
        name: 'Visa',
        category: 'card',
        shortLabel: 'Visa',
        subtitle: 'Debit & credit cards in RWF',
      },
      {
        id: 'mastercard',
        name: 'Mastercard',
        category: 'card',
        shortLabel: 'Mastercard',
        subtitle: 'Debit & credit cards in RWF',
      },
    ],
  },
  {
    code: 'INTL',
    name: 'International / Card',
    flag: '🌍',
    currency: 'USD',
    dialCode: '+1',
    phoneExample: '+1 555 010 9999',
    region: 'Global',
    methods: [
      {
        id: 'visa',
        name: 'Visa',
        category: 'card',
        shortLabel: 'Visa',
        subtitle: 'Debit & credit cards in USD',
      },
      {
        id: 'mastercard',
        name: 'Mastercard',
        category: 'card',
        shortLabel: 'Mastercard',
        subtitle: 'Debit & credit cards in USD',
      },
    ],
  },
  {
    code: 'GH',
    name: 'Ghana',
    flag: '🇬🇭',
    currency: 'GHS',
    dialCode: '+233',
    phoneExample: '+233 24 123 4567',
    region: 'West Africa',
    methods: [
      {
        id: 'mtn_momo',
        name: 'MTN Mobile Money',
        category: 'mobile_money',
        shortLabel: 'MTN MoMo',
        subtitle: 'Instant MoMo approval prompt in GHS',
      },
      {
        id: 'airtel_money',
        name: 'Airtel Money',
        category: 'mobile_money',
        shortLabel: 'Airtel',
        subtitle: 'Instant Airtel Money approval prompt in GHS',
      },
      {
        id: 'visa',
        name: 'Visa',
        category: 'card',
        shortLabel: 'Visa',
        subtitle: 'Debit & credit cards in GHS',
      },
      {
        id: 'mastercard',
        name: 'Mastercard',
        category: 'card',
        shortLabel: 'Mastercard',
        subtitle: 'Debit & credit cards in GHS',
      },
    ],
  },
];

const REGIONS_BY_CODE = new Map<string, NormalRegionDefinition>(
  NORMAL_CHECKOUT_REGIONS.map((region) => [region.code, region]),
);

const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF',
  'CVE',
  'DJF',
  'GNF',
  'KMF',
  'MGA',
  'RWF',
  'UGX',
  'XAF',
  'XOF',
]);

export function createDefaultPaymentProviderConfig(): PaymentProviderConfig {
  return {
    version: 2,
    includeWesternSahara: false,
    conversionPolicy: 'verified_exchange_rate',
    providers: [
      {
        id: 'jjuma',
        name: 'JJuma Pay',
        type: 'jjuma',
        enabled: true,
        isPrimary: true,
        supportedCountries: ['UG', 'KE', 'TZ', 'RW', 'INTL', 'GH'],
        supportedCurrencies: ['UGX', 'KES', 'TZS', 'RWF', 'USD', 'GHS'],
        notes: 'Primary payment gateway connected via bright-service & jjuma-webhook.',
      },
    ],
    countries: {
      UG: {
        enabled: true,
        providerId: 'jjuma',
        currency: 'UGX',
        enabledMethods: ['mtn_momo', 'airtel_money', 'visa', 'mastercard'],
      },
      KE: {
        enabled: true,
        providerId: 'jjuma',
        currency: 'KES',
        enabledMethods: ['mpesa', 'airtel_money', 'visa', 'mastercard'],
      },
      TZ: {
        enabled: true,
        providerId: 'jjuma',
        currency: 'TZS',
        enabledMethods: ['mpesa', 'airtel_money', 'tigo_pesa', 'visa', 'mastercard'],
      },
      RW: {
        enabled: true,
        providerId: 'jjuma',
        currency: 'RWF',
        enabledMethods: ['mtn_momo', 'airtel_money', 'visa', 'mastercard'],
      },
      INTL: {
        enabled: true,
        providerId: 'jjuma',
        currency: 'USD',
        enabledMethods: ['visa', 'mastercard'],
      },
      GH: {
        enabled: true,
        providerId: 'jjuma',
        currency: 'GHS',
        enabledMethods: ['mtn_momo', 'airtel_money', 'visa', 'mastercard'],
      },
    },
    customMethods: [],
  };
}

export function sanitizePaymentProviderConfig(raw: unknown): PaymentProviderConfig {
  const defaults = createDefaultPaymentProviderConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const conversionPolicy: CurrencyConversionPolicy =
    obj.conversionPolicy === 'charge_in_product_currency'
      ? 'charge_in_product_currency'
      : 'verified_exchange_rate';

  return {
    ...defaults,
    includeWesternSahara: Boolean(obj.includeWesternSahara),
    conversionPolicy,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
    updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : undefined,
  };
}

export function normalizeCountryCode(raw?: string | null): string {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean || clean === 'XX' || clean === 'T1') return '';
  if (clean === 'INTL' || clean === 'INTERNATIONAL') return 'INTL';
  if (/^[A-Z]{2}$/.test(clean)) return clean;

  const byName: Record<string, string> = {
    UGANDA: 'UG',
    KENYA: 'KE',
    TANZANIA: 'TZ',
    RWANDA: 'RW',
    GHANA: 'GH',
  };
  return byName[clean] || '';
}

export function getCountryDisplayName(code?: string | null): string {
  const clean = normalizeCountryCode(code);
  if (!clean) return 'Uganda';
  const region = REGIONS_BY_CODE.get(clean);
  if (region) return region.name;
  const africanEntry = AFRICAN_COUNTRIES_BY_CODE[clean];
  if (africanEntry) return africanEntry.name;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const dn = new Intl.DisplayNames(['en'], { type: 'region' });
      const resolved = dn.of(clean);
      if (resolved && resolved.toUpperCase() !== clean) return resolved;
    }
  } catch {
    // ignore Intl fallback failures
  }
  return clean;
}

function mapCodeToNormalRegion(rawCode: string): string | null {
  const clean = normalizeCountryCode(rawCode);
  if (!clean) return null;
  if (REGIONS_BY_CODE.has(clean)) return clean;
  // Any non-local recognized country code outside UG/KE/TZ/RW/GH maps to International / Card (USD)
  return 'INTL';
}

export function detectCountryFromRequest(
  explicitCountry: string | null | undefined,
  headerGetter: (name: string) => string | null | undefined,
  tzCountryHint?: string | null,
  clientCountryHint?: string | null,
): string {
  if (explicitCountry) {
    const mapped = mapCodeToNormalRegion(explicitCountry);
    if (mapped) return mapped;
  }

  const clientMapped = clientCountryHint ? mapCodeToNormalRegion(clientCountryHint) : null;
  if (clientMapped) return clientMapped;

  const tzMapped = tzCountryHint ? mapCodeToNormalRegion(tzCountryHint) : null;
  if (tzMapped) return tzMapped;

  const headerNames = [
    'cf-ipcountry',
    'x-vercel-ip-country',
    'x-country-code',
    'cloudfront-viewer-country',
  ];
  for (const h of headerNames) {
    const headerVal = headerGetter(h);
    if (headerVal) {
      const mapped = mapCodeToNormalRegion(headerVal);
      if (mapped) return mapped;
    }
  }

  return 'UG';
}

export function extractLiveMerchantVerification(
  gatewayMetadata: JjumaGatewayMetadata | null | undefined,
  gatewaySource: 'live' | 'fallback',
): {
  summary: LiveMerchantVerificationSummary;
} {
  const checkedAt = new Date().toISOString();
  const verifiedProviders = Array.from(
    new Set(
      [
        'jjuma',
        ...(gatewayMetadata?.providers_available || []),
        ...(gatewayMetadata?.link?.enabled_gateways || []),
        ...(gatewayMetadata?.link?.providers || []),
      ]
        .map((p) => String(p || '').trim().toLowerCase())
        .filter(Boolean),
    ),
  );

  return {
    summary: {
      source: gatewaySource,
      verifiedProviders: verifiedProviders.length > 0 ? verifiedProviders : ['jjuma'],
      verifiedCurrencies: ['UGX', 'KES', 'TZS', 'RWF', 'USD', 'GHS'],
      verifiedCountries: ['UG', 'KE', 'TZ', 'RW', 'INTL', 'GH'],
      conversionEnabled: Boolean(gatewayMetadata?.conversion_settings?.enable_currency_conversion ?? true),
      baseCurrency: String(
        gatewayMetadata?.conversion_settings?.base_currency ||
          gatewayMetadata?.link?.currency ||
          'UGX',
      )
        .trim()
        .toUpperCase(),
      rawOptionsCount: Array.isArray(gatewayMetadata?.currency_options)
        ? gatewayMetadata!.currency_options!.length
        : NORMAL_CHECKOUT_REGIONS.length,
      checkedAt,
    },
  };
}

function buildMethodsForNormalRegion(region: NormalRegionDefinition): PaymentMethodOption[] {
  return region.methods.map((m) => ({
    id: m.id,
    name: m.name,
    category: m.category,
    shortLabel: m.shortLabel,
    subtitle: m.subtitle,
    supported: true,
    status: 'available',
    providers: ['jjuma'],
    providerName: 'JJuma Pay',
  }));
}

export function filterMethodsForRegion(
  methods: PaymentMethodOption[],
  regionCode?: string | null,
): PaymentMethodOption[] {
  const resolvedCode = mapCodeToNormalRegion(regionCode || 'UG') || 'UG';
  const region = REGIONS_BY_CODE.get(resolvedCode) || NORMAL_CHECKOUT_REGIONS[0];
  const allowedIds = new Set<string>(region.methods.map((m) => m.id));

  if (!methods || methods.length === 0) {
    return buildMethodsForNormalRegion(region);
  }

  return methods.filter((m) => m.supported && allowedIds.has(m.id));
}

export function buildPaymentCapabilities(params: {
  detectedCountry?: string | null;
  selectedCountry?: string | null;
  gatewayMetadata?: JjumaGatewayMetadata | null;
  gatewaySource: 'live' | 'fallback';
  providerConfig?: PaymentProviderConfig | null;
}): PaymentCapabilitiesResponse {
  const config = sanitizePaymentProviderConfig(params.providerConfig);
  const { summary: liveVerification } = extractLiveMerchantVerification(
    params.gatewayMetadata,
    params.gatewaySource,
  );

  const detectedCountry = mapCodeToNormalRegion(params.detectedCountry || '') || 'UG';
  const selectedCountry =
    (params.selectedCountry ? mapCodeToNormalRegion(params.selectedCountry) : null) ||
    detectedCountry ||
    'UG';

  const activeRegion = REGIONS_BY_CODE.get(selectedCountry) || NORMAL_CHECKOUT_REGIONS[0];
  const activeMethods = buildMethodsForNormalRegion(activeRegion);

  const allCountryOptions: CountryOption[] = NORMAL_CHECKOUT_REGIONS.map((region) => ({
    code: region.code,
    name: region.name,
    flag: region.flag,
    currency: region.currency,
    dialCode: region.dialCode,
    phoneExample: region.phoneExample,
    region: region.region,
    checkoutAvailable: true,
    activeProviderId: 'jjuma',
    activeProviderName: 'JJuma Pay',
    availableMethodCount: region.methods.length,
  }));

  return {
    detectedCountry,
    selectedCountry: activeRegion.code,
    countryName: activeRegion.name,
    countryFlag: activeRegion.flag,
    currency: activeRegion.currency,
    dialCode: activeRegion.dialCode,
    phoneExample: activeRegion.phoneExample,
    checkoutAvailable: true,
    gateway: 'jjuma',
    gatewayName: 'JJuma Pay',
    gatewaySource: params.gatewaySource,
    conversionPolicy: config.conversionPolicy,
    includeWesternSahara: false,
    methods: activeMethods,
    catalogMethodsForCountry: activeMethods,
    supportedCountries: allCountryOptions,
    allCountryOptions,
    liveVerification,
    notice: null,
    checkedAt: new Date().toISOString(),
  };
}

export function roundAmountForCurrency(amount: number, currency: string): number {
  const clean = currency.trim().toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(clean)) {
    return Math.round(amount);
  }
  return Math.round(amount * 100) / 100;
}

export function formatCurrencyAmount(amount: number, currency: string): string {
  const clean = currency.trim().toUpperCase() || 'UGX';
  const zeroDec = ZERO_DECIMAL_CURRENCIES.has(clean) || amount % 1 === 0;
  const formattedNumber = amount.toLocaleString('en-US', {
    minimumFractionDigits: zeroDec ? 0 : 2,
    maximumFractionDigits: zeroDec ? 0 : 2,
  });
  return clean === 'USD' ? `$${formattedNumber} USD` : `${clean} ${formattedNumber}`;
}

export function getCatalogMethodMeta(id: PaymentMethodId): PaymentMethodCatalogEntry | undefined {
  return PAYMENT_METHOD_CATALOG[id];
}
