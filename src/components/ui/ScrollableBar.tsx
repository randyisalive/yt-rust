import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface ScrollableBarProps {
  children: React.ReactNode;
  className?: string;
  ariaLabel?: string;
  variant?: "default" | "paired-right";
}

export function ScrollableBar({
  children,
  className = "",
  ariaLabel,
  variant = "default",
}: ScrollableBarProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateArrows = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateArrows();
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => updateArrows());
    ro.observe(el);
    return () => ro.disconnect();
  }, [updateArrows, children]);

  const scrollByAmount = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(220, Math.floor(el.clientWidth * 0.65));
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  };

  if (variant === "paired-right") {
    return (
      <div className={`scrollable-bar-wrap scrollable-bar-paired ${className}`} aria-label={ariaLabel}>
        <div
          ref={scrollerRef}
          className="scrollable-bar-track scrollable-bar-track-paired"
          onScroll={updateArrows}
          onWheel={(e) => {
            const el = scrollerRef.current;
            if (el && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              el.scrollBy({ left: e.deltaY, behavior: "auto" });
            }
          }}
        >
          {children}
        </div>

        {(canLeft || canRight) && (
          <div className="scrollable-bar-right-controls">
            <span className="scrollable-bar-fade-right" aria-hidden="true" />
            <div className="scrollable-bar-arrow-pair">
              <button
                type="button"
                className="scrollable-bar-arrow-inline"
                onClick={() => scrollByAmount(-1)}
                disabled={!canLeft}
                aria-label="Scroll left"
              >
                <ChevronLeft size={14} strokeWidth={2.2} />
              </button>
              <button
                type="button"
                className="scrollable-bar-arrow-inline"
                onClick={() => scrollByAmount(1)}
                disabled={!canRight}
                aria-label="Scroll right"
              >
                <ChevronRight size={14} strokeWidth={2.2} />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`scrollable-bar-wrap ${className}`} aria-label={ariaLabel}>
      {canLeft && (
        <button
          type="button"
          className="scrollable-bar-arrow scrollable-bar-arrow-left"
          onClick={() => scrollByAmount(-1)}
          aria-label="Scroll left"
        >
          <ChevronLeft size={15} />
        </button>
      )}

      <div
        ref={scrollerRef}
        className="scrollable-bar-track"
        onScroll={updateArrows}
        onWheel={(e) => {
          const el = scrollerRef.current;
          if (el && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            el.scrollBy({ left: e.deltaY, behavior: "auto" });
          }
        }}
      >
        {children}
      </div>

      {canRight && (
        <button
          type="button"
          className="scrollable-bar-arrow scrollable-bar-arrow-right"
          onClick={() => scrollByAmount(1)}
          aria-label="Scroll right"
        >
          <ChevronRight size={15} />
        </button>
      )}
    </div>
  );
}
