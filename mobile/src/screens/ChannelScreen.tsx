import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { ArrowLeft, CheckCircle2, ShieldBan } from "lucide-react-native";
import { VideoCard } from "../components/VideoCard";
import { filterOutAiVideos, filterOutMutedTopics } from "../lib/filters";
import { colors, radius, spacing } from "../theme";
import type { ChannelPageResponse, VideoSummary, WatchedFilter } from "../types/api";

const TABS = [
  { id: "videos", label: "Videos" },
  { id: "live", label: "Live" },
  { id: "shorts", label: "Shorts" },
  { id: "playlists", label: "Playlists" },
] as const;

interface ChannelScreenProps {
  page: ChannelPageResponse | null;
  loading: boolean;
  loadingMore: boolean;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  mutedTopics: string[];
  wantToWatchIds: Set<string>;
  extraBottomPadding: number;
  onToggleHideAi: () => void;
  onBack: () => void;
  onChangeTab: (tab: string) => void;
  onToggleSubscribe: (channelId: string, subscribe: boolean) => void;
  onLoadMore: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenVideoMenu: (video: VideoSummary) => void;
}

export function ChannelScreen({
  page,
  loading,
  loadingMore,
  hideAiVideos,
  strictAiKeywords,
  mutedTopics,
  wantToWatchIds,
  extraBottomPadding,
  onToggleHideAi,
  onBack,
  onChangeTab,
  onToggleSubscribe,
  onLoadMore,
  onSelectVideo,
  onOpenVideoMenu,
}: ChannelScreenProps) {
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const channel = page?.channel;
  const videos = page?.videos ?? [];

  const watchedCount = useMemo(
    () => videos.filter((v) => v.percentWatched >= 85).length,
    [videos],
  );

  const { visible, aiHidden } = useMemo(() => {
    const base = videos.filter((v) => {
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
  }, [videos, watchedFilter, hideAiVideos, strictAiKeywords, mutedTopics]);

  return (
    <View style={styles.shell}>
      <View style={styles.topBar}>
        <Pressable style={styles.backBtn} onPress={onBack}>
          <ArrowLeft size={19} color={colors.text} />
          <Text style={styles.backText} numberOfLines={1}>
            {channel?.title ?? "Channel"}
          </Text>
        </Pressable>
      </View>

      <FlatList
        data={visible}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <VideoCard
            video={item}
            isWantToWatch={wantToWatchIds.has(item.id)}
            onSelect={onSelectVideo}
            onOpenMenu={onOpenVideoMenu}
          />
        )}
        ListHeaderComponent={
          <View style={styles.header}>
            {channel?.bannerUrl ? (
              <Image source={{ uri: channel.bannerUrl }} style={styles.banner} />
            ) : null}

            {channel && (
              <View style={styles.channelCard}>
                <View style={styles.channelInfoRow}>
                  {channel.avatarUrl ? (
                    <Image source={{ uri: channel.avatarUrl }} style={styles.avatar} />
                  ) : (
                    <View style={[styles.avatar, styles.avatarFallback]}>
                      <Text style={styles.avatarInitial}>
                        {channel.title.slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.channelName}>{channel.title}</Text>
                    <Text style={styles.channelMeta}>
                      {[channel.handle, channel.subscriberCountText].filter(Boolean).join(" · ")}
                    </Text>
                    <View style={styles.watchedRow}>
                      <CheckCircle2 size={12} color={colors.green} />
                      <Text style={styles.watchedText}>
                        {watchedCount} / {videos.length} watched
                      </Text>
                    </View>
                  </View>
                </View>

                <Pressable
                  style={[styles.subBtn, channel.isSubscribed && styles.subBtnActive]}
                  onPress={() => onToggleSubscribe(channel.id, !channel.isSubscribed)}
                >
                  <Text
                    style={[styles.subBtnText, channel.isSubscribed && styles.subBtnTextActive]}
                  >
                    {channel.isSubscribed ? "Subscribed" : "Subscribe"}
                  </Text>
                </Pressable>
              </View>
            )}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsRow}
            >
              {TABS.map((t) => {
                const active = (page?.tab ?? "videos") === t.id;
                return (
                  <Pressable
                    key={t.id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => onChangeTab(t.id)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {t.label}
                    </Text>
                  </Pressable>
                );
              })}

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
                style={[styles.chip, hideAiVideos && styles.chipActive]}
                onPress={onToggleHideAi}
              >
                <ShieldBan size={13} color={hideAiVideos ? colors.bg : colors.text} />
                <Text style={[styles.chipText, hideAiVideos && styles.chipTextActive]}>
                  {hideAiVideos ? (aiHidden > 0 ? `No AI (${aiHidden})` : "No AI") : "Show AI"}
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        }
        contentContainerStyle={[styles.content, { paddingBottom: extraBottomPadding }]}
        onEndReached={() => {
          if (page?.continuation && !loadingMore) onLoadMore();
        }}
        onEndReachedThreshold={0.45}
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footer}>
              <ActivityIndicator size="small" color={colors.textMuted} />
            </View>
          ) : null
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.empty}>
              <ActivityIndicator size="large" color={colors.accent} />
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>No videos found on this tab.</Text>
            </View>
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  topBar: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    flex: 1,
  },
  backText: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "600",
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  header: {
    gap: 12,
    marginBottom: spacing.md,
  },
  banner: {
    width: "100%",
    height: 110,
    borderRadius: radius.md,
    backgroundColor: colors.bgCard,
  },
  channelCard: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    gap: 12,
  },
  channelInfoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.bgHover,
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    color: colors.text,
    fontSize: 20,
    fontWeight: "700",
  },
  channelName: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "700",
  },
  channelMeta: {
    color: colors.textMuted,
    fontSize: 12.5,
    marginTop: 2,
  },
  watchedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 4,
  },
  watchedText: {
    color: colors.green,
    fontSize: 11.5,
    fontWeight: "600",
  },
  subBtn: {
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.text,
    alignItems: "center",
    justifyContent: "center",
  },
  subBtnActive: {
    backgroundColor: colors.bgHover,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  subBtnText: {
    color: colors.bg,
    fontSize: 14,
    fontWeight: "700",
  },
  subBtnTextActive: {
    color: colors.text,
  },
  chipsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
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
  footer: {
    paddingVertical: 20,
    alignItems: "center",
  },
  empty: {
    paddingVertical: 48,
    alignItems: "center",
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 14,
  },
});
