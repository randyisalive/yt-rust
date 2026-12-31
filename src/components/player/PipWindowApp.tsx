import { useEffect, useRef, useState } from "react";
import CloseIcon from "@mui/icons-material/Close";
import OpenInFullIcon from "@mui/icons-material/OpenInFull";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { closeNativePip, getPipState, onPipLoad, updatePipTime } from "../../lib/ipc";
import type { PipPayload } from "../../types/app";

/**
 * Lightweight standalone view rendered inside the native floating macOS
 * Picture-in-Picture `WebviewWindow` (`label: "pip"`).
 */
export function PipWindowApp() {
  const [pip, setPip] = useState<PipPayload | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const timeRef = useRef<number>(0);

  useEffect(() => {
    document.documentElement.classList.add("pip-window-root");
    document.body.classList.add("pip-window-root");
    return () => {
      document.documentElement.classList.remove("pip-window-root");
      document.body.classList.remove("pip-window-root");
    };
  }, []);

  useEffect(() => {
    let active = true;
    void getPipState().then((state) => {
      if (active && state) {
        setPip(state);
        timeRef.current = state.startSeconds;
      }
    });

    let unlisten: (() => void) | undefined;
    void onPipLoad((next) => {
      setPip(next);
      timeRef.current = next.startSeconds;
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  // Track playback time from the embedded YouTube iframe and mirror it to Rust
  // so closing or returning from PiP resumes seamlessly in the main window.
  useEffect(() => {
    if (!pip) return;
    const sendListen = () => {
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "listening", id: "ytp", channel: "widget" }),
        "*",
      );
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "command", func: "addEventListener", args: ["onStateChange"] }),
        "*",
      );
    };

    const onMessage = (e: MessageEvent) => {
      if (typeof e.data !== "string") return;
      try {
        const data = JSON.parse(e.data) as {
          event?: string;
          info?: { currentTime?: number };
        };
        if (data.event === "infoDelivery" && typeof data.info?.currentTime === "number") {
          timeRef.current = data.info.currentTime;
        }
      } catch {
        // ignore non-JSON messages
      }
    };

    window.addEventListener("message", onMessage);
    const pingTimer = window.setInterval(sendListen, 1500);
    const syncTimer = window.setInterval(() => {
      if (timeRef.current > 0) {
        void updatePipTime(timeRef.current);
      }
    }, 2000);

    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(pingTimer);
      window.clearInterval(syncTimer);
    };
  }, [pip?.videoId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void closeNativePip(true, timeRef.current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleReturn = () => {
    void closeNativePip(true, timeRef.current);
  };

  const handleClose = () => {
    void closeNativePip(false, timeRef.current);
  };

  return (
    <Box
      sx={{
        position: "relative",
        width: "100vw",
        height: "100vh",
        borderRadius: 3,
        overflow: "hidden",
        bgcolor: "#000",
        border: "1px solid rgba(255, 255, 255, 0.16)",
        "&:hover .pip-chrome": { opacity: 1 },
      }}
    >
      <Stack
        direction="row"
        className="pip-chrome"
        data-tauri-drag-region
        onDoubleClick={handleReturn}
        sx={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 10,
          alignItems: "center",
          justifyContent: "space-between",
          px: 1.25,
          py: 0.75,
          background: "linear-gradient(to bottom, rgba(0,0,0,0.78), rgba(0,0,0,0))",
          opacity: 0,
          transition: "opacity 160ms ease",
        }}
      >
        <Typography
          variant="caption"
          noWrap
          data-tauri-drag-region
          title={pip?.title ?? ""}
          sx={{ color: "#fff", fontWeight: 600, maxWidth: "75%" }}
        >
          {pip?.title ?? "Picture-in-Picture"}
        </Typography>
        <Stack direction="row" spacing={0.5}>
          <Tooltip title="Return to yt-rust (Esc)">
            <IconButton
              size="small"
              onClick={handleReturn}
              aria-label="Return to main window"
              sx={{ color: "#fff", bgcolor: "rgba(0,0,0,0.45)", "&:hover": { bgcolor: "rgba(0,0,0,0.72)" } }}
            >
              <OpenInFullIcon sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title="Close Picture-in-Picture">
            <IconButton
              size="small"
              onClick={handleClose}
              aria-label="Close Picture-in-Picture"
              sx={{ color: "#fff", bgcolor: "rgba(0,0,0,0.45)", "&:hover": { bgcolor: "primary.main" } }}
            >
              <CloseIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      {pip ? (
        <Box
          component="iframe"
          key={pip.embedUrl}
          ref={iframeRef}
          src={pip.embedUrl}
          title={pip.title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          sx={{ width: "100%", height: "100%", border: 0, display: "block", bgcolor: "#000" }}
        />
      ) : (
        <Box
          sx={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "rgba(255,255,255,0.72)",
            fontSize: 13,
          }}
        >
          Starting Picture-in-Picture…
        </Box>
      )}
    </Box>
  );
}
