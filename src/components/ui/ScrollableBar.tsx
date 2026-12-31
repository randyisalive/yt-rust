import { useCallback, useEffect, useRef, useState } from "react";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";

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
    <Box
      className={className}
      aria-label={ariaLabel}
      sx={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        minWidth: 0,
        maxWidth: "100%",
      }}
    >
      {canLeft && (
        <IconButton
          size="small"
          onClick={() => scrollByAmount(-1)}
          aria-label="Scroll left"
          sx={{
            position: "absolute",
            left: 2,
            zIndex: 2,
            bgcolor: "background.paper",
            border: 1,
            borderColor: "divider",
            boxShadow: 2,
            width: 28,
            height: 28,
            "&:hover": { bgcolor: "action.hover" },
          }}
        >
          <ChevronLeftIcon fontSize="small" />
        </IconButton>
      )}

      <Box
        ref={scrollerRef}
        onScroll={updateArrows}
        onWheel={(e) => {
          const el = scrollerRef.current;
          if (el && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            el.scrollBy({ left: e.deltaY, behavior: "auto" });
          }
        }}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          overflowX: "auto",
          scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
          minWidth: 0,
          width: "100%",
          px: 0.5,
          py: 0.5,
        }}
      >
        {children}
      </Box>

      {canRight && (
        <IconButton
          size="small"
          onClick={() => scrollByAmount(1)}
          aria-label="Scroll right"
          sx={{
            position: "absolute",
            right: 2,
            zIndex: 2,
            bgcolor: "background.paper",
            border: 1,
            borderColor: "divider",
            boxShadow: 2,
            width: 28,
            height: 28,
            "&:hover": { bgcolor: "action.hover" },
          }}
        >
          <ChevronRightIcon fontSize="small" />
        </IconButton>
      )}
    </Box>
  );
}
