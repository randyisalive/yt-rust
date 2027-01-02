import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import BlockIcon from "@mui/icons-material/Block";
import BookmarkIcon from "@mui/icons-material/Bookmark";
import PersonOffOutlinedIcon from "@mui/icons-material/PersonOffOutlined";
import ThumbDownOffAltOutlinedIcon from "@mui/icons-material/ThumbDownOffAltOutlined";
import WatchLaterOutlinedIcon from "@mui/icons-material/WatchLaterOutlined";
import BookmarkBorderOutlinedIcon from "@mui/icons-material/BookmarkBorderOutlined";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import FullscreenIcon from "@mui/icons-material/Fullscreen";
import FullscreenExitIcon from "@mui/icons-material/FullscreenExit";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import KeyboardOutlinedIcon from "@mui/icons-material/KeyboardOutlined";
import LayersOutlinedIcon from "@mui/icons-material/LayersOutlined";
import OpenInFullIcon from "@mui/icons-material/OpenInFull";
import PauseIcon from "@mui/icons-material/Pause";
import PictureInPictureAltOutlinedIcon from "@mui/icons-material/PictureInPictureAltOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import PublicIcon from "@mui/icons-material/Public";
import ReportProblemOutlinedIcon from "@mui/icons-material/ReportProblemOutlined";
import ShareOutlinedIcon from "@mui/icons-material/ShareOutlined";
import SkipNextIcon from "@mui/icons-material/SkipNext";
import SkipPreviousIcon from "@mui/icons-material/SkipPrevious";
import StorageOutlinedIcon from "@mui/icons-material/StorageOutlined";
import ThumbDownIcon from "@mui/icons-material/ThumbDown";
import ThumbDownOutlinedIcon from "@mui/icons-material/ThumbDownOutlined";
import ThumbUpIcon from "@mui/icons-material/ThumbUp";
import ThumbUpOutlinedIcon from "@mui/icons-material/ThumbUpOutlined";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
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
import { FONT_MONO } from "../../theme";
import type { CachedVideoEntry, PlaybackStreamSet, VideoSummary } from "../../types/app";
import { ScrollableBar } from "../ui/ScrollableBar";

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
  onNotInterested?: (video: VideoSummary) => void;
  onBlockChannel?: (channelId: string, channelTitle: string) => void;
  onAddWatchLater?: (video: VideoSummary) => void;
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

type WebkitDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type WebkitElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

function getFullscreenElement(): Element | null {
  return document.fullscreenElement ?? (document as WebkitDocument).webkitFullscreenElement ?? null;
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
  onNotInterested,
  onBlockChannel,
  onAddWatchLater,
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
  const [isVideoFullscreen, setIsVideoFullscreen] = useState(false);
  const [fsHintVisible, setFsHintVisible] = useState(false);
  const fsHintTimerRef = useRef<number | null>(null);
  const isDesktopApp = isTauriRuntime();
  const isUsingCached = Boolean(cachedStreamUrl) && !preferOnline;
  const isCompact = isMini || desktopScrolledPast;

  // Keep the YouTube iframe's own layout box constant across Full <-> Floating <-> Mini
  // transitions by scaling it with CSS transform. WKWebView shrinks nested cross-origin
  // iframes by (newW / oldW) when their layout dimensions change dynamically.
  const [fullStageSize, setFullStageSize] = useState<{ width: number; height: number }>(() => {
    if (typeof window !== "undefined") {
      const w = Math.round(Math.min(1180, Math.max(640, window.innerWidth - 280)));
      return { width: w, height: Math.round((w * 9) / 16) };
    }
    return { width: 960, height: 540 };
  });
  const [compactStageSize, setCompactStageSize] = useState<{ width: number; height: number }>({
    width: isMini ? 336 : 352,
    height: isMini ? 189 : 198,
  });

  useLayoutEffect(() => {
    if (!isCompact) {
      const el = stageWrapRef.current;
      if (!el) return;
      const updateFull = () => {
        const rect = el.getBoundingClientRect();
        const width = Math.round(rect.width);
        const height = Math.round(rect.height);
        if (width >= 100 && height >= 56) {
          setFullStageSize((prev) =>
            prev.width === width && prev.height === height ? prev : { width, height },
          );
        }
      };
      updateFull();
      if (typeof ResizeObserver === "undefined") return;
      const ro = new ResizeObserver(updateFull);
      ro.observe(el);
      return () => ro.disconnect();
    }

    const fallback = { width: isMini ? 336 : 352, height: isMini ? 189 : 198 };
    const el = containerRef.current;
    if (!el) {
      setCompactStageSize(fallback);
      return;
    }
    const updateCompact = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      if (width >= 100 && height >= 56) {
        setCompactStageSize((prev) =>
          prev.width === width && prev.height === height ? prev : { width, height },
        );
      } else {
        setCompactStageSize((prev) =>
          prev.width === fallback.width && prev.height === fallback.height ? prev : fallback,
        );
      }
    };
    updateCompact();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateCompact);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isCompact, isMini, video.id]);

  const iframeStyle = useMemo<React.CSSProperties>(() => {
    if (!isCompact || fullStageSize.width <= 0 || fullStageSize.height <= 0) {
      return {
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        transform: "none",
        transformOrigin: "top left",
      };
    }
    const sx = compactStageSize.width / fullStageSize.width;
    const sy = compactStageSize.height / fullStageSize.height;
    return {
      position: "absolute",
      top: 0,
      left: 0,
      width: `${fullStageSize.width}px`,
      height: `${fullStageSize.height}px`,
      transform: `scale(${sx}, ${sy})`,
      transformOrigin: "top left",
    };
  }, [isCompact, fullStageSize, compactStageSize]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    void getProxyBaseUrl().then((url) => {
      if (url) setProxyBaseUrl(url);
    });
  }, []);

  const embedUrl = useMemo(() => {
    const startSec = initialStartRef.current.id === video.id ? initialStartRef.current.sec : 0;
    if (isTauriRuntime()) {
      if (!proxyBaseUrl) return null;
      const startParam = startSec > 5 ? `?start=${Math.floor(startSec)}` : "";
      return `${proxyBaseUrl}/embed/${encodeURIComponent(video.id)}${startParam}`;
    }
    const startParam = startSec > 5 ? `&start=${Math.floor(startSec)}` : "";
    return `https://www.youtube.com/embed/${encodeURIComponent(video.id)}?autoplay=1&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&fs=0&enablejsapi=1${startParam}`;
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

  const enterVideoFullscreen = useCallback(() => {
    setIsVideoFullscreen(true);
    setFsHintVisible(true);
    if (fsHintTimerRef.current !== null) {
      window.clearTimeout(fsHintTimerRef.current);
    }
    fsHintTimerRef.current = window.setTimeout(() => {
      setFsHintVisible(false);
      fsHintTimerRef.current = null;
    }, 2800);
    stageWrapRef.current?.closest(".main-scroll")?.scrollTo({ top: 0, behavior: "auto" });
    const root = document.documentElement as WebkitElement;
    if (!getFullscreenElement()) {
      const req = root.requestFullscreen?.bind(root) ?? root.webkitRequestFullscreen?.bind(root);
      if (req) {
        void Promise.resolve(req()).catch(() => {
          // Keep CSS viewport fullscreen active if OS fullscreen is denied/unsupported.
        });
      }
    }
  }, []);

  const exitVideoFullscreen = useCallback(() => {
    setIsVideoFullscreen(false);
    setFsHintVisible(false);
    if (fsHintTimerRef.current !== null) {
      window.clearTimeout(fsHintTimerRef.current);
      fsHintTimerRef.current = null;
    }
    if (getFullscreenElement()) {
      const doc = document as WebkitDocument;
      const exit = doc.exitFullscreen?.bind(doc) ?? doc.webkitExitFullscreen?.bind(doc);
      if (exit) {
        void Promise.resolve(exit()).catch(() => {});
      }
    }
  }, []);

  const toggleVideoFullscreen = useCallback(() => {
    if (isVideoFullscreen) exitVideoFullscreen();
    else enterVideoFullscreen();
  }, [isVideoFullscreen, enterVideoFullscreen, exitVideoFullscreen]);

  const scrollToRecommendations = useCallback(() => {
    const el = document.getElementById("player-recommendations");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    stageWrapRef.current
      ?.closest(".main-scroll")
      ?.scrollTo({ top: window.innerHeight * 0.9, behavior: "smooth" });
  }, []);

  useEffect(() => {
    const active = isVideoFullscreen && !isMini;
    document.documentElement.classList.toggle("video-fullscreen-active", active);
  }, [isVideoFullscreen, isMini]);

  useEffect(() => {
    if (isMini && isVideoFullscreen) {
      exitVideoFullscreen();
    }
  }, [isMini, isVideoFullscreen, exitVideoFullscreen]);

  useEffect(() => {
    const onFsChange = () => {
      const fsEl = getFullscreenElement();
      if (!fsEl) {
        setIsVideoFullscreen(false);
        setFsHintVisible(false);
        return;
      }
      // Fallback: if the iframe or local <video> somehow entered native fullscreen directly,
      // promote to documentElement so the user can still scroll down to recommendations.
      if (fsEl === iframeRef.current || fsEl === localVideoRef.current) {
        setIsVideoFullscreen(true);
        const root = document.documentElement as WebkitElement;
        const req = root.requestFullscreen?.bind(root) ?? root.webkitRequestFullscreen?.bind(root);
        if (req) {
          void Promise.resolve(req()).catch(() => {});
        }
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (fsHintTimerRef.current !== null) {
        window.clearTimeout(fsHintTimerRef.current);
      }
      document.documentElement.classList.remove("video-fullscreen-active");
      if (getFullscreenElement() === document.documentElement) {
        const doc = document as WebkitDocument;
        const exit = doc.exitFullscreen?.bind(doc) ?? doc.webkitExitFullscreen?.bind(doc);
        if (exit) {
          void Promise.resolve(exit()).catch(() => {});
        }
      }
    };
  }, []);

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
        e.preventDefault();
        toggleVideoFullscreen();
      } else if (key === "escape" && isVideoFullscreen && !getFullscreenElement()) {
        e.preventDefault();
        exitVideoFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isMini,
    onExpand,
    onMinimize,
    canPlayNext,
    canPlayPrev,
    onPlayNext,
    onPlayPrev,
    isVideoFullscreen,
    toggleVideoFullscreen,
    exitVideoFullscreen,
  ]);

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
      onAddWatchLater ||
      onReportAi ||
      onMuteTopic ||
      onNotInterested ||
      (onBlockChannel && channelId) ||
      (onFlagChannelAi && channelId),
  );
  const hasActiveCollectionBadge = Boolean(
    cachedEntry?.status === "ready" || isWantToWatch || video.isAiGenerated,
  );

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
    <Box className={isMini ? "player-host-mini" : "player-page"}>
      {!isMini && (
        <Stack
          className="player-top-bar"
          direction="row"
          sx={{
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 1,
            mb: 1.25,
          }}
        >
          <Button
            size="small"
            color="inherit"
            startIcon={<ArrowBackIcon fontSize="small" />}
            onClick={onBack}
            title="Back (minimizes to Mini-Player)"
          >
            Back
          </Button>

          <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
            {isUsingCached && (
              <Chip
                size="small"
                color="success"
                variant="outlined"
                icon={<StorageOutlinedIcon sx={{ fontSize: 13 }} />}
                label={`Cached Offline${cachedEntry?.qualityLabel ? ` · ${cachedEntry.qualityLabel}` : ""}`}
                sx={{ height: 24, fontSize: 11.5 }}
              />
            )}
            {cachedStreamUrl && (
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                startIcon={
                  isUsingCached ? (
                    <PublicIcon sx={{ fontSize: 14 }} />
                  ) : (
                    <StorageOutlinedIcon sx={{ fontSize: 14 }} />
                  )
                }
                onClick={() => setPreferOnline((v) => !v)}
                title={isUsingCached ? "Switch to online YouTube player" : "Play from local cache"}
              >
                {isUsingCached ? "Stream Online" : "Play Cached"}
              </Button>
            )}
            {streamSet?.hasPremiumQuality && !isUsingCached && (
              <Chip
                size="small"
                color="warning"
                icon={<WorkspacePremiumIcon sx={{ fontSize: 13 }} />}
                label="1080p Premium"
                sx={{ height: 24, fontSize: 11.5 }}
              />
            )}
            {loading && (
              <Typography variant="caption" color="text.secondary">
                Syncing details…
              </Typography>
            )}
            {error && (
              <Typography variant="caption" color="error.main">
                {error}
              </Typography>
            )}
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              startIcon={<FullscreenIcon sx={{ fontSize: 15 }} />}
              onClick={toggleVideoFullscreen}
              title="Fullscreen — scroll down for recommended videos (F)"
            >
              Fullscreen
            </Button>
          </Stack>
        </Stack>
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
            <Stack
              spacing={1}
              sx={{
                position: "absolute",
                inset: 0,
                alignItems: "center",
                justifyContent: "center",
                bgcolor: "#000",
                color: "#fff",
                textAlign: "center",
                p: 3,
              }}
            >
              <PictureInPictureAltOutlinedIcon sx={{ fontSize: 32 }} />
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                Playing in Picture-in-Picture
              </Typography>
              <Typography variant="body2" sx={{ color: "rgba(255,255,255,0.72)" }}>
                Floating above other macOS windows and Spaces.
              </Typography>
              <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                <Button
                  size="small"
                  variant="contained"
                  color="primary"
                  onClick={() => void closeNativePip(true, null)}
                >
                  Bring back
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  sx={{ color: "#fff", borderColor: "rgba(255,255,255,0.3)" }}
                  onClick={() => void closeNativePip(false, null)}
                >
                  Stop PiP
                </Button>
              </Stack>
            </Stack>
          ) : isUsingCached && cachedStreamUrl ? (
            <video
              key={cachedStreamUrl}
              ref={localVideoRef}
              className="player-local-video"
              src={cachedStreamUrl}
              controls
              controlsList="nofullscreen"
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
              style={iframeStyle}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : (
            <div className="player-loading">Starting player…</div>
          )}
          {!isMini && !desktopScrolledPast && isVideoFullscreen && (
            <div className={`player-fs-overlay ${fsHintVisible ? "player-fs-overlay-visible" : ""}`}>
              <Button
                size="small"
                variant="contained"
                endIcon={<KeyboardArrowDownIcon sx={{ fontSize: 16 }} />}
                onClick={scrollToRecommendations}
                title="Scroll down to recommended videos"
                sx={{
                  borderRadius: 99,
                  bgcolor: "rgba(0,0,0,0.72)",
                  color: "#fff",
                  fontSize: 12,
                  py: 0.4,
                  px: 1.5,
                  textTransform: "none",
                  backdropFilter: "blur(6px)",
                  "&:hover": { bgcolor: "rgba(0,0,0,0.9)" },
                }}
              >
                Recommended
              </Button>
              <Button
                size="small"
                variant="contained"
                startIcon={<FullscreenExitIcon sx={{ fontSize: 16 }} />}
                onClick={toggleVideoFullscreen}
                title="Exit fullscreen (F / Esc)"
                sx={{
                  borderRadius: 99,
                  bgcolor: "rgba(0,0,0,0.72)",
                  color: "#fff",
                  fontSize: 12,
                  py: 0.4,
                  px: 1.5,
                  textTransform: "none",
                  backdropFilter: "blur(6px)",
                  "&:hover": { bgcolor: "rgba(0,0,0,0.9)" },
                }}
              >
                Exit Fullscreen
              </Button>
            </div>
          )}
          {!isMini && desktopScrolledPast && (
            <>
              <Button
                size="small"
                variant="contained"
                startIcon={<ArrowUpwardIcon sx={{ fontSize: 14 }} />}
                onClick={() =>
                  stageWrapRef.current?.closest(".main-scroll")?.scrollTo({ top: 0, behavior: "smooth" })
                }
                title="Back to video"
                sx={{
                  position: "absolute",
                  top: 8,
                  left: 8,
                  zIndex: 5,
                  borderRadius: 99,
                  bgcolor: "rgba(0,0,0,0.72)",
                  color: "#fff",
                  fontSize: 11.5,
                  py: 0.25,
                  "&:hover": { bgcolor: "rgba(0,0,0,0.9)" },
                }}
              >
                Back to video
              </Button>
              {isVideoFullscreen && (
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<FullscreenExitIcon sx={{ fontSize: 14 }} />}
                  onClick={toggleVideoFullscreen}
                  title="Exit fullscreen (F / Esc)"
                  sx={{
                    position: "absolute",
                    top: 8,
                    right: 8,
                    zIndex: 5,
                    borderRadius: 99,
                    bgcolor: "rgba(0,0,0,0.72)",
                    color: "#fff",
                    fontSize: 11.5,
                    py: 0.25,
                    "&:hover": { bgcolor: "rgba(0,0,0,0.9)" },
                  }}
                >
                  Exit Fullscreen
                </Button>
              )}
            </>
          )}
        </div>

        {isMini && (
          <Stack
            direction="row"
            spacing={0.5}
            sx={{
              alignItems: "center",
              justifyContent: "space-between",
              px: 1.25,
              py: 0.75,
              bgcolor: "background.paper",
              borderTop: 1,
              borderColor: "divider",
            }}
          >
            <Box
              onClick={onExpand}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") onExpand();
              }}
              title="Return to full player (I)"
              sx={{ flex: 1, minWidth: 0, cursor: "pointer" }}
            >
              <Typography variant="caption" noWrap sx={{ display: "block", fontWeight: 700 }}>
                {title}
              </Typography>
              <Typography variant="caption" noWrap color="text.secondary" sx={{ display: "block", fontSize: 11 }}>
                {author}
              </Typography>
            </Box>

            <Stack direction="row" spacing={0.25} sx={{ alignItems: "center", flexShrink: 0 }}>
              {(onPlayPrev || onPlayNext) && (
                <IconButton
                  size="small"
                  disabled={!canPlayPrev}
                  onClick={() => onPlayPrev?.()}
                  title="Previous video (Shift+P)"
                  aria-label="Previous video"
                >
                  <SkipPreviousIcon sx={{ fontSize: 18 }} />
                </IconButton>
              )}
              <IconButton
                size="small"
                onClick={togglePlayPause}
                title={isPlaying ? "Pause" : "Play"}
                aria-label={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? <PauseIcon sx={{ fontSize: 18 }} /> : <PlayArrowIcon sx={{ fontSize: 18 }} />}
              </IconButton>
              {(onPlayPrev || onPlayNext) && (
                <IconButton
                  size="small"
                  disabled={!canPlayNext}
                  onClick={() => onPlayNext?.()}
                  title="Next video (Shift+N)"
                  aria-label="Next video"
                >
                  <SkipNextIcon sx={{ fontSize: 18 }} />
                </IconButton>
              )}
              {isDesktopApp && (
                <IconButton
                  size="small"
                  onClick={() => void toggleNativePip()}
                  title={nativePipActive ? "Return from Picture-in-Picture (⌘⇧P)" : "Pop out Picture-in-Picture (⌘⇧P)"}
                  aria-label="Picture-in-Picture"
                >
                  <PictureInPictureAltOutlinedIcon sx={{ fontSize: 17 }} />
                </IconButton>
              )}
              <IconButton
                size="small"
                onClick={onExpand}
                title="Expand player (I)"
                aria-label="Expand player"
              >
                <OpenInFullIcon sx={{ fontSize: 16 }} />
              </IconButton>
              <IconButton
                size="small"
                onClick={onClose}
                title="Close player"
                aria-label="Close player"
              >
                <CloseIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Stack>
          </Stack>
        )}
      </div>

      {!isMini && (
        <div className="player-below-fold">
          <Paper
            variant="outlined"
            sx={{ p: { xs: 1.75, sm: 2.25 }, mt: 1.75, bgcolor: "background.card", display: "flex", flexDirection: "column", gap: 1.5 }}
          >
            <Stack
              direction={{ xs: "column", md: "row" }}
              spacing={1.5}
              sx={{ alignItems: { xs: "flex-start", md: "flex-start" }, justifyContent: "space-between" }}
            >
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="h6" component="h1" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                  {title}
                </Typography>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", flexWrap: "wrap", mt: 0.5 }}>
                  {channelId && onOpenChannel ? (
                    <Typography
                      component="button"
                      type="button"
                      variant="body2"
                      onClick={() => onOpenChannel(channelId)}
                      sx={{
                        fontWeight: 600,
                        p: 0,
                        border: 0,
                        bgcolor: "transparent",
                        color: "text.primary",
                        cursor: "pointer",
                        font: "inherit",
                        "&:hover": { color: "primary.main" },
                      }}
                    >
                      {author}
                    </Typography>
                  ) : (
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {author}
                    </Typography>
                  )}
                  {formattedViewCount && (
                    <Typography variant="body2" color="text.secondary" title={rawViewCount ?? undefined}>
                      · {formattedViewCount}
                    </Typography>
                  )}
                </Stack>
              </Box>
            </Stack>

            <ScrollableBar ariaLabel="Video actions">
              {(onPlayPrev || onPlayNext) && (
                <Stack direction="row" spacing={0.75} sx={{ flexShrink: 0 }}>
                  <Chip
                    icon={<SkipPreviousIcon sx={{ fontSize: 17 }} />}
                    label="Prev"
                    disabled={!canPlayPrev}
                    onClick={() => onPlayPrev?.()}
                    variant="outlined"
                    title="Previous video (Shift+P)"
                    sx={{ flexShrink: 0 }}
                  />
                  <Chip
                    icon={<SkipNextIcon sx={{ fontSize: 17 }} />}
                    label="Next"
                    disabled={!canPlayNext}
                    onClick={() => onPlayNext?.()}
                    variant="outlined"
                    title="Next video (Shift+N)"
                    sx={{ flexShrink: 0 }}
                  />
                </Stack>
              )}

              {onRate && (
                <>
                  <Tooltip title="Like">
                    <Chip
                      icon={
                        rating === "LIKE" ? (
                          <ThumbUpIcon sx={{ fontSize: 16 }} />
                        ) : (
                          <ThumbUpOutlinedIcon sx={{ fontSize: 16 }} />
                        )
                      }
                      label="Like"
                      color={rating === "LIKE" ? "primary" : "default"}
                      variant={rating === "LIKE" ? "filled" : "outlined"}
                      onClick={() => {
                        const next = rating === "LIKE" ? "INDIFFERENT" : "LIKE";
                        setRating(next);
                        onRate(next);
                      }}
                      sx={{ flexShrink: 0 }}
                    />
                  </Tooltip>
                  <Tooltip title="Dislike">
                    <Chip
                      icon={
                        rating === "DISLIKE" ? (
                          <ThumbDownIcon sx={{ fontSize: 16 }} />
                        ) : (
                          <ThumbDownOutlinedIcon sx={{ fontSize: 16 }} />
                        )
                      }
                      label="Dislike"
                      color={rating === "DISLIKE" ? "primary" : "default"}
                      variant={rating === "DISLIKE" ? "filled" : "outlined"}
                      onClick={() => {
                        const next = rating === "DISLIKE" ? "INDIFFERENT" : "DISLIKE";
                        setRating(next);
                        onRate(next);
                      }}
                      sx={{ flexShrink: 0 }}
                    />
                  </Tooltip>
                </>
              )}

              <Chip
                icon={shareCopied ? <CheckIcon sx={{ fontSize: 16 }} /> : <ShareOutlinedIcon sx={{ fontSize: 16 }} />}
                label={shareCopied ? "Copied!" : "Share"}
                color={shareCopied ? "success" : "default"}
                variant={shareCopied ? "filled" : "outlined"}
                onClick={() => void handleShare()}
                title="Copy YouTube video link"
                sx={{ flexShrink: 0 }}
              />

              {hasCollectionActions && (
                <Stack
                  direction="row"
                  sx={{
                    alignItems: "center",
                    flexShrink: 0,
                    whiteSpace: "nowrap",
                    borderRadius: 99,
                    p: collectionsExpanded ? 0.5 : 0,
                    border: collectionsExpanded ? 1 : 0,
                    borderColor: "divider",
                    bgcolor: collectionsExpanded ? "action.hover" : "transparent",
                    transition: "background-color 180ms ease, padding 180ms ease",
                  }}
                >
                  <Chip
                    icon={<LayersOutlinedIcon sx={{ fontSize: 16 }} />}
                    label={hasActiveCollectionBadge && !collectionsExpanded ? "Collection •" : "Collection"}
                    color={collectionsExpanded || hasActiveCollectionBadge ? "primary" : "default"}
                    variant={collectionsExpanded ? "filled" : "outlined"}
                    aria-expanded={collectionsExpanded}
                    onClick={() => setCollectionsExpanded((v) => !v)}
                    title="Save, cache, AI report & topic controls"
                    sx={{ flexShrink: 0 }}
                  />

                  <Collapse
                    orientation="horizontal"
                    in={collectionsExpanded}
                    timeout={200}
                    unmountOnExit
                    sx={{ flexShrink: 0 }}
                  >
                    <Stack
                      direction="row"
                      spacing={0.75}
                      sx={{
                        alignItems: "center",
                        flexWrap: "nowrap",
                        whiteSpace: "nowrap",
                        pl: 1,
                        pr: 0.25,
                      }}
                    >
                      {cachedEntry?.status === "ready" && onDeleteCachedVideo ? (
                        <Chip
                          color="success"
                          icon={<StorageOutlinedIcon sx={{ fontSize: 16 }} />}
                          label="Cached"
                          onClick={() => onDeleteCachedVideo(video.id)}
                          title="Cached locally — click to remove from cache"
                          sx={{ flexShrink: 0 }}
                        />
                      ) : cachedEntry?.status === "downloading" ||
                        cachedEntry?.status === "queued" ? (
                        <Chip
                          disabled
                          icon={<DownloadOutlinedIcon sx={{ fontSize: 16 }} />}
                          label={`Caching ${cachedEntry.progressPercent}%`}
                          sx={{ flexShrink: 0 }}
                        />
                      ) : (
                        onCacheVideo &&
                        !video.isLive && (
                          <Chip
                            variant="outlined"
                            icon={<DownloadOutlinedIcon sx={{ fontSize: 16 }} />}
                            label="Cache Video"
                            onClick={() => onCacheVideo(video)}
                            title="Download this video to local cache for offline playback"
                            sx={{ flexShrink: 0, bgcolor: "background.paper" }}
                          />
                        )
                      )}

                      {onToggleWantToWatch && (
                        <Chip
                          color={isWantToWatch ? "info" : "default"}
                          variant={isWantToWatch ? "filled" : "outlined"}
                          icon={
                            isWantToWatch ? (
                              <BookmarkIcon sx={{ fontSize: 16 }} />
                            ) : (
                              <BookmarkBorderOutlinedIcon sx={{ fontSize: 16 }} />
                            )
                          }
                          label={isWantToWatch ? "Saved" : "Want to Watch"}
                          onClick={() => onToggleWantToWatch(video, !isWantToWatch)}
                          title={isWantToWatch ? "Remove from Want to Watch" : "Tag as Want to Watch"}
                          sx={{ flexShrink: 0, ...(isWantToWatch ? {} : { bgcolor: "background.paper" }) }}
                        />
                      )}

                      {onReportAi && (
                        <Chip
                          color={video.isAiGenerated ? "success" : "warning"}
                          variant="outlined"
                          icon={
                            video.isAiGenerated ? (
                              <VerifiedUserOutlinedIcon sx={{ fontSize: 16 }} />
                            ) : (
                              <ReportProblemOutlinedIcon sx={{ fontSize: 16 }} />
                            )
                          }
                          label={video.isAiGenerated ? "Not AI" : "Report AI"}
                          onClick={() => onReportAi(video, video.isAiGenerated ? -1 : 1)}
                          title={
                            video.isAiGenerated
                              ? `Flagged AI${video.aiReasons ? ` (${video.aiReasons})` : ""} — click to mark Not AI`
                              : "Self-report this video as AI-generated"
                          }
                          sx={{ flexShrink: 0, bgcolor: "background.paper" }}
                        />
                      )}

                      {onAddWatchLater && (
                        <Chip
                          variant="outlined"
                          icon={<WatchLaterOutlinedIcon sx={{ fontSize: 16 }} />}
                          label="Watch Later"
                          onClick={() => onAddWatchLater(video)}
                          title="Save this video to your local Watch Later playlist"
                          sx={{ flexShrink: 0, bgcolor: "background.paper" }}
                        />
                      )}

                      {onNotInterested && (
                        <Chip
                          variant="outlined"
                          icon={<ThumbDownOffAltOutlinedIcon sx={{ fontSize: 16 }} />}
                          label="Not Interested"
                          onClick={() => onNotInterested(video)}
                          title="Hide this video from your local For You recommendations"
                          sx={{ flexShrink: 0, bgcolor: "background.paper" }}
                        />
                      )}

                      {onBlockChannel && channelId && (
                        <Chip
                          variant="outlined"
                          icon={<PersonOffOutlinedIcon sx={{ fontSize: 16 }} />}
                          label="Don't Rec Channel"
                          onClick={() => onBlockChannel(channelId, author)}
                          title="Don't recommend videos from this channel on Home"
                          sx={{ flexShrink: 0, bgcolor: "background.paper" }}
                        />
                      )}

                      {onMuteTopic && (
                        <Chip
                          variant="outlined"
                          icon={<BlockIcon sx={{ fontSize: 16 }} />}
                          label="Don't Recommend"
                          onClick={() => onMuteTopic(video)}
                          title="Don't recommend videos about this topic"
                          sx={{ flexShrink: 0, bgcolor: "background.paper" }}
                        />
                      )}

                      {onFlagChannelAi && channelId && (
                        <Chip
                          variant="outlined"
                          color="warning"
                          label="Flag Channel AI"
                          onClick={() => onFlagChannelAi(channelId, author, true)}
                          title="Flag this entire channel as AI-generated so all its videos are hidden"
                          sx={{ flexShrink: 0, bgcolor: "background.paper" }}
                        />
                      )}
                    </Stack>
                  </Collapse>
                </Stack>
              )}

              <Chip
                icon={
                  isVideoFullscreen ? (
                    <FullscreenExitIcon sx={{ fontSize: 16 }} />
                  ) : (
                    <FullscreenIcon sx={{ fontSize: 16 }} />
                  )
                }
                label={isVideoFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                color={isVideoFullscreen ? "primary" : "default"}
                variant={isVideoFullscreen ? "filled" : "outlined"}
                onClick={toggleVideoFullscreen}
                title={
                  isVideoFullscreen
                    ? "Exit fullscreen (F / Esc)"
                    : "Fullscreen — scroll down for recommended videos (F)"
                }
                sx={{ flexShrink: 0 }}
              />

              {isDesktopApp && (
                <Chip
                  icon={<PictureInPictureAltOutlinedIcon sx={{ fontSize: 16 }} />}
                  label={nativePipActive ? "In PiP" : "PiP"}
                  color={nativePipActive ? "primary" : "default"}
                  variant={nativePipActive ? "filled" : "outlined"}
                  onClick={() => void toggleNativePip()}
                  title="Native macOS Picture-in-Picture (⌘⇧P)"
                  sx={{ flexShrink: 0, display: { xs: "none", sm: "inline-flex" } }}
                />
              )}

              <Tooltip title="Keyboard shortcuts (?)">
                <Chip
                  icon={<KeyboardOutlinedIcon sx={{ fontSize: 16 }} />}
                  label="Keys"
                  color={showShortcuts ? "primary" : "default"}
                  variant={showShortcuts ? "filled" : "outlined"}
                  onClick={() => setShowShortcuts((v) => !v)}
                  sx={{ flexShrink: 0, display: { xs: "none", sm: "inline-flex" } }}
                />
              </Tooltip>
            </ScrollableBar>

            <Collapse in={showShortcuts}>
              <Paper
                variant="outlined"
                sx={{
                  p: 1.25,
                  bgcolor: "background.default",
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 1.5,
                  fontSize: 12,
                  fontFamily: FONT_MONO,
                }}
              >
                <span><kbd>I</kbd>/<kbd>P</kbd> Mini-Player</span>
                <span><kbd>Shift+P</kbd>/<kbd>N</kbd> Prev/Next</span>
                <span><kbd>⌘⇧P</kbd> Native PiP</span>
                <span><kbd>F</kbd> Fullscreen</span>
                <span><kbd>⌘K</kbd> Command Palette</span>
                <span><kbd>Space</kbd>/<kbd>K</kbd> Play/Pause</span>
                <span><kbd>J</kbd>/<kbd>L</kbd> -/+10s</span>
                <span><kbd>M</kbd> Mute</span>
                <span><kbd>?</kbd> Toggle Shortcuts</span>
              </Paper>
            </Collapse>

            <Paper variant="outlined" sx={{ p: 1.5, bgcolor: "background.default" }}>
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  ...(isLongDescription && !descExpanded
                    ? {
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }
                    : {}),
                }}
              >
                {rawDescription}
              </Typography>
              {isLongDescription && (
                <Button
                  size="small"
                  color="inherit"
                  onClick={() => setDescExpanded((v) => !v)}
                  sx={{ mt: 0.5, px: 0.5, minWidth: 0, fontSize: 12.5 }}
                >
                  {descExpanded ? "Show less" : "Show more"}
                </Button>
              )}
            </Paper>
          </Paper>

          {playlistSlot}
          {recommendationsSlot}
        </div>
      )}
    </Box>
  );
}
