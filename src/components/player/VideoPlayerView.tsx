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
  Settings2,
  ShieldAlert,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  X,
  Zap,
} from "lucide-react";
import type { PlaybackStreamSet, ProxyStats, StreamFormat, VideoSummary } from "../../types/app";
import {
  clearNowPlaying,
  getProxyBaseUrl,
  getProxyStats,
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
  defaultEngine?: "native" | "direct";
  defaultSpeed?: number;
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

const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

type WebkitVideoElement = HTMLVideoElement & {
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitPresentationMode?: string;
  webkitSetPresentationMode?: (mode: "inline" | "picture-in-picture" | "fullscreen") => void;
};

function formatMediaError(err: MediaError | null): string {
  if (!err) return "Playback failed in WebView.";
  switch (err.code) {
    case MediaError.MEDIA_ERR_ABORTED:
      return "Playback aborted.";
    case MediaError.MEDIA_ERR_NETWORK:
      return "Network error while streaming video chunks.";
    case MediaError.MEDIA_ERR_DECODE:
      return "Decoder error — switch to Premium Player or an H.264 quality.";
    case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
      return "Stream blocked or unsupported — switch to Premium Player for ad-free playback.";
    default:
      return err.message || "Unknown playback error.";
  }
}

export function VideoPlayerView({
  mode,
  video,
  streamSet,
  loading,
  error,
  resumeSeconds = 0,
  defaultEngine = "native",
  defaultSpeed = 1,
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
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const appliedResumeRef = useRef(false);
  const pendingPipRef = useRef(false);
  const videoWaitingRef = useRef(false);
  const audioWaitingRef = useRef(false);
  const iframeProgressRef = useRef<{ time: number; duration: number; reportedStart: boolean }>({
    time: 0,
    duration: 0,
    reportedStart: false,
  });

  // Lock initial start timestamp per video.id so resumeSeconds updates never reload the iframe!
  const initialStartRef = useRef<{ id: string; sec: number }>({ id: video.id, sec: resumeSeconds });
  if (initialStartRef.current.id !== video.id) {
    initialStartRef.current = { id: video.id, sec: resumeSeconds };
  }

  const [engine, setEngine] = useState<"native" | "direct">(defaultEngine);
  const [isPlaying, setIsPlaying] = useState(true);
  const [pipActive, setPipActive] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);
  const [selectedItag, setSelectedItag] = useState<number | null>(null);
  const [playbackRate, setPlaybackRate] = useState(defaultSpeed);
  const [showSettings, setShowSettings] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [rating, setRating] = useState<"LIKE" | "DISLIKE" | "INDIFFERENT">("INDIFFERENT");
  const [proxyBaseUrl, setProxyBaseUrl] = useState<string | null>(null);
  const [proxyStats, setProxyStats] = useState<ProxyStats | null>(null);
  const [bufferAheadSec, setBufferAheadSec] = useState(0);

  // Keep latest callback ref so progress/timer effects never tear down on parent re-renders!
  const onReportProgressRef = useRef(onReportProgress);
  onReportProgressRef.current = onReportProgress;
  const hasReportProgress = Boolean(onReportProgress);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    void getProxyBaseUrl().then((url) => {
      if (url) setProxyBaseUrl(url);
    });
  }, []);

  // In Tauri desktop (tauri://localhost), serve the embed wrapper from our local HTTP server
  // (http://127.0.0.1:<port>/embed/<id>) so WebKit sends a valid HTTP Referer header and avoids
  // YouTube Error 153 ("Video player configuration error").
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
    // Prefer single muxed progressive H.264 MP4 (e.g. 720p itag 22) by default in Rust Proxy mode:
    // ONE decoder, ONE clock, ZERO A/V desync, ZERO dual-stream buffering lag!
    // Users can still switch to adaptive 1080p/4K manually in the Quality menu.
    const bestProgressiveHd = streamSet.progressiveFormats.find(
      (f) => f.mimeType.startsWith("video/mp4") && (f.height ?? 0) >= 720,
    );
    if (bestProgressiveHd) return bestProgressiveHd;
    const anyProgressive = streamSet.progressiveFormats.find((f) =>
      f.mimeType.startsWith("video/mp4"),
    );
    if (anyProgressive) return anyProgressive;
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
    setIsPlaying(true);
  }, [video.id, activeFormat?.itag, engine]);

  useEffect(() => {
    setFallbackNotice(null);
  }, [video.id]);

  const fallbackToPremium = useCallback((reason: string) => {
    const cur = videoRef.current?.currentTime ?? 0;
    if (cur > 5) {
      initialStartRef.current = { id: video.id, sec: Math.floor(cur) };
    }
    setMediaError(null);
    setFallbackNotice(reason);
    setEngine("native");
  }, [video.id]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
    if (audioRef.current) audioRef.current.playbackRate = playbackRate;
  }, [playbackRate, activeFormat]);

  // Hard-clock sync helper (no pitch/rate warping!) for adaptive video+audio streams.
  const syncAudioTime = useCallback(
    (forceSeek = false) => {
      const vid = videoRef.current;
      const aud = audioRef.current;
      if (!companionAudio || !vid || !aud) return;
      const drift = Math.abs(vid.currentTime - aud.currentTime);
      if (forceSeek || drift > 0.12) {
        aud.currentTime = vid.currentTime;
      }
      if (aud.playbackRate !== vid.playbackRate) {
        aud.playbackRate = vid.playbackRate;
      }
    },
    [companionAudio],
  );

  // Frame-accurate rAF sync monitor for adaptive streams (zero React re-renders!).
  useEffect(() => {
    if (engine !== "direct" || !companionAudio) return;
    let rafId = 0;
    let lastCheck = 0;
    const tick = (now: number) => {
      if (now - lastCheck >= 150) {
        lastCheck = now;
        const vid = videoRef.current;
        const aud = audioRef.current;
        if (vid && aud && !vid.paused && !videoWaitingRef.current && !audioWaitingRef.current) {
          if (Math.abs(vid.currentTime - aud.currentTime) > 0.12) {
            aud.currentTime = vid.currentTime;
          }
          if (aud.paused) {
            void aud.play().catch(() => {});
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [engine, companionAudio, activeFormat?.itag]);

  // Sample live buffer-ahead seconds & Rust proxy RAM cache stats ONLY when visible (zero idle CPU).
  useEffect(() => {
    if (engine !== "direct" || isMini) return;
    const poll = () => {
      const el = videoRef.current;
      if (el && el.buffered.length > 0) {
        const now = el.currentTime;
        let ahead = 0;
        for (let i = 0; i < el.buffered.length; i += 1) {
          if (el.buffered.start(i) <= now + 0.5 && el.buffered.end(i) > now) {
            ahead = el.buffered.end(i) - now;
            break;
          }
        }
        setBufferAheadSec(ahead);
      }
      if (showSettings) {
        void getProxyStats().then((s) => {
          if (s) setProxyStats(s);
        });
      }
    };
    poll();
    const timer = window.setInterval(poll, showSettings ? 1200 : 3500);
    return () => window.clearInterval(timer);
  }, [engine, isMini, showSettings, video.id]);

  const sendIframeCommand = useCallback((func: string) => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args: [] }),
      "*",
    );
  }, []);

  const togglePlayPause = useCallback(() => {
    if (engine === "native") {
      const next = !isPlaying;
      sendIframeCommand(next ? "playVideo" : "pauseVideo");
      setIsPlaying(next);
      return;
    }
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  }, [engine, isPlaying, sendIframeCommand]);

  const enterVideoElementPiP = useCallback(async (el: WebkitVideoElement): Promise<boolean> => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        setPipActive(false);
        return true;
      }
      if (document.pictureInPictureEnabled && typeof el.requestPictureInPicture === "function") {
        await el.requestPictureInPicture();
        setPipActive(true);
        return true;
      }
      if (
        typeof el.webkitSupportsPresentationMode === "function" &&
        el.webkitSupportsPresentationMode("picture-in-picture") &&
        typeof el.webkitSetPresentationMode === "function"
      ) {
        const nextMode =
          el.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture";
        el.webkitSetPresentationMode(nextMode);
        setPipActive(nextMode === "picture-in-picture");
        return true;
      }
    } catch {
      // Fall back to in-app floating Mini-Player below.
    }
    return false;
  }, []);

  // Universal 1-Click Picture-in-Picture across both Premium Player and Rust Proxy modes!
  const handleTogglePiP = useCallback(async () => {
    if (engine === "direct" && videoRef.current) {
      const ok = await enterVideoElementPiP(videoRef.current as WebkitVideoElement);
      if (!ok && !isMini) onMinimize();
      return;
    }

    // In Premium IFrame mode: if direct stream is resolved, seamlessly switch to Direct <video> and pop into OS PiP;
    // otherwise dock into the persistent floating Mini-Player immediately!
    if (activeFormat) {
      sendIframeCommand("pauseVideo");
      pendingPipRef.current = true;
      setEngine("direct");
    } else if (!isMini) {
      onMinimize();
    }
  }, [engine, activeFormat, enterVideoElementPiP, isMini, onMinimize, sendIframeCommand]);

  // Reset iframe progress ref on video change.
  useEffect(() => {
    iframeProgressRef.current = {
      time: resumeSeconds,
      duration: streamSet?.details.lengthSeconds ?? video.durationSeconds ?? 0,
      reportedStart: false,
    };
  }, [video.id, resumeSeconds, streamSet?.details.lengthSeconds, video.durationSeconds]);

  // Real-time Watch History sync for Premium Player (`iframe`) via YouTube IFrame postMessage API!
  useEffect(() => {
    if (engine !== "native" || !hasReportProgress) return;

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
      let data: { event?: string; info?: { currentTime?: number; duration?: number; playerState?: number } };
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
        const playing = info.playerState === 1;
        setIsPlaying(playing);
        // Save immediately when playback begins, pauses, or ends.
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
    const listenPing = window.setInterval(sendListen, 1200);
    const progressTimer = window.setInterval(() => {
      if (iframeProgressRef.current.time > 1) {
        onReportProgressRef.current?.(
          Math.floor(iframeProgressRef.current.time),
          Math.floor(iframeProgressRef.current.duration || video.durationSeconds || 0),
          false,
        );
      }
    }, 10_000);

    // Record the video in Watch History shortly after opening even if iframe messages are delayed.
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
  }, [engine, hasReportProgress, video.id, video.durationSeconds]);

  // Periodic watchtime progress reporting (for Direct mode).
  useEffect(() => {
    if (engine !== "direct" || !hasReportProgress) return;
    const timer = window.setInterval(() => {
      const el = videoRef.current;
      if (el && !el.paused && el.duration > 0) {
        onReportProgressRef.current?.(Math.floor(el.currentTime), Math.floor(el.duration), false);
      }
    }, 15_000);
    return () => {
      window.clearInterval(timer);
      const el = videoRef.current;
      if (el && el.duration > 0 && el.currentTime > 1) {
        onReportProgressRef.current?.(Math.floor(el.currentTime), Math.floor(el.duration), true);
      }
    };
  }, [engine, hasReportProgress, video.id]);

  // Keyboard shortcuts (`I` mini-player, `P` PiP, `T` theater, `F` fullscreen, `J/K/L`, `M`).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();

      if (key === "i") {
        e.preventDefault();
        if (isMini) onExpand();
        else onMinimize();
        return;
      }
      if (key === "p") {
        e.preventDefault();
        void handleTogglePiP();
        return;
      }
      if (isMini) return;

      if (key === "?") {
        e.preventDefault();
        setShowShortcuts((v) => !v);
        return;
      }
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
          togglePlayPause();
          break;
        case "j":
          e.preventDefault();
          el.currentTime = Math.max(0, el.currentTime - 10);
          syncAudioTime(true);
          break;
        case "l":
          e.preventDefault();
          el.currentTime = Math.min(el.duration || Infinity, el.currentTime + 10);
          syncAudioTime(true);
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
            syncAudioTime(true);
          }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [engine, handleTogglePiP, isMini, onExpand, onMinimize, syncAudioTime, togglePlayPause]);

  const title = streamSet?.details.title ?? video.title;
  const author = streamSet?.details.author ?? video.channelTitle ?? "Unknown Channel";
  const channelId = streamSet?.details.channelId ?? video.channelId;

  // Sync metadata & play state to macOS Now Playing (Control Center / Lock Screen / Media Keys).
  useEffect(() => {
    void updateNowPlaying({
      title,
      author,
      thumbnailUrl: streamSet?.details.thumbnailUrl ?? video.thumbnailUrl,
      isPlaying,
      durationSeconds: streamSet?.details.lengthSeconds ?? video.durationSeconds,
    });
  }, [title, author, streamSet?.details.thumbnailUrl, streamSet?.details.lengthSeconds, video.thumbnailUrl, video.durationSeconds, isPlaying]);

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
      const el = videoRef.current;
      switch (cmd) {
        case "toggle":
        case "playback_toggle":
          togglePlayPause();
          break;
        case "play":
          if (engine === "native") {
            sendIframeCommand("playVideo");
            setIsPlaying(true);
          } else if (el) {
            void el.play().catch(() => {});
            setIsPlaying(true);
          }
          break;
        case "pause":
          if (engine === "native") {
            sendIframeCommand("pauseVideo");
            setIsPlaying(false);
          } else if (el) {
            el.pause();
            setIsPlaying(false);
          }
          break;
        case "seek_back":
        case "playback_seek_back":
          if (el && engine === "direct") {
            el.currentTime = Math.max(0, el.currentTime - 10);
            syncAudioTime();
          }
          break;
        case "seek_forward":
        case "playback_seek_forward":
          if (el && engine === "direct") {
            el.currentTime = Math.min(el.duration || Infinity, el.currentTime + 10);
            syncAudioTime();
          }
          break;
        case "playback_mute":
          if (el && engine === "direct") {
            el.muted = !el.muted;
            if (audioRef.current) audioRef.current.muted = el.muted;
          }
          break;
        case "toggle_pip":
          void handleTogglePiP();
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
  }, [engine, handleTogglePiP, sendIframeCommand, syncAudioTime, togglePlayPause]);

  // IMPORTANT: Keep `<div className="player-stage">` at the exact same React child position
  // across `isMini === false` and `isMini === true` so `<iframe>`/`<video>` NEVER remounts!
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
            <button className="ghost-toolbar-btn player-back-btn" onClick={onBack} title="Back (docks to Mini-Player)">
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
            <div className="engine-toggle" role="group" aria-label="Player engine">
              <button
                className={`engine-btn ${engine === "native" ? "engine-btn-active" : ""}`}
                onClick={() => {
                  setFallbackNotice(null);
                  setEngine("native");
                }}
                title="Recommended: Authenticated YouTube player (Premium 1080p/4K, zero ads, guaranteed synced audio, zero 403s)"
              >
                Premium Player
              </button>
              <button
                className={`engine-btn ${engine === "direct" ? "engine-btn-active" : ""}`}
                onClick={() => {
                  setFallbackNotice(null);
                  setEngine("direct");
                }}
                title="Experimental direct stream proxy (YouTube blocks unauthenticated audio past 1 MiB via HTTP 403)"
              >
                Rust Proxy
              </button>
            </div>
          </div>
        </div>
      )}

      {!isMini && fallbackNotice && (
        <div className="feed-banner fallback-info-banner">
          <span>{fallbackNotice}</span>
          <button
            type="button"
            className="ghost-toolbar-btn compact-clear-btn"
            onClick={() => setFallbackNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className={isMini ? "mini-player-shell" : "full-player-stage-wrap"}>
        <div className="player-stage" ref={containerRef}>
          {engine === "native" ? (
            embedUrl ? (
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
            )
          ) : (
            <>
              {loading && !activeFormat && (
                <div className="player-loading">Resolving playable stream via Rust proxy...</div>
              )}
              {(error || mediaError) && !isMini && (
                <div className="player-error player-error-row">
                  <span>{error ?? mediaError}</span>
                  <button
                    type="button"
                    className="primary-btn compact-btn"
                    onClick={() => {
                      setMediaError(null);
                      setEngine("native");
                    }}
                  >
                    Switch to Premium Player
                  </button>
                </div>
              )}

              {activeFormat && (
                <>
                  <video
                    key={activeFormat.url}
                    ref={videoRef}
                    className="player-video"
                    src={activeFormat.url}
                    controls={!isMini}
                    autoPlay
                    playsInline
                    preload="auto"
                    onLoadedMetadata={(e) => {
                      const el = e.currentTarget as WebkitVideoElement;
                      if (
                        !appliedResumeRef.current &&
                        resumeSeconds > 5 &&
                        el.duration > resumeSeconds + 5
                      ) {
                        el.currentTime = resumeSeconds;
                        appliedResumeRef.current = true;
                        syncAudioTime(true);
                      }
                      if (pendingPipRef.current) {
                        pendingPipRef.current = false;
                        void enterVideoElementPiP(el);
                      }
                    }}
                    onPlay={() => {
                      setIsPlaying(true);
                      if (companionAudio && audioRef.current && !audioWaitingRef.current) {
                        syncAudioTime(true);
                        void audioRef.current.play().catch(() => {});
                      }
                    }}
                    onPlaying={() => {
                      videoWaitingRef.current = false;
                      setIsPlaying(true);
                      if (companionAudio && audioRef.current && !audioWaitingRef.current) {
                        syncAudioTime(true);
                        if (audioRef.current.paused) {
                          void audioRef.current.play().catch(() => {});
                        }
                      }
                    }}
                    onWaiting={() => {
                      videoWaitingRef.current = true;
                      audioRef.current?.pause();
                    }}
                    onSeeking={() => {
                      audioRef.current?.pause();
                    }}
                    onPause={(e) => {
                      setIsPlaying(false);
                      audioRef.current?.pause();
                      if (onReportProgressRef.current && e.currentTarget.duration > 0) {
                        onReportProgressRef.current(
                          Math.floor(e.currentTarget.currentTime),
                          Math.floor(e.currentTarget.duration),
                          false,
                        );
                      }
                    }}
                    onSeeked={() => {
                      videoWaitingRef.current = false;
                      syncAudioTime(true);
                      if (videoRef.current && !videoRef.current.paused && audioRef.current) {
                        void audioRef.current.play().catch(() => {});
                      }
                    }}
                    onTimeUpdate={() => syncAudioTime(false)}
                    onVolumeChange={(e) => {
                      if (audioRef.current) {
                        audioRef.current.volume = e.currentTarget.volume;
                        audioRef.current.muted = e.currentTarget.muted;
                      }
                    }}
                    onError={(e) => {
                      pendingPipRef.current = false;
                      const err = e.currentTarget.error;
                      if (
                        err &&
                        (err.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED ||
                          err.code === MediaError.MEDIA_ERR_NETWORK)
                      ) {
                        fallbackToPremium(
                          "YouTube blocked direct Rust Proxy playback (PO-Token HTTP 403). Switched seamlessly to Premium Player for synced, lag-free playback.",
                        );
                        return;
                      }
                      setMediaError(formatMediaError(err));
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
                      onWaiting={() => {
                        audioWaitingRef.current = true;
                        videoRef.current?.pause();
                      }}
                      onCanPlay={() => {
                        if (!audioWaitingRef.current) return;
                        audioWaitingRef.current = false;
                        const vid = videoRef.current;
                        const aud = audioRef.current;
                        if (vid && aud && !videoWaitingRef.current) {
                          aud.currentTime = vid.currentTime;
                          void vid.play().catch(() => {});
                          void aud.play().catch(() => {});
                        }
                      }}
                      onError={() => {
                        fallbackToPremium(
                          "YouTube blocked direct adaptive audio at 1 MiB (HTTP 403 PO-Token). Switched seamlessly to Premium Player for synced audio & smooth playback.",
                        );
                      }}
                    />
                  )}
                </>
              )}
            </>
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
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <button
                type="button"
                className={`icon-button-xs ${pipActive ? "text-green" : ""}`}
                onClick={() => void handleTogglePiP()}
                title="Picture-in-Picture (P)"
                aria-label="Picture-in-Picture"
              >
                <PictureInPicture2 size={14} />
              </button>
              <button
                type="button"
                className="icon-button-xs"
                onClick={onExpand}
                title="Expand player (I)"
                aria-label="Expand player"
              >
                <Maximize2 size={14} />
              </button>
              <button
                type="button"
                className="icon-button-xs"
                onClick={onClose}
                title="Close player"
                aria-label="Close player"
              >
                <X size={15} />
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
                  title="Minimize to Mini-Player (I)"
                >
                  <ChevronDown size={14} />
                  <span>Mini</span>
                </button>

                <button
                  className={`chip-button ${pipActive ? "chip-active" : ""}`}
                  onClick={() => void handleTogglePiP()}
                  title="Picture-in-Picture (P)"
                >
                  <PictureInPicture2 size={14} />
                  <span>PiP</span>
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

                {engine === "direct" && (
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
                      <div className="settings-popover settings-popover-pro">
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
                                {f.isProgressive ? "Synced MP4" : f.codec.split(".")[0]})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="settings-group">
                          <label>Speed</label>
                          <div className="speed-pill-row">
                            {[0.75, 1, 1.25, 1.5, 2].map((s) => (
                              <button
                                key={s}
                                type="button"
                                className={`speed-mini-pill ${playbackRate === s ? "speed-mini-pill-active" : ""}`}
                                onClick={() => setPlaybackRate(s)}
                              >
                                {s}x
                              </button>
                            ))}
                          </div>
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

                        <div className="proxy-telemetry-box">
                          <div className="proxy-telemetry-title">
                            <Zap size={12} />
                            <span>Rust Proxy Engine</span>
                          </div>
                          <div className="proxy-telemetry-grid mono">
                            <span>Buffer</span>
                            <span>{bufferAheadSec.toFixed(1)}s ahead</span>
                            <span>Cache hit</span>
                            <span>
                              {proxyStats ? `${proxyStats.hitRatePercent.toFixed(0)}%` : "—"}
                            </span>
                            <span>Prefetched</span>
                            <span>{proxyStats?.prefetchedChunks ?? 0} chunks</span>
                            <span>RAM cache</span>
                            <span>
                              {proxyStats
                                ? `${(proxyStats.cachedBytes / (1024 * 1024)).toFixed(1)} MB`
                                : "0 MB"}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {showShortcuts && (
              <div className="shortcuts-strip mono">
                <span><kbd>I</kbd> Mini-Player</span>
                <span><kbd>P</kbd> Picture-in-Picture</span>
                <span><kbd>T</kbd> Theater</span>
                <span><kbd>F</kbd> Fullscreen</span>
                <span><kbd>Space</kbd>/<kbd>K</kbd> Play/Pause</span>
                <span><kbd>J</kbd>/<kbd>L</kbd> -/+10s</span>
                <span><kbd>M</kbd> Mute</span>
                <span><kbd>,</kbd>/<kbd>.</kbd> Speed</span>
                <span><kbd>0</kbd>–<kbd>9</kbd> Seek %</span>
                <span><kbd>⌘K</kbd> Command Palette</span>
              </div>
            )}

            <p className="player-description">
              {streamSet?.details.description ||
                "Shortcuts: I mini-player • P picture-in-picture • T theater • F fullscreen • Space/K play-pause • J/L -/+10s"}
            </p>
          </div>

          {commentsOpen && commentsSlot}
          {recommendationsSlot}
        </>
      )}
    </div>
  );
}
