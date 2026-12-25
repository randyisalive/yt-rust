import type { ReactNode } from "react";
import { AlertTriangle, Inbox } from "lucide-react";

export interface StateAction {
  label: string;
  onClick: () => void;
  variant?: "primary" | "ghost";
}

interface StateCardProps {
  tone?: "empty" | "error";
  icon?: ReactNode;
  title: string;
  message?: ReactNode;
  actions?: StateAction[];
}

/** Empty / error state: says what happened and offers a next step. */
export function StateCard({ tone = "empty", icon, title, message, actions = [] }: StateCardProps) {
  return (
    <div className={`empty-state-card state-card-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span className="state-card-icon" aria-hidden="true">
        {icon ?? (tone === "error" ? <AlertTriangle size={22} /> : <Inbox size={22} />)}
      </span>
      <h2>{title}</h2>
      {message && <p className="state-card-message">{message}</p>}
      {actions.length > 0 && (
        <div className="empty-state-actions">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              className={a.variant === "ghost" ? "ghost-toolbar-btn" : "primary-btn"}
              onClick={a.onClick}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
