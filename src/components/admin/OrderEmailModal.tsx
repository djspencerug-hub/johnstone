import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, Loader2, Mail, Send, X } from 'lucide-react';
import {
  buildDefaultOrderEmailMessage,
  buildDefaultOrderEmailSubject,
  formatOrderAmountDisplay,
  formatOrderStatusDisplay,
  isValidCustomerEmail,
  normalizeCustomerEmail,
  validateOrderEmailPayload,
} from '../../lib/adminEmail';
import type { PaymentOrder } from '../../types/store';

interface OrderEmailModalProps {
  order: PaymentOrder | null;
  accessToken: string;
  emailServiceConfigured?: boolean;
  onClose: () => void;
  onSent: (result: { recipient: string; orderReference: string; messageId?: string }) => void;
}

export function OrderEmailModal({
  order,
  accessToken,
  emailServiceConfigured,
  onClose,
  onSent,
}: OrderEmailModalProps) {
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!order) return;
    setSubject(buildDefaultOrderEmailSubject(order));
    setMessage(buildDefaultOrderEmailMessage(order));
    setError(null);
    setSending(false);
  }, [order]);

  useEffect(() => {
    if (!order) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [order, sending, onClose]);

  if (!order) return null;

  const recipientEmail = normalizeCustomerEmail(order.customer_email);
  const hasValidRecipient = isValidCustomerEmail(recipientEmail);
  const orderRef =
    String(order.order_reference || '').trim() ||
    (order.id ? String(order.id).slice(0, 8) : 'N/A');
  const customerName = String(order.customer_name || '').trim() || 'Customer';
  const productName = String(order.product_name || '').trim() || 'Digital Music Pack';
  const amountText = formatOrderAmountDisplay(order.amount, order.currency);
  const statusText = formatOrderStatusDisplay(order.status);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;

    const validation = validateOrderEmailPayload({
      recipient: recipientEmail,
      subject,
      message,
    });
    if (!validation.valid || !validation.recipient || !validation.subject || !validation.message) {
      setError(validation.error || 'Please check the email fields before sending.');
      return;
    }

    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.id)}/email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          recipient: validation.recipient,
          subject: validation.subject,
          message: validation.message,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        recipient?: string;
        orderReference?: string;
        messageId?: string;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Failed to send email (HTTP ${res.status}).`);
      }

      onSent({
        recipient: data.recipient || validation.recipient,
        orderReference: data.orderReference || orderRef,
        messageId: data.messageId,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send email.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-email-modal-title"
      onClick={(e) => {
        if (!sending && e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
    >
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#232734] bg-[#111217] p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-[#1D202C] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-500/15 text-blue-400">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <h3
                id="order-email-modal-title"
                className="font-display text-base font-bold text-zinc-100 sm:text-lg"
              >
                Email Customer
              </h3>
              <p className="text-xs text-zinc-400">
                Order <span className="font-mono-tabular text-zinc-200">{orderRef}</span> ·{' '}
                {customerName}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            aria-label="Close email dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232734] text-zinc-400 hover:border-blue-500/40 hover:text-zinc-100 disabled:opacity-50 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl border border-[#1E2230] bg-[#0B0C10] p-3 text-xs sm:grid-cols-3">
          <div>
            <div className="text-[11px] text-zinc-500">Product</div>
            <div className="mt-0.5 truncate font-medium text-zinc-200" title={productName}>
              {productName}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-zinc-500">Amount</div>
            <div className="mt-0.5 font-mono-tabular font-medium text-zinc-200">{amountText}</div>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <div className="text-[11px] text-zinc-500">Payment Status</div>
            <div
              className={`mt-0.5 font-semibold ${
                order.status === 'paid'
                  ? 'text-emerald-400'
                  : order.status === 'pending'
                    ? 'text-amber-400'
                    : 'text-rose-400'
              }`}
            >
              {statusText}
            </div>
          </div>
        </div>

        {emailServiceConfigured === false && (
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              Server email delivery is not configured yet. Set{' '}
              <code className="rounded bg-black/40 px-1 py-0.5 text-amber-100">RESEND_API_KEY</code>{' '}
              and a verified{' '}
              <code className="rounded bg-black/40 px-1 py-0.5 text-amber-100">EMAIL_FROM</code>{' '}
              secret on the backend before live emails can be sent.
            </div>
          </div>
        )}

        {!hasValidRecipient && (
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div>
              This order does not have a valid customer email address recorded in the database, so an
              email cannot be sent for this order.
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label htmlFor="order-email-to" className="block text-xs font-medium text-zinc-300">
              Customer Email (from order)
            </label>
            <input
              id="order-email-to"
              type="email"
              readOnly
              value={recipientEmail || 'No email address on file'}
              className={`mt-1.5 w-full rounded-lg border px-3.5 py-2 text-xs font-medium focus:outline-none ${
                hasValidRecipient
                  ? 'border-[#232734] bg-[#0B0C10] text-zinc-200'
                  : 'border-rose-500/35 bg-rose-950/20 text-rose-300'
              }`}
            />
          </div>

          <div>
            <label htmlFor="order-email-subject" className="block text-xs font-medium text-zinc-300">
              Subject
            </label>
            <input
              id="order-email-subject"
              type="text"
              required
              maxLength={200}
              disabled={sending || !hasValidRecipient}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="One Music Store — Your Order Update"
              className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="order-email-body" className="block text-xs font-medium text-zinc-300">
                Message
              </label>
              <button
                type="button"
                disabled={sending}
                onClick={() => setMessage(buildDefaultOrderEmailMessage(order))}
                className="text-[11px] font-medium text-blue-400 hover:text-blue-300 disabled:opacity-50 cursor-pointer"
              >
                Reset to template
              </button>
            </div>
            <textarea
              id="order-email-body"
              rows={10}
              required
              maxLength={5000}
              disabled={sending || !hasValidRecipient}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-xs leading-relaxed text-zinc-100 focus:border-blue-500 focus:outline-none disabled:opacity-60"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#1D202C] pt-4">
            <button
              type="button"
              disabled={sending}
              onClick={onClose}
              className="rounded-lg border border-[#2A2F3F] px-4 py-2 text-xs font-medium text-zinc-300 hover:border-zinc-500 disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sending || !hasValidRecipient || !subject.trim() || !message.trim()}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {sending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Sending...</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span>Send Email</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
