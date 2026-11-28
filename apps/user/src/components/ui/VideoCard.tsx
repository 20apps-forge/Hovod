import { useState } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/cn.js';
import { buildWatchUrl } from '../../lib/router.js';
import { PlayIcon } from './Icon.js';
import { Skeleton } from './Skeleton.js';

export interface VideoCardItem {
  playbackId: string;
  title: string;
  thumbnailUrl?: string | null;
  durationSec?: number | null;
  durationLabel?: string | null;
  qualityLabel?: string | null;
  category?: string | null;
  viewsCount?: number | null;
  rating?: number | null;
  timeAgo?: string | null;
  channelName?: string | null;
  price?: number | null;
  paid?: boolean | null;
  unlocked?: boolean | null;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatViews(views: number | null | undefined): string {
  const n = views ?? 0;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K views`;
  return `${n} views`;
}

export function formatPrice(price: number | null | undefined): string {
  const p = typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : 0;
  return `$${p.toFixed(2)}`;
}

export function formatInitials(name: string | null | undefined): string {
  const clean = (name || 'SD').replace(/[^A-Za-z0-9]/g, '');
  return (clean.slice(0, 2) || 'SD').toUpperCase();
}

export function VideoCard({ item, className }: { item: VideoCardItem; className?: string }) {
  const [imgError, setImgError] = useState(false);
  const isPaid = Boolean(item.paid || (typeof item.price === 'number' && item.price > 0));
  const isUnlocked = Boolean(item.unlocked);
  const quality = item.qualityLabel || 'HD';
  const is4K = quality.toUpperCase() === '4K';
  const durationText =
    item.durationLabel ||
    (typeof item.durationSec === 'number' && item.durationSec > 0
      ? formatDuration(item.durationSec)
      : null);
  const ratingVal = typeof item.rating === 'number' && Number.isFinite(item.rating) ? item.rating : null;

  return (
    <Link
      to={buildWatchUrl(item.playbackId)}
      data-id={item.playbackId}
      className={cn('group block cursor-pointer select-none min-w-0', className)}
    >
      <div className="relative aspect-video rounded-[var(--sd-radius-lg)] overflow-hidden bg-[var(--sd-surface)] border border-[var(--sd-border)]">
        {item.thumbnailUrl && !imgError ? (
          <img
            src={item.thumbnailUrl}
            alt={item.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.08]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-[var(--sd-surface-muted)] text-[var(--sd-text-subtle)] p-3 text-center">
            <PlayIcon className="w-5 h-5 text-[var(--sd-accent)]" />
            <span className="text-[11px] font-medium text-[var(--sd-text-muted)] line-clamp-1">
              {item.channelName || 'StreamDock'}
            </span>
          </div>
        )}

        {/* Hover scrim + centered crimson play button */}
        <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
        <div className="absolute inset-0 grid place-items-center opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100 transition-all duration-200">
          <span className="w-11 h-11 rounded-[var(--sd-radius-lg)] bg-[var(--sd-accent)] grid place-items-center text-[var(--sd-accent-text)]">
            <PlayIcon className="w-4 h-4 translate-x-[1px]" />
          </span>
        </div>

        {/* Top-left quality badge */}
        <span
          className={cn(
            'absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-[var(--sd-radius-sm)] text-[10px] font-semibold tracking-wide text-white',
            is4K ? 'bg-[var(--sd-accent)]' : 'bg-black/85',
          )}
        >
          {quality}
        </span>

        {/* Top-right price/access badge */}
        {!isPaid ? (
          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-success)] text-white text-[10px] font-semibold tracking-wide">
            FREE
          </span>
        ) : isUnlocked ? (
          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-success)] text-white text-[10px] font-semibold tracking-wide tabular-nums">
            ✓ {formatPrice(item.price)}
          </span>
        ) : (
          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-warning)] text-[#0f0f0f] text-[10px] font-semibold tracking-wide tabular-nums">
            {formatPrice(item.price)}
          </span>
        )}

        {/* Bottom-right duration badge */}
        {durationText && (
          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-[var(--sd-radius-sm)] bg-black/85 text-white text-[10px] font-semibold tracking-wide tabular-nums">
            {durationText}
          </span>
        )}
      </div>

      <h3 className="mt-1.5 sm:mt-2 text-xs sm:text-[13px] font-semibold leading-snug line-clamp-2 text-[var(--sd-text)] group-hover:text-[var(--sd-accent)] transition-colors">
        {item.title}
      </h3>

      <div className="mt-1 flex items-center gap-1 sm:gap-1.5 text-[10.5px] sm:text-[11px] text-[var(--sd-text-muted)] tabular-nums">
        <span className="truncate">{formatViews(item.viewsCount)}</span>
        {ratingVal !== null && (
          <>
            <span className="opacity-40">•</span>
            <span className="shrink-0">{ratingVal}%</span>
          </>
        )}
        {item.timeAgo && (
          <>
            <span className="opacity-40">•</span>
            <span className="whitespace-nowrap shrink-0">{item.timeAgo}</span>
          </>
        )}
      </div>
    </Link>
  );
}

export function VideoCardSkeleton() {
  return (
    <div className="min-w-0">
      <Skeleton className="aspect-video w-full" />
      <Skeleton className="mt-2 h-3.5 w-4/5" />
      <Skeleton className="mt-1.5 h-3 w-1/2" />
    </div>
  );
}
