import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Ban,
  Bookmark,
  ChevronDown,
  Crown,
  Keyboard,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  ShieldAlert,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import type { PlaybackStreamSet, VideoSummary } from "../../types/app";
import {
  clearNowPlaying,
  getProxyBaseUrl,
  isTauriRuntime,
  onMediaControl,
  onMenuAction,
  updateNowPlaying,
} from "../../lib/ipc";

interface VideoPlayerViewProps {
  mode: "full" | "mini";
  video: VideoSummary;
  streamSet: PlaybackStreamSet | null;
  loading: boolean;
  error: string | null;
  resumeSeconds?: number;
  onBack: () => void;
  onMinimize: () => void;
  onExpand: () => void;
  onClose: () => void;
  onOpenChannel?: (channelId: string) => void;
  onReportProgress?: (watchedSeconds: number, durationSeconds: number, isFinal: boolean) => void;
  onReportAi?: (video: VideoSummary, report: -1 | 0 | 1) => void;
  onFlagChannelAi?: (channelId: string, title: string, flagged: boolean) => void;
  onMuteTopic?: (video: VideoSummary) => void;
  isWantToWatch?: boolean;
  onToggleWantToWatch?: (video: VideoSummary, want: boolean) => void;
  onRate?: (rating: "LIKE" | "DISLIKE" | "INDIFFERENT") => void;
  onToggleComments?: () => void;
  commentsOpen?: boolean;
  commentsSlot?: React.ReactNode;
  recommendationsSlot?: React.ReactNode;
}

export function VideoPlayerView({
  mode,
  video,
  streamSet,
  loading,
  error,
  resumeSeconds = 0,
  onBack,
  onMinimize,
  onExpand,
  onClose,
  onOpenChannel,
  onReportProgress,
  onReportAi,
  onFlagChannelAi,
  onMuteTopic,
  isWantToWatch = false,
  onToggleWantToWatch,
  onRate,
  onToggleComments,
  commentsOpen,
  commentsSlot,
  recommendationsSlot,
}: VideoPlayerViewProps) {
  const isMini = mode === "mini";
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeProgressRef = useRef<{ time: number; duration: number; reportedStart: boolean }>({
    time: 0,
    duration: 0,
    reportedStart: false,
  });

  // Lock initial start timestamp per video.id so resumeSeconds updates never reload the iframe.
  const initialStartRef = useRef<{ id: string; sec: number }>({ id: video.id, sec: resumeSeconds });
  if (initialStartRef.current.id !== video.id) {
    initialStartRef.current = { id: video.id, sec: resumeSeconds };
  }

  // Keep latest callback ref so progress/timer effects never tear down on parent re-renders.
  const onReportProgressRef = useRef(onReportProgress);
  onReportProgressRef.current = onReportProgress;
  const hasReportProgress = Boolean(onReportProgress);

  const [isPlaying, setIsPlaying] = useState(true);
  const [theaterMode, setTheaterMode] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [rating, setRating] = useState<"LIKE" | "DISLIKE" | "INDIFFERENT">("INDIFFERENT");
  const [proxyBaseUrl, setProxyBaseUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    void getProxyBaseUrl().then((url) => {
      if (url) setProxyBaseUrl(url);
    });
  }, []);

  // Serve embed wrapper from local HTTP server (http://127.0.0.1:<port>/embed/<id>)
  // so WebKit sends a valid HTTP Referer header and avoids YouTube Error 153.
  const embedUrl = useMemo(() => {
    const startSec = initialStartRef.current.id === video.id ? initialStartRef.current.sec : 0;
    if (isTauriRuntime()) {
      if (!proxyBaseUrl) return null;
      const startParam = startSec > 5 ? `?start=${Math.floor(startSec)}` : "";
      return `${proxyBaseUrl}/embed/${encodeURIComponent(video.id)}${startParam}`;
    }
    const startParam = startSec > 5 ? `&start=${Math.floor(startSec)}` : "";
    return `https://www.youtube.com/embed/${encodeURIComponent(video.id)}?autoplay=1&playsinline=1&rel=0&modestbranding=1&enablejsapi=1${startParam}`;
  }, [video.id, proxyBaseUrl]);

  useEffect(() => {
    setIsPlaying(true);
    setRating("INDIFFERENT");
    iframeProgressRef.current = {
      time: resumeSeconds,
      duration: streamSet?.details.lengthSeconds ?? video.durationSeconds ?? 0,
      reportedStart: false,
    };
  }, [video.id, resumeSeconds, streamSet?.details.lengthSeconds, video.durationSeconds]);

  const sendIframeCommand = useCallback((func: string) => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args: [] }),
      "*",
    );
  }, []);

  const togglePlayPause = useCallback(() => {
    const next = !isPlaying;
    sendIframeCommand(next ? "playVideo" : "pauseVideo");
    setIsPlaying(next);
  }, [isPlaying, sendIframeCommand]);

  // Real-time Watch History sync via YouTube IFrame postMessage API.
  useEffect(() => {
    if (!hasReportProgress) return;

    const sendListen = () => {
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "listening", id: "ytp", channel: "widget" }),
        "*",
      );
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "command", func: "addEventListener", args: ["onStateChange"] }),
        "*",
      );
    };

    const onMessage = (e: MessageEvent) => {
      if (typeof e.data !== "string") return;
      let data: {
        event?: string;
        info?: { currentTime?: number; duration?: number; playerState?: number };
      };
      try {
        data = JSON.parse(e.data);
      } catch {
        return;
      }
      if (data.event !== "infoDelivery" || !data.info) return;

      const info = data.info;
      if (typeof info.duration === "number" && info.duration > 0) {
        iframeProgressRef.current.duration = info.duration;
      }
      if (typeof info.currentTime === "number" && info.currentTime >= 0) {
        iframeProgressRef.current.time = info.currentTime;
      }
      if (typeof info.playerState === "number") {
        setIsPlaying(info.playerState === 1);
        if (info.playerState === 1 && !iframeProgressRef.current.reportedStart) {
          iframeProgressRef.current.reportedStart = true;
          onReportProgressRef.current?.(
            Math.max(1, Math.floor(iframeProgressRef.current.time)),
            Math.floor(iframeProgressRef.current.duration || video.durationSeconds || 0),
            false,
          );
        } else if (info.playerState === 2 || info.playerState === 0) {
          onReportProgressRef.current?.(
            Math.floor(iframeProgressRef.current.time),
            Math.floor(iframeProgressRef.current.duration || video.durationSeconds || 0),
            info.playerState === 0,
          );
        }
      }
    };

    window.addEventListener("message", onMessage);
    const listenPing = window.setInterval(sendListen, 1500);
    const progressTimer = window.setInterval(() => {
      if (iframeProgressRef.current.time > 1) {
        onReportProgressRef.current?.(
          Math.floor(iframeProgressRef.current.time),
          Math.floor(iframeProgressRef.current.duration || video.durationSeconds || 0),
          false,
        );
      }
    }, 10_000);

    const initialSave = window.setTimeout(() => {
      if (!iframeProgressRef.current.reportedStart) {
        iframeProgressRef.current.reportedStart = true;
        onReportProgressRef.current?.(
          Math.max(1, Math.floor(iframeProgressRef.current.time)),
          Math.floor(iframeProgressRef.current.duration || video.durationSeconds || 0),
          false,
        );
      }
    }, 3000);

    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(listenPing);
      window.clearInterval(progressTimer);
      window.clearTimeout(initialSave);
      if (iframeProgressRef.current.time > 1) {
        onReportProgressRef.current?.(
          Math.floor(iframeProgressRef.current.time),
          Math.floor(iframeProgressRef.current.duration || video.durationSeconds || 0),
          true,
        );
      }
    };
  }, [hasReportProgress, video.id, video.durationSeconds]);

  // Keyboard shortcuts (`I`/`P` mini-player, `T` theater, `F` fullscreen, `?` help).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();

      if (key === "i" || key === "p") {
        e.preventDefault();
        if (isMini) onExpand();
        else onMinimize();
        return;
      }
      if (isMini) return;

      if (key === "?") {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      } else if (key === "t") {
        setTheaterMode((v) => !v);
      } else if (key === "f") {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void containerRef.current?.requestFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMini, onExpand, onMinimize]);

  const title = streamSet?.details.title ?? video.title;
  const author = streamSet?.details.author ?? video.channelTitle ?? "Unknown Channel";
  const channelId = streamSet?.details.channelId ?? video.channelId;

  // Sync metadata & play state to macOS Now Playing / Control Center / Media Keys.
  useEffect(() => {
    void updateNowPlaying({
      title,
      author,
      thumbnailUrl: streamSet?.details.thumbnailUrl ?? video.thumbnailUrl,
      isPlaying,
      durationSeconds: streamSet?.details.lengthSeconds ?? video.durationSeconds,
    });
  }, [
    title,
    author,
    streamSet?.details.thumbnailUrl,
    streamSet?.details.lengthSeconds,
    video.thumbnailUrl,
    video.durationSeconds,
    isPlaying,
  ]);

  useEffect(() => {
    return () => {
      void clearNowPlaying();
    };
  }, []);

  // Listen to macOS hardware media keys (F7/F8/F9, AirPods) & AppKit menu playback actions.
  useEffect(() => {
    let unlistenMedia: (() => void) | undefined;
    let unlistenMenu: (() => void) | undefined;

    const handleControl = (cmd: string) => {
      switch (cmd) {
        case "toggle":
        case "playback_toggle":
          togglePlayPause();
          break;
        case "play":
          sendIframeCommand("playVideo");
          setIsPlaying(true);
          break;
        case "pause":
          sendIframeCommand("pauseVideo");
          setIsPlaying(false);
          break;
        case "toggle_pip":
          if (isMini) onExpand();
          else onMinimize();
          break;
        default:
          break;
      }
    };

    void onMediaControl(handleControl).then((fn) => {
      unlistenMedia = fn;
    });
    void onMenuAction(handleControl).then((fn) => {
      unlistenMenu = fn;
    });

    return () => {
      unlistenMedia?.();
      unlistenMenu?.();
    };
  }, [isMini, onExpand, onMinimize, sendIframeCommand, togglePlayPause]);

  // Keep `<div className="player-stage">` at the exact same React child position
  // across `isMini === false` and `isMini === true` so `<iframe>` never remounts.
  return (
    <div
      className={
        isMini
          ? "player-host-mini"
          : `player-page ${theaterMode ? "player-theater" : ""}`
      }
    >
      {!isMini && (
        <div className="player-topbar">
          <div className="player-topbar-left">
            <button
              className="ghost-toolbar-btn player-back-btn"
              onClick={onBack}
              title="Back (docks to Mini-Player)"
            >
              <ArrowLeft size={15} />
              <span>Back</span>
            </button>
            <button
              className="ghost-toolbar-btn player-back-btn"
              onClick={onMinimize}
              title="Minimize to floating Mini-Player (I)"
            >
              <ChevronDown size={15} />
              <span>Mini Player</span>
            </button>
          </div>

          <div className="player-topbar-right">
            {streamSet?.hasPremiumQuality && (
              <span className="premium-badge">
                <Crown size={11} />
                1080p Premium
              </span>
            )}
            {loading && <span className="muted-text">Syncing details…</span>}
            {error && <span className="muted-text">{error}</span>}
          </div>
        </div>
      )}

      <div className={isMini ? "mini-player-shell" : "full-player-stage-wrap"}>
        <div className="player-stage" ref={containerRef}>
          {embedUrl ? (
            <iframe
              key={embedUrl}
              ref={iframeRef}
              className="player-iframe"
              src={embedUrl}
              title={title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : (
            <div className="player-loading">Starting player…</div>
          )}
        </div>

        {isMini && (
          <div className="mini-player-bar">
            <div
              className="mini-player-meta"
              onClick={onExpand}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") onExpand();
              }}
              title="Return to full player (I)"
            >
              <div className="mini-player-title">{title}</div>
              <div className="mini-player-author">{author}</div>
            </div>

            <div className="mini-player-actions">
              <button
                type="button"
                className="icon-button-xs"
                onClick={togglePlayPause}
                title={isPlaying ? "Pause" : "Play"}
                aria-label={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? <Pause size={13} /> : <Play size={13} />}
              </button>
              <button
                type="button"
                className="icon-button-xs"
                onClick={onExpand}
                title="Expand player (I)"
                aria-label="Expand player"
              >
                <Maximize2 size={13} />
              </button>
              <button
                type="button"
                className="icon-button-xs"
                onClick={onClose}
                title="Close player"
                aria-label="Close player"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {!isMini && (
        <>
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

                {onToggleWantToWatch && (
                  <button
                    className={`chip-button ${isWantToWatch ? "chip-active" : ""}`}
                    onClick={() => onToggleWantToWatch(video, !isWantToWatch)}
                    title={isWantToWatch ? "Remove from Want to Watch" : "Tag as Want to Watch"}
                  >
                    <Bookmark size={14} fill={isWantToWatch ? "currentColor" : "none"} />
                    <span>{isWantToWatch ? "Saved" : "Want to Watch"}</span>
                  </button>
                )}

                {onReportAi && (
                  <button
                    className={`chip-button ${video.isAiGenerated ? "chip-ai-flagged" : ""}`}
                    onClick={() => onReportAi(video, video.isAiGenerated ? -1 : 1)}
                    title={
                      video.isAiGenerated
                        ? `Flagged AI${video.aiReasons ? ` (${video.aiReasons})` : ""} — click to mark Not AI`
                        : "Self-report this video as AI-generated"
                    }
                  >
                    {video.isAiGenerated ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
                    <span>{video.isAiGenerated ? "Not AI" : "Report AI"}</span>
                  </button>
                )}

                {onMuteTopic && (
                  <button
                    className="chip-button"
                    onClick={() => onMuteTopic(video)}
                    title="Don't recommend videos about this topic"
                  >
                    <Ban size={14} />
                    <span>Don&apos;t Recommend</span>
                  </button>
                )}

                {onFlagChannelAi && channelId && (
                  <button
                    className="chip-button"
                    onClick={() => onFlagChannelAi(channelId, author, true)}
                    title="Flag this entire channel as AI-generated so all its videos are hidden"
                  >
                    <span>Flag Channel AI</span>
                  </button>
                )}

                <button
                  className="chip-button"
                  onClick={onMinimize}
                  title="Minimize to Mini-Player (I / P)"
                >
                  <PictureInPicture2 size={14} />
                  <span>Mini</span>
                </button>

                <button
                  className="chip-button"
                  onClick={() => setTheaterMode((v) => !v)}
                  title="Theater mode (T)"
                >
                  {theaterMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                  <span>Theater</span>
                </button>

                <button
                  className={`chip-button ${showShortcuts ? "chip-active" : ""}`}
                  onClick={() => setShowShortcuts((v) => !v)}
                  title="Keyboard shortcuts (?)"
                >
                  <Keyboard size={14} />
                </button>
              </div>
            </div>

            {showShortcuts && (
              <div className="shortcuts-strip mono">
                <span><kbd>I</kbd>/<kbd>P</kbd> Mini-Player</span>
                <span><kbd>T</kbd> Theater</span>
                <span><kbd>F</kbd> Fullscreen</span>
                <span><kbd>⌘K</kbd> Command Palette</span>
                <span><kbd>Space</kbd>/<kbd>K</kbd> Play/Pause</span>
                <span><kbd>J</kbd>/<kbd>L</kbd> -/+10s</span>
                <span><kbd>M</kbd> Mute</span>
                <span><kbd>?</kbd> Toggle Shortcuts</span>
              </div>
            )}

            <p className="player-description">
              {streamSet?.details.description ||
                "Shortcuts: I/P mini-player • T theater • F fullscreen • ? help • ⌘K command palette"}
            </p>
          </div>

          {commentsOpen && commentsSlot}
          {recommendationsSlot}
        </>
      )}
    </div>
  );
}
