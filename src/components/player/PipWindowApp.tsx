import { useEffect, useRef, useState } from "react";
import { Maximize2, X } from "lucide-react";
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
    <div className="pip-window-shell">
      <div
        className="pip-window-chrome"
        data-tauri-drag-region
        onDoubleClick={handleReturn}
      >
        <span className="pip-window-title" data-tauri-drag-region title={pip?.title ?? ""}>
          {pip?.title ?? "Picture-in-Picture"}
        </span>
        <div className="pip-window-actions">
          <button
            type="button"
            className="pip-window-btn"
            onClick={handleReturn}
            title="Return to yt-rust (Esc)"
            aria-label="Return to main window"
          >
            <Maximize2 size={13} />
          </button>
          <button
            type="button"
            className="pip-window-btn pip-window-btn-close"
            onClick={handleClose}
            title="Close Picture-in-Picture"
            aria-label="Close Picture-in-Picture"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {pip ? (
        <iframe
          key={pip.embedUrl}
          ref={iframeRef}
          className="pip-window-iframe"
          src={pip.embedUrl}
          title={pip.title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <div className="pip-window-loading">Starting Picture-in-Picture…</div>
      )}
    </div>
  );
}
