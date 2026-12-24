import { useEffect, useMemo, useState } from "react";
import { Ban, Plus, X } from "lucide-react";
import { extractTopicSuggestions } from "../../lib/topicFilter";
import type { VideoSummary } from "../../types/app";

interface MuteTopicModalProps {
  video: VideoSummary | null;
  onCancel: () => void;
  onConfirm: (topics: string[], sourceVideoId: string) => void;
}

export function MuteTopicModal({ video, onCancel, onConfirm }: MuteTopicModalProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [customTopic, setCustomTopic] = useState("");

  const suggestions = useMemo(() => (video ? extractTopicSuggestions(video) : []), [video]);

  useEffect(() => {
    setSelected([]);
    setCustomTopic("");
  }, [video?.id]);

  useEffect(() => {
    if (!video) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [video, onCancel]);

  if (!video) return null;

  const toggleTopic = (topic: string) => {
    setSelected((prev) =>
      prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic],
    );
  };

  const submit = () => {
    const all = [...selected];
    const extra = customTopic.trim();
    if (extra) all.push(extra);
    if (all.length === 0) return;
    onConfirm(all, video.id);
  };

  const totalSelected = selected.length + (customTopic.trim() ? 1 : 0);

  return (
    <div className="modal-backdrop" onClick={onCancel} role="dialog" aria-modal="true">
      <div className="switch-modal-panel flag-ai-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="flag-ai-header">
            <span className="flag-ai-icon-badge mute-topic-icon-badge">
              <Ban size={18} />
            </span>
            <div>
              <h2>Don&apos;t recommend this topic</h2>
              <p className="muted-text">
                Pick one or more topics from this video to hide across Home, Subscriptions,
                Search, and Recommendations.
              </p>
            </div>
          </div>
          <button className="icon-button" onClick={onCancel} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="flag-ai-preview">
          {video.thumbnailUrl && (
            <img src={video.thumbnailUrl} alt={video.title} className="flag-ai-thumb" />
          )}
          <div className="flag-ai-meta">
            <div className="switch-title">{video.title}</div>
            <div className="switch-channel">{video.channelTitle ?? "YouTube"}</div>
          </div>
        </div>

        <div className="topic-picker-section">
          <div className="topic-picker-label">Suggested topics</div>
          <div className="topic-chips-grid">
            {suggestions.map((topic) => {
              const isActive = selected.includes(topic);
              return (
                <button
                  key={topic}
                  type="button"
                  className={`chip-button topic-chip-btn ${isActive ? "chip-active" : ""}`}
                  onClick={() => toggleTopic(topic)}
                >
                  <Ban size={11} />
                  <span>{topic}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="topic-picker-section">
          <label className="topic-picker-label" htmlFor="custom-topic-input">
            Or enter a custom topic keyword / phrase
          </label>
          <div className="topic-custom-row">
            <input
              id="custom-topic-input"
              className="filter-input topic-custom-input"
              placeholder="e.g. drama, politics, prank..."
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            {customTopic.trim() && (
              <button
                type="button"
                className="ghost-toolbar-btn compact-clear-btn"
                onClick={() => {
                  const t = customTopic.trim();
                  if (t && !selected.includes(t)) setSelected((prev) => [...prev, t]);
                  setCustomTopic("");
                }}
              >
                <Plus size={13} />
                <span>Add</span>
              </button>
            )}
          </div>
        </div>

        <div className="switch-actions">
          <button type="button" className="ghost-toolbar-btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="primary-btn"
            disabled={totalSelected === 0}
            onClick={submit}
          >
            <Ban size={14} />
            <span>
              {totalSelected > 1
                ? `Mute ${totalSelected} Topics`
                : "Don't Recommend"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
