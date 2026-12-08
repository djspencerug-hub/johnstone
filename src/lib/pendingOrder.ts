export interface SavedCheckoutOrder {
  order_reference: string;
  email: string;
  customer_name?: string;
  customer_phone?: string;
  product_id: string;
  bundle_id?: string;
  item_type?: 'product' | 'mega_bundle';
  product_name: string;
  payment_url: string;
  amount_formatted?: string;
  status?: string;
  created_at: number;
  opened_gateway_at?: number;
  auto_downloaded_at?: number;
}

const STORAGE_KEY = 'oms_pending_checkout_v1';
const ORDER_TTL_MS = 48 * 60 * 60 * 1000;

export function savePendingOrder(order: SavedCheckoutOrder): void {
  if (typeof window === 'undefined') return;
  try {
    if (!order.order_reference || !order.email) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(order));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function loadPendingOrder(): SavedCheckoutOrder | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedCheckoutOrder>;
    if (
      !parsed ||
      typeof parsed.order_reference !== 'string' ||
      !parsed.order_reference.trim() ||
      typeof parsed.email !== 'string' ||
      !parsed.email.trim() ||
      typeof parsed.created_at !== 'number'
    ) {
      return null;
    }
    if (Date.now() - parsed.created_at > ORDER_TTL_MS) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return {
      order_reference: parsed.order_reference.trim(),
      email: parsed.email.trim(),
      customer_name: typeof parsed.customer_name === 'string' ? parsed.customer_name.trim() : undefined,
      customer_phone:
        typeof parsed.customer_phone === 'string' ? parsed.customer_phone.trim() : undefined,
      product_id: typeof parsed.product_id === 'string' ? parsed.product_id : '',
      bundle_id: typeof parsed.bundle_id === 'string' ? parsed.bundle_id : undefined,
      item_type: parsed.item_type === 'mega_bundle' ? 'mega_bundle' : 'product',
      product_name: typeof parsed.product_name === 'string' ? parsed.product_name : 'Digital Pack',
      payment_url: typeof parsed.payment_url === 'string' ? parsed.payment_url : '',
      amount_formatted:
        typeof parsed.amount_formatted === 'string' ? parsed.amount_formatted : undefined,
      status: typeof parsed.status === 'string' ? parsed.status : 'pending',
      created_at: parsed.created_at,
      opened_gateway_at:
        typeof parsed.opened_gateway_at === 'number' ? parsed.opened_gateway_at : undefined,
      auto_downloaded_at:
        typeof parsed.auto_downloaded_at === 'number' ? parsed.auto_downloaded_at : undefined,
    };
  } catch {
    return null;
  }
}

export function updatePendingOrder(patch: Partial<SavedCheckoutOrder>): void {
  const existing = loadPendingOrder();
  if (!existing) return;
  savePendingOrder({
    ...existing,
    ...patch,
  });
}

export function updatePendingOrderStatus(orderRef: string, status: string): void {
  const existing = loadPendingOrder();
  if (!existing) return;
  if (existing.order_reference.toLowerCase() !== orderRef.trim().toLowerCase()) return;
  savePendingOrder({
    ...existing,
    status,
  });
}

export function clearPendingOrder(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
