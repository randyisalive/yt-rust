import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyRound, Play, Server, ShieldCheck, UserPlus } from "lucide-react-native";
import { normalizeServerUrl } from "../lib/api";
import { colors, radius, spacing } from "../theme";

interface ConnectServerScreenProps {
  mode: "server" | "account";
  initialUrl: string;
  serverUrl: string | null;
  connecting: boolean;
  error: string | null;
  onConnectServer: (url: string) => void;
  onCreateLocalAccount: () => void;
  onImportCookies: () => void;
  onChangeServer: () => void;
}

export function ConnectServerScreen({
  mode,
  initialUrl,
  serverUrl,
  connecting,
  error,
  onConnectServer,
  onCreateLocalAccount,
  onImportCookies,
  onChangeServer,
}: ConnectServerScreenProps) {
  const [urlInput, setUrlInput] = useState(initialUrl || "http://100.119.160.66:3010");

  return (
    <KeyboardAvoidingView
      style={styles.shell}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
          <View style={styles.logo}>
            <Play size={22} color={colors.white} fill={colors.white} />
          </View>

          <Text style={styles.title}>
            {mode === "server" ? "yt-rust Companion" : "Welcome to yt-rust"}
          </Text>
          <Text style={styles.subtitle}>
            {mode === "server"
              ? "Connect this mobile app to your self-hosted yt-server over Tailscale or local Wi-Fi."
              : `Connected to ${serverUrl}. Choose how you want to sign in:`}
          </Text>

          {mode === "server" ? (
            <>
              <View style={styles.inputRow}>
                <Server size={16} color={colors.textMuted} />
                <TextInput
                  style={styles.input}
                  placeholder="http://100.119.160.66:3010"
                  placeholderTextColor={colors.textSubtle}
                  value={urlInput}
                  onChangeText={setUrlInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
              </View>

              <View style={styles.presets}>
                {["http://100.119.160.66:3010", "http://localhost:3010"].map((preset) => (
                  <Pressable
                    key={preset}
                    style={styles.presetChip}
                    onPress={() => setUrlInput(preset)}
                  >
                    <Text style={styles.presetText}>{preset}</Text>
                  </Pressable>
                ))}
              </View>

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <Pressable
                style={[styles.primaryBtn, connecting && styles.disabled]}
                disabled={connecting || !urlInput.trim()}
                onPress={() => onConnectServer(normalizeServerUrl(urlInput))}
              >
                {connecting ? (
                  <ActivityIndicator size="small" color={colors.bg} />
                ) : (
                  <Text style={styles.primaryBtnText}>Connect to Server</Text>
                )}
              </Pressable>
            </>
          ) : (
            <>
              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <Pressable style={styles.primaryBtn} onPress={onCreateLocalAccount}>
                <UserPlus size={17} color={colors.bg} />
                <Text style={styles.primaryBtnText}>Create Local Account</Text>
              </Pressable>

              <Pressable style={styles.secondaryBtn} onPress={onImportCookies}>
                <KeyRound size={17} color={colors.text} />
                <Text style={styles.secondaryBtnText}>Connect Google Account (Cookies)</Text>
              </Pressable>

              <Pressable style={styles.linkBtn} onPress={onChangeServer}>
                <Text style={styles.linkText}>Change server address</Text>
              </Pressable>
            </>
          )}

          <View style={styles.privacyRow}>
            <ShieldCheck size={14} color={colors.textMuted} />
            <Text style={styles.privacyText}>
              Local accounts stay private on your yt-server with full Home, Subscriptions, History,
              Likes, and Watch Later parity.
            </Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  shell: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    padding: spacing.lg,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    padding: 24,
    alignItems: "center",
  },
  logo: {
    width: 56,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "700",
    textAlign: "center",
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 8,
    marginBottom: 20,
  },
  inputRow: {
    width: "100%",
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.bg,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
  },
  presets: {
    width: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 10,
    marginBottom: 14,
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
  },
  presetText: {
    color: colors.textMuted,
    fontSize: 11.5,
  },
  errorText: {
    width: "100%",
    color: colors.accentText,
    fontSize: 12.5,
    marginBottom: 12,
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
    overflow: "hidden",
  },
  primaryBtn: {
    width: "100%",
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.text,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnText: {
    color: colors.bg,
    fontSize: 15,
    fontWeight: "700",
  },
  secondaryBtn: {
    width: "100%",
    height: 46,
    marginTop: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.bgCard,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  secondaryBtnText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "600",
  },
  linkBtn: {
    marginTop: 14,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  linkText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  disabled: {
    opacity: 0.55,
  },
  privacyRow: {
    marginTop: 22,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    width: "100%",
  },
  privacyText: {
    flex: 1,
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
});
