import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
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
import {
  HISTORY_STORAGE_KEY,
  LIKED_STORAGE_KEY,
  readLibraryEntries,
  readViewerIdentity,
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
  formatViews,
  HeartIcon,
  Input,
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
          category: data.category ?? null,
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

  const handleToggleLike = () => {
    if (!detail) return;
    const result = toggleSavedEntry(LIKED_STORAGE_KEY, {
      playbackId: detail.playbackId,
      title: detail.title,
      thumbnailUrl: detail.thumbnailUrl,
      durationSec: detail.durationSec,
      category: detail.category ?? null,
    });
    if (!result.persisted) {
      showToast('Failed to update liked videos', 'error');
      return;
    }
    setLiked(result.saved);
    showToast(result.saved ? 'Added to Liked Videos' : 'Removed from Liked Videos', 'success');
  };

  const handleToggleWatchLater = () => {
    if (!detail) return;
    const result = toggleSavedEntry(WATCH_LATER_STORAGE_KEY, {
      playbackId: detail.playbackId,
      title: detail.title,
      thumbnailUrl: detail.thumbnailUrl,
      durationSec: detail.durationSec,
      category: detail.category ?? null,
    });
    if (!result.persisted) {
      showToast('Failed to update Watch Later', 'error');
      return;
    }
    setSavedLater(result.saved);
    showToast(result.saved ? 'Saved to Watch Later' : 'Removed from Watch Later', 'success');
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

  const allowDownload = detail.publicSettings?.allowDownload === true;
  const showComments = detail.publicSettings?.showComments !== false;
  const hasChapters = chapters.length > 0 && detail.publicSettings?.showChapters !== false;
  const hasTranscript = transcript !== null && detail.publicSettings?.showTranscript !== false;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4" data-testid="watch-page">
      <div className="lg:col-span-2 space-y-3 min-w-0">
        <VideoPlayer
          url={detail.manifestUrl}
          poster={detail.thumbnailUrl}
          playbackId={detail.playbackId}
          owner={Boolean(detail.canEdit)}
          subtitlesUrl={hasTranscript ? detail.ai?.subtitlesUrl : null}
          language={detail.ai?.language}
          externalVideoRef={videoRef}
          onPlaybackError={(msg) => showToast(msg, 'error')}
          rightControls={
            <>
              <Button
                variant="secondary"
                size="sm"
                active={liked}
                onClick={handleToggleLike}
                data-testid="watch-like-btn"
              >
                <HeartIcon />
                <span>{liked ? 'Liked' : 'Like'}</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                active={savedLater}
                onClick={handleToggleWatchLater}
                data-testid="watch-later-btn"
              >
                <BookmarkIcon />
                <span>{savedLater ? 'Saved' : 'Watch Later'}</span>
              </Button>
              {allowDownload && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={downloading}
                  onClick={handleDownload}
                  data-testid="watch-download-btn"
                >
                  <DownloadIcon />
                  <span>{downloading ? 'Preparing...' : 'Download'}</span>
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={handleCopyLink}>
                <ShareIcon />
                <span>Share</span>
              </Button>
            </>
          }
        />

        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-base font-medium text-[var(--sd-text)]">{detail.title}</h1>
            <div className="flex items-center gap-1.5">
              {detail.category && (
                <Link to={buildCategoryUrl(detail.category)}>
                  <Badge variant="accent">{detail.category}</Badge>
                </Link>
              )}
              {typeof detail.durationSec === 'number' && detail.durationSec > 0 && (
                <Badge variant="neutral">{formatDuration(detail.durationSec)}</Badge>
              )}
            </div>
          </div>

          {/* Live Reactions Bar */}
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

      {/* Related Videos Column */}
      <aside className="space-y-3 min-w-0" data-testid="related-sidebar">
        <Card className="flex items-center justify-between">
          <h2 className="text-xs font-medium uppercase tracking-wide text-[var(--sd-text-muted)]">
            Related Videos
          </h2>
          <Badge variant="neutral">{related.length}</Badge>
        </Card>

        {related.length === 0 ? (
          <EmptyState title="No related videos" />
        ) : (
          <div className="space-y-2">
            {related.map((item) => (
              <Link
                key={item.playbackId}
                to={buildWatchUrl(item.playbackId)}
                className="group flex gap-2.5 p-2 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface)] border border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] hover:border-[var(--sd-border-strong)] transition-colors"
              >
                <div className="relative w-28 aspect-video shrink-0 rounded-[var(--sd-radius-sm)] overflow-hidden bg-[var(--sd-surface-muted)]">
                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[var(--sd-text-subtle)]">
                      <PlayIcon className="w-3.5 h-3.5" />
                    </div>
                  )}
                  {typeof item.durationSec === 'number' && item.durationSec > 0 && (
                    <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-media-scrim)] text-[var(--sd-media-text)] text-[10px] font-medium">
                      {formatDuration(item.durationSec)}
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-medium text-[var(--sd-text)] group-hover:text-[var(--sd-accent)] line-clamp-2">
                    {item.title}
                  </p>
                  <p className="text-[11px] text-[var(--sd-text-muted)] truncate">
                    {formatViews(item.views)} · {formatRelativeTime(item.createdAt)}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}
