import React from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Bookmark, Clock, Heart } from "lucide-react-native";
import { VideoCard } from "../components/VideoCard";
import { colors, radius, spacing } from "../theme";
import type { FeedResponse, LibraryTab, VideoSummary } from "../types/api";

interface LibraryScreenProps {
  activeTab: LibraryTab;
  wantToWatchVideos: VideoSummary[];
  wantToWatchIds: Set<string>;
  playlistFeed: FeedResponse | null;
  loading: boolean;
  extraBottomPadding: number;
  onChangeTab: (tab: LibraryTab) => void;
  onRefresh: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onOpenVideoMenu: (video: VideoSummary) => void;
}

export function LibraryScreen({
  activeTab,
  wantToWatchVideos,
  wantToWatchIds,
  playlistFeed,
  loading,
  extraBottomPadding,
  onChangeTab,
  onRefresh,
  onSelectVideo,
  onOpenChannel,
  onOpenVideoMenu,
}: LibraryScreenProps) {
  const videos = activeTab === "WTW" ? wantToWatchVideos : (playlistFeed?.videos ?? []);

  return (
    <FlatList
      data={videos}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => (
        <VideoCard
          video={item}
          isWantToWatch={wantToWatchIds.has(item.id)}
          onSelect={onSelectVideo}
          onOpenChannel={onOpenChannel}
          onOpenMenu={onOpenVideoMenu}
        />
      )}
      ListHeaderComponent={
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
          style={styles.tabsScroll}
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
      }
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
  tabsScroll: {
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
  },
});
