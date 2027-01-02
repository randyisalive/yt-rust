import { useEffect, useRef } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

interface InfiniteScrollSentinelProps {
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  label?: string;
}

export function InfiniteScrollSentinel({
  hasMore,
  loading,
  onLoadMore,
  label = "Load more videos",
}: InfiniteScrollSentinelProps) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMore();
        }
      },
      { root: node.closest(".main-scroll") ?? null, rootMargin: "460px 0px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, onLoadMore]);

  if (!hasMore && !loading) return null;

  return (
    <Box
      ref={sentinelRef}
      sx={{
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        py: 3,
      }}
    >
      {loading ? (
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", color: "text.secondary" }}>
          <CircularProgress size={16} color="primary" />
          <Typography variant="body2" color="text.secondary">
            Loading more...
          </Typography>
        </Stack>
      ) : (
        <Button variant="outlined" size="small" onClick={onLoadMore} sx={{ borderRadius: 99 }}>
          {label}
        </Button>
      )}
    </Box>
  );
}
