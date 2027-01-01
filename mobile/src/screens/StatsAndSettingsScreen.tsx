import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Lock,
  RotateCcw,
  Server,
  Settings,
  ShieldBan,
  Sparkles,
  Trash2,
  TvMinimalPlay,
  Upload,
} from "lucide-react-native";
import { formatBytes, formatDuration, formatRate } from "../lib/filters";
import { normalizeServerUrl, type YtServerClient } from "../lib/api";
import { colors, radius, spacing } from "../theme";
import type {
  AccessLockStatus,
  BandwidthStats,
  MobilePrefs,
  MutedTopic,
  SmartCacheConfig,
  SmartCacheStatus,
  UserStats,
} from "../types/api";

interface StatsAndSettingsScreenProps {
  client: YtServerClient;
  serverUrl: string;
  stats: UserStats | null;
  bandwidth: BandwidthStats | null;
  lockStatus: AccessLockStatus;
  smartCache: SmartCacheStatus | null;
  loading: boolean;
  prefs: MobilePrefs;
  mutedTopics: MutedTopic[];
  extraBottomPadding: number;
  initialSubTab?: "stats" | "settings";
  onRefresh: () => void;
  onResetBandwidth: () => void;
  onUpdatePrefs: (patch: Partial<MobilePrefs>) => void;
  onSaveServerUrl: (url: string) => Promise<void>;
  onAddMutedTopic: (topic: string) => void;
  onRemoveMutedTopic: (topic: string) => void;
  onClearServerCache: () => Promise<void>;
  onLockStatusChange: (status: AccessLockStatus) => void;
  onSmartCacheUpdated: (status: SmartCacheStatus) => void;
  onDataChanged: () => Promise<void>;
  onOpenChannel: (channelId: string) => void;
}

export function StatsAndSettingsScreen({
  client,
  serverUrl,
  stats,
  bandwidth,
  lockStatus,
  smartCache,
  loading,
  prefs,
  mutedTopics,
  extraBottomPadding,
  initialSubTab = "stats",
  onRefresh,
  onResetBandwidth,
  onUpdatePrefs,
  onSaveServerUrl,
  onAddMutedTopic,
  onRemoveMutedTopic,
  onClearServerCache,
  onLockStatusChange,
  onSmartCacheUpdated,
  onDataChanged,
  onOpenChannel,
}: StatsAndSettingsScreenProps) {
  const [tab, setTab] = useState<"stats" | "settings">(initialSubTab);
  const [urlDraft, setUrlDraft] = useState(serverUrl);
  const [urlStatus, setUrlStatus] = useState<string | null>(null);
  const [topicDraft, setTopicDraft] = useState("");
  const [clearing, setClearing] = useState(false);

  // Access Lock form
  const [lockMode, setLockMode] = useState<"pin" | "password">(
    lockStatus.mode === "password" ? "password" : "pin",
  );
  const [currentSecret, setCurrentSecret] = useState("");
  const [newSecret, setNewSecret] = useState("");
  const [lockMsg, setLockMsg] = useState<string | null>(null);
  const [lockBusy, setLockBusy] = useState(false);

  // Smart Cache (9router) form
  const [scDraft, setScDraft] = useState<SmartCacheConfig | null>(smartCache?.config ?? null);
  const [scMsg, setScMsg] = useState<string | null>(null);
  const [scBusy, setScBusy] = useState(false);

  // Data Import / Reset
  const [importOpen, setImportOpen] = useState(false);
  const [importContent, setImportContent] = useState("");
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [dataBusy, setDataBusy] = useState(false);

  useEffect(() => {
    setTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (smartCache?.config && !scDraft) {
      setScDraft(smartCache.config);
    }
  }, [smartCache?.config, scDraft]);

  const maxDay = Math.max(1, ...(stats?.last7Days.map((d) => d.watchedSeconds) ?? [1]));
  const maxHour = Math.max(
    1,
    ...(bandwidth?.last24Hours.map((h) => h.egressBytes + h.upstreamRxBytes) ?? [1]),
  );

  const handleSaveUrl = async () => {
    const normalized = normalizeServerUrl(urlDraft);
    if (!normalized) return;
    setUrlStatus("Checking server...");
    try {
      await onSaveServerUrl(normalized);
      setUrlStatus("Connected & saved!");
    } catch (err) {
      setUrlStatus(err instanceof Error ? err.message : "Failed to connect");
    }
  };

  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingBottom: extraBottomPadding }]}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={onRefresh} tintColor={colors.text} />
      }
    >
      <View style={styles.segmented}>
        <Pressable
          style={[styles.segBtn, tab === "stats" && styles.segActive]}
          onPress={() => setTab("stats")}
        >
          <BarChart3 size={15} color={tab === "stats" ? colors.bg : colors.textMuted} />
          <Text style={[styles.segText, tab === "stats" && styles.segTextActive]}>
            Stats &amp; Bandwidth
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segBtn, tab === "settings" && styles.segActive]}
          onPress={() => setTab("settings")}
        >
          <Settings size={15} color={tab === "settings" ? colors.bg : colors.textMuted} />
          <Text style={[styles.segText, tab === "settings" && styles.segTextActive]}>
            Settings
          </Text>
        </Pressable>
      </View>

      {tab === "stats" ? (
        <View style={styles.stack}>
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <View style={styles.kpiLabelRow}>
                <Clock size={14} color={colors.textMuted} />
                <Text style={styles.kpiLabel}>Watch Time</Text>
              </View>
              <Text style={styles.kpiVal}>{formatDuration(stats?.totalWatchedSeconds ?? 0)}</Text>
            </View>
            <View style={styles.kpiCard}>
              <View style={styles.kpiLabelRow}>
                <CheckCircle2 size={14} color={colors.textMuted} />
                <Text style={styles.kpiLabel}>Completed</Text>
              </View>
              <Text style={styles.kpiVal}>{stats?.videosCompleted ?? 0}</Text>
            </View>
            <View style={styles.kpiCard}>
              <View style={styles.kpiLabelRow}>
                <TvMinimalPlay size={14} color={colors.textMuted} />
                <Text style={styles.kpiLabel}>Subscriptions</Text>
              </View>
              <Text style={styles.kpiVal}>{stats?.subscribedChannels ?? 0}</Text>
            </View>
            <View style={styles.kpiCard}>
              <View style={styles.kpiLabelRow}>
                <ShieldBan size={14} color={colors.textMuted} />
                <Text style={styles.kpiLabel}>AI Flagged</Text>
              </View>
              <Text style={styles.kpiVal}>{stats?.aiFlaggedVideos ?? 0}</Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.kpiLabelRow}>
                <Activity size={16} color={colors.text} />
                <Text style={styles.cardTitle}>Server Bandwidth</Text>
              </View>
              <Pressable style={styles.ghostBtn} onPress={onResetBandwidth}>
                <RotateCcw size={13} color={colors.textMuted} />
                <Text style={styles.ghostBtnText}>Reset</Text>
              </Pressable>
            </View>

            <View style={styles.bwGrid}>
              <View>
                <Text style={styles.bwLabel}>Live Out</Text>
                <Text style={styles.bwVal}>{formatRate(bandwidth?.currentEgressBps ?? 0)}</Text>
              </View>
              <View>
                <Text style={styles.bwLabel}>Session</Text>
                <Text style={styles.bwVal}>{formatBytes(bandwidth?.sessionEgressBytes ?? 0)}</Text>
              </View>
              <View>
                <Text style={styles.bwLabel}>Today</Text>
                <Text style={styles.bwVal}>{formatBytes(bandwidth?.todayEgressBytes ?? 0)}</Text>
              </View>
              <View>
                <Text style={styles.bwLabel}>All-Time</Text>
                <Text style={styles.bwVal}>{formatBytes(bandwidth?.allTimeEgressBytes ?? 0)}</Text>
              </View>
            </View>

            <View style={styles.chart24h}>
              {(bandwidth?.last24Hours ?? []).map((h, i) => {
                const total = h.egressBytes + h.upstreamRxBytes;
                const pct = Math.max(total > 0 ? 10 : 3, Math.round((total / maxHour) * 100));
                return (
                  <View key={`${h.hourBucket}-${i}`} style={styles.barCol}>
                    <View
                      style={[
                        styles.barFill,
                        { height: `${pct}%` },
                        total > 0 && styles.barBlue,
                      ]}
                    />
                  </View>
                );
              })}
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Last 7 Days Activity</Text>
            <View style={styles.chart7d}>
              {(stats?.last7Days ?? []).map((d, i) => {
                const pct = Math.max(
                  d.watchedSeconds > 0 ? 10 : 3,
                  Math.round((d.watchedSeconds / maxDay) * 100),
                );
                return (
                  <View key={`${d.dateLabel}-${i}`} style={styles.dayCol}>
                    <View style={styles.dayBarWrap}>
                      <View
                        style={[
                          styles.dayBarFill,
                          { height: `${pct}%` },
                          d.watchedSeconds > 0 && styles.barRed,
                        ]}
                      />
                    </View>
                    <Text style={styles.dayLabel}>{d.dateLabel}</Text>
                  </View>
                );
              })}
            </View>
          </View>

          {(stats?.topChannels ?? []).length > 0 && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Top Watched Channels</Text>
              {stats?.topChannels.map((ch) => (
                <Pressable
                  key={ch.channelId}
                  style={styles.topChRow}
                  onPress={() => {
                    if (ch.channelId.startsWith("UC")) onOpenChannel(ch.channelId);
                  }}
                >
                  <Text style={styles.topChName} numberOfLines={1}>
                    {ch.title}
                  </Text>
                  <Text style={styles.topChMeta}>
                    {formatDuration(ch.watchedSeconds)} · {ch.videosWatched}v
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      ) : (
        <View style={styles.stack}>
          <View style={styles.card}>
            <View style={styles.kpiLabelRow}>
              <Server size={16} color={colors.text} />
              <Text style={styles.cardTitle}>Server Connection</Text>
            </View>
            <TextInput
              style={styles.input}
              value={urlDraft}
              onChangeText={setUrlDraft}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="http://100.119.160.66:3010"
              placeholderTextColor={colors.textSubtle}
            />
            {urlStatus ? <Text style={styles.statusText}>{urlStatus}</Text> : null}
            <Pressable style={styles.primaryBtn} onPress={() => void handleSaveUrl()}>
              <Text style={styles.primaryBtnText}>Save &amp; Test Server</Text>
            </Pressable>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Preferences</Text>

            <SettingToggle
              label="Hide AI-generated videos"
              value={prefs.hideAiVideos}
              onChange={(v) => onUpdatePrefs({ hideAiVideos: v })}
            />
            <SettingToggle
              label="Strict AI title keywords"
              value={prefs.strictAiKeywords}
              onChange={(v) => onUpdatePrefs({ strictAiKeywords: v })}
            />
            <SettingToggle
              label="Hide Shorts by default"
              value={prefs.hideShortsDefault}
              onChange={(v) => onUpdatePrefs({ hideShortsDefault: v })}
            />
            <SettingToggle
              label="Auto-resume watched videos"
              value={prefs.autoResume}
              onChange={(v) => onUpdatePrefs({ autoResume: v })}
            />
            <SettingToggle
              label="Confirm before switching video"
              value={prefs.confirmBeforeSwitchVideo}
              onChange={(v) => onUpdatePrefs({ confirmBeforeSwitchVideo: v })}
            />
            <SettingToggle
              label="Stats for nerds"
              value={prefs.statsForNerds}
              onChange={(v) => onUpdatePrefs({ statsForNerds: v })}
            />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Muted Topics ({mutedTopics.length})</Text>
            <View style={styles.topicInputRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Add topic to mute..."
                placeholderTextColor={colors.textSubtle}
                value={topicDraft}
                onChangeText={setTopicDraft}
              />
              <Pressable
                style={styles.addBtn}
                onPress={() => {
                  if (!topicDraft.trim()) return;
                  onAddMutedTopic(topicDraft.trim());
                  setTopicDraft("");
                }}
              >
                <Text style={styles.addBtnText}>Add</Text>
              </Pressable>
            </View>
            {mutedTopics.map((t) => (
              <View key={t.topic} style={styles.topicRow}>
                <Text style={styles.topChName}>{t.topic}</Text>
                <Pressable onPress={() => onRemoveMutedTopic(t.topic)}>
                  <Text style={styles.unmuteText}>Unmute</Text>
                </Pressable>
              </View>
            ))}
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.kpiLabelRow}>
                <Lock size={16} color={colors.text} />
                <Text style={styles.cardTitle}>Security &amp; Access Lock</Text>
              </View>
              {lockStatus.enabled && (
                <Pressable
                  style={styles.ghostBtn}
                  onPress={() => {
                    void client.lockNow().then(onLockStatusChange).catch(() => {});
                  }}
                >
                  <Text style={styles.ghostBtnText}>Lock Now</Text>
                </Pressable>
              )}
            </View>
            <Text style={styles.statusMuted}>
              Status: {lockStatus.enabled ? `Enabled (${lockStatus.mode})` : "Disabled"}
              {lockStatus.envManaged ? " · Managed by Docker env" : ""}
            </Text>

            {!lockStatus.envManaged && (
              <>
                <View style={styles.rowBtns}>
                  {(["pin", "password"] as const).map((m) => (
                    <Pressable
                      key={m}
                      style={[styles.modeChip, lockMode === m && styles.modeChipActive]}
                      onPress={() => setLockMode(m)}
                    >
                      <Text
                        style={[
                          styles.modeChipText,
                          lockMode === m && styles.modeChipTextActive,
                        ]}
                      >
                        {m === "pin" ? "PIN (4–8 digits)" : "Password"}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {lockStatus.enabled && (
                  <TextInput
                    style={styles.input}
                    placeholder="Current PIN / password"
                    placeholderTextColor={colors.textSubtle}
                    value={currentSecret}
                    onChangeText={setCurrentSecret}
                    secureTextEntry
                    autoCapitalize="none"
                  />
                )}
                <TextInput
                  style={styles.input}
                  placeholder={lockMode === "pin" ? "New 4–8 digit PIN" : "New password"}
                  placeholderTextColor={colors.textSubtle}
                  value={newSecret}
                  onChangeText={setNewSecret}
                  keyboardType={lockMode === "pin" ? "number-pad" : "default"}
                  secureTextEntry
                  autoCapitalize="none"
                />
                {lockMsg ? <Text style={styles.statusText}>{lockMsg}</Text> : null}
                <View style={styles.rowBtns}>
                  <Pressable
                    style={[styles.primaryBtn, { flex: 1 }, lockBusy && { opacity: 0.6 }]}
                    disabled={lockBusy || !newSecret.trim()}
                    onPress={() => {
                      setLockBusy(true);
                      setLockMsg(null);
                      void client
                        .configureLock({
                          currentSecret: currentSecret.trim() || null,
                          newSecret: newSecret.trim(),
                          mode: lockMode,
                          autoLockMinutes: lockStatus.autoLockMinutes ?? 0,
                        })
                        .then((st) => {
                          onLockStatusChange(st);
                          setCurrentSecret("");
                          setNewSecret("");
                          setLockMsg("Access lock updated!");
                        })
                        .catch((err) =>
                          setLockMsg(err instanceof Error ? err.message : "Failed to save lock"),
                        )
                        .finally(() => setLockBusy(false));
                    }}
                  >
                    <Text style={styles.primaryBtnText}>
                      {lockStatus.enabled ? "Update Lock" : "Enable Lock"}
                    </Text>
                  </Pressable>
                  {lockStatus.enabled && (
                    <Pressable
                      style={styles.dangerSmallBtn}
                      disabled={lockBusy}
                      onPress={() => {
                        setLockBusy(true);
                        setLockMsg(null);
                        void client
                          .disableLock(currentSecret.trim() || null)
                          .then((st) => {
                            onLockStatusChange(st);
                            setCurrentSecret("");
                            setNewSecret("");
                            setLockMsg("Access lock disabled.");
                          })
                          .catch((err) =>
                            setLockMsg(err instanceof Error ? err.message : "Failed to disable"),
                          )
                          .finally(() => setLockBusy(false));
                      }}
                    >
                      <Text style={styles.dangerBtnText}>Disable</Text>
                    </Pressable>
                  )}
                </View>
              </>
            )}
          </View>

          {scDraft && (
            <View style={styles.card}>
              <View style={styles.kpiLabelRow}>
                <Sparkles size={16} color={colors.amber} />
                <Text style={styles.cardTitle}>Smart Cache (AI 9router)</Text>
              </View>
              <SettingToggle
                label="Enable AI Smart Downloads"
                value={scDraft.enabled}
                onChange={(v) => setScDraft((d) => (d ? { ...d, enabled: v } : d))}
              />
              <TextInput
                style={styles.input}
                placeholder="9router Base URL (e.g. http://localhost:20128/v1)"
                placeholderTextColor={colors.textSubtle}
                value={scDraft.routerBaseUrl}
                onChangeText={(t) => setScDraft((d) => (d ? { ...d, routerBaseUrl: t } : d))}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TextInput
                style={styles.input}
                placeholder="API Key (optional)"
                placeholderTextColor={colors.textSubtle}
                value={scDraft.routerApiKey}
                onChangeText={(t) => setScDraft((d) => (d ? { ...d, routerApiKey: t } : d))}
                autoCapitalize="none"
                secureTextEntry
              />
              <TextInput
                style={styles.input}
                placeholder="Model name"
                placeholderTextColor={colors.textSubtle}
                value={scDraft.routerModel}
                onChangeText={(t) => setScDraft((d) => (d ? { ...d, routerModel: t } : d))}
                autoCapitalize="none"
              />
              <View style={styles.rowBtns}>
                {(["360p", "720p", "1080p"] as const).map((q) => (
                  <Pressable
                    key={q}
                    style={[
                      styles.modeChip,
                      scDraft.maxQuality === q && styles.modeChipActive,
                    ]}
                    onPress={() => setScDraft((d) => (d ? { ...d, maxQuality: q } : d))}
                  >
                    <Text
                      style={[
                        styles.modeChipText,
                        scDraft.maxQuality === q && styles.modeChipTextActive,
                      ]}
                    >
                      {q}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                style={[styles.input, { height: 68, paddingTop: 10, textAlignVertical: "top" }]}
                placeholder="Custom AI curation prompt (optional)"
                placeholderTextColor={colors.textSubtle}
                value={scDraft.customPrompt}
                onChangeText={(t) => setScDraft((d) => (d ? { ...d, customPrompt: t } : d))}
                multiline
              />
              {scMsg ? <Text style={styles.statusText}>{scMsg}</Text> : null}
              <View style={styles.rowBtns}>
                <Pressable
                  style={[styles.ghostBtnLg, { flex: 1 }]}
                  disabled={scBusy}
                  onPress={() => {
                    setScBusy(true);
                    setScMsg("Testing 9router...");
                    void client
                      .test9Router(scDraft)
                      .then((res) =>
                        setScMsg(`${res.ok ? "OK" : "Failed"} (${res.latencyMs}ms): ${res.message}`),
                      )
                      .catch((err) =>
                        setScMsg(err instanceof Error ? err.message : "Test failed"),
                      )
                      .finally(() => setScBusy(false));
                  }}
                >
                  <Text style={styles.ghostBtnLgText}>Test 9router</Text>
                </Pressable>
                <Pressable
                  style={[styles.primaryBtn, { flex: 1 }]}
                  disabled={scBusy}
                  onPress={() => {
                    setScBusy(true);
                    setScMsg(null);
                    void client
                      .saveSmartCacheConfig(scDraft)
                      .then(async (saved) => {
                        setScDraft(saved);
                        const latest = await client.getSmartCacheStatus();
                        onSmartCacheUpdated(latest);
                        setScMsg("Smart Cache settings saved!");
                      })
                      .catch((err) =>
                        setScMsg(err instanceof Error ? err.message : "Save failed"),
                      )
                      .finally(() => setScBusy(false));
                  }}
                >
                  <Text style={styles.primaryBtnText}>Save Config</Text>
                </Pressable>
              </View>
            </View>
          )}

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Data Backup &amp; Reset</Text>
            <View style={styles.rowBtns}>
              <Pressable
                style={[styles.ghostBtnLg, { flex: 1 }]}
                disabled={dataBusy}
                onPress={() => {
                  setDataBusy(true);
                  void client
                    .exportData(prefs as unknown as Record<string, unknown>)
                    .then((data) =>
                      Share.share({
                        title: "yt-rust backup JSON",
                        message: JSON.stringify(data, null, 2),
                      }),
                    )
                    .catch((err) =>
                      Alert.alert("Export Error", err instanceof Error ? err.message : String(err)),
                    )
                    .finally(() => setDataBusy(false));
                }}
              >
                <Download size={14} color={colors.text} />
                <Text style={styles.ghostBtnLgText}>Export JSON</Text>
              </Pressable>

              <Pressable
                style={[styles.ghostBtnLg, { flex: 1 }]}
                disabled={dataBusy}
                onPress={() => {
                  setDataBusy(true);
                  void client
                    .exportSubscriptionsCsv()
                    .then((csv) =>
                      Share.share({
                        title: "yt-rust subscriptions CSV",
                        message: csv,
                      }),
                    )
                    .catch((err) =>
                      Alert.alert("Export Error", err instanceof Error ? err.message : String(err)),
                    )
                    .finally(() => setDataBusy(false));
                }}
              >
                <Download size={14} color={colors.text} />
                <Text style={styles.ghostBtnLgText}>Export CSV</Text>
              </Pressable>
            </View>

            <Pressable style={styles.ghostBtnLg} onPress={() => setImportOpen(true)}>
              <Upload size={14} color={colors.text} />
              <Text style={styles.ghostBtnLgText}>Import JSON / Takeout CSV</Text>
            </Pressable>

            <Pressable
              style={styles.dangerBtn}
              disabled={clearing}
              onPress={() => {
                setClearing(true);
                void onClearServerCache().finally(() => setClearing(false));
              }}
            >
              {clearing ? (
                <ActivityIndicator size="small" color={colors.accentText} />
              ) : (
                <>
                  <Trash2 size={16} color={colors.accentText} />
                  <Text style={styles.dangerBtnText}>Clear Server Feed Cache</Text>
                </>
              )}
            </Pressable>

            <Pressable
              style={styles.dangerBtn}
              disabled={dataBusy}
              onPress={() =>
                Alert.alert(
                  "Reset local account data?",
                  "Clears this account's subscriptions, history, Want to Watch, ratings, muted topics, AI flags, and AI playlists on your server. Your account record, lock, and downloaded files stay intact.",
                  [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Reset Data",
                      style: "destructive",
                      onPress: () => {
                        setDataBusy(true);
                        void client
                          .resetLocalData()
                          .then(async (res) => {
                            await onDataChanged();
                            Alert.alert("Reset complete", res.message);
                          })
                          .catch((err) =>
                            Alert.alert(
                              "Reset Error",
                              err instanceof Error ? err.message : String(err),
                            ),
                          )
                          .finally(() => setDataBusy(false));
                      },
                    },
                  ],
                )
              }
            >
              <RotateCcw size={15} color={colors.accentText} />
              <Text style={styles.dangerBtnText}>Reset Local Account Data</Text>
            </Pressable>
          </View>

          <Modal
            visible={importOpen}
            transparent
            animationType="fade"
            onRequestClose={() => setImportOpen(false)}
          >
            <Pressable style={styles.backdrop} onPress={() => setImportOpen(false)}>
              <Pressable style={styles.modalCard} onPress={() => {}}>
                <Text style={styles.cardTitle}>Import YouTube Data</Text>
                <Text style={styles.statusMuted}>
                  Paste yt-rust JSON backup, Google Takeout subscriptions.csv, or watch-history.json.
                </Text>
                <View style={styles.rowBtns}>
                  {(["merge", "replace"] as const).map((m) => (
                    <Pressable
                      key={m}
                      style={[styles.modeChip, importMode === m && styles.modeChipActive]}
                      onPress={() => setImportMode(m)}
                    >
                      <Text
                        style={[
                          styles.modeChipText,
                          importMode === m && styles.modeChipTextActive,
                        ]}
                      >
                        {m === "merge" ? "Merge" : "Replace"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  style={[styles.input, { height: 120, paddingTop: 10, textAlignVertical: "top" }]}
                  placeholder="Paste JSON or CSV content here..."
                  placeholderTextColor={colors.textSubtle}
                  value={importContent}
                  onChangeText={setImportContent}
                  multiline
                  autoCapitalize="none"
                />
                <View style={styles.rowBtns}>
                  <Pressable
                    style={[styles.ghostBtnLg, { flex: 1 }]}
                    onPress={() => setImportOpen(false)}
                  >
                    <Text style={styles.ghostBtnLgText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    style={[
                      styles.primaryBtn,
                      { flex: 1 },
                      (!importContent.trim() || dataBusy) && { opacity: 0.5 },
                    ]}
                    disabled={!importContent.trim() || dataBusy}
                    onPress={() => {
                      setDataBusy(true);
                      void client
                        .importData(importContent, importMode)
                        .then(async (res) => {
                          setImportOpen(false);
                          setImportContent("");
                          await onDataChanged();
                          Alert.alert("Import complete", res.message);
                        })
                        .catch((err) =>
                          Alert.alert(
                            "Import Error",
                            err instanceof Error ? err.message : String(err),
                          ),
                        )
                        .finally(() => setDataBusy(false));
                    }}
                  >
                    <Text style={styles.primaryBtnText}>Import</Text>
                  </Pressable>
                </View>
              </Pressable>
            </Pressable>
          </Modal>
        </View>
      )}
    </ScrollView>
  );
}

function SettingToggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: "#333", true: colors.accent }}
        thumbColor={colors.white}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.md,
    gap: 14,
  },
  segmented: {
    flexDirection: "row",
    padding: 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    height: 38,
    borderRadius: radius.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  segActive: {
    backgroundColor: colors.text,
  },
  segText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: "600",
  },
  segTextActive: {
    color: colors.bg,
  },
  stack: {
    gap: 12,
  },
  kpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  kpiCard: {
    width: "48%",
    flexGrow: 1,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    gap: 8,
  },
  kpiLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  kpiLabel: {
    color: colors.textMuted,
    fontSize: 12,
  },
  kpiVal: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "700",
  },
  card: {
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    gap: 12,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cardTitle: {
    color: colors.text,
    fontSize: 15.5,
    fontWeight: "700",
  },
  ghostBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  ghostBtnText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  bwGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 10,
  },
  bwLabel: {
    color: colors.textMuted,
    fontSize: 11,
  },
  bwVal: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "700",
    marginTop: 2,
  },
  chart24h: {
    height: 76,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 3,
    paddingTop: 4,
  },
  barCol: {
    flex: 1,
    height: "100%",
    justifyContent: "flex-end",
  },
  barFill: {
    width: "100%",
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  barBlue: {
    backgroundColor: colors.blue,
  },
  chart7d: {
    height: 110,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
  },
  dayCol: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    gap: 6,
  },
  dayBarWrap: {
    flex: 1,
    width: "100%",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  dayBarFill: {
    width: "70%",
    borderRadius: 5,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  barRed: {
    backgroundColor: colors.accent,
  },
  dayLabel: {
    color: colors.textMuted,
    fontSize: 11,
  },
  topChRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  topChName: {
    flex: 1,
    color: colors.text,
    fontSize: 13.5,
  },
  topChMeta: {
    color: colors.textMuted,
    fontSize: 12,
    marginLeft: 8,
  },
  input: {
    height: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    color: colors.text,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  statusText: {
    color: colors.blueText,
    fontSize: 12.5,
  },
  primaryBtn: {
    height: 42,
    borderRadius: radius.sm,
    backgroundColor: colors.text,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: colors.bg,
    fontSize: 14,
    fontWeight: "700",
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  toggleLabel: {
    color: colors.text,
    fontSize: 14,
    flex: 1,
    paddingRight: 12,
  },
  topicInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  addBtn: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: radius.sm,
    backgroundColor: colors.text,
    alignItems: "center",
    justifyContent: "center",
  },
  addBtnText: {
    color: colors.bg,
    fontWeight: "700",
  },
  topicRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  unmuteText: {
    color: colors.accentText,
    fontSize: 12.5,
    fontWeight: "600",
  },
  dangerBtn: {
    height: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: "rgba(255,0,51,0.4)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  dangerBtnText: {
    color: colors.accentText,
    fontSize: 14,
    fontWeight: "700",
  },
  dangerSmallBtn: {
    height: 42,
    paddingHorizontal: 16,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: "rgba(255,0,51,0.4)",
    alignItems: "center",
    justifyContent: "center",
  },
  statusMuted: {
    color: colors.textMuted,
    fontSize: 12.5,
    lineHeight: 17,
  },
  rowBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  modeChip: {
    flex: 1,
    height: 36,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  modeChipActive: {
    backgroundColor: colors.text,
    borderColor: colors.text,
  },
  modeChipText: {
    color: colors.textMuted,
    fontSize: 12.5,
    fontWeight: "600",
  },
  modeChipTextActive: {
    color: colors.bg,
  },
  ghostBtnLg: {
    height: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  ghostBtnLgText: {
    color: colors.text,
    fontSize: 13.5,
    fontWeight: "600",
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    justifyContent: "center",
    padding: spacing.lg,
  },
  modalCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    padding: spacing.lg,
    gap: 10,
  },
});
