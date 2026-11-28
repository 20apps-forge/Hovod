const API_BASE = ((import.meta as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');
const HEARTBEAT_INTERVAL = 10_000;
const BATCH_FLUSH_INTERVAL = 15_000;
const BATCH_MAX_SIZE = 20;
const SESSION_IDLE_MS = 30 * 60 * 1000;
const SESSION_KEY_PREFIX = 'streamdock_session:';
const VIEWER_KEY = 'streamdock_viewer';
const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

type AnalyticsEventType =
  | 'view_start'
  | 'heartbeat'
  | 'pause'
  | 'seek'
  | 'quality_change'
  | 'buffer_start'
  | 'buffer_end'
  | 'error'
  | 'view_end';

interface AnalyticsEventPayload {
  sessionId: string;
  playbackId: string;
  viewerId?: string;
  type: AnalyticsEventType;
  timestamp: number;
  currentTime?: number;
  duration?: number;
  watchedMs?: number;
  qualityHeight?: number;
  bufferMs?: number;
  errorMessage?: string;
  referrer?: string;
  playerType: 'watch';
  owner?: boolean;
}

function randomId(length = 20): string {
  const arr = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr, (b) => ID_CHARS[b % ID_CHARS.length]).join('');
}

function readStorage(kind: 'sessionStorage' | 'localStorage', key: string): string | null {
  try {
    return window[kind].getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(kind: 'sessionStorage' | 'localStorage', key: string, value: string): void {
  try {
    window[kind].setItem(key, value);
  } catch {
    /* ignore quota/private-mode storage failure */
  }
}

export function getViewerId(): string {
  const existing = readStorage('localStorage', VIEWER_KEY);
  if (existing && /^[A-Za-z0-9_-]{8,40}$/.test(existing)) return existing;
  const id = randomId();
  writeStorage('localStorage', VIEWER_KEY, id);
  return id;
}

export function getAnalyticsSessionId(playbackId: string, now = Date.now()): string {
  const key = `${SESSION_KEY_PREFIX}${playbackId}`;
  const raw = readStorage('sessionStorage', key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { id?: unknown; at?: unknown };
      if (
        typeof parsed.id === 'string' &&
        /^[A-Za-z0-9_-]{8,40}$/.test(parsed.id) &&
        typeof parsed.at === 'number' &&
        now - parsed.at < SESSION_IDLE_MS
      ) {
        writeStorage('sessionStorage', key, JSON.stringify({ id: parsed.id, at: now }));
        return parsed.id;
      }
    } catch {
      /* ignore corrupt entry */
    }
  }
  const id = randomId();
  writeStorage('sessionStorage', key, JSON.stringify({ id, at: now }));
  return id;
}

export class WatchAnalytics {
  readonly sessionId: string;
  private readonly viewerId: string;
  private readonly playbackId: string;
  private readonly owner: boolean;
  private queue: AnalyticsEventPayload[] = [];
  private heartbeatTimer: number | null = null;
  private flushTimer: number | null = null;
  private destroyed = false;
  private playingSince: number | null = null;
  private pendingWatchedMs = 0;
  private started = false;
  private bufferStartedAt: number | null = null;

  constructor(playbackId: string, owner = false) {
    this.playbackId = playbackId;
    this.owner = owner;
    this.sessionId = getAnalyticsSessionId(playbackId);
    this.viewerId = getViewerId();
    this.flushTimer = window.setInterval(() => this.flush(), BATCH_FLUSH_INTERVAL);
  }

  attachToVideo(videoEl: HTMLVideoElement, getQualityHeight: () => number | undefined): () => void {
    const snapshot = () => ({
      currentTime: Math.floor(videoEl.currentTime || 0),
      duration: Number.isFinite(videoEl.duration) ? Math.floor(videoEl.duration) : undefined,
    });

    const onTimeUpdate = () => {
      if (this.started || videoEl.currentTime <= 1) return;
      this.started = true;
      this.post([this.build('view_start', { ...snapshot(), qualityHeight: getQualityHeight() })]);
    };

    const onPlaying = () => {
      if (this.bufferStartedAt !== null) {
        const ms = Date.now() - this.bufferStartedAt;
        this.bufferStartedAt = null;
        this.enqueue('buffer_end', { ...snapshot(), bufferMs: ms });
      }
      this.resumeClock();
      this.startHeartbeat(videoEl, getQualityHeight);
    };

    const onPause = () => {
      this.pauseClock();
      this.stopHeartbeat();
      if (!videoEl.ended) this.enqueue('pause', snapshot());
    };

    const onWaiting = () => {
      this.pauseClock();
      if (this.bufferStartedAt === null && this.started) {
        this.bufferStartedAt = Date.now();
        this.enqueue('buffer_start', snapshot());
      }
    };

    const onSeeked = () => {
      this.enqueue('seek', snapshot());
    };

    const onEnded = () => {
      this.pauseClock();
      this.stopHeartbeat();
      const s = snapshot();
      this.enqueue('view_end', { ...s, currentTime: s.duration ?? s.currentTime, watchedMs: this.takeWatched() });
      this.flush();
    };

    const onError = () => {
      const err = videoEl.error;
      if (err) {
        this.trackError(`MEDIA_ERR_${err.code}${err.message ? `: ${err.message}` : ''}`, videoEl);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        this.pauseClock();
        this.stopHeartbeat();
        this.flushBeacon(snapshot());
      } else if (!videoEl.paused && !videoEl.ended) {
        this.resumeClock();
        this.startHeartbeat(videoEl, getQualityHeight);
      }
    };

    const onPageHide = () => {
      this.pauseClock();
      this.flushBeacon(snapshot());
    };

    videoEl.addEventListener('timeupdate', onTimeUpdate);
    videoEl.addEventListener('playing', onPlaying);
    videoEl.addEventListener('pause', onPause);
    videoEl.addEventListener('waiting', onWaiting);
    videoEl.addEventListener('seeked', onSeeked);
    videoEl.addEventListener('ended', onEnded);
    videoEl.addEventListener('error', onError);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);

    if (!videoEl.paused && !videoEl.ended) onPlaying();

    return () => {
      videoEl.removeEventListener('timeupdate', onTimeUpdate);
      videoEl.removeEventListener('playing', onPlaying);
      videoEl.removeEventListener('pause', onPause);
      videoEl.removeEventListener('waiting', onWaiting);
      videoEl.removeEventListener('seeked', onSeeked);
      videoEl.removeEventListener('ended', onEnded);
      videoEl.removeEventListener('error', onError);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      this.destroy(snapshot());
    };
  }

  trackQualityChange(qualityHeight: number, videoEl: HTMLVideoElement): void {
    this.enqueue('quality_change', {
      qualityHeight,
      currentTime: Math.floor(videoEl.currentTime || 0),
      duration: Number.isFinite(videoEl.duration) ? Math.floor(videoEl.duration) : undefined,
    });
  }

  trackError(errorMessage: string, videoEl?: HTMLVideoElement): void {
    this.enqueue('error', {
      errorMessage: errorMessage.slice(0, 255),
      currentTime: videoEl ? Math.floor(videoEl.currentTime || 0) : undefined,
      duration: videoEl && Number.isFinite(videoEl.duration) ? Math.floor(videoEl.duration) : undefined,
    });
  }

  private resumeClock(): void {
    if (this.playingSince === null) this.playingSince = Date.now();
  }

  private pauseClock(): void {
    if (this.playingSince !== null) {
      this.pendingWatchedMs += Math.max(0, Date.now() - this.playingSince);
      this.playingSince = null;
    }
  }

  private takeWatched(): number {
    if (this.playingSince !== null) {
      const now = Date.now();
      this.pendingWatchedMs += Math.max(0, now - this.playingSince);
      this.playingSince = now;
    }
    const ms = Math.round(this.pendingWatchedMs);
    this.pendingWatchedMs = 0;
    return ms;
  }

  private startHeartbeat(videoEl: HTMLVideoElement, getQualityHeight: () => number | undefined): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (videoEl.paused || videoEl.ended || document.visibilityState === 'hidden') return;
      if (!this.started) return;
      this.enqueue('heartbeat', {
        currentTime: Math.floor(videoEl.currentTime || 0),
        duration: Number.isFinite(videoEl.duration) ? Math.floor(videoEl.duration) : undefined,
        qualityHeight: getQualityHeight(),
        watchedMs: this.takeWatched(),
      });
    }, HEARTBEAT_INTERVAL);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private build(type: AnalyticsEventType, data: Partial<AnalyticsEventPayload>): AnalyticsEventPayload {
    return {
      sessionId: this.sessionId,
      viewerId: this.viewerId,
      playbackId: this.playbackId,
      type,
      playerType: 'watch',
      referrer: document.referrer || undefined,
      owner: this.owner ? true : undefined,
      timestamp: Date.now(),
      ...data,
    };
  }

  private enqueue(type: AnalyticsEventType, data: Partial<AnalyticsEventPayload>): void {
    if (this.destroyed) return;
    this.queue.push(this.build(type, data));
    if (this.queue.length >= BATCH_MAX_SIZE) this.flush();
  }

  private post(events: AnalyticsEventPayload[]): void {
    if (events.length === 0) return;
    try {
      fetch(`${API_BASE}/v1/analytics/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      /* analytics must never break playback */
    }
  }

  private flush(): void {
    if (this.queue.length === 0) return;
    const batch = this.queue.splice(0);
    this.post(batch);
  }

  private flushBeacon(position: { currentTime: number; duration?: number }): void {
    if (this.destroyed) return;
    const watchedMs = this.takeWatched();
    if (this.started && (watchedMs > 0 || this.queue.length > 0)) {
      this.queue.push(this.build('heartbeat', { ...position, watchedMs }));
    }
    if (this.queue.length === 0) return;
    const batch = this.queue.splice(0);
    const body = JSON.stringify({ events: batch });
    let sent = false;
    try {
      if (typeof navigator.sendBeacon === 'function') {
        sent = navigator.sendBeacon(`${API_BASE}/v1/analytics/events`, new Blob([body], { type: 'application/json' }));
      }
    } catch {
      sent = false;
    }
    if (!sent) this.post(batch);
  }

  private destroy(position: { currentTime: number; duration?: number }): void {
    if (this.destroyed) return;
    this.stopHeartbeat();
    if (this.flushTimer !== null) {
      window.clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    this.pauseClock();
    this.flushBeacon(position);
    this.destroyed = true;
  }
}
