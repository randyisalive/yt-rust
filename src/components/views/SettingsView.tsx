import { useEffect, useState } from "react";
import { Activity, Ban, RotateCcw, Settings, ShieldBan, Trash2, Sliders, PlayCircle, LogOut } from "lucide-react";
import { flagChannelAi, listFlaggedAiChannels, logResourceStats } from "../../lib/ipc";
import type { FlaggedAiChannel, HomeFeedMode, MutedTopic, ResourceSnapshot, UserPreferences } from "../../types/app";

interface SettingsViewProps {
  prefs: UserPreferences;
  mutedTopics: MutedTopic[];
  onAddMutedTopic: (topic: string) => void;
  onRemoveMutedTopic: (topic: string) => void;
  onUpdate: (patch: Partial<UserPreferences>) => void;
  onReset: () => void;
  onClearCache: () => Promise<void>;
  isAuthenticated: boolean;
  onSignOut: () => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export function SettingsView({
  prefs,
  mutedTopics,
  onAddMutedTopic,
  onRemoveMutedTopic,
  onUpdate,
  onReset,
  onClearCache,
  isAuthenticated,
  onSignOut,
}: SettingsViewProps) {
  const [clearing, setClearing] = useState(false);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [flaggedChannels, setFlaggedChannels] = useState<FlaggedAiChannel[]>([]);
  const [newTopic, setNewTopic] = useState("");
  const [resourceSnap, setResourceSnap] = useState<ResourceSnapshot | null>(null);
  const [loggingStats, setLoggingStats] = useState(false);

  useEffect(() => {
    void listFlaggedAiChannels().then(setFlaggedChannels);
    void logResourceStats("settings_open").then(setResourceSnap);
  }, []);

  const handleClear = async () => {
    setClearing(true);
    setCacheMessage(null);
    try {
      await onClearCache();
      setCacheMessage("Feed & memory cache cleared.");
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="content-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>
            <Settings size={20} style={{ verticalAlign: "text-bottom", marginRight: 8 }} />
            Settings
          </h1>
          <span className="pill-muted">Preferences saved locally</span>
        </div>

        <button className="ghost-toolbar-btn" onClick={onReset}>
          <RotateCcw size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
          Reset defaults
        </button>
      </div>

      {/* AI Video Filter & Feed */}
      <section className="settings-card">
        <div className="settings-card-header">
          <ShieldBan size={16} />
          <h2>AI Video Filter &amp; Feeds</h2>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Hide AI-generated videos</div>
            <div className="settings-desc">
              Automatically removes videos flagged with YouTube&apos;s &ldquo;Altered or synthetic
              content&rdquo; disclosure from Home, Subscriptions, Channels, and Search.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.hideAiVideos}
              onChange={(e) => onUpdate({ hideAiVideos: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Strict AI title keyword filter</div>
            <div className="settings-desc">
              Also hides videos containing explicit tags like <code>[AI]</code>,{" "}
              <code>AI generated</code>, <code>AI cover</code>, <code>Sora</code>, or{" "}
              <code>Midjourney</code> in the title.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.strictAiKeywords}
              disabled={!prefs.hideAiVideos}
              onChange={(e) => onUpdate({ strictAiKeywords: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Hide Shorts by default</div>
            <div className="settings-desc">
              Start Home and Subscriptions with YouTube Shorts hidden.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.hideShortsDefault}
              onChange={(e) => onUpdate({ hideShortsDefault: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Video preview on mouse hover</div>
            <div className="settings-desc">
              Plays a muted inline preview after hovering over a video card briefly (pauses
              automatically while scrolling for smooth performance).
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.hoverVideoPreview}
              onChange={(e) => onUpdate({ hoverVideoPreview: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Default Homepage mode</div>
            <div className="settings-desc">
              Choose which feed loads when you open yt-rust.
            </div>
          </div>
          <select
            className="settings-select"
            value={prefs.defaultHomeMode}
            onChange={(e) => onUpdate({ defaultHomeMode: e.target.value as HomeFeedMode })}
          >
            <option value="for_you">For You</option>
            <option value="subscriptions">Subscriptions</option>
            <option value="selected_channels">Selected Channels</option>
          </select>
        </div>

        {flaggedChannels.length > 0 && (
          <div className="settings-row settings-row-col">
            <div className="settings-label">
              Flagged AI Channels ({flaggedChannels.length})
            </div>
            <div className="flagged-channels-list">
              {flaggedChannels.map((ch) => (
                <div key={ch.channelId} className="flagged-channel-item">
                  <span>{ch.title}</span>
                  <button
                    type="button"
                    className="ghost-toolbar-btn compact-clear-btn"
                    onClick={() => {
                      void flagChannelAi(ch.channelId, ch.title, false).then(setFlaggedChannels);
                    }}
                  >
                    Unflag
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="settings-row settings-row-col">
          <div className="settings-label">
            <Ban size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
            Muted Topics ({mutedTopics.length})
          </div>
          <div className="settings-desc">
            Videos matching any muted topic phrase are hidden across Home, Subscriptions,
            Channels, Search, and Watch recommendations.
          </div>
          <div className="topic-custom-row">
            <input
              className="filter-input topic-custom-input"
              placeholder="Add a topic to hide (e.g. drama, politics)..."
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newTopic.trim()) {
                  onAddMutedTopic(newTopic.trim());
                  setNewTopic("");
                }
              }}
            />
            <button
              type="button"
              className="ghost-toolbar-btn"
              disabled={!newTopic.trim()}
              onClick={() => {
                onAddMutedTopic(newTopic.trim());
                setNewTopic("");
              }}
            >
              Add Topic
            </button>
          </div>
          {mutedTopics.length > 0 && (
            <div className="flagged-channels-list">
              {mutedTopics.map((item) => (
                <div key={item.topic} className="flagged-channel-item">
                  <span>{item.topic}</span>
                  <button
                    type="button"
                    className="ghost-toolbar-btn compact-clear-btn"
                    onClick={() => onRemoveMutedTopic(item.topic)}
                  >
                    Unmute
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Playback */}
      <section className="settings-card">
        <div className="settings-card-header">
          <PlayCircle size={16} />
          <h2>Playback</h2>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Default player engine</div>
            <div className="settings-desc">
              Premium Player uses your logged-in YouTube cookies (1080p/4K, zero ads, no 403s).
            </div>
          </div>
          <select
            className="settings-select"
            value={prefs.defaultPlayerEngine}
            onChange={(e) =>
              onUpdate({ defaultPlayerEngine: e.target.value as "native" | "direct" })
            }
          >
            <option value="native">Premium Player</option>
            <option value="direct">Rust Proxy (Direct)</option>
          </select>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Default playback speed</div>
            <div className="settings-desc">Applied when using Direct Rust Proxy mode.</div>
          </div>
          <select
            className="settings-select"
            value={prefs.defaultPlaybackSpeed}
            onChange={(e) => onUpdate({ defaultPlaybackSpeed: Number(e.target.value) })}
          >
            {SPEED_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Auto-resume watched videos</div>
            <div className="settings-desc">
              Continue playing from your last saved timestamp automatically.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.autoResume}
              onChange={(e) => onUpdate({ autoResume: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Confirm before switching videos</div>
            <div className="settings-desc">
              Shows a popup when you click a new video while another video is already playing,
              preventing accidental clicks while browsing Home.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.confirmBeforeSwitchVideo}
              onChange={(e) => onUpdate({ confirmBeforeSwitchVideo: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Minimize to Mini-Player on navigation</div>
            <div className="settings-desc">
              Keep playback running in a floating corner player when browsing other pages.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.minimizeOnNavigate}
              onChange={(e) => onUpdate({ minimizeOnNavigate: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>
      </section>

      {/* Interface & Data */}
      <section className="settings-card">
        <div className="settings-card-header">
          <Sliders size={16} />
          <h2>Interface &amp; Storage</h2>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Start with sidebar collapsed</div>
            <div className="settings-desc">Maximize screen space on launch.</div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.startCollapsed}
              onChange={(e) => onUpdate({ startCollapsed: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Show cache &amp; latency pill</div>
            <div className="settings-desc">
              Display source (`L1 moka` / `SQLite WAL`) and read latency on Home.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.showLatencyPill}
              onChange={(e) => onUpdate({ showLatencyPill: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Clear feed &amp; memory cache</div>
            <div className="settings-desc">
              Frees L1 moka and cached feed lists while keeping your login and watch history.
              {cacheMessage && <span className="text-green"> · {cacheMessage}</span>}
            </div>
          </div>
          <button
            className="ghost-toolbar-btn"
            onClick={() => void handleClear()}
            disabled={clearing}
          >
            <Trash2 size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
            {clearing ? "Clearing..." : "Clear Cache"}
          </button>
        </div>

        <div className="settings-row settings-row-col">
          <div className="resource-log-header">
            <div>
              <div className="settings-label">
                <Activity size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
                Resource Usage &amp; Savings Log
              </div>
              <div className="settings-desc">
                Zero-runtime CSS + memoized <code>React.memo</code> cards + Rust WAL cache.
                Snapshots auto-append to <code>resources.log</code> on startup and every 5 minutes.
              </div>
            </div>
            <button
              type="button"
              className="ghost-toolbar-btn"
              disabled={loggingStats}
              onClick={() => {
                setLoggingStats(true);
                void logResourceStats("manual")
                  .then((snap) => {
                    if (snap) setResourceSnap(snap);
                  })
                  .finally(() => setLoggingStats(false));
              }}
            >
              {loggingStats ? "Logging..." : "Log Snapshot"}
            </button>
          </div>
          {resourceSnap && (
            <div className="resource-stats-box mono">
              <div className="resource-stats-grid">
                <div><span>Process RSS</span><strong>{resourceSnap.rssMb.toFixed(1)} MB</strong></div>
                <div><span>Network Saved</span><strong className="text-green">{resourceSnap.estimatedSavedMb.toFixed(2)} MB</strong></div>
                <div><span>L1 Cache Hit</span><strong>{resourceSnap.l1HitRatePercent.toFixed(1)}%</strong></div>
                <div><span>Proxy RAM</span><strong>{resourceSnap.proxyCachedMb.toFixed(2)} MB</strong></div>
                <div><span>Disk Thumbs</span><strong>{resourceSnap.thumbnailCacheMb.toFixed(2)} MB</strong></div>
                <div><span>SQLite WAL</span><strong>{resourceSnap.sqliteDbMb.toFixed(2)} MB</strong></div>
              </div>
              <div className="resource-log-path">Log file: {resourceSnap.logFilePath}</div>
            </div>
          )}
        </div>

        {isAuthenticated && (
          <div className="settings-row">
            <div>
              <div className="settings-label">Sign out of Google account</div>
              <div className="settings-desc">
                Removes local session file and wipes user tables in SQLite.
              </div>
            </div>
            <button className="ghost-toolbar-btn settings-danger-btn" onClick={onSignOut}>
              <LogOut size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
              Sign Out
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
