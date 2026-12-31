import { useEffect, useMemo, useState } from "react";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import AutoAwesomeOutlinedIcon from "@mui/icons-material/AutoAwesomeOutlined";
import BlockIcon from "@mui/icons-material/Block";
import CheckCircleOutlinedIcon from "@mui/icons-material/CheckCircleOutlined";
import DeleteOutlinedIcon from "@mui/icons-material/DeleteOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import PlaylistPlayIcon from "@mui/icons-material/PlaylistPlay";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { filterOutAiVideos } from "../../lib/aiFilter";
import {
  deleteAiChannelPlaylist,
  generateAiChannelPlaylist,
  getLibraryPlaylist,
} from "../../lib/ipc";
import { filterOutMutedTopics } from "../../lib/topicFilter";
import type {
  AiChannelPlaylist,
  ChannelPageResponse,
  PlaylistSummary,
  VideoSummary,
  WatchedFilter,
} from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { InfiniteScrollSentinel } from "../ui/InfiniteScrollSentinel";
import { ScrollableBar } from "../ui/ScrollableBar";

interface ChannelViewProps {
  page: ChannelPageResponse | null;
  loading: boolean;
  loadingMore: boolean;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  onToggleHideAi: () => void;
  onBack: () => void;
  onChangeTab: (tab: string) => void;
  onLoadMore: () => void;
  onToggleSubscribe: (channelId: string, subscribe: boolean) => void;
  onAiPlaylistsUpdated?: (channelId: string, next: AiChannelPlaylist[]) => void;
  onSelectVideo: (video: VideoSummary) => void;
  onPlayPlaylist?: (
    playlist: {
      id: string;
      title: string;
      source: "creator" | "ai";
      items: VideoSummary[];
      reasons?: Record<string, string>;
    },
    startIndex: number,
  ) => void;
  onToggleWatched: (video: VideoSummary, watched: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  mutedTopics: string[];
  onMuteTopic: (video: VideoSummary) => void;
  wantToWatchIds: Set<string>;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  cachedVideoIds?: Set<string>;
  downloadingVideoIds?: Set<string>;
  onCacheVideo?: (video: VideoSummary) => void;
  onDeleteCachedVideo?: (videoId: string) => void;
  hoverPreviewEnabled: boolean;
}

const CHANNEL_TABS = [
  { id: "videos", label: "Videos" },
  { id: "live", label: "Live" },
  { id: "shorts", label: "Shorts" },
  { id: "playlists", label: "Playlists" },
];

export function ChannelView({
  page,
  loading,
  loadingMore,
  hideAiVideos,
  strictAiKeywords,
  onToggleHideAi,
  onBack,
  onChangeTab,
  onLoadMore,
  onToggleSubscribe,
  onAiPlaylistsUpdated,
  onSelectVideo,
  onPlayPlaylist,
  onToggleWatched,
  onReportAi,
  mutedTopics,
  onMuteTopic,
  wantToWatchIds,
  onToggleWantToWatch,
  cachedVideoIds,
  downloadingVideoIds,
  onCacheVideo,
  onDeleteCachedVideo,
  hoverPreviewEnabled,
}: ChannelViewProps) {
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [search, setSearch] = useState("");

  const [activeCreatorPlaylist, setActiveCreatorPlaylist] = useState<PlaylistSummary | null>(null);
  const [creatorPlaylistVideos, setCreatorPlaylistVideos] = useState<VideoSummary[]>([]);
  const [creatorPlaylistLoading, setCreatorPlaylistLoading] = useState(false);

  const [aiPlaylistsLocal, setAiPlaylistsLocal] = useState<AiChannelPlaylist[]>([]);
  const [activeAiPlaylist, setActiveAiPlaylist] = useState<AiChannelPlaylist | null>(null);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const channel = page?.channel;
  const currentTab = page?.tab ?? "videos";
  const isPlaylistsTab = currentTab === "playlists";

  useEffect(() => {
    setAiPlaylistsLocal(page?.aiPlaylists ?? []);
  }, [page?.channel.id, page?.aiPlaylists]);

  useEffect(() => {
    setActiveCreatorPlaylist(null);
    setCreatorPlaylistVideos([]);
    setActiveAiPlaylist(null);
    setAiError(null);
  }, [page?.channel.id, currentTab]);

  const videos = page?.videos ?? [];
  const creatorPlaylists = page?.playlists ?? [];

  const watchedCount = useMemo(
    () => videos.filter((v) => v.percentWatched >= 85).length,
    [videos],
  );

  const enrichVideo = (video: VideoSummary): VideoSummary =>
    channel
      ? {
          ...video,
          channelId: video.channelId ?? channel.id,
          channelAvatarUrl: video.channelAvatarUrl ?? channel.avatarUrl,
          channelTitle:
            !video.channelTitle || /\bviews?\b|\bwatching\b/i.test(video.channelTitle)
              ? channel.title
              : video.channelTitle,
        }
      : video;

  const { visible: filtered, hiddenCount: aiHiddenCount } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = videos.filter((v) => {
      if (watchedFilter === "unwatched" && v.percentWatched > 0) return false;
      if (
        watchedFilter === "continue_watching" &&
        (v.percentWatched === 0 || v.percentWatched >= 85)
      ) {
        return false;
      }
      if (watchedFilter === "watched" && v.percentWatched < 85) return false;
      if (q && !v.title.toLowerCase().includes(q)) return false;
      return true;
    });
    const afterAi = filterOutAiVideos(base, hideAiVideos, strictAiKeywords);
    const afterTopics = filterOutMutedTopics(afterAi.visible, mutedTopics);
    return { visible: afterTopics.visible, hiddenCount: afterAi.hiddenCount };
  }, [videos, watchedFilter, search, hideAiVideos, strictAiKeywords, mutedTopics]);

  const filteredCreatorPlaylists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return creatorPlaylists;
    return creatorPlaylists.filter((pl) => pl.title.toLowerCase().includes(q));
  }, [creatorPlaylists, search]);

  const openCreatorPlaylist = async (pl: PlaylistSummary) => {
    setActiveAiPlaylist(null);
    setActiveCreatorPlaylist(pl);
    setCreatorPlaylistVideos([]);
    setCreatorPlaylistLoading(true);
    try {
      const feed = await getLibraryPlaylist(pl.id);
      setCreatorPlaylistVideos(feed.videos);
    } finally {
      setCreatorPlaylistLoading(false);
    }
  };

  const handleGenerateAiPlaylist = async () => {
    if (!channel || aiGenerating) return;
    setAiGenerating(true);
    setAiError(null);
    try {
      const created = await generateAiChannelPlaylist({
        channelId: channel.id,
        channelTitle: channel.title,
        prompt: aiPrompt.trim() || null,
      });
      const next = [created, ...aiPlaylistsLocal.filter((p) => p.id !== created.id)];
      setAiPlaylistsLocal(next);
      onAiPlaylistsUpdated?.(channel.id, next);
      setAiPrompt("");
      setActiveAiPlaylist(created);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiGenerating(false);
    }
  };

  const handleDeleteAiPlaylist = async (playlistId: string) => {
    if (!channel) return;
    try {
      const next = await deleteAiChannelPlaylist(channel.id, playlistId);
      setAiPlaylistsLocal(next);
      onAiPlaylistsUpdated?.(channel.id, next);
      if (activeAiPlaylist?.id === playlistId) {
        setActiveAiPlaylist(null);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    }
  };

  const playCreatorPlaylistAt = (index: number) => {
    if (!activeCreatorPlaylist || creatorPlaylistVideos.length === 0) return;
    const enriched = creatorPlaylistVideos.map(enrichVideo);
    if (onPlayPlaylist) {
      onPlayPlaylist(
        {
          id: activeCreatorPlaylist.id,
          title: activeCreatorPlaylist.title,
          source: "creator",
          items: enriched,
        },
        index,
      );
    } else {
      onSelectVideo(enriched[index]);
    }
  };

  const playAiPlaylistAt = (pl: AiChannelPlaylist, index: number) => {
    if (pl.items.length === 0) return;
    const items = pl.items.map((entry) => enrichVideo(entry.video));
    const reasons: Record<string, string> = {};
    for (const entry of pl.items) {
      if (entry.reason) reasons[entry.video.id] = entry.reason;
    }
    if (onPlayPlaylist) {
      onPlayPlaylist(
        {
          id: pl.id,
          title: pl.title,
          source: "ai",
          items,
          reasons,
        },
        index,
      );
    } else {
      onSelectVideo(items[index]);
    }
  };

  const renderVideoCard = (video: VideoSummary, onSelectOverride?: (v: VideoSummary) => void) => (
    <VideoCard
      key={video.id}
      video={enrichVideo(video)}
      onSelect={onSelectOverride ?? onSelectVideo}
      onToggleWatched={onToggleWatched}
      onReportAi={onReportAi}
      onMuteTopic={onMuteTopic}
      isWantToWatch={wantToWatchIds.has(video.id)}
      onToggleWantToWatch={onToggleWantToWatch}
      isCached={cachedVideoIds?.has(video.id)}
      isDownloading={downloadingVideoIds?.has(video.id)}
      onCacheVideo={onCacheVideo}
      onDeleteCachedVideo={onDeleteCachedVideo}
      hoverPreviewEnabled={hoverPreviewEnabled}
    />
  );

  return (
    <Stack spacing={2} sx={{ maxWidth: 1680, mx: "auto", width: "100%" }}>
      <Box>
        <Button
          size="small"
          color="inherit"
          startIcon={<ArrowBackIcon fontSize="small" />}
          onClick={onBack}
        >
          Back
        </Button>
      </Box>

      {channel?.bannerUrl && (
        <Box
          sx={{
            width: "100%",
            aspectRatio: { xs: "16 / 5", sm: "16 / 3.2" },
            borderRadius: 3,
            overflow: "hidden",
            bgcolor: "action.hover",
          }}
        >
          <Box
            component="img"
            src={channel.bannerUrl}
            alt={channel.title}
            sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        </Box>
      )}

      {channel && (
        <Paper
          variant="outlined"
          sx={{
            p: { xs: 2, sm: 2.5 },
            bgcolor: "background.card",
            display: "flex",
            flexDirection: { xs: "column", sm: "row" },
            alignItems: { xs: "flex-start", sm: "center" },
            justifyContent: "space-between",
            gap: 2,
          }}
        >
          <Stack direction="row" spacing={2} sx={{ alignItems: "center", minWidth: 0 }}>
            <Avatar
              src={channel.avatarUrl ?? undefined}
              alt={channel.title}
              sx={{ width: { xs: 56, sm: 72 }, height: { xs: 56, sm: 72 }, fontSize: 26, fontWeight: 700 }}
            >
              {channel.title.slice(0, 1).toUpperCase()}
            </Avatar>
            <Stack spacing={0.5} sx={{ minWidth: 0 }}>
              <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
                {channel.title}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {[channel.handle, channel.subscriberCountText].filter(Boolean).join(" • ")}
              </Typography>
              <Chip
                size="small"
                variant="outlined"
                color="success"
                icon={<CheckCircleOutlinedIcon sx={{ fontSize: 13 }} />}
                label={
                  isPlaylistsTab
                    ? `${creatorPlaylists.length} creator playlist${creatorPlaylists.length === 1 ? "" : "s"} · ${aiPlaylistsLocal.length} AI playlist${aiPlaylistsLocal.length === 1 ? "" : "s"}`
                    : `${watchedCount} / ${videos.length} watched on loaded videos`
                }
                sx={{ width: "fit-content", height: 22, fontSize: 11.5 }}
              />
            </Stack>
          </Stack>

          <Button
            variant={channel.isSubscribed ? "outlined" : "contained"}
            color={channel.isSubscribed ? "inherit" : "primary"}
            onClick={() => onToggleSubscribe(channel.id, !channel.isSubscribed)}
            sx={{ flexShrink: 0, borderRadius: 99, px: 2.5 }}
          >
            {channel.isSubscribed ? "Subscribed" : "Subscribe"}
          </Button>
        </Paper>
      )}

      <Stack
        direction={{ xs: "column", md: "row" }}
        spacing={1.5}
        sx={{ alignItems: { xs: "stretch", md: "center" }, justifyContent: "space-between" }}
      >
        <ScrollableBar ariaLabel="Channel tabs and watched filters">
          {CHANNEL_TABS.map((t) => (
            <Chip
              key={t.id}
              label={t.label}
              size="small"
              color={currentTab === t.id ? "primary" : "default"}
              variant={currentTab === t.id ? "filled" : "outlined"}
              onClick={() => onChangeTab(t.id)}
              sx={{ flexShrink: 0 }}
            />
          ))}

          {!isPlaylistsTab && (
            <>
              <Divider orientation="vertical" flexItem sx={{ mx: 0.5, my: 0.5 }} />
              {(
                [
                  ["all", "All"],
                  ["unwatched", "Unwatched"],
                  ["continue_watching", "In Progress"],
                  ["watched", "Watched"],
                ] as Array<[WatchedFilter, string]>
              ).map(([id, label]) => (
                <Chip
                  key={id}
                  label={label}
                  size="small"
                  color={watchedFilter === id ? "primary" : "default"}
                  variant={watchedFilter === id ? "filled" : "outlined"}
                  onClick={() => setWatchedFilter(id)}
                  sx={{ flexShrink: 0 }}
                />
              ))}
              <Chip
                size="small"
                icon={<BlockIcon sx={{ fontSize: 14 }} />}
                label={
                  hideAiVideos
                    ? aiHiddenCount > 0
                      ? `No AI (${aiHiddenCount})`
                      : "No AI"
                    : "Show AI"
                }
                color={hideAiVideos ? "warning" : "default"}
                variant={hideAiVideos ? "filled" : "outlined"}
                onClick={onToggleHideAi}
                sx={{ flexShrink: 0 }}
              />
            </>
          )}
        </ScrollableBar>

        {!activeCreatorPlaylist && !activeAiPlaylist && (
          <TextField
            size="small"
            placeholder={isPlaylistsTab ? "Search playlists..." : "Search within channel..."}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ width: { xs: "100%", md: 230 }, "& .MuiInputBase-root": { height: 34, fontSize: 13 } }}
          />
        )}
      </Stack>

      {isPlaylistsTab ? (
        activeCreatorPlaylist ? (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", flexWrap: "wrap" }}>
              <Button
                size="small"
                color="inherit"
                startIcon={<ArrowBackIcon fontSize="small" />}
                onClick={() => setActiveCreatorPlaylist(null)}
              >
                Back to Playlists
              </Button>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="h6" sx={{ fontWeight: 700 }}>
                  {activeCreatorPlaylist.title}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {[activeCreatorPlaylist.videoCountText, activeCreatorPlaylist.updatedText]
                    .filter(Boolean)
                    .join(" • ")}
                </Typography>
              </Box>
              {creatorPlaylistVideos.length > 0 && (
                <Button
                  size="small"
                  variant="contained"
                  color="primary"
                  startIcon={<PlayArrowIcon fontSize="small" />}
                  onClick={() => playCreatorPlaylistAt(0)}
                >
                  Play All
                </Button>
              )}
            </Stack>

            {creatorPlaylistLoading ? (
              <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
                <Typography color="text.secondary">Loading playlist videos…</Typography>
              </Paper>
            ) : creatorPlaylistVideos.length === 0 ? (
              <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
                <Typography color="text.secondary">No playable videos found in this playlist.</Typography>
              </Paper>
            ) : (
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "1fr",
                    sm: "repeat(auto-fill, minmax(270px, 1fr))",
                    lg: "repeat(auto-fill, minmax(290px, 1fr))",
                  },
                  gap: 2,
                }}
              >
                {creatorPlaylistVideos.map((v, idx) =>
                  renderVideoCard(v, () => playCreatorPlaylistAt(idx)),
                )}
              </Box>
            )}
          </Stack>
        ) : activeAiPlaylist ? (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", flexWrap: "wrap" }}>
              <Button
                size="small"
                color="inherit"
                startIcon={<ArrowBackIcon fontSize="small" />}
                onClick={() => setActiveAiPlaylist(null)}
              >
                Back to Playlists
              </Button>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                  <AutoAwesomeOutlinedIcon fontSize="small" color="primary" />
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    {activeAiPlaylist.title}
                  </Typography>
                </Stack>
                <Typography variant="caption" color="text.secondary">
                  {activeAiPlaylist.description}
                </Typography>
              </Box>
              {activeAiPlaylist.items.length > 0 && (
                <Button
                  size="small"
                  variant="contained"
                  color="primary"
                  startIcon={<PlayArrowIcon fontSize="small" />}
                  onClick={() => playAiPlaylistAt(activeAiPlaylist, 0)}
                >
                  Play All
                </Button>
              )}
              <Button
                size="small"
                color="error"
                startIcon={<DeleteOutlinedIcon fontSize="small" />}
                onClick={() => void handleDeleteAiPlaylist(activeAiPlaylist.id)}
              >
                Delete
              </Button>
            </Stack>

            <Stack spacing={1.25}>
              {activeAiPlaylist.items.map((entry, idx) => (
                <Paper
                  key={entry.video.id}
                  variant="outlined"
                  sx={{
                    p: 1.25,
                    bgcolor: "background.card",
                    display: "flex",
                    flexDirection: { xs: "column", sm: "row" },
                    gap: 1.5,
                    alignItems: { xs: "stretch", sm: "center" },
                  }}
                >
                  <Box
                    role="button"
                    tabIndex={0}
                    onClick={() => playAiPlaylistAt(activeAiPlaylist, idx)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") playAiPlaylistAt(activeAiPlaylist, idx);
                    }}
                    sx={{
                      position: "relative",
                      width: { xs: "100%", sm: 176 },
                      aspectRatio: "16 / 9",
                      borderRadius: 2,
                      overflow: "hidden",
                      bgcolor: "action.hover",
                      flexShrink: 0,
                      cursor: "pointer",
                    }}
                  >
                    {entry.video.thumbnailUrl && (
                      <Box
                        component="img"
                        src={entry.video.thumbnailUrl}
                        alt={entry.video.title}
                        loading="lazy"
                        sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                      />
                    )}
                    <Box
                      component="span"
                      sx={{
                        position: "absolute",
                        top: 5,
                        left: 5,
                        px: 0.65,
                        py: 0.15,
                        borderRadius: 1,
                        bgcolor: "rgba(0,0,0,0.8)",
                        color: "#fff",
                        fontSize: 11,
                        fontWeight: 700,
                      }}
                    >
                      #{idx + 1}
                    </Box>
                    {entry.video.durationText && (
                      <Box
                        component="span"
                        sx={{
                          position: "absolute",
                          bottom: 5,
                          right: 5,
                          px: 0.65,
                          py: 0.15,
                          borderRadius: 1,
                          bgcolor: "rgba(0,0,0,0.82)",
                          color: "#fff",
                          fontSize: 11,
                          fontWeight: 600,
                        }}
                      >
                        {entry.video.durationText}
                      </Box>
                    )}
                  </Box>

                  <Stack spacing={0.5} sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                      {entry.video.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {[entry.video.viewCountText, entry.video.publishedText].filter(Boolean).join(" • ")}
                    </Typography>
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", color: "info.main" }}>
                      <AutoAwesomeOutlinedIcon sx={{ fontSize: 13 }} />
                      <Typography variant="caption">9router: {entry.reason}</Typography>
                    </Stack>
                  </Stack>

                  <Button
                    size="small"
                    variant="contained"
                    color="primary"
                    startIcon={<PlayArrowIcon fontSize="small" />}
                    onClick={() => playAiPlaylistAt(activeAiPlaylist, idx)}
                    sx={{ flexShrink: 0 }}
                  >
                    Play
                  </Button>
                </Paper>
              ))}
            </Stack>
          </Stack>
        ) : (
          <Stack spacing={3}>
            {/* AI Channel Playlists */}
            <Stack spacing={1.5}>
              <Box>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                  <AutoAwesomeOutlinedIcon fontSize="small" color="primary" />
                  <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
                    AI Channel Playlists
                  </Typography>
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  Let <strong>9router</strong> curate themed playlists from{" "}
                  {channel?.title ?? "this channel"}&apos;s videos.
                </Typography>
              </Box>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                <TextField
                  size="small"
                  fullWidth
                  placeholder="Optional goal (e.g. Best starting videos, deep-dive lore, short & funny)..."
                  value={aiPrompt}
                  disabled={aiGenerating}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleGenerateAiPlaylist();
                  }}
                />
                <Button
                  variant="contained"
                  color="primary"
                  disabled={aiGenerating || !channel}
                  startIcon={
                    aiGenerating ? (
                      <CircularProgress size={14} color="inherit" />
                    ) : (
                      <AutoAwesomeOutlinedIcon fontSize="small" />
                    )
                  }
                  onClick={() => void handleGenerateAiPlaylist()}
                  sx={{ flexShrink: 0 }}
                >
                  {aiGenerating ? "Curating…" : "Generate AI Playlist"}
                </Button>
              </Stack>

              {aiError && <Alert severity="error">{aiError}</Alert>}

              {aiPlaylistsLocal.length > 0 && (
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
                    gap: 2,
                  }}
                >
                  {aiPlaylistsLocal.map((pl) => (
                    <Card
                      key={pl.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setActiveAiPlaylist(pl)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") setActiveAiPlaylist(pl);
                      }}
                      sx={{
                        cursor: "pointer",
                        bgcolor: "background.card",
                        borderColor: "rgba(167, 139, 250, 0.4)",
                        transition: "transform 140ms ease",
                        "&:hover": { transform: "translateY(-2px)" },
                      }}
                    >
                      <Box sx={{ position: "relative", aspectRatio: "16 / 9", bgcolor: "action.hover" }}>
                        {pl.items[0]?.video.thumbnailUrl && (
                          <Box
                            component="img"
                            src={pl.items[0].video.thumbnailUrl}
                            alt={pl.title}
                            loading="lazy"
                            sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                          />
                        )}
                        <Chip
                          size="small"
                          icon={<AutoAwesomeOutlinedIcon sx={{ fontSize: 12, color: "#fff !important" }} />}
                          label="AI"
                          sx={{
                            position: "absolute",
                            top: 8,
                            left: 8,
                            height: 20,
                            fontSize: 10.5,
                            fontWeight: 700,
                            bgcolor: "rgba(139, 92, 246, 0.92)",
                            color: "#fff",
                          }}
                        />
                        <Chip
                          size="small"
                          icon={<PlaylistPlayIcon sx={{ fontSize: 14, color: "#fff !important" }} />}
                          label={`${pl.items.length} videos`}
                          sx={{
                            position: "absolute",
                            bottom: 8,
                            right: 8,
                            height: 22,
                            fontSize: 11,
                            bgcolor: "rgba(0,0,0,0.8)",
                            color: "#fff",
                          }}
                        />
                      </Box>
                      <Box sx={{ p: 1.5 }}>
                        <Stack direction="row" sx={{ alignItems: "flex-start", justifyContent: "space-between", gap: 0.5 }}>
                          <Typography variant="subtitle2" sx={{ fontWeight: 600 }} title={pl.title}>
                            {pl.title}
                          </Typography>
                          <IconButton
                            size="small"
                            title="Delete AI playlist"
                            aria-label={`Delete ${pl.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteAiPlaylist(pl.id);
                            }}
                            sx={{ mt: -0.5, mr: -0.5 }}
                          >
                            <DeleteOutlinedIcon sx={{ fontSize: 16 }} />
                          </IconButton>
                        </Stack>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {pl.description}
                        </Typography>
                      </Box>
                    </Card>
                  ))}
                </Box>
              )}
            </Stack>

            {/* Creator Created Playlists */}
            <Stack spacing={1.5}>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                <PlaylistPlayIcon fontSize="small" color="primary" />
                <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
                  Created Playlists ({filteredCreatorPlaylists.length})
                </Typography>
              </Stack>

              {loading && creatorPlaylists.length === 0 ? (
                <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
                  <Typography color="text.secondary">Loading creator playlists…</Typography>
                </Paper>
              ) : filteredCreatorPlaylists.length === 0 ? (
                <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
                  <Typography color="text.secondary">
                    {creatorPlaylists.length === 0
                      ? "This channel has no public playlists yet."
                      : "No playlists match your search."}
                  </Typography>
                </Paper>
              ) : (
                <>
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
                      gap: 2,
                    }}
                  >
                    {filteredCreatorPlaylists.map((pl) => (
                      <Card
                        key={pl.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => void openCreatorPlaylist(pl)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") void openCreatorPlaylist(pl);
                        }}
                        sx={{
                          cursor: "pointer",
                          bgcolor: "background.card",
                          transition: "transform 140ms ease",
                          "&:hover": { transform: "translateY(-2px)" },
                        }}
                      >
                        <Box sx={{ position: "relative", aspectRatio: "16 / 9", bgcolor: "action.hover" }}>
                          {pl.thumbnailUrl && (
                            <Box
                              component="img"
                              src={pl.thumbnailUrl}
                              alt={pl.title}
                              loading="lazy"
                              sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                            />
                          )}
                          <Chip
                            size="small"
                            icon={<PlaylistPlayIcon sx={{ fontSize: 14, color: "#fff !important" }} />}
                            label={pl.videoCountText ?? "Playlist"}
                            sx={{
                              position: "absolute",
                              bottom: 8,
                              right: 8,
                              height: 22,
                              fontSize: 11,
                              bgcolor: "rgba(0,0,0,0.8)",
                              color: "#fff",
                            }}
                          />
                        </Box>
                        <Box sx={{ p: 1.5 }}>
                          <Typography variant="subtitle2" sx={{ fontWeight: 600 }} title={pl.title}>
                            {pl.title}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {[pl.videoCountText, pl.updatedText].filter(Boolean).join(" • ") ||
                              "View full playlist"}
                          </Typography>
                        </Box>
                      </Card>
                    ))}
                  </Box>

                  <InfiniteScrollSentinel
                    hasMore={Boolean(page?.continuation)}
                    loading={loadingMore}
                    onLoadMore={onLoadMore}
                    label="Load more playlists"
                  />
                </>
              )}
            </Stack>
          </Stack>
        )
      ) : loading && videos.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
          <Typography color="text.secondary">Loading channel videos...</Typography>
        </Paper>
      ) : filtered.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
          <Typography color="text.secondary">No videos match the current filter.</Typography>
        </Paper>
      ) : (
        <>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: {
                xs: "1fr",
                sm: "repeat(auto-fill, minmax(270px, 1fr))",
                lg: "repeat(auto-fill, minmax(290px, 1fr))",
              },
              gap: { xs: 1.5, sm: 2 },
            }}
          >
            {filtered.map((v) => renderVideoCard(v))}
          </Box>

          <InfiniteScrollSentinel
            hasMore={Boolean(page?.continuation)}
            loading={loadingMore}
            onLoadMore={onLoadMore}
          />
        </>
      )}
    </Stack>
  );
}
