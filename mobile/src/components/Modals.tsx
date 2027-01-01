import { useEffect, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  Ban,
  Bookmark,
  Check,
  Crown,
  Eye,
  EyeOff,
  HardDriveDownload,
  KeyRound,
  LogOut,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TvMinimalPlay,
  User,
  UserPlus,
  X,
} from "lucide-react-native";
import { colors, radius, spacing } from "../theme";
import type { Account, VideoSummary } from "../types/api";

// ---------------------------------------------------------------------------
// Video Action Sheet
// ---------------------------------------------------------------------------
interface VideoActionSheetProps {
  video: VideoSummary | null;
  isWantToWatch: boolean;
  cacheStatus?: string | null;
  canRemoveFromHistory?: boolean;
  onClose: () => void;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  onToggleWatched: (video: VideoSummary, watched: boolean) => void;
  onToggleCacheVideo?: (video: VideoSummary, isCached: boolean) => void;
  onOpenChannel?: (channelId: string) => void;
  onMuteTopic: (video: VideoSummary) => void;
  onReportAi: (video: VideoSummary, report: -1 | 1) => void;
  onRemoveHistory?: (video: VideoSummary) => void;
}

export function VideoActionSheet({
  video,
  isWantToWatch,
  cacheStatus = null,
  canRemoveFromHistory = false,
  onClose,
  onToggleWantToWatch,
  onToggleWatched,
  onToggleCacheVideo,
  onOpenChannel,
  onMuteTopic,
  onReportAi,
  onRemoveHistory,
}: VideoActionSheetProps) {
  if (!video) return null;
  const isWatched = video.percentWatched >= 85;
  const isCached = cacheStatus === "ready" || cacheStatus === "queued" || cacheStatus === "downloading";

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdropBottom} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle} numberOfLines={2}>
            {video.title}
          </Text>
          {video.channelTitle ? (
            <Text style={styles.sheetSubtitle} numberOfLines={1}>
              {video.channelTitle}
            </Text>
          ) : null}

          <View style={styles.sheetList}>
            <Pressable
              style={({ pressed }) => [styles.sheetItem, pressed && styles.pressed]}
              onPress={() => {
                onClose();
                onToggleWantToWatch(video, !isWantToWatch);
              }}
            >
              <Bookmark
                size={18}
                color={isWantToWatch ? colors.accentText : colors.text}
                fill={isWantToWatch ? colors.accentText : "none"}
              />
              <Text style={[styles.sheetItemText, isWantToWatch && { color: colors.accentText }]}>
                {isWantToWatch ? "Remove from Want to Watch" : "Save to Want to Watch"}
              </Text>
            </Pressable>

            {onToggleCacheVideo && (
              <Pressable
                style={({ pressed }) => [styles.sheetItem, pressed && styles.pressed]}
                onPress={() => {
                  onClose();
                  onToggleCacheVideo(video, isCached);
                }}
              >
                <HardDriveDownload
                  size={18}
                  color={isCached ? colors.accentText : colors.green}
                />
                <Text
                  style={[
                    styles.sheetItemText,
                    { color: isCached ? colors.accentText : colors.text },
                  ]}
                >
                  {isCached ? "Remove from Local Cache" : "Download to Local Cache"}
                </Text>
              </Pressable>
            )}

            <Pressable
              style={({ pressed }) => [styles.sheetItem, pressed && styles.pressed]}
              onPress={() => {
                onClose();
                onToggleWatched(video, !isWatched);
              }}
            >
              {isWatched ? (
                <EyeOff size={18} color={colors.text} />
              ) : (
                <Eye size={18} color={colors.text} />
              )}
              <Text style={styles.sheetItemText}>
                {isWatched ? "Mark as unwatched" : "Mark as watched"}
              </Text>
            </Pressable>

            {video.channelId && onOpenChannel && (
              <Pressable
                style={({ pressed }) => [styles.sheetItem, pressed && styles.pressed]}
                onPress={() => {
                  onClose();
                  onOpenChannel(video.channelId!);
                }}
              >
                <TvMinimalPlay size={18} color={colors.text} />
                <Text style={styles.sheetItemText}>Open channel</Text>
              </Pressable>
            )}

            <Pressable
              style={({ pressed }) => [styles.sheetItem, pressed && styles.pressed]}
              onPress={() => {
                onClose();
                onMuteTopic(video);
              }}
            >
              <Ban size={18} color={colors.text} />
              <Text style={styles.sheetItemText}>Don&apos;t recommend this topic</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [styles.sheetItem, pressed && styles.pressed]}
              onPress={() => {
                onClose();
                onReportAi(video, video.isAiGenerated ? -1 : 1);
              }}
            >
              {video.isAiGenerated ? (
                <ShieldCheck size={18} color={colors.green} />
              ) : (
                <ShieldAlert size={18} color={colors.amber} />
              )}
              <Text
                style={[
                  styles.sheetItemText,
                  { color: video.isAiGenerated ? colors.green : colors.amber },
                ]}
              >
                {video.isAiGenerated ? "Mark as Not AI" : "Report as AI-generated"}
              </Text>
            </Pressable>

            {canRemoveFromHistory && onRemoveHistory && (
              <Pressable
                style={({ pressed }) => [styles.sheetItem, pressed && styles.pressed]}
                onPress={() => {
                  onClose();
                  onRemoveHistory(video);
                }}
              >
                <Trash2 size={18} color={colors.accentText} />
                <Text style={[styles.sheetItemText, { color: colors.accentText }]}>
                  Remove from history
                </Text>
              </Pressable>
            )}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Account Switcher Modal
// ---------------------------------------------------------------------------
interface AccountSwitcherModalProps {
  open: boolean;
  serverUrl: string;
  account: Account | null;
  accounts: Account[];
  onClose: () => void;
  onSwitchAccount: (id: string) => void;
  onRemoveAccount: (id: string) => void;
  onCreateLocal: () => void;
  onImportCookies: () => void;
  onChangeServer: () => void;
  onSignOut: () => void;
}

export function AccountSwitcherModal({
  open,
  serverUrl,
  account,
  accounts,
  onClose,
  onSwitchAccount,
  onRemoveAccount,
  onCreateLocal,
  onImportCookies,
  onChangeServer,
  onSignOut,
}: AccountSwitcherModalProps) {
  if (!open) return null;
  const list = accounts.length > 0 ? accounts : account ? [account] : [];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdropCenter} onPress={onClose}>
        <Pressable style={styles.dialog} onPress={() => {}}>
          <View style={styles.dialogHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.dialogTitle}>Accounts ({list.length})</Text>
              <Text style={styles.dialogSubtitle} numberOfLines={1}>
                {serverUrl}
              </Text>
            </View>
            <Pressable style={styles.iconBtn} onPress={onClose}>
              <X size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView style={{ maxHeight: 230 }}>
            {list.map((acc) => {
              const active = acc.id === account?.id;
              return (
                <View key={acc.id} style={[styles.accountRow, active && styles.accountRowActive]}>
                  <Pressable
                    style={styles.accountMain}
                    onPress={() => {
                      onClose();
                      if (!active) onSwitchAccount(acc.id);
                    }}
                  >
                    {acc.avatarUrl ? (
                      <Image source={{ uri: acc.avatarUrl }} style={styles.accAvatar} />
                    ) : (
                      <View style={[styles.accAvatar, styles.accAvatarFallback]}>
                        <User size={15} color={colors.textMuted} />
                      </View>
                    )}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={styles.accNameRow}>
                        <Text style={styles.accName} numberOfLines={1}>
                          {acc.displayName}
                        </Text>
                        {acc.isLocal && (
                          <View style={styles.localBadge}>
                            <Text style={styles.localBadgeText}>Local</Text>
                          </View>
                        )}
                        {acc.isPremium && <Crown size={12} color={colors.accentText} />}
                      </View>
                      <Text style={styles.accHandle} numberOfLines={1}>
                        {acc.handle ?? acc.id}
                      </Text>
                    </View>
                    {active && <Check size={16} color={colors.green} />}
                  </Pressable>
                  {list.length > 1 && (
                    <Pressable
                      style={styles.trashBtn}
                      onPress={() => {
                        onClose();
                        onRemoveAccount(acc.id);
                      }}
                    >
                      <Trash2 size={15} color={colors.textMuted} />
                    </Pressable>
                  )}
                </View>
              );
            })}
          </ScrollView>

          <View style={styles.divider} />

          <Pressable
            style={({ pressed }) => [styles.sheetItem, pressed && styles.pressed]}
            onPress={() => {
              onClose();
              onCreateLocal();
            }}
          >
            <UserPlus size={17} color={colors.blueText} />
            <Text style={styles.sheetItemText}>Create local account</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.sheetItem, pressed && styles.pressed]}
            onPress={() => {
              onClose();
              onImportCookies();
            }}
          >
            <KeyRound size={17} color={colors.text} />
            <Text style={styles.sheetItemText}>Connect Google account (cookies)</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.sheetItem, pressed && styles.pressed]}
            onPress={() => {
              onClose();
              onChangeServer();
            }}
          >
            <Server size={17} color={colors.text} />
            <Text style={styles.sheetItemText}>Switch yt-server address</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.sheetItem, pressed && styles.pressed]}
            onPress={() => {
              onClose();
              onSignOut();
            }}
          >
            <LogOut size={17} color={colors.accentText} />
            <Text style={[styles.sheetItemText, { color: colors.accentText }]}>
              Sign out of all accounts
            </Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Create Local Account Modal
// ---------------------------------------------------------------------------
interface CreateLocalAccountModalProps {
  open: boolean;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (params: {
    displayName: string;
    handle: string | null;
    avatarUrl: string | null;
  }) => void;
}

export function CreateLocalAccountModal({
  open,
  loading,
  error,
  onClose,
  onSubmit,
}: CreateLocalAccountModalProps) {
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");

  useEffect(() => {
    if (!open) {
      setName("");
      setHandle("");
      setAvatarUrl("");
    }
  }, [open]);

  if (!open) return null;
  const trimmed = name.trim();
  const initial = (trimmed || "U").slice(0, 1).toUpperCase();

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdropCenter}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.dialog}>
          <View style={styles.dialogHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.dialogTitle}>Create Local Account</Text>
              <Text style={styles.dialogSubtitle}>
                Isolated Home, Subscriptions, History, Likes &amp; Stats stored on your server.
              </Text>
            </View>
            <Pressable style={styles.iconBtn} onPress={onClose}>
              <X size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          <View style={styles.localPreview}>
            {avatarUrl.trim() ? (
              <Image source={{ uri: avatarUrl.trim() }} style={styles.localAvatarLg} />
            ) : (
              <View style={[styles.localAvatarLg, styles.localAvatarFallback]}>
                <Text style={styles.localAvatarText}>{initial}</Text>
              </View>
            )}
            <View style={{ flex: 1 }}>
              <View style={styles.accNameRow}>
                <Text style={styles.accName}>{trimmed || "Your Name"}</Text>
                <View style={styles.localBadge}>
                  <Text style={styles.localBadgeText}>Local</Text>
                </View>
              </View>
              <Text style={styles.accHandle}>
                {handle.trim()
                  ? handle.trim().startsWith("@")
                    ? handle.trim()
                    : `@${handle.trim()}`
                  : `@${(trimmed || "user").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              </Text>
            </View>
          </View>

          <Text style={styles.fieldLabel}>Display name *</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Alex"
            placeholderTextColor={colors.textSubtle}
            value={name}
            onChangeText={setName}
            maxLength={50}
            autoFocus
          />

          <Text style={styles.fieldLabel}>Handle (optional)</Text>
          <TextInput
            style={styles.input}
            placeholder="@alex"
            placeholderTextColor={colors.textSubtle}
            value={handle}
            onChangeText={setHandle}
            autoCapitalize="none"
            maxLength={32}
          />

          <Text style={styles.fieldLabel}>Avatar URL (optional)</Text>
          <TextInput
            style={styles.input}
            placeholder="https://example.com/avatar.png"
            placeholderTextColor={colors.textSubtle}
            value={avatarUrl}
            onChangeText={setAvatarUrl}
            autoCapitalize="none"
            keyboardType="url"
          />

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <View style={styles.dialogActions}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.primaryBtn, (!trimmed || loading) && styles.btnDisabled]}
              disabled={!trimmed || loading}
              onPress={() =>
                onSubmit({
                  displayName: trimmed,
                  handle: handle.trim() || null,
                  avatarUrl: avatarUrl.trim() || null,
                })
              }
            >
              <Text style={styles.primaryBtnText}>{loading ? "Creating..." : "Create Account"}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Import Google Cookies Modal
// ---------------------------------------------------------------------------
interface ImportCookiesModalProps {
  open: boolean;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (cookieHeader: string) => void;
}

export function ImportCookiesModal({
  open,
  loading,
  error,
  onClose,
  onSubmit,
}: ImportCookiesModalProps) {
  const [text, setText] = useState("");

  useEffect(() => {
    if (!open) setText("");
  }, [open]);

  if (!open) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdropCenter}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.dialog}>
          <View style={styles.dialogHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.dialogTitle}>Connect Google Account</Text>
              <Text style={styles.dialogSubtitle}>
                Paste the YouTube Cookie header from browser DevTools. Stored privately on your
                yt-server (/data/sessions.json).
              </Text>
            </View>
            <Pressable style={styles.iconBtn} onPress={onClose}>
              <X size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="SAPISID=...; SID=...; HSID=...; SSID=..."
            placeholderTextColor={colors.textSubtle}
            value={text}
            onChangeText={setText}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
          />

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <View style={styles.dialogActions}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.primaryBtn, (!text.trim() || loading) && styles.btnDisabled]}
              disabled={!text.trim() || loading}
              onPress={() => onSubmit(text.trim())}
            >
              <Text style={styles.primaryBtnText}>{loading ? "Connecting..." : "Save Account"}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Switch Video Confirmation Modal
// ---------------------------------------------------------------------------
interface SwitchVideoModalProps {
  currentVideo: VideoSummary | null;
  nextVideo: VideoSummary | null;
  onCancel: () => void;
  onConfirm: (dontAskAgain: boolean) => void;
}

export function SwitchVideoModal({
  currentVideo,
  nextVideo,
  onCancel,
  onConfirm,
}: SwitchVideoModalProps) {
  const [dontAsk, setDontAsk] = useState(false);

  useEffect(() => {
    if (!nextVideo) setDontAsk(false);
  }, [nextVideo]);

  if (!currentVideo || !nextVideo) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.backdropCenter} onPress={onCancel}>
        <Pressable style={styles.dialog} onPress={() => {}}>
          <Text style={styles.dialogTitle}>Switch playing video?</Text>
          <Text style={styles.dialogSubtitle}>
            Replace &ldquo;{currentVideo.title}&rdquo; with:
          </Text>
          <View style={styles.switchNextCard}>
            {nextVideo.thumbnailUrl ? (
              <Image source={{ uri: nextVideo.thumbnailUrl }} style={styles.switchThumb} />
            ) : null}
            <View style={{ flex: 1 }}>
              <Text style={styles.accName} numberOfLines={2}>
                {nextVideo.title}
              </Text>
              <Text style={styles.accHandle} numberOfLines={1}>
                {nextVideo.channelTitle}
              </Text>
            </View>
          </View>

          <Pressable style={styles.checkboxRow} onPress={() => setDontAsk((v) => !v)}>
            <View style={[styles.checkbox, dontAsk && styles.checkboxChecked]}>
              {dontAsk && <Check size={12} color={colors.white} strokeWidth={3} />}
            </View>
            <Text style={styles.sheetSubtitle}>Don&apos;t ask again</Text>
          </Pressable>

          <View style={styles.dialogActions}>
            <Pressable style={styles.secondaryBtn} onPress={onCancel}>
              <Text style={styles.secondaryBtnText}>Keep playing</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={() => onConfirm(dontAsk)}>
              <Text style={styles.primaryBtnText}>Play new</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdropBottom: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.68)",
  },
  backdropCenter: {
    flex: 1,
    justifyContent: "center",
    padding: spacing.lg,
    backgroundColor: "rgba(0,0,0,0.72)",
  },
  sheet: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: 10,
    paddingBottom: 28,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#444",
    alignSelf: "center",
    marginBottom: 14,
  },
  sheetTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
  sheetSubtitle: {
    color: colors.textMuted,
    fontSize: 12.5,
    marginTop: 2,
  },
  sheetList: {
    marginTop: 12,
    gap: 2,
  },
  sheetItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
  },
  sheetItemText: {
    color: colors.text,
    fontSize: 14.5,
    fontWeight: "500",
  },
  pressed: {
    backgroundColor: colors.bgHover,
  },
  dialog: {
    backgroundColor: colors.bgElevated,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: 8,
  },
  dialogHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 4,
  },
  dialogTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "700",
  },
  dialogSubtitle: {
    color: colors.textMuted,
    fontSize: 12.5,
    marginTop: 2,
    lineHeight: 17,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  accountRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.sm,
    paddingRight: 4,
    marginBottom: 4,
  },
  accountRowActive: {
    backgroundColor: colors.bgHover,
  },
  accountMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  accAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.bgCard,
  },
  accAvatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  accNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  accName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "600",
    flexShrink: 1,
  },
  accHandle: {
    color: colors.textMuted,
    fontSize: 12,
  },
  localBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.pill,
    backgroundColor: colors.blueSoft,
  },
  localBadgeText: {
    color: colors.blueText,
    fontSize: 9.5,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  trashBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 6,
  },
  localPreview: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    marginBottom: 4,
  },
  localAvatarLg: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  localAvatarFallback: {
    backgroundColor: "#2563eb",
    alignItems: "center",
    justifyContent: "center",
  },
  localAvatarText: {
    color: colors.white,
    fontSize: 18,
    fontWeight: "700",
  },
  fieldLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 4,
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
  textArea: {
    height: 110,
    paddingTop: 10,
    textAlignVertical: "top",
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    fontSize: 12.5,
  },
  errorText: {
    color: colors.accentText,
    fontSize: 12.5,
    marginTop: 2,
  },
  dialogActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 8,
  },
  primaryBtn: {
    paddingHorizontal: 16,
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
  secondaryBtn: {
    paddingHorizontal: 14,
    height: 42,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "600",
  },
  btnDisabled: {
    opacity: 0.45,
  },
  switchNextCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    marginVertical: 4,
  },
  switchThumb: {
    width: 96,
    height: 54,
    borderRadius: 7,
    backgroundColor: colors.bg,
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: colors.borderLight,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxChecked: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
});
