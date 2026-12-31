import { useMemo, useState } from "react";
import RefreshIcon from "@mui/icons-material/Refresh";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { HistoryGroup, VideoSummary } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";

interface HistoryViewProps {
  groups: HistoryGroup[];
  loading: boolean;
  onRefresh: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onRemoveItem: (video: VideoSummary) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  onMuteTopic: (video: VideoSummary) => void;
  cachedVideoIds?: Set<string>;
  downloadingVideoIds?: Set<string>;
  onCacheVideo?: (video: VideoSummary) => void;
  onDeleteCachedVideo?: (videoId: string) => void;
  hoverPreviewEnabled: boolean;
}

export function HistoryView({
  groups,
  loading,
  onRefresh,
  onSelectVideo,
  onOpenChannel,
  onRemoveItem,
  onReportAi,
  onMuteTopic,
  cachedVideoIds,
  downloadingVideoIds,
  onCacheVideo,
  onDeleteCachedVideo,
  hoverPreviewEnabled,
}: HistoryViewProps) {
  const [search, setSearch] = useState("");

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        videos: g.videos.filter(
          (v) =>
            v.title.toLowerCase().includes(q) ||
            (v.channelTitle ?? "").toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.videos.length > 0);
  }, [groups, search]);

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 1200, mx: "auto", width: "100%" }}>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5 }}
      >
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
          Watch History
        </Typography>

        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <TextField
            size="small"
            placeholder="Search watch history..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ width: { xs: 180, sm: 240 }, "& .MuiInputBase-root": { height: 34, fontSize: 13 } }}
          />
          <Button
            size="small"
            variant="contained"
            color="primary"
            onClick={onRefresh}
            disabled={loading}
            startIcon={
              loading ? <CircularProgress size={14} color="inherit" /> : <RefreshIcon fontSize="small" />
            }
          >
            Refresh
          </Button>
        </Stack>
      </Stack>

      {filteredGroups.length === 0 ? (
        <Paper
          variant="outlined"
          sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}
        >
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.75 }}>
            {loading ? "Loading watch history..." : "No watch history found"}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Videos you watch in yt-rust or on YouTube sync here automatically.
          </Typography>
        </Paper>
      ) : (
        filteredGroups.map((group) => (
          <Stack key={group.label} component="section" spacing={1.25}>
            <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>
              {group.label}
            </Typography>
            <Stack spacing={1}>
              {group.videos.map((video) => (
                <VideoCard
                  key={`${group.label}-${video.id}`}
                  video={video}
                  layout="list"
                  onSelect={onSelectVideo}
                  onOpenChannel={onOpenChannel}
                  onRemove={onRemoveItem}
                  onReportAi={onReportAi}
                  onMuteTopic={onMuteTopic}
                  isCached={cachedVideoIds?.has(video.id)}
                  isDownloading={downloadingVideoIds?.has(video.id)}
                  onCacheVideo={onCacheVideo}
                  onDeleteCachedVideo={onDeleteCachedVideo}
                  hoverPreviewEnabled={hoverPreviewEnabled}
                />
              ))}
            </Stack>
          </Stack>
        ))
      )}
    </Stack>
  );
}
