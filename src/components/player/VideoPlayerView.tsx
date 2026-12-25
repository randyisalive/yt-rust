import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  Ban,
  Bookmark,
  Crown,
  Keyboard,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pause,
  Play,
  ShieldAlert,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { ScrollableBar } from "../ui/ScrollableBar";
import type { PlaybackStreamSet, VideoSummary } from "../../types/app";
import {
  clearNowPlaying,
  getProxyBaseUrl,
  getVideoRating,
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
  onRetry?: () => void;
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
  onFloatingChange?: (floating: boolean) => void;
}

function formatViewCountText(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^([\d,]+)(?:\s*(views?))?$/i);
  if (!match) return trimmed;
  const num = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(num)) return trimmed;
  let compact: string;
  if (num >= 1_000_000_000) {
    compact = `${(num / 1_000_000_000).toFixed(num >= 10_000_000_000 ? 0 : 1).replace(/\.0$/, "")}B`;
  } else if (num >= 1_000_000) {
    compact = `${(num / 1_000_000).toFixed(num >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  } else if (num >= 1_000) {
    compact = `${(num / 1_000).toFixed(num >= 10_000 ? 0 : 1).replace(/\.0$/, "")}K`;
  } else {
    compact = String(num);
  }
  return `${compact} ${match[2] ?? (num === 1 ? "view" : "views")}`;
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
  onRetry,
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
  onFloatingChange,
}: VideoPlayerViewProps) {
  const isMini = mode === "mini";
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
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
  const [desktopScrolledPast, setDesktopScrolledPast] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);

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
    setDescExpanded(false);
    iframeProgressRef.current = {
      time: resumeSeconds,
      duration: streamSet?.details.lengthSeconds ?? video.durationSeconds ?? 0,
      reportedStart: false,
    };
    let cancelled = false;
    void getVideoRating(video.id).then((saved) => {
      if (!cancelled) setRating(saved);
    });
    return () => {
      cancelled = true;
    };
  }, [video.id, resumeSeconds, streamSet?.details.lengthSeconds, video.durationSeconds]);

  useEffect(() => {
    setDesktopScrolledPast(false);
  }, [isMini, video.id]);

  useEffect(() => {
    onFloatingChange?.(!isMini && desktopScrolledPast);
    return () => {
      onFloatingChange?.(false);
    };
  }, [isMini, desktopScrolledPast, onFloatingChange]);

  // On desktop (>= 769px), float the active player in the bottom-right corner when scrolled past
  // so users can browse comments and recommendations while still watching the playing video.
  // On mobile (<= 768px), native CSS `position: sticky; top: 0` keeps the video pinned at the top.
  useEffect(() => {
    if (isMini || typeof window === "undefined" || !window.matchMedia) {
      setDesktopScrolledPast(false);
      return;
    }
    const mq = window.matchMedia("(min-width: 769px)");
    let observer: IntersectionObserver | null = null;

    const bind = () => {
      observer?.disconnect();
      observer = null;
      const target = stageWrapRef.current;
      if (!mq.matches || !target) {
        setDesktopScrolledPast(false);
        return;
      }
      const root = target.closest(".main-scroll");
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          if (!entry.isIntersecting && entry.boundingClientRect.bottom < (entry.rootBounds?.top ?? 0) + 48) {
            setDesktopScrolledPast(true);
          } else if (entry.isIntersecting) {
            setDesktopScrolledPast(false);
          }
        },
        { root, threshold: [0, 0.15] },
      );
      observer.observe(target);
    };

    bind();
    mq.addEventListener("change", bind);
    return () => {
      mq.removeEventListener("change", bind);
      observer?.disconnect();
    };
  }, [isMini, video.id]);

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

  // Keyboard shortcuts (`Space`/`K` play/pause, `I`/`P` mini-player, `T` theater, `F` fullscreen, `?` help).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();

      if (key === "i" || key === "p") {
        e.preventDefault();
        if (isMini) onExpand();
        else onMinimize();
        return;
      }
      if (key === "k" || (key === " " && tag !== "BUTTON" && tag !== "A" && target?.getAttribute("role") !== "button")) {
        e.preventDefault();
        togglePlayPause();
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
  }, [isMini, onExpand, onMinimize, togglePlayPause]);

  const title = streamSet?.details.title ?? video.title;
  const author = streamSet?.details.author ?? video.channelTitle ?? "Unknown Channel";
  const channelId = streamSet?.details.channelId ?? video.channelId;
  const rawViewCount = streamSet?.details.viewCountText ?? video.viewCountText;
  const formattedViewCount = formatViewCountText(rawViewCount);
  const rawDescription =
    streamSet?.details.description ||
    "Shortcuts: I/P mini-player • T theater • F fullscreen • ? help • ⌘K command palette";
  const isLongDescription =
    rawDescription.length > 140 || rawDescription.split("\n").length > 2;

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
              title="Back (Esc) — keeps playing in mini-player"
              aria-label="Back to previous page"
            >
              <ArrowLeft size={16} />
              <span>Back</span>
            </button>
          </div>

          <div className="player-topbar-right">
            {streamSet?.hasPremiumQuality && (
              <span className="premium-badge">
                <Crown size={12} />
                1080p Premium
              </span>
            )}
            {loading && <span className="muted-text">Loading details…</span>}
          </div>
        </div>
      )}

      {!isMini && error && (
        <div className="feed-banner feed-banner-error feed-banner-row" role="alert">
          <span>Couldn&apos;t load full video details: {error}</span>
          {onRetry && (
            <button type="button" className="ghost-toolbar-btn" onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      )}

      <div
        ref={stageWrapRef}
        className={
          isMini
            ? "mini-player-shell"
            : `full-player-stage-wrap ${desktopScrolledPast ? "full-player-stage-floating" : ""}`
        }
      >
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
          {!isMini && desktopScrolledPast && (
            <button
              type="button"
              className="floating-player-return-btn"
              onClick={() =>
                stageWrapRef.current?.closest(".main-scroll")?.scrollTo({ top: 0, behavior: "smooth" })
              }
              title="Back to video"
            >
              <ArrowUp size={13} />
              <span>Back to video</span>
            </button>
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
                className="icon-button-xs mini-player-action-btn"
                onClick={togglePlayPause}
                title={isPlaying ? "Pause" : "Play"}
                aria-label={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button
                type="button"
                className="icon-button-xs mini-player-action-btn"
                onClick={onExpand}
                title="Expand player (I)"
                aria-label="Expand player"
              >
                <Maximize2 size={15} />
              </button>
              <button
                type="button"
                className="icon-button-xs mini-player-action-btn"
                onClick={onClose}
                title="Close player"
                aria-label="Close player"
              >
                <X size={17} />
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
                  {formattedViewCount && (
                    <span className="muted-text" title={rawViewCount ?? undefined}>
                      · {formattedViewCount}
                    </span>
                  )}
                </div>
              </div>

              <ScrollableBar className="player-controls-scroll" ariaLabel="Video actions">
                {onRate && (
                  <>
                    <button
                      type="button"
                      aria-label="Like video"
                      aria-pressed={rating === "LIKE"}
                      className={`chip-button ${rating === "LIKE" ? "chip-active" : ""}`}
                      onClick={() => {
                        const next = rating === "LIKE" ? "INDIFFERENT" : "LIKE";
                        setRating(next);
                        onRate(next);
                      }}
                    >
                      <ThumbsUp size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label="Dislike video"
                      aria-pressed={rating === "DISLIKE"}
                      className={`chip-button ${rating === "DISLIKE" ? "chip-active" : ""}`}
                      onClick={() => {
                        const next = rating === "DISLIKE" ? "INDIFFERENT" : "DISLIKE";
                        setRating(next);
                        onRate(next);
                      }}
                    >
                      <ThumbsDown size={15} />
                    </button>
                  </>
                )}

                {onToggleComments && (
                  <button
                    type="button"
                    aria-pressed={Boolean(commentsOpen)}
                    className={`chip-button ${commentsOpen ? "chip-active" : ""}`}
                    onClick={onToggleComments}
                  >
                    <MessageSquare size={15} />
                    <span>Comments</span>
                  </button>
                )}

                {onToggleWantToWatch && (
                  <button
                    type="button"
                    aria-pressed={isWantToWatch}
                    className={`chip-button ${isWantToWatch ? "chip-active" : ""}`}
                    onClick={() => onToggleWantToWatch(video, !isWantToWatch)}
                    title={isWantToWatch ? "Remove from Want to Watch" : "Tag as Want to Watch"}
                  >
                    <Bookmark size={15} fill={isWantToWatch ? "currentColor" : "none"} />
                    <span>{isWantToWatch ? "Saved" : "Want to Watch"}</span>
                  </button>
                )}

                {onReportAi && (
                  <button
                    type="button"
                    aria-pressed={Boolean(video.isAiGenerated)}
                    className={`chip-button ${video.isAiGenerated ? "chip-ai-flagged" : ""}`}
                    onClick={() => onReportAi(video, video.isAiGenerated ? -1 : 1)}
                    title={
                      video.isAiGenerated
                        ? `Flagged AI${video.aiReasons ? ` (${video.aiReasons})` : ""} — click to mark Not AI`
                        : "Self-report this video as AI-generated"
                    }
                  >
                    {video.isAiGenerated ? <ShieldCheck size={15} /> : <ShieldAlert size={15} />}
                    <span>{video.isAiGenerated ? "Not AI" : "Report AI"}</span>
                  </button>
                )}

                {onMuteTopic && (
                  <button
                    type="button"
                    className="chip-button"
                    onClick={() => onMuteTopic(video)}
                    title="Don't recommend videos about this topic"
                  >
                    <Ban size={15} />
                    <span>Don&apos;t Recommend</span>
                  </button>
                )}

                {onFlagChannelAi && channelId && (
                  <button
                    type="button"
                    className="chip-button"
                    onClick={() => onFlagChannelAi(channelId, author, true)}
                    title="Flag this entire channel as AI-generated so all its videos are hidden"
                  >
                    <span>Flag Channel AI</span>
                  </button>
                )}

                <button
                  type="button"
                  aria-pressed={theaterMode}
                  className="chip-button hide-on-mobile"
                  onClick={() => setTheaterMode((v) => !v)}
                  title="Theater mode (T)"
                >
                  {theaterMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                  <span>Theater</span>
                </button>

                <button
                  type="button"
                  aria-label="Keyboard shortcuts"
                  aria-pressed={showShortcuts}
                  className={`chip-button hide-on-mobile ${showShortcuts ? "chip-active" : ""}`}
                  onClick={() => setShowShortcuts((v) => !v)}
                  title="Keyboard shortcuts (?)"
                >
                  <Keyboard size={15} />
                </button>
              </ScrollableBar>
            </div>

            {showShortcuts && (
              <div className="shortcuts-strip mono">
                <span><kbd>Space</kbd>/<kbd>K</kbd> Play/Pause</span>
                <span><kbd>Esc</kbd> Back / Mini-Player</span>
                <span><kbd>/</kbd> Search</span>
                <span><kbd>I</kbd>/<kbd>P</kbd> Mini-Player</span>
                <span><kbd>T</kbd> Theater</span>
                <span><kbd>F</kbd> Fullscreen</span>
                <span><kbd>⌘K</kbd> Command Palette</span>
                <span><kbd>?</kbd> Toggle Shortcuts</span>
              </div>
            )}

            <div className="player-description-box">
              <p
                className={`player-description ${isLongDescription && !descExpanded ? "player-desc-clamped" : ""}`}
              >
                {rawDescription}
              </p>
              {isLongDescription && (
                <button
                  type="button"
                  className="player-desc-toggle"
                  onClick={() => setDescExpanded((v) => !v)}
                >
                  {descExpanded ? "Show less" : "Show more"}
                </button>
              )}
            </div>
          </div>

          {commentsOpen && commentsSlot}
          {recommendationsSlot}
        </>
      )}
    </div>
  );
}
