import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FileArchive,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Music,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  FALLBACK_ASSET_BUCKET,
  MUSIC_GENRE_OPTIONS,
  PRIMARY_ASSET_BUCKET,
  parsePriceInfo,
  slugify,
} from '../../lib/supabase';
import { validateGoogleDriveUrl } from '../../lib/megaBundles';
import { parseYouTubeUrl } from '../../lib/youtube';
import type { DeliveryLinkItem, Product } from '../../types/store';

export type AdminCategoryTab = 'drops' | 'library' | 'software';

interface ProductFormModalProps {
  tab: AdminCategoryTab;
  existingProduct: Product | null;
  nextSortOrder: number;
  accessToken: string;
  onClose: () => void;
  onSaved: (warning?: string) => Promise<void>;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

function extractBucketAndPath(
  urlOrPath: string,
): { bucket: string; objectPath: string } | null {
  if (!urlOrPath) return null;
  if (!urlOrPath.startsWith('http')) {
    const slash = urlOrPath.indexOf('/');
    if (slash > 0) {
      return {
        bucket: urlOrPath.slice(0, slash),
        objectPath: urlOrPath.slice(slash + 1),
      };
    }
    return null;
  }

  for (const bucket of [PRIMARY_ASSET_BUCKET, FALLBACK_ASSET_BUCKET]) {
    try {
      const parsed = new URL(urlOrPath);
      const marker = `/storage/v1/object/public/${bucket}/`;
      const idx = parsed.pathname.indexOf(marker);
      if (idx >= 0) {
        return {
          bucket,
          objectPath: decodeURIComponent(parsed.pathname.slice(idx + marker.length)),
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function ProductFormModal({
  tab,
  existingProduct,
  nextSortOrder,
  accessToken,
  onClose,
  onSaved,
}: ProductFormModalProps) {
  const initialPrice = parsePriceInfo(existingProduct?.price, existingProduct?.usd_price);

  const defaultCategory =
    tab === 'drops'
      ? 'DJ Drops'
      : tab === 'software'
        ? 'DJ Software'
        : existingProduct?.category || 'Afrobeats';

  const [name, setName] = useState(existingProduct?.name || '');
  const [category, setCategory] = useState(defaultCategory);
  const [currency, setCurrency] = useState<'UGX' | 'USD'>(initialPrice.currency);
  const [priceValue, setPriceValue] = useState(
    initialPrice.amount ? String(initialPrice.amount) : '',
  );
  const [trackCount, setTrackCount] = useState(
    existingProduct?.track_count ? String(existingProduct.track_count) : '',
  );
  const [description, setDescription] = useState(existingProduct?.description || '');
  const [coverUrl, setCoverUrl] = useState(existingProduct?.cover || '');
  const [youtubeDemoUrl, setYoutubeDemoUrl] = useState(
    existingProduct?.youtube_demo_url || '',
  );
  const [audioUrl, setAudioUrl] = useState(existingProduct?.audio_url || '');
  const [downloadPath, setDownloadPath] = useState(existingProduct?.download_path || '');
  const [driveLink, setDriveLink] = useState(existingProduct?.drive || '');
  const [extraDeliveryLinks, setExtraDeliveryLinks] = useState<DeliveryLinkItem[]>(
    Array.isArray(existingProduct?.delivery_links) ? existingProduct.delivery_links : [],
  );
  const [orderLink, setOrderLink] = useState(existingProduct?.order_link || '');
  const [deliveryInstructions, setDeliveryInstructions] = useState(
    existingProduct?.delivery_instructions || '',
  );
  const [published, setPublished] = useState(
    existingProduct ? existingProduct.published : true,
  );
  const [orderingEnabled, setOrderingEnabled] = useState(
    existingProduct ? existingProduct.ordering_enabled !== false : true,
  );

  const [uploadState, setUploadState] = useState<{
    field: 'cover' | 'audio' | 'download' | null;
    progress: number;
    statusText: string;
  }>({ field: null, progress: 0, statusText: '' });

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const parsedYoutubeDemo = parseYouTubeUrl(youtubeDemoUrl);

  const uploadViaAdminApi = async (
    file: File,
    kind: 'cover' | 'audio' | 'download',
  ): Promise<{ publicUrl?: string; storagePath?: string }> => {
    setUploadState({
      field: kind,
      progress: 35,
      statusText: `Uploading ${file.name} via secure admin gateway...`,
    });

    const res = await fetch('/api/admin/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'X-Upload-Kind': kind,
        'X-File-Name': file.name,
        'Content-Type': file.type || 'application/octet-stream',
      },
      body: file,
    });

    const data = (await res.json().catch(() => ({}))) as {
      publicUrl?: string;
      storagePath?: string;
      error?: string;
    };

    if (!res.ok) {
      throw new Error(data.error || 'Authorized upload failed.');
    }

    setUploadState({
      field: null,
      progress: 100,
      statusText:
        kind === 'download' ? 'Private file stored securely.' : 'Uploaded successfully.',
    });
    return data;
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    if (!file.type.startsWith('image/')) {
      setError('Cover artwork must be a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('Cover artwork must be under 10 MB.');
      return;
    }

    try {
      const result = await uploadViaAdminApi(file, 'cover');
      if (result.publicUrl) setCoverUrl(result.publicUrl);
    } catch (err) {
      setUploadState({ field: null, progress: 0, statusText: '' });
      setError(err instanceof Error ? err.message : 'Cover upload failed.');
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    if (!file.type.startsWith('audio/')) {
      setError('Preview audio must be an MP3, WAV, M4A, AAC, or OGG file.');
      return;
    }
    if (file.size > MAX_AUDIO_BYTES) {
      setError('Audio preview must be under 50 MB.');
      return;
    }

    try {
      const result = await uploadViaAdminApi(file, 'audio');
      if (result.publicUrl) setAudioUrl(result.publicUrl);
    } catch (err) {
      setUploadState({ field: null, progress: 0, statusText: '' });
      setError(err instanceof Error ? err.message : 'Audio preview upload failed.');
    }
  };

  const handleDownloadUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    if (file.size > MAX_DOWNLOAD_BYTES) {
      setError(
        'Direct package uploads are capped at 50 MB. For larger packs or software archives, paste a Delivery Drive link below.',
      );
      return;
    }

    try {
      const result = await uploadViaAdminApi(file, 'download');
      if (result.storagePath) setDownloadPath(result.storagePath);
    } catch (err) {
      setUploadState({ field: null, progress: 0, statusText: '' });
      setError(err instanceof Error ? err.message : 'File upload failed.');
    }
  };

  const removeStoredAsset = async (urlOrPath: string) => {
    const parsed = extractBucketAndPath(urlOrPath);
    if (!parsed) return;
    await fetch('/api/admin/storage', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(parsed),
    }).catch(() => undefined);
  };

  const removeCover = async () => {
    if (!coverUrl) return;
    await removeStoredAsset(coverUrl);
    setCoverUrl('');
  };

  const removeAudio = async () => {
    if (!audioUrl) return;
    await removeStoredAsset(audioUrl);
    setAudioUrl('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Product name is required.');
      return;
    }

    if (youtubeDemoUrl.trim() && parsedYoutubeDemo.status === 'invalid') {
      setError(
        parsedYoutubeDemo.error ||
          'Please enter a valid YouTube video URL or clear the YouTube Demo field.',
      );
      return;
    }

    const cleanedExtraLinks: DeliveryLinkItem[] = [];
    for (let idx = 0; idx < extraDeliveryLinks.length; idx += 1) {
      const row = extraDeliveryLinks[idx];
      const linkName = row.name.trim();
      const rawUrl = row.url.trim();
      if (!linkName && !rawUrl) continue;
      if (!linkName) {
        setError(`Additional Google Drive link #${idx + 1} requires a Link Name.`);
        return;
      }
      const urlCheck = validateGoogleDriveUrl(rawUrl);
      if (!urlCheck.valid) {
        setError(`Additional link "${linkName}": ${urlCheck.error}`);
        return;
      }
      cleanedExtraLinks.push({
        id: row.id || `pack-link-${idx + 1}`,
        name: linkName,
        url: urlCheck.normalizedUrl,
        sort_order: cleanedExtraLinks.length,
      });
    }

    const numericPrice = priceValue.trim() ? Number(priceValue.replace(/[^0-9.]/g, '')) : 0;
    const formattedPrice =
      numericPrice > 0
        ? currency === 'USD'
          ? `$${numericPrice}`
          : `UGX ${Math.round(numericPrice).toLocaleString('en-US')}`
        : '';

    const payload = {
      name: trimmedName,
      category: tab === 'drops' ? 'DJ Drops' : tab === 'software' ? 'DJ Software' : category,
      price: formattedPrice,
      usd_price: currency === 'USD' && numericPrice > 0 ? String(numericPrice) : '',
      cover: coverUrl.trim(),
      youtube_demo_url: parsedYoutubeDemo.canonicalUrl || '',
      description: description.trim(),
      drive: driveLink.trim(),
      delivery_links: cleanedExtraLinks,
      order_link: orderLink.trim(),
      audio_url: audioUrl.trim(),
      published,
      sort_order: existingProduct ? existingProduct.sort_order : nextSortOrder,
      slug: slugify(trimmedName),
      track_count: trackCount.trim() ? Math.max(0, parseInt(trackCount, 10) || 0) : null,
      ordering_enabled: orderingEnabled,
      download_path: downloadPath.trim() || null,
      delivery_instructions: deliveryInstructions.trim() || null,
    };

    setSaving(true);
    try {
      const endpoint = existingProduct
        ? `/api/admin/products/${encodeURIComponent(existingProduct.id)}`
        : '/api/admin/products';
      const method = existingProduct ? 'PATCH' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
      });

      const body = (await res.json().catch(() => ({}))) as {
        warning?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(body.error || 'Could not save product.');
      }

      await onSaved(body.warning);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-form-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#232734] bg-[#111217] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#232734] pb-4">
          <h2 id="product-form-title" className="font-display text-lg font-bold text-zinc-100">
            {existingProduct ? `Edit ${existingProduct.name}` : 'Add New Product'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product editor"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#232734] text-zinc-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prod-name" className="block text-xs font-medium text-zinc-300">
                Product Name
              </label>
              <input
                id="prod-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Afrobeats Club Starters Vol. 1"
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {tab === 'library' ? (
              <div>
                <label htmlFor="prod-genre" className="block text-xs font-medium text-zinc-300">
                  Genre
                </label>
                <select
                  id="prod-genre"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                >
                  {MUSIC_GENRE_OPTIONS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-zinc-300">Department</label>
                <input
                  type="text"
                  disabled
                  value={tab === 'drops' ? 'DJ Drops' : 'DJ Software'}
                  className="mt-1.5 w-full rounded-lg border border-[#232734] bg-[#0D0F14] px-3.5 py-2.5 text-sm text-zinc-400"
                />
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="prod-currency" className="block text-xs font-medium text-zinc-300">
                Currency
              </label>
              <select
                id="prod-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as 'UGX' | 'USD')}
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="UGX">UGX (Ugandan Shillings)</option>
                <option value="USD">USD (US Dollars)</option>
              </select>
            </div>

            <div>
              <label htmlFor="prod-price" className="block text-xs font-medium text-zinc-300">
                Price Amount
              </label>
              <input
                id="prod-price"
                type="number"
                min="0"
                step="any"
                value={priceValue}
                onChange={(e) => setPriceValue(e.target.value)}
                placeholder={currency === 'UGX' ? '25000' : '15'}
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm font-mono-tabular text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {tab === 'library' && (
              <div>
                <label htmlFor="prod-tracks" className="block text-xs font-medium text-zinc-300">
                  Track Count (optional)
                </label>
                <input
                  id="prod-tracks"
                  type="number"
                  min="0"
                  value={trackCount}
                  onChange={(e) => setTrackCount(e.target.value)}
                  placeholder="e.g. 50"
                  className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm font-mono-tabular text-zinc-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div>
            <label htmlFor="prod-desc" className="block text-xs font-medium text-zinc-300">
              Short Description
            </label>
            <textarea
              id="prod-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what DJs receive in this package..."
              className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {/* Direct File Uploads */}
          <div className="space-y-4 rounded-xl border border-[#232734] bg-[#0C0D12] p-4">
            <p className="text-xs font-semibold text-zinc-200">Media &amp; Asset Uploads</p>

            {/* Artwork Upload */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                  <ImageIcon className="h-3.5 w-3.5 text-blue-400" />
                  Cover Artwork (JPG, PNG, WebP)
                </span>
                <input
                  type="url"
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  placeholder="Upload file or paste image URL..."
                  className="mt-1.5 w-full rounded-lg border border-[#232734] bg-[#111217] px-3 py-1.5 text-xs text-zinc-200"
                />
              </div>
              <div className="flex items-center gap-2 shrink-0 sm:pt-5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-blue-500/50">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Image</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleCoverUpload}
                    className="sr-only"
                  />
                </label>
                {coverUrl && (
                  <button
                    type="button"
                    onClick={removeCover}
                    aria-label="Remove cover artwork"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {(tab === 'library' || Boolean(existingProduct?.youtube_demo_url)) && (
              <div className="border-t border-[#1D202C] pt-3">
                <label
                  htmlFor="prod-youtube-demo"
                  className="flex items-center gap-1.5 text-xs font-medium text-zinc-300"
                >
                  <Film className="h-3.5 w-3.5 text-blue-400" />
                  YouTube Demo URL (optional — plays when cover play button is clicked)
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    id="prod-youtube-demo"
                    type="url"
                    value={youtubeDemoUrl}
                    onChange={(e) => setYoutubeDemoUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                    className="w-full rounded-lg border border-[#232734] bg-[#111217] px-3 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
                  />
                  {youtubeDemoUrl && (
                    <button
                      type="button"
                      onClick={() => setYoutubeDemoUrl('')}
                      aria-label="Remove YouTube demo URL"
                      title="Remove YouTube demo URL"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {parsedYoutubeDemo.status === 'valid' && parsedYoutubeDemo.videoId ? (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Valid YouTube video detected (ID: {parsedYoutubeDemo.videoId})</span>
                  </p>
                ) : parsedYoutubeDemo.status === 'invalid' ? (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-rose-400">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{parsedYoutubeDemo.error}</span>
                  </p>
                ) : (
                  <p className="mt-1.5 text-[11px] text-zinc-500">
                    Supports youtube.com/watch?v=..., youtu.be/..., and youtube.com/embed/... links.
                  </p>
                )}
              </div>
            )}

            {/* Audio Preview Upload */}
            <div className="flex flex-col gap-2 border-t border-[#1D202C] pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                  <Music className="h-3.5 w-3.5 text-blue-400" />
                  Audio Preview (MP3, WAV, M4A) — Public sample only
                </span>
                <input
                  type="url"
                  value={audioUrl}
                  onChange={(e) => setAudioUrl(e.target.value)}
                  placeholder="Upload audio preview or paste preview URL..."
                  className="mt-1.5 w-full rounded-lg border border-[#232734] bg-[#111217] px-3 py-1.5 text-xs text-zinc-200"
                />
              </div>
              <div className="flex items-center gap-2 shrink-0 sm:pt-5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-blue-500/50">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Audio</span>
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={handleAudioUpload}
                    className="sr-only"
                  />
                </label>
                {audioUrl && (
                  <button
                    type="button"
                    onClick={removeAudio}
                    aria-label="Remove audio preview"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Private Downloadable File Upload */}
            <div className="flex flex-col gap-2 border-t border-[#1D202C] pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                  <FileArchive className="h-3.5 w-3.5 text-blue-400" />
                  Private Downloadable File (ZIP / Audio / Software)
                </span>
                <input
                  type="text"
                  value={downloadPath}
                  onChange={(e) => setDownloadPath(e.target.value)}
                  placeholder="Storage path (auto-filled on upload)"
                  className="mt-1.5 w-full rounded-lg border border-[#232734] bg-[#111217] px-3 py-1.5 text-xs text-zinc-200"
                />
              </div>
              <div className="flex items-center gap-2 shrink-0 sm:pt-5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-blue-500/50">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Package</span>
                  <input type="file" onChange={handleDownloadUpload} className="sr-only" />
                </label>
                {downloadPath && (
                  <button
                    type="button"
                    onClick={() => setDownloadPath('')}
                    aria-label="Clear download path"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {uploadState.statusText && (
              <div className="pt-1">
                <div className="flex items-center justify-between text-xs text-blue-300">
                  <span>{uploadState.statusText}</span>
                  <span className="font-mono-tabular">{uploadState.progress}%</span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#1C202B]">
                  <div
                    className="h-full bg-blue-500 transition-[width] duration-200"
                    style={{ width: `${uploadState.progress}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Delivery & Payment Configuration */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prod-drive" className="block text-xs font-medium text-zinc-300">
                Delivery Drive / Access Link (optional)
              </label>
              <input
                id="prod-drive"
                type="url"
                value={driveLink}
                onChange={(e) => setDriveLink(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="prod-order-link" className="block text-xs font-medium text-zinc-300">
                Direct JJuma Payment Link (optional)
              </label>
              <input
                id="prod-order-link"
                type="url"
                value={orderLink}
                onChange={(e) => setOrderLink(e.target.value)}
                placeholder="https://pay.jjuma.com/pay/..."
                className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Optional Named Google Drive Links for individual multi-link packs */}
          <div className="space-y-3 rounded-xl border border-[#232734] bg-[#0C0D12] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Link2 className="h-3.5 w-3.5 text-blue-400" />
                  <span>Named Google Drive Delivery Links (optional)</span>
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  Add custom Link Names and Google Drive URLs to display Download &amp; Copy Link
                  buttons after payment.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setExtraDeliveryLinks((prev) => [
                    ...prev,
                    {
                      id: `pack-link-${Date.now()}-${prev.length + 1}`,
                      name: '',
                      url: '',
                      sort_order: prev.length,
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 py-1.5 text-xs font-semibold text-blue-300 hover:bg-blue-600/25 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Named Link</span>
              </button>
            </div>

            {extraDeliveryLinks.length > 0 && (
              <div className="space-y-2.5">
                {extraDeliveryLinks.map((row, idx) => (
                  <div
                    key={row.id || idx}
                    className="grid gap-2.5 rounded-lg border border-[#232734] bg-[#111217] p-3 sm:grid-cols-[1fr_1.4fr_auto]"
                  >
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) =>
                        setExtraDeliveryLinks((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                        )
                      }
                      placeholder="Link Name (e.g. Bonus Edits Folder)"
                      className="rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                    />
                    <input
                      type="url"
                      value={row.url}
                      onChange={(e) =>
                        setExtraDeliveryLinks((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, url: e.target.value } : item)),
                        )
                      }
                      placeholder="https://drive.google.com/..."
                      className="rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                    />
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() =>
                          setExtraDeliveryLinks((prev) => {
                            if (idx === 0) return prev;
                            const next = [...prev];
                            const [item] = next.splice(idx, 1);
                            next.splice(idx - 1, 0, item);
                            return next;
                          })
                        }
                        aria-label={`Move link ${idx + 1} up`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#2A2F3F] text-zinc-300 disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === extraDeliveryLinks.length - 1}
                        onClick={() =>
                          setExtraDeliveryLinks((prev) => {
                            if (idx >= prev.length - 1) return prev;
                            const next = [...prev];
                            const [item] = next.splice(idx, 1);
                            next.splice(idx + 1, 0, item);
                            return next;
                          })
                        }
                        aria-label={`Move link ${idx + 1} down`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#2A2F3F] text-zinc-300 disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setExtraDeliveryLinks((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove link ${idx + 1}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="prod-instructions" className="block text-xs font-medium text-zinc-300">
              Post-Payment Delivery Instructions (optional)
            </label>
            <textarea
              id="prod-instructions"
              rows={2}
              value={deliveryInstructions}
              onChange={(e) => setDeliveryInstructions(e.target.value)}
              placeholder="Shown on the Order Lookup receipt once payment is verified..."
              className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {/* Toggles */}
          <div className="flex flex-wrap gap-6 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-zinc-200">
              <input
                type="checkbox"
                checked={published}
                onChange={(e) => setPublished(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-600 bg-[#0B0C10] text-blue-600 focus:ring-blue-500"
              />
              <span>Published in customer storefront</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-zinc-200">
              <input
                type="checkbox"
                checked={orderingEnabled}
                onChange={(e) => setOrderingEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-600 bg-[#0B0C10] text-blue-600 focus:ring-blue-500"
              />
              <span>Ordering enabled</span>
            </label>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-[#232734] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#2A2F3F] px-4 py-2 text-sm font-medium text-zinc-300 hover:bg-[#171922]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploadState.field !== null}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{existingProduct ? 'Save Changes' : 'Create Product'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
