import { useCallback, useState } from 'react';
import { SUGGESTED_VIDEO_CATEGORIES } from '@hovod/db/constants';
import type { AssetDetail, AssetPublicSettings, AssetVisibility } from '../lib/types.js';
import { api } from '../lib/api.js';
import { Modal } from './Modal.js';
import { RichTextEditor } from './RichTextEditor.js';
import { useT } from '../lib/i18n/index.js';

const DEFAULT_SETTINGS: AssetPublicSettings = {
  allowDownload: false,
  showTranscript: true,
  showChapters: true,
  showComments: true,
};

const SUGGESTED_CATEGORIES = SUGGESTED_VIDEO_CATEGORIES;

interface VideoSettingsModalProps {
  open: boolean;
  onClose: () => void;
  asset: AssetDetail;
  onSaved: () => void;
}

/**
 * Only the inner form holds draft state, and it is mounted exclusively while
 * the modal is open — so reopening always reseeds from the current asset
 * instead of resurrecting a stale draft.
 */
export function VideoSettingsModal({ open, ...props }: VideoSettingsModalProps) {
  if (!open) return null;
  return <VideoSettingsForm {...props} />;
}

function VideoSettingsForm({ onClose, asset, onSaved }: Omit<VideoSettingsModalProps, 'open'>) {
  const { t } = useT();
  const ps = asset.publicSettings ?? DEFAULT_SETTINGS;
  const initialVisibility: AssetVisibility = asset.visibility ?? 'public';
  const initialCategory = asset.category ?? '';
  const initialPriceCents = typeof asset.priceCents === 'number' && asset.priceCents > 0 ? asset.priceCents : 0;
  const initialPriceInput = initialPriceCents > 0 ? (initialPriceCents / 100).toFixed(2) : '';
  const initialTags = Array.isArray(asset.tags) ? asset.tags : [];
  const initialTagsInput = initialTags.join(', ');

  const [title, setTitle] = useState(asset.title);
  const [description, setDescription] = useState(asset.description ?? '');
  const [visibility, setVisibility] = useState<AssetVisibility>(initialVisibility);
  const [category, setCategory] = useState(initialCategory);
  const [priceInput, setPriceInput] = useState(initialPriceInput);
  const [tagsInput, setTagsInput] = useState(initialTagsInput);
  const [allowDownload, setAllowDownload] = useState(ps.allowDownload);
  const [showTranscript, setShowTranscript] = useState(ps.showTranscript);
  const [showChapters, setShowChapters] = useState(ps.showChapters);
  const [showComments, setShowComments] = useState(ps.showComments ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const trimmedCategory = category.trim();
  const parsedPriceNumber = priceInput.trim() === '' ? 0 : Number(priceInput);
  const priceValid =
    priceInput.trim() === '' ||
    (Number.isFinite(parsedPriceNumber) && parsedPriceNumber >= 0 && parsedPriceNumber <= 9999.99);
  const nextPriceCents = priceValid ? Math.round(parsedPriceNumber * 100) : initialPriceCents;
  const nextTags = tagsInput
    .split(',')
    .map((s) => s.trim().replace(/^#+/, '').slice(0, 40).trim())
    .filter(Boolean)
    .filter((tag, idx, arr) => arr.findIndex((t2) => t2.toLowerCase() === tag.toLowerCase()) === idx)
    .slice(0, 12);
  const tagsChanged = JSON.stringify(nextTags) !== JSON.stringify(initialTags);
  const priceChanged = nextPriceCents !== initialPriceCents;

  const hasChanges =
    title !== asset.title ||
    description !== (asset.description ?? '') ||
    visibility !== initialVisibility ||
    trimmedCategory !== initialCategory ||
    priceChanged ||
    tagsChanged ||
    allowDownload !== ps.allowDownload ||
    showTranscript !== ps.showTranscript ||
    showChapters !== ps.showChapters ||
    showComments !== (ps.showComments ?? true);

  const handleSave = useCallback(async () => {
    if (!hasChanges || saving) return;
    if (!priceValid) {
      setError('Price must be between $0.00 and $9999.99');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const body: Record<string, unknown> = {};
      if (title !== asset.title) body.title = title;
      if (description !== (asset.description ?? '')) body.description = description;
      if (visibility !== initialVisibility) body.visibility = visibility;
      if (trimmedCategory !== initialCategory) body.category = trimmedCategory || null;
      if (priceChanged) {
        body.priceCents = nextPriceCents;
        body.currency = asset.currency || 'usd';
      }
      if (tagsChanged) {
        body.tags = nextTags;
      }
      if (
        allowDownload !== ps.allowDownload ||
        showTranscript !== ps.showTranscript ||
        showChapters !== ps.showChapters ||
        showComments !== (ps.showComments ?? true)
      ) {
        body.publicSettings = { allowDownload, showTranscript, showChapters, showComments };
      }
      await api(`/v1/assets/${asset.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.common.somethingWentWrong);
      setSaving(false);
    }
  }, [hasChanges, saving, priceValid, title, description, visibility, initialVisibility, trimmedCategory, initialCategory, priceChanged, nextPriceCents, tagsChanged, nextTags, asset, allowDownload, showTranscript, showChapters, showComments, ps, onSaved, onClose, t]);

  const visibilityOptions: Array<{ value: AssetVisibility; label: string; desc: string }> = [
    { value: 'public', label: t.videoSettings.visibilityPublic, desc: t.videoSettings.visibilityPublicDesc },
    { value: 'unlisted', label: t.videoSettings.visibilityUnlisted, desc: t.videoSettings.visibilityUnlistedDesc },
    { value: 'private', label: t.videoSettings.visibilityPrivate, desc: t.videoSettings.visibilityPrivateDesc },
  ];

  return (
    <Modal title={t.videoSettings.title} onClose={onClose} dismissible={!saving}>
      <div className="px-6 py-5 space-y-5">
        {/* Title */}
        <div>
          <label className="block text-xs font-medium text-zinc-400 mb-2" htmlFor="video-settings-title">
            {t.videoSettings.titleLabel}
          </label>
          <input
            id="video-settings-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full h-9 px-3 text-sm bg-zinc-800/60 border border-zinc-700/60 rounded-lg text-zinc-200 placeholder-zinc-500 outline-none focus:border-zinc-500 transition-colors"
          />
        </div>

        {/* Category & Visibility */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-2" htmlFor="video-settings-visibility">
              {t.videoSettings.visibilityLabel}
            </label>
            <select
              id="video-settings-visibility"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as AssetVisibility)}
              className="w-full h-9 px-3 text-sm bg-zinc-800/60 border border-zinc-700/60 rounded-lg text-zinc-200 outline-none focus:border-zinc-500 transition-colors"
            >
              {visibilityOptions.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-zinc-900 text-zinc-200">
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-zinc-500 mt-1">
              {visibilityOptions.find((o) => o.value === visibility)?.desc}
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-2" htmlFor="video-settings-category">
              {t.videoSettings.categoryLabel}
            </label>
            <input
              id="video-settings-category"
              type="text"
              maxLength={64}
              list="streamdock-video-categories"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder={t.videoSettings.categoryPlaceholder}
              className="w-full h-9 px-3 text-sm bg-zinc-800/60 border border-zinc-700/60 rounded-lg text-zinc-200 placeholder-zinc-500 outline-none focus:border-zinc-500 transition-colors"
            />
            <datalist id="streamdock-video-categories">
              {SUGGESTED_CATEGORIES.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
          </div>
        </div>

        {/* Price & Tags */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-2" htmlFor="video-settings-price">
              Price (USD)
            </label>
            <input
              id="video-settings-price"
              data-testid="video-settings-price"
              type="number"
              min="0"
              max="9999.99"
              step="0.01"
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              placeholder="0.00 (Free)"
              className="w-full h-9 px-3 text-sm bg-zinc-800/60 border border-zinc-700/60 rounded-lg text-zinc-200 placeholder-zinc-500 outline-none focus:border-zinc-500 transition-colors tabular-nums"
            />
            <p className="text-[11px] text-zinc-500 mt-1">
              Leave blank or 0 for free access
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-2" htmlFor="video-settings-tags">
              Tags
            </label>
            <input
              id="video-settings-tags"
              data-testid="video-settings-tags"
              type="text"
              maxLength={320}
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="Featured, 4K, Tutorial"
              className="w-full h-9 px-3 text-sm bg-zinc-800/60 border border-zinc-700/60 rounded-lg text-zinc-200 placeholder-zinc-500 outline-none focus:border-zinc-500 transition-colors"
            />
            <p className="text-[11px] text-zinc-500 mt-1">
              Comma-separated tags
            </p>
          </div>
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs font-medium text-zinc-400 mb-2">{t.videoSettings.description}</label>
          <RichTextEditor
            value={description}
            onChange={setDescription}
            placeholder={t.videoSettings.descriptionPlaceholder}
            maxLength={2000}
          />
        </div>

        {/* Public page settings */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-500">
              <circle cx="12" cy="12" r="10" />
              <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
            <span className="text-xs font-medium text-zinc-400">{t.videoSettings.publicPage}</span>
          </div>
          <div className="space-y-1">
            <SettingsToggle
              label={t.videoSettings.allowDownload}
              description={t.videoSettings.allowDownloadDesc}
              checked={allowDownload}
              onChange={setAllowDownload}
            />
            <SettingsToggle
              label={t.videoSettings.showTranscript}
              description={t.videoSettings.showTranscriptDesc}
              checked={showTranscript}
              onChange={setShowTranscript}
            />
            <SettingsToggle
              label={t.videoSettings.showChapters}
              description={t.videoSettings.showChaptersDesc}
              checked={showChapters}
              onChange={setShowChapters}
            />
            <SettingsToggle
              label={t.videoSettings.showComments}
              description={t.videoSettings.showCommentsDesc}
              checked={showComments}
              onChange={setShowComments}
            />
          </div>
        </div>

        {/* Error */}
        {error && <p className="text-xs text-red-400" role="alert">{error}</p>}

        {/* Save */}
        <div className="flex justify-end">
          <button
            onClick={handleSave}
            disabled={!hasChanges || saving}
            data-testid="video-settings-save"
            className="h-9 px-4 text-sm font-medium rounded-lg bg-accent-600 text-white hover:bg-accent-500 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {saving ? t.common.saving : t.common.saveChanges}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ─── Toggle sub-component ─────────────────────────────────── */

function SettingsToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-center justify-between gap-4 p-3 rounded-lg hover:bg-zinc-800/40 transition-colors text-left"
    >
      <div className="min-w-0">
        <p className="text-sm text-zinc-200">{label}</p>
        <p className="text-xs text-zinc-500 mt-0.5">{description}</p>
      </div>
      <div
        aria-hidden="true"
        className={`relative shrink-0 w-9 h-5 rounded-full transition-colors ${
          checked ? 'bg-accent-600' : 'bg-zinc-700'
        }`}
      >
        <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-4' : ''
        }`} />
      </div>
    </button>
  );
}
