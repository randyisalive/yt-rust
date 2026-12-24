import { useEffect, useState } from "react";
import { ShieldAlert, ShieldCheck, X } from "lucide-react";
import type { VideoSummary } from "../../types/app";

export type FlagAiRequest =
  | {
      kind: "video";
      video: VideoSummary;
      report: -1 | 1;
    }
  | {
      kind: "channel";
      channelId: string;
      channelTitle: string;
      flagged: boolean;
    };

interface FlagAiModalProps {
  request: FlagAiRequest | null;
  onCancel: () => void;
  onConfirm: (request: FlagAiRequest, alsoFlagChannel: boolean) => void;
}

export function FlagAiModal({ request, onCancel, onConfirm }: FlagAiModalProps) {
  const [alsoFlagChannel, setAlsoFlagChannel] = useState(false);

  useEffect(() => {
    setAlsoFlagChannel(false);
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
      if (e.key === "Enter") onConfirm(request, alsoFlagChannel);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [request, onCancel, onConfirm, alsoFlagChannel]);

  if (!request) return null;

  const isVideoFlag = request.kind === "video" && request.report === 1;
  const isVideoUnflag = request.kind === "video" && request.report === -1;
  const isChannelFlag = request.kind === "channel" && request.flagged;

  const title = isVideoFlag
    ? "Flag this video as AI-generated?"
    : isVideoUnflag
      ? "Mark this video as Not AI?"
      : isChannelFlag
        ? "Flag this entire channel as AI?"
        : "Unflag this channel?";

  const subtitle = isVideoFlag
    ? "This video will be marked as AI-generated and hidden whenever No AI filter is enabled."
    : isVideoUnflag
      ? "Your override takes highest priority so this video stays visible even if auto-detection flagged it."
      : request.kind === "channel" && request.flagged
        ? `All videos from "${request.channelTitle}" will be flagged as AI-generated and hidden when No AI is enabled.`
        : request.kind === "channel"
          ? `Videos from "${request.channelTitle}" will no longer be flagged by your channel override.`
          : "";

  const confirmLabel = isVideoFlag
    ? alsoFlagChannel
      ? "Flag Video & Channel"
      : "Flag as AI"
    : isVideoUnflag
      ? "Mark as Not AI"
      : isChannelFlag
        ? "Flag Channel as AI"
        : "Unflag Channel";

  return (
    <div className="modal-backdrop" onClick={onCancel} role="dialog" aria-modal="true">
      <div className="switch-modal-panel flag-ai-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="flag-ai-header">
            <span
              className={`flag-ai-icon-badge ${isVideoUnflag || (request.kind === "channel" && !request.flagged) ? "flag-ai-icon-safe" : "flag-ai-icon-warn"}`}
            >
              {isVideoUnflag ? <ShieldCheck size={18} /> : <ShieldAlert size={18} />}
            </span>
            <div>
              <h2>{title}</h2>
              <p className="muted-text">{subtitle}</p>
            </div>
          </div>
          <button className="icon-button" onClick={onCancel} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {request.kind === "video" && (
          <div className="flag-ai-preview">
            {request.video.thumbnailUrl && (
              <img
                src={request.video.thumbnailUrl}
                alt={request.video.title}
                className="flag-ai-thumb"
              />
            )}
            <div className="flag-ai-meta">
              <div className="switch-title">{request.video.title}</div>
              <div className="switch-channel">{request.video.channelTitle ?? "YouTube"}</div>
              {request.video.aiReasons && (
                <div className="flag-ai-reasons">
                  Detected signal: {request.video.aiReasons}
                </div>
              )}
            </div>
          </div>
        )}

        {request.kind === "channel" && (
          <div className="flag-ai-preview flag-ai-channel-box">
            <div className="switch-title">{request.channelTitle}</div>
            <div className="switch-channel mono">{request.channelId}</div>
          </div>
        )}

        {isVideoFlag && request.video.channelId && (
          <label className="switch-remember">
            <input
              type="checkbox"
              checked={alsoFlagChannel}
              onChange={(e) => setAlsoFlagChannel(e.target.checked)}
            />
            <span>
              Also flag <strong>{request.video.channelTitle ?? "this channel"}</strong> as AI
              (manageable in Settings)
            </span>
          </label>
        )}

        <div className="switch-actions">
          <button type="button" className="ghost-toolbar-btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={isVideoUnflag ? "primary-btn" : "primary-btn flag-ai-confirm-btn"}
            onClick={() => onConfirm(request, alsoFlagChannel)}
          >
            {isVideoUnflag ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
