import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import {
  ArrowLeft,
  Ban,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Crown,
  FolderPlus,
  HardDriveDownload,
  ListVideo,
  MessageSquare,
  Pause,
  Play,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  SkipBack,
  SkipForward,
  ThumbsDown,
  ThumbsUp,
  Wifi,
  X,
} from "lucide-react-native";
import { formatViewCount } from "../lib/filters";
import { colors, radius, spacing } from "../theme";
import type {
  ActivePlaylistQueue,
  CommentItem,
  PlaybackStreamSet,
  VideoSummary,
} from "../types/api";
import { VideoCard } from "./VideoCard";

interface PlayerHostProps {
  mode: "full" | "mini";
  video: VideoSummary;
  embedUrl: string;
  cachedStreamUrl: string | null;
  cacheStatus: string | null;
  preferOffline: boolean;
  streamSet: PlaybackStreamSet | null;
  loading: boolean;
  error: string | null;
  rating: "LIKE" | "DISLIKE" | "INDIFFERENT";
  isWantToWatch: boolean;
  comments: CommentItem[];
  commentsOpen: boolean;
  recommendations: VideoSummary[];
  recsLoading: boolean;
  recsHasMore: boolean;
  queue: ActivePlaylistQueue | null;
  canPrev: boolean;
  canNext: boolean;
  bottomInsetOffset: number;
  wantToWatchIds: Set<string>;
  cacheStatusMap: Map<string, string>;
  onMinimize: () => void;
  onExpand: () => void;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onEnded: () => void;
  onJumpQueue: (index: number) => void;
  onShuffleQueue: () => void;
  onClearQueue: () => void;
  onToggleOffline: (offline: boolean) => void;
  onOpenChannel: (channelId: string) => void;
  onRate: (rating: "LIKE" | "DISLIKE" | "INDIFFERENT") => void;
  onToggleComments: () => void;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  onToggleCacheVideo: (video: VideoSummary, isCached: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 1) => void;
  onMuteTopic: (video: VideoSummary) => void;
  onFlagChannelAi: (channelId: string, title: string) => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenVideoMenu: (video: VideoSummary) => void;
  onLoadMoreRecs: () => void;
  onReportProgress: (watchedSeconds: number, durationSeconds: number, isFinal: boolean) => void;
}

const IFRAME_BRIDGE_JS = `
(function() {
  if (window.__ytrustBridge) return;
  window.__ytrustBridge = true;
  function sendToRN(obj) {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify(obj));
    }
  }
  function pingListen() {
    var frame = document.getElementById("ytp");
    if (!frame || !frame.contentWindow) return;
    frame.contentWindow.postMessage(JSON.stringify({ event: "listening", id: "ytp", channel: "widget" }), "*");
    frame.contentWindow.postMessage(JSON.stringify({ event: "command", func: "addEventListener", args: ["onStateChange"] }), "*");
  }
  window.addEventListener("message", function(e) {
    if (typeof e.data !== "string") return;
    try {
      var data = JSON.parse(e.data);
      if (data && data.event === "infoDelivery" && data.info) {
        sendToRN({
          type: "info",
          currentTime: data.info.currentTime,
          duration: data.info.duration,
          playerState: data.info.playerState
        });
      }
    } catch (_) {}
  });
  window.__ytrustCmd = function(func) {
    var v = document.getElementById("ytrust-video");
    if (v) {
      if (func === "playVideo") v.play().catch(function(){});
      else if (func === "pauseVideo") v.pause();
      return;
    }
    var frame = document.getElementById("ytp");
    if (frame && frame.contentWindow) {
      frame.contentWindow.postMessage(JSON.stringify({ event: "command", func: func, args: [] }), "*");
    }
  };
  setInterval(pingListen, 1500);
})();
true;
`;

function buildOfflineHtml(streamUrl: string, startSeconds: number): string {
  const safeUrl = streamUrl.replace(/"/g, "&quot;");
  const safeStart = Math.max(0, Math.floor(startSeconds));
  return `<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1" />
<style>
  html,body{margin:0;padding:0;background:#000;width:100%;height:100%;overflow:hidden;}
  video{width:100%;height:100%;object-fit:contain;background:#000;}
</style>
</head>
<body>
<video id="ytrust-video" src="${safeUrl}" controls autoplay playsinline webkit-playsinline></video>
<script>
  (function(){
    var v = document.getElementById("ytrust-video");
    var seeked = false;
    function send(state) {
      if (!window.ReactNativeWebView) return;
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: "info",
        currentTime: v.currentTime || 0,
        duration: isFinite(v.duration) ? v.duration : 0,
        playerState: state
      }));
    }
    v.addEventListener("loadedmetadata", function() {
      if (!seeked && ${safeStart} > 5 && v.duration > ${safeStart}) {
        seeked = true;
        v.currentTime = ${safeStart};
      }
    });
    v.addEventListener("play", function(){ send(1); });
    v.addEventListener("pause", function(){ send(2); });
    v.addEventListener("ended", function(){ send(0); });
    v.addEventListener("timeupdate", function(){ if (!v.paused) send(1); });
    window.__ytrustCmd = function(func) {
      if (func === "playVideo") v.play().catch(function(){});
      else if (func === "pauseVideo") v.pause();
    };
  })();
</script>
</body>
</html>`;
}

export function PlayerHost({
  mode,
  video,
  embedUrl,
  cachedStreamUrl,
  cacheStatus,
  preferOffline,
  streamSet,
  loading,
  error,
  rating,
  isWantToWatch,
  comments,
  commentsOpen,
  recommendations,
  recsLoading,
  recsHasMore,
  queue,
  canPrev,
  canNext,
  bottomInsetOffset,
  wantToWatchIds,
  cacheStatusMap,
  onMinimize,
  onExpand,
  onClose,
  onPrev,
  onNext,
  onEnded,
  onJumpQueue,
  onShuffleQueue,
  onClearQueue,
  onToggleOffline,
  onOpenChannel,
  onRate,
  onToggleComments,
  onToggleWantToWatch,
  onToggleCacheVideo,
  onReportAi,
  onMuteTopic,
  onFlagChannelAi,
  onSelectVideo,
  onOpenVideoMenu,
  onLoadMoreRecs,
  onReportProgress,
}: PlayerHostProps) {
  const isMini = mode === "mini";
  const webViewRef = useRef<WebView<{}> | null>(null);
  const progressRef = useRef({ time: 0, duration: 0, started: false });
  const endedFiredRef = useRef<string | null>(null);
  const onReportProgressRef = useRef(onReportProgress);
  onReportProgressRef.current = onReportProgress;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  const [isPlaying, setIsPlaying] = useState(true);
  const [descExpanded, setDescExpanded] = useState(false);
  const [collectionOpen, setCollectionOpen] = useState(false);

  const isCachedReady = cacheStatus === "ready" && Boolean(cachedStreamUrl);
  const isCachedBusy = cacheStatus === "queued" || cacheStatus === "downloading";
  const useOffline = preferOffline && isCachedReady;

  useEffect(() => {
    setIsPlaying(true);
    setDescExpanded(false);
    endedFiredRef.current = null;
    progressRef.current = {
      time: 0,
      duration: streamSet?.details.lengthSeconds ?? video.durationSeconds ?? 0,
      started: false,
    };
  }, [video.id, streamSet?.details.lengthSeconds, video.durationSeconds]);

  // Periodic watch history heartbeat every 10s
  useEffect(() => {
    const timer = setInterval(() => {
      if (progressRef.current.time > 1) {
        onReportProgressRef.current(
          Math.floor(progressRef.current.time),
          Math.floor(progressRef.current.duration || video.durationSeconds || 0),
          false,
        );
      }
    }, 10_000);
    return () => {
      clearInterval(timer);
      if (progressRef.current.time > 1) {
        onReportProgressRef.current(
          Math.floor(progressRef.current.time),
          Math.floor(progressRef.current.duration || video.durationSeconds || 0),
          true,
        );
      }
    };
  }, [video.id, video.durationSeconds]);

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type?: string;
        currentTime?: number;
        duration?: number;
        playerState?: number;
      };
      if (msg.type !== "info") return;
      if (typeof msg.duration === "number" && msg.duration > 0) {
        progressRef.current.duration = msg.duration;
      }
      if (typeof msg.currentTime === "number" && msg.currentTime >= 0) {
        progressRef.current.time = msg.currentTime;
      }
      if (typeof msg.playerState === "number") {
        setIsPlaying(msg.playerState === 1);
        if (msg.playerState === 1 && !progressRef.current.started) {
          progressRef.current.started = true;
          onReportProgressRef.current(
            Math.max(1, Math.floor(progressRef.current.time)),
            Math.floor(progressRef.current.duration || video.durationSeconds || 0),
            false,
          );
        } else if (msg.playerState === 2) {
          onReportProgressRef.current(
            Math.floor(progressRef.current.time),
            Math.floor(progressRef.current.duration || video.durationSeconds || 0),
            false,
          );
        } else if (msg.playerState === 0) {
          onReportProgressRef.current(
            Math.floor(progressRef.current.time),
            Math.floor(progressRef.current.duration || video.durationSeconds || 0),
            true,
          );
          if (endedFiredRef.current !== video.id) {
            endedFiredRef.current = video.id;
            onEndedRef.current();
          }
        }
      }
    } catch {
      // ignore malformed messages
    }
  };

  const togglePlayPause = () => {
    const next = !isPlaying;
    setIsPlaying(next);
    webViewRef.current?.injectJavaScript(
      `window.__ytrustCmd && window.__ytrustCmd("${next ? "playVideo" : "pauseVideo"}"); true;`,
    );
  };

  const handleShare = () => {
    const url = `https://www.youtube.com/watch?v=${video.id}`;
    void Share.share({ message: `${title}\n${url}`, url }).catch(() => {});
  };

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!recsHasMore || recsLoading) return;
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 260) {
      onLoadMoreRecs();
    }
  };

  const title = streamSet?.details.title ?? video.title;
  const author = streamSet?.details.author ?? video.channelTitle ?? "Unknown Channel";
  const channelId = streamSet?.details.channelId ?? video.channelId;
  const views = formatViewCount(streamSet?.details.viewCountText ?? video.viewCountText);
  const description = streamSet?.details.description ?? "";
  const isLongDesc = description.length > 140 || description.split("\n").length > 2;
  const hasActiveCollection =
    isWantToWatch || isCachedReady || isCachedBusy || Boolean(video.isAiGenerated);

  const webViewSource = useMemo(() => {
    if (useOffline && cachedStreamUrl) {
      return { html: buildOfflineHtml(cachedStreamUrl, 0) };
    }
    return { uri: embedUrl };
  }, [useOffline, cachedStreamUrl, embedUrl]);

  // Keep `<WebView>` at the exact same React element position across `full` and `mini`
  // so minimizing/expanding never reloads the playing video!
  return (
    <View
      style={
        isMini ? [styles.miniContainer, { bottom: bottomInsetOffset }] : styles.fullContainer
      }
      pointerEvents="box-none"
    >
      {!isMini && (
        <View style={styles.topBar}>
          <Pressable
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
            onPress={onMinimize}
            hitSlop={6}
            accessibilityLabel="Back to Mini-Player"
          >
            <ArrowLeft size={18} color={colors.text} />
            <Text style={styles.backText}>Back</Text>
          </Pressable>

          <View style={styles.topBarRight}>
            {isCachedReady && (
              <Pressable
                style={[styles.modePill, useOffline && styles.modePillOffline]}
                onPress={() => onToggleOffline(!useOffline)}
              >
                {useOffline ? (
                  <HardDriveDownload size={11} color={colors.green} />
                ) : (
                  <Wifi size={11} color={colors.textMuted} />
                )}
                <Text
                  style={[styles.modePillText, useOffline && { color: colors.green }]}
                >
                  {useOffline ? "Cached Offline" : "Stream Online"}
                </Text>
              </Pressable>
            )}
            {!useOffline && streamSet?.hasPremiumQuality && (
              <View style={styles.premiumBadge}>
                <Crown size={11} color={colors.accentText} />
                <Text style={styles.premiumText}>1080p Premium</Text>
              </View>
            )}
            {loading && <ActivityIndicator size="small" color={colors.textMuted} />}
          </View>
        </View>
      )}

      {/* Persistent stage row */}
      <View style={isMini ? styles.miniRow : styles.fullStageWrap}>
        <View style={isMini ? styles.miniVideoBox : styles.fullVideoBox}>
          <WebView<{}>
            ref={webViewRef}
            source={webViewSource}
            style={styles.webview}
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction={false}
            javaScriptEnabled
            domStorageEnabled
            originWhitelist={["*"]}
            injectedJavaScript={IFRAME_BRIDGE_JS}
            onMessage={handleMessage}
          />
        </View>

        {isMini && (
          <View style={styles.miniBar}>
            <Pressable style={styles.miniMeta} onPress={onExpand}>
              <Text style={styles.miniTitle} numberOfLines={1}>
                {title}
              </Text>
              <Text style={styles.miniAuthor} numberOfLines={1}>
                {author}
              </Text>
            </Pressable>

            <View style={styles.miniActions}>
              {canPrev && (
                <Pressable
                  style={({ pressed }) => [styles.miniBtnSm, pressed && styles.miniBtnPressed]}
                  onPress={onPrev}
                  accessibilityLabel="Previous video"
                >
                  <SkipBack size={15} color={colors.text} />
                </Pressable>
              )}
              <Pressable
                style={({ pressed }) => [styles.miniBtn, pressed && styles.miniBtnPressed]}
                onPress={togglePlayPause}
                accessibilityLabel={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? (
                  <Pause size={17} color={colors.text} />
                ) : (
                  <Play size={17} color={colors.text} />
                )}
              </Pressable>
              {canNext && (
                <Pressable
                  style={({ pressed }) => [styles.miniBtnSm, pressed && styles.miniBtnPressed]}
                  onPress={onNext}
                  accessibilityLabel="Next video"
                >
                  <SkipForward size={15} color={colors.text} />
                </Pressable>
              )}
              <Pressable
                style={({ pressed }) => [styles.miniBtnSm, pressed && styles.miniBtnPressed]}
                onPress={onClose}
                accessibilityLabel="Close player"
              >
                <X size={17} color={colors.text} />
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {!isMini && (
        <ScrollView
          style={styles.scrollBody}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          onScroll={handleScroll}
          scrollEventThrottle={120}
        >
          <View style={styles.metaCard}>
            <Text style={styles.title}>{title}</Text>
            <View style={styles.channelRow}>
              <Pressable
                onPress={() => {
                  if (channelId) onOpenChannel(channelId);
                }}
              >
                <Text style={styles.channelLink}>{author}</Text>
              </Pressable>
              {views ? <Text style={styles.viewsText}>· {views}</Text> : null}
            </View>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            {/* Primary action bar */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.actionsRow}
              style={styles.actionsScroll}
            >
              <Pressable
                style={[styles.chip, !canPrev && styles.chipDisabled]}
                disabled={!canPrev}
                onPress={onPrev}
              >
                <SkipBack size={14} color={colors.text} />
                <Text style={styles.chipText}>Prev</Text>
              </Pressable>

              <Pressable
                style={[styles.chip, !canNext && styles.chipDisabled]}
                disabled={!canNext}
                onPress={onNext}
              >
                <SkipForward size={14} color={colors.text} />
                <Text style={styles.chipText}>Next</Text>
              </Pressable>

              <Pressable
                style={[styles.chip, rating === "LIKE" && styles.chipActive]}
                onPress={() => onRate(rating === "LIKE" ? "INDIFFERENT" : "LIKE")}
              >
                <ThumbsUp size={14} color={rating === "LIKE" ? colors.bg : colors.text} />
                <Text style={[styles.chipText, rating === "LIKE" && styles.chipTextActive]}>
                  Like
                </Text>
              </Pressable>

              <Pressable
                style={[styles.chip, rating === "DISLIKE" && styles.chipActive]}
                onPress={() => onRate(rating === "DISLIKE" ? "INDIFFERENT" : "DISLIKE")}
              >
                <ThumbsDown size={14} color={rating === "DISLIKE" ? colors.bg : colors.text} />
              </Pressable>

              <Pressable style={styles.chip} onPress={handleShare}>
                <Share2 size={14} color={colors.text} />
                <Text style={styles.chipText}>Share</Text>
              </Pressable>

              <Pressable
                style={[styles.chip, commentsOpen && styles.chipActive]}
                onPress={onToggleComments}
              >
                <MessageSquare size={14} color={commentsOpen ? colors.bg : colors.text} />
                <Text style={[styles.chipText, commentsOpen && styles.chipTextActive]}>
                  Comments
                </Text>
              </Pressable>

              <Pressable
                style={[styles.chip, collectionOpen && styles.chipActive]}
                onPress={() => setCollectionOpen((v) => !v)}
              >
                <FolderPlus size={14} color={collectionOpen ? colors.bg : colors.text} />
                <Text style={[styles.chipText, collectionOpen && styles.chipTextActive]}>
                  Collection
                </Text>
                {hasActiveCollection && !collectionOpen && <View style={styles.activeDot} />}
                {collectionOpen ? (
                  <ChevronUp size={13} color={colors.bg} />
                ) : (
                  <ChevronDown size={13} color={colors.textMuted} />
                )}
              </Pressable>
            </ScrollView>

            {/* Collapsible Collection action strip */}
            {collectionOpen && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.actionsRow}
                style={styles.collectionScroll}
              >
                <Pressable
                  style={[styles.chip, (isCachedReady || isCachedBusy) && styles.chipGreen]}
                  onPress={() => onToggleCacheVideo(video, isCachedReady || isCachedBusy)}
                >
                  <HardDriveDownload
                    size={14}
                    color={isCachedReady || isCachedBusy ? colors.green : colors.text}
                  />
                  <Text
                    style={[
                      styles.chipText,
                      (isCachedReady || isCachedBusy) && { color: colors.green },
                    ]}
                  >
                    {isCachedReady
                      ? "Cached"
                      : isCachedBusy
                        ? "Caching…"
                        : "Cache Video"}
                  </Text>
                </Pressable>

                <Pressable
                  style={[styles.chip, isWantToWatch && styles.chipActive]}
                  onPress={() => onToggleWantToWatch(video, !isWantToWatch)}
                >
                  <Bookmark
                    size={14}
                    color={isWantToWatch ? colors.bg : colors.text}
                    fill={isWantToWatch ? colors.bg : "none"}
                  />
                  <Text style={[styles.chipText, isWantToWatch && styles.chipTextActive]}>
                    {isWantToWatch ? "Saved" : "Want to Watch"}
                  </Text>
                </Pressable>

                <Pressable
                  style={[styles.chip, video.isAiGenerated && styles.chipAi]}
                  onPress={() => onReportAi(video, video.isAiGenerated ? -1 : 1)}
                >
                  {video.isAiGenerated ? (
                    <ShieldCheck size={14} color={colors.amber} />
                  ) : (
                    <ShieldAlert size={14} color={colors.text} />
                  )}
                  <Text style={[styles.chipText, video.isAiGenerated && { color: colors.amber }]}>
                    {video.isAiGenerated ? "Not AI" : "Report AI"}
                  </Text>
                </Pressable>

                <Pressable style={styles.chip} onPress={() => onMuteTopic(video)}>
                  <Ban size={14} color={colors.text} />
                  <Text style={styles.chipText}>Don&apos;t Recommend</Text>
                </Pressable>

                {channelId && (
                  <Pressable
                    style={styles.chip}
                    onPress={() => onFlagChannelAi(channelId, author)}
                  >
                    <Text style={styles.chipText}>Flag Channel AI</Text>
                  </Pressable>
                )}
              </ScrollView>
            )}

            {description.length > 0 && (
              <View style={styles.descBox}>
                <Text
                  style={styles.descText}
                  numberOfLines={isLongDesc && !descExpanded ? 3 : undefined}
                >
                  {description}
                </Text>
                {isLongDesc && (
                  <Pressable onPress={() => setDescExpanded((v) => !v)} hitSlop={6}>
                    <Text style={styles.descToggle}>
                      {descExpanded ? "Show less" : "Show more"}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>

          {/* Active Playlist Queue Panel */}
          {queue && queue.items.length > 0 && (
            <View style={styles.queueCard}>
              <View style={styles.queueHeader}>
                <View style={styles.queueTitleWrap}>
                  <ListVideo size={16} color={colors.accentText} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.queueTitle} numberOfLines={1}>
                      {queue.title}
                    </Text>
                    <Text style={styles.queueMeta}>
                      {queue.index + 1} / {queue.items.length} ·{" "}
                      {queue.source === "ai"
                        ? "AI Playlist"
                        : queue.source === "creator"
                          ? "Playlist"
                          : "Library Queue"}
                    </Text>
                  </View>
                </View>
                <View style={styles.queueBtns}>
                  <Pressable style={styles.queueActionBtn} onPress={onShuffleQueue}>
                    <Shuffle size={14} color={colors.text} />
                  </Pressable>
                  <Pressable style={styles.queueActionBtn} onPress={onClearQueue}>
                    <X size={15} color={colors.textMuted} />
                  </Pressable>
                </View>
              </View>

              <ScrollView style={styles.queueList} nestedScrollEnabled>
                {queue.items.map((item, idx) => {
                  const active = idx === queue.index;
                  const reason = queue.reasons?.[item.id];
                  return (
                    <Pressable
                      key={`${item.id}-${idx}`}
                      style={[styles.queueRow, active && styles.queueRowActive]}
                      onPress={() => onJumpQueue(idx)}
                    >
                      <Text style={[styles.queueIdx, active && { color: colors.accentText }]}>
                        {active ? "▶" : idx + 1}
                      </Text>
                      {item.thumbnailUrl ? (
                        <Image source={{ uri: item.thumbnailUrl }} style={styles.queueThumb} />
                      ) : (
                        <View style={[styles.queueThumb, { backgroundColor: colors.bgHover }]} />
                      )}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          style={[styles.queueItemTitle, active && { fontWeight: "700" }]}
                          numberOfLines={2}
                        >
                          {item.title}
                        </Text>
                        <Text style={styles.queueItemMeta} numberOfLines={1}>
                          {[item.channelTitle, item.durationText].filter(Boolean).join(" · ")}
                        </Text>
                        {reason ? (
                          <Text style={styles.queueReason} numberOfLines={1}>
                            {reason}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {commentsOpen && (
            <View style={styles.commentsCard}>
              <Text style={styles.sectionTitle}>Comments ({comments.length})</Text>
              {comments.length === 0 ? (
                <Text style={styles.muted}>Loading comments...</Text>
              ) : (
                comments.map((c) => (
                  <View key={c.id} style={styles.commentItem}>
                    {c.authorAvatarUrl ? (
                      <Image source={{ uri: c.authorAvatarUrl }} style={styles.commentAvatar} />
                    ) : (
                      <View style={[styles.commentAvatar, styles.commentAvatarFallback]}>
                        <Text style={styles.commentInitial}>
                          {c.author.slice(0, 1).toUpperCase()}
                        </Text>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.commentMeta}>
                        {c.author}{" "}
                        <Text style={styles.muted}>{c.publishedText ?? ""}</Text>
                      </Text>
                      <Text style={styles.commentText}>{c.text}</Text>
                    </View>
                  </View>
                ))
              )}
            </View>
          )}

          <View style={styles.recsSection}>
            <View style={styles.recsHeader}>
              <Text style={styles.sectionTitle}>Recommended Videos</Text>
              {recsLoading && <ActivityIndicator size="small" color={colors.textMuted} />}
            </View>
            {recommendations.map((rec) => (
              <VideoCard
                key={rec.id}
                video={rec}
                isWantToWatch={wantToWatchIds.has(rec.id)}
                cacheStatus={cacheStatusMap.get(rec.id) ?? null}
                onSelect={onSelectVideo}
                onOpenChannel={onOpenChannel}
                onOpenMenu={onOpenVideoMenu}
              />
            ))}
            {recsHasMore && !recsLoading && (
              <Pressable style={styles.loadMoreBtn} onPress={onLoadMoreRecs}>
                <Text style={styles.loadMoreText}>Load more recommendations</Text>
              </Pressable>
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fullContainer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.bg,
    zIndex: 40,
  },
  topBar: {
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    backgroundColor: colors.bgElevated,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pressed: { backgroundColor: colors.bgHover },
  backText: { color: colors.text, fontSize: 13.5, fontWeight: "600" },
  topBarRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  modePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
  },
  modePillOffline: {
    backgroundColor: colors.greenSoft,
    borderColor: "rgba(34,197,94,0.45)",
  },
  modePillText: { color: colors.textMuted, fontSize: 10.5, fontWeight: "700" },
  premiumBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
  },
  premiumText: {
    color: colors.accentText,
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  fullStageWrap: { width: "100%", backgroundColor: colors.black },
  fullVideoBox: { width: "100%", aspectRatio: 16 / 9, backgroundColor: colors.black },
  webview: { flex: 1, backgroundColor: colors.black },
  miniContainer: {
    position: "absolute",
    left: 8,
    right: 8,
    zIndex: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.bgElevated,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.55,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 14,
  },
  miniRow: { flexDirection: "row", alignItems: "center", height: 60 },
  miniVideoBox: { width: 106, height: 60, backgroundColor: colors.black },
  miniBar: {
    flex: 1,
    minWidth: 0,
    height: "100%",
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 10,
    paddingRight: 6,
    gap: 4,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: colors.border,
  },
  miniMeta: { flex: 1, minWidth: 0, justifyContent: "center", paddingVertical: 6 },
  miniTitle: { color: colors.text, fontSize: 12.5, fontWeight: "600" },
  miniAuthor: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  miniActions: { flexDirection: "row", alignItems: "center", gap: 4 },
  miniBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  miniBtnSm: {
    width: 32,
    height: 36,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.06)",
    alignItems: "center",
    justifyContent: "center",
  },
  miniBtnPressed: { backgroundColor: "rgba(255,255,255,0.2)" },
  scrollBody: { flex: 1 },
  scrollContent: { paddingBottom: 32 },
  metaCard: {
    padding: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.bgCard,
  },
  title: { color: colors.text, fontSize: 17, fontWeight: "700", lineHeight: 22 },
  channelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
    flexWrap: "wrap",
  },
  channelLink: { color: colors.text, fontSize: 13.5, fontWeight: "600" },
  viewsText: { color: colors.textMuted, fontSize: 12.5 },
  errorText: { color: colors.accentText, fontSize: 12, marginTop: 6 },
  actionsScroll: { marginHorizontal: -spacing.md, marginTop: 12 },
  collectionScroll: { marginHorizontal: -spacing.md, marginTop: 8 },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 2,
  },
  chip: {
    height: 35,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  chipDisabled: { opacity: 0.4 },
  chipActive: { backgroundColor: colors.text, borderColor: colors.text },
  chipGreen: { backgroundColor: colors.greenSoft, borderColor: "rgba(34,197,94,0.45)" },
  chipAi: { backgroundColor: colors.amberSoft, borderColor: "rgba(245,158,11,0.5)" },
  chipText: { color: colors.text, fontSize: 12.5, fontWeight: "600" },
  chipTextActive: { color: colors.bg },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
  },
  descBox: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  descText: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  descToggle: { color: colors.text, fontSize: 12.5, fontWeight: "700", marginTop: 6 },
  queueCard: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    overflow: "hidden",
  },
  queueHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: 8,
  },
  queueTitleWrap: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 },
  queueTitle: { color: colors.text, fontSize: 14, fontWeight: "700" },
  queueMeta: { color: colors.textMuted, fontSize: 11.5, marginTop: 1 },
  queueBtns: { flexDirection: "row", alignItems: "center", gap: 4 },
  queueActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.bgHover,
  },
  queueList: { maxHeight: 260 },
  queueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  queueRowActive: { backgroundColor: "rgba(255,0,51,0.12)" },
  queueIdx: { width: 18, textAlign: "center", color: colors.textMuted, fontSize: 11.5, fontWeight: "700" },
  queueThumb: { width: 72, aspectRatio: 16 / 9, borderRadius: 5, backgroundColor: colors.bgHover },
  queueItemTitle: { color: colors.text, fontSize: 12.5, lineHeight: 16 },
  queueItemMeta: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  queueReason: { color: colors.amber, fontSize: 10.5, marginTop: 1 },
  commentsCard: {
    margin: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    gap: 12,
  },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
  muted: { color: colors.textMuted, fontSize: 12.5 },
  commentItem: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  commentAvatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.bgHover },
  commentAvatarFallback: { alignItems: "center", justifyContent: "center" },
  commentInitial: { color: colors.text, fontSize: 12, fontWeight: "700" },
  commentMeta: { color: colors.text, fontSize: 12, fontWeight: "600" },
  commentText: { color: colors.text, fontSize: 13, lineHeight: 18, marginTop: 2 },
  recsSection: { paddingHorizontal: spacing.md, paddingTop: spacing.lg },
  recsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  loadMoreBtn: {
    height: 40,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  loadMoreText: { color: colors.text, fontSize: 13, fontWeight: "600" },
});
