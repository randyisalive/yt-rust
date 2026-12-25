import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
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
  RotateCcw,
  Server,
  Settings,
  ShieldBan,
  Trash2,
  TvMinimalPlay,
} from "lucide-react-native";
import { formatBytes, formatDuration, formatRate } from "../lib/filters";
import { normalizeServerUrl } from "../lib/api";
import { colors, radius, spacing } from "../theme";
import type { BandwidthStats, MobilePrefs, MutedTopic, UserStats } from "../types/api";

interface StatsAndSettingsScreenProps {
  serverUrl: string;
  stats: UserStats | null;
  bandwidth: BandwidthStats | null;
  loading: boolean;
  prefs: MobilePrefs;
  mutedTopics: MutedTopic[];
  extraBottomPadding: number;
  onRefresh: () => void;
  onResetBandwidth: () => void;
  onUpdatePrefs: (patch: Partial<MobilePrefs>) => void;
  onSaveServerUrl: (url: string) => Promise<void>;
  onAddMutedTopic: (topic: string) => void;
  onRemoveMutedTopic: (topic: string) => void;
  onClearServerCache: () => Promise<void>;
  onOpenChannel: (channelId: string) => void;
}

export function StatsAndSettingsScreen({
  serverUrl,
  stats,
  bandwidth,
  loading,
  prefs,
  mutedTopics,
  extraBottomPadding,
  onRefresh,
  onResetBandwidth,
  onUpdatePrefs,
  onSaveServerUrl,
  onAddMutedTopic,
  onRemoveMutedTopic,
  onClearServerCache,
  onOpenChannel,
}: StatsAndSettingsScreenProps) {
  const [tab, setTab] = useState<"stats" | "settings">("stats");
  const [urlDraft, setUrlDraft] = useState(serverUrl);
  const [urlStatus, setUrlStatus] = useState<string | null>(null);
  const [topicDraft, setTopicDraft] = useState("");
  const [clearing, setClearing] = useState(false);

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
          </View>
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
});
