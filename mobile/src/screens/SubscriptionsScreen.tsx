import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { ChevronRight, ShieldBan, X } from "lucide-react-native";
import { VideoCard } from "../components/VideoCard";
import { filterOutAiVideos, filterOutMutedTopics } from "../lib/filters";
import { colors, radius, spacing } from "../theme";
import type { Channel, FeedResponse, VideoSummary, WatchedFilter } from "../types/api";

interface SubscriptionsScreenProps {
  feed: FeedResponse | null;
  channels: Channel[];
  loading: boolean;
  loadingMore: boolean;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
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

export function SubscriptionsScreen({
  feed,
  channels,
  loading,
  loadingMore,
  hideAiVideos,
  strictAiKeywords,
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
}: SubscriptionsScreenProps) {
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [hideShorts, setHideShorts] = useState(true);
  const [allChannelsOpen, setAllChannelsOpen] = useState(false);
  const [channelQuery, setChannelQuery] = useState("");
  const [modalLimit, setModalLimit] = useState(30);

  const { visible, aiHidden } = useMemo(() => {
    const base = (feed?.videos ?? []).filter((v) => {
      if (hideShorts && v.isShort) return false;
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
  }, [feed?.videos, hideShorts, watchedFilter, hideAiVideos, strictAiKeywords, mutedTopics]);

  const filteredModalChannels = useMemo(() => {
    const q = channelQuery.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter((c) => c.title.toLowerCase().includes(q));
  }, [channels, channelQuery]);

  const stripChannels = channels.slice(0, 12);

  const header = (
    <View style={styles.header}>
      {channels.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.channelStrip}
        >
          {stripChannels.map((ch) => (
            <Pressable
              key={ch.id}
              style={styles.stripItem}
              onPress={() => onOpenChannel(ch.id)}
            >
              <View style={styles.stripAvatarWrap}>
                {ch.avatarUrl ? (
                  <Image source={{ uri: ch.avatarUrl }} style={styles.stripAvatar} />
                ) : (
                  <View style={[styles.stripAvatar, styles.avatarFallback]}>
                    <Text style={styles.avatarInitial}>
                      {ch.title.slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                )}
                {ch.isLive ? (
                  <View style={styles.liveDot} />
                ) : ch.hasNewContent ? (
                  <View style={styles.newDot} />
                ) : null}
              </View>
              <Text style={styles.stripLabel} numberOfLines={1}>
                {ch.title}
              </Text>
            </Pressable>
          ))}

          {channels.length > stripChannels.length && (
            <Pressable
              style={styles.allBtn}
              onPress={() => {
                setModalLimit(30);
                setChannelQuery("");
                setAllChannelsOpen(true);
              }}
            >
              <Text style={styles.allBtnText}>All{"\n"}({channels.length})</Text>
              <ChevronRight size={14} color={colors.textMuted} />
            </Pressable>
          )}
        </ScrollView>
      )}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
      >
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
  );

  return (
    <>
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
          if (feed?.continuation && !loadingMore) onLoadMore();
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
              <Text style={styles.emptyTitle}>No subscription videos yet</Text>
              <Text style={styles.emptySubtitle}>
                Subscribe to channels from Search or any video page to build this feed.
              </Text>
            </View>
          )
        }
      />

      {/* Full Subscribed Channels Modal with Search + Infinite Scroll */}
      <Modal
        visible={allChannelsOpen}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setAllChannelsOpen(false)}
      >
        <View style={styles.modalShell}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Subscriptions ({channels.length})</Text>
            <Pressable style={styles.closeBtn} onPress={() => setAllChannelsOpen(false)}>
              <X size={22} color={colors.text} />
            </Pressable>
          </View>

          <View style={styles.searchWrap}>
            <TextInput
              style={styles.searchInput}
              placeholder="Filter channels..."
              placeholderTextColor={colors.textSubtle}
              value={channelQuery}
              onChangeText={(q) => {
                setChannelQuery(q);
                setModalLimit(30);
              }}
              autoCapitalize="none"
            />
          </View>

          <FlatList
            data={filteredModalChannels.slice(0, modalLimit)}
            keyExtractor={(item) => item.id}
            onEndReached={() => {
              if (modalLimit < filteredModalChannels.length) {
                setModalLimit((n) => Math.min(n + 30, filteredModalChannels.length));
              }
            }}
            onEndReachedThreshold={0.4}
            renderItem={({ item }) => (
              <Pressable
                style={({ pressed }) => [styles.modalRow, pressed && styles.rowPressed]}
                onPress={() => {
                  setAllChannelsOpen(false);
                  onOpenChannel(item.id);
                }}
              >
                {item.avatarUrl ? (
                  <Image source={{ uri: item.avatarUrl }} style={styles.modalAvatar} />
                ) : (
                  <View style={[styles.modalAvatar, styles.avatarFallback]}>
                    <Text style={styles.avatarInitial}>
                      {item.title.slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                )}
                <Text style={styles.modalChannelName} numberOfLines={1}>
                  {item.title}
                </Text>
                {item.isLive ? (
                  <View style={styles.livePill}>
                    <Text style={styles.livePillText}>LIVE</Text>
                  </View>
                ) : item.hasNewContent ? (
                  <View style={styles.newDotStatic} />
                ) : null}
              </Pressable>
            )}
          />
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  header: {
    gap: 10,
    marginBottom: spacing.md,
  },
  channelStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 4,
  },
  stripItem: {
    width: 60,
    alignItems: "center",
    gap: 5,
  },
  stripAvatarWrap: {
    position: "relative",
  },
  stripAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.bgHover,
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "700",
  },
  liveDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.accent,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  newDot: {
    position: "absolute",
    right: 1,
    bottom: 1,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.blue,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  stripLabel: {
    color: colors.textMuted,
    fontSize: 11,
    textAlign: "center",
  },
  allBtn: {
    height: 48,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 18,
  },
  allBtnText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "600",
    textAlign: "center",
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
    paddingVertical: 56,
    paddingHorizontal: spacing.lg,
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
  },
  modalShell: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingTop: 52,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  modalTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "700",
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  searchWrap: {
    padding: spacing.md,
  },
  searchInput: {
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    color: colors.text,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  modalRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: spacing.lg,
    paddingVertical: 11,
  },
  rowPressed: {
    backgroundColor: colors.bgHover,
  },
  modalAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.bgHover,
  },
  modalChannelName: {
    flex: 1,
    color: colors.text,
    fontSize: 14.5,
    fontWeight: "500",
  },
  livePill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: colors.accent,
  },
  livePillText: {
    color: colors.white,
    fontSize: 10,
    fontWeight: "700",
  },
  newDotStatic: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.blue,
  },
});
