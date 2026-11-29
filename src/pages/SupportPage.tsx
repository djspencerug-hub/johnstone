import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  Search,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { buildWhatsAppUrl, DEFAULT_SUPPORT_EMAIL } from '../lib/supabase';

interface LookupResponse {
  found: boolean;
  order?: {
    order_reference: string;
    product_name: string;
    amount: number;
    currency: string;
    status: string;
    download_locked?: boolean;
    delivery_status?: string;
    download_url?: string | null;
    delivery_instructions?: string | null;
    created_at: string;
  };
  error?: string;
}

export function SupportPage() {
  const { settings } = useStore();
  const [orderRef, setOrderRef] = useState(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('ref') || '';
    }
    return '';
  });
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<LookupResponse | null>(null);

  const whatsappUrl = buildWhatsAppUrl(
    settings.whatsapp,
    'Hello One Music Store Support, I need assistance with my order.',
  );

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    setLookupResult(null);

    if (!orderRef.trim() || !email.trim()) {
      setLookupError('Please enter both your Order Reference and Checkout Email.');
      return;
    }

    setLoading(true);
    try {
      const params = new URLSearchParams({
        ref: orderRef.trim(),
        email: email.trim(),
      });
      const res = await fetch(`/api/orders/lookup?${params.toString()}`);
      const data = (await res.json()) as LookupResponse;
      if (!res.ok) {
        throw new Error(data.error || 'Could not look up this order.');
      }
      setLookupResult(data);
    } catch (err) {
      setLookupError(
        err instanceof Error ? err.message : 'Unable to check order status right now.',
      );
    } finally {
      setLoading(false);
    }
  };

  const order = lookupResult?.order;
  const isVerifiedPaid = Boolean(order && order.status === 'paid' && !order.download_locked && order.download_url);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-[#232734] pb-6">
        <p className="text-xs font-semibold tracking-wider text-blue-400 uppercase">
          Customer Support &amp; Order Access
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold text-zinc-100">
          Order Confirmation &amp; Support
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-400">
          Verify your payment status, unlock authorized downloads once payment settles, or reach the
          One Music Store team directly.
        </p>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        {/* Order Lookup & Download Verification */}
        <section className="rounded-xl border border-[#232734] bg-[#111217] p-6">
          <h2 className="font-display text-xl font-semibold text-zinc-100">
            Verify Order &amp; Download Access
          </h2>
          <p className="mt-1.5 text-sm text-zinc-400">
            Downloads stay locked while payment is pending, failed, or cancelled. Once the server
            verifies your payment, your Download button unlocks here immediately.
          </p>

          <form onSubmit={handleLookup} className="mt-5 space-y-4">
            <div>
              <label htmlFor="lookup-ref" className="block text-xs font-medium text-zinc-300">
                Order Reference or Transaction ID
              </label>
              <input
                id="lookup-ref"
                type="text"
                required
                value={orderRef}
                onChange={(e) => setOrderRef(e.target.value)}
                placeholder="e.g. OMS-..."
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="lookup-email" className="block text-xs font-medium text-zinc-300">
                Checkout Email Address
              </label>
              <input
                id="lookup-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="The email entered at checkout"
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              <span>Check Order Status</span>
            </button>
          </form>

          {lookupError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{lookupError}</span>
            </div>
          )}

          {lookupResult && !lookupResult.found && (
            <div className="mt-5 rounded-lg border border-[#2A2F3F] bg-[#0B0C10] p-4 text-xs text-zinc-400">
              No matching order was found for that reference and email combination. Double-check your
              reference or contact WhatsApp support with your payment receipt.
            </div>
          )}

          {lookupResult?.found && order && (
            <div className="mt-5 rounded-xl border border-[#2A2F3F] bg-[#0B0C10] p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tabular text-xs text-zinc-400">
                  {order.order_reference}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold uppercase ${
                    order.status === 'paid'
                      ? 'text-emerald-400'
                      : order.status === 'pending'
                        ? 'text-amber-400'
                        : 'text-rose-400'
                  }`}
                >
                  {order.status === 'paid' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : order.status === 'pending' ? (
                    <Clock className="h-3.5 w-3.5" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5" />
                  )}
                  {order.status}
                </span>
              </div>

              <div>
                <p className="font-display text-base font-semibold text-zinc-100">
                  {order.product_name}
                </p>
                <p className="font-mono-tabular text-xs text-zinc-400 mt-0.5">
                  {order.currency} {Number(order.amount || 0).toLocaleString('en-US')}
                </p>
              </div>

              {isVerifiedPaid && order.download_url ? (
                <div className="space-y-3 border-t border-[#1D202C] pt-3">
                  <a
                    href={order.download_url}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Files Now</span>
                  </a>

                  {order.delivery_instructions && (
                    <p className="text-xs text-zinc-300 whitespace-pre-wrap rounded-lg border border-[#1D202C] bg-[#111217] p-3">
                      {order.delivery_instructions}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5 border-t border-[#1D202C] pt-3">
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#232734] bg-[#171922] px-4 py-2 text-xs font-semibold text-zinc-500 cursor-not-allowed"
                  >
                    <Lock className="h-4 w-4" />
                    <span>
                      {order.status === 'pending'
                        ? 'Download Locked — Awaiting Payment Verification'
                        : `Download Locked — Payment ${order.status}`}
                    </span>
                  </button>
                  <p className="text-xs text-zinc-400">
                    {order.status === 'pending'
                      ? 'We have not yet received verified payment confirmation from JJuma Pay. Check again in a few moments after completing payment.'
                      : 'This payment was not completed. Downloads remain locked unless a verified successful payment is received.'}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Direct Support Channels */}
        <section className="space-y-6">
          <div className="rounded-xl border border-[#232734] bg-[#111217] p-6">
            <h2 className="font-display text-xl font-semibold text-zinc-100">Direct Contact</h2>
            <p className="mt-1.5 text-sm text-zinc-400">
              Having trouble with an expired payment link, missing download, or custom DJ drop
              request? Contact One Music Store directly.
            </p>

            <div className="mt-6 space-y-3">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[46px] items-center justify-between rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-500"
              >
                <span className="inline-flex items-center gap-2.5">
                  <MessageCircle className="h-4 w-4" />
                  <span>Message on WhatsApp</span>
                </span>
                <span className="font-mono-tabular text-xs text-blue-100">
                  +{settings.whatsapp}
                </span>
              </a>

              <a
                href={`mailto:${DEFAULT_SUPPORT_EMAIL}?subject=${encodeURIComponent('One Music Store Support Request')}`}
                className="flex min-h-[46px] items-center justify-between rounded-lg border border-[#2A2F3F] bg-[#171922] px-4 py-3 text-sm font-semibold text-zinc-100 hover:border-blue-500/60"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Mail className="h-4 w-4 text-blue-400" />
                  <span>Email Support</span>
                </span>
                <span className="text-xs text-zinc-400">{DEFAULT_SUPPORT_EMAIL}</span>
              </a>
            </div>
          </div>

          <div className="rounded-xl border border-[#232734] bg-[#111217] p-6">
            <h3 className="font-display text-base font-semibold text-zinc-100">
              Payment &amp; Delivery Guidelines
            </h3>
            <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-zinc-400">
              <li>
                · <strong className="text-zinc-200">Pending payments:</strong> Mobile money
                confirmations typically settle within 10–60 seconds.
              </li>
              <li>
                · <strong className="text-zinc-200">Secure downloads:</strong> Download buttons
                unlock automatically on your Order Confirmation page once payment is verified on our
                server.
              </li>
              <li>
                · <strong className="text-zinc-200">Time-limited access:</strong> Generated download
                links expire automatically for security; verify your order again anytime to request
                a fresh link.
              </li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
