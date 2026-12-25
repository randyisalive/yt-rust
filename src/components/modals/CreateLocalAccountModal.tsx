import { useEffect, useState } from "react";
import { ShieldCheck, UserPlus, X } from "lucide-react";

interface CreateLocalAccountModalProps {
  open: boolean;
  loading?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (params: {
    displayName: string;
    handle: string | null;
    avatarUrl: string | null;
  }) => void;
}

function deriveSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return slug || "user";
}

export function CreateLocalAccountModal({
  open,
  loading = false,
  error = null,
  onClose,
  onSubmit,
}: CreateLocalAccountModalProps) {
  const [displayName, setDisplayName] = useState("");
  const [handle, setHandle] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");

  useEffect(() => {
    if (!open) {
      setDisplayName("");
      setHandle("");
      setAvatarUrl("");
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const trimmedName = displayName.trim();
  const previewSlug = deriveSlug(trimmedName);
  const initial = (trimmedName || "U").slice(0, 1).toUpperCase();
  const normalizedHandle = handle.trim()
    ? handle.trim().startsWith("@")
      ? handle.trim()
      : `@${handle.trim()}`
    : `@${previewSlug}`;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedName || loading) return;
    onSubmit({
      displayName: trimmedName,
      handle: handle.trim() || null,
      avatarUrl: avatarUrl.trim() || null,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <form
        className="switch-modal-panel flag-ai-modal local-account-modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleFormSubmit}
      >
        <div className="modal-header">
          <div className="flag-ai-header">
            <span className="flag-ai-icon-badge local-account-icon-badge">
              <UserPlus size={18} />
            </span>
            <div>
              <h2>Create Local Account</h2>
              <p className="muted-text">
                100% private profile stored on this device with full YouTube features — no Google
                login required.
              </p>
            </div>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="local-account-preview">
          {avatarUrl.trim() ? (
            <img
              src={avatarUrl.trim()}
              alt={trimmedName || "Local profile"}
              className="local-account-avatar-lg"
            />
          ) : (
            <span className="local-account-avatar-lg local-account-avatar-fallback">{initial}</span>
          )}
          <div className="local-account-preview-meta">
            <div className="local-account-preview-name">
              <span>{trimmedName || "Your Name"}</span>
              <span className="local-badge">Local</span>
            </div>
            <span className="muted-text">{normalizedHandle}</span>
          </div>
        </div>

        <div className="local-account-form">
          <label className="local-account-field">
            <span>Display name *</span>
            <input
              type="text"
              className="filter-input"
              placeholder="e.g. Alex"
              value={displayName}
              maxLength={50}
              autoFocus
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </label>

          <label className="local-account-field">
            <span>Handle (optional)</span>
            <input
              type="text"
              className="filter-input"
              placeholder={`@${previewSlug}`}
              value={handle}
              maxLength={32}
              onChange={(e) => setHandle(e.target.value)}
            />
          </label>

          <label className="local-account-field">
            <span>Avatar URL (optional)</span>
            <input
              type="url"
              className="filter-input"
              placeholder="https://example.com/avatar.png"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
            />
          </label>
        </div>

        <div className="local-account-note">
          <ShieldCheck size={14} />
          <span>
            Includes isolated Home feed, Subscriptions, Watch History, Liked Videos, Watch Later,
            Want to Watch, AI filters, and User Stats.
          </span>
        </div>

        {error && <div className="onboarding-error">{error}</div>}

        <div className="switch-actions">
          <button type="button" className="ghost-toolbar-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="primary-btn"
            disabled={loading || !trimmedName}
          >
            {loading ? "Creating..." : "Create Account"}
          </button>
        </div>
      </form>
    </div>
  );
}
