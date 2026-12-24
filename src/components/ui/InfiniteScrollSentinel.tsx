import { useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";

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
      { rootMargin: "460px 0px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, onLoadMore]);

  if (!hasMore && !loading) return null;

  return (
    <div ref={sentinelRef} className="infinite-sentinel">
      {loading ? (
        <div className="infinite-loading">
          <Loader2 size={16} className="spin" />
          <span>Loading more...</span>
        </div>
      ) : (
        <button type="button" className="chip-button load-more-btn" onClick={onLoadMore}>
          {label}
        </button>
      )}
    </div>
  );
}
