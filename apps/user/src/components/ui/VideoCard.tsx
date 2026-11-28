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
  qualityLabel?: string | null;
  category?: string | null;
  viewsCount?: number | null;
  timeAgo?: string | null;
  channelName?: string | null;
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

export function VideoCard({ item, className }: { item: VideoCardItem; className?: string }) {
  return (
    <Link to={buildWatchUrl(item.playbackId)} className={cn('group block min-w-0', className)}>
      <div className="relative aspect-video rounded-[var(--sd-radius-md)] overflow-hidden bg-[var(--sd-surface-muted)] border border-[var(--sd-border)] transition-colors group-hover:border-[var(--sd-border-strong)]">
        {item.thumbnailUrl ? (
          <img
            src={item.thumbnailUrl}
            alt={item.title}
            loading="lazy"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[var(--sd-text-subtle)]">
            <PlayIcon className="w-5 h-5" />
          </div>
        )}

        {item.qualityLabel && (
          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-media-scrim)] text-[var(--sd-media-text)] text-[10px] font-medium">
            {item.qualityLabel}
          </span>
        )}

        {item.category && (
          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-media-scrim)] text-[var(--sd-media-text)] text-[10px] font-medium">
            {item.category}
          </span>
        )}

        {typeof item.durationSec === 'number' && item.durationSec > 0 && (
          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-media-scrim)] text-[var(--sd-media-text)] text-[10px] font-medium">
            {formatDuration(item.durationSec)}
          </span>
        )}
      </div>

      <h3 className="mt-1.5 text-[13px] font-medium leading-snug line-clamp-2 text-[var(--sd-text)] group-hover:text-[var(--sd-accent)] transition-colors">
        {item.title}
      </h3>

      <p className="mt-0.5 text-[11px] text-[var(--sd-text-muted)] truncate">
        {item.channelName ? `${item.channelName} · ` : ''}
        {formatViews(item.viewsCount)}
        {item.timeAgo ? ` · ${item.timeAgo}` : ''}
      </p>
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
