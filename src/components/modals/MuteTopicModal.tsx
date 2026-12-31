import { useEffect, useMemo, useState } from "react";
import AddIcon from "@mui/icons-material/Add";
import BlockIcon from "@mui/icons-material/Block";
import CloseIcon from "@mui/icons-material/Close";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { extractTopicSuggestions } from "../../lib/topicFilter";
import type { VideoSummary } from "../../types/app";

interface MuteTopicModalProps {
  video: VideoSummary | null;
  onCancel: () => void;
  onConfirm: (topics: string[], sourceVideoId: string) => void;
}

export function MuteTopicModal({ video, onCancel, onConfirm }: MuteTopicModalProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [customTopic, setCustomTopic] = useState("");

  const suggestions = useMemo(() => (video ? extractTopicSuggestions(video) : []), [video]);

  useEffect(() => {
    setSelected([]);
    setCustomTopic("");
  }, [video?.id]);

  const toggleTopic = (topic: string) => {
    setSelected((prev) =>
      prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic],
    );
  };

  const submit = () => {
    if (!video) return;
    const all = [...selected];
    const extra = customTopic.trim();
    if (extra) all.push(extra);
    if (all.length === 0) return;
    onConfirm(all, video.id);
  };

  const totalSelected = selected.length + (customTopic.trim() ? 1 : 0);

  return (
    <Dialog open={Boolean(video)} onClose={onCancel} fullWidth maxWidth="xs">
      {video && (
        <>
          <DialogTitle sx={{ pr: 6 }}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: "flex-start" }}>
              <Box
                sx={{
                  width: 36,
                  height: 36,
                  borderRadius: 2,
                  bgcolor: "action.hover",
                  color: "primary.main",
                  display: "grid",
                  placeItems: "center",
                  flexShrink: 0,
                }}
              >
                <BlockIcon fontSize="small" />
              </Box>
              <Box>
                <Typography variant="subtitle1" component="span" sx={{ fontWeight: 700, display: "block" }}>
                  Don&apos;t recommend this topic
                </Typography>
                <Typography variant="caption" color="text.secondary" component="span">
                  Pick one or more topics from this video to hide across Home, Subscriptions,
                  Search, and Recommendations.
                </Typography>
              </Box>
            </Stack>
            <IconButton
              onClick={onCancel}
              aria-label="Close"
              size="small"
              sx={{ position: "absolute", right: 12, top: 12 }}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </DialogTitle>

          <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <Paper
              variant="outlined"
              sx={{ p: 1.25, display: "flex", gap: 1.5, bgcolor: "background.default" }}
            >
              {video.thumbnailUrl && (
                <Box
                  component="img"
                  src={video.thumbnailUrl}
                  alt={video.title}
                  sx={{ width: 108, height: 61, objectFit: "cover", borderRadius: 1.5, flexShrink: 0 }}
                />
              )}
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {video.title}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {video.channelTitle ?? "YouTube"}
                </Typography>
              </Box>
            </Paper>

            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1, fontWeight: 600 }}>
                Suggested topics
              </Typography>
              <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.75 }}>
                {suggestions.map((topic) => {
                  const isActive = selected.includes(topic);
                  return (
                    <Chip
                      key={topic}
                      label={topic}
                      size="small"
                      icon={<BlockIcon sx={{ fontSize: 13 }} />}
                      color={isActive ? "primary" : "default"}
                      variant={isActive ? "filled" : "outlined"}
                      onClick={() => toggleTopic(topic)}
                    />
                  );
                })}
              </Stack>
            </Box>

            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1, fontWeight: 600 }}>
                Or enter a custom topic keyword / phrase
              </Typography>
              <Stack direction="row" spacing={1}>
                <TextField
                  id="custom-topic-input"
                  size="small"
                  fullWidth
                  placeholder="e.g. drama, politics, prank..."
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
                {customTopic.trim() && (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<AddIcon fontSize="small" />}
                    onClick={() => {
                      const t = customTopic.trim();
                      if (t && !selected.includes(t)) setSelected((prev) => [...prev, t]);
                      setCustomTopic("");
                    }}
                    sx={{ flexShrink: 0 }}
                  >
                    Add
                  </Button>
                )}
              </Stack>
            </Box>
          </DialogContent>

          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button color="inherit" onClick={onCancel}>
              Cancel
            </Button>
            <Button
              variant="contained"
              color="primary"
              disabled={totalSelected === 0}
              startIcon={<BlockIcon fontSize="small" />}
              onClick={submit}
            >
              {totalSelected > 1 ? `Mute ${totalSelected} Topics` : "Don't Recommend"}
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
