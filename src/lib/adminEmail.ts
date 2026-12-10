import type { PaymentOrder } from '../types/store';

export const DEFAULT_ORDER_EMAIL_SUBJECT = 'One Music Store — Your Order Update';
export const MAX_EMAIL_SUBJECT_LENGTH = 200;
export const MAX_EMAIL_MESSAGE_LENGTH = 5000;

export interface EmailValidationResult {
  valid: boolean;
  recipient?: string;
  subject?: string;
  message?: string;
  error?: string;
}

export interface ResendSendParams {
  apiKey?: string | null;
  from?: string | null;
  replyTo?: string | null;
  to: string;
  subject: string;
  text: string;
  fetchImpl?: typeof fetch;
}

export interface ResendSendResult {
  ok: boolean;
  configured: boolean;
  statusCode: number;
  messageId?: string;
  error?: string;
}

const SIMPLE_EMAIL_RE = /^[^\s@<>()[\]\\,;:\s"]+@[^\s@<>()[\]\\,;:\s"]+\.[^\s@<>()[\]\\,;:\s"]{2,}$/;

export function normalizeCustomerEmail(raw?: string | null): string {
  return String(raw || '').trim().toLowerCase();
}

export function isValidCustomerEmail(raw?: string | null): boolean {
  const email = normalizeCustomerEmail(raw);
  if (!email || email.length > 254) return false;
  if (/[\r\n]/.test(email)) return false;
  return SIMPLE_EMAIL_RE.test(email);
}

export function formatOrderAmountDisplay(
  amount?: number | string | null,
  currency?: string | null,
): string {
  const cleanCurrency = String(currency || 'UGX').trim().toUpperCase() || 'UGX';
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num) || num < 0) return `${cleanCurrency} 0`;
  return `${cleanCurrency} ${Math.round(num).toLocaleString('en-US')}`;
}

export function formatOrderStatusDisplay(status?: string | null): string {
  const normalized = String(status || '').trim().toLowerCase();
  if (normalized === 'paid') return 'PAID';
  if (normalized === 'pending') return 'PENDING';
  if (normalized === 'failed') return 'FAILED';
  if (normalized === 'cancelled') return 'CANCELLED';
  return normalized ? normalized.toUpperCase() : 'UNKNOWN';
}

export function buildDefaultOrderEmailSubject(_order?: Partial<PaymentOrder> | null): string {
  return DEFAULT_ORDER_EMAIL_SUBJECT;
}

export function buildDefaultOrderEmailMessage(order: Partial<PaymentOrder>): string {
  const customerName = String(order.customer_name || '').trim() || 'Customer';
  const orderRef =
    String(order.order_reference || '').trim() ||
    (order.id ? String(order.id).slice(0, 8) : 'N/A');
  const productName = String(order.product_name || '').trim() || 'Digital Music Pack';
  const amountDisplay = formatOrderAmountDisplay(order.amount, order.currency);
  const statusDisplay = formatOrderStatusDisplay(order.status);

  return [
    `Hello ${customerName},`,
    '',
    'Thank you for choosing One Music Store.',
    '',
    `We are contacting you regarding your order ${orderRef} for ${productName}.`,
    '',
    `Order amount: ${amountDisplay}`,
    '',
    `Payment status: ${statusDisplay}`,
    '',
    'Thank you for your order. Please reply to this email if you need any assistance.',
    '',
    'Best regards,',
    '',
    'One Music Store Support',
    '',
    'https://onespencer.com.de',
  ].join('\n');
}

export function buildGmailComposeUrl(
  order: Partial<PaymentOrder>,
  overrides?: { subject?: string; body?: string },
): string {
  const recipient = normalizeCustomerEmail(order.customer_email);
  if (!isValidCustomerEmail(recipient)) return '';

  const subject = String(overrides?.subject || buildDefaultOrderEmailSubject(order)).trim();
  const body = String(overrides?.body || buildDefaultOrderEmailMessage(order)).trim();

  const params = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: recipient,
    su: subject,
    body,
  });

  return `https://mail.google.com/mail/?${params.toString()}`;
}

export function validateOrderEmailPayload(input: {
  recipient?: string | null;
  subject?: unknown;
  message?: unknown;
}): EmailValidationResult {
  const recipient = normalizeCustomerEmail(input.recipient);
  if (!isValidCustomerEmail(recipient)) {
    return {
      valid: false,
      error: 'A valid customer email address is required on this order before sending.',
    };
  }

  const rawSubject = typeof input.subject === 'string' ? input.subject : '';
  const subject = rawSubject.replace(/\s*[\r\n]+\s*/g, ' ').trim();
  if (!subject) {
    return {
      valid: false,
      error: 'Email subject is required.',
    };
  }
  if (subject.length > MAX_EMAIL_SUBJECT_LENGTH) {
    return {
      valid: false,
      error: `Email subject must be ${MAX_EMAIL_SUBJECT_LENGTH} characters or fewer.`,
    };
  }

  const rawMessage = typeof input.message === 'string' ? input.message : '';
  const message = rawMessage.replace(/\r\n/g, '\n').trim();
  if (!message) {
    return {
      valid: false,
      error: 'Email message body cannot be empty.',
    };
  }
  if (message.length > MAX_EMAIL_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: `Email message must be ${MAX_EMAIL_MESSAGE_LENGTH} characters or fewer.`,
    };
  }

  return {
    valid: true,
    recipient,
    subject,
    message,
  };
}

export function isValidSenderAddress(raw?: string | null): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed || /[\r\n]/.test(trimmed)) return false;
  if (trimmed.startsWith('MY_')) return false;
  const angleMatch = trimmed.match(/^[^<>]+<\s*([^<>]+)\s*>$/);
  const emailPart = angleMatch ? angleMatch[1] : trimmed;
  return isValidCustomerEmail(emailPart);
}

export async function sendEmailViaResend(params: ResendSendParams): Promise<ResendSendResult> {
  const apiKey = String(params.apiKey || '').trim();
  const from = String(params.from || '').trim();
  const replyTo = String(params.replyTo || '').trim();

  if (!apiKey || apiKey.startsWith('MY_')) {
    return {
      ok: false,
      configured: false,
      statusCode: 503,
      error:
        'Email service is not configured. Add RESEND_API_KEY and a verified EMAIL_FROM sender address to your backend / Cloudflare Worker environment secrets.',
    };
  }

  if (!isValidSenderAddress(from)) {
    return {
      ok: false,
      configured: false,
      statusCode: 503,
      error:
        'Sender email address (EMAIL_FROM) is missing or invalid. Configure a verified Resend sender such as "One Music Store <orders@onespencer.com.de>".',
    };
  }

  const validation = validateOrderEmailPayload({
    recipient: params.to,
    subject: params.subject,
    message: params.text,
  });
  if (!validation.valid || !validation.recipient || !validation.subject || !validation.message) {
    return {
      ok: false,
      configured: true,
      statusCode: 400,
      error: validation.error || 'Invalid email payload.',
    };
  }

  const payload: Record<string, unknown> = {
    from,
    to: [validation.recipient],
    subject: validation.subject,
    text: validation.message,
  };
  if (replyTo && isValidCustomerEmail(replyTo)) {
    payload.reply_to = replyTo;
  }

  const doFetch = params.fetchImpl || fetch;
  try {
    const response = await doFetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const body = (await response.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      error?: string | { message?: string };
      name?: string;
    };

    if (!response.ok || !body.id) {
      const providerErr =
        body.message ||
        (typeof body.error === 'string' ? body.error : body.error?.message) ||
        `Email provider rejected the request (HTTP ${response.status}).`;
      return {
        ok: false,
        configured: true,
        statusCode: response.status >= 400 && response.status < 500 ? 502 : 502,
        error: providerErr,
      };
    }

    return {
      ok: true,
      configured: true,
      statusCode: 200,
      messageId: String(body.id),
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      statusCode: 502,
      error:
        err instanceof Error
          ? `Unable to reach email service: ${err.message}`
          : 'Unable to reach email service.',
    };
  }
}

export function buildEmailAuditDiagnosticInfo(input: {
  orderReference: string;
  recipient: string;
  subject: string;
  status: 'sent' | 'failed';
  providerMessageId?: string;
  error?: string;
}): string {
  return JSON.stringify({
    order_reference: input.orderReference,
    recipient: input.recipient,
    subject: input.subject.slice(0, MAX_EMAIL_SUBJECT_LENGTH),
    status: input.status,
    provider_message_id: input.providerMessageId || null,
    error: input.error ? String(input.error).slice(0, 300) : null,
    timestamp: new Date().toISOString(),
  });
}
