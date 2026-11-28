import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  fetchAuxiliaryJson,
  fetchComments,
  fetchDownloadUrl,
  fetchPlaybackDetail,
  fetchReactions,
  fetchRelatedVideos,
  formatRelativeTime,
  htmlToCleanText,
  postComment,
  REACTION_LIST,
  toggleReaction,
  type ChapterItem,
  type CommentItem,
  type PlaybackDetail,
  type PublicVideoItem,
  type ReactionKey,
  type TranscriptData,
} from '../lib/api.js';
import { getAnalyticsSessionId } from '../lib/analytics.js';
import { cn } from '../lib/cn.js';
import {
  HISTORY_STORAGE_KEY,
  isVideoUnlocked,
  LIKED_STORAGE_KEY,
  readLibraryEntries,
  readUnlockedIds,
  readViewerIdentity,
  unlockVideoId,
  upsertLibraryEntry,
  WATCH_LATER_STORAGE_KEY,
  writeLibraryEntries,
  writeViewerIdentity,
  type LibraryEntry,
} from '../lib/preferences.js';
import { buildCategoryUrl, buildWatchUrl } from '../lib/router.js';
import { useToast } from '../lib/toast.js';
import {
  AlertIcon,
  Badge,
  BookmarkIcon,
  Button,
  Card,
  Divider,
  DownloadIcon,
  EmptyState,
  formatDuration,
  formatInitials,
  formatPrice,
  formatViews,
  HeartIcon,
  Input,
  LockIcon,
  PlayIcon,
  ShareIcon,
  Skeleton,
} from '../components/ui/index.js';
import { VideoPlayer } from '../components/VideoPlayer.js';

function toggleSavedEntry(
  key: string,
  entry: Omit<LibraryEntry, 'savedAt'>,
): { saved: boolean; persisted: boolean } {
  const existing = readLibraryEntries(key);
  const exists = existing.some((item) => item.playbackId === entry.playbackId);
  const next: LibraryEntry[] = exists
    ? existing.filter((item) => item.playbackId !== entry.playbackId)
    : [{ ...entry, savedAt: Date.now() }, ...existing];
  const persisted = writeLibraryEntries(key, next);
  return { saved: !exists, persisted };
}

export function WatchPage() {
  const { playbackId = '' } = useParams<{ playbackId: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [detail, setDetail] = useState<PlaybackDetail | null>(null);
  const [related, setRelated] = useState<PublicVideoItem[]>([]);
  const [chapters, setChapters] = useState<ChapterItem[]>([]);
  const [transcript, setTranscript] = useState<TranscriptData | null>(null);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [transcriptQuery, setTranscriptQuery] = useState('');
  const [descExpanded, setDescExpanded] = useState(false);

  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentsTotal, setCommentsTotal] = useState(0);
  const [reactionCounts, setReactionCounts] = useState<Record<string, number>>({});
  const [userReactions, setUserReactions] = useState<string[]>([]);
  const [reactingKey, setReactingKey] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [downloading, setDownloading] = useState(false);

  const [liked, setLiked] = useState(false);
  const [savedLater, setSavedLater] = useState(false);
  const [unlocked, setUnlocked] = useState<boolean>(() => isVideoUnlocked(playbackId));
  const [unlockedIds, setUnlockedIds] = useState<Set<string>>(() => readUnlockedIds());
  const [unlocking, setUnlocking] = useState(false);

  // Comment form state
  const savedId = useMemo(() => readViewerIdentity(), []);
  const [authorName, setAuthorName] = useState(savedId?.name ?? '');
  const [authorEmail, setAuthorEmail] = useState(savedId?.email ?? '');
  const [commentBody, setCommentBody] = useState('');
  const [includeTimestamp, setIncludeTimestamp] = useState(true);
  const [submittingComment, setSubmittingComment] = useState(false);

  const sessionId = useMemo(() => getAnalyticsSessionId(playbackId), [playbackId]);

  useEffect(() => {
    setLiked(readLibraryEntries(LIKED_STORAGE_KEY).some((item) => item.playbackId === playbackId));
    setSavedLater(
      readLibraryEntries(WATCH_LATER_STORAGE_KEY).some((item) => item.playbackId === playbackId),
    );
    setUnlocked(isVideoUnlocked(playbackId));
    setUnlockedIds(readUnlockedIds());
    setUnlocking(false);
  }, [playbackId]);

  useEffect(() => {
    if (!playbackId) return;
    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);
    setDetail(null);
    setChapters([]);
    setTranscript(null);
    setRelated([]);
    setComments([]);
    setCommentsTotal(0);
    setReactionCounts({});
    setUserReactions([]);

    fetchPlaybackDetail(playbackId, controller.signal)
      .then((data) => {
        setDetail(data);
        setLoading(false);
        document.title = `${data.title} — StreamDock`;

        upsertLibraryEntry(HISTORY_STORAGE_KEY, {
          playbackId: data.playbackId,
          title: data.title,
          thumbnailUrl: data.thumbnailUrl,
          durationSec: data.durationSec,
          durationLabel: data.durationLabel ?? null,
          qualityLabel: data.qualityLabel ?? null,
          category: data.category ?? null,
          channelName: data.channelName ?? null,
          viewsCount: data.views ?? null,
          rating: data.rating ?? null,
          timeAgo: data.timeAgoLabel ?? null,
          price: data.price ?? null,
          paid: data.paid ?? null,
        });

        if (data.ai?.chaptersUrl && data.publicSettings?.showChapters !== false) {
          fetchAuxiliaryJson<{ chapters?: ChapterItem[] }>(data.ai.chaptersUrl, controller.signal)
            .then((res) => setChapters(Array.isArray(res.chapters) ? res.chapters : []))
            .catch(() => {});
        }
        if (data.ai?.transcriptUrl && data.publicSettings?.showTranscript !== false) {
          fetchAuxiliaryJson<TranscriptData>(data.ai.transcriptUrl, controller.signal)
            .then((res) => setTranscript(res))
            .catch(() => {});
        }

        fetchRelatedVideos(playbackId, 8, controller.signal)
          .then(setRelated)
          .catch(() => {});

        fetchComments(playbackId, 50, 0, controller.signal)
          .then((res) => {
            setComments(res.comments);
            setCommentsTotal(res.total);
          })
          .catch(() => {});

        fetchReactions(playbackId, sessionId, controller.signal)
          .then((res) => {
            setReactionCounts(res.counts);
            setUserReactions(res.userReactions);
          })
          .catch(() => {});
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : 'Video not available';
        setErrorMsg(msg);
        setLoading(false);
      });

    return () => controller.abort();
  }, [playbackId, sessionId, reloadNonce]);

  const seekTo = useCallback((sec: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, sec);
    el.play().catch(() => {});
  }, []);

  const buildEntryPayload = (d: PlaybackDetail): Omit<LibraryEntry, 'savedAt'> => ({
    playbackId: d.playbackId,
    title: d.title,
    thumbnailUrl: d.thumbnailUrl,
    durationSec: d.durationSec,
    durationLabel: d.durationLabel ?? null,
    qualityLabel: d.qualityLabel ?? null,
    category: d.category ?? null,
    channelName: d.channelName ?? null,
    viewsCount: d.views ?? null,
    rating: d.rating ?? null,
    timeAgo: d.timeAgoLabel ?? null,
    price: d.price ?? null,
    paid: d.paid ?? null,
  });

  const handleToggleLike = () => {
    if (!detail) return;
    const result = toggleSavedEntry(LIKED_STORAGE_KEY, buildEntryPayload(detail));
    if (!result.persisted) {
      showToast('Failed to update liked videos', 'error');
      return;
    }
    setLiked(result.saved);
    showToast(result.saved ? 'Added to Liked Videos' : 'Removed from Liked Videos', 'success');
  };

  const handleToggleWatchLater = () => {
    if (!detail) return;
    const result = toggleSavedEntry(WATCH_LATER_STORAGE_KEY, buildEntryPayload(detail));
    if (!result.persisted) {
      showToast('Failed to update Watch Later', 'error');
      return;
    }
    setSavedLater(result.saved);
    showToast(result.saved ? 'Saved to Watch Later' : 'Removed from Watch Later', 'success');
  };

  const handleUnlock = () => {
    if (!detail || unlocked || unlocking) return;
    setUnlocking(true);
    window.setTimeout(() => {
      unlockVideoId(detail.playbackId);
      setUnlocked(true);
      setUnlockedIds(readUnlockedIds());
      setUnlocking(false);
      const shortTitle =
        detail.title.length > 28 ? `${detail.title.slice(0, 28)}…` : detail.title;
      showToast(`"${shortTitle}" unlocked!`, 'success');
      window.setTimeout(() => {
        videoRef.current?.play().catch(() => {});
      }, 60);
    }, 650);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('Video link copied', 'success');
    } catch {
      showToast('Unable to copy link', 'error');
    }
  };

  const handleDownload = async () => {
    if (!detail || downloading) return;
    setDownloading(true);
    try {
      const downloadUrl = await fetchDownloadUrl(detail.playbackId);
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = `${detail.title || detail.playbackId}.mp4`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      showToast('Download started', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Download failed';
      showToast(msg, 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handleReaction = async (emoji: ReactionKey) => {
    if (!detail || reactingKey) return;
    setReactingKey(emoji);
    try {
      const res = await toggleReaction(detail.playbackId, emoji, sessionId);
      setReactionCounts(res.counts);
      setUserReactions(res.userReactions);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update reaction';
      showToast(msg, 'error');
    } finally {
      setReactingKey(null);
    }
  };

  const handleCommentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || submittingComment) return;
    const cleanName = authorName.trim();
    const cleanEmail = authorEmail.trim();
    const cleanBody = commentBody.trim();
    if (!cleanName || !cleanEmail || !cleanBody) {
      showToast('Name, email, and comment are required', 'error');
      return;
    }

    setSubmittingComment(true);
    try {
      const timestampSec =
        includeTimestamp && videoRef.current
          ? Math.floor(videoRef.current.currentTime || 0)
          : undefined;
      const created = await postComment(detail.playbackId, {
        authorName: cleanName,
        authorEmail: cleanEmail,
        body: cleanBody,
        timestampSec,
      });
      writeViewerIdentity({ name: cleanName, email: cleanEmail });
      setComments((prev) => [created, ...prev]);
      setCommentsTotal((c) => c + 1);
      setCommentBody('');
      showToast('Comment posted', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to post comment';
      showToast(msg, 'error');
    } finally {
      setSubmittingComment(false);
    }
  };

  const cleanDescription = useMemo(
    () => htmlToCleanText(detail?.description),
    [detail?.description],
  );

  const filteredTranscript = useMemo(() => {
    if (!transcript) return [];
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return transcript.segments;
    return transcript.segments.filter((seg) => seg.text.toLowerCase().includes(q));
  }, [transcript, transcriptQuery]);

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4" data-testid="watch-loading">
        <div className="lg:col-span-2 space-y-3">
          <Skeleton className="aspect-video w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
        <div className="space-y-2">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      </div>
    );
  }

  if (errorMsg || !detail) {
    return (
      <div data-testid="watch-error">
        <EmptyState
          icon={<AlertIcon />}
          title={errorMsg || 'Video not found'}
          action={
            <>
              <Button variant="secondary" size="sm" onClick={() => setReloadNonce((n) => n + 1)}>
                Retry
              </Button>
              <Link to="/">
                <Button variant="primary" size="sm">
                  Back to Home
                </Button>
              </Link>
            </>
          }
        />
      </div>
    );
  }

  const isPaid = Boolean(detail.paid || (typeof detail.price === 'number' && detail.price > 0));
  const isLocked = isPaid && !unlocked;
  const ratingVal = typeof detail.rating === 'number' ? detail.rating : 96;
  const dislikeVal = Math.max(0, 100 - ratingVal);
  const viewsVal = typeof detail.views === 'number' ? detail.views : 0;
  const likeCountLabel = formatViews(Math.round(viewsVal * (ratingVal / 100))).replace(' views', '');
  const timeLabel = detail.timeAgoLabel || formatRelativeTime(detail.createdAt);
  const qualityLabel = detail.qualityLabel || 'HD';
  const channelName = detail.channelName || 'StreamDock';
  const tags = Array.isArray(detail.tags) && detail.tags.length > 0
    ? detail.tags
    : detail.category
      ? [detail.category]
      : ['Featured'];

  const allowDownload = detail.publicSettings?.allowDownload === true;
  const showComments = detail.publicSettings?.showComments !== false;
  const hasChapters = chapters.length > 0 && detail.publicSettings?.showChapters !== false;
  const hasTranscript = transcript !== null && detail.publicSettings?.showTranscript !== false;

  return (
    <div
      className="mx-auto max-w-6xl bg-[var(--sd-bg)] rounded-[var(--sd-radius-lg)] border border-[var(--sd-border)] overflow-hidden"
      data-testid="watch-page"
    >
      {/* Top Now Playing Header Bar */}
      <div className="flex items-center justify-between px-4 h-12 border-b border-[var(--sd-border)] bg-[var(--sd-surface)]">
        <span className="text-[10px] uppercase tracking-[0.18em] text-[var(--sd-text-subtle)] font-semibold">
          Now Playing
        </span>
        <button
          type="button"
          onClick={() => navigate('/')}
          aria-label="Close player"
          data-testid="close-player-btn"
          className="w-8 h-8 rounded-[var(--sd-radius-md)] grid place-items-center text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)] transition-colors cursor-pointer"
        >
          ×
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 p-3 sm:p-4">
        {/* Left Player + Metadata Column */}
        <div className="lg:col-span-2 space-y-3 min-w-0">
          <div className="relative rounded-[var(--sd-radius-lg)] overflow-hidden bg-black border border-[var(--sd-border)]">
            {isLocked ? (
              <div className="relative aspect-video w-full bg-black">
                {detail.thumbnailUrl && (
                  <img
                    src={detail.thumbnailUrl}
                    alt={detail.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover opacity-25"
                  />
                )}
                {/* PAYWALL OVERLAY */}
                <div
                  id="paywall"
                  data-testid="paywall-overlay"
                  className="absolute inset-0 z-10 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center text-center gap-3 p-5"
                >
                  <div className="sd-lock-pulse w-14 h-14 rounded-[var(--sd-radius-lg)] bg-amber-400/15 border border-amber-400/40 grid place-items-center text-amber-400">
                    <LockIcon />
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.2em] text-amber-400/85 font-semibold">
                      Premium Video
                    </p>
                    <p id="paywallPrice" className="text-3xl font-semibold text-amber-400 mt-1">
                      {formatPrice(detail.price)}
                    </p>
                  </div>
                  <button
                    id="unlockBtn"
                    type="button"
                    disabled={unlocking}
                    onClick={handleUnlock}
                    data-testid="unlock-video-btn"
                    className="h-10 px-6 rounded-[var(--sd-radius-lg)] bg-amber-400 text-[#0f0f0f] text-xs font-semibold hover:bg-amber-300 disabled:opacity-65 transition-colors inline-flex items-center gap-2 cursor-pointer"
                  >
                    {unlocking ? 'Processing…' : 'Unlock Now'}
                  </button>
                  <p className="text-[10px] text-neutral-400">One-time purchase • Lifetime access</p>
                </div>
              </div>
            ) : (
              <VideoPlayer
                url={detail.manifestUrl}
                poster={detail.thumbnailUrl}
                playbackId={detail.playbackId}
                owner={Boolean(detail.canEdit)}
                subtitlesUrl={hasTranscript ? detail.ai?.subtitlesUrl : null}
                language={detail.ai?.language}
                externalVideoRef={videoRef}
                onPlaybackError={(msg) => showToast(msg, 'error')}
              />
            )}
          </div>

          {/* Title & Status Badge Row */}
          <div>
            <h1 id="mTitle" className="text-[15px] sm:text-lg font-semibold leading-snug text-[var(--sd-text)]">
              {detail.title}
            </h1>

            <div id="mBadgeRow" className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {!isPaid ? (
                <span className="px-2 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-success-soft)] text-[var(--sd-success-text)] border border-[var(--sd-success)]/30 text-[10px] font-semibold tracking-wide">
                  FREE
                </span>
              ) : unlocked ? (
                <span className="px-2 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-success-soft)] text-[var(--sd-success-text)] border border-[var(--sd-success)]/30 text-[10px] font-semibold tracking-wide">
                  UNLOCKED • {formatPrice(detail.price)}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-warning-soft)] text-[var(--sd-warning-text)] border border-[var(--sd-warning)]/30 text-[10px] font-semibold tracking-wide">
                  PREMIUM • {formatPrice(detail.price)}
                </span>
              )}

              {typeof detail.durationSec === 'number' && detail.durationSec > 0 && (
                <Badge variant="neutral">
                  {detail.durationLabel || formatDuration(detail.durationSec)}
                </Badge>
              )}
            </div>
          </div>

          {/* Channel & Primary Actions Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <span
                id="mAvatar"
                className="w-7 h-7 rounded-[var(--sd-radius-md)] bg-[var(--sd-accent)] text-[var(--sd-accent-text)] grid place-items-center text-[10px] font-semibold shrink-0"
              >
                {formatInitials(channelName)}
              </span>
              <div className="min-w-0">
                <p id="mChannel" className="text-xs font-semibold text-[var(--sd-text)] truncate">
                  {channelName}
                </p>
                <p id="mMeta" className="text-[11px] text-[var(--sd-text-subtle)] truncate">
                  {formatViews(viewsVal)}
                  {timeLabel ? ` • ${timeLabel}` : ''}
                  {qualityLabel ? ` • ${qualityLabel}` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                id="likeBtn"
                type="button"
                onClick={handleToggleLike}
                data-testid="watch-like-btn"
                className={cn(
                  'h-8 px-3 rounded-[var(--sd-radius-md)] border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                  liked
                    ? 'bg-[var(--sd-accent-soft)] text-[var(--sd-accent)] border-[var(--sd-accent)]'
                    : 'bg-[var(--sd-surface)] text-[var(--sd-text)] border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)]',
                )}
              >
                <HeartIcon className="w-3.5 h-3.5" />
                <span id="mLikeCount">{liked ? `Liked (${likeCountLabel})` : likeCountLabel}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleWatchLater}
                data-testid="watch-later-btn"
                className={cn(
                  'h-8 px-3 rounded-[var(--sd-radius-md)] border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                  savedLater
                    ? 'bg-[var(--sd-accent-soft)] text-[var(--sd-accent)] border-[var(--sd-accent)]'
                    : 'bg-[var(--sd-surface)] text-[var(--sd-text)] border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)]',
                )}
              >
                <BookmarkIcon className="w-3.5 h-3.5" />
                <span>{savedLater ? 'Saved' : 'Save'}</span>
              </button>

              {allowDownload && !isLocked && (
                <button
                  type="button"
                  disabled={downloading}
                  onClick={handleDownload}
                  data-testid="watch-download-btn"
                  className="h-8 px-3 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface)] border border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] text-[11px] font-semibold text-[var(--sd-text)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <DownloadIcon className="w-3.5 h-3.5" />
                  <span>{downloading ? 'Preparing…' : 'Download'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCopyLink}
                className="h-8 px-3 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface)] border border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] text-[11px] font-semibold text-[var(--sd-text)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ShareIcon className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
            </div>
          </div>

          {/* Rating Progress Bar */}
          <div className="flex items-center gap-2.5" data-testid="rating-bar">
            <span id="mLike" className="text-[11px] font-semibold text-[var(--sd-text)] w-9 text-right">
              {ratingVal}%
            </span>
            <div className="flex-1 h-1.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-surface-hover)] overflow-hidden">
              <div
                id="mBar"
                className="h-full bg-[var(--sd-accent)] transition-all duration-500"
                style={{ width: `${ratingVal}%` }}
              />
            </div>
            <span id="mDislike" className="text-[11px] text-[var(--sd-text-subtle)] w-9">
              {dislikeVal}%
            </span>
          </div>

          {/* Tags Row */}
          <div id="mTags" className="flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <Link
                key={tag}
                to={buildCategoryUrl(tag)}
                className="px-2 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-surface)] border border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] text-[10px] font-semibold text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] transition-colors"
              >
                #{tag}
              </Link>
            ))}
          </div>

          {/* Live Reactions & Description */}
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5" data-testid="reactions-bar">
              {REACTION_LIST.map((r) => {
                const count = reactionCounts[r.key] ?? 0;
                const active = userReactions.includes(r.key);
                return (
                  <Button
                    key={r.key}
                    variant="secondary"
                    size="sm"
                    active={active}
                    disabled={reactingKey === r.key}
                    onClick={() => handleReaction(r.key)}
                    aria-label={r.label}
                  >
                    <span>{r.symbol}</span>
                    {count > 0 && <span className="text-[11px]">{count}</span>}
                  </Button>
                );
              })}
            </div>

            {cleanDescription && (
              <>
                <Divider />
                <div className="space-y-1.5">
                  <p
                    className={`text-xs text-[var(--sd-text-muted)] whitespace-pre-line leading-relaxed ${
                      !descExpanded ? 'line-clamp-2' : ''
                    }`}
                  >
                    {cleanDescription}
                  </p>
                  {cleanDescription.length > 140 && (
                    <button
                      type="button"
                      onClick={() => setDescExpanded((v) => !v)}
                      className="text-xs font-medium text-[var(--sd-accent)] hover:underline cursor-pointer"
                    >
                      {descExpanded ? 'Show less' : 'Show more'}
                    </button>
                  )}
                </div>
              </>
            )}
          </Card>

          {hasChapters && (
            <Card className="space-y-2" data-testid="chapters-panel">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-medium uppercase tracking-wide text-[var(--sd-text-muted)]">
                  Chapters
                </h2>
                <Badge variant="neutral">{chapters.length}</Badge>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {chapters.map((ch, idx) => (
                  <button
                    key={`${ch.startTime}-${idx}`}
                    type="button"
                    onClick={() => seekTo(ch.startTime)}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-surface-muted)] hover:bg-[var(--sd-surface-hover)] border border-[var(--sd-border)] text-left cursor-pointer transition-colors"
                  >
                    <span className="text-xs text-[var(--sd-text)] truncate">{ch.title}</span>
                    <span className="text-[11px] text-[var(--sd-accent)] shrink-0">
                      {formatDuration(ch.startTime)}
                    </span>
                  </button>
                ))}
              </div>
            </Card>
          )}

          {hasTranscript && (
            <Card className="space-y-2" data-testid="transcript-panel">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setTranscriptOpen((v) => !v)}
                  className="text-xs font-medium uppercase tracking-wide text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] cursor-pointer"
                >
                  {transcriptOpen ? 'Hide Transcript' : 'Show Transcript'}
                </button>
                <Badge variant="neutral">{transcript.segments.length}</Badge>
              </div>

              {transcriptOpen && (
                <div className="space-y-2">
                  <Input
                    type="search"
                    placeholder="Search transcript..."
                    value={transcriptQuery}
                    onChange={(e) => setTranscriptQuery(e.target.value)}
                  />
                  <div className="max-h-60 overflow-y-auto space-y-1">
                    {filteredTranscript.map((seg) => (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => seekTo(seg.start)}
                        className="w-full flex items-start gap-2.5 px-2 py-1 rounded-[var(--sd-radius-sm)] hover:bg-[var(--sd-surface-hover)] text-left cursor-pointer"
                      >
                        <span className="text-[11px] text-[var(--sd-accent)] shrink-0 pt-0.5">
                          {formatDuration(seg.start)}
                        </span>
                        <span className="text-xs text-[var(--sd-text-muted)]">{seg.text}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          )}

          {showComments && (
            <Card className="space-y-3" data-testid="comments-section">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-medium uppercase tracking-wide text-[var(--sd-text-muted)]">
                  Comments
                </h2>
                <Badge variant="neutral">{commentsTotal}</Badge>
              </div>

              <form onSubmit={handleCommentSubmit} className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    type="text"
                    placeholder="Your name"
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    required
                  />
                  <Input
                    type="email"
                    placeholder="Email"
                    value={authorEmail}
                    onChange={(e) => setAuthorEmail(e.target.value)}
                    required
                  />
                </div>
                <textarea
                  rows={2}
                  placeholder="Write a comment..."
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  required
                  className="w-full p-2.5 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface)] border border-[var(--sd-border)] text-[13px] text-[var(--sd-text)] placeholder:text-[var(--sd-text-subtle)] outline-none focus:border-[var(--sd-accent)] resize-y"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[var(--sd-text-muted)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeTimestamp}
                      onChange={(e) => setIncludeTimestamp(e.target.checked)}
                      className="accent-[var(--sd-accent)]"
                    />
                    <span>Include timestamp</span>
                  </label>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={submittingComment}
                    data-testid="submit-comment-btn"
                  >
                    {submittingComment ? 'Posting...' : 'Post Comment'}
                  </Button>
                </div>
              </form>

              <Divider />

              {comments.length === 0 ? (
                <p className="text-xs text-[var(--sd-text-subtle)] py-2">No comments yet</p>
              ) : (
                <div className="space-y-2.5">
                  {comments.map((c) => (
                    <div
                      key={c.id}
                      className="p-2.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-surface-muted)] border border-[var(--sd-border)] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[var(--sd-text)]">{c.authorName}</span>
                        <div className="flex items-center gap-2">
                          {c.timestampSec !== null && (
                            <button
                              type="button"
                              onClick={() => seekTo(c.timestampSec!)}
                              className="text-[11px] text-[var(--sd-accent)] hover:underline cursor-pointer"
                            >
                              {formatDuration(c.timestampSec)}
                            </button>
                          )}
                          <span className="text-[11px] text-[var(--sd-text-subtle)]">
                            {formatRelativeTime(c.createdAt)}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-[var(--sd-text-muted)] whitespace-pre-wrap">{c.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>

        {/* Right Related Videos Column */}
        <aside className="min-w-0" data-testid="related-sidebar">
          <h3 className="text-[11px] uppercase tracking-[0.16em] text-[var(--sd-text-subtle)] font-semibold mb-2">
            Related Videos
          </h3>

          {related.length === 0 ? (
            <EmptyState title="No related videos" />
          ) : (
            <div id="related" className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {related.map((item) => {
                const relPaid = Boolean(item.paid || (typeof item.price === 'number' && item.price > 0));
                const relUnlocked = unlockedIds.has(item.playbackId);
                const relDur =
                  item.durationLabel ||
                  (typeof item.durationSec === 'number' && item.durationSec > 0
                    ? formatDuration(item.durationSec)
                    : null);
                const relTime = item.timeAgoLabel || formatRelativeTime(item.createdAt);

                return (
                  <Link
                    key={item.playbackId}
                    to={buildWatchUrl(item.playbackId)}
                    data-rel={item.playbackId}
                    className="w-full flex gap-2 text-left group/rel p-1 rounded-[var(--sd-radius-md)] hover:bg-[var(--sd-surface)] transition-colors"
                  >
                    <div className="relative w-[104px] shrink-0 aspect-video rounded-[var(--sd-radius-md)] overflow-hidden bg-[var(--sd-surface)] border border-[var(--sd-border)]">
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-opacity group-hover/rel:opacity-75"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[var(--sd-text-subtle)]">
                          <PlayIcon className="w-3.5 h-3.5" />
                        </div>
                      )}
                      {relDur && (
                        <span className="absolute bottom-0.5 right-0.5 px-1 rounded-[var(--sd-radius-sm)] bg-black/85 text-white text-[9px] font-semibold">
                          {relDur}
                        </span>
                      )}
                      {relPaid && !relUnlocked && (
                        <span className="absolute top-0.5 right-0.5 px-1 rounded-[var(--sd-radius-sm)] bg-[var(--sd-warning)] text-[#0f0f0f] text-[8px] font-semibold">
                          {formatPrice(item.price)}
                        </span>
                      )}
                      {relPaid && relUnlocked && (
                        <span className="absolute top-0.5 right-0.5 px-1 rounded-[var(--sd-radius-sm)] bg-[var(--sd-success)] text-white text-[8px] font-semibold">
                          ✓
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 py-0.5">
                      <p className="text-xs font-semibold leading-snug line-clamp-2 text-[var(--sd-text)] group-hover/rel:text-[var(--sd-accent)] transition-colors">
                        {item.title}
                      </p>
                      <p className="text-[10px] text-[var(--sd-text-muted)] mt-1 truncate">
                        {item.channelName || 'StreamDock'}
                      </p>
                      <p className="text-[10px] text-[var(--sd-text-subtle)] truncate">
                        {formatViews(item.views)}
                        {relTime ? ` • ${relTime}` : ''}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
