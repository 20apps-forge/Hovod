import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import Hls from 'hls.js';
import { WatchAnalytics } from '../lib/analytics.js';
import { Button, Select } from './ui/index.js';

export interface VideoPlayerProps {
  url: string;
  poster?: string | null;
  playbackId: string;
  owner?: boolean;
  subtitlesUrl?: string | null;
  language?: string | null;
  externalVideoRef?: MutableRefObject<HTMLVideoElement | null>;
  onPlaybackError?: (message: string) => void;
  rightControls?: React.ReactNode;
}

interface QualityLevel {
  index: number;
  height: number;
}

const CAPTIONS_KEY = 'streamdock_captions_on';
const NETWORK_RETRY_MAX = 3;
const MEDIA_RETRY_MAX = 2;

function readCaptionsPref(): boolean {
  try {
    return window.localStorage.getItem(CAPTIONS_KEY) !== '0';
  } catch {
    return true;
  }
}

export function VideoPlayer({
  url,
  poster,
  playbackId,
  owner = false,
  subtitlesUrl,
  language,
  externalVideoRef,
  onPlaybackError,
  rightControls,
}: VideoPlayerProps) {
  const internalRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const analyticsRef = useRef<WatchAnalytics | null>(null);
  const onPlaybackErrorRef = useRef(onPlaybackError);
  onPlaybackErrorRef.current = onPlaybackError;

  const [levels, setLevels] = useState<QualityLevel[]>([]);
  const [selectedLevel, setSelectedLevel] = useState<number>(-1);
  const [captionsOn, setCaptionsOn] = useState<boolean>(() => readCaptionsPref());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const setVideoRef = useCallback(
    (node: HTMLVideoElement | null) => {
      internalRef.current = node;
      if (externalVideoRef) {
        externalVideoRef.current = node;
      }
    },
    [externalVideoRef],
  );

  // Attach WatchAnalytics session to the video element
  useEffect(() => {
    const videoEl = internalRef.current;
    if (!videoEl || !playbackId) return;

    const analytics = new WatchAnalytics(playbackId, owner);
    analyticsRef.current = analytics;

    const getQualityHeight = (): number | undefined => {
      const hls = hlsRef.current;
      if (hls && hls.currentLevel >= 0) {
        return hls.levels[hls.currentLevel]?.height;
      }
      if (videoEl.videoHeight > 0) return videoEl.videoHeight;
      return undefined;
    };

    const detach = analytics.attachToVideo(videoEl, getQualityHeight);
    return () => {
      detach();
      analyticsRef.current = null;
    };
  }, [playbackId, owner]);

  // Initialize HLS.js or native playback
  useEffect(() => {
    const videoEl = internalRef.current;
    if (!videoEl || !url) return;

    setErrorMsg(null);
    setLevels([]);
    setSelectedLevel(-1);

    const isDirectVideoFile = /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url);

    if (isDirectVideoFile) {
      videoEl.src = url;
      videoEl.load();
      const onError = () => {
        const msg = 'Unable to play video stream';
        setErrorMsg(msg);
        onPlaybackErrorRef.current?.(msg);
      };
      videoEl.addEventListener('error', onError);
      return () => {
        videoEl.removeEventListener('error', onError);
        videoEl.removeAttribute('src');
      };
    }

    let networkRetries = 0;
    let mediaRetries = 0;

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 60,
        maxBufferLength: 30,
        maxMaxBufferLength: 120,
        fragLoadingMaxRetry: 4,
        manifestLoadingMaxRetry: 3,
        levelLoadingMaxRetry: 3,
      });
      hlsRef.current = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        const parsed = data.levels
          .map((lvl, idx) => ({ index: idx, height: lvl.height }))
          .filter((lvl) => lvl.height > 0)
          .sort((a, b) => b.height - a.height);
        setLevels(parsed);
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;

        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < NETWORK_RETRY_MAX) {
          networkRetries += 1;
          hls.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < MEDIA_RETRY_MAX) {
          mediaRetries += 1;
          hls.recoverMediaError();
          return;
        }

        const msg = `Playback error (${data.details || 'stream unavailable'})`;
        analyticsRef.current?.trackError(msg, videoEl);
        setErrorMsg(msg);
        onPlaybackErrorRef.current?.(msg);
      });

      hls.loadSource(url);
      hls.attachMedia(videoEl);

      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    }

    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = url;
      const onError = () => {
        const msg = 'Unable to play video stream';
        setErrorMsg(msg);
        onPlaybackErrorRef.current?.(msg);
      };
      videoEl.addEventListener('error', onError);
      return () => {
        videoEl.removeEventListener('error', onError);
        videoEl.removeAttribute('src');
      };
    }

    const unsupported = 'HLS playback is not supported in this browser';
    setErrorMsg(unsupported);
    onPlaybackErrorRef.current?.(unsupported);
    return undefined;
  }, [url, retryCount]);

  // Sync VTT subtitle track mode
  useEffect(() => {
    const videoEl = internalRef.current;
    if (!videoEl) return;
    const syncTracks = () => {
      for (let i = 0; i < videoEl.textTracks.length; i += 1) {
        const track = videoEl.textTracks[i];
        if (track) track.mode = captionsOn && subtitlesUrl ? 'showing' : 'hidden';
      }
    };
    syncTracks();
    videoEl.addEventListener('loadedmetadata', syncTracks);
    return () => videoEl.removeEventListener('loadedmetadata', syncTracks);
  }, [captionsOn, subtitlesUrl]);

  const handleQualityChange = (nextVal: string) => {
    const levelIdx = Number(nextVal);
    setSelectedLevel(levelIdx);
    const hls = hlsRef.current;
    if (!hls) return;
    hls.currentLevel = levelIdx;
    const videoEl = internalRef.current;
    if (videoEl && levelIdx >= 0) {
      const h = hls.levels[levelIdx]?.height;
      if (h) analyticsRef.current?.trackQualityChange(h, videoEl);
    }
  };

  const handleToggleCaptions = () => {
    const next = !captionsOn;
    setCaptionsOn(next);
    try {
      window.localStorage.setItem(CAPTIONS_KEY, next ? '1' : '0');
    } catch {
      /* ignore storage errors */
    }
  };

  return (
    <div className="space-y-2">
      <div className="relative aspect-video w-full rounded-[var(--sd-radius-md)] overflow-hidden bg-black border border-[var(--sd-border)]">
        <video
          ref={setVideoRef}
          controls
          playsInline
          preload="metadata"
          poster={poster ?? undefined}
          crossOrigin="anonymous"
          className="w-full h-full object-contain bg-black"
        >
          {subtitlesUrl && (
            <track
              kind="subtitles"
              src={subtitlesUrl}
              srcLang={language || 'en'}
              label="Subtitles"
              default={captionsOn}
            />
          )}
        </video>

        {errorMsg && (
          <div className="absolute inset-0 z-10 bg-black/85 flex flex-col items-center justify-center gap-3 p-4 text-center">
            <p className="text-sm font-medium text-[var(--sd-media-text)]">{errorMsg}</p>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setRetryCount((c) => c + 1)}
            >
              Retry
            </Button>
          </div>
        )}
      </div>

      {(levels.length > 0 || subtitlesUrl || rightControls) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {levels.length > 0 && (
              <Select
                aria-label="Video quality"
                value={String(selectedLevel)}
                onChange={(e) => handleQualityChange(e.target.value)}
                options={[
                  { label: 'Auto Quality', value: '-1' },
                  ...levels.map((lvl) => ({
                    label: `${lvl.height}p`,
                    value: String(lvl.index),
                  })),
                ]}
              />
            )}
            {subtitlesUrl && (
              <Button
                variant="secondary"
                size="sm"
                active={captionsOn}
                onClick={handleToggleCaptions}
                data-testid="captions-toggle"
              >
                CC {captionsOn ? 'On' : 'Off'}
              </Button>
            )}
          </div>
          {rightControls && <div className="flex flex-wrap items-center gap-1.5">{rightControls}</div>}
        </div>
      )}
    </div>
  );
}
