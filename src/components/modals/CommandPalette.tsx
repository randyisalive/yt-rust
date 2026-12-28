import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Download,
  FileText,
  History,
  Home,
  Library,
  PieChart,
  Search,
  Settings,
  TvMinimalPlay,
  X,
} from "lucide-react";
import type { Channel, NavSection } from "../../types/app";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  channels: Channel[];
  developerMode: boolean;
  onNavigate: (section: NavSection) => void;
  onSearch: (query: string) => void;
  onOpenChannel: (channelId: string) => void;
}

export function CommandPalette({
  open,
  onClose,
  channels,
  developerMode,
  onNavigate,
  onSearch,
  onOpenChannel,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const matchedChannels = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? channels.filter((c) => c.title.toLowerCase().includes(q))
      : channels.slice(0, 5);
    return list.slice(0, 6);
  }, [channels, query]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="palette-panel" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-row">
          <Search size={16} className="search-icon" />
          <input
            autoFocus
            className="palette-input"
            placeholder="Search YouTube, jump to a channel, or navigate..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter" && query.trim()) {
                onSearch(query.trim());
                onClose();
              }
            }}
          />
          <button className="icon-button-xs" onClick={onClose} aria-label="Close palette">
            <X size={15} />
          </button>
        </div>

        <div className="palette-list">
          {query.trim() && (
            <button
              className="palette-item"
              onClick={() => {
                onSearch(query.trim());
                onClose();
              }}
            >
              <Search size={15} />
              <span>Search YouTube for &ldquo;{query.trim()}&rdquo;</span>
            </button>
          )}

          <div className="palette-section-label">Navigate</div>
          {[
            { id: "home" as NavSection, label: "Home Feed", icon: Home, devOnly: false },
            { id: "subscriptions" as NavSection, label: "Subscriptions", icon: TvMinimalPlay, devOnly: false },
            { id: "history" as NavSection, label: "Watch History", icon: History, devOnly: false },
            { id: "library" as NavSection, label: "Library & Playlists", icon: Library, devOnly: false },
            { id: "downloads" as NavSection, label: "Smart Downloads", icon: Download, devOnly: false },
            { id: "user_stats" as NavSection, label: "User Stats", icon: BarChart3, devOnly: false },
            { id: "settings" as NavSection, label: "Settings", icon: Settings, devOnly: false },
            { id: "changelog" as NavSection, label: "Changelog", icon: FileText, devOnly: true },
            { id: "code_stats" as NavSection, label: "Code Stats (Pie Chart)", icon: PieChart, devOnly: true },
            { id: "system" as NavSection, label: "Roadmap & Status", icon: Activity, devOnly: true },
          ]
            .filter((item) => !item.devOnly || developerMode)
            .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className="palette-item"
              onClick={() => {
                onNavigate(id);
                onClose();
              }}
            >
              <Icon size={15} />
              <span>{label}</span>
            </button>
          ))}

          {matchedChannels.length > 0 && (
            <>
              <div className="palette-section-label">Subscribed Channels</div>
              {matchedChannels.map((ch) => (
                <button
                  key={ch.id}
                  className="palette-item"
                  onClick={() => {
                    onOpenChannel(ch.id);
                    onClose();
                  }}
                >
                  {ch.avatarUrl ? (
                    <img src={ch.avatarUrl} alt={ch.title} className="palette-avatar" />
                  ) : (
                    <TvMinimalPlay size={14} />
                  )}
                  <span>{ch.title}</span>
                  {ch.isLive && <span className="live-dot-sm">LIVE</span>}
                </button>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
