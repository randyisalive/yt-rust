interface VideoGridSkeletonProps {
  count?: number;
  className?: string;
}

/** Placeholder grid shown while a list loads, same geometry as real cards to avoid layout jumps. */
export function VideoGridSkeleton({ count = 12, className = "video-grid" }: VideoGridSkeletonProps) {
  return (
    <div className={className} aria-busy="true" aria-live="polite" aria-label="Loading videos">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="video-skeleton">
          <div className="skeleton-thumb" />
        </div>
      ))}
    </div>
  );
}
