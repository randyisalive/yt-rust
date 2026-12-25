import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import {
  ArrowLeft,
  Ban,
  Bookmark,
  Crown,
  MessageSquare,
  Pause,
  Play,
  ShieldAlert,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react-native";
import { formatViewCount } from "../lib/filters";
import { colors, radius, spacing } from "../theme";
import type { CommentItem, PlaybackStreamSet, VideoSummary } from "../types/api";
import { VideoCard } from "./VideoCard";

interface PlayerHostProps {
  mode: "full" | "mini";
  video: VideoSummary;
  embedUrl: string;
  streamSet: PlaybackStreamSet | null;
  loading: boolean;
  error: string | null;
  rating: "LIKE" | "DISLIKE" | "INDIFFERENT";
  isWantToWatch: boolean;
  comments: CommentItem[];
  commentsOpen: boolean;
  recommendations: VideoSummary[];
  recsLoading: boolean;
  bottomInsetOffset: number;
  wantToWatchIds: Set<string>;
  onMinimize: () => void;
  onExpand: () => void;
  onClose: () => void;
  onOpenChannel: (channelId: string) => void;
  onRate: (rating: "LIKE" | "DISLIKE" | "INDIFFERENT") => void;
  onToggleComments: () => void;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 1) => void;
  onMuteTopic: (video: VideoSummary) => void;
  onFlagChannelAi: (channelId: string, title: string) => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenVideoMenu: (video: VideoSummary) => void;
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
    var frame = document.getElementById("ytp");
    if (frame && frame.contentWindow) {
      frame.contentWindow.postMessage(JSON.stringify({ event: "command", func: func, args: [] }), "*");
    }
  };
  setInterval(pingListen, 1500);
})();
true;
`;

export function PlayerHost({
  mode,
  video,
  embedUrl,
  streamSet,
  loading,
  error,
  rating,
  isWantToWatch,
  comments,
  commentsOpen,
  recommendations,
  recsLoading,
  bottomInsetOffset,
  wantToWatchIds,
  onMinimize,
  onExpand,
  onClose,
  onOpenChannel,
  onRate,
  onToggleComments,
  onToggleWantToWatch,
  onReportAi,
  onMuteTopic,
  onFlagChannelAi,
  onSelectVideo,
  onOpenVideoMenu,
  onReportProgress,
}: PlayerHostProps) {
  const isMini = mode === "mini";
  const webViewRef = useRef<WebView<{}> | null>(null);
  const progressRef = useRef({ time: 0, duration: 0, started: false });
  const onReportProgressRef = useRef(onReportProgress);
  onReportProgressRef.current = onReportProgress;

  const [isPlaying, setIsPlaying] = useState(true);
  const [descExpanded, setDescExpanded] = useState(false);

  useEffect(() => {
    setIsPlaying(true);
    setDescExpanded(false);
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
        } else if (msg.playerState === 2 || msg.playerState === 0) {
          onReportProgressRef.current(
            Math.floor(progressRef.current.time),
            Math.floor(progressRef.current.duration || video.durationSeconds || 0),
            msg.playerState === 0,
          );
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

  const title = streamSet?.details.title ?? video.title;
  const author = streamSet?.details.author ?? video.channelTitle ?? "Unknown Channel";
  const channelId = streamSet?.details.channelId ?? video.channelId;
  const views = formatViewCount(streamSet?.details.viewCountText ?? video.viewCountText);
  const description = streamSet?.details.description ?? "";
  const isLongDesc = description.length > 140 || description.split("\n").length > 2;

  const webViewSource = useMemo(() => ({ uri: embedUrl }), [embedUrl]);

  // IMPORTANT: Keep `<WebView>` at the exact same React element position across `full` and `mini`
  // so minimizing/expanding never reloads the playing YouTube video!
  return (
    <View
      style={
        isMini
          ? [styles.miniContainer, { bottom: bottomInsetOffset }]
          : styles.fullContainer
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
            {streamSet?.hasPremiumQuality && (
              <View style={styles.premiumBadge}>
                <Crown size={11} color={colors.accentText} />
                <Text style={styles.premiumText}>1080p Premium</Text>
              </View>
            )}
            {loading && <ActivityIndicator size="small" color={colors.textMuted} />}
          </View>
        </View>
      )}

      {/* Persistent stage row: column in Full mode (pinned 16:9), row in Mini mode */}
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
              <Pressable
                style={({ pressed }) => [styles.miniBtn, pressed && styles.miniBtnPressed]}
                onPress={togglePlayPause}
                accessibilityLabel={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? (
                  <Pause size={18} color={colors.text} />
                ) : (
                  <Play size={18} color={colors.text} />
                )}
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.miniBtn, pressed && styles.miniBtnPressed]}
                onPress={onClose}
                accessibilityLabel="Close player"
              >
                <X size={19} color={colors.text} />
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

            {/* Horizontal scrollable action badges */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.actionsRow}
              style={styles.actionsScroll}
            >
              <Pressable
                style={[styles.chip, rating === "LIKE" && styles.chipActive]}
                onPress={() => onRate(rating === "LIKE" ? "INDIFFERENT" : "LIKE")}
              >
                <ThumbsUp
                  size={15}
                  color={rating === "LIKE" ? colors.bg : colors.text}
                />
                <Text style={[styles.chipText, rating === "LIKE" && styles.chipTextActive]}>
                  Like
                </Text>
              </Pressable>

              <Pressable
                style={[styles.chip, rating === "DISLIKE" && styles.chipActive]}
                onPress={() => onRate(rating === "DISLIKE" ? "INDIFFERENT" : "DISLIKE")}
              >
                <ThumbsDown
                  size={15}
                  color={rating === "DISLIKE" ? colors.bg : colors.text}
                />
              </Pressable>

              <Pressable
                style={[styles.chip, commentsOpen && styles.chipActive]}
                onPress={onToggleComments}
              >
                <MessageSquare
                  size={15}
                  color={commentsOpen ? colors.bg : colors.text}
                />
                <Text style={[styles.chipText, commentsOpen && styles.chipTextActive]}>
                  Comments
                </Text>
              </Pressable>

              <Pressable
                style={[styles.chip, isWantToWatch && styles.chipActive]}
                onPress={() => onToggleWantToWatch(video, !isWantToWatch)}
              >
                <Bookmark
                  size={15}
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
                  <ShieldCheck size={15} color={colors.amber} />
                ) : (
                  <ShieldAlert size={15} color={colors.text} />
                )}
                <Text style={[styles.chipText, video.isAiGenerated && { color: colors.amber }]}>
                  {video.isAiGenerated ? "Not AI" : "Report AI"}
                </Text>
              </Pressable>

              <Pressable style={styles.chip} onPress={() => onMuteTopic(video)}>
                <Ban size={15} color={colors.text} />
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
                onSelect={onSelectVideo}
                onOpenChannel={onOpenChannel}
                onOpenMenu={onOpenVideoMenu}
              />
            ))}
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
  pressed: {
    backgroundColor: colors.bgHover,
  },
  backText: {
    color: colors.text,
    fontSize: 13.5,
    fontWeight: "600",
  },
  topBarRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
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
  fullStageWrap: {
    width: "100%",
    backgroundColor: colors.black,
  },
  fullVideoBox: {
    width: "100%",
    aspectRatio: 16 / 9,
    backgroundColor: colors.black,
  },
  webview: {
    flex: 1,
    backgroundColor: colors.black,
  },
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
  miniRow: {
    flexDirection: "row",
    alignItems: "center",
    height: 60,
  },
  miniVideoBox: {
    width: 106,
    height: 60,
    backgroundColor: colors.black,
  },
  miniBar: {
    flex: 1,
    minWidth: 0,
    height: "100%",
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 10,
    paddingRight: 8,
    gap: 6,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: colors.border,
  },
  miniMeta: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
    paddingVertical: 6,
  },
  miniTitle: {
    color: colors.text,
    fontSize: 12.5,
    fontWeight: "600",
  },
  miniAuthor: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 1,
  },
  miniActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  miniBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.09)",
    alignItems: "center",
    justifyContent: "center",
  },
  miniBtnPressed: {
    backgroundColor: "rgba(255,255,255,0.2)",
  },
  scrollBody: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 32,
  },
  metaCard: {
    padding: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.bgCard,
  },
  title: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "700",
    lineHeight: 22,
  },
  channelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
    flexWrap: "wrap",
  },
  channelLink: {
    color: colors.text,
    fontSize: 13.5,
    fontWeight: "600",
  },
  viewsText: {
    color: colors.textMuted,
    fontSize: 12.5,
  },
  errorText: {
    color: colors.accentText,
    fontSize: 12,
    marginTop: 6,
  },
  actionsScroll: {
    marginHorizontal: -spacing.md,
    marginTop: 12,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 2,
  },
  chip: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  chipActive: {
    backgroundColor: colors.text,
    borderColor: colors.text,
  },
  chipAi: {
    backgroundColor: colors.amberSoft,
    borderColor: "rgba(245,158,11,0.5)",
  },
  chipText: {
    color: colors.text,
    fontSize: 12.5,
    fontWeight: "600",
  },
  chipTextActive: {
    color: colors.bg,
  },
  descBox: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  descText: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
  },
  descToggle: {
    color: colors.text,
    fontSize: 12.5,
    fontWeight: "700",
    marginTop: 6,
  },
  commentsCard: {
    margin: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    gap: 12,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "700",
  },
  muted: {
    color: colors.textMuted,
    fontSize: 12.5,
  },
  commentItem: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
  },
  commentAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.bgHover,
  },
  commentAvatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  commentInitial: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  commentMeta: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "600",
  },
  commentText: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  recsSection: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
  },
  recsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
});
