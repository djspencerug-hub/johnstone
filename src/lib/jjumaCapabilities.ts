export type PaymentMethodId =
  | 'mtn_momo'
  | 'airtel_money'
  | 'mpesa'
  | 'visa'
  | 'mastercard';

export interface PaymentMethodOption {
  id: PaymentMethodId;
  name: string;
  category: 'mobile_money' | 'card';
  subtitle: string;
  supported: true;
  providers: string[];
}

export interface CountryOption {
  code: string;
  name: string;
  currency: string;
  dialCode: string;
  phoneExample: string;
  checkoutAvailable: boolean;
}

export interface PaymentCapabilitiesResponse {
  detectedCountry: string;
  selectedCountry: string;
  countryName: string;
  currency: string;
  dialCode: string;
  phoneExample: string;
  checkoutAvailable: boolean;
  gateway: 'jjuma';
  gatewaySource: 'live' | 'fallback';
  methods: PaymentMethodOption[];
  supportedCountries: CountryOption[];
  allCountryOptions: CountryOption[];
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

interface CountryMeta {
  code: string;
  name: string;
  currency: string;
  dialCode: string;
  phoneExample: string;
  mobileNetworks: PaymentMethodId[];
}

const KNOWN_COUNTRIES: Record<string, CountryMeta> = {
  UG: {
    code: 'UG',
    name: 'Uganda',
    currency: 'UGX',
    dialCode: '+256',
    phoneExample: '+256 760 000 000',
    mobileNetworks: ['mtn_momo', 'airtel_money'],
  },
  KE: {
    code: 'KE',
    name: 'Kenya',
    currency: 'KES',
    dialCode: '+254',
    phoneExample: '+254 712 345 678',
    mobileNetworks: ['mpesa', 'airtel_money'],
  },
  TZ: {
    code: 'TZ',
    name: 'Tanzania',
    currency: 'TZS',
    dialCode: '+255',
    phoneExample: '+255 712 345 678',
    mobileNetworks: ['mpesa', 'airtel_money'],
  },
  RW: {
    code: 'RW',
    name: 'Rwanda',
    currency: 'RWF',
    dialCode: '+250',
    phoneExample: '+250 788 123 456',
    mobileNetworks: ['mtn_momo', 'airtel_money'],
  },
  GH: {
    code: 'GH',
    name: 'Ghana',
    currency: 'GHS',
    dialCode: '+233',
    phoneExample: '+233 24 000 0000',
    mobileNetworks: ['mtn_momo', 'airtel_money'],
  },
  INTL: {
    code: 'INTL',
    name: 'International / Card',
    currency: 'USD',
    dialCode: '+',
    phoneExample: '+1 555 010 0000',
    mobileNetworks: [],
  },
};

const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  uganda: 'UG',
  kenya: 'KE',
  tanzania: 'TZ',
  rwanda: 'RW',
  ghana: 'GH',
  international: 'INTL',
  global: 'INTL',
};

const CURRENCY_TO_COUNTRY_CODE: Record<string, string> = {
  UGX: 'UG',
  KES: 'KE',
  TZS: 'TZ',
  RWF: 'RW',
  GHS: 'GH',
  USD: 'INTL',
};

const FALLBACK_CURRENCY_OPTIONS: JjumaCurrencyOption[] = [
  {
    code: 'UGX',
    country: 'Uganda',
    countries: ['Uganda'],
    checkout_available: true,
    supported_payment_methods: ['mobile_money', 'card'],
    supported_providers: ['iotec', 'flutterwave'],
    provider_payment_methods: { iotec: ['mobile_money'], flutterwave: ['card'] },
  },
  {
    code: 'KES',
    country: 'Kenya',
    countries: ['Kenya'],
    checkout_available: true,
    supported_payment_methods: ['mobile_money', 'card'],
    supported_providers: ['flutterwave'],
    provider_payment_methods: { flutterwave: ['mobile_money', 'card'] },
  },
  {
    code: 'TZS',
    country: 'Tanzania',
    countries: ['Tanzania'],
    checkout_available: true,
    supported_payment_methods: ['mobile_money', 'card'],
    supported_providers: ['flutterwave'],
  },
  {
    code: 'RWF',
    country: 'Rwanda',
    countries: ['Rwanda'],
    checkout_available: true,
    supported_payment_methods: ['mobile_money', 'card'],
    supported_providers: ['flutterwave'],
  },
  {
    code: 'GHS',
    country: 'Ghana',
    countries: ['Ghana'],
    checkout_available: true,
    supported_payment_methods: ['mobile_money', 'card'],
    supported_providers: ['flutterwave'],
  },
  {
    code: 'USD',
    country: 'Global',
    countries: ['Global', 'International'],
    checkout_available: true,
    supported_payment_methods: ['card'],
    supported_providers: ['flutterwave'],
  },
];

function normalizeCountryCode(raw?: string | null): string {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean || clean === 'XX' || clean === 'T1') return '';
  if (clean === 'INTL') return 'INTL';
  if (/^[A-Z]{2}$/.test(clean)) return clean;
  const byName = COUNTRY_NAME_TO_CODE[clean.toLowerCase()];
  return byName || '';
}

function resolveRegionDisplayName(code: string): string {
  if (KNOWN_COUNTRIES[code]) return KNOWN_COUNTRIES[code].name;
  if (code === 'INTL') return 'International / Card';
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const dn = new Intl.DisplayNames(['en'], { type: 'region' });
      const resolved = dn.of(code);
      if (resolved && resolved.toUpperCase() !== code) return resolved;
    }
  } catch {
    // ignore Intl fallback error
  }
  return code;
}

export function getCountryDisplayName(code?: string | null): string {
  const clean = normalizeCountryCode(code);
  if (!clean) return 'Uganda';
  return resolveRegionDisplayName(clean);
}

export function detectCountryFromRequest(
  explicitCountry: string | null | undefined,
  headerGetter: (name: string) => string | null | undefined,
  tzCountryHint?: string | null,
  clientCountryHint?: string | null,
): string {
  const explicit = normalizeCountryCode(explicitCountry);
  if (explicit) return explicit;

  const headerNames = [
    'cf-ipcountry',
    'x-vercel-ip-country',
    'x-country-code',
    'cloudfront-viewer-country',
  ];
  for (const h of headerNames) {
    const val = normalizeCountryCode(headerGetter(h));
    if (val) return val;
  }

  const clientCode = normalizeCountryCode(clientCountryHint);
  if (clientCode) return clientCode;

  const tzCode = normalizeCountryCode(tzCountryHint);
  if (tzCode) return tzCode;

  const acceptLang = String(headerGetter('accept-language') || '');
  const langMatches = acceptLang.match(/[a-z]{2,3}-([A-Z]{2})\b/i);
  if (langMatches?.[1]) {
    const region = normalizeCountryCode(langMatches[1]);
    if (region) return region;
  }

  return 'UG';
}

function getCountryMeta(code: string): CountryMeta {
  if (KNOWN_COUNTRIES[code]) return KNOWN_COUNTRIES[code];
  return {
    code,
    name: resolveRegionDisplayName(code),
    currency: 'USD',
    dialCode: '+',
    phoneExample: '+1 555 010 0000',
    mobileNetworks: [],
  };
}

function optionMatchesCountry(option: JjumaCurrencyOption, meta: CountryMeta): boolean {
  const optCode = String(option.code || '').trim().toUpperCase();
  if (optCode && optCode === meta.currency) return true;
  const names = [option.country, ...(option.countries || [])]
    .map((n) => String(n || '').trim().toLowerCase())
    .filter(Boolean);
  return names.includes(meta.name.toLowerCase());
}

function buildMethodsFromOption(
  meta: CountryMeta,
  option: JjumaCurrencyOption | undefined,
): PaymentMethodOption[] {
  if (!option || option.checkout_available === false) return [];

  const rawMethods = new Set(
    (option.supported_payment_methods || []).map((m) => String(m || '').trim().toLowerCase()),
  );
  const providers = (option.supported_providers || []).filter(Boolean);
  const methods: PaymentMethodOption[] = [];

  const supportsMobileMoney =
    rawMethods.has('mobile_money') || rawMethods.has('momo') || rawMethods.has('mpesa');
  const supportsCard =
    rawMethods.has('card') ||
    rawMethods.has('cards') ||
    rawMethods.has('visa') ||
    rawMethods.has('mastercard');

  if (supportsMobileMoney) {
    for (const net of meta.mobileNetworks) {
      if (net === 'mtn_momo') {
        methods.push({
          id: 'mtn_momo',
          name: 'MTN Mobile Money',
          category: 'mobile_money',
          subtitle: `Instant MoMo approval prompt in ${option.code || meta.currency}`,
          supported: true,
          providers,
        });
      } else if (net === 'airtel_money') {
        methods.push({
          id: 'airtel_money',
          name: 'Airtel Money',
          category: 'mobile_money',
          subtitle: `Instant Airtel Money approval prompt in ${option.code || meta.currency}`,
          supported: true,
          providers,
        });
      } else if (net === 'mpesa') {
        methods.push({
          id: 'mpesa',
          name: meta.code === 'KE' ? 'M-Pesa / Safaricom' : 'M-Pesa',
          category: 'mobile_money',
          subtitle: `Instant M-Pesa STK push in ${option.code || meta.currency}`,
          supported: true,
          providers,
        });
      }
    }
  }

  if (supportsCard) {
    methods.push(
      {
        id: 'visa',
        name: 'Visa',
        category: 'card',
        subtitle: `Debit & credit cards in ${option.code || meta.currency}`,
        supported: true,
        providers,
      },
      {
        id: 'mastercard',
        name: 'Mastercard',
        category: 'card',
        subtitle: `Debit & credit cards in ${option.code || meta.currency}`,
        supported: true,
        providers,
      },
    );
  }

  return methods;
}

function optionSupportsCard(option?: JjumaCurrencyOption): boolean {
  if (!option || option.checkout_available === false) return false;
  const rawMethods = new Set(
    (option.supported_payment_methods || []).map((m) => String(m || '').trim().toLowerCase()),
  );
  return (
    rawMethods.has('card') ||
    rawMethods.has('cards') ||
    rawMethods.has('visa') ||
    rawMethods.has('mastercard')
  );
}

function findUniversalCardOption(activeOptions: JjumaCurrencyOption[]): JjumaCurrencyOption | undefined {
  return (
    activeOptions.find(
      (o) =>
        optionSupportsCard(o) &&
        (String(o.code || '').trim().toUpperCase() === 'USD' ||
          [o.country, ...(o.countries || [])].some(
            (c) => String(c || '').trim().toLowerCase() === 'global',
          )),
    ) || activeOptions.find((o) => optionSupportsCard(o))
  );
}

function resolveMethodsAndCurrency(
  meta: CountryMeta,
  activeOptions: JjumaCurrencyOption[],
): {
  methods: PaymentMethodOption[];
  currency: string;
} {
  const localOption = activeOptions.find((o) => optionMatchesCountry(o, meta));
  const localMethods = buildMethodsFromOption(meta, localOption);

  // Merge or fall back to universal card options (Visa / Mastercard) if enabled on any global/USD gateway option
  const universalCardOption = findUniversalCardOption(activeOptions);
  const methods: PaymentMethodOption[] = [...localMethods];

  if (universalCardOption) {
    const hasVisa = methods.some((m) => m.id === 'visa');
    const hasMastercard = methods.some((m) => m.id === 'mastercard');
    const cardCurrency = String(universalCardOption.code || 'USD').trim().toUpperCase();
    const cardProviders = (universalCardOption.supported_providers || []).filter(Boolean);

    if (!hasVisa) {
      methods.push({
        id: 'visa',
        name: 'Visa',
        category: 'card',
        subtitle: `Universal debit & credit card in ${cardCurrency}`,
        supported: true,
        providers: cardProviders,
      });
    }
    if (!hasMastercard) {
      methods.push({
        id: 'mastercard',
        name: 'Mastercard',
        category: 'card',
        subtitle: `Universal debit & credit card in ${cardCurrency}`,
        supported: true,
        providers: cardProviders,
      });
    }
  }

  const effectiveCurrency =
    localMethods.length > 0 && localOption?.code
      ? String(localOption.code).trim().toUpperCase()
      : methods.length > 0 && universalCardOption?.code
        ? String(universalCardOption.code).trim().toUpperCase()
        : localOption?.code?.toUpperCase() || meta.currency;

  return { methods, currency: effectiveCurrency };
}

/**
 * Dynamically filters payment methods for the visitor's region while preserving
 * universal card fallbacks (Visa / Mastercard) when supported.
 */
export function filterMethodsForRegion(
  methods: PaymentMethodOption[],
  regionCode?: string | null,
): PaymentMethodOption[] {
  const code = normalizeCountryCode(regionCode) || 'UG';
  const meta = getCountryMeta(code);
  const allowedMobile = new Set<PaymentMethodId>(meta.mobileNetworks);

  const regionalMobile = methods.filter(
    (m) => m.category === 'mobile_money' && allowedMobile.has(m.id),
  );
  const universalCards = methods.filter(
    (m) => m.category === 'card' && (m.id === 'visa' || m.id === 'mastercard'),
  );

  return [...regionalMobile, ...universalCards];
}

function synthesizeEffectiveOptions(
  gatewayMetadata?: JjumaGatewayMetadata | null,
): JjumaCurrencyOption[] {
  const baseOptions =
    gatewayMetadata?.currency_options && gatewayMetadata.currency_options.length > 0
      ? [...gatewayMetadata.currency_options]
      : [...FALLBACK_CURRENCY_OPTIONS];

  if (!gatewayMetadata) {
    return baseOptions;
  }

  const allProviders = new Set(
    [
      ...(gatewayMetadata.providers_available || []),
      ...(gatewayMetadata.link?.enabled_gateways || []),
      ...(gatewayMetadata.link?.providers || []),
    ]
      .map((p) => String(p || '').trim().toLowerCase())
      .filter(Boolean),
  );

  const hasCardGateway =
    allProviders.has('flutterwave') ||
    allProviders.has('pesapal') ||
    allProviders.has('stripe') ||
    allProviders.has('dpo');

  const conv = gatewayMetadata.conversion_settings;
  const multiCurrencyEnabled = Boolean(
    conv?.enable_currency_selector || conv?.enable_currency_conversion || hasCardGateway,
  );

  const supportedCheckoutCurrencies = new Set(
    [
      ...(gatewayMetadata.enabled_currencies || []),
      ...(multiCurrencyEnabled ? conv?.supported_checkout_currencies || [] : []),
    ]
      .map((c) => String(c || '').trim().toUpperCase())
      .filter(Boolean),
  );

  const existingByCode = new Map<string, JjumaCurrencyOption>();
  for (const opt of baseOptions) {
    const code = String(opt.code || '').trim().toUpperCase();
    if (code) existingByCode.set(code, opt);
  }

  // If link/conversion settings support Flutterwave / cards, ensure existing options also reflect card availability
  if (hasCardGateway) {
    for (const [code, opt] of existingByCode.entries()) {
      if (opt.checkout_available === false) continue;
      const methods = new Set(
        (opt.supported_payment_methods || []).map((m) => String(m || '').trim().toLowerCase()),
      );
      if (!methods.has('card')) {
        existingByCode.set(code, {
          ...opt,
          supported_payment_methods: [...(opt.supported_payment_methods || []), 'card'],
          supported_providers: Array.from(
            new Set([...(opt.supported_providers || []), 'flutterwave']),
          ),
        });
      }
    }
  }

  // Augment UGX, regional mobile money, and universal USD card options advertised in conversion_settings / enabled_gateways
  const isUgBase =
    String(gatewayMetadata.conversion_settings?.base_currency || '').trim().toUpperCase() === 'UGX' ||
    allProviders.has('iotec') ||
    supportedCheckoutCurrencies.has('UGX');

  const regionalCurrencySpecs: Array<{
    code: string;
    country: string;
    methods: string[];
    ensure?: boolean;
  }> = [
    {
      code: 'UGX',
      country: 'Uganda',
      methods: hasCardGateway ? ['mobile_money', 'card'] : ['mobile_money'],
      ensure: isUgBase,
    },
    {
      code: 'KES',
      country: 'Kenya',
      methods: hasCardGateway ? ['mobile_money', 'card'] : ['mobile_money'],
    },
    {
      code: 'TZS',
      country: 'Tanzania',
      methods: hasCardGateway ? ['mobile_money', 'card'] : ['mobile_money'],
    },
    {
      code: 'RWF',
      country: 'Rwanda',
      methods: hasCardGateway ? ['mobile_money', 'card'] : ['mobile_money'],
    },
    {
      code: 'GHS',
      country: 'Ghana',
      methods: hasCardGateway ? ['mobile_money', 'card'] : ['mobile_money'],
    },
    {
      code: 'USD',
      country: 'Global',
      methods: ['card'],
    },
  ];

  for (const spec of regionalCurrencySpecs) {
    if (!existingByCode.has(spec.code) && (spec.ensure || supportedCheckoutCurrencies.has(spec.code))) {
      if (spec.code === 'USD' && !hasCardGateway) continue;
      existingByCode.set(spec.code, {
        code: spec.code,
        country: spec.country,
        countries: [spec.country],
        checkout_available: true,
        supported_payment_methods: spec.methods,
        supported_providers: Array.from(allProviders),
      });
    }
  }

  return Array.from(existingByCode.values());
}

export function buildPaymentCapabilities(params: {
  detectedCountry: string;
  selectedCountry?: string | null;
  gatewayMetadata?: JjumaGatewayMetadata | null;
  gatewaySource: 'live' | 'fallback';
}): PaymentCapabilitiesResponse {
  const detected = normalizeCountryCode(params.detectedCountry) || 'UG';
  const selected = normalizeCountryCode(params.selectedCountry) || detected;
  const meta = getCountryMeta(selected);

  const rawOptions = synthesizeEffectiveOptions(params.gatewayMetadata);
  const activeOptions = rawOptions.filter((o) => o.checkout_available !== false);

  const countryMap = new Map<string, CountryOption>();
  for (const presetCode of ['UG', 'KE', 'TZ', 'RW', 'INTL']) {
    const m = getCountryMeta(presetCode);
    const resolved = resolveMethodsAndCurrency(m, activeOptions);
    countryMap.set(m.code, {
      code: m.code,
      name: m.name,
      currency: resolved.currency,
      dialCode: m.dialCode,
      phoneExample: m.phoneExample,
      checkoutAvailable: resolved.methods.length > 0,
    });
  }

  for (const opt of activeOptions) {
    const optCode = String(opt.code || '').trim().toUpperCase();
    const mappedCode =
      CURRENCY_TO_COUNTRY_CODE[optCode] ||
      COUNTRY_NAME_TO_CODE[String(opt.country || '').trim().toLowerCase()] ||
      '';
    if (mappedCode && !countryMap.has(mappedCode)) {
      const m = getCountryMeta(mappedCode);
      const resolved = resolveMethodsAndCurrency(m, activeOptions);
      countryMap.set(m.code, {
        code: m.code,
        name: opt.country || m.name,
        currency: resolved.currency,
        dialCode: m.dialCode,
        phoneExample: m.phoneExample,
        checkoutAvailable: resolved.methods.length > 0,
      });
    }
  }

  const resolvedSelected = resolveMethodsAndCurrency(meta, activeOptions);
  const methods = resolvedSelected.methods;
  const checkoutAvailable = methods.length > 0;

  // Ensure detected / selected regions are selectable in the dropdown even if outside defaults
  for (const codeToEnsure of [detected, selected]) {
    if (codeToEnsure && !countryMap.has(codeToEnsure)) {
      const m = getCountryMeta(codeToEnsure);
      const resolved = resolveMethodsAndCurrency(m, activeOptions);
      countryMap.set(m.code, {
        code: m.code,
        name: m.name,
        currency: resolved.currency,
        dialCode: m.dialCode,
        phoneExample: m.phoneExample,
        checkoutAvailable: resolved.methods.length > 0,
      });
    }
  }

  const allCountryOptions = Array.from(countryMap.values());
  const supportedCountries = allCountryOptions.filter((c) => c.checkoutAvailable);

  let notice: string | null = null;
  if (!checkoutAvailable) {
    const supportedNames =
      supportedCountries.map((c) => `${c.name} (${c.currency})`).join(', ') || 'Uganda (UGX)';
    notice = `JJuma Pay checkout is currently active for ${supportedNames}. Local payment networks or cards for ${meta.name} are not enabled on this merchant gateway yet.`;
  }

  return {
    detectedCountry: detected,
    selectedCountry: selected,
    countryName: meta.name,
    currency: resolvedSelected.currency,
    dialCode: meta.dialCode,
    phoneExample: meta.phoneExample,
    checkoutAvailable,
    gateway: 'jjuma',
    gatewaySource: params.gatewaySource,
    methods,
    supportedCountries,
    allCountryOptions,
    notice,
    checkedAt: new Date().toISOString(),
  };
}
