import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Disc3,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  Mic2,
  Monitor,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  SUPABASE_PROJECT_REF,
  buildWhatsAppUrl,
  isDjDropsProduct,
  isDjSoftwareProduct,
  isMusicLibraryProduct,
  parsePriceInfo,
  sanitizeHttpUrl,
  supabase,
} from '../lib/supabase';
import {
  ProductFormModal,
  type AdminCategoryTab,
} from '../components/admin/ProductFormModal';
import { MegaBundleManager } from '../components/admin/MegaBundleManager';
import { AnalyticsDashboard } from '../components/admin/AnalyticsDashboard';
import { buildGmailComposeUrl } from '../lib/adminEmail';
import { parseYouTubeUrl } from '../lib/youtube';
import type { PaymentEvent, PaymentOrder, Product, StoreSortMode } from '../types/store';

type AdminTab = 'overview' | 'analytics' | 'drops' | 'library' | 'software' | 'bundles' | 'orders' | 'settings';

interface DiagnosticsResult {
  dnsResolved: boolean;
  resolvedIps: string[];
  webhookEndpoint: string;
  webhookReachable: boolean;
  webhookStatus: number | null;
  brightServiceReachable: boolean;
  brightServiceStatus: number | null;
  checkedAt: string;
  note: string;
}

interface AdminPageProps {
  onBackToStore?: () => void;
}

export function AdminPage({ onBackToStore }: AdminPageProps) {
  const {
    products,
    settings,
    session,
    authLoading,
    adminStatus,
    adminError,
    passwordRecoveryMode,
    clearPasswordRecovery,
    refreshStore,
    signInAdmin,
    signOutAdmin,
  } = useStore();

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [sendingReset, setSendingReset] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [modalState, setModalState] = useState<{
    open: boolean;
    categoryTab: AdminCategoryTab;
    product: Product | null;
  }>({ open: false, categoryTab: 'library', product: null });

  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState('');
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [events, setEvents] = useState<PaymentEvent[]>([]);
  const [systemStatus, setSystemStatus] = useState<{
    deliveryMode: 'on_site_download';
    serviceRoleConfigured: boolean;
    jjumaWebhookSecretConfigured: boolean;
    supabaseUrlConfigured: boolean;
    emailServiceConfigured?: boolean;
    emailProvider?: string;
  } | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsResult | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [retryingOrderId, setRetryingOrderId] = useState<string | null>(null);

  // Settings form state
  const [whatsappInput, setWhatsappInput] = useState(settings.whatsapp);
  const [previewLinkInput, setPreviewLinkInput] = useState(settings.preview_link);
  const [previewEnabledInput, setPreviewEnabledInput] = useState(settings.preview_enabled);
  const [notesInput, setNotesInput] = useState(settings.private_notes || '');
  const [accentInput, setAccentInput] = useState(settings.accent || '#3b82f6');
  const [defaultSortModeInput, setDefaultSortModeInput] = useState<StoreSortMode>(
    settings.default_sort_mode || 'most_popular',
  );
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  useEffect(() => {
    setWhatsappInput(settings.whatsapp);
    setPreviewLinkInput(settings.preview_link);
    setPreviewEnabledInput(settings.preview_enabled);
    setNotesInput(settings.private_notes || '');
    setAccentInput(settings.accent || '#3b82f6');
    setDefaultSortModeInput(settings.default_sort_mode || 'most_popular');
  }, [settings]);

  const [visitChecked, setVisitChecked] = useState(false);

  const leaveAdminRoute = useCallback(() => {
    if (onBackToStore) {
      onBackToStore();
    } else {
      window.location.assign('/');
    }
  }, [onBackToStore]);

  // Verify active session against server-side auth provider upon visiting /admin
  useEffect(() => {
    let active = true;
    if (authLoading) return;

    if (!session?.access_token) {
      setVisitChecked(true);
      return;
    }

    setVisitChecked(false);
    refreshStore().finally(() => {
      if (active) setVisitChecked(true);
    });

    return () => {
      active = false;
    };
    // Re-check whenever visiting /admin or when the authenticated user changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, session?.user?.id]);

  // Allow dismissing the login modal cleanly with Escape
  useEffect(() => {
    if (adminStatus === 'authorized') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        leaveAdminRoute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [adminStatus, leaveAdminRoute]);

  const loadAdminOperations = useCallback(async () => {
    if (!session?.access_token || adminStatus !== 'authorized' || !visitChecked) return;
    setOrdersLoading(true);
    try {
      const [ordersRes, statusRes] = await Promise.all([
        fetch('/api/admin/orders', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        }),
        fetch('/api/admin/system-status', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        }),
      ]);

      if (statusRes.ok) {
        setSystemStatus(await statusRes.json());
      }

      if (ordersRes.ok) {
        const data = (await ordersRes.json()) as {
          orders: PaymentOrder[];
          events: PaymentEvent[];
        };
        setOrders(data.orders || []);
        setEvents(data.events || []);
      } else {
        setOrders([]);
        setEvents([]);
      }
    } catch {
      // ignore quietly
    } finally {
      setOrdersLoading(false);
    }
  }, [session?.access_token, adminStatus, visitChecked]);

  useEffect(() => {
    if (session && adminStatus === 'authorized' && visitChecked) {
      loadAdminOperations();
    }
  }, [session, adminStatus, visitChecked, loadAdminOperations]);

  useEffect(() => {
    if (passwordRecoveryMode && adminStatus === 'authorized') {
      setActiveTab('settings');
      setActionBanner({
        type: 'success',
        text: 'Supabase recovery verified. Set your new administrator password below.',
      });
      clearPasswordRecovery();
    }
  }, [passwordRecoveryMode, adminStatus, clearPasswordRecovery]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setResetMessage(null);
    setLoggingIn(true);
    const { error } = await signInAdmin(loginEmail, loginPassword);
    if (error) {
      setLoginError(error);
    } else {
      setLoginPassword('');
    }
    setLoggingIn(false);
  };

  const handleSendPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setResetMessage(null);
    const email = loginEmail.trim();
    if (!email) {
      setLoginError('Enter your Supabase admin email first.');
      return;
    }
    setSendingReset(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/admin`,
      });
      if (error) {
        setLoginError(error.message);
      } else {
        setResetMessage(
          `Password reset link sent to ${email}. Open the email and click the link to return to /admin.`,
        );
      }
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setSendingReset(false);
    }
  };

  const runDiagnostics = async () => {
    if (!session?.access_token) return;
    setDiagLoading(true);
    try {
      const res = await fetch('/api/admin/webhook-diagnostics', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) throw new Error('Could not run diagnostics');
      const data = (await res.json()) as DiagnosticsResult;
      setDiagnostics(data);
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Diagnostics failed.',
      });
    } finally {
      setDiagLoading(false);
    }
  };

  const handleTogglePublished = async (product: Product) => {
    if (!session?.access_token) return;
    const res = await fetch(`/api/admin/products/${encodeURIComponent(product.id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ published: !product.published }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setActionBanner({ type: 'error', text: body.error || 'Could not update visibility.' });
    } else {
      await refreshStore();
      setActionBanner({
        type: 'success',
        text: `"${product.name}" is now ${!product.published ? 'published' : 'hidden'}.`,
      });
    }
  };

  const handleDeleteSingle = async () => {
    if (!deleteTarget || !session?.access_token) return;
    const target = deleteTarget;
    setDeleteTarget(null);

    const res = await fetch(`/api/admin/products/${encodeURIComponent(target.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setActionBanner({ type: 'error', text: body.error || 'Could not delete product.' });
      return;
    }

    await refreshStore();
    setActionBanner({ type: 'success', text: `Deleted "${target.name}".` });
  };

  const handleClearAllCatalog = async () => {
    if (clearConfirmText !== 'DELETE ALL' || !session?.access_token) return;
    const res = await fetch('/api/admin/products', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ confirm: 'DELETE ALL' }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    setClearAllOpen(false);
    setClearConfirmText('');
    if (!res.ok) {
      setActionBanner({ type: 'error', text: body.error || 'Could not clear catalog.' });
    } else {
      await refreshStore();
      setActionBanner({ type: 'success', text: 'All catalog items removed.' });
    }
  };

  const handleRetryDelivery = async (order: PaymentOrder) => {
    if (!session?.access_token) return;
    setRetryingOrderId(order.id);
    try {
      const res = await fetch('/api/admin/retry-delivery', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ orderId: order.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delivery retry failed.');
      setActionBanner({
        type: 'success',
        text: data.message || `Delivery updated for ${order.order_reference || order.id}.`,
      });
      await loadAdminOperations();
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Retry failed.',
      });
    } finally {
      setRetryingOrderId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) return;
    try {
      const cleanWa = whatsappInput.replace(/[^0-9]/g, '');
      if (cleanWa.length < 10) {
        throw new Error('Enter a valid WhatsApp number including country code.');
      }

      const cleanPreview = previewLinkInput.trim();
      if (cleanPreview && !sanitizeHttpUrl(cleanPreview)) {
        throw new Error('Preview folder link must be a valid https:// URL.');
      }

      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          settings: [
            { key: 'whatsapp', value: cleanWa },
            { key: 'preview_link', value: cleanPreview },
            { key: 'preview_enabled', value: Boolean(cleanPreview && previewEnabledInput) },
            { key: 'private_notes', value: notesInput },
            { key: 'accent', value: accentInput },
            { key: 'default_sort_mode', value: defaultSortModeInput },
          ],
        }),
      });

      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error || 'Could not save settings.');
      }

      await refreshStore();
      setActionBanner({ type: 'success', text: 'Store settings saved and synced online.' });
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not save settings.',
      });
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setActionBanner({ type: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setActionBanner({ type: 'error', text: 'New passwords do not match.' });
      return;
    }
    if (!session?.user?.email) return;

    const verify = await supabase.auth.signInWithPassword({
      email: session.user.email,
      password: currentPassword,
    });
    if (verify.error) {
      setActionBanner({ type: 'error', text: 'Current password is incorrect.' });
      return;
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      setActionBanner({ type: 'error', text: error.message });
    } else {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setActionBanner({ type: 'success', text: 'Admin password updated securely.' });
    }
  };

  const exportCatalogJson = () => {
    const blob = new Blob([JSON.stringify(products, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `one-music-store-catalog-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const dropsList = useMemo(() => products.filter(isDjDropsProduct), [products]);
  const libraryList = useMemo(() => products.filter(isMusicLibraryProduct), [products]);
  const softwareList = useMemo(() => products.filter(isDjSoftwareProduct), [products]);

  const metrics = useMemo(() => {
    const publishedCount = products.filter((p) => p.published).length;
    const pendingCount = orders.filter((o) => o.status === 'pending').length;
    const paidCount = orders.filter((o) => o.status === 'paid').length;
    const failedCount = orders.filter(
      (o) => o.status === 'failed' || o.status === 'cancelled',
    ).length;
    return {
      totalProducts: products.length,
      publishedCount,
      pendingCount,
      paidCount,
      failedCount,
    };
  }, [products, orders]);

  const isCheckingAuth = authLoading || !visitChecked || adminStatus === 'checking';
  const isAdminVerified = Boolean(session && visitChecked && adminStatus === 'authorized');

  if (!isAdminVerified || !session) {
    return (
      <div className="relative min-h-[75vh]">
        {/* Non-sensitive locked dashboard placeholder covered by the full-screen modal */}
        <div
          aria-hidden="true"
          className="mx-auto max-w-7xl select-none px-4 py-8 opacity-35 blur-xs sm:px-6 lg:px-8"
        >
          <div className="border-b border-[#232734] pb-5">
            <div className="h-3 w-36 rounded bg-[#1E2230]" />
            <div className="mt-2 h-7 w-56 rounded bg-[#1E2230]" />
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[1, 2, 3, 4, 5].map((item) => (
              <div key={item} className="h-24 rounded-xl border border-[#232734] bg-[#111217]" />
            ))}
          </div>
          <div className="mt-6 h-64 rounded-xl border border-[#232734] bg-[#111217]" />
        </div>

        {/* Centered Full-Screen Login / Verification Modal */}
        <div
          role="dialog"
          aria-modal="true"
          aria-busy={isCheckingAuth}
          aria-labelledby={
            isCheckingAuth
              ? 'admin-checking-modal-title'
              : adminStatus === 'denied'
                ? 'admin-denied-modal-title'
                : 'admin-login-modal-title'
          }
          onClick={(e) => {
            if (!isCheckingAuth && e.target === e.currentTarget) leaveAdminRoute();
          }}
          className="fixed inset-0 z-[100] flex min-h-screen w-full items-center justify-center bg-[#09090B]/95 p-4 backdrop-blur-md"
        >
          {isCheckingAuth ? (
            <div className="w-full max-w-sm rounded-2xl border border-[#232734] bg-[#111217] p-8 text-center shadow-2xl">
              <Loader2 className="mx-auto h-7 w-7 animate-spin text-blue-500" />
              <h1
                id="admin-checking-modal-title"
                className="mt-4 font-display text-base font-semibold text-zinc-100"
              >
                Verifying Administrator Access
              </h1>
              <p className="mt-1.5 text-xs text-zinc-400">
                Checking Supabase Auth session and admin role...
              </p>
            </div>
          ) : !session || adminStatus === 'unauthenticated' ? (
            <div className="w-full max-w-md rounded-2xl border border-[#232734] bg-[#111217] p-7 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h1
                      id="admin-login-modal-title"
                      className="font-display text-xl font-bold text-zinc-100"
                    >
                      Admin Sign In
                    </h1>
                    <p className="text-xs text-zinc-400">One Music Store Control Panel</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={leaveAdminRoute}
                  aria-label="Close sign in and return to store"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232734] text-zinc-400 hover:border-blue-500/40 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {resetMode ? (
                <form onSubmit={handleSendPasswordReset} className="mt-6 space-y-4">
                  <div>
                    <label htmlFor="reset-email" className="block text-xs font-medium text-zinc-300">
                      Supabase Admin Email
                    </label>
                    <input
                      id="reset-email"
                      type="email"
                      required
                      autoFocus
                      autoComplete="username"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="djspencerug@gmail.com"
                      className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  {loginError && (
                    <p role="alert" className="text-xs text-rose-400">
                      {loginError}
                    </p>
                  )}

                  {resetMessage && (
                    <p role="status" className="text-xs text-emerald-400">
                      {resetMessage}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={sendingReset}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
                  >
                    {sendingReset ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    <span>Send Supabase Password Reset</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setResetMode(false);
                      setLoginError(null);
                      setResetMessage(null);
                    }}
                    className="w-full text-center text-xs font-medium text-zinc-400 hover:text-zinc-200 cursor-pointer"
                  >
                    Back to password sign in
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="mt-6 space-y-4">
                  <div>
                    <label htmlFor="admin-email" className="block text-xs font-medium text-zinc-300">
                      Admin Email
                    </label>
                    <input
                      id="admin-email"
                      type="email"
                      required
                      autoFocus
                      autoComplete="username"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="Enter authorized admin email"
                      className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="admin-pass" className="block text-xs font-medium text-zinc-300">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setResetMode(true);
                          setLoginError(null);
                          setResetMessage(null);
                        }}
                        className="text-xs font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <input
                      id="admin-pass"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  {loginError && (
                    <p role="alert" className="text-xs text-rose-400">
                      {loginError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loggingIn}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
                  >
                    {loggingIn ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    <span>Sign In with Supabase Auth</span>
                  </button>
                </form>
              )}

              <div className="mt-5 flex items-center justify-between gap-2 border-t border-[#1D202C] pt-4 text-xs text-zinc-500">
                <span>Linked to Supabase ({SUPABASE_PROJECT_REF})</span>
                <button
                  type="button"
                  onClick={leaveAdminRoute}
                  className="font-medium text-zinc-400 hover:text-zinc-200 cursor-pointer"
                >
                  Back to Store
                </button>
              </div>
            </div>
          ) : (
            <div className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-[#111217] p-7 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
                    <ShieldAlert className="h-5 w-5" />
                  </div>
                  <div>
                    <h1
                      id="admin-denied-modal-title"
                      className="font-display text-xl font-bold text-zinc-100"
                    >
                      Access Denied
                    </h1>
                    <p className="text-xs text-zinc-400">Administrator Role Required</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={leaveAdminRoute}
                  aria-label="Close and return to store"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232734] text-zinc-400 hover:border-blue-500/40 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="mt-5 text-sm leading-relaxed text-zinc-300">
                {adminError ||
                  'This signed-in account does not have administrator permissions for One Music Store.'}
              </p>
              <p className="mt-2 text-xs text-zinc-500">
                Signed in as: <span className="text-zinc-300">{session.user.email}</span> · Project{' '}
                <span className="font-mono-tabular text-zinc-400">{SUPABASE_PROJECT_REF}</span>
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => refreshStore()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry Verification</span>
                </button>
                <button
                  type="button"
                  onClick={signOutAdmin}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
                <button
                  type="button"
                  onClick={leaveAdminRoute}
                  className="inline-flex min-h-[40px] items-center rounded-lg border border-[#2A2F3F] bg-[#171922] px-4 py-2 text-xs font-semibold text-zinc-200 hover:border-blue-500/50 cursor-pointer"
                >
                  Return to Store
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const renderProductTable = (list: Product[], categoryTab: AdminCategoryTab, title: string) => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-zinc-100">{title}</h2>
          <p className="text-xs text-zinc-400">
            {list.length} {list.length === 1 ? 'item' : 'items'} in this department
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalState({ open: true, categoryTab, product: null })}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
        >
          <Plus className="h-4 w-4" />
          <span>Add Product</span>
        </button>
      </div>

      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#2A2F3F] bg-[#111217] p-10 text-center text-sm text-zinc-400">
          No products in {title} yet. Click "Add Product" to create your first listing.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#232734] bg-[#111217]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#232734] bg-[#0D0E13] text-xs text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Price</th>
                <th className="px-4 py-3 font-medium">Visibility</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D202C]">
              {list.map((p) => {
                const parsed = parsePriceInfo(p.price, p.usd_price);
                const demoStatus = isMusicLibraryProduct(p)
                  ? parseYouTubeUrl(p.youtube_demo_url).status
                  : null;
                return (
                  <tr key={p.id} className="hover:bg-[#151720]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-zinc-100">{p.name}</div>
                      <div className="text-xs text-zinc-500 truncate max-w-md">
                        {p.audio_url ? 'Audio preview attached' : 'No preview'} ·{' '}
                        {p.download_path || p.drive ? 'Download linked' : 'No download file'}
                        {demoStatus !== null && (
                          <>
                            {' · '}
                            {demoStatus === 'valid' ? (
                              <span className="text-emerald-400">YouTube demo assigned</span>
                            ) : demoStatus === 'invalid' ? (
                              <span className="text-amber-400">Invalid YouTube demo</span>
                            ) : (
                              <span>No demo video</span>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-300">{p.category}</td>
                    <td className="px-4 py-3 font-mono-tabular text-xs font-semibold text-zinc-100">
                      {parsed.formatted}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className={p.published ? 'text-emerald-400' : 'text-zinc-500'}>
                        {p.published ? 'Published' : 'Hidden'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleTogglePublished(p)}
                          title={p.published ? 'Unpublish' : 'Publish'}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232734] text-zinc-300 hover:border-blue-500/50 hover:text-white"
                        >
                          {p.published ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setModalState({ open: true, categoryTab, product: p })
                          }
                          title="Edit product"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232734] text-zinc-300 hover:border-blue-500/50 hover:text-white"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          title="Delete this product"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232734] pb-5">
        <div>
          <p className="text-xs font-semibold text-blue-400">Administrator Dashboard</p>
          <h1 className="font-display text-2xl font-bold text-zinc-100">One Music Store</h1>
          <p className="text-xs text-zinc-400">Signed in as {session.user.email}</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              refreshStore();
              loadAdminOperations();
            }}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-[#232734] bg-[#111217] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-blue-500/50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Sync</span>
          </button>
          <button
            type="button"
            onClick={signOutAdmin}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-[#232734] bg-[#111217] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-rose-500/50 hover:text-rose-300"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Log out</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="mt-5 flex flex-wrap gap-2 border-b border-[#232734] pb-4">
        {[
          { id: 'overview', label: 'Overview', icon: Activity },
          { id: 'analytics', label: 'Analytics & Ranking', icon: BarChart3 },
          { id: 'drops', label: 'DJ Drops', icon: Mic2 },
          { id: 'library', label: 'Music Library', icon: Disc3 },
          { id: 'software', label: 'DJ Software', icon: Monitor },
          { id: 'bundles', label: 'Mega Bundle Manager', icon: Layers },
          { id: 'orders', label: 'Orders & Delivery', icon: ShoppingBag },
          { id: 'settings', label: 'Settings & Security', icon: Settings },
        ].map((tabItem) => {
          const Icon = tabItem.icon;
          const active = activeTab === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setActiveTab(tabItem.id as AdminTab)}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'border border-[#232734] bg-[#111217] text-zinc-300 hover:border-blue-500/40'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tabItem.label}</span>
            </button>
          );
        })}
      </div>

      {actionBanner && (
        <div
          role="status"
          className={`mt-5 flex items-center justify-between rounded-xl border p-3.5 text-xs ${
            actionBanner.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          <span>{actionBanner.text}</span>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="text-zinc-400 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="mt-6">
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {systemStatus && (
              <div className="grid gap-3 sm:grid-cols-3 text-xs">
                <div className="rounded-xl border border-[#232734] bg-[#111217] p-3.5">
                  <span className="text-zinc-400">Digital Delivery Mode</span>
                  <p className="mt-1 font-semibold text-emerald-400">
                    On-Site Download Unlock (Active)
                  </p>
                </div>
                <div className="rounded-xl border border-[#232734] bg-[#111217] p-3.5">
                  <span className="text-zinc-400">Server Order &amp; Signed Downloads</span>
                  <p
                    className={`mt-1 font-semibold ${
                      systemStatus.serviceRoleConfigured ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {systemStatus.serviceRoleConfigured
                      ? 'Configured'
                      : 'Server configuration required'}
                  </p>
                </div>
                <div className="rounded-xl border border-[#232734] bg-[#111217] p-3.5">
                  <span className="text-zinc-400">Webhook Verification Secret</span>
                  <p
                    className={`mt-1 font-semibold ${
                      systemStatus.jjumaWebhookSecretConfigured ? 'text-emerald-400' : 'text-zinc-300'
                    }`}
                  >
                    {systemStatus.jjumaWebhookSecretConfigured
                      ? 'Configured on server'
                      : 'Handled by Supabase Edge Function'}
                  </p>
                </div>
              </div>
            )}

            {/* Metric Grid */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {[
                { label: 'Total Products', value: metrics.totalProducts },
                { label: 'Published', value: metrics.publishedCount },
                { label: 'Pending Orders', value: metrics.pendingCount },
                { label: 'Paid Orders', value: metrics.paidCount },
                { label: 'Failed / Cancelled', value: metrics.failedCount },
              ].map((m) => (
                <div
                  key={m.label}
                  className="rounded-xl border border-[#232734] bg-[#111217] p-4"
                >
                  <p className="text-xs text-zinc-400">{m.label}</p>
                  <p className="mt-2 font-mono-tabular text-2xl font-bold text-zinc-100">
                    {m.value}
                  </p>
                </div>
              ))}
            </div>

            {/* Webhook & DNS Root Cause Diagnostics */}
            <div className="rounded-xl border border-[#232734] bg-[#111217] p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-zinc-100">
                    JJuma Webhook &amp; DNS Diagnostics
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    Verified Supabase Project Ref:{' '}
                    <code className="font-mono text-blue-400">{SUPABASE_PROJECT_REF}</code>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={runDiagnostics}
                  disabled={diagLoading}
                  className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                >
                  {diagLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  <span>Run Live Endpoint Check</span>
                </button>
              </div>

              <div
                className={`mt-4 rounded-lg border p-4 text-xs leading-relaxed ${
                  diagnostics?.webhookReachable
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                }`}
              >
                <div className="flex items-start gap-2">
                  {diagnostics?.webhookReachable ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {diagnostics?.webhookReachable
                        ? 'Live JJuma Webhook Endpoint Verified'
                        : 'JJuma Webhook Destination Setup'}
                    </p>
                    <p className="mt-1 text-zinc-300">
                      Ensure your JJuma Pay Dashboard webhook points to the exact project ref{' '}
                      <code>{SUPABASE_PROJECT_REF}</code> (without any extra <code>k</code>) and
                      ends with <code>/jjuma-webhook</code>:
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <code className="rounded bg-[#0B0C10] px-2.5 py-1.5 font-mono text-[11px] text-blue-300 break-all border border-[#232734]">
                        https://{SUPABASE_PROJECT_REF}.supabase.co/functions/v1/jjuma-webhook
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          const endpoint = `https://${SUPABASE_PROJECT_REF}.supabase.co/functions/v1/jjuma-webhook`;
                          void navigator.clipboard?.writeText(endpoint);
                          setCopiedWebhookUrl(true);
                          window.setTimeout(() => setCopiedWebhookUrl(false), 2000);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3 py-1.5 text-[11px] font-semibold text-zinc-100 hover:border-blue-500/50 cursor-pointer"
                      >
                        {copiedWebhookUrl ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy Full URL</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {diagnostics && (
                <div className="mt-4 grid gap-3 sm:grid-cols-3 text-xs">
                  <div className="rounded-lg border border-[#232734] bg-[#0B0C10] p-3">
                    <span className="text-zinc-400">Public DNS Resolution</span>
                    <p className="mt-1 font-semibold text-zinc-100">
                      {diagnostics.dnsResolved
                        ? `Resolved (${diagnostics.resolvedIps.join(', ')})`
                        : 'Failed'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#232734] bg-[#0B0C10] p-3">
                    <span className="text-zinc-400">jjuma-webhook Reachability</span>
                    <p className="mt-1 font-semibold text-zinc-100">
                      {diagnostics.webhookReachable
                        ? `Reachable (HTTP ${diagnostics.webhookStatus})`
                        : 'Unreachable'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#232734] bg-[#0B0C10] p-3">
                    <span className="text-zinc-400">bright-service Checkout</span>
                    <p className="mt-1 font-semibold text-zinc-100">
                      {diagnostics.brightServiceReachable
                        ? `Reachable (HTTP ${diagnostics.brightServiceStatus})`
                        : 'Unreachable'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Recent Orders & Webhook Events */}
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-[#232734] bg-[#111217] p-5">
                <h3 className="font-display text-base font-semibold text-zinc-100">
                  Recent Orders
                </h3>
                {ordersLoading ? (
                  <p className="mt-4 text-xs text-zinc-400">Loading orders...</p>
                ) : orders.length === 0 ? (
                  <p className="mt-4 text-xs text-zinc-500">No payment orders recorded yet.</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {orders.slice(0, 6).map((o) => (
                      <div
                        key={o.id}
                        className="flex items-center justify-between rounded-lg border border-[#1D202C] bg-[#0C0D12] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-zinc-100">
                            {o.product_name || o.order_reference || o.id}
                          </p>
                          <p className="truncate text-zinc-500">{o.customer_email || 'No email'}</p>
                        </div>
                        <span
                          className={`font-mono-tabular font-semibold uppercase ${
                            o.status === 'paid'
                              ? 'text-emerald-400'
                              : o.status === 'pending'
                                ? 'text-amber-400'
                                : 'text-rose-400'
                          }`}
                        >
                          {o.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#232734] bg-[#111217] p-5">
                <h3 className="font-display text-base font-semibold text-zinc-100">
                  Recent Payment &amp; Webhook Events
                </h3>
                {events.length === 0 ? (
                  <p className="mt-4 text-xs text-zinc-500">
                    No webhook audit events logged yet. Run the SQL migration to enable{' '}
                    <code>payment_events</code> audit logging.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {events.slice(0, 6).map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg border border-[#1D202C] bg-[#0C0D12] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-zinc-200">{ev.event_type}</span>
                          <span className="text-zinc-400">{ev.processing_status}</span>
                        </div>
                        {ev.diagnostic_info && (
                          <p className="mt-1 truncate text-zinc-500">{ev.diagnostic_info}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'analytics' && (
          <AnalyticsDashboard accessToken={session.access_token} />
        )}

        {activeTab === 'drops' &&
          renderProductTable(dropsList, 'drops', 'DJ Drops & Voiceovers')}
        {activeTab === 'library' &&
          renderProductTable(libraryList, 'library', 'Music Library')}
        {activeTab === 'software' &&
          renderProductTable(softwareList, 'software', 'DJ Software')}
        {activeTab === 'bundles' && (
          <MegaBundleManager
            accessToken={session.access_token}
            onStorefrontRefresh={refreshStore}
            onNotify={setActionBanner}
          />
        )}

        {activeTab === 'orders' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-zinc-100">
                Orders &amp; Automated Delivery
              </h2>
              <button
                type="button"
                onClick={loadAdminOperations}
                className="rounded-lg border border-[#232734] bg-[#111217] px-3 py-1.5 text-xs font-medium text-zinc-200"
              >
                Refresh Orders
              </button>
            </div>

            {orders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#2A2F3F] bg-[#111217] p-10 text-center text-sm text-zinc-400">
                No orders found yet.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#232734] bg-[#111217]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#232734] bg-[#0D0E13] text-zinc-400">
                    <tr>
                      <th className="px-4 py-3">Order Ref</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Product</th>
                      <th className="px-4 py-3">Amount</th>
                      <th className="px-4 py-3">Payment</th>
                      <th className="px-4 py-3">Delivery</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D202C]">
                    {orders.map((order) => {
                      const gmailComposeUrl = buildGmailComposeUrl(order);
                      return (
                        <tr key={order.id}>
                          <td className="px-4 py-3 font-mono-tabular text-zinc-200">
                            {order.order_reference || order.id.slice(0, 8)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-zinc-100">{order.customer_name || 'Customer'}</div>
                            <div className="text-zinc-500">{order.customer_email}</div>
                          </td>
                          <td className="px-4 py-3 text-zinc-200">{order.product_name || '—'}</td>
                          <td className="px-4 py-3 font-mono-tabular text-zinc-200">
                            {order.currency || 'UGX'} {Number(order.amount || 0).toLocaleString('en-US')}
                          </td>
                          <td className="px-4 py-3 font-semibold uppercase">
                            <span
                              className={
                                order.status === 'paid'
                                  ? 'text-emerald-400'
                                  : order.status === 'pending'
                                    ? 'text-amber-400'
                                    : 'text-rose-400'
                              }
                            >
                              {order.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-zinc-400">
                            {order.delivery_status || 'pending'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              {order.customer_phone && (
                                <a
                                  href={buildWhatsAppUrl(
                                    order.customer_phone,
                                    `Hello ${order.customer_name || 'DJ'}, this is One Music Store confirming your order ${order.order_reference || order.id.slice(0, 8)} for "${order.product_name || 'Digital Pack'}" (${order.currency || 'UGX'} ${Number(order.amount || 0).toLocaleString('en-US')}) — Status: ${String(order.status || '').toUpperCase()}.`,
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 sm:px-3"
                                >
                                  <MessageCircle className="h-3 w-3 shrink-0" />
                                  <span>WhatsApp</span>
                                </a>
                              )}
                              {gmailComposeUrl ? (
                                <a
                                  href={gmailComposeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Open Gmail to email ${order.customer_email}`}
                                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-blue-500/40 bg-blue-500/15 px-2.5 py-1.5 text-xs font-medium text-blue-300 hover:bg-blue-500/25 sm:px-3"
                                >
                                  <Mail className="h-3 w-3 shrink-0" />
                                  <span>Email</span>
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActionBanner({
                                      type: 'error',
                                      text: `No valid customer email address is recorded on order ${order.order_reference || order.id.slice(0, 8)}.`,
                                    })
                                  }
                                  title="No customer email recorded on this order"
                                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-blue-500/25 bg-blue-500/5 px-2.5 py-1.5 text-xs font-medium text-blue-300/60 hover:bg-blue-500/10 sm:px-3 cursor-pointer"
                                >
                                  <Mail className="h-3 w-3 shrink-0" />
                                  <span>Email</span>
                                </button>
                              )}
                              {order.status === 'paid' && (
                                <button
                                  type="button"
                                  disabled={retryingOrderId === order.id}
                                  onClick={() => handleRetryDelivery(order)}
                                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#2A2F3F] bg-[#171922] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-blue-500/60 sm:px-3 cursor-pointer"
                                >
                                  {retryingOrderId === order.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Send className="h-3 w-3" />
                                  )}
                                  <span>Get Download Link</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="grid gap-6 lg:grid-cols-2">
            <form
              onSubmit={handleSaveSettings}
              className="space-y-4 rounded-xl border border-[#232734] bg-[#111217] p-6"
            >
              <h2 className="font-display text-lg font-semibold text-zinc-100">
                Store Settings
              </h2>

              <div>
                <label htmlFor="set-wa" className="block text-xs font-medium text-zinc-300">
                  WhatsApp Support Number (with country code)
                </label>
                <input
                  id="set-wa"
                  type="tel"
                  value={whatsappInput}
                  onChange={(e) => setWhatsappInput(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100"
                />
              </div>

              <div>
                <label htmlFor="set-preview" className="block text-xs font-medium text-zinc-300">
                  Free Preview Folder URL (optional)
                </label>
                <input
                  id="set-preview"
                  type="url"
                  value={previewLinkInput}
                  onChange={(e) => setPreviewLinkInput(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/..."
                  className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100"
                />
                <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={previewEnabledInput}
                    onChange={(e) => setPreviewEnabledInput(e.target.checked)}
                    className="h-4 w-4 rounded border-zinc-600 bg-[#0B0C10] text-blue-600"
                  />
                  <span>Show Free Preview banner on storefront</span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300">
                  Primary Blue Accent
                </label>
                <div className="mt-2 flex gap-3">
                  {['#3b82f6', '#2563eb', '#0ea5e9', '#6366f1'].map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setAccentInput(hex)}
                      aria-label={`Select accent ${hex}`}
                      className={`h-8 w-8 rounded-full border-2 ${
                        accentInput === hex ? 'border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="set-sort-mode" className="block text-xs font-medium text-zinc-300">
                  Default Storefront Catalog Order
                </label>
                <select
                  id="set-sort-mode"
                  value={defaultSortModeInput}
                  onChange={(e) => setDefaultSortModeInput(e.target.value as StoreSortMode)}
                  className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100"
                >
                  <option value="most_popular">Most Popular (Automatic Download Clicks Ranking)</option>
                  <option value="manual">Featured / Manual Order</option>
                  <option value="newest">Newest Additions First</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                </select>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Most Popular automatically orders Music Library packs and Mega Bundles by accumulated download-click popularity while preserving all 0-click items cleanly.
                </p>
              </div>

              <div>
                <label htmlFor="set-notes" className="block text-xs font-medium text-zinc-300">
                  Private Admin Notes
                </label>
                <textarea
                  id="set-notes"
                  rows={3}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100"
                />
              </div>

              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-500"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Save Store Settings</span>
              </button>
            </form>

            <div className="space-y-6">
              <form
                onSubmit={handlePasswordChange}
                className="space-y-4 rounded-xl border border-[#232734] bg-[#111217] p-6"
              >
                <h2 className="font-display text-lg font-semibold text-zinc-100">
                  Change Admin Password
                </h2>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  className="w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  className="w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
                >
                  Update Password
                </button>
              </form>

              <div className="rounded-xl border border-[#232734] bg-[#111217] p-6 space-y-4">
                <h2 className="font-display text-lg font-semibold text-zinc-100">
                  Catalog Backup &amp; Bulk Tools
                </h2>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={exportCatalogJson}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#2A2F3F] bg-[#171922] px-4 py-2 text-xs font-semibold text-zinc-200 hover:border-blue-500/50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export Catalog JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setClearAllOpen(true)}
                    className="inline-flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear Entire Catalog</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Product Create / Edit Modal */}
      {modalState.open && (
        <ProductFormModal
          tab={modalState.categoryTab}
          existingProduct={modalState.product}
          nextSortOrder={products.length + 1}
          accessToken={session.access_token}
          onClose={() => setModalState((s) => ({ ...s, open: false }))}
          onSaved={async (warning) => {
            await refreshStore();
            setActionBanner({
              type: 'success',
              text: warning || 'Product saved and synced across the storefront.',
            });
          }}
        />
      )}

      {/* Single-Product Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#232734] bg-[#111217] p-6">
            <h3 className="font-display text-lg font-bold text-zinc-100">Delete Product?</h3>
            <p className="mt-2 text-sm text-zinc-400">
              This will permanently remove <strong className="text-white">{deleteTarget.name}</strong>{' '}
              without affecting other products.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-[#2A2F3F] px-4 py-2 text-sm text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteSingle}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500"
              >
                Delete Product
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Protected Clear All Confirmation Modal */}
      {clearAllOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-[#111217] p-6">
            <h3 className="font-display text-lg font-bold text-rose-300">
              Confirm Clear Entire Catalog
            </h3>
            <p className="mt-2 text-sm text-zinc-400">
              Type <strong className="text-white">DELETE ALL</strong> to confirm removing every
              product in the store.
            </p>
            <input
              type="text"
              value={clearConfirmText}
              onChange={(e) => setClearConfirmText(e.target.value)}
              placeholder="DELETE ALL"
              className="mt-4 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2 text-sm text-zinc-100"
            />
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setClearAllOpen(false);
                  setClearConfirmText('');
                }}
                className="rounded-lg border border-[#2A2F3F] px-4 py-2 text-sm text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearConfirmText !== 'DELETE ALL'}
                onClick={handleClearAllCatalog}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                Delete Everything
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
