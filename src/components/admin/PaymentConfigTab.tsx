import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  PAYMENT_METHOD_CATALOG,
  getAfricanCountries,
  type PaymentMethodCatalogEntry,
  type PaymentMethodId,
} from '../../lib/africanCatalog';
import {
  createDefaultPaymentProviderConfig,
  sanitizePaymentProviderConfig,
  type CountryProviderRule,
  type CurrencyConversionPolicy,
  type LiveMerchantVerificationSummary,
  type PaymentConfigAuditEntry,
  type PaymentProviderConfig,
  type ProviderConfigEntry,
} from '../../lib/jjumaCapabilities';

interface PaymentConfigTabProps {
  accessToken: string;
  onStatusMessage: (banner: { type: 'success' | 'error'; text: string }) => void;
}

export function PaymentConfigTab({ accessToken, onStatusMessage }: PaymentConfigTabProps) {
  const [config, setConfig] = useState<PaymentProviderConfig>(createDefaultPaymentProviderConfig);
  const [liveVerification, setLiveVerification] = useState<LiveMerchantVerificationSummary | null>(
    null,
  );
  const [auditLogs, setAuditLogs] = useState<PaymentConfigAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [countrySearch, setCountrySearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [editingCountryCode, setEditingCountryCode] = useState<string>('UG');

  // Add new provider form
  const [showAddProvider, setShowAddProvider] = useState(false);
  const [newProviderName, setNewProviderName] = useState('');
  const [newProviderId, setNewProviderId] = useState('');
  const [newProviderType, setNewProviderType] =
    useState<ProviderConfigEntry['type']>('custom');
  const [newProviderNotes, setNewProviderNotes] = useState('');

  // Add custom payment method form
  const [showAddMethod, setShowAddMethod] = useState(false);
  const [newMethodName, setNewMethodName] = useState('');
  const [newMethodId, setNewMethodId] = useState('');
  const [newMethodCategory, setNewMethodCategory] =
    useState<PaymentMethodCatalogEntry['category']>('mobile_money');

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/payment-config', {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as {
        config?: PaymentProviderConfig;
        liveVerification?: LiveMerchantVerificationSummary;
        auditLogs?: PaymentConfigAuditEntry[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not load payment provider configuration.');
      setConfig(sanitizePaymentProviderConfig(data.config));
      if (data.liveVerification) setLiveVerification(data.liveVerification);
      setAuditLogs(Array.isArray(data.auditLogs) ? data.auditLogs : []);
    } catch (err) {
      onStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load payment configuration.',
      });
    } finally {
      setLoading(false);
    }
  }, [accessToken, onStatusMessage]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const allCountries = useMemo(
    () => getAfricanCountries(true),
    [],
  );

  const visibleCatalogCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    return allCountries.filter((c) => {
      if (c.isOptionalTerritory && !config.includeWesternSahara && editingCountryCode !== 'EH') {
        return false;
      }
      const rule = config.countries[c.code];
      const isEnabled = Boolean(rule?.enabled && rule.enabledMethods.length > 0);
      if (filterMode === 'enabled' && !isEnabled) return false;
      if (filterMode === 'disabled' && isEnabled) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.defaultCurrency.toLowerCase().includes(q) ||
        c.dialCode.includes(q) ||
        (c.aliases || []).some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [
    allCountries,
    config.includeWesternSahara,
    config.countries,
    countrySearch,
    filterMode,
    editingCountryCode,
  ]);

  const allMethodDefinitions = useMemo(() => {
    const map: Record<string, PaymentMethodCatalogEntry> = { ...PAYMENT_METHOD_CATALOG };
    for (const cm of config.customMethods || []) {
      map[cm.id] = cm;
    }
    return Object.values(map);
  }, [config.customMethods]);

  const editingCountry = useMemo(
    () => allCountries.find((c) => c.code === editingCountryCode) || allCountries[0],
    [allCountries, editingCountryCode],
  );

  const editingRule: CountryProviderRule = useMemo(() => {
    const existing = config.countries[editingCountry.code];
    if (existing) return existing;
    return {
      enabled: false,
      providerId: config.providers.find((p) => p.enabled)?.id || 'jjuma',
      currency: editingCountry.defaultCurrency,
      enabledMethods: [],
    };
  }, [config.countries, config.providers, editingCountry]);

  const updateCountryRule = (code: string, patch: Partial<CountryProviderRule>) => {
    setConfig((prev) => {
      const countryMeta = allCountries.find((c) => c.code === code);
      const current = prev.countries[code] || {
        enabled: false,
        providerId: prev.providers.find((p) => p.enabled)?.id || 'jjuma',
        currency: countryMeta?.defaultCurrency || 'UGX',
        enabledMethods: [],
      };
      return {
        ...prev,
        countries: {
          ...prev.countries,
          [code]: {
            ...current,
            ...patch,
          },
        },
      };
    });
  };

  const toggleMethodForCountry = (code: string, methodId: PaymentMethodId) => {
    const currentMethods = editingRule.enabledMethods || [];
    const exists = currentMethods.includes(methodId);
    const nextMethods = exists
      ? currentMethods.filter((m) => m !== methodId)
      : [...currentMethods, methodId];

    updateCountryRule(code, {
      enabledMethods: nextMethods,
      enabled: nextMethods.length > 0 ? editingRule.enabled || true : false,
    });
  };

  const handleAddProvider = (e: React.FormEvent) => {
    e.preventDefault();
    const id = (newProviderId || newProviderName)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_');
    const name = newProviderName.trim();
    if (!id || !name) return;
    if (config.providers.some((p) => p.id === id)) {
      onStatusMessage({ type: 'error', text: `Provider "${id}" already exists.` });
      return;
    }

    setConfig((prev) => ({
      ...prev,
      providers: [
        ...prev.providers,
        {
          id,
          name,
          type: newProviderType,
          enabled: true,
          isPrimary: false,
          supportedCountries: [],
          supportedCurrencies: [],
          notes: newProviderNotes.trim() || undefined,
        },
      ],
    }));
    setNewProviderName('');
    setNewProviderId('');
    setNewProviderNotes('');
    setShowAddProvider(false);
  };

  const handleAddCustomMethod = (e: React.FormEvent) => {
    e.preventDefault();
    const id = (newMethodId || newMethodName)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_');
    const name = newMethodName.trim();
    if (!id || !name) return;
    if (PAYMENT_METHOD_CATALOG[id] || config.customMethods.some((m) => m.id === id)) {
      onStatusMessage({ type: 'error', text: `Payment method "${id}" already exists.` });
      return;
    }

    setConfig((prev) => ({
      ...prev,
      customMethods: [
        ...prev.customMethods,
        {
          id,
          name,
          category: newMethodCategory,
          shortLabel: name.slice(0, 14),
          description: `${name} configured by store admin`,
          accentColor: '#3B82F6',
        },
      ],
    }));
    setNewMethodName('');
    setNewMethodId('');
    setShowAddMethod(false);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/payment-config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ config }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        config?: PaymentProviderConfig;
        auditLogs?: PaymentConfigAuditEntry[];
        error?: string;
        summary?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not save payment configuration.');
      if (data.config) setConfig(sanitizePaymentProviderConfig(data.config));
      if (Array.isArray(data.auditLogs)) setAuditLogs(data.auditLogs);
      onStatusMessage({
        type: 'success',
        text: data.summary || 'Payment countries, currencies, and providers saved securely.',
      });
    } catch (err) {
      onStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Save failed.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-[#232734] bg-[#111217] p-12 text-sm text-zinc-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-400" />
        Loading African countries &amp; payment gateway configuration...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header + Save Action */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#232734] bg-[#111217] p-5">
        <div>
          <h2 className="font-display text-lg font-bold text-zinc-100">
            African Countries &amp; Payment Providers
          </h2>
          <p className="mt-1 text-xs text-zinc-400">
            Configure live checkout availability across all 54 African nations (+ optional Western
            Sahara), assign currencies, map mobile money networks, and manage payment providers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadConfig()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-blue-500/50 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Reload</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>Save Payment Configuration</span>
          </button>
        </div>
      </div>

      {/* Live Gateway Verification + Global Settings */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[#232734] bg-[#111217] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <ShieldCheck className="h-4 w-4 text-blue-400" />
            <span>Live JJuma Merchant Verification</span>
          </div>

          {liveVerification ? (
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between border-b border-[#1D202C] pb-2">
                <span className="text-zinc-400">Inspection Source</span>
                <span
                  className={`font-semibold ${
                    liveVerification.source === 'live' ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {liveVerification.source === 'live'
                    ? 'Live JJuma API Verified'
                    : 'Conservative Baseline (Offline Fallback)'}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[#1D202C] pb-2">
                <span className="text-zinc-400">Merchant Providers Detected</span>
                <span className="font-mono-tabular text-zinc-200">
                  {liveVerification.verifiedProviders.join(', ') || 'jjuma'}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[#1D202C] pb-2">
                <span className="text-zinc-400">Verified Currencies</span>
                <span className="font-mono-tabular text-zinc-200">
                  {liveVerification.verifiedCurrencies.join(', ') || 'UGX'}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[#1D202C] pb-2">
                <span className="text-zinc-400">Gateway-Confirmed African Countries</span>
                <span className="font-mono-tabular text-zinc-200">
                  {liveVerification.verifiedCountries.join(', ') || 'UG'}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400 pt-1">
                Only enable additional countries or card methods below after confirming they are
                activated on your JJuma Pay merchant dashboard or another configured gateway.
              </p>
            </div>
          ) : (
            <p className="text-xs text-zinc-400">Live verification metadata unavailable.</p>
          )}
        </div>

        <div className="rounded-xl border border-[#232734] bg-[#111217] p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Globe className="h-4 w-4 text-blue-400" />
            <span>Global Checkout Policies</span>
          </div>

          <label className="flex items-start gap-3 rounded-lg border border-[#1D202C] bg-[#0B0C10] p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={config.includeWesternSahara}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  includeWesternSahara: e.target.checked,
                }))
              }
              className="mt-0.5 h-4 w-4 rounded border-zinc-600 bg-[#0B0C10] text-blue-600"
            />
            <div className="text-xs">
              <span className="font-semibold text-zinc-100">
                Include Western Sahara (EH) in Country Selector
              </span>
              <p className="mt-0.5 text-zinc-400">
                By default all 54 sovereign African nations are listed. Enable this option to also
                include Western Sahara (EH) in checkout.
              </p>
            </div>
          </label>

          <div>
            <label
              htmlFor="conversion-policy-select"
              className="block text-xs font-medium text-zinc-300"
            >
              Multi-Country Currency Conversion Policy
            </label>
            <select
              id="conversion-policy-select"
              value={config.conversionPolicy}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  conversionPolicy: e.target.value as CurrencyConversionPolicy,
                }))
              }
              className="mt-1.5 h-10 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
            >
              <option value="verified_exchange_rate">
                Live verified exchange rate (open.er-api.com) to country currency
              </option>
              <option value="charge_in_product_currency">
                Preserve configured product currency (UGX / USD) without automatic FX
              </option>
            </select>
          </div>
        </div>
      </div>

      {/* Payment Providers Management */}
      <div className="rounded-xl border border-[#232734] bg-[#111217] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-100">
              Configured Payment Providers
            </h3>
            <p className="text-xs text-zinc-400">
              Add or toggle payment providers without modifying frontend checkout code.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowAddMethod((v) => !v)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-blue-500/50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Custom Method</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddProvider((v) => !v)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 py-1.5 text-xs font-semibold text-blue-300 hover:bg-blue-600/25 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Provider</span>
            </button>
          </div>
        </div>

        {showAddProvider && (
          <form
            onSubmit={handleAddProvider}
            className="grid gap-3 rounded-lg border border-[#2A2F3F] bg-[#0B0C10] p-4 sm:grid-cols-4"
          >
            <input
              type="text"
              required
              value={newProviderName}
              onChange={(e) => setNewProviderName(e.target.value)}
              placeholder="Provider Name (e.g. Paystack)"
              className="h-9 rounded-lg border border-[#2A2F3F] bg-[#111217] px-3 text-xs text-zinc-100"
            />
            <input
              type="text"
              value={newProviderId}
              onChange={(e) => setNewProviderId(e.target.value)}
              placeholder="Provider ID (optional)"
              className="h-9 rounded-lg border border-[#2A2F3F] bg-[#111217] px-3 text-xs text-zinc-100"
            />
            <select
              value={newProviderType}
              onChange={(e) => setNewProviderType(e.target.value as ProviderConfigEntry['type'])}
              className="h-9 rounded-lg border border-[#2A2F3F] bg-[#111217] px-3 text-xs text-zinc-100"
            >
              <option value="jjuma">JJuma Pay</option>
              <option value="flutterwave_direct">Flutterwave Direct</option>
              <option value="paystack">Paystack</option>
              <option value="custom">Custom Gateway</option>
            </select>
            <button
              type="submit"
              className="h-9 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              Create Provider
            </button>
            <input
              type="text"
              value={newProviderNotes}
              onChange={(e) => setNewProviderNotes(e.target.value)}
              placeholder="Notes / Integration details (optional)"
              className="h-9 rounded-lg border border-[#2A2F3F] bg-[#111217] px-3 text-xs text-zinc-100 sm:col-span-4"
            />
          </form>
        )}

        {showAddMethod && (
          <form
            onSubmit={handleAddCustomMethod}
            className="grid gap-3 rounded-lg border border-[#2A2F3F] bg-[#0B0C10] p-4 sm:grid-cols-4"
          >
            <input
              type="text"
              required
              value={newMethodName}
              onChange={(e) => setNewMethodName(e.target.value)}
              placeholder="Method Name (e.g. MTN MoMo Pay)"
              className="h-9 rounded-lg border border-[#2A2F3F] bg-[#111217] px-3 text-xs text-zinc-100"
            />
            <input
              type="text"
              value={newMethodId}
              onChange={(e) => setNewMethodId(e.target.value)}
              placeholder="Method ID (e.g. mtn_momo_pay)"
              className="h-9 rounded-lg border border-[#2A2F3F] bg-[#111217] px-3 text-xs text-zinc-100"
            />
            <select
              value={newMethodCategory}
              onChange={(e) =>
                setNewMethodCategory(e.target.value as PaymentMethodCatalogEntry['category'])
              }
              className="h-9 rounded-lg border border-[#2A2F3F] bg-[#111217] px-3 text-xs text-zinc-100"
            >
              <option value="mobile_money">Mobile Money</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="card">Card</option>
              <option value="wallet">Digital Wallet</option>
            </select>
            <button
              type="submit"
              className="h-9 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              Add Payment Method
            </button>
          </form>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {config.providers.map((p) => (
            <div
              key={p.id}
              className="flex flex-col justify-between rounded-lg border border-[#232734] bg-[#0B0C10] p-3.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-semibold text-white">{p.name}</span>
                  <span className="ml-2 font-mono-tabular text-[11px] text-zinc-500">{p.id}</span>
                  {p.isPrimary && (
                    <span className="ml-2 text-[10px] font-semibold text-blue-400">Primary</span>
                  )}
                </div>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={p.enabled}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        providers: prev.providers.map((item) =>
                          item.id === p.id ? { ...item, enabled: e.target.checked } : item,
                        ),
                      }))
                    }
                    className="h-4 w-4 rounded border-zinc-600 bg-[#111217] text-blue-600"
                  />
                  <span className={p.enabled ? 'text-emerald-400' : 'text-zinc-500'}>
                    {p.enabled ? 'Active' : 'Disabled'}
                  </span>
                </label>
              </div>
              {p.notes && <p className="mt-2 text-[11px] text-zinc-400">{p.notes}</p>}
            </div>
          ))}
        </div>
      </div>

      {/* Country-by-Country Configuration Split View */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: 54 Countries List */}
        <div className="rounded-xl border border-[#232734] bg-[#111217] p-4 lg:col-span-5 space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              value={countrySearch}
              onChange={(e) => setCountrySearch(e.target.value)}
              placeholder="Filter 54 African countries..."
              className="h-9 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex gap-1.5 text-[11px]">
            {(['all', 'enabled', 'disabled'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setFilterMode(m)}
                className={`flex-1 rounded-lg py-1.5 font-semibold capitalize cursor-pointer ${
                  filterMode === m
                    ? 'bg-blue-600 text-white'
                    : 'border border-[#232734] bg-[#0B0C10] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <div className="max-h-[430px] overflow-y-auto divide-y divide-[#1A1D28] rounded-lg border border-[#1D202C] bg-[#0B0C10]">
            {visibleCatalogCountries.map((country) => {
              const rule = config.countries[country.code];
              const isConfiguredActive = Boolean(rule?.enabled && rule.enabledMethods.length > 0);
              const isSelected = editingCountryCode === country.code;

              return (
                <button
                  key={country.code}
                  type="button"
                  onClick={() => setEditingCountryCode(country.code)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-600/20 text-white'
                      : 'text-zinc-300 hover:bg-[#141620]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="text-base leading-none">{country.flag}</span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-zinc-100">
                        {country.name}{' '}
                        <span className="font-mono-tabular text-[10px] text-zinc-400">
                          {country.code}
                        </span>
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {rule?.currency || country.defaultCurrency} · {country.dialCode}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-[10px] font-semibold ${
                      isConfiguredActive ? 'text-emerald-400' : 'text-zinc-500'
                    }`}
                  >
                    {isConfiguredActive
                      ? `${rule!.enabledMethods.length} active`
                      : 'Unavailable'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Country Rule Editor */}
        <div className="rounded-xl border border-[#232734] bg-[#111217] p-5 lg:col-span-7 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1D202C] pb-4">
            <div className="flex items-center gap-3">
              <span className="text-3xl leading-none">{editingCountry.flag}</span>
              <div>
                <h3 className="font-display text-lg font-bold text-white">
                  {editingCountry.name} ({editingCountry.code})
                </h3>
                <p className="text-xs text-zinc-400">
                  {editingCountry.region} · Dial code {editingCountry.dialCode} · Local currency{' '}
                  {editingCountry.defaultCurrency}
                </p>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3 py-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={editingRule.enabled}
                onChange={(e) => updateCountryRule(editingCountry.code, { enabled: e.target.checked })}
                className="h-4 w-4 rounded border-zinc-600 bg-[#111217] text-blue-600"
              />
              <span className={editingRule.enabled ? 'text-emerald-400' : 'text-zinc-400'}>
                {editingRule.enabled ? 'Checkout Enabled' : 'Checkout Disabled'}
              </span>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="country-provider-select"
                className="block text-xs font-medium text-zinc-300"
              >
                Assigned Payment Provider
              </label>
              <select
                id="country-provider-select"
                value={editingRule.providerId}
                onChange={(e) =>
                  updateCountryRule(editingCountry.code, { providerId: e.target.value })
                }
                className="mt-1.5 h-10 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              >
                {config.providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.enabled ? 'Active' : 'Disabled'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="country-currency-input"
                className="block text-xs font-medium text-zinc-300"
              >
                Checkout Currency (ISO-4217)
              </label>
              <input
                id="country-currency-input"
                type="text"
                maxLength={3}
                value={editingRule.currency}
                onChange={(e) =>
                  updateCountryRule(editingCountry.code, {
                    currency: e.target.value.toUpperCase(),
                  })
                }
                placeholder={editingCountry.defaultCurrency}
                className="mt-1.5 h-10 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3 font-mono-tabular text-xs uppercase text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-zinc-300">
              Enabled Payment Methods for {editingCountry.name}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Local catalogue operators:{' '}
              {editingCountry.localOperators
                .map((id) => PAYMENT_METHOD_CATALOG[id]?.name || id)
                .join(', ') || 'None specified'}
            </p>

            <div className="mt-3 grid max-h-60 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {allMethodDefinitions.map((method) => {
                const isLocalOperator = editingCountry.localOperators.includes(method.id);
                const checked = editingRule.enabledMethods.includes(method.id);

                return (
                  <label
                    key={method.id}
                    className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-blue-500/60 bg-blue-600/12'
                        : 'border-[#1D202C] bg-[#0B0C10] hover:border-[#2A2F3F]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMethodForCountry(editingCountry.code, method.id)}
                      className="mt-0.5 h-4 w-4 rounded border-zinc-600 bg-[#111217] text-blue-600"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-semibold text-zinc-100">{method.name}</span>
                        {isLocalOperator && (
                          <span className="text-[10px] font-medium text-blue-400">Local</span>
                        )}
                      </div>
                      <span className="block truncate text-[10px] text-zinc-500">
                        {method.category.replace('_', ' ')}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="country-notice-input"
              className="block text-xs font-medium text-zinc-300"
            >
              Custom Unavailable / Coming-Soon Notice (optional)
            </label>
            <input
              id="country-notice-input"
              type="text"
              value={editingRule.unavailableNotice || ''}
              onChange={(e) =>
                updateCountryRule(editingCountry.code, {
                  unavailableNotice: e.target.value,
                })
              }
              placeholder={`e.g. Local mobile money in ${editingCountry.name} is coming soon — order via WhatsApp.`}
              className="mt-1.5 h-10 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {editingRule.enabled && editingRule.enabledMethods.length === 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p>
                Enable at least one payment method above for {editingCountry.name}, or checkout will
                remain unavailable for customers choosing this country.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Backend Audit Log */}
      <div className="rounded-xl border border-[#232734] bg-[#111217] p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>Payment Configuration Audit Log</span>
        </div>
        {auditLogs.length === 0 ? (
          <p className="mt-3 text-xs text-zinc-500">
            No configuration changes recorded yet. Click "Save Payment Configuration" above to
            persist rules and record an audit entry.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {auditLogs.slice(0, 12).map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1D202C] bg-[#0B0C10] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="text-zinc-200">{entry.summary}</p>
                  <p className="text-[11px] text-zinc-500">Updated by {entry.actor_email}</p>
                </div>
                <span className="font-mono-tabular text-[11px] text-zinc-400">
                  {new Date(entry.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
