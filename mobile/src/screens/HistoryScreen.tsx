import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Search } from "lucide-react-native";
import { VideoCard } from "../components/VideoCard";
import { colors, radius, spacing } from "../theme";
import type { HistoryGroup, VideoSummary } from "../types/api";

interface HistoryScreenProps {
  groups: HistoryGroup[];
  loading: boolean;
  wantToWatchIds: Set<string>;
  cacheStatusMap?: Map<string, string>;
  extraBottomPadding: number;
  onRefresh: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onOpenVideoMenu: (video: VideoSummary) => void;
}

export function HistoryScreen({
  groups,
  loading,
  wantToWatchIds,
  cacheStatusMap,
  extraBottomPadding,
  onRefresh,
  onSelectVideo,
  onOpenChannel,
  onOpenVideoMenu,
}: HistoryScreenProps) {
  const [query, setQuery] = useState("");

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groups
      .map((g) => ({
        title: g.label,
        data: q
          ? g.videos.filter(
              (v) =>
                v.title.toLowerCase().includes(q) ||
                (v.channelTitle ?? "").toLowerCase().includes(q),
            )
          : g.videos,
      }))
      .filter((s) => s.data.length > 0);
  }, [groups, query]);

  return (
    <SectionList
      sections={sections}
      keyExtractor={(item, idx) => `${item.id}-${idx}`}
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
      renderSectionHeader={({ section }) => (
        <Text style={styles.sectionHeader}>{section.title}</Text>
      )}
      ListHeaderComponent={
        <View style={styles.searchBar}>
          <Search size={16} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Filter watch history..."
            placeholderTextColor={colors.textSubtle}
            value={query}
            onChangeText={setQuery}
          />
        </View>
      }
      contentContainerStyle={[styles.content, { paddingBottom: extraBottomPadding }]}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={onRefresh} tintColor={colors.text} />
      }
      stickySectionHeadersEnabled={false}
      ListEmptyComponent={
        loading ? (
          <View style={styles.empty}>
            <ActivityIndicator size="large" color={colors.accent} />
          </View>
        ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No watch history yet</Text>
            <Text style={styles.emptySubtitle}>
              Videos you play in yt-rust appear here automatically with resume progress.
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
  searchBar: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    marginBottom: spacing.md,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
  },
  sectionHeader: {
    color: colors.textMuted,
    fontSize: 13.5,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: 4,
    marginBottom: 10,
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
