import { useEffect, useState } from "react";
import { ArrowRight, Play, X } from "lucide-react";
import type { VideoSummary } from "../../types/app";

interface SwitchVideoModalProps {
  currentVideo: VideoSummary | null;
  nextVideo: VideoSummary | null;
  onCancel: () => void;
  onConfirm: (dontAskAgain: boolean) => void;
}

export function SwitchVideoModal({
  currentVideo,
  nextVideo,
  onCancel,
  onConfirm,
}: SwitchVideoModalProps) {
  const [dontAskAgain, setDontAskAgain] = useState(false);

  useEffect(() => {
    setDontAskAgain(false);
  }, [nextVideo?.id]);

  useEffect(() => {
    if (!currentVideo || !nextVideo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
      if (e.key === "Enter") onConfirm(dontAskAgain);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentVideo, nextVideo, onCancel, onConfirm, dontAskAgain]);

  if (!currentVideo || !nextVideo) return null;

  return (
    <div className="modal-backdrop" onClick={onCancel} role="dialog" aria-modal="true">
      <div className="switch-modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Switch to a new video?</h2>
            <p className="muted-text">
              Playing this video will replace what you&apos;re currently watching.
            </p>
          </div>
          <button className="icon-button" onClick={onCancel} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="switch-compare">
          <div className="switch-card">
            <span className="switch-label">Currently playing</span>
            {currentVideo.thumbnailUrl && (
              <img src={currentVideo.thumbnailUrl} alt={currentVideo.title} className="switch-thumb" />
            )}
            <div className="switch-title">{currentVideo.title}</div>
            <div className="switch-channel">{currentVideo.channelTitle ?? "YouTube"}</div>
          </div>

          <ArrowRight size={20} className="switch-arrow" />

          <div className="switch-card switch-card-next">
            <span className="switch-label switch-label-accent">Selected video</span>
            {nextVideo.thumbnailUrl && (
              <img src={nextVideo.thumbnailUrl} alt={nextVideo.title} className="switch-thumb" />
            )}
            <div className="switch-title">{nextVideo.title}</div>
            <div className="switch-channel">{nextVideo.channelTitle ?? "YouTube"}</div>
          </div>
        </div>

        <label className="switch-remember">
          <input
            type="checkbox"
            checked={dontAskAgain}
            onChange={(e) => setDontAskAgain(e.target.checked)}
          />
          <span>Don&apos;t ask again (can be changed in Settings)</span>
        </label>

        <div className="switch-actions">
          <button type="button" className="ghost-toolbar-btn" onClick={onCancel}>
            Keep Watching
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={() => onConfirm(dontAskAgain)}
          >
            <Play size={14} fill="currentColor" strokeWidth={0} />
            <span>Play New Video</span>
          </button>
        </div>
      </div>
    </div>
  );
}
