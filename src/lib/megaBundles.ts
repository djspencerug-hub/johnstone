import type { DeliveryLinkItem, MegaBundle, MegaBundleLink, MegaBundlePublic } from '../types/store';

const ALLOWED_DRIVE_HOSTS = new Set([
  'drive.google.com',
  'docs.google.com',
  'drive.usercontent.google.com',
]);

export interface MegaBundleValidationResult {
  valid: boolean;
  errors: string[];
  sanitized?: {
    name: string;
    description: string;
    price_ugx: number;
    cover_url: string;
    is_active: boolean;
    show_on_storefront: boolean;
    sort_order: number;
    links: Array<{
      id?: string;
      link_name: string;
      drive_url: string;
      sort_order: number;
    }>;
  };
}

export function validateGoogleDriveUrl(raw?: string | null): {
  valid: boolean;
  normalizedUrl: string;
  error?: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Google Drive URL is required.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Enter a valid full URL starting with https://drive.google.com/...',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Google Drive URLs must start with https://',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_DRIVE_HOSTS.has(host)) {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'URL must belong to Google Drive (drive.google.com, docs.google.com, or drive.usercontent.google.com).',
    };
  }

  const hasSpecificResource =
    (parsed.pathname && parsed.pathname !== '/' && parsed.pathname.length > 2) ||
    parsed.searchParams.has('id');

  if (!hasSpecificResource) {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Provide a direct Google Drive folder or file link, not the Drive homepage.',
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
  };
}

export function sanitizeOptionalHttpUrl(raw?: string | null): {
  valid: boolean;
  url: string;
  error?: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { valid: true, url: '' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        valid: false,
        url: '',
        error: 'Cover image URL must use https:// or http://.',
      };
    }
    return { valid: true, url: parsed.toString() };
  } catch {
    return {
      valid: false,
      url: '',
      error: 'Cover image URL is not valid.',
    };
  }
}

export function validateMegaBundleInput(input: {
  name?: unknown;
  description?: unknown;
  price_ugx?: unknown;
  cover_url?: unknown;
  is_active?: unknown;
  show_on_storefront?: unknown;
  sort_order?: unknown;
  links?: unknown;
}): MegaBundleValidationResult {
  const errors: string[] = [];

  const name = String(input.name ?? '').trim();
  if (!name) {
    errors.push('Bundle name is required.');
  } else if (name.length > 140) {
    errors.push('Bundle name must be 140 characters or fewer.');
  }

  const description = String(input.description ?? '').trim();

  const rawPrice =
    typeof input.price_ugx === 'number'
      ? input.price_ugx
      : Number(String(input.price_ugx ?? '').replace(/[^0-9.-]/g, ''));
  const priceUgx = Number.isFinite(rawPrice) ? Math.round(rawPrice) : NaN;
  if (!Number.isFinite(priceUgx) || priceUgx <= 0) {
    errors.push('Selling price in UGX must be a positive number greater than 0.');
  }

  const coverCheck = sanitizeOptionalHttpUrl(
    typeof input.cover_url === 'string' ? input.cover_url : '',
  );
  if (!coverCheck.valid && coverCheck.error) {
    errors.push(coverCheck.error);
  }

  const rawLinks = Array.isArray(input.links) ? input.links : [];
  if (rawLinks.length === 0) {
    errors.push('Add at least one Google Drive link with a link name and URL.');
  }

  const sanitizedLinks: Array<{
    id?: string;
    link_name: string;
    drive_url: string;
    sort_order: number;
  }> = [];

  rawLinks.forEach((rawLink, idx) => {
    const row = (rawLink && typeof rawLink === 'object' ? rawLink : {}) as Record<string, unknown>;
    const linkName = String(row.link_name ?? row.name ?? '').trim();
    const rawUrl = String(row.drive_url ?? row.url ?? '').trim();

    if (!linkName) {
      errors.push(`Link #${idx + 1} is missing a Link Name.`);
    } else if (linkName.length > 140) {
      errors.push(`Link #${idx + 1} name must be 140 characters or fewer.`);
    }

    const urlCheck = validateGoogleDriveUrl(rawUrl);
    if (!urlCheck.valid) {
      errors.push(`Link #${idx + 1}${linkName ? ` (${linkName})` : ''}: ${urlCheck.error}`);
    }

    if (linkName && urlCheck.valid) {
      sanitizedLinks.push({
        id: typeof row.id === 'string' && row.id.trim() ? row.id.trim() : undefined,
        link_name: linkName,
        drive_url: urlCheck.normalizedUrl,
        sort_order: idx,
      });
    }
  });

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const sortOrderRaw = Number(input.sort_order ?? 0);
  return {
    valid: true,
    errors: [],
    sanitized: {
      name,
      description,
      price_ugx: priceUgx,
      cover_url: coverCheck.url,
      is_active: input.is_active !== false,
      show_on_storefront: input.show_on_storefront !== false,
      sort_order: Number.isFinite(sortOrderRaw) ? Math.round(sortOrderRaw) : 0,
      links: sanitizedLinks,
    },
  };
}

export function formatUgx(amount?: number | string | null): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num) || num <= 0) return 'UGX 0';
  return `UGX ${Math.round(num).toLocaleString('en-US')}`;
}

export function normalizeMegaBundlePublic(
  raw: Partial<MegaBundlePublic> & { id: string },
  computedLinkCount?: number,
): MegaBundlePublic {
  const rawCount =
    typeof computedLinkCount === 'number'
      ? computedLinkCount
      : Number(raw.link_count ?? 0);
  return {
    id: String(raw.id),
    name: String(raw.name || 'Custom Mega Bundle').trim() || 'Custom Mega Bundle',
    description: raw.description != null ? String(raw.description) : '',
    price_ugx: Number.isFinite(Number(raw.price_ugx)) ? Math.round(Number(raw.price_ugx)) : 0,
    cover_url: raw.cover_url != null ? String(raw.cover_url) : '',
    link_count: Number.isFinite(rawCount) && rawCount >= 0 ? Math.round(rawCount) : 0,
    is_active: raw.is_active !== false,
    show_on_storefront: raw.show_on_storefront !== false,
    sort_order: Number.isFinite(Number(raw.sort_order)) ? Math.round(Number(raw.sort_order)) : 0,
    historical_download_clicks: Number.isFinite(Number(raw.historical_download_clicks))
      ? Math.max(0, Math.round(Number(raw.historical_download_clicks)))
      : 0,
    new_download_clicks: Number.isFinite(Number(raw.new_download_clicks))
      ? Math.max(0, Math.round(Number(raw.new_download_clicks)))
      : 0,
    download_clicks_total: Number.isFinite(Number(raw.download_clicks_total))
      ? Math.max(0, Math.round(Number(raw.download_clicks_total)))
      : 0,
    copy_link_clicks_total: Number.isFinite(Number(raw.copy_link_clicks_total))
      ? Math.max(0, Math.round(Number(raw.copy_link_clicks_total)))
      : 0,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
  };
}

export function normalizeMegaBundleAdmin(
  raw: Partial<MegaBundle> & { id: string },
  links: Array<Partial<MegaBundleLink> & { id?: string }> = [],
): MegaBundle {
  const normalizedLinks: MegaBundleLink[] = links
    .map((link, index) => ({
      id: String(link.id || `link-${index}`),
      bundle_id: String(link.bundle_id || raw.id),
      link_name: String(link.link_name || '').trim(),
      drive_url: String(link.drive_url || '').trim(),
      sort_order: Number.isFinite(Number(link.sort_order)) ? Number(link.sort_order) : index,
      download_clicks: Number.isFinite(Number(link.download_clicks))
        ? Math.max(0, Math.round(Number(link.download_clicks)))
        : 0,
      copy_link_clicks: Number.isFinite(Number(link.copy_link_clicks))
        ? Math.max(0, Math.round(Number(link.copy_link_clicks)))
        : 0,
      created_at: link.created_at,
      updated_at: link.updated_at,
    }))
    .sort((a, b) => a.sort_order - b.sort_order);

  return {
    ...normalizeMegaBundlePublic(raw, normalizedLinks.length),
    links: normalizedLinks,
  };
}

export function parseProductDeliveryLinks(
  rawDeliveryLinks: unknown,
  fallbackDriveUrl?: string | null,
  fallbackLabel?: string | null,
): DeliveryLinkItem[] {
  const items: DeliveryLinkItem[] = [];
  const seenUrls = new Set<string>();

  if (Array.isArray(rawDeliveryLinks)) {
    rawDeliveryLinks.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') return;
      const rec = entry as Record<string, unknown>;
      const name = String(rec.name ?? rec.link_name ?? '').trim();
      const urlCheck = validateGoogleDriveUrl(String(rec.url ?? rec.drive_url ?? ''));
      if (urlCheck.valid && !seenUrls.has(urlCheck.normalizedUrl)) {
        seenUrls.add(urlCheck.normalizedUrl);
        items.push({
          id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `pack-link-${idx + 1}`,
          name: name || `Google Drive Folder ${items.length + 1}`,
          url: urlCheck.normalizedUrl,
          sort_order: idx,
        });
      }
    });
  }

  const trimmedFallback = String(fallbackDriveUrl || '').trim();
  if (trimmedFallback) {
    let validHttpFallback = '';
    try {
      const parsed = new URL(trimmedFallback);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        validHttpFallback = parsed.toString();
      }
    } catch {
      validHttpFallback = '';
    }
    if (validHttpFallback && !seenUrls.has(validHttpFallback)) {
      seenUrls.add(validHttpFallback);
      items.unshift({
        id: 'pack-primary-drive',
        name: String(fallbackLabel || '').trim() || 'Primary Download Link',
        url: validHttpFallback,
        sort_order: -1,
      });
    }
  }

  return items;
}
