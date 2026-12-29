import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface ScrollableBarProps {
  children: React.ReactNode;
  className?: string;
  ariaLabel?: string;
}

export function ScrollableBar({ children, className = "", ariaLabel }: ScrollableBarProps) {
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
    const el = scrollerRef.current;
    if (!el) return;
    const schedule = () => window.requestAnimationFrame(updateArrows);
    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    el.addEventListener("transitionend", schedule);
    return () => {
      ro.disconnect();
      el.removeEventListener("transitionend", schedule);
    };
  }, [updateArrows, children]);

  const scrollByAmount = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(180, Math.floor(el.clientWidth * 0.65));
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  };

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
