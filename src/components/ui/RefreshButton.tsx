import { RefreshCw } from "lucide-react";

interface RefreshButtonProps {
  onClick: () => void;
  busy?: boolean;
  label?: string;
}

/** Quiet icon-only refresh so it never competes with the videos. */
export function RefreshButton({ onClick, busy = false, label = "Refresh" }: RefreshButtonProps) {
  return (
    <button
      type="button"
      className="icon-button toolbar-icon-btn"
      onClick={onClick}
      disabled={busy}
      title={busy ? "Refreshing…" : label}
      aria-label={label}
    >
      <RefreshCw size={17} className={busy ? "spin" : ""} />
    </button>
  );
}
