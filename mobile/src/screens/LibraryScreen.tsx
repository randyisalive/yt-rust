import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  Bookmark,
  Clock,
  HardDriveDownload,
  Heart,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react-native";
import { VideoCard } from "../components/VideoCard";
import { formatBytes } from "../lib/filters";
import { colors, radius, spacing } from "../theme";
import type {
  ActivePlaylistQueue,
  CachedVideoEntry,
  FeedResponse,
  LibraryTab,
  SmartCacheStatus,
  VideoSummary,
} from "../types/api";

type DownloadFilter = "all" | "ready" | "ai" | "downloading" | "failed";

function entryToVideo(e: CachedVideoEntry): VideoSummary {
  return {
    id: e.videoId,
    channelId: e.channelId,
    channelTitle: e.channelTitle,
    channelAvatarUrl: null,
    title: e.title,
    thumbnailUrl: e.thumbnailUrl,
    durationSeconds: e.durationSeconds,
    durationText: e.durationText,
    viewCountText: e.viewCountText,
    publishedText: e.publishedText,
    isLive: false,
    isShort: false,
    percentWatched: 0,
    updatedAt: e.lastAccessedAt,
  };
}

interface LibraryScreenProps {
  activeTab: LibraryTab;
  wantToWatchVideos: VideoSummary[];
  wantToWatchIds: Set<string>;
  playlistFeed: FeedResponse | null;
  smartCache: SmartCacheStatus | null;
  cacheStatusMap: Map<string, string>;
  loading: boolean;
  runningAiDownload: boolean;
  extraBottomPadding: number;
  onChangeTab: (tab: LibraryTab) => void;
  onRefresh: () => void;
  onSelectVideo: (video: VideoSummary, preferOffline?: boolean) => void;
  onPlayQueue: (queue: ActivePlaylistQueue, preferOffline?: boolean) => void;
  onOpenChannel: (channelId: string) => void;
  onOpenVideoMenu: (video: VideoSummary) => void;
  onRunSmartDownload: () => void;
  onRetryDownload: (video: VideoSummary) => void;
  onDeleteDownload: (videoId: string) => void;
  onClearDownloads: () => void;
  onOpenSettings: () => void;
}

export function LibraryScreen({
  activeTab,
  wantToWatchVideos,
  wantToWatchIds,
  playlistFeed,
  smartCache,
  cacheStatusMap,
  loading,
  runningAiDownload,
  extraBottomPadding,
  onChangeTab,
  onRefresh,
  onSelectVideo,
  onPlayQueue,
  onOpenChannel,
  onOpenVideoMenu,
  onRunSmartDownload,
  onRetryDownload,
  onDeleteDownload,
  onClearDownloads,
  onOpenSettings,
}: LibraryScreenProps) {
  const [dlFilter, setDlFilter] = useState<DownloadFilter>("all");
  const [dlQuery, setDlQuery] = useState("");

  const listVideos =
    activeTab === "WTW"
      ? wantToWatchVideos
      : activeTab === "DOWNLOADS"
        ? []
        : (playlistFeed?.videos ?? []);

  const filteredDownloads = useMemo(() => {
    const items = smartCache?.items ?? [];
    const q = dlQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (dlFilter === "ready" && it.status !== "ready") return false;
      if (dlFilter === "ai" && !it.aiSelected) return false;
      if (dlFilter === "downloading" && it.status !== "queued" && it.status !== "downloading") {
        return false;
      }
      if (dlFilter === "failed" && it.status !== "failed") return false;
      if (
        q &&
        !it.title.toLowerCase().includes(q) &&
        !(it.channelTitle ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [smartCache?.items, dlFilter, dlQuery]);

  const readyDownloads = useMemo(
    () => (smartCache?.items ?? []).filter((i) => i.status === "ready"),
    [smartCache?.items],
  );

  const tabsHeader = (
    <View style={styles.headerStack}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsRow}
      >
        <Pressable
          style={[styles.chip, activeTab === "WTW" && styles.chipActive]}
          onPress={() => onChangeTab("WTW")}
        >
          <Bookmark
            size={14}
            color={activeTab === "WTW" ? colors.bg : colors.text}
            fill={activeTab === "WTW" ? colors.bg : "none"}
          />
          <Text style={[styles.chipText, activeTab === "WTW" && styles.chipTextActive]}>
            Want to Watch ({wantToWatchVideos.length})
          </Text>
        </Pressable>

        <Pressable
          style={[styles.chip, activeTab === "DOWNLOADS" && styles.chipActive]}
          onPress={() => onChangeTab("DOWNLOADS")}
        >
          <HardDriveDownload
            size={14}
            color={activeTab === "DOWNLOADS" ? colors.bg : colors.text}
          />
          <Text style={[styles.chipText, activeTab === "DOWNLOADS" && styles.chipTextActive]}>
            Downloads ({smartCache?.readyCount ?? 0})
          </Text>
        </Pressable>

        <Pressable
          style={[styles.chip, activeTab === "WL" && styles.chipActive]}
          onPress={() => onChangeTab("WL")}
        >
          <Clock size={14} color={activeTab === "WL" ? colors.bg : colors.text} />
          <Text style={[styles.chipText, activeTab === "WL" && styles.chipTextActive]}>
            Watch Later
          </Text>
        </Pressable>

        <Pressable
          style={[styles.chip, activeTab === "LL" && styles.chipActive]}
          onPress={() => onChangeTab("LL")}
        >
          <Heart size={14} color={activeTab === "LL" ? colors.bg : colors.text} />
          <Text style={[styles.chipText, activeTab === "LL" && styles.chipTextActive]}>
            Liked Videos
          </Text>
        </Pressable>
      </ScrollView>

      {activeTab !== "DOWNLOADS" && listVideos.length > 0 && (
        <View style={styles.playAllBar}>
          <Text style={styles.playAllMeta}>
            {listVideos.length} {listVideos.length === 1 ? "video" : "videos"}
          </Text>
          <Pressable
            style={styles.playAllBtn}
            onPress={() =>
              onPlayQueue({
                id: `lib-${activeTab}`,
                title:
                  activeTab === "WTW"
                    ? "Want to Watch"
                    : activeTab === "WL"
                      ? "Watch Later"
                      : "Liked Videos",
                source: "library",
                items: listVideos,
                index: 0,
              })
            }
          >
            <Play size={13} color={colors.bg} fill={colors.bg} />
            <Text style={styles.playAllText}>Play All</Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  if (activeTab === "DOWNLOADS") {
    const usedBytes = smartCache?.totalBytes ?? 0;
    const maxBytes = Math.max(1, smartCache?.maxBytes ?? 1);
    const pct = Math.min(100, Math.round((usedBytes / maxBytes) * 100));

    return (
      <FlatList
        data={filteredDownloads}
        keyExtractor={(item) => item.videoId}
        contentContainerStyle={[styles.content, { paddingBottom: extraBottomPadding }]}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={onRefresh} tintColor={colors.text} />
        }
        ListHeaderComponent={
          <View style={styles.headerStack}>
            {tabsHeader}

            <View style={styles.storageCard}>
              <View style={styles.storageRow}>
                <Text style={styles.storageTitle}>Server Smart Downloads</Text>
                <Text style={styles.storageMeta}>
                  {formatBytes(usedBytes)} / {formatBytes(maxBytes)} ({pct}%)
                </Text>
              </View>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${pct}%` }]} />
              </View>
              <Text style={styles.storageHint}>
                {smartCache?.readyCount ?? 0} ready · {smartCache?.downloadingCount ?? 0} active ·{" "}
                ffmpeg {smartCache?.ffmpegAvailable ? "OK" : "missing"} · yt-dlp{" "}
                {smartCache?.ytDlpAvailable ? "OK" : "missing"}
              </Text>
              <View style={styles.storageActions}>
                <Pressable
                  style={[styles.primarySmallBtn, runningAiDownload && { opacity: 0.6 }]}
                  disabled={runningAiDownload}
                  onPress={onRunSmartDownload}
                >
                  {runningAiDownload ? (
                    <ActivityIndicator size="small" color={colors.bg} />
                  ) : (
                    <>
                      <Sparkles size={13} color={colors.bg} />
                      <Text style={styles.primarySmallText}>Run AI 9router</Text>
                    </>
                  )}
                </Pressable>

                {readyDownloads.length > 0 && (
                  <Pressable
                    style={styles.secondarySmallBtn}
                    onPress={() =>
                      onPlayQueue(
                        {
                          id: "lib-downloads",
                          title: "Smart Downloads",
                          source: "library",
                          items: readyDownloads.map(entryToVideo),
                          index: 0,
                        },
                        true,
                      )
                    }
                  >
                    <Play size={12} color={colors.text} fill={colors.text} />
                    <Text style={styles.secondarySmallText}>Play All</Text>
                  </Pressable>
                )}

                <Pressable style={styles.secondarySmallBtn} onPress={onOpenSettings}>
                  <Text style={styles.secondarySmallText}>9router</Text>
                </Pressable>

                {(smartCache?.items.length ?? 0) > 0 && (
                  <Pressable
                    style={styles.dangerIconBtn}
                    onPress={() =>
                      Alert.alert(
                        "Clear all downloads?",
                        "Delete all cached videos from your yt-server?",
                        [
                          { text: "Cancel", style: "cancel" },
                          { text: "Clear", style: "destructive", onPress: onClearDownloads },
                        ],
                      )
                    }
                  >
                    <Trash2 size={14} color={colors.accentText} />
                  </Pressable>
                )}
              </View>
            </View>

            <View style={styles.searchBar}>
              <Search size={15} color={colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search cached videos..."
                placeholderTextColor={colors.textSubtle}
                value={dlQuery}
                onChangeText={setDlQuery}
              />
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tabsRow}
            >
              {(
                [
                  ["all", "All"],
                  ["ready", "Ready"],
                  ["ai", "AI 9router"],
                  ["downloading", "Downloading"],
                  ["failed", "Failed"],
                ] as Array<[DownloadFilter, string]>
              ).map(([id, label]) => (
                <Pressable
                  key={id}
                  style={[styles.filterChip, dlFilter === id && styles.chipActive]}
                  onPress={() => setDlFilter(id)}
                >
                  <Text style={[styles.chipText, dlFilter === id && styles.chipTextActive]}>
                    {label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        }
        renderItem={({ item }) => {
          const vid = entryToVideo(item);
          const isReady = item.status === "ready";
          const isBusy = item.status === "queued" || item.status === "downloading";
          return (
            <View style={styles.dlCard}>
              <View style={styles.dlTop}>
                {item.thumbnailUrl ? (
                  <Image source={{ uri: item.thumbnailUrl }} style={styles.dlThumb} />
                ) : (
                  <View style={[styles.dlThumb, { backgroundColor: colors.bgHover }]} />
                )}
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text style={styles.dlTitle} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <Text style={styles.dlMeta} numberOfLines={1}>
                    {[
                      item.channelTitle,
                      item.qualityLabel,
                      item.fileSizeBytes > 0 ? formatBytes(item.fileSizeBytes) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                  <View style={styles.statusRow}>
                    <View
                      style={[
                        styles.statusPill,
                        isReady && { backgroundColor: colors.greenSoft },
                        item.status === "failed" && { backgroundColor: colors.accentSoft },
                        isBusy && { backgroundColor: colors.blueSoft },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusText,
                          isReady && { color: colors.green },
                          item.status === "failed" && { color: colors.accentText },
                          isBusy && { color: colors.blueText },
                        ]}
                      >
                        {isBusy
                          ? `${item.status} ${Math.round(item.progressPercent)}%`
                          : item.status}
                      </Text>
                    </View>
                    {item.aiSelected && (
                      <View style={styles.aiPill}>
                        <Sparkles size={10} color={colors.amber} />
                        <Text style={styles.aiPillText}>AI</Text>
                      </View>
                    )}
                  </View>
                </View>
              </View>

              {item.aiReason ? (
                <Text style={styles.aiReason} numberOfLines={2}>
                  {item.aiReason}
                </Text>
              ) : null}
              {item.errorMessage ? (
                <Text style={styles.dlError} numberOfLines={2}>
                  {item.errorMessage}
                </Text>
              ) : null}

              <View style={styles.dlActions}>
                {isReady && (
                  <>
                    <Pressable
                      style={styles.primarySmallBtn}
                      onPress={() => onSelectVideo(vid, true)}
                    >
                      <Play size={12} color={colors.bg} fill={colors.bg} />
                      <Text style={styles.primarySmallText}>Play Offline</Text>
                    </Pressable>
                    <Pressable
                      style={styles.secondarySmallBtn}
                      onPress={() => onSelectVideo(vid, false)}
                    >
                      <Text style={styles.secondarySmallText}>Stream Online</Text>
                    </Pressable>
                  </>
                )}
                {item.status === "failed" && (
                  <Pressable
                    style={styles.secondarySmallBtn}
                    onPress={() => onRetryDownload(vid)}
                  >
                    <RefreshCw size={12} color={colors.text} />
                    <Text style={styles.secondarySmallText}>Retry</Text>
                  </Pressable>
                )}
                <Pressable
                  style={styles.dangerIconBtn}
                  onPress={() => onDeleteDownload(item.videoId)}
                  accessibilityLabel="Delete cached video"
                >
                  <Trash2 size={14} color={colors.accentText} />
                </Pressable>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          loading ? (
            <View style={styles.empty}>
              <ActivityIndicator size="large" color={colors.accent} />
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No cached videos yet</Text>
              <Text style={styles.emptySubtitle}>
                Tap ⋮ on any video card to download it, or run AI 9router curation.
              </Text>
            </View>
          )
        }
      />
    );
  }

  return (
    <FlatList
      data={listVideos}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => (
        <VideoCard
          video={item}
          isWantToWatch={wantToWatchIds.has(item.id)}
          cacheStatus={cacheStatusMap.get(item.id) ?? null}
          onSelect={(v) => onSelectVideo(v)}
          onOpenChannel={onOpenChannel}
          onOpenMenu={onOpenVideoMenu}
        />
      )}
      ListHeaderComponent={tabsHeader}
      contentContainerStyle={[styles.content, { paddingBottom: extraBottomPadding }]}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={onRefresh} tintColor={colors.text} />
      }
      ListEmptyComponent={
        loading ? (
          <View style={styles.empty}>
            <ActivityIndicator size="large" color={colors.accent} />
          </View>
        ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>
              {activeTab === "WTW"
                ? "No Want to Watch videos yet"
                : activeTab === "LL"
                  ? "No liked videos yet"
                  : "Watch Later is empty"}
            </Text>
            <Text style={styles.emptySubtitle}>
              Tap ⋮ on any video card to save it here.
            </Text>
          </View>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  headerStack: {
    gap: 10,
    marginBottom: spacing.md,
  },
  tabsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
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
    backgroundColor: colors.bgCard,
  },
  filterChip: {
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
  },
  chipActive: {
    backgroundColor: colors.text,
    borderColor: colors.text,
  },
  chipText: {
    color: colors.text,
    fontSize: 12.5,
    fontWeight: "600",
  },
  chipTextActive: {
    color: colors.bg,
  },
  playAllBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  playAllMeta: {
    color: colors.textMuted,
    fontSize: 12.5,
    fontWeight: "500",
  },
  playAllBtn: {
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    backgroundColor: colors.text,
  },
  playAllText: {
    color: colors.bg,
    fontSize: 12.5,
    fontWeight: "700",
  },
  storageCard: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    gap: 8,
  },
  storageRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  storageTitle: {
    color: colors.text,
    fontSize: 14.5,
    fontWeight: "700",
  },
  storageMeta: {
    color: colors.textMuted,
    fontSize: 12,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.bgHover,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: colors.accent,
  },
  storageHint: {
    color: colors.textSubtle,
    fontSize: 11.5,
  },
  storageActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginTop: 2,
  },
  primarySmallBtn: {
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.text,
  },
  primarySmallText: {
    color: colors.bg,
    fontSize: 12.5,
    fontWeight: "700",
  },
  secondarySmallBtn: {
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  secondarySmallText: {
    color: colors.text,
    fontSize: 12.5,
    fontWeight: "600",
  },
  dangerIconBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: "rgba(255,0,51,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  searchBar: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
  },
  dlCard: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    marginBottom: 12,
    gap: 8,
  },
  dlTop: {
    flexDirection: "row",
    gap: 10,
  },
  dlThumb: {
    width: 112,
    aspectRatio: 16 / 9,
    borderRadius: radius.sm,
    backgroundColor: colors.bgHover,
  },
  dlTitle: {
    color: colors.text,
    fontSize: 13.5,
    fontWeight: "600",
    lineHeight: 18,
  },
  dlMeta: {
    color: colors.textMuted,
    fontSize: 11.5,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.bgHover,
  },
  statusText: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  aiPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.amberSoft,
  },
  aiPillText: {
    color: colors.amber,
    fontSize: 10,
    fontWeight: "700",
  },
  aiReason: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 16,
    fontStyle: "italic",
  },
  dlError: {
    color: colors.accentText,
    fontSize: 11.5,
  },
  dlActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 2,
  },
  empty: {
    paddingVertical: 56,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "600",
  },
  emptySubtitle: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: "center",
    paddingHorizontal: spacing.lg,
  },
});
