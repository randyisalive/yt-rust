import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  ArrowLeft,
  CheckCircle2,
  ListVideo,
  Play,
  ShieldBan,
  Sparkles,
  Trash2,
  X,
} from "lucide-react-native";
import { VideoCard } from "../components/VideoCard";
import type { YtServerClient } from "../lib/api";
import { filterOutAiVideos, filterOutMutedTopics } from "../lib/filters";
import { colors, radius, spacing } from "../theme";
import type {
  ActivePlaylistQueue,
  AiChannelPlaylist,
  ChannelPageResponse,
  PlaylistSummary,
  VideoSummary,
  WatchedFilter,
} from "../types/api";

const TABS = [
  { id: "videos", label: "Videos" },
  { id: "live", label: "Live" },
  { id: "shorts", label: "Shorts" },
  { id: "playlists", label: "Playlists" },
] as const;

interface ChannelScreenProps {
  client: YtServerClient;
  page: ChannelPageResponse | null;
  loading: boolean;
  loadingMore: boolean;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  mutedTopics: string[];
  wantToWatchIds: Set<string>;
  cacheStatusMap: Map<string, string>;
  extraBottomPadding: number;
  onToggleHideAi: () => void;
  onBack: () => void;
  onChangeTab: (tab: string) => void;
  onToggleSubscribe: (channelId: string, subscribe: boolean) => void;
  onLoadMore: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onPlayQueue: (queue: ActivePlaylistQueue) => void;
  onOpenVideoMenu: (video: VideoSummary) => void;
  onUpdateAiPlaylists: (list: AiChannelPlaylist[]) => void;
}

export function ChannelScreen({
  client,
  page,
  loading,
  loadingMore,
  hideAiVideos,
  strictAiKeywords,
  mutedTopics,
  wantToWatchIds,
  cacheStatusMap,
  extraBottomPadding,
  onToggleHideAi,
  onBack,
  onChangeTab,
  onToggleSubscribe,
  onLoadMore,
  onSelectVideo,
  onPlayQueue,
  onOpenVideoMenu,
  onUpdateAiPlaylists,
}: ChannelScreenProps) {
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [playlistQuery, setPlaylistQuery] = useState("");
  const [openCreatorPlaylist, setOpenCreatorPlaylist] = useState<PlaylistSummary | null>(null);
  const [creatorVideos, setCreatorVideos] = useState<VideoSummary[]>([]);
  const [creatorLoading, setCreatorLoading] = useState(false);
  const [openAiPlaylist, setOpenAiPlaylist] = useState<AiChannelPlaylist | null>(null);

  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const channel = page?.channel;
  const activeTab = page?.tab ?? "videos";
  const videos = page?.videos ?? [];
  const creatorPlaylists = page?.playlists ?? [];
  const aiPlaylists = page?.aiPlaylists ?? [];

  useEffect(() => {
    setOpenCreatorPlaylist(null);
    setOpenAiPlaylist(null);
    setCreatorVideos([]);
  }, [channel?.id, activeTab]);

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

  const filteredCreatorPlaylists = useMemo(() => {
    const q = playlistQuery.trim().toLowerCase();
    if (!q) return creatorPlaylists;
    return creatorPlaylists.filter((p) => p.title.toLowerCase().includes(q));
  }, [creatorPlaylists, playlistQuery]);

  const handleOpenCreatorPlaylist = async (pl: PlaylistSummary) => {
    setOpenCreatorPlaylist(pl);
    setOpenAiPlaylist(null);
    setCreatorVideos([]);
    setCreatorLoading(true);
    try {
      const feed = await client.getLibraryPlaylist(pl.id);
      setCreatorVideos(feed.videos);
    } catch (err) {
      Alert.alert("Playlist Error", err instanceof Error ? err.message : String(err));
    } finally {
      setCreatorLoading(false);
    }
  };

  const handleGenerateAiPlaylist = async () => {
    if (!channel || aiGenerating) return;
    setAiGenerating(true);
    setAiError(null);
    try {
      const created = await client.generateAiChannelPlaylist({
        channelId: channel.id,
        channelTitle: channel.title,
        prompt: aiPrompt.trim() || null,
      });
      onUpdateAiPlaylists([created, ...aiPlaylists.filter((p) => p.id !== created.id)]);
      setAiPrompt("");
      setAiModalOpen(false);
      setOpenAiPlaylist(created);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiGenerating(false);
    }
  };

  const handleDeleteAiPlaylist = (pl: AiChannelPlaylist) => {
    if (!channel) return;
    Alert.alert("Delete AI playlist?", `Remove "${pl.title}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void client
            .deleteAiChannelPlaylist(channel.id, pl.id)
            .then((next) => {
              onUpdateAiPlaylists(next);
              if (openAiPlaylist?.id === pl.id) setOpenAiPlaylist(null);
            })
            .catch((err) =>
              Alert.alert("Delete Error", err instanceof Error ? err.message : String(err)),
            );
        },
      },
    ]);
  };

  const headerComponent = (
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
              {activeTab !== "playlists" && (
                <View style={styles.watchedRow}>
                  <CheckCircle2 size={12} color={colors.green} />
                  <Text style={styles.watchedText}>
                    {watchedCount} / {videos.length} watched
                  </Text>
                </View>
              )}
            </View>
          </View>

          <Pressable
            style={[styles.subBtn, channel.isSubscribed && styles.subBtnActive]}
            onPress={() => onToggleSubscribe(channel.id, !channel.isSubscribed)}
          >
            <Text style={[styles.subBtnText, channel.isSubscribed && styles.subBtnTextActive]}>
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
          const active = activeTab === t.id;
          return (
            <Pressable
              key={t.id}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => onChangeTab(t.id)}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{t.label}</Text>
            </Pressable>
          );
        })}

        {activeTab !== "playlists" &&
          (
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

        {activeTab !== "playlists" && (
          <Pressable
            style={[styles.chip, hideAiVideos && styles.chipActive]}
            onPress={onToggleHideAi}
          >
            <ShieldBan size={13} color={hideAiVideos ? colors.bg : colors.text} />
            <Text style={[styles.chipText, hideAiVideos && styles.chipTextActive]}>
              {hideAiVideos ? (aiHidden > 0 ? `No AI (${aiHidden})` : "No AI") : "Show AI"}
            </Text>
          </Pressable>
        )}
      </ScrollView>
    </View>
  );

  // Drill-down: Creator Playlist or AI Playlist
  const renderPlaylistTab = () => {
    if (openAiPlaylist) {
      const reasonsMap: Record<string, string> = {};
      for (const it of openAiPlaylist.items) {
        if (it.reason) reasonsMap[it.video.id] = it.reason;
      }
      const items = openAiPlaylist.items.map((it) => it.video);
      return (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: extraBottomPadding }]}>
          {headerComponent}
          <View style={styles.drillHeader}>
            <Pressable style={styles.drillBack} onPress={() => setOpenAiPlaylist(null)}>
              <ArrowLeft size={16} color={colors.text} />
              <Text style={styles.drillBackText}>Back to Playlists</Text>
            </Pressable>
            <View style={styles.aiBadge}>
              <Sparkles size={11} color={colors.amber} />
              <Text style={styles.aiBadgeText}>AI Playlist</Text>
            </View>
          </View>

          <View style={styles.drillCard}>
            <Text style={styles.drillTitle}>{openAiPlaylist.title}</Text>
            {openAiPlaylist.description ? (
              <Text style={styles.drillDesc}>{openAiPlaylist.description}</Text>
            ) : null}
            <View style={styles.drillActions}>
              {items.length > 0 && (
                <Pressable
                  style={styles.playAllBtn}
                  onPress={() =>
                    onPlayQueue({
                      id: openAiPlaylist.id,
                      title: openAiPlaylist.title,
                      source: "ai",
                      items,
                      index: 0,
                      reasons: reasonsMap,
                    })
                  }
                >
                  <Play size={13} color={colors.bg} fill={colors.bg} />
                  <Text style={styles.playAllText}>Play All ({items.length})</Text>
                </Pressable>
              )}
              <Pressable
                style={styles.deleteBtn}
                onPress={() => handleDeleteAiPlaylist(openAiPlaylist)}
              >
                <Trash2 size={14} color={colors.accentText} />
                <Text style={styles.deleteBtnText}>Delete</Text>
              </Pressable>
            </View>
          </View>

          {openAiPlaylist.items.map((it, idx) => (
            <Pressable
              key={`${it.video.id}-${idx}`}
              style={styles.trackRow}
              onPress={() =>
                onPlayQueue({
                  id: openAiPlaylist.id,
                  title: openAiPlaylist.title,
                  source: "ai",
                  items,
                  index: idx,
                  reasons: reasonsMap,
                })
              }
            >
              <Text style={styles.trackIndex}>{idx + 1}</Text>
              {it.video.thumbnailUrl ? (
                <Image source={{ uri: it.video.thumbnailUrl }} style={styles.trackThumb} />
              ) : (
                <View style={[styles.trackThumb, { backgroundColor: colors.bgHover }]} />
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.trackTitle} numberOfLines={2}>
                  {it.video.title}
                </Text>
                {it.reason ? (
                  <Text style={styles.trackReason} numberOfLines={2}>
                    {it.reason}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}
        </ScrollView>
      );
    }

    if (openCreatorPlaylist) {
      return (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: extraBottomPadding }]}>
          {headerComponent}
          <View style={styles.drillHeader}>
            <Pressable style={styles.drillBack} onPress={() => setOpenCreatorPlaylist(null)}>
              <ArrowLeft size={16} color={colors.text} />
              <Text style={styles.drillBackText}>Back to Playlists</Text>
            </Pressable>
          </View>

          <View style={styles.drillCard}>
            <Text style={styles.drillTitle}>{openCreatorPlaylist.title}</Text>
            <View style={styles.drillActions}>
              {creatorVideos.length > 0 && (
                <Pressable
                  style={styles.playAllBtn}
                  onPress={() =>
                    onPlayQueue({
                      id: openCreatorPlaylist.id,
                      title: openCreatorPlaylist.title,
                      source: "creator",
                      items: creatorVideos,
                      index: 0,
                    })
                  }
                >
                  <Play size={13} color={colors.bg} fill={colors.bg} />
                  <Text style={styles.playAllText}>Play All ({creatorVideos.length})</Text>
                </Pressable>
              )}
            </View>
          </View>

          {creatorLoading ? (
            <View style={styles.empty}>
              <ActivityIndicator size="large" color={colors.accent} />
            </View>
          ) : (
            creatorVideos.map((v, idx) => (
              <VideoCard
                key={`${v.id}-${idx}`}
                video={v}
                isWantToWatch={wantToWatchIds.has(v.id)}
                cacheStatus={cacheStatusMap.get(v.id) ?? null}
                onSelect={() =>
                  onPlayQueue({
                    id: openCreatorPlaylist.id,
                    title: openCreatorPlaylist.title,
                    source: "creator",
                    items: creatorVideos,
                    index: idx,
                  })
                }
                onOpenMenu={onOpenVideoMenu}
              />
            ))
          )}
        </ScrollView>
      );
    }

    return (
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: extraBottomPadding }]}>
        {headerComponent}

        <View style={styles.aiSectionHeader}>
          <View style={styles.sectionTitleRow}>
            <Sparkles size={15} color={colors.amber} />
            <Text style={styles.sectionTitle}>AI Playlists ({aiPlaylists.length})</Text>
          </View>
          <Pressable
            style={styles.aiGenBtn}
            onPress={() => {
              setAiError(null);
              setAiModalOpen(true);
            }}
          >
            <Sparkles size={13} color={colors.bg} />
            <Text style={styles.aiGenBtnText}>Generate AI Playlist</Text>
          </Pressable>
        </View>

        {aiPlaylists.map((pl) => (
          <Pressable
            key={pl.id}
            style={styles.playlistCard}
            onPress={() => setOpenAiPlaylist(pl)}
          >
            <View style={styles.playlistIconBox}>
              <Sparkles size={18} color={colors.amber} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.playlistTitle} numberOfLines={1}>
                {pl.title}
              </Text>
              <Text style={styles.playlistMeta} numberOfLines={2}>
                {pl.items.length} videos{pl.description ? ` · ${pl.description}` : ""}
              </Text>
            </View>
            <Pressable
              hitSlop={8}
              onPress={() => handleDeleteAiPlaylist(pl)}
              style={styles.iconBtn}
            >
              <Trash2 size={15} color={colors.textMuted} />
            </Pressable>
          </Pressable>
        ))}

        <View style={[styles.sectionTitleRow, { marginTop: 14, marginBottom: 8 }]}>
          <ListVideo size={16} color={colors.text} />
          <Text style={styles.sectionTitle}>
            Creator Playlists ({filteredCreatorPlaylists.length})
          </Text>
        </View>

        {creatorPlaylists.length > 3 && (
          <TextInput
            style={styles.searchInput}
            placeholder="Filter playlists..."
            placeholderTextColor={colors.textSubtle}
            value={playlistQuery}
            onChangeText={setPlaylistQuery}
          />
        )}

        {loading && filteredCreatorPlaylists.length === 0 ? (
          <View style={styles.empty}>
            <ActivityIndicator size="large" color={colors.accent} />
          </View>
        ) : filteredCreatorPlaylists.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No creator playlists found.</Text>
          </View>
        ) : (
          filteredCreatorPlaylists.map((pl) => (
            <Pressable
              key={pl.id}
              style={styles.playlistCard}
              onPress={() => void handleOpenCreatorPlaylist(pl)}
            >
              <View style={styles.plThumbWrap}>
                {pl.thumbnailUrl ? (
                  <Image source={{ uri: pl.thumbnailUrl }} style={styles.plThumb} />
                ) : (
                  <View style={[styles.plThumb, { backgroundColor: colors.bgHover }]} />
                )}
                {pl.videoCountText ? (
                  <View style={styles.plCountBadge}>
                    <Text style={styles.plCountText}>{pl.videoCountText}</Text>
                  </View>
                ) : null}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.playlistTitle} numberOfLines={2}>
                  {pl.title}
                </Text>
                <Text style={styles.playlistMeta} numberOfLines={1}>
                  {[pl.videoCountText, pl.updatedText].filter(Boolean).join(" · ")}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>
    );
  };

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

      {activeTab === "playlists" ? (
        renderPlaylistTab()
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <VideoCard
              video={item}
              isWantToWatch={wantToWatchIds.has(item.id)}
              cacheStatus={cacheStatusMap.get(item.id) ?? null}
              onSelect={onSelectVideo}
              onOpenMenu={onOpenVideoMenu}
            />
          )}
          ListHeaderComponent={headerComponent}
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
            ) : undefined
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
      )}

      {/* Generate AI Channel Playlist Modal */}
      <Modal
        visible={aiModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAiModalOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setAiModalOpen(false)}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Generate AI Playlist</Text>
              <Pressable onPress={() => setAiModalOpen(false)}>
                <X size={19} color={colors.textMuted} />
              </Pressable>
            </View>
            <Text style={styles.modalDesc}>
              Uses your server&apos;s 9router model to curate a playlist from{" "}
              {channel?.title ?? "this channel"}&apos;s videos.
            </Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Optional goal (e.g. best beginner guides)"
              placeholderTextColor={colors.textSubtle}
              value={aiPrompt}
              onChangeText={setAiPrompt}
              multiline
            />
            {aiError ? <Text style={styles.aiErrorText}>{aiError}</Text> : null}
            <Pressable
              style={[styles.playAllBtn, { justifyContent: "center" }, aiGenerating && { opacity: 0.6 }]}
              disabled={aiGenerating}
              onPress={() => void handleGenerateAiPlaylist()}
            >
              {aiGenerating ? (
                <ActivityIndicator size="small" color={colors.bg} />
              ) : (
                <>
                  <Sparkles size={14} color={colors.bg} />
                  <Text style={styles.playAllText}>Generate Playlist</Text>
                </>
              )}
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.bg },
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
  backText: { color: colors.text, fontSize: 16, fontWeight: "600", flex: 1 },
  content: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  header: { gap: 12, marginBottom: spacing.md },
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
  channelInfoRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.bgHover },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  avatarInitial: { color: colors.text, fontSize: 20, fontWeight: "700" },
  channelName: { color: colors.text, fontSize: 18, fontWeight: "700" },
  channelMeta: { color: colors.textMuted, fontSize: 12.5, marginTop: 2 },
  watchedRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4 },
  watchedText: { color: colors.green, fontSize: 11.5, fontWeight: "600" },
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
  subBtnText: { color: colors.bg, fontSize: 14, fontWeight: "700" },
  subBtnTextActive: { color: colors.text },
  chipsRow: { flexDirection: "row", alignItems: "center", gap: 8 },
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
  chipActive: { backgroundColor: colors.text, borderColor: colors.text },
  chipText: { color: colors.text, fontSize: 12, fontWeight: "600" },
  chipTextActive: { color: colors.bg },
  aiSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 8,
    flexWrap: "wrap",
  },
  sectionTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  sectionTitle: { color: colors.text, fontSize: 14.5, fontWeight: "700" },
  aiGenBtn: {
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.amber,
  },
  aiGenBtnText: { color: colors.bg, fontSize: 12, fontWeight: "700" },
  searchInput: {
    height: 40,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    color: colors.text,
    paddingHorizontal: 14,
    marginBottom: 10,
    fontSize: 14,
  },
  playlistCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    marginBottom: 10,
  },
  playlistIconBox: {
    width: 46,
    height: 46,
    borderRadius: radius.sm,
    backgroundColor: colors.amberSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  plThumbWrap: { position: "relative" },
  plThumb: { width: 112, aspectRatio: 16 / 9, borderRadius: radius.sm, backgroundColor: colors.bgHover },
  plCountBadge: {
    position: "absolute",
    right: 5,
    bottom: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: "rgba(0,0,0,0.82)",
  },
  plCountText: { color: colors.white, fontSize: 10, fontWeight: "700" },
  playlistTitle: { color: colors.text, fontSize: 14, fontWeight: "600" },
  playlistMeta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  iconBtn: { padding: 6 },
  drillHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  drillBack: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4 },
  drillBackText: { color: colors.text, fontSize: 13.5, fontWeight: "600" },
  aiBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.amberSoft,
  },
  aiBadgeText: { color: colors.amber, fontSize: 11, fontWeight: "700" },
  drillCard: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    gap: 8,
    marginBottom: 12,
  },
  drillTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
  drillDesc: { color: colors.textMuted, fontSize: 12.5, lineHeight: 18 },
  drillActions: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  playAllBtn: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.text,
  },
  playAllText: { color: colors.bg, fontSize: 13, fontWeight: "700" },
  deleteBtn: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: "rgba(255,0,51,0.35)",
  },
  deleteBtnText: { color: colors.accentText, fontSize: 12.5, fontWeight: "600" },
  trackRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    marginBottom: 8,
  },
  trackIndex: { color: colors.textMuted, fontSize: 12, fontWeight: "700", width: 18, textAlign: "center" },
  trackThumb: { width: 92, aspectRatio: 16 / 9, borderRadius: 6, backgroundColor: colors.bgHover },
  trackTitle: { color: colors.text, fontSize: 13, fontWeight: "600", lineHeight: 17 },
  trackReason: { color: colors.amber, fontSize: 11.5, marginTop: 2, lineHeight: 15 },
  footer: { paddingVertical: 20, alignItems: "center" },
  empty: { paddingVertical: 48, alignItems: "center" },
  emptyText: { color: colors.textMuted, fontSize: 14 },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    justifyContent: "center",
    padding: spacing.lg,
  },
  modalCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    padding: spacing.lg,
    gap: 10,
  },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modalTitle: { color: colors.text, fontSize: 17, fontWeight: "700" },
  modalDesc: { color: colors.textMuted, fontSize: 12.5, lineHeight: 18 },
  modalInput: {
    minHeight: 72,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    color: colors.text,
    padding: 12,
    textAlignVertical: "top",
    fontSize: 14,
  },
  aiErrorText: { color: colors.accentText, fontSize: 12.5 },
});
