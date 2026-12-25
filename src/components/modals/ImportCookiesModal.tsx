import { useEffect, useState } from "react";
import { KeyRound, X } from "lucide-react";

interface ImportCookiesModalProps {
  open: boolean;
  loading?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (cookieHeader: string) => void;
}

export function ImportCookiesModal({
  open,
  loading = false,
  error = null,
  onClose,
  onSubmit,
}: ImportCookiesModalProps) {
  const [cookieText, setCookieText] = useState("");

  useEffect(() => {
    if (!open) {
      setCookieText("");
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="switch-modal-panel flag-ai-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="flag-ai-header">
            <span className="flag-ai-icon-badge cookie-import-badge">
              <KeyRound size={18} />
            </span>
            <div>
              <h2>Connect YouTube Account</h2>
              <p className="muted-text">
                In server / browser mode, paste your YouTube <code>Cookie</code> header to add an
                account. It is stored with owner-only permissions inside <code>/data/sessions.json</code>.
              </p>
            </div>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <ol className="cookie-steps">
          <li>Open <strong>youtube.com</strong> in your browser while signed in.</li>
          <li>Open DevTools → <strong>Network</strong> → click any request to <code>youtube.com</code>.</li>
          <li>Copy the value of the <code>Cookie</code> request header and paste it below.</li>
        </ol>

        <textarea
          className="cookie-textarea mono"
          rows={4}
          placeholder="SAPISID=...; SID=...; HSID=...; SSID=..."
          value={cookieText}
          onChange={(e) => setCookieText(e.target.value)}
        />

        {error && <div className="onboarding-error">{error}</div>}

        <div className="switch-actions">
          <button type="button" className="ghost-toolbar-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="primary-btn"
            disabled={loading || !cookieText.trim()}
            onClick={() => onSubmit(cookieText.trim())}
          >
            {loading ? "Connecting..." : "Save Account"}
          </button>
        </div>
      </div>
    </div>
  );
}
