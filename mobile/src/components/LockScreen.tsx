import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Delete, Eye, EyeOff, Lock, Play, Server } from "lucide-react-native";
import { colors, radius, spacing } from "../theme";

interface LockScreenProps {
  mode: "pin" | "password" | string;
  serverUrl: string;
  unlocking: boolean;
  error: string | null;
  onUnlock: (secret: string) => Promise<void>;
  onChangeServer: () => void;
}

const PIN_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"] as const;

export function LockScreen({
  mode,
  serverUrl,
  unlocking,
  error,
  onUnlock,
  onChangeServer,
}: LockScreenProps) {
  const isPin = mode === "pin";
  const [value, setValue] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const submit = async (secret: string) => {
    if (!secret.trim() || unlocking) return;
    try {
      await onUnlock(secret);
      setValue("");
    } catch {
      if (isPin) setValue("");
    }
  };

  const handleKey = (k: string) => {
    if (unlocking) return;
    if (k === "del") {
      setValue((prev) => prev.slice(0, -1));
      return;
    }
    if (k === "") return;
    setValue((prev) => (prev.length < 8 ? prev + k : prev));
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.card}>
        <View style={styles.brandRow}>
          <View style={styles.logo}>
            <Play size={14} color={colors.white} fill={colors.white} />
          </View>
          <Text style={styles.brandName}>yt-rust</Text>
        </View>

        <View style={styles.iconCircle}>
          <Lock size={24} color={colors.accentText} />
        </View>

        <Text style={styles.title}>App Locked</Text>
        <Text style={styles.subtitle}>
          Enter your {isPin ? "PIN" : "password"} to access {serverUrl}
        </Text>

        {isPin ? (
          <View style={styles.pinWrap}>
            <View style={styles.dotsRow}>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => {
                const showSlot = idx < Math.max(4, value.length);
                if (!showSlot) return null;
                return (
                  <View
                    key={idx}
                    style={[styles.dot, idx < value.length && styles.dotFilled]}
                  />
                );
              })}
            </View>

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <View style={styles.keypad}>
              {PIN_KEYS.map((k, idx) => {
                if (k === "") return <View key={`e-${idx}`} style={styles.keyEmpty} />;
                return (
                  <Pressable
                    key={k}
                    style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
                    onPress={() => handleKey(k)}
                    accessibilityLabel={k === "del" ? "Backspace" : k}
                  >
                    {k === "del" ? (
                      <Delete size={22} color={colors.text} />
                    ) : (
                      <Text style={styles.keyText}>{k}</Text>
                    )}
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              style={[
                styles.primaryBtn,
                (value.length < 4 || unlocking) && styles.btnDisabled,
              ]}
              disabled={value.length < 4 || unlocking}
              onPress={() => void submit(value)}
            >
              {unlocking ? (
                <ActivityIndicator size="small" color={colors.bg} />
              ) : (
                <Text style={styles.primaryBtnText}>Unlock</Text>
              )}
            </Pressable>
          </View>
        ) : (
          <View style={styles.pwWrap}>
            <View style={styles.inputRow}>
              <TextInput
                style={styles.input}
                placeholder="Enter password"
                placeholderTextColor={colors.textSubtle}
                value={value}
                onChangeText={setValue}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={() => void submit(value)}
                autoFocus
              />
              <Pressable
                style={styles.eyeBtn}
                onPress={() => setShowPassword((v) => !v)}
                hitSlop={6}
              >
                {showPassword ? (
                  <EyeOff size={18} color={colors.textMuted} />
                ) : (
                  <Eye size={18} color={colors.textMuted} />
                )}
              </Pressable>
            </View>

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <Pressable
              style={[styles.primaryBtn, (!value.trim() || unlocking) && styles.btnDisabled]}
              disabled={!value.trim() || unlocking}
              onPress={() => void submit(value)}
            >
              {unlocking ? (
                <ActivityIndicator size="small" color={colors.bg} />
              ) : (
                <Text style={styles.primaryBtnText}>Unlock</Text>
              )}
            </Pressable>
          </View>
        )}

        <Pressable style={styles.switchServerBtn} onPress={onChangeServer}>
          <Server size={14} color={colors.textMuted} />
          <Text style={styles.switchServerText}>Switch yt-server address</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    justifyContent: "center",
    padding: spacing.xl,
  },
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    padding: spacing.xl,
    alignItems: "center",
    gap: 10,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  logo: {
    width: 28,
    height: 20,
    borderRadius: 6,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  brandName: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "700",
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.accentSoft,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  title: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "700",
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: "center",
    lineHeight: 18,
  },
  pinWrap: {
    width: "100%",
    alignItems: "center",
    gap: 14,
    marginTop: 8,
  },
  dotsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    minHeight: 20,
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.borderLight,
    backgroundColor: "transparent",
  },
  dotFilled: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  keypad: {
    width: "100%",
    maxWidth: 270,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 12,
  },
  key: {
    width: "30%",
    height: 54,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
    alignItems: "center",
    justifyContent: "center",
  },
  keyEmpty: {
    width: "30%",
    height: 54,
  },
  keyPressed: {
    backgroundColor: colors.bgHover,
  },
  keyText: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "600",
  },
  pwWrap: {
    width: "100%",
    gap: 12,
    marginTop: 10,
  },
  inputRow: {
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    paddingHorizontal: 12,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
  },
  eyeBtn: {
    padding: 4,
  },
  errorText: {
    color: colors.accentText,
    fontSize: 12.5,
    textAlign: "center",
  },
  primaryBtn: {
    width: "100%",
    height: 46,
    borderRadius: radius.pill,
    backgroundColor: colors.text,
    alignItems: "center",
    justifyContent: "center",
  },
  btnDisabled: {
    opacity: 0.45,
  },
  primaryBtnText: {
    color: colors.bg,
    fontSize: 15,
    fontWeight: "700",
  },
  switchServerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  switchServerText: {
    color: colors.textMuted,
    fontSize: 12.5,
    fontWeight: "500",
  },
});
