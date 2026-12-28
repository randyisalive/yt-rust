import { useCallback, useEffect, useState } from "react";
import { Delete, Eye, EyeOff, Lock, Play } from "lucide-react";
import { handleWindowDragDoubleClick, handleWindowDragMouseDown } from "../../lib/windowDrag";

interface LockScreenProps {
  mode: "pin" | "password" | string;
  error: string | null;
  unlocking: boolean;
  onUnlock: (secret: string) => void;
}

const KEYPAD_DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function LockScreen({ mode, error, unlocking, onUnlock }: LockScreenProps) {
  const isPin = mode === "pin";
  const [value, setValue] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const submit = useCallback(
    (secret: string) => {
      const trimmed = secret.trim();
      if (!trimmed || unlocking) return;
      onUnlock(trimmed);
    },
    [onUnlock, unlocking],
  );

  useEffect(() => {
    if (error) {
      setValue("");
    }
  }, [error]);

  useEffect(() => {
    if (!isPin) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setValue((prev) => (prev.length < 8 ? prev + e.key : prev));
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setValue((prev) => prev.slice(0, -1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        submit(value);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setValue("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPin, value, submit]);

  const dotCount = Math.max(4, value.length);

  return (
    <div className="lock-screen-overlay" role="dialog" aria-modal="true" aria-label="yt-rust Locked">
      <div
        className="lock-screen-dragbar"
        data-tauri-drag-region
        onMouseDown={handleWindowDragMouseDown}
        onDoubleClick={handleWindowDragDoubleClick}
      />

      <div className="lock-screen-card">
        <div className="lock-screen-brand">
          <span className="brand-logo">
            <Play size={14} fill="currentColor" />
          </span>
          <span>yt-rust</span>
        </div>

        <div className="lock-screen-icon-ring">
          <Lock size={22} />
        </div>

        <h1>Locked</h1>
        <p className="lock-screen-subtitle">
          {isPin ? "Enter your PIN to access yt-rust" : "Enter your password to access yt-rust"}
        </p>

        {isPin ? (
          <div className="lock-pin-section">
            <div className="lock-pin-dots" aria-label={`${value.length} digits entered`}>
              {Array.from({ length: dotCount }).map((_, idx) => (
                <span
                  key={idx}
                  className={`lock-pin-dot ${idx < value.length ? "lock-pin-dot-filled" : ""}`}
                />
              ))}
            </div>

            {error && <div className="lock-error-text">{error}</div>}

            <div className="lock-keypad">
              {KEYPAD_DIGITS.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  className="lock-key-btn"
                  disabled={unlocking}
                  onClick={() => setValue((prev) => (prev.length < 8 ? prev + digit : prev))}
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                className="lock-key-btn lock-key-secondary"
                disabled={unlocking || value.length === 0}
                onClick={() => setValue((prev) => prev.slice(0, -1))}
                aria-label="Backspace"
              >
                <Delete size={18} />
              </button>
              <button
                type="button"
                className="lock-key-btn"
                disabled={unlocking}
                onClick={() => setValue((prev) => (prev.length < 8 ? prev + "0" : prev))}
              >
                0
              </button>
              <button
                type="button"
                className="lock-key-btn lock-key-submit"
                disabled={unlocking || value.length < 4}
                onClick={() => submit(value)}
              >
                {unlocking ? "…" : "OK"}
              </button>
            </div>
          </div>
        ) : (
          <form
            className="lock-password-form"
            onSubmit={(e) => {
              e.preventDefault();
              submit(value);
            }}
          >
            <div className="lock-password-input-wrap">
              <input
                type={showPassword ? "text" : "password"}
                className="settings-input lock-password-input"
                placeholder="Password"
                value={value}
                autoFocus
                disabled={unlocking}
                onChange={(e) => setValue(e.target.value)}
              />
              <button
                type="button"
                className="icon-button-xs lock-eye-btn"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            {error && <div className="lock-error-text">{error}</div>}

            <button
              type="submit"
              className="primary-btn lock-unlock-btn"
              disabled={unlocking || value.trim().length < 4}
            >
              {unlocking ? "Unlocking…" : "Unlock"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
