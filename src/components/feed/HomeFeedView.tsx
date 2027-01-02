import { useMemo, useState } from "react";
import AutoAwesomeOutlinedIcon from "@mui/icons-material/AutoAwesomeOutlined";
import BlockIcon from "@mui/icons-material/Block";
import BoltIcon from "@mui/icons-material/Bolt";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import ExploreOutlinedIcon from "@mui/icons-material/ExploreOutlined";
import FilterListIcon from "@mui/icons-material/FilterList";
import GroupOutlinedIcon from "@mui/icons-material/GroupOutlined";
import RefreshIcon from "@mui/icons-material/Refresh";
import SubscriptionsOutlinedIcon from "@mui/icons-material/SubscriptionsOutlined";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import { filterOutAiVideos } from "../../lib/aiFilter";
import { filterOutMutedTopics } from "../../lib/topicFilter";
import type {
  Channel,
  FeedResponse,
  HomeFeedMode,
  VideoSummary,
  WatchedFilter,
} from "../../types/app";
import { InfiniteScrollSentinel } from "../ui/InfiniteScrollSentinel";
import { ScrollableBar } from "../ui/ScrollableBar";
import { VideoCard } from "./VideoCard";

interface HomeFeedViewProps {
  mode: HomeFeedMode;
  onChangeMode: (mode: HomeFeedMode) => void;
  homeFeed: FeedResponse | null;
  subsFeed: FeedResponse | null;
  selectedChannelsVideos: VideoSummary[];
  selectedChannelsLoading: boolean;
  channels: Channel[];
  selectedChannelIds: string[];
  onToggleChannelSelect: (channelId: string) => void;
  onClearSelectedChannels: () => void;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  isAuthenticated: boolean;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  hideShortsDefault: boolean;
  hoverPreviewEnabled: boolean;
  statsForNerds: boolean;
  developerMode: boolean;
  onToggleHideAi: () => void;
  mutedTopics: string[];
  onMuteTopic: (video: VideoSummary) => void;
  onNotInterested?: (video: VideoSummary) => void;
  onBlockChannel?: (channelId: string, channelTitle: string) => void;
  onAddWatchLater?: (video: VideoSummary) => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  onSignIn: () => void;
  onOpenSystem: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onToggleWatched: (video: VideoSummary, watched: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  wantToWatchIds: Set<string>;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  cachedVideoIds?: Set<string>;
  downloadingVideoIds?: Set<string>;
  onCacheVideo?: (video: VideoSummary) => void;
  onDeleteCachedVideo?: (videoId: string) => void;
}

const SOURCE_LABELS: Record<string, string> = {
  memory: "L1 moka",
  sqlite: "SQLite WAL",
  network: "Live InnerTube",
  empty: "No cache",
};

export function HomeFeedView({
  mode,
  onChangeMode,
  homeFeed,
  subsFeed,
  selectedChannelsVideos,
  selectedChannelsLoading,
  channels,
  selectedChannelIds,
  onToggleChannelSelect,
  onClearSelectedChannels,
  loading,
  loadingMore,
  error,
  isAuthenticated,
  hideAiVideos,
  strictAiKeywords,
  hideShortsDefault,
  hoverPreviewEnabled,
  statsForNerds,
  developerMode,
  onToggleHideAi,
  mutedTopics,
  onMuteTopic,
  onNotInterested,
  onBlockChannel,
  onAddWatchLater,
  onRefresh,
  onLoadMore,
  onSignIn,
  onOpenSystem,
  onSelectVideo,
  onOpenChannel,
  onToggleWatched,
  onReportAi,
  wantToWatchIds,
  onToggleWantToWatch,
  cachedVideoIds,
  downloadingVideoIds,
  onCacheVideo,
  onDeleteCachedVideo,
}: HomeFeedViewProps) {
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [hideShorts, setHideShorts] = useState(hideShortsDefault);
  const [liveOnly, setLiveOnly] = useState(false);
  const [channelQuery, setChannelQuery] = useState("");
  const [activeTopicChip, setActiveTopicChip] = useState<string>("all");

  const activeFeed = mode === "for_you" ? homeFeed : mode === "subscriptions" ? subsFeed : null;
  const topicChips = mode === "for_you" ? (homeFeed?.topicChips ?? []) : [];

  const effectiveTopicChip = useMemo(() => {
    if (activeTopicChip === "all" || topicChips.length === 0) return "all";
    return topicChips.some((c) => c.id === activeTopicChip) ? activeTopicChip : "all";
  }, [activeTopicChip, topicChips]);

  const subscribedIdSet = useMemo(() => new Set(channels.map((c) => c.id)), [channels]);

  const visiblePickerChannels = useMemo(() => {
    const selectedSet = new Set(selectedChannelIds);
    const q = channelQuery.trim().toLowerCase();
    const matched = q
      ? channels.filter((c) => c.title.toLowerCase().includes(q))
      : channels;

    const pinned = matched.filter((c) => selectedSet.has(c.id));
    const rest = matched.filter((c) => !selectedSet.has(c.id));
    return [...pinned, ...rest].slice(0, 140);
  }, [channels, selectedChannelIds, channelQuery]);

  const rawVideos = useMemo<VideoSummary[]>(() => {
    if (mode === "for_you") return homeFeed?.videos ?? [];
    if (mode === "subscriptions") return subsFeed?.videos ?? [];
    return selectedChannelsVideos;
  }, [mode, homeFeed?.videos, subsFeed?.videos, selectedChannelsVideos]);

  const { visible: filteredVideos, hiddenCount: aiHiddenCount } = useMemo(() => {
    const slugify = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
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
      if (mode === "for_you" && effectiveTopicChip !== "all") {
        if (effectiveTopicChip === "new_to_you") {
          if (v.channelId && subscribedIdSet.has(v.channelId)) return false;
        } else if (effectiveTopicChip.startsWith("cluster:")) {
          const target = effectiveTopicChip.slice("cluster:".length);
          const vSlug = v.topicCluster ? slugify(v.topicCluster) : "";
          if (vSlug !== target) return false;
        }
      }
      return true;
    });
    const afterAi = filterOutAiVideos(base, hideAiVideos, strictAiKeywords);
    const afterTopics = filterOutMutedTopics(afterAi.visible, mutedTopics);
    return { visible: afterTopics.visible, hiddenCount: afterAi.hiddenCount };
  }, [
    rawVideos,
    hideShorts,
    liveOnly,
    watchedFilter,
    hideAiVideos,
    strictAiKeywords,
    mutedTopics,
    mode,
    effectiveTopicChip,
    subscribedIdSet,
  ]);

  const isBusy = mode === "selected_channels" ? selectedChannelsLoading : loading;
  const hasMore =
    mode === "for_you"
      ? Boolean(homeFeed?.continuation)
      : mode === "subscriptions"
        ? Boolean(subsFeed?.continuation)
        : false;

  return (
    <Stack spacing={2} sx={{ maxWidth: 1680, mx: "auto", width: "100%" }}>
      {/* Header toolbar */}
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5 }}
      >
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
            Home
          </Typography>
          {statsForNerds && activeFeed && (
            <Chip
              size="small"
              icon={<BoltIcon sx={{ fontSize: 13 }} />}
              label={`${SOURCE_LABELS[activeFeed.source] ?? activeFeed.source} · ${activeFeed.latencyMs.toFixed(1)} ms${activeFeed.isStale ? " (updating...)" : ""}`}
              title="Feed source and Rust read latency (Stats for nerds)"
              variant="outlined"
              color={activeFeed.source === "memory" ? "success" : "default"}
              sx={{ height: 24, fontSize: 11.5 }}
            />
          )}
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          {developerMode && (
            <Button
              size="small"
              color="inherit"
              onClick={onOpenSystem}
              sx={{ display: { xs: "none", sm: "inline-flex" } }}
            >
              Roadmap &amp; Stats
            </Button>
          )}
          <Button
            size="small"
            variant="contained"
            color="primary"
            onClick={onRefresh}
            disabled={isBusy}
            startIcon={
              isBusy ? <CircularProgress size={14} color="inherit" /> : <RefreshIcon fontSize="small" />
            }
          >
            {isBusy ? "Refreshing..." : "Refresh"}
          </Button>
        </Stack>
      </Stack>

      {/* Mode & quick-filter bar */}
      <ScrollableBar ariaLabel="Homepage feed modes and filters">
        <ToggleButtonGroup
          exclusive
          size="small"
          value={mode}
          onChange={(_, next) => {
            if (next) onChangeMode(next as HomeFeedMode);
          }}
          aria-label="Home feed mode"
          sx={{
            flexShrink: 0,
            "& .MuiToggleButton-root": {
              px: 1.5,
              py: 0.45,
              gap: 0.6,
              fontSize: 12.5,
              fontWeight: 600,
              textTransform: "none",
              borderRadius: 99,
            },
          }}
        >
          <ToggleButton value="for_you">
            <ExploreOutlinedIcon sx={{ fontSize: 16 }} />
            <span>For You</span>
          </ToggleButton>
          <ToggleButton value="subscriptions">
            <SubscriptionsOutlinedIcon sx={{ fontSize: 16 }} />
            <span>Subscriptions</span>
          </ToggleButton>
          <ToggleButton value="selected_channels">
            <GroupOutlinedIcon sx={{ fontSize: 16 }} />
            <span>
              Selected{selectedChannelIds.length > 0 ? ` (${selectedChannelIds.length})` : ""}
            </span>
          </ToggleButton>
        </ToggleButtonGroup>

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
          label="Hide Shorts"
          size="small"
          color={hideShorts ? "primary" : "default"}
          variant={hideShorts ? "filled" : "outlined"}
          onClick={() => setHideShorts((v) => !v)}
          sx={{ flexShrink: 0 }}
        />

        <Chip
          label="Live"
          size="small"
          color={liveOnly ? "primary" : "default"}
          variant={liveOnly ? "filled" : "outlined"}
          onClick={() => setLiveOnly((v) => !v)}
          sx={{ flexShrink: 0 }}
        />

        <Chip
          size="small"
          icon={<BlockIcon sx={{ fontSize: 14 }} />}
          label={hideAiVideos ? (aiHiddenCount > 0 ? `No AI (${aiHiddenCount})` : "No AI") : "Show AI"}
          color={hideAiVideos ? "warning" : "default"}
          variant={hideAiVideos ? "filled" : "outlined"}
          onClick={onToggleHideAi}
          title="Hide videos flagged as AI-generated / altered or synthetic content"
          sx={{ flexShrink: 0 }}
        />
      </ScrollableBar>

      {/* Dynamic YouTube-style topic chips (For You mode) */}
      {mode === "for_you" && topicChips.length > 1 && (
        <ScrollableBar ariaLabel="Personalized topic clusters">
          {topicChips.map((chip) => (
            <Chip
              key={chip.id}
              label={chip.id === "all" ? chip.label : `${chip.label} (${chip.count})`}
              size="small"
              color={effectiveTopicChip === chip.id ? "primary" : "default"}
              variant={effectiveTopicChip === chip.id ? "filled" : "outlined"}
              onClick={() => setActiveTopicChip(chip.id)}
              sx={{ flexShrink: 0, fontWeight: effectiveTopicChip === chip.id ? 600 : 500 }}
            />
          ))}
        </ScrollableBar>
      )}

      {/* Selected Subscriptions channel picker */}
      {mode === "selected_channels" && isAuthenticated && (
        <Paper variant="outlined" sx={{ p: 1.5, bgcolor: "background.card", display: "flex", flexDirection: "column", gap: 1.25 }}>
          <Stack
            direction="row"
            sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}
          >
            <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
              <FilterListIcon sx={{ fontSize: 16, color: "text.secondary" }} />
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                Select subscribed channels ({selectedChannelIds.length} selected)
              </Typography>
            </Stack>

            <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
              <TextField
                size="small"
                placeholder={`Search ${channels.length || ""} channels...`}
                value={channelQuery}
                onChange={(e) => setChannelQuery(e.target.value)}
                sx={{ width: { xs: 170, sm: 220 }, "& .MuiInputBase-root": { height: 32, fontSize: 12.5 } }}
              />
              {selectedChannelIds.length > 0 && (
                <Button
                  size="small"
                  color="inherit"
                  startIcon={<CloseIcon sx={{ fontSize: 14 }} />}
                  onClick={onClearSelectedChannels}
                >
                  Clear
                </Button>
              )}
            </Stack>
          </Stack>

          {channels.length > 0 ? (
            <ScrollableBar ariaLabel="Select subscribed channels">
              {visiblePickerChannels.map((ch) => {
                const isSelected = selectedChannelIds.includes(ch.id);
                return (
                  <Chip
                    key={ch.id}
                    size="small"
                    avatar={
                      <Avatar src={ch.avatarUrl ?? undefined} alt={ch.title}>
                        {ch.title.slice(0, 1).toUpperCase()}
                      </Avatar>
                    }
                    label={ch.title}
                    deleteIcon={isSelected ? <CheckIcon /> : undefined}
                    onDelete={isSelected ? () => onToggleChannelSelect(ch.id) : undefined}
                    onClick={() => onToggleChannelSelect(ch.id)}
                    color={isSelected ? "primary" : "default"}
                    variant={isSelected ? "filled" : "outlined"}
                    title={ch.title}
                    sx={{ flexShrink: 0, maxWidth: 220 }}
                  />
                );
              })}
            </ScrollableBar>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Loading your subscribed channels...
            </Typography>
          )}
        </Paper>
      )}

      {error && <Alert severity="error">{error}</Alert>}

      {!isAuthenticated && rawVideos.length === 0 && !isBusy && (
        <Paper
          variant="outlined"
          sx={{
            p: 4,
            textAlign: "center",
            bgcolor: "background.card",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 1.5,
          }}
        >
          <AutoAwesomeOutlinedIcon sx={{ fontSize: 28, color: "primary.main" }} />
          <Typography variant="h6" sx={{ fontWeight: 700 }}>
            Sign in to load your personalized YouTube feeds
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 480 }}>
            Switch freely between For You recommendations, chronological Subscriptions, or your
            own hand-picked Selected Subscriptions feed.
          </Typography>
          <Stack direction="row" spacing={1} sx={{ mt: 0.5 }}>
            <Button variant="contained" color="primary" onClick={onSignIn}>
              Create Local Account
            </Button>
            {developerMode && (
              <Button variant="outlined" color="inherit" onClick={onOpenSystem}>
                View Roadmap &amp; Diagnostics
              </Button>
            )}
          </Stack>
        </Paper>
      )}

      {isAuthenticated &&
        mode === "selected_channels" &&
        selectedChannelIds.length === 0 &&
        !isBusy && (
          <Paper
            variant="outlined"
            sx={{
              p: 4,
              textAlign: "center",
              bgcolor: "background.card",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 1,
            }}
          >
            <GroupOutlinedIcon sx={{ fontSize: 28, color: "text.secondary" }} />
            <Typography variant="h6" sx={{ fontWeight: 700 }}>
              Pick your favorite channels above
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 460 }}>
              Tap one or more subscribed channels in the scrollable bar above to curate a
              distraction-free homepage of only their uploads.
            </Typography>
          </Paper>
        )}

      {/* Loading skeletons */}
      {isBusy && rawVideos.length === 0 && (
        <Box
          aria-busy="true"
          sx={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
            gap: 2,
          }}
        >
          {Array.from({ length: 8 }).map((_, idx) => (
            <Box key={idx}>
              <Skeleton variant="rounded" sx={{ width: "100%", aspectRatio: "16 / 9", borderRadius: 2.5 }} />
              <Stack direction="row" spacing={1.25} sx={{ pt: 1.25 }}>
                <Skeleton variant="circular" width={34} height={34} />
                <Box sx={{ flex: 1 }}>
                  <Skeleton variant="text" width="90%" height={20} />
                  <Skeleton variant="text" width="55%" height={16} />
                </Box>
              </Stack>
            </Box>
          ))}
        </Box>
      )}

      {rawVideos.length > 0 && filteredVideos.length === 0 && !isBusy && (
        <Paper
          variant="outlined"
          sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}
        >
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 1.5 }}>
            No videos match the active filter
          </Typography>
          <Button variant="outlined" color="inherit" onClick={() => setWatchedFilter("all")}>
            Reset filters
          </Button>
        </Paper>
      )}

      {filteredVideos.length > 0 && (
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
            {filteredVideos.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                onSelect={onSelectVideo}
                onOpenChannel={onOpenChannel}
                onToggleWatched={onToggleWatched}
                onReportAi={onReportAi}
                onMuteTopic={onMuteTopic}
                onNotInterested={onNotInterested}
                onBlockChannel={onBlockChannel}
                onAddWatchLater={onAddWatchLater}
                showRecommendationReason={statsForNerds}
                isWantToWatch={wantToWatchIds.has(video.id)}
                onToggleWantToWatch={onToggleWantToWatch}
                isCached={cachedVideoIds?.has(video.id)}
                isDownloading={downloadingVideoIds?.has(video.id)}
                onCacheVideo={onCacheVideo}
                onDeleteCachedVideo={onDeleteCachedVideo}
                hoverPreviewEnabled={hoverPreviewEnabled}
              />
            ))}
          </Box>

          <InfiniteScrollSentinel
            hasMore={hasMore}
            loading={loadingMore}
            onLoadMore={onLoadMore}
          />
        </>
      )}
    </Stack>
  );
}
