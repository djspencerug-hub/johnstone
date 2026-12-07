export type SectionSlug =
  | 'home'
  | 'dj-drops'
  | 'music-library'
  | 'dj-software'
  | 'checkout'
  | 'support'
  | 'order-status'
  | 'admin';

export type OrderStatus = 'pending' | 'paid' | 'failed' | 'cancelled';

export interface Product {
  id: string;
  name: string;
  slug?: string;
  category: string;
  price: string;
  usd_price?: string | null;
  currency?: 'UGX' | 'USD' | string;
  cover: string;
  description: string;
  drive?: string;
  order_link?: string | null;
  audio_url?: string | null;
  audio_path?: string | null;
  youtube_demo_url?: string | null;
  download_path?: string | null;
  delivery_instructions?: string | null;
  track_count?: number | null;
  ordering_enabled?: boolean;
  published: boolean;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface StoreSettings {
  whatsapp: string;
  accent: string;
  preview_link: string;
  preview_enabled: boolean;
  private_notes?: string;
  support_email?: string;
  price_pdf_url?: string;
}

export interface PaymentOrder {
  id: string;
  order_reference?: string | null;
  pack_id?: string | null;
  product_name?: string | null;
  customer_name?: string | null;
  customer_email?: string | null;
  customer_phone?: string | null;
  amount?: number | null;
  currency?: string | null;
  status: OrderStatus | string;
  jjuma_transaction_id?: string | null;
  delivery_status?: 'pending' | 'sent' | 'failed' | 'skipped_no_smtp' | 'not_applicable' | string;
  delivery_error?: string | null;
  download_url?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface PaymentEvent {
  id: string;
  delivery_id?: string | null;
  order_id?: string | null;
  jjuma_transaction_id?: string | null;
  event_type: string;
  processing_status: string;
  diagnostic_info?: string | null;
  created_at: string;
}

export interface SystemStatus {
  deliveryMode: 'on_site_download';
  serviceRoleConfigured: boolean;
  jjumaWebhookSecretConfigured: boolean;
  supabaseUrlConfigured: boolean;
}

export interface AudioTrack {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  cover?: string;
}

export interface CheckoutPayload {
  packId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  paymentMethod?: string;
  countryCode?: string;
}

export interface CheckoutResult {
  success: boolean;
  mode?: 'jjuma_session' | 'payment_link';
  payment_url?: string;
  order_reference?: string;
  status?: OrderStatus;
  message?: string;
  error?: string;
}
