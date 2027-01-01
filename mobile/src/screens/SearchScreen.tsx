import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { ArrowLeft, Clock, Search, ShieldBan, X } from "lucide-react-native";
import { VideoCard } from "../components/VideoCard";
import { filterOutAiVideos, filterOutMutedTopics } from "../lib/filters";
import type { YtServerClient } from "../lib/api";
import { loadSearchHistory, saveSearchHistory } from "../lib/storage";
import { colors, radius, spacing } from "../theme";
import type { FeedResponse, VideoSummary } from "../types/api";

const SEARCH_FILTERS = [
  { label: "All", params: null },
  { label: "Today", params: "EgIIAg%3D%3D" },
  { label: "This week", params: "EgIIAw%3D%3D" },
  { label: "Under 4 min", params: "EgIYAQ%3D%3D" },
  { label: "Over 20 min", params: "EgIYAg%3D%3D" },
] as const;

interface SearchScreenProps {
  client: YtServerClient;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  mutedTopics: string[];
  wantToWatchIds: Set<string>;
  cacheStatusMap?: Map<string, string>;
  extraBottomPadding: number;
  onToggleHideAi: () => void;
  onBack: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onOpenVideoMenu: (video: VideoSummary) => void;
}

export function SearchScreen({
  client,
  hideAiVideos,
  strictAiKeywords,
  mutedTopics,
  wantToWatchIds,
  cacheStatusMap,
  extraBottomPadding,
  onToggleHideAi,
  onBack,
  onSelectVideo,
  onOpenChannel,
  onOpenVideoMenu,
}: SearchScreenProps) {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [focused, setFocused] = useState(true);
  const [feed, setFeed] = useState<FeedResponse | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    void loadSearchHistory().then(setHistory);
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!q || !focused) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void client
        .getSearchSuggestions(q)
        .then((res) => {
          if (!cancelled) setSuggestions(res);
        })
        .catch(() => {
          if (!cancelled) setSuggestions([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [client, query, focused]);

  const runSearch = async (text: string, filterParams: string | null = activeFilter) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setFocused(false);
    setQuery(trimmed);
    setSubmittedQuery(trimmed);
    setActiveFilter(filterParams);
    setFeed(null);
    setSearchError(null);
    setLoading(true);
    const nextHistory = [
      trimmed,
      ...history.filter((h) => h.toLowerCase() !== trimmed.toLowerCase()),
    ].slice(0, 20);
    setHistory(nextHistory);
    void saveSearchHistory(nextHistory);
    try {
      const res = await client.search(trimmed, filterParams, null);
      setFeed(res);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    if (!feed?.continuation || !submittedQuery || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await client.search(submittedQuery, activeFilter, feed.continuation);
      setFeed((prev) => {
        if (!prev) return next;
        const seen = new Set(prev.videos.map((v) => v.id));
        return {
          ...next,
          videos: [...prev.videos, ...next.videos.filter((v) => !seen.has(v.id))],
        };
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const { visible, aiHidden } = useMemo(() => {
    const afterAi = filterOutAiVideos(feed?.videos ?? [], hideAiVideos, strictAiKeywords);
    const afterTopics = filterOutMutedTopics(afterAi.visible, mutedTopics);
    return { visible: afterTopics.visible, aiHidden: afterAi.hiddenCount };
  }, [feed?.videos, hideAiVideos, strictAiKeywords, mutedTopics]);

  const matchingHistory = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history.slice(0, 8);
    return history.filter((h) => h.toLowerCase().includes(q)).slice(0, 5);
  }, [history, query]);

  return (
    <View style={styles.shell}>
      <View style={styles.topBar}>
        <Pressable style={styles.iconBtn} onPress={onBack}>
          <ArrowLeft size={21} color={colors.text} />
        </Pressable>
        <View style={styles.inputWrap}>
          <Search size={16} color={colors.textMuted} />
          <TextInput
            style={styles.input}
            placeholder="Search YouTube..."
            placeholderTextColor={colors.textSubtle}
            value={query}
            onChangeText={(t) => {
              setQuery(t);
              setFocused(true);
            }}
            onFocus={() => setFocused(true)}
            onSubmitEditing={() => void runSearch(query)}
            returnKeyType="search"
            autoFocus
          />
          {query.length > 0 && (
            <Pressable
              onPress={() => {
                setQuery("");
                setSuggestions([]);
                setFocused(true);
              }}
              hitSlop={8}
            >
              <X size={16} color={colors.textMuted} />
            </Pressable>
          )}
        </View>
      </View>

      {focused ? (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.suggList}>
          {matchingHistory.map((item) => (
            <Pressable
              key={`h-${item}`}
              style={({ pressed }) => [styles.suggRow, pressed && styles.pressed]}
              onPress={() => void runSearch(item)}
            >
              <Clock size={16} color={colors.textMuted} />
              <Text style={styles.suggText}>{item}</Text>
            </Pressable>
          ))}
          {suggestions
            .filter((s) => !matchingHistory.some((h) => h.toLowerCase() === s.toLowerCase()))
            .map((s) => (
              <Pressable
                key={`s-${s}`}
                style={({ pressed }) => [styles.suggRow, pressed && styles.pressed]}
                onPress={() => void runSearch(s)}
              >
                <Search size={16} color={colors.textMuted} />
                <Text style={styles.suggText}>{s}</Text>
              </Pressable>
            ))}
        </ScrollView>
      ) : (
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
          ListHeaderComponent={
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsRow}
              style={styles.chipsScroll}
            >
              {SEARCH_FILTERS.map((f) => {
                const active = activeFilter === f.params;
                return (
                  <Pressable
                    key={f.label}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => void runSearch(submittedQuery || query, f.params)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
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
          }
          contentContainerStyle={[styles.content, { paddingBottom: extraBottomPadding }]}
          onEndReached={() => void loadMore()}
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
            ) : searchError ? (
              <View style={styles.empty}>
                <Text style={[styles.emptyText, { color: colors.accentText, textAlign: "center" }]}>
                  {searchError}
                </Text>
                <Pressable
                  style={styles.retryBtn}
                  onPress={() => void runSearch(submittedQuery || query, activeFilter)}
                >
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.empty}>
                <Text style={styles.emptyText}>No results for &ldquo;{submittedQuery}&rdquo;</Text>
              </View>
            )
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  topBar: {
    height: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  inputWrap: {
    flex: 1,
    height: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
  },
  suggList: {
    paddingVertical: 8,
  },
  suggRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: spacing.lg,
    paddingVertical: 13,
  },
  pressed: {
    backgroundColor: colors.bgHover,
  },
  suggText: {
    color: colors.text,
    fontSize: 15,
  },
  content: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  chipsScroll: {
    marginBottom: spacing.md,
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
    alignItems: "center",
    gap: 12,
    paddingHorizontal: spacing.lg,
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 14,
  },
  retryBtn: {
    height: 36,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.text,
    alignItems: "center",
    justifyContent: "center",
  },
  retryText: {
    color: colors.bg,
    fontSize: 13.5,
    fontWeight: "700",
  },
});
