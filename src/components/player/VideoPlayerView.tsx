import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Crown,
  Maximize2,
  MessageSquare,
  Minimize2,
  PictureInPicture2,
  Settings2,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import type { PlaybackStreamSet, StreamFormat, VideoSummary } from "../../types/app";

interface VideoPlayerViewProps {
  video: VideoSummary;
  streamSet: PlaybackStreamSet | null;
  loading: boolean;
  error: string | null;
  resumeSeconds?: number;
  onBack: () => void;
  onOpenChannel?: (channelId: string) => void;
  onReportProgress?: (watchedSeconds: number, durationSeconds: number, isFinal: boolean) => void;
  onRate?: (rating: "LIKE" | "DISLIKE" | "INDIFFERENT") => void;
  onToggleComments?: () => void;
  commentsOpen?: boolean;
  commentsSlot?: React.ReactNode;
}

const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

function formatMediaError(err: MediaError | null): string {
  if (!err) return "Playback failed in WebView.";
  switch (err.code) {
    case MediaError.MEDIA_ERR_ABORTED:
      return "Playback aborted.";
    case MediaError.MEDIA_ERR_NETWORK:
      return "Network error while streaming video chunks.";
    case MediaError.MEDIA_ERR_DECODE:
      return "Decoder error — switch to YouTube Native mode or an H.264 quality.";
    case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
      return "Stream blocked or unsupported — switch to YouTube Native mode for ad-free Premium playback.";
    default:
      return err.message || "Unknown playback error.";
  }
}

export function VideoPlayerView({
  video,
  streamSet,
  loading,
  error,
  resumeSeconds = 0,
  onBack,
  onOpenChannel,
  onReportProgress,
  onRate,
  onToggleComments,
  commentsOpen,
  commentsSlot,
}: VideoPlayerViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const appliedResumeRef = useRef(false);

  // Default to "native" (authenticated YouTube player reusing the user's Premium WKWebView cookies)
  // so every video plays at full 1080p Premium / 4K with zero 403 / PO-Token blocks, while keeping
  // "direct" (Rust chunked range proxy) one click away.
  const [engine, setEngine] = useState<"native" | "direct">("native");
  const [theaterMode, setTheaterMode] = useState(false);
  const [selectedItag, setSelectedItag] = useState<number | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [showSettings, setShowSettings] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [rating, setRating] = useState<"LIKE" | "DISLIKE" | "INDIFFERENT">("INDIFFERENT");

  const embedUrl = useMemo(() => {
    const startParam = resumeSeconds > 5 ? `&start=${Math.floor(resumeSeconds)}` : "";
    return `https://www.youtube.com/embed/${encodeURIComponent(video.id)}?autoplay=1&playsinline=1&rel=0&modestbranding=1&enablejsapi=1${startParam}`;
  }, [video.id, resumeSeconds]);

  const availableFormats = useMemo<StreamFormat[]>(() => {
    if (!streamSet) return [];
    const seen = new Set<number>();
    const combined: StreamFormat[] = [];
    for (const f of [...streamSet.videoFormats, ...streamSet.progressiveFormats]) {
      if (!seen.has(f.itag)) {
        seen.add(f.itag);
        combined.push(f);
      }
    }
    return combined;
  }, [streamSet]);

  const activeFormat = useMemo<StreamFormat | null>(() => {
    if (!streamSet) return null;
    if (selectedItag !== null) {
      const match = availableFormats.find((f) => f.itag === selectedItag);
      if (match) return match;
    }
    const bestAvc1080 = streamSet.videoFormats.find(
      (f) =>
        f.mimeType.startsWith("video/mp4") &&
        f.codec.startsWith("avc1") &&
        (f.height ?? 0) <= 1080,
    );
    if (bestAvc1080) return bestAvc1080;
    const anyAvc = streamSet.videoFormats.find(
      (f) => f.mimeType.startsWith("video/mp4") && f.codec.startsWith("avc1"),
    );
    return anyAvc ?? streamSet.progressiveFormats[0] ?? streamSet.videoFormats[0] ?? null;
  }, [streamSet, availableFormats, selectedItag]);

  const companionAudio = useMemo<StreamFormat | null>(() => {
    if (!streamSet || !activeFormat || activeFormat.isProgressive) return null;
    return (
      streamSet.audioFormats.find((f) => f.mimeType.startsWith("audio/mp4")) ??
      streamSet.audioFormats[0] ??
      null
    );
  }, [streamSet, activeFormat]);

  useEffect(() => {
    setMediaError(null);
    appliedResumeRef.current = false;
  }, [video.id, activeFormat?.itag, engine]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
    if (audioRef.current) audioRef.current.playbackRate = playbackRate;
  }, [playbackRate, activeFormat]);

  const syncAudioTime = useCallback(() => {
    if (!companionAudio || !videoRef.current || !audioRef.current) return;
    if (Math.abs(audioRef.current.currentTime - videoRef.current.currentTime) > 0.25) {
      audioRef.current.currentTime = videoRef.current.currentTime;
    }
  }, [companionAudio]);

  // Periodic watchtime progress reporting (for Direct mode).
  useEffect(() => {
    if (engine !== "direct" || !onReportProgress) return;
    const timer = window.setInterval(() => {
      const el = videoRef.current;
      if (el && !el.paused && el.duration > 0) {
        onReportProgress(Math.floor(el.currentTime), Math.floor(el.duration), false);
      }
    }, 15_000);
    return () => {
      window.clearInterval(timer);
      const el = videoRef.current;
      if (el && el.duration > 0 && el.currentTime > 1) {
        onReportProgress(Math.floor(el.currentTime), Math.floor(el.duration), true);
      }
    };
  }, [engine, onReportProgress, video.id]);

  // Keyboard shortcuts (Direct mode + Theater/Fullscreen everywhere).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const key = e.key.toLowerCase();

      if (key === "t") {
        setTheaterMode((v) => !v);
        return;
      }
      if (key === "f") {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void containerRef.current?.requestFullscreen();
        return;
      }

      const el = videoRef.current;
      if (!el || engine !== "direct") return;

      switch (key) {
        case " ":
        case "k":
          e.preventDefault();
          if (el.paused) void el.play();
          else el.pause();
          break;
        case "j":
          e.preventDefault();
          el.currentTime = Math.max(0, el.currentTime - 10);
          syncAudioTime();
          break;
        case "l":
          e.preventDefault();
          el.currentTime = Math.min(el.duration || Infinity, el.currentTime + 10);
          syncAudioTime();
          break;
        case "m":
          el.muted = !el.muted;
          if (audioRef.current) audioRef.current.muted = el.muted;
          break;
        case ",":
          setPlaybackRate((r) => Math.max(0.25, +(r - 0.25).toFixed(2)));
          break;
        case ".":
          setPlaybackRate((r) => Math.min(4, +(r + 0.25).toFixed(2)));
          break;
        default:
          if (/^[0-9]$/.test(e.key) && el.duration > 0) {
            el.currentTime = (Number(e.key) / 10) * el.duration;
            syncAudioTime();
          }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [engine, syncAudioTime]);

  const handleTogglePiP = async () => {
    const el = videoRef.current;
    if (!el || !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
    } else {
      await el.requestPictureInPicture();
    }
  };

  const title = streamSet?.details.title ?? video.title;
  const author = streamSet?.details.author ?? video.channelTitle ?? "Unknown Channel";
  const channelId = streamSet?.details.channelId ?? video.channelId;

  return (
    <div className={`player-page ${theaterMode ? "player-theater" : ""}`}>
      <div className="player-topbar">
        <button className="ghost-toolbar-btn player-back-btn" onClick={onBack}>
          <ArrowLeft size={15} />
          <span>Back</span>
        </button>

        <div className="player-topbar-right">
          {streamSet?.hasPremiumQuality && (
            <span className="premium-badge">
              <Crown size={11} />
              1080p Premium
            </span>
          )}
          <div className="engine-toggle" role="group" aria-label="Player engine">
            <button
              className={`engine-btn ${engine === "native" ? "engine-btn-active" : ""}`}
              onClick={() => setEngine("native")}
              title="Authenticated YouTube player (uses your Premium session, full 1080p/4K, zero 403s)"
            >
              Premium Player
            </button>
            <button
              className={`engine-btn ${engine === "direct" ? "engine-btn-active" : ""}`}
              onClick={() => setEngine("direct")}
              title="Direct Rust chunked range proxy"
            >
              Rust Proxy
            </button>
          </div>
        </div>
      </div>

      <div className="player-stage" ref={containerRef}>
        {engine === "native" ? (
          <iframe
            key={embedUrl}
            className="player-iframe"
            src={embedUrl}
            title={title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <>
            {loading && !activeFormat && (
              <div className="player-loading">Resolving playable stream via Rust proxy...</div>
            )}
            {(error || mediaError) && (
              <div className="player-error">{error ?? mediaError}</div>
            )}

            {activeFormat && (
              <>
                <video
                  key={activeFormat.url}
                  ref={videoRef}
                  className="player-video"
                  src={activeFormat.url}
                  controls
                  autoPlay
                  playsInline
                  preload="auto"
                  onLoadedMetadata={(e) => {
                    if (
                      !appliedResumeRef.current &&
                      resumeSeconds > 5 &&
                      e.currentTarget.duration > resumeSeconds + 5
                    ) {
                      e.currentTarget.currentTime = resumeSeconds;
                      appliedResumeRef.current = true;
                      syncAudioTime();
                    }
                  }}
                  onPlay={() => {
                    if (companionAudio && audioRef.current) {
                      syncAudioTime();
                      void audioRef.current.play().catch(() => {});
                    }
                  }}
                  onPlaying={() => {
                    if (companionAudio && audioRef.current) {
                      syncAudioTime();
                      if (audioRef.current.paused) {
                        void audioRef.current.play().catch(() => {});
                      }
                    }
                  }}
                  onWaiting={() => {
                    audioRef.current?.pause();
                  }}
                  onPause={(e) => {
                    audioRef.current?.pause();
                    if (onReportProgress && e.currentTarget.duration > 0) {
                      onReportProgress(
                        Math.floor(e.currentTarget.currentTime),
                        Math.floor(e.currentTarget.duration),
                        false,
                      );
                    }
                  }}
                  onSeeked={syncAudioTime}
                  onTimeUpdate={syncAudioTime}
                  onVolumeChange={(e) => {
                    if (audioRef.current) {
                      audioRef.current.volume = e.currentTarget.volume;
                      audioRef.current.muted = e.currentTarget.muted;
                    }
                  }}
                  onError={(e) => {
                    setMediaError(formatMediaError(e.currentTarget.error));
                  }}
                >
                  {streamSet?.captions.map((track) => (
                    <track
                      key={`${track.languageCode}-${track.isAutoGenerated ? "asr" : "cc"}`}
                      kind="subtitles"
                      src={track.baseUrl}
                      srcLang={track.languageCode}
                      label={track.name}
                    />
                  ))}
                </video>
                {companionAudio && (
                  <audio
                    key={companionAudio.url}
                    ref={audioRef}
                    src={companionAudio.url}
                    preload="auto"
                  />
                )}
              </>
            )}
          </>
        )}
      </div>

      <div className="player-meta-card">
        <div className="player-title-row">
          <div>
            <h1>{title}</h1>
            <div className="player-channel-row">
              {channelId && onOpenChannel ? (
                <button
                  className="player-channel-link"
                  onClick={() => onOpenChannel(channelId)}
                >
                  {author}
                </button>
              ) : (
                <span className="player-channel-text">{author}</span>
              )}
              {(streamSet?.details.viewCountText ?? video.viewCountText) && (
                <span className="muted-text">
                  · {streamSet?.details.viewCountText ?? video.viewCountText}
                </span>
              )}
            </div>
          </div>

          <div className="player-controls-bar">
            {onRate && (
              <>
                <button
                  className={`chip-button ${rating === "LIKE" ? "chip-active" : ""}`}
                  onClick={() => {
                    const next = rating === "LIKE" ? "INDIFFERENT" : "LIKE";
                    setRating(next);
                    onRate(next);
                  }}
                >
                  <ThumbsUp size={14} />
                </button>
                <button
                  className={`chip-button ${rating === "DISLIKE" ? "chip-active" : ""}`}
                  onClick={() => {
                    const next = rating === "DISLIKE" ? "INDIFFERENT" : "DISLIKE";
                    setRating(next);
                    onRate(next);
                  }}
                >
                  <ThumbsDown size={14} />
                </button>
              </>
            )}

            {onToggleComments && (
              <button
                className={`chip-button ${commentsOpen ? "chip-active" : ""}`}
                onClick={onToggleComments}
              >
                <MessageSquare size={14} />
                <span>Comments</span>
              </button>
            )}

            <button
              className="chip-button"
              onClick={() => setTheaterMode((v) => !v)}
              title="Theater mode (T)"
            >
              {theaterMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              <span>Theater</span>
            </button>

            {engine === "direct" && (
              <>
                <button
                  className="chip-button"
                  onClick={() => void handleTogglePiP()}
                  title="Picture-in-Picture"
                >
                  <PictureInPicture2 size={14} />
                  <span>PiP</span>
                </button>

                <div className="settings-popover-wrap">
                  <button
                    className="chip-button"
                    onClick={() => setShowSettings((v) => !v)}
                  >
                    <Settings2 size={14} />
                    <span>
                      {activeFormat?.qualityLabel ?? "Auto"} · {playbackRate}x
                    </span>
                  </button>

                  {showSettings && (
                    <div className="settings-popover">
                      <div className="settings-group">
                        <label>Quality</label>
                        <select
                          value={activeFormat?.itag ?? ""}
                          onChange={(e) => setSelectedItag(Number(e.target.value))}
                        >
                          {availableFormats.map((f) => (
                            <option key={f.itag} value={f.itag}>
                              {f.qualityLabel ?? `${f.height ?? "?"}p`}
                              {f.isPremiumBitrate ? " ★" : ""}
                              {f.fps && f.fps > 30 ? ` ${f.fps}fps` : ""} (
                              {f.isProgressive ? "MP4" : f.codec.split(".")[0]})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="settings-group">
                        <label>Speed</label>
                        <select
                          value={playbackRate}
                          onChange={(e) => setPlaybackRate(Number(e.target.value))}
                        >
                          {SPEED_OPTIONS.map((s) => (
                            <option key={s} value={s}>
                              {s}x
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        <p className="player-description">
          {streamSet?.details.description ||
            "Shortcuts: T theater • F fullscreen • Space/K play-pause • J/L -/+10s • M mute"}
        </p>
      </div>

      {commentsOpen && commentsSlot}
    </div>
  );
}
