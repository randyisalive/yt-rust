import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Check, Compass, ShieldBan, TvMinimalPlay, Users } from "lucide-react-native";
import { VideoCard } from "../components/VideoCard";
import { filterOutAiVideos, filterOutMutedTopics } from "../lib/filters";
import { colors, radius, spacing } from "../theme";
import type {
  Channel,
  FeedResponse,
  HomeFeedMode,
  VideoSummary,
  WatchedFilter,
} from "../types/api";

interface HomeScreenProps {
  mode: HomeFeedMode;
  onChangeMode: (mode: HomeFeedMode) => void;
  homeFeed: FeedResponse | null;
  subsFeed: FeedResponse | null;
  selectedChannelsVideos: VideoSummary[];
  channels: Channel[];
  selectedChannelIds: string[];
  onToggleChannelSelect: (channelId: string) => void;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  hideShortsDefault: boolean;
  mutedTopics: string[];
  wantToWatchIds: Set<string>;
  cacheStatusMap?: Map<string, string>;
  extraBottomPadding: number;
  onToggleHideAi: () => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onOpenVideoMenu: (video: VideoSummary) => void;
}

export function HomeScreen({
  mode,
  onChangeMode,
  homeFeed,
  subsFeed,
  selectedChannelsVideos,
  channels,
  selectedChannelIds,
  onToggleChannelSelect,
  loading,
  loadingMore,
  error,
  hideAiVideos,
  strictAiKeywords,
  hideShortsDefault,
  mutedTopics,
  wantToWatchIds,
  cacheStatusMap,
  extraBottomPadding,
  onToggleHideAi,
  onRefresh,
  onLoadMore,
  onSelectVideo,
  onOpenChannel,
  onOpenVideoMenu,
}: HomeScreenProps) {
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [hideShorts, setHideShorts] = useState(hideShortsDefault);
  const [liveOnly, setLiveOnly] = useState(false);

  const rawVideos = useMemo(() => {
    if (mode === "for_you") return homeFeed?.videos ?? [];
    if (mode === "subscriptions") return subsFeed?.videos ?? [];
    return selectedChannelsVideos;
  }, [mode, homeFeed?.videos, subsFeed?.videos, selectedChannelsVideos]);

  const { visible, aiHidden } = useMemo(() => {
    const base = rawVideos.filter((v) => {
      if (hideShorts && v.isShort) return false;
      if (liveOnly && !v.isLive) return false;
      if (watchedFilter === "unwatched" && v.percentWatched > 0) return false;
      if (
        watchedFilter === "continue_watching" &&
        (v.percentWatched === 0 || v.percentWatched >= 85)
      ) {
        return false;
      }
      if (watchedFilter === "watched" && v.percentWatched < 85) return false;
      return true;
    });
    const afterAi = filterOutAiVideos(base, hideAiVideos, strictAiKeywords);
    const afterTopics = filterOutMutedTopics(afterAi.visible, mutedTopics);
    return { visible: afterTopics.visible, aiHidden: afterAi.hiddenCount };
  }, [rawVideos, hideShorts, liveOnly, watchedFilter, hideAiVideos, strictAiKeywords, mutedTopics]);

  const hasMore =
    mode === "for_you"
      ? Boolean(homeFeed?.continuation)
      : mode === "subscriptions"
        ? Boolean(subsFeed?.continuation)
        : false;

  const pickerChannels = useMemo(() => {
    const sel = new Set(selectedChannelIds);
    return [
      ...channels.filter((c) => sel.has(c.id)),
      ...channels.filter((c) => !sel.has(c.id)),
    ].slice(0, 60);
  }, [channels, selectedChannelIds]);

  const header = (
    <View style={styles.header}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
      >
        <View style={styles.segmented}>
          <Pressable
            style={[styles.segBtn, mode === "for_you" && styles.segActive]}
            onPress={() => onChangeMode("for_you")}
          >
            <Compass size={13} color={mode === "for_you" ? colors.bg : colors.textMuted} />
            <Text style={[styles.segText, mode === "for_you" && styles.segTextActive]}>
              For You
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segBtn, mode === "subscriptions" && styles.segActive]}
            onPress={() => onChangeMode("subscriptions")}
          >
            <TvMinimalPlay
              size={13}
              color={mode === "subscriptions" ? colors.bg : colors.textMuted}
            />
            <Text style={[styles.segText, mode === "subscriptions" && styles.segTextActive]}>
              Subs
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segBtn, mode === "selected_channels" && styles.segActive]}
            onPress={() => onChangeMode("selected_channels")}
          >
            <Users
              size={13}
              color={mode === "selected_channels" ? colors.bg : colors.textMuted}
            />
            <Text style={[styles.segText, mode === "selected_channels" && styles.segTextActive]}>
              Selected{selectedChannelIds.length > 0 ? ` (${selectedChannelIds.length})` : ""}
            </Text>
          </Pressable>
        </View>

        {(
          [
            ["all", "All"],
            ["unwatched", "Unwatched"],
            ["continue_watching", "In Progress"],
            ["watched", "Watched"],
          ] as Array<[WatchedFilter, string]>
        ).map(([id, label]) => (
          <Pressable
            key={id}
            style={[styles.chip, watchedFilter === id && styles.chipActive]}
            onPress={() => setWatchedFilter(id)}
          >
            <Text style={[styles.chipText, watchedFilter === id && styles.chipTextActive]}>
              {label}
            </Text>
          </Pressable>
        ))}

        <Pressable
          style={[styles.chip, hideShorts && styles.chipActive]}
          onPress={() => setHideShorts((v) => !v)}
        >
          <Text style={[styles.chipText, hideShorts && styles.chipTextActive]}>Hide Shorts</Text>
        </Pressable>

        <Pressable
          style={[styles.chip, liveOnly && styles.chipActive]}
          onPress={() => setLiveOnly((v) => !v)}
        >
          <Text style={[styles.chipText, liveOnly && styles.chipTextActive]}>Live</Text>
        </Pressable>

        <Pressable
          style={[styles.chip, hideAiVideos && styles.chipActive]}
          onPress={onToggleHideAi}
        >
          <ShieldBan size={13} color={hideAiVideos ? colors.bg : colors.text} />
          <Text style={[styles.chipText, hideAiVideos && styles.chipTextActive]}>
            {hideAiVideos ? (aiHidden > 0 ? `No AI (${aiHidden})` : "No AI") : "Show AI"}
          </Text>
        </Pressable>
      </ScrollView>

      {mode === "selected_channels" && channels.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.channelPickerRow}
        >
          {pickerChannels.map((ch) => {
            const active = selectedChannelIds.includes(ch.id);
            return (
              <Pressable
                key={ch.id}
                style={[styles.channelChip, active && styles.channelChipActive]}
                onPress={() => onToggleChannelSelect(ch.id)}
              >
                {ch.avatarUrl ? (
                  <Image source={{ uri: ch.avatarUrl }} style={styles.channelAvatar} />
                ) : (
                  <View style={[styles.channelAvatar, styles.channelAvatarFallback]}>
                    <Text style={styles.channelInitial}>
                      {ch.title.slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                )}
                <Text style={styles.channelName} numberOfLines={1}>
                  {ch.title}
                </Text>
                {active && <Check size={12} color={colors.accentText} />}
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {error ? <Text style={styles.errorBanner}>{error}</Text> : null}
    </View>
  );

  return (
    <FlatList
      data={visible}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => (
        <VideoCard
          video={item}
          isWantToWatch={wantToWatchIds.has(item.id)}
          cacheStatus={cacheStatusMap?.get(item.id) ?? null}
          onSelect={onSelectVideo}
          onOpenChannel={onOpenChannel}
          onOpenMenu={onOpenVideoMenu}
        />
      )}
      ListHeaderComponent={header}
      contentContainerStyle={[styles.listContent, { paddingBottom: extraBottomPadding }]}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={onRefresh} tintColor={colors.text} />
      }
      onEndReached={() => {
        if (hasMore && !loadingMore) onLoadMore();
      }}
      onEndReachedThreshold={0.45}
      ListFooterComponent={
        loadingMore ? (
          <View style={styles.footer}>
            <ActivityIndicator size="small" color={colors.textMuted} />
          </View>
        ) : undefined
      }
      ListEmptyComponent={
        loading ? (
          <View style={styles.empty}>
            <ActivityIndicator size="large" color={colors.accent} />
          </View>
        ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>
              {mode === "selected_channels" && selectedChannelIds.length === 0
                ? "Pick channels above to build your custom feed"
                : "No videos to show"}
            </Text>
            <Text style={styles.emptySubtitle}>
              Pull down to refresh or adjust your active filters.
            </Text>
          </View>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  header: {
    marginBottom: spacing.md,
    gap: 10,
  },
  chipsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 2,
  },
  segmented: {
    flexDirection: "row",
    alignItems: "center",
    padding: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    gap: 2,
  },
  segBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 30,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
  },
  segActive: {
    backgroundColor: colors.text,
  },
  segText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  segTextActive: {
    color: colors.bg,
  },
  chip: {
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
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
    fontSize: 12,
    fontWeight: "600",
  },
  chipTextActive: {
    color: colors.bg,
  },
  channelPickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 2,
  },
  channelChip: {
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 5,
    paddingRight: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
  },
  channelChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  channelAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.bgHover,
  },
  channelAvatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  channelInitial: {
    color: colors.text,
    fontSize: 11,
    fontWeight: "700",
  },
  channelName: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "500",
    maxWidth: 120,
  },
  errorBanner: {
    color: colors.accentText,
    fontSize: 12.5,
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
    overflow: "hidden",
  },
  footer: {
    paddingVertical: 20,
    alignItems: "center",
  },
  empty: {
    paddingVertical: 56,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "600",
    textAlign: "center",
  },
  emptySubtitle: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: "center",
  },
});
