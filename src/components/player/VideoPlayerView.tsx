import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  Ban,
  Bookmark,
  Check,
  Crown,
  Download,
  Globe,
  HardDrive,
  Keyboard,
  Layers,
  Maximize2,
  Pause,
  PictureInPicture2,
  Play,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SkipBack,
  SkipForward,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { ScrollableBar } from "../ui/ScrollableBar";
import type { CachedVideoEntry, PlaybackStreamSet, VideoSummary } from "../../types/app";
import {
  clearNowPlaying,
  closeNativePip,
  getProxyBaseUrl,
  getVideoRating,
  isTauriRuntime,
  onMediaControl,
  onMenuAction,
  onPipClosed,
  openNativePip,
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
  cachedStreamUrl?: string | null;
  cachedEntry?: CachedVideoEntry | null;
  onCacheVideo?: (video: VideoSummary) => void;
  onDeleteCachedVideo?: (videoId: string) => void;
  onPlayPrev?: () => void;
  onPlayNext?: () => void;
  canPlayPrev?: boolean;
  canPlayNext?: boolean;
  onVideoEnded?: () => void;
  playlistSlot?: React.ReactNode;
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
  onOpenChannel,
  onReportProgress,
  onReportAi,
  onFlagChannelAi,
  onMuteTopic,
  isWantToWatch = false,
  onToggleWantToWatch,
  onRate,
  cachedStreamUrl = null,
  cachedEntry = null,
  onCacheVideo,
  onDeleteCachedVideo,
  onPlayPrev,
  onPlayNext,
  canPlayPrev = false,
  canPlayNext = false,
  onVideoEnded,
  playlistSlot,
  recommendationsSlot,
  onFloatingChange,
}: VideoPlayerViewProps) {
  const isMini = mode === "mini";
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const lastLocalReportRef = useRef(0);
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

  // Keep latest callback refs so progress/timer effects never tear down on parent re-renders.
  const onReportProgressRef = useRef(onReportProgress);
  onReportProgressRef.current = onReportProgress;
  const onVideoEndedRef = useRef(onVideoEnded);
  onVideoEndedRef.current = onVideoEnded;
  const endedFiredForRef = useRef<string | null>(null);
  const hasReportProgress = Boolean(onReportProgress);

  const [isPlaying, setIsPlaying] = useState(true);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [collectionsExpanded, setCollectionsExpanded] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [rating, setRating] = useState<"LIKE" | "DISLIKE" | "INDIFFERENT">("INDIFFERENT");
  const [proxyBaseUrl, setProxyBaseUrl] = useState<string | null>(null);
  const [desktopScrolledPast, setDesktopScrolledPast] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [nativePipActive, setNativePipActive] = useState(false);
  const [pipResumeVersion, setPipResumeVersion] = useState(0);
  const [preferOnline, setPreferOnline] = useState(false);
  const isDesktopApp = isTauriRuntime();
  const isUsingCached = Boolean(cachedStreamUrl) && !preferOnline;

  useEffect(() => {
    if (!isTauriRuntime()) return;
    void getProxyBaseUrl().then((url) => {
      if (url) setProxyBaseUrl(url);
    });
  }, []);

  // Serve embed wrapper from local HTTP server (http://localhost:<port>/embed/<id>)
  // so WebKit sends a valid `localhost` Referer/Origin header and avoids YouTube Error 150 / 153.
  const embedUrl = useMemo(() => {
    const startSec = initialStartRef.current.id === video.id ? initialStartRef.current.sec : 0;
    if (isTauriRuntime()) {
      if (!proxyBaseUrl) return null;
      const startParam = startSec > 5 ? `?start=${Math.floor(startSec)}` : "";
      return `${proxyBaseUrl}/embed/${encodeURIComponent(video.id)}${startParam}`;
    }
    const startParam = startSec > 5 ? `&start=${Math.floor(startSec)}` : "";
    return `https://www.youtube.com/embed/${encodeURIComponent(video.id)}?autoplay=1&playsinline=1&rel=0&modestbranding=1&enablejsapi=1${startParam}`;
  }, [video.id, proxyBaseUrl, pipResumeVersion]);

  useEffect(() => {
    setIsPlaying(true);
    setRating("INDIFFERENT");
    setDescExpanded(false);
    setNativePipActive(false);
    setPreferOnline(false);
    setShareCopied(false);
    setCollectionsExpanded(false);
    endedFiredForRef.current = null;
    lastLocalReportRef.current = 0;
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
    if (isUsingCached && localVideoRef.current) {
      const el = localVideoRef.current;
      if (el.paused) {
        void el.play();
        setIsPlaying(true);
      } else {
        el.pause();
        setIsPlaying(false);
      }
      return;
    }
    const next = !isPlaying;
    sendIframeCommand(next ? "playVideo" : "pauseVideo");
    setIsPlaying(next);
  }, [isPlaying, isUsingCached, sendIframeCommand]);

  // Real-time Watch History sync via YouTube IFrame postMessage API (when streaming online).
  useEffect(() => {
    if (!hasReportProgress || isUsingCached) return;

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
          if (info.playerState === 0 && endedFiredForRef.current !== video.id) {
            endedFiredForRef.current = video.id;
            onVideoEndedRef.current?.();
          }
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
  }, [hasReportProgress, isUsingCached, video.id, video.durationSeconds]);

  // Keyboard shortcuts (`I`/`P` mini-player, `Shift+P`/`Shift+N` prev/next, `F` fullscreen, `?` help).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();

      if (e.shiftKey && key === "n") {
        e.preventDefault();
        if (canPlayNext) onPlayNext?.();
        return;
      }
      if (e.shiftKey && key === "p") {
        e.preventDefault();
        if (canPlayPrev) onPlayPrev?.();
        return;
      }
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
      } else if (key === "f") {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void containerRef.current?.requestFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMini, onExpand, onMinimize, canPlayNext, canPlayPrev, onPlayNext, onPlayPrev]);

  // Listen for native macOS PiP window closure and seamlessly resume at exact timestamp.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void onPipClosed((payload) => {
      if (payload.videoId === video.id && payload.currentTime > 0) {
        initialStartRef.current = { id: video.id, sec: payload.currentTime };
        iframeProgressRef.current.time = payload.currentTime;
        setPipResumeVersion((v) => v + 1);
      }
      setNativePipActive(false);
      if (payload.expandMain) {
        onExpand();
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [video.id, onExpand]);

  const title = streamSet?.details.title ?? video.title;
  const author = streamSet?.details.author ?? video.channelTitle ?? "Unknown Channel";

  const toggleNativePip = useCallback(async () => {
    if (!isDesktopApp) {
      if (isMini) onExpand();
      else onMinimize();
      return;
    }
    if (nativePipActive) {
      await closeNativePip(true, null);
      return;
    }
    const startSeconds = Math.max(0, Math.floor(iframeProgressRef.current.time || resumeSeconds || 0));
    setNativePipActive(true);
    try {
      await openNativePip({
        videoId: video.id,
        title,
        author,
        startSeconds,
      });
    } catch {
      setNativePipActive(false);
    }
  }, [isDesktopApp, isMini, nativePipActive, onExpand, onMinimize, resumeSeconds, video.id, title, author]);

  const channelId = streamSet?.details.channelId ?? video.channelId;
  const rawViewCount = streamSet?.details.viewCountText ?? video.viewCountText;
  const formattedViewCount = formatViewCountText(rawViewCount);
  const rawDescription =
    streamSet?.details.description ||
    "Shortcuts: I/P mini-player • Shift+P/N prev/next • F fullscreen • ? help • ⌘K command palette";
  const isLongDescription =
    rawDescription.length > 140 || rawDescription.split("\n").length > 2;

  const handleShare = useCallback(async () => {
    const shareUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const input = document.createElement("textarea");
        input.value = shareUrl;
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        document.body.removeChild(input);
      }
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 1800);
    } catch {
      if (typeof navigator.share === "function") {
        void navigator.share({ title, url: shareUrl }).catch(() => {});
      }
    }
  }, [video.id, title]);

  const hasCollectionActions = Boolean(
    (cachedEntry?.status === "ready" && onDeleteCachedVideo) ||
      cachedEntry?.status === "downloading" ||
      cachedEntry?.status === "queued" ||
      (onCacheVideo && !video.isLive) ||
      onToggleWantToWatch ||
      onReportAi ||
      onMuteTopic ||
      (onFlagChannelAi && channelId),
  );
  const hasActiveCollectionBadge = Boolean(
    cachedEntry?.status === "ready" || isWantToWatch || video.isAiGenerated,
  );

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
          if (isUsingCached && localVideoRef.current) {
            void localVideoRef.current.play();
          } else {
            sendIframeCommand("playVideo");
          }
          setIsPlaying(true);
          break;
        case "pause":
          if (isUsingCached && localVideoRef.current) {
            localVideoRef.current.pause();
          } else {
            sendIframeCommand("pauseVideo");
          }
          setIsPlaying(false);
          break;
        case "toggle_pip":
          void toggleNativePip();
          break;
        case "next":
          if (canPlayNext) onPlayNext?.();
          break;
        case "previous":
        case "prev":
          if (canPlayPrev) onPlayPrev?.();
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
  }, [
    isUsingCached,
    sendIframeCommand,
    toggleNativePip,
    togglePlayPause,
    canPlayNext,
    canPlayPrev,
    onPlayNext,
    onPlayPrev,
  ]);

  // Keep `<div className="player-stage">` at the exact same React child position
  // across `isMini === false` and `isMini === true` so `<iframe>` never remounts.
  return (
    <div className={isMini ? "player-host-mini" : "player-page"}>
      {!isMini && (
        <div className="player-topbar">
          <div className="player-topbar-left">
            <button
              className="ghost-toolbar-btn player-back-btn"
              onClick={onBack}
              title="Back (minimizes to Mini-Player)"
            >
              <ArrowLeft size={15} />
              <span>Back</span>
            </button>
          </div>

          <div className="player-topbar-right">
            {isUsingCached && (
              <span className="cached-offline-badge">
                <HardDrive size={11} />
                Cached Offline{cachedEntry?.qualityLabel ? ` · ${cachedEntry.qualityLabel}` : ""}
              </span>
            )}
            {cachedStreamUrl && (
              <button
                type="button"
                className="ghost-toolbar-btn player-source-toggle"
                onClick={() => setPreferOnline((v) => !v)}
                title={isUsingCached ? "Switch to online YouTube player" : "Play from local cache"}
              >
                {isUsingCached ? <Globe size={12} /> : <HardDrive size={12} />}
                <span>{isUsingCached ? "Stream Online" : "Play Cached"}</span>
              </button>
            )}
            {streamSet?.hasPremiumQuality && !isUsingCached && (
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

      <div
        ref={stageWrapRef}
        className={
          isMini
            ? "mini-player-shell"
            : `full-player-stage-wrap ${desktopScrolledPast ? "full-player-stage-floating" : ""}`
        }
      >
        <div className="player-stage" ref={containerRef}>
          {nativePipActive ? (
            <div className="pip-active-placeholder">
              <PictureInPicture2 size={26} />
              <strong>Playing in Picture-in-Picture</strong>
              <p>Floating above other macOS windows and Spaces.</p>
              <div className="pip-active-actions">
                <button
                  type="button"
                  className="primary-btn compact-btn"
                  onClick={() => void closeNativePip(true, null)}
                >
                  Bring back
                </button>
                <button
                  type="button"
                  className="ghost-toolbar-btn"
                  onClick={() => void closeNativePip(false, null)}
                >
                  Stop PiP
                </button>
              </div>
            </div>
          ) : isUsingCached && cachedStreamUrl ? (
            <video
              key={cachedStreamUrl}
              ref={localVideoRef}
              className="player-local-video"
              src={cachedStreamUrl}
              controls
              autoPlay
              playsInline
              onLoadedMetadata={(e) => {
                const startSec =
                  initialStartRef.current.id === video.id ? initialStartRef.current.sec : 0;
                if (startSec > 5 && e.currentTarget.duration > startSec) {
                  e.currentTarget.currentTime = startSec;
                }
              }}
              onPlay={() => setIsPlaying(true)}
              onPause={(e) => {
                setIsPlaying(false);
                onReportProgressRef.current?.(
                  Math.floor(e.currentTarget.currentTime),
                  Math.floor(e.currentTarget.duration || video.durationSeconds || 0),
                  false,
                );
              }}
              onEnded={(e) => {
                setIsPlaying(false);
                onReportProgressRef.current?.(
                  Math.floor(e.currentTarget.duration || e.currentTarget.currentTime),
                  Math.floor(e.currentTarget.duration || video.durationSeconds || 0),
                  true,
                );
                if (endedFiredForRef.current !== video.id) {
                  endedFiredForRef.current = video.id;
                  onVideoEndedRef.current?.();
                }
              }}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                const d = e.currentTarget.duration || video.durationSeconds || 0;
                iframeProgressRef.current.time = t;
                iframeProgressRef.current.duration = d;
                const now = Date.now();
                if (t > 1 && now - lastLocalReportRef.current > 10_000) {
                  lastLocalReportRef.current = now;
                  onReportProgressRef.current?.(Math.floor(t), Math.floor(d), false);
                }
              }}
            />
          ) : embedUrl ? (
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
              {(onPlayPrev || onPlayNext) && (
                <button
                  type="button"
                  className="icon-button-xs mini-player-action-btn"
                  disabled={!canPlayPrev}
                  onClick={() => onPlayPrev?.()}
                  title="Previous video (Shift+P)"
                  aria-label="Previous video"
                >
                  <SkipBack size={15} />
                </button>
              )}
              <button
                type="button"
                className="icon-button-xs mini-player-action-btn"
                onClick={togglePlayPause}
                title={isPlaying ? "Pause" : "Play"}
                aria-label={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? <Pause size={16} /> : <Play size={16} />}
              </button>
              {(onPlayPrev || onPlayNext) && (
                <button
                  type="button"
                  className="icon-button-xs mini-player-action-btn"
                  disabled={!canPlayNext}
                  onClick={() => onPlayNext?.()}
                  title="Next video (Shift+N)"
                  aria-label="Next video"
                >
                  <SkipForward size={15} />
                </button>
              )}
              {isDesktopApp && (
                <button
                  type="button"
                  className="icon-button-xs mini-player-action-btn"
                  onClick={() => void toggleNativePip()}
                  title={nativePipActive ? "Return from Picture-in-Picture (⌘⇧P)" : "Pop out Picture-in-Picture (⌘⇧P)"}
                  aria-label="Picture-in-Picture"
                >
                  <PictureInPicture2 size={15} />
                </button>
              )}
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
                {(onPlayPrev || onPlayNext) && (
                  <div className="player-nav-group">
                    <button
                      type="button"
                      className="chip-button"
                      disabled={!canPlayPrev}
                      onClick={() => onPlayPrev?.()}
                      title="Previous video (Shift+P)"
                      aria-label="Previous video"
                    >
                      <SkipBack size={14} />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      className="chip-button"
                      disabled={!canPlayNext}
                      onClick={() => onPlayNext?.()}
                      title="Next video (Shift+N)"
                      aria-label="Next video"
                    >
                      <span>Next</span>
                      <SkipForward size={14} />
                    </button>
                  </div>
                )}

                {onRate && (
                  <>
                    <button
                      className={`chip-button ${rating === "LIKE" ? "chip-active" : ""}`}
                      onClick={() => {
                        const next = rating === "LIKE" ? "INDIFFERENT" : "LIKE";
                        setRating(next);
                        onRate(next);
                      }}
                      title="Like"
                      aria-label="Like"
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
                      title="Dislike"
                      aria-label="Dislike"
                    >
                      <ThumbsDown size={14} />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  className={`chip-button ${shareCopied ? "chip-active" : ""}`}
                  onClick={() => void handleShare()}
                  title="Copy YouTube video link"
                >
                  {shareCopied ? <Check size={14} /> : <Share2 size={14} />}
                  <span>{shareCopied ? "Copied!" : "Share"}</span>
                </button>

                {hasCollectionActions && (
                  <div
                    className={`player-collection-group ${collectionsExpanded ? "is-expanded" : ""}`}
                  >
                    <button
                      type="button"
                      className={`chip-button player-collection-trigger ${collectionsExpanded || hasActiveCollectionBadge ? "chip-active" : ""}`}
                      aria-expanded={collectionsExpanded}
                      onClick={() => setCollectionsExpanded((v) => !v)}
                      title="Save, cache, AI report & topic controls"
                    >
                      <Layers size={14} />
                      <span>Collection</span>
                      {hasActiveCollectionBadge && !collectionsExpanded && (
                        <span className="player-collection-dot" aria-hidden="true" />
                      )}
                    </button>

                    <div className="player-collection-tray">
                      <div className="player-collection-tray-inner">
                      {cachedEntry?.status === "ready" && onDeleteCachedVideo ? (
                        <button
                          type="button"
                          className="chip-button chip-active"
                          onClick={() => onDeleteCachedVideo(video.id)}
                          title="Cached locally — click to remove from cache"
                        >
                          <HardDrive size={14} />
                          <span>Cached</span>
                        </button>
                      ) : cachedEntry?.status === "downloading" ||
                        cachedEntry?.status === "queued" ? (
                        <button type="button" className="chip-button" disabled>
                          <Download size={14} />
                          <span>Caching {cachedEntry.progressPercent}%</span>
                        </button>
                      ) : (
                        onCacheVideo &&
                        !video.isLive && (
                          <button
                            type="button"
                            className="chip-button"
                            onClick={() => onCacheVideo(video)}
                            title="Download this video to local cache for offline playback"
                          >
                            <Download size={14} />
                            <span>Cache Video</span>
                          </button>
                        )
                      )}

                      {onToggleWantToWatch && (
                        <button
                          className={`chip-button ${isWantToWatch ? "chip-active" : ""}`}
                          onClick={() => onToggleWantToWatch(video, !isWantToWatch)}
                          title={
                            isWantToWatch ? "Remove from Want to Watch" : "Tag as Want to Watch"
                          }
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
                          {video.isAiGenerated ? (
                            <ShieldCheck size={14} />
                          ) : (
                            <ShieldAlert size={14} />
                          )}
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
                      </div>
                    </div>
                  </div>
                )}

                {isDesktopApp && (
                  <button
                    type="button"
                    className={`chip-button hide-on-mobile ${nativePipActive ? "chip-active" : ""}`}
                    onClick={() => void toggleNativePip()}
                    title="Native macOS Picture-in-Picture (⌘⇧P)"
                  >
                    <PictureInPicture2 size={14} />
                    <span>{nativePipActive ? "In PiP" : "PiP"}</span>
                  </button>
                )}

                <button
                  className={`chip-button hide-on-mobile ${showShortcuts ? "chip-active" : ""}`}
                  onClick={() => setShowShortcuts((v) => !v)}
                  title="Keyboard shortcuts (?)"
                >
                  <Keyboard size={14} />
                </button>
              </ScrollableBar>
            </div>

            {showShortcuts && (
              <div className="shortcuts-strip mono">
                <span><kbd>I</kbd>/<kbd>P</kbd> Mini-Player</span>
                <span><kbd>Shift+P</kbd>/<kbd>N</kbd> Prev/Next</span>
                <span><kbd>⌘⇧P</kbd> Native PiP</span>
                <span><kbd>F</kbd> Fullscreen</span>
                <span><kbd>⌘K</kbd> Command Palette</span>
                <span><kbd>Space</kbd>/<kbd>K</kbd> Play/Pause</span>
                <span><kbd>J</kbd>/<kbd>L</kbd> -/+10s</span>
                <span><kbd>M</kbd> Mute</span>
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

          {playlistSlot}
          {recommendationsSlot}
        </>
      )}
    </div>
  );
}
