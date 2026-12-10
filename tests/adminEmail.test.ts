import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ORDER_EMAIL_SUBJECT,
  buildDefaultOrderEmailMessage,
  buildDefaultOrderEmailSubject,
  buildEmailAuditDiagnosticInfo,
  buildGmailComposeUrl,
  isValidCustomerEmail,
  isValidSenderAddress,
  sendEmailViaResend,
  validateOrderEmailPayload,
} from '../src/lib/adminEmail.ts';
import { isMissingMegaBundleTableError } from '../src/lib/megaBundles.ts';

test('default email subject matches One Music Store specification', () => {
  assert.equal(buildDefaultOrderEmailSubject(), DEFAULT_ORDER_EMAIL_SUBJECT);
  assert.equal(
    buildDefaultOrderEmailSubject({ order_reference: 'OMS-9981' }),
    'One Music Store — Your Order Update',
  );
});

test('default email message populates paid order details accurately', () => {
  const body = buildDefaultOrderEmailMessage({
    id: '12345678-aaaa-bbbb-cccc-111122223333',
    order_reference: 'OMS-2026-001',
    customer_name: 'DJ Brian',
    customer_email: 'djbrian@example.com',
    product_name: 'Afrobeats Mega Bundle',
    amount: 75000,
    currency: 'UGX',
    status: 'paid',
  });

  assert.match(body, /Hello DJ Brian,/);
  assert.match(body, /order OMS-2026-001 for Afrobeats Mega Bundle\./);
  assert.match(body, /Order amount: UGX 75,000/);
  assert.match(body, /Payment status: PAID/);
  assert.match(body, /https:\/\/onespencer\.com\.de/);
});

test('default email message does not claim purchase is paid when order is pending or failed', () => {
  const pendingBody = buildDefaultOrderEmailMessage({
    id: 'abcdef12-0000-0000-0000-000000000000',
    customer_name: '',
    product_name: 'DJ Drops Pack',
    amount: 45000,
    currency: 'UGX',
    status: 'pending',
  });
  assert.match(pendingBody, /Hello Customer,/);
  assert.match(pendingBody, /order abcdef12 for DJ Drops Pack\./);
  assert.match(pendingBody, /Payment status: PENDING/);
  assert.doesNotMatch(pendingBody, /Payment status: PAID/);

  const failedBody = buildDefaultOrderEmailMessage({
    id: 'abcdef12-0000-0000-0000-000000000000',
    order_reference: 'OMS-FAIL-2',
    product_name: 'Club Pack',
    amount: 20,
    currency: 'USD',
    status: 'failed',
  });
  assert.match(failedBody, /Order amount: USD 20/);
  assert.match(failedBody, /Payment status: FAILED/);
});

test('email validation rejects missing, invalid, or injected recipients/subjects', () => {
  assert.equal(isValidCustomerEmail('buyer@example.com'), true);
  assert.equal(isValidCustomerEmail(''), false);
  assert.equal(isValidCustomerEmail('not-an-email'), false);
  assert.equal(isValidCustomerEmail('buyer@example.com\r\nBcc:evil@x.com'), false);

  const missingEmail = validateOrderEmailPayload({
    recipient: '',
    subject: 'Update',
    message: 'Hello',
  });
  assert.equal(missingEmail.valid, false);

  const emptySubject = validateOrderEmailPayload({
    recipient: 'buyer@example.com',
    subject: '   ',
    message: 'Hello',
  });
  assert.equal(emptySubject.valid, false);

  const emptyBody = validateOrderEmailPayload({
    recipient: 'buyer@example.com',
    subject: 'One Music Store',
    message: '\n  ',
  });
  assert.equal(emptyBody.valid, false);

  const valid = validateOrderEmailPayload({
    recipient: '  BUYER@Example.com ',
    subject: 'One Music Store\r\n — Update',
    message: 'Hello\r\nThank you!',
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.recipient, 'buyer@example.com');
  assert.equal(valid.subject, 'One Music Store — Update');
  assert.equal(valid.message, 'Hello\nThank you!');
});

test('sender address validation accepts Name <email> and plain email', () => {
  assert.equal(isValidSenderAddress('One Music Store <orders@onespencer.com.de>'), true);
  assert.equal(isValidSenderAddress('orders@onespencer.com.de'), true);
  assert.equal(isValidSenderAddress(''), false);
  assert.equal(isValidSenderAddress('MY_SENDER'), false);
});

test('sendEmailViaResend returns 503 setup error when RESEND_API_KEY or EMAIL_FROM missing', async () => {
  const noKey = await sendEmailViaResend({
    apiKey: '',
    from: 'One Music Store <orders@onespencer.com.de>',
    to: 'buyer@example.com',
    subject: 'Subject',
    text: 'Body',
  });
  assert.equal(noKey.ok, false);
  assert.equal(noKey.configured, false);
  assert.equal(noKey.statusCode, 503);

  const noFrom = await sendEmailViaResend({
    apiKey: 're_test_123',
    from: '',
    to: 'buyer@example.com',
    subject: 'Subject',
    text: 'Body',
  });
  assert.equal(noFrom.ok, false);
  assert.equal(noFrom.configured, false);
  assert.equal(noFrom.statusCode, 503);
});

test('sendEmailViaResend sends email via Resend API and handles failures honestly', async () => {
  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody: Record<string, unknown> = {};

  const okRes = await sendEmailViaResend({
    apiKey: 're_live_mock',
    from: 'One Music Store <orders@onespencer.com.de>',
    replyTo: 'djspencerug@gmail.com',
    to: 'buyer@example.com',
    subject: DEFAULT_ORDER_EMAIL_SUBJECT,
    text: 'Order update message',
    fetchImpl: async (url, init) => {
      capturedUrl = String(url);
      capturedAuth = String((init?.headers as Record<string, string>)?.Authorization || '');
      capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: 're_msg_999' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  assert.equal(capturedUrl, 'https://api.resend.com/emails');
  assert.equal(capturedAuth, 'Bearer re_live_mock');
  assert.deepEqual(capturedBody.to, ['buyer@example.com']);
  assert.equal(capturedBody.reply_to, 'djspencerug@gmail.com');
  assert.equal(okRes.ok, true);
  assert.equal(okRes.messageId, 're_msg_999');

  const failRes = await sendEmailViaResend({
    apiKey: 're_live_mock',
    from: 'One Music Store <orders@onespencer.com.de>',
    to: 'buyer@example.com',
    subject: DEFAULT_ORDER_EMAIL_SUBJECT,
    text: 'Order update message',
    fetchImpl: async () =>
      new Response(JSON.stringify({ message: 'Domain onespencer.com.de is not verified.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      }),
  });

  assert.equal(failRes.ok, false);
  assert.equal(failRes.configured, true);
  assert.equal(failRes.statusCode, 502);
  assert.match(failRes.error || '', /not verified/);
});

test('audit diagnostic metadata records metadata without full email body', () => {
  const jsonStr = buildEmailAuditDiagnosticInfo({
    orderReference: 'OMS-2026-009',
    recipient: 'buyer@example.com',
    subject: DEFAULT_ORDER_EMAIL_SUBJECT,
    status: 'sent',
    providerMessageId: 're_msg_1',
  });
  const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
  assert.equal(parsed.order_reference, 'OMS-2026-009');
  assert.equal(parsed.recipient, 'buyer@example.com');
  assert.equal(parsed.status, 'sent');
  assert.equal(parsed.provider_message_id, 're_msg_1');
  assert.equal('message' in parsed, false);
});

test('isMissingMegaBundleTableError ignores RLS and NOT NULL errors', () => {
  assert.equal(
    isMissingMegaBundleTableError({
      code: '42501',
      message: 'new row violates row-level security policy for table "mega_bundles"',
    }),
    false,
  );
  assert.equal(
    isMissingMegaBundleTableError({
      code: '23502',
      message: 'null value in column "title" of relation "mega_bundles" violates not-null constraint',
    }),
    false,
  );
  assert.equal(
    isMissingMegaBundleTableError({
      code: 'PGRST205',
      message: "Could not find the table 'public.mega_bundles' in the schema cache",
    }),
    true,
  );
});

test('buildGmailComposeUrl builds precomposed Gmail link and rejects invalid emails', () => {
  assert.equal(buildGmailComposeUrl({ customer_email: '' }), '');
  assert.equal(buildGmailComposeUrl({ customer_email: 'not-an-email' }), '');

  const urlStr = buildGmailComposeUrl({
    id: '12345678-aaaa-bbbb-cccc-111122223333',
    order_reference: 'OMS-4455',
    customer_name: 'DJ Kato',
    customer_email: 'DJKato@Gmail.com',
    product_name: 'Uganda Club Hits Pack',
    amount: 50000,
    currency: 'UGX',
    status: 'paid',
  });

  const parsed = new URL(urlStr);
  assert.equal(parsed.origin, 'https://mail.google.com');
  assert.equal(parsed.pathname, '/mail/');
  assert.equal(parsed.searchParams.get('view'), 'cm');
  assert.equal(parsed.searchParams.get('fs'), '1');
  assert.equal(parsed.searchParams.get('to'), 'djkato@gmail.com');
  assert.equal(parsed.searchParams.get('su'), 'One Music Store — Your Order Update');
  const body = parsed.searchParams.get('body') || '';
  assert.match(body, /Hello DJ Kato,/);
  assert.match(body, /OMS-4455/);
  assert.match(body, /Uganda Club Hits Pack/);
  assert.match(body, /UGX 50,000/);
  assert.match(body, /Payment status: PAID/);
});

