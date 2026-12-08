import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import megaBundlesSql from '../../../supabase/migrations/20261208_mega_bundles.sql?raw';
import { formatUgx, validateGoogleDriveUrl, validateMegaBundleInput } from '../../lib/megaBundles';
import type { MegaBundle } from '../../types/store';

interface MegaBundleManagerProps {
  accessToken: string;
  onStorefrontRefresh: () => Promise<void>;
  onNotify: (banner: { type: 'success' | 'error'; text: string }) => void;
}

interface EditableLinkRow {
  localKey: string;
  id?: string;
  link_name: string;
  drive_url: string;
}

function makeEmptyLinkRow(): EditableLinkRow {
  return {
    localKey: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    link_name: '',
    drive_url: '',
  };
}

export function MegaBundleManager({
  accessToken,
  onStorefrontRefresh,
  onNotify,
}: MegaBundleManagerProps) {
  const [bundles, setBundles] = useState<MegaBundle[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [showSqlPreview, setShowSqlPreview] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingBundle, setEditingBundle] = useState<MegaBundle | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceUgx, setPriceUgx] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [showOnStorefront, setShowOnStorefront] = useState(true);
  const [sortOrder, setSortOrder] = useState(0);
  const [links, setLinks] = useState<EditableLinkRow[]>([makeEmptyLinkRow()]);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  const [busyBundleId, setBusyBundleId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MegaBundle | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadBundles = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/admin/mega-bundles', {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as {
        bundles?: MegaBundle[];
        migrationRequired?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not load mega bundles.');
      }
      setBundles(Array.isArray(data.bundles) ? data.bundles : []);
      setMigrationRequired(Boolean(data.migrationRequired));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load mega bundles.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    loadBundles();
  }, [loadBundles]);

  const openCreateModal = () => {
    setEditingBundle(null);
    setName('');
    setDescription('');
    setPriceUgx('');
    setCoverUrl('');
    setIsActive(true);
    setShowOnStorefront(true);
    setSortOrder(bundles.length + 1);
    setLinks([makeEmptyLinkRow()]);
    setFormErrors([]);
    setEditorOpen(true);
  };

  const openEditModal = (bundle: MegaBundle) => {
    setEditingBundle(bundle);
    setName(bundle.name);
    setDescription(bundle.description || '');
    setPriceUgx(bundle.price_ugx > 0 ? String(bundle.price_ugx) : '');
    setCoverUrl(bundle.cover_url || '');
    setIsActive(bundle.is_active);
    setShowOnStorefront(bundle.show_on_storefront);
    setSortOrder(bundle.sort_order ?? 0);
    setLinks(
      bundle.links.length > 0
        ? bundle.links.map((l, idx) => ({
            localKey: l.id || `edit-${idx}`,
            id: l.id,
            link_name: l.link_name,
            drive_url: l.drive_url,
          }))
        : [makeEmptyLinkRow()],
    );
    setFormErrors([]);
    setEditorOpen(true);
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFormErrors(['Cover artwork must be a JPG, PNG, or WebP image.']);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFormErrors(['Cover artwork must be under 10 MB.']);
      return;
    }
    setUploadingCover(true);
    setFormErrors([]);
    try {
      const res = await fetch('/api/admin/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'X-Upload-Kind': 'cover',
          'X-File-Name': file.name,
          'Content-Type': file.type || 'image/jpeg',
        },
        body: file,
      });
      const body = (await res.json().catch(() => ({}))) as {
        publicUrl?: string;
        error?: string;
      };
      if (!res.ok || !body.publicUrl) {
        throw new Error(body.error || 'Cover upload failed.');
      }
      setCoverUrl(body.publicUrl);
    } catch (err) {
      setFormErrors([err instanceof Error ? err.message : 'Cover upload failed.']);
    } finally {
      setUploadingCover(false);
    }
  };

  const handleLinkChange = (localKey: string, field: 'link_name' | 'drive_url', value: string) => {
    setLinks((prev) =>
      prev.map((row) => (row.localKey === localKey ? { ...row, [field]: value } : row)),
    );
  };

  const handleAddLinkRow = () => {
    setLinks((prev) => [...prev, makeEmptyLinkRow()]);
  };

  const handleMoveLinkRow = (index: number, direction: -1 | 1) => {
    setLinks((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleRemoveLinkRow = (localKey: string) => {
    setLinks((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((row) => row.localKey !== localKey);
    });
  };

  const handleSaveBundle = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErrors([]);

    const validation = validateMegaBundleInput({
      name,
      description,
      price_ugx: priceUgx,
      cover_url: coverUrl,
      is_active: isActive,
      show_on_storefront: showOnStorefront,
      sort_order: sortOrder,
      links: links.map((l, idx) => ({
        id: l.id,
        link_name: l.link_name,
        drive_url: l.drive_url,
        sort_order: idx,
      })),
    });

    if (!validation.valid || !validation.sanitized) {
      setFormErrors(validation.errors);
      return;
    }

    setSaving(true);
    try {
      const endpoint = editingBundle
        ? `/api/admin/mega-bundles/${encodeURIComponent(editingBundle.id)}`
        : '/api/admin/mega-bundles';
      const method = editingBundle ? 'PATCH' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(validation.sanitized),
      });

      const body = (await res.json().catch(() => ({}))) as {
        bundle?: MegaBundle;
        error?: string;
        errors?: string[];
      };

      if (!res.ok) {
        const list =
          Array.isArray(body.errors) && body.errors.length > 0
            ? body.errors
            : [body.error || 'Could not save Mega Bundle.'];
        setFormErrors(list);
        return;
      }

      setEditorOpen(false);
      await loadBundles();
      await onStorefrontRefresh();
      onNotify({
        type: 'success',
        text: editingBundle
          ? `Mega Bundle "${validation.sanitized.name}" updated.`
          : `Mega Bundle "${validation.sanitized.name}" created and saved.`,
      });
    } catch (err) {
      setFormErrors([err instanceof Error ? err.message : 'Unable to save Mega Bundle.']);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBundleFlag = async (
    bundle: MegaBundle,
    field: 'is_active' | 'show_on_storefront',
  ) => {
    setBusyBundleId(bundle.id);
    try {
      const nextValue = !bundle[field];
      const res = await fetch(`/api/admin/mega-bundles/${encodeURIComponent(bundle.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ [field]: nextValue }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error || 'Could not update bundle status.');
      }
      await loadBundles();
      await onStorefrontRefresh();
      onNotify({
        type: 'success',
        text:
          field === 'is_active'
            ? `"${bundle.name}" marked ${nextValue ? 'active' : 'inactive'}.`
            : `"${bundle.name}" ${nextValue ? 'shown on storefront' : 'hidden from storefront'}.`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update bundle status.',
      });
    } finally {
      setBusyBundleId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/mega-bundles/${encodeURIComponent(target.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error || 'Could not delete Mega Bundle.');
      }
      setDeleteTarget(null);
      await loadBundles();
      await onStorefrontRefresh();
      onNotify({
        type: 'success',
        text: `Deleted Mega Bundle "${target.name}". Other bundles and products remain untouched.`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not delete Mega Bundle.',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-zinc-100">Mega Bundle Manager</h2>
          <p className="text-xs text-zinc-400">
            Create custom multi-folder Google Drive bundles priced in UGX and delivered together
            after one verified payment.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          disabled={migrationRequired}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          <span>Create Mega Bundle</span>
        </button>
      </div>

      {migrationRequired && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200 space-y-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="space-y-1 flex-1">
              <p className="font-semibold text-amber-100">
                Database Migration Required for Mega Bundles
              </p>
              <p className="text-amber-200/90 leading-relaxed">
                Copy the SQL below, paste and click <strong>Run</strong> in your Supabase SQL Editor, then click <strong>Check &amp; Sync</strong> to start creating custom Mega Bundles.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pl-7">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(megaBundlesSql);
                  setCopiedSql(true);
                  window.setTimeout(() => setCopiedSql(false), 2500);
                } catch {
                  setShowSqlPreview(true);
                }
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              {copiedSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedSql ? 'Copied SQL!' : 'Copy Migration SQL'}</span>
            </button>

            <a
              href="https://supabase.com/dashboard/project/uohlrkrrykqzzudsejmd/sql/new"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3 py-1.5 text-xs font-semibold text-zinc-100 hover:border-blue-500/50"
            >
              <ExternalLink className="h-3.5 w-3.5 text-blue-400" />
              <span>Open Supabase SQL Editor</span>
            </a>

            <button
              type="button"
              onClick={async () => {
                await loadBundles();
                await onStorefrontRefresh();
              }}
              disabled={loading}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-[#0B0C10] px-3 py-1.5 text-xs font-semibold text-amber-100 hover:border-amber-400 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Check &amp; Sync</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSqlPreview((prev) => !prev)}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-amber-200/80 hover:text-amber-100 underline cursor-pointer"
            >
              {showSqlPreview ? 'Hide SQL' : 'View SQL'}
            </button>
          </div>

          {showSqlPreview && (
            <div className="pl-7">
              <pre className="max-h-64 overflow-auto rounded-lg border border-[#232734] bg-[#0B0C10] p-3 font-mono-tabular text-[11px] leading-relaxed text-zinc-200 select-all">
                {megaBundlesSql}
              </pre>
            </div>
          )}
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-xl border border-[#232734] bg-[#111217] p-12 text-sm text-zinc-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-500" />
          <span>Loading Mega Bundles...</span>
        </div>
      ) : bundles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#2A2F3F] bg-[#111217] p-10 text-center">
          <Layers className="mx-auto h-7 w-7 text-zinc-500" />
          <p className="mt-3 text-sm font-medium text-zinc-200">No custom Mega Bundles created yet</p>
          <p className="mt-1 text-xs text-zinc-500">
            Click &ldquo;Create Mega Bundle&rdquo; to combine multiple Google Drive folders under one
            UGX price.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#232734] bg-[#111217]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#232734] bg-[#0D0E13] text-xs text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Bundle</th>
                <th className="px-4 py-3 font-medium">Drive Links</th>
                <th className="px-4 py-3 font-medium">Price (UGX)</th>
                <th className="px-4 py-3 font-medium">Status &amp; Storefront</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D202C]">
              {bundles.map((bundle) => {
                const isBusy = busyBundleId === bundle.id;
                return (
                  <tr key={bundle.id} className="hover:bg-[#151720]">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-11 w-14 shrink-0 overflow-hidden rounded-lg border border-[#232734] bg-[#0B0C10]">
                          {bundle.cover_url ? (
                            <img
                              src={bundle.cover_url}
                              alt={bundle.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-600">
                              <Layers className="h-4 w-4" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-zinc-100">{bundle.name}</div>
                          <p className="max-w-xs truncate text-xs text-zinc-500">
                            {bundle.description || 'No description'}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3 text-xs text-zinc-300">
                      <div className="flex items-center gap-1.5 font-medium text-zinc-200">
                        <FolderOpen className="h-3.5 w-3.5 text-blue-400" />
                        <span>
                          {bundle.links.length} {bundle.links.length === 1 ? 'folder' : 'folders'}
                        </span>
                      </div>
                      {bundle.links.length > 0 && (
                        <p className="mt-0.5 max-w-[240px] truncate text-[11px] text-zinc-500">
                          {bundle.links.map((l) => l.link_name).join(' · ')}
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-3 font-mono-tabular text-xs font-semibold text-zinc-100">
                      {formatUgx(bundle.price_ugx)}
                    </td>

                    <td className="px-4 py-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleBundleFlag(bundle, 'is_active')}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            bundle.is_active
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                              : 'border-[#2A2F3F] bg-[#0B0C10] text-zinc-400'
                          }`}
                        >
                          <span>{bundle.is_active ? 'Active' : 'Inactive'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleBundleFlag(bundle, 'show_on_storefront')}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            bundle.show_on_storefront
                              ? 'border-blue-500/40 bg-blue-500/10 text-blue-300'
                              : 'border-[#2A2F3F] bg-[#0B0C10] text-zinc-400'
                          }`}
                        >
                          {bundle.show_on_storefront ? (
                            <Eye className="h-3 w-3" />
                          ) : (
                            <EyeOff className="h-3 w-3" />
                          )}
                          <span>{bundle.show_on_storefront ? 'On Storefront' : 'Hidden'}</span>
                        </button>
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(bundle)}
                          title="Edit Mega Bundle"
                          aria-label={`Edit ${bundle.name}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232734] text-zinc-300 hover:border-blue-500/50 hover:text-white cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(bundle)}
                          title="Delete this Mega Bundle"
                          aria-label={`Delete ${bundle.name}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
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

      {/* Create / Edit Mega Bundle Modal */}
      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mega-bundle-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#232734] bg-[#111217] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#232734] pb-4">
              <div>
                <h3
                  id="mega-bundle-modal-title"
                  className="font-display text-lg font-bold text-zinc-100"
                >
                  {editingBundle ? `Edit ${editingBundle.name}` : 'Create Custom Mega Bundle'}
                </h3>
                <p className="text-xs text-zinc-400">
                  Customers receive every named Google Drive link below once their single UGX
                  payment clears.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Close bundle editor"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#232734] text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBundle} className="mt-5 space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="bundle-name" className="block text-xs font-medium text-zinc-300">
                    Bundle Name
                  </label>
                  <input
                    id="bundle-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. All-Genre Club DJ Ultimate Bundle"
                    className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="bundle-price" className="block text-xs font-medium text-zinc-300">
                    Selling Price (UGX)
                  </label>
                  <input
                    id="bundle-price"
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={priceUgx}
                    onChange={(e) => setPriceUgx(e.target.value)}
                    placeholder="e.g. 120000"
                    className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 font-mono-tabular text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="bundle-desc" className="block text-xs font-medium text-zinc-300">
                  Bundle Description
                </label>
                <textarea
                  id="bundle-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe everything included across these folders..."
                  className="mt-1.5 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Cover Artwork */}
              <div className="flex flex-col gap-2 rounded-xl border border-[#232734] bg-[#0C0D12] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="bundle-cover-url"
                    className="flex items-center gap-1.5 text-xs font-medium text-zinc-300"
                  >
                    <ImageIcon className="h-3.5 w-3.5 text-blue-400" />
                    <span>Bundle Cover Artwork (optional)</span>
                  </label>
                  <input
                    id="bundle-cover-url"
                    type="url"
                    value={coverUrl}
                    onChange={(e) => setCoverUrl(e.target.value)}
                    placeholder="Upload an image or paste https:// cover URL..."
                    className="mt-1.5 w-full rounded-lg border border-[#232734] bg-[#111217] px-3 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-2 shrink-0 sm:pt-5">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#2A2F3F] bg-[#171922] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-blue-500/50">
                    {uploadingCover ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    <span>{uploadingCover ? 'Uploading...' : 'Upload Image'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleCoverUpload}
                      disabled={uploadingCover}
                      className="sr-only"
                    />
                  </label>
                  {coverUrl && (
                    <button
                      type="button"
                      onClick={() => setCoverUrl('')}
                      aria-label="Clear bundle cover image"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Google Drive Links Editor */}
              <div className="space-y-3 rounded-xl border border-[#232734] bg-[#0C0D12] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                      <Link2 className="h-3.5 w-3.5 text-blue-400" />
                      <span>Included Google Drive Links ({links.length})</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-500">
                      Every link requires a customer-facing Link Name and a valid https://drive.google.com/... URL.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddLinkRow}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 py-1.5 text-xs font-semibold text-blue-300 hover:bg-blue-600/25 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Link</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {links.map((row, index) => {
                    const urlValidation = row.drive_url.trim()
                      ? validateGoogleDriveUrl(row.drive_url)
                      : null;

                    return (
                      <div
                        key={row.localKey}
                        className="rounded-lg border border-[#232734] bg-[#111217] p-3.5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-tabular text-[11px] font-semibold text-zinc-400">
                            Link #{index + 1}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={() => handleMoveLinkRow(index, -1)}
                              title="Move link up"
                              aria-label={`Move link ${index + 1} up`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#2A2F3F] text-zinc-300 hover:border-blue-500/50 disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={index === links.length - 1}
                              onClick={() => handleMoveLinkRow(index, 1)}
                              title="Move link down"
                              aria-label={`Move link ${index + 1} down`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#2A2F3F] text-zinc-300 hover:border-blue-500/50 disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={links.length <= 1}
                              onClick={() => handleRemoveLinkRow(row.localKey)}
                              title="Remove this link"
                              aria-label={`Remove link ${index + 1}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 disabled:opacity-35 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor={`link-name-${row.localKey}`}
                              className="block text-[11px] font-medium text-zinc-300"
                            >
                              Link Name
                            </label>
                            <input
                              id={`link-name-${row.localKey}`}
                              type="text"
                              required
                              value={row.link_name}
                              onChange={(e) =>
                                handleLinkChange(row.localKey, 'link_name', e.target.value)
                              }
                              placeholder="e.g. Afrobeats Mega Pack 2026"
                              className="mt-1 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor={`link-url-${row.localKey}`}
                              className="block text-[11px] font-medium text-zinc-300"
                            >
                              Google Drive URL
                            </label>
                            <input
                              id={`link-url-${row.localKey}`}
                              type="url"
                              required
                              value={row.drive_url}
                              onChange={(e) =>
                                handleLinkChange(row.localKey, 'drive_url', e.target.value)
                              }
                              placeholder="https://drive.google.com/drive/folders/..."
                              className="mt-1 w-full rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                            />
                            {urlValidation && !urlValidation.valid && (
                              <p className="mt-1 text-[11px] text-rose-400">{urlValidation.error}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Visibility & Order */}
              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <div className="flex flex-wrap gap-5">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-zinc-200">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="h-4 w-4 rounded border-zinc-600 bg-[#0B0C10] text-blue-600"
                    />
                    <span>Bundle Active (purchasable)</span>
                  </label>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-zinc-200">
                    <input
                      type="checkbox"
                      checked={showOnStorefront}
                      onChange={(e) => setShowOnStorefront(e.target.checked)}
                      className="h-4 w-4 rounded border-zinc-600 bg-[#0B0C10] text-blue-600"
                    />
                    <span>Display on Storefront</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="bundle-sort" className="text-xs text-zinc-400">
                    Sort Order
                  </label>
                  <input
                    id="bundle-sort"
                    type="number"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(Number(e.target.value || 0))}
                    className="w-20 rounded-lg border border-[#2A2F3F] bg-[#0B0C10] px-2.5 py-1.5 font-mono-tabular text-xs text-zinc-100"
                  />
                </div>
              </div>

              {formErrors.length > 0 && (
                <div
                  role="alert"
                  className="space-y-1 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300"
                >
                  {formErrors.map((errText, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{errText}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 border-t border-[#232734] pt-4">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="rounded-lg border border-[#2A2F3F] px-4 py-2 text-sm font-medium text-zinc-300 hover:bg-[#171922] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingCover}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Saving Bundle...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{editingBundle ? 'Save Bundle Changes' : 'Create Mega Bundle'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Single-Bundle Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#232734] bg-[#111217] p-6">
            <h3 className="font-display text-lg font-bold text-zinc-100">Delete Mega Bundle?</h3>
            <p className="mt-2 text-sm text-zinc-400">
              This will permanently remove <strong className="text-white">{deleteTarget.name}</strong>{' '}
              and its attached link list without affecting any other bundles or products.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-[#2A2F3F] px-4 py-2 text-sm text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-60 cursor-pointer"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>Delete Bundle</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
