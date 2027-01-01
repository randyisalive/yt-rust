import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronDown, Crown, Lock, Play, Search, User } from "lucide-react-native";
import { colors, radius, spacing } from "../theme";
import type { Account } from "../types/api";

interface TopBarProps {
  account: Account | null;
  lockEnabled?: boolean;
  onPressBrand: () => void;
  onOpenSearch: () => void;
  onLockNow?: () => void;
  onOpenAccountSwitcher: () => void;
}

export function TopBar({
  account,
  lockEnabled = false,
  onPressBrand,
  onOpenSearch,
  onLockNow,
  onOpenAccountSwitcher,
}: TopBarProps) {
  return (
    <View style={styles.bar}>
      <Pressable style={styles.brandBtn} onPress={onPressBrand} hitSlop={8}>
        <View style={styles.logo}>
          <Play size={13} color={colors.white} fill={colors.white} />
        </View>
        <Text style={styles.brandName}>yt-rust</Text>
      </Pressable>

      <View style={styles.right}>
        <Pressable
          style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          onPress={onOpenSearch}
          accessibilityLabel="Search YouTube"
        >
          <Search size={20} color={colors.text} />
        </Pressable>

        {lockEnabled && onLockNow && (
          <Pressable
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
            onPress={onLockNow}
            accessibilityLabel="Lock app"
          >
            <Lock size={18} color={colors.textMuted} />
          </Pressable>
        )}

        <Pressable
          style={({ pressed }) => [styles.accountPill, pressed && styles.pressed]}
          onPress={onOpenAccountSwitcher}
          accessibilityLabel="Switch account"
        >
          {account?.avatarUrl ? (
            <Image source={{ uri: account.avatarUrl }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback]}>
              <User size={13} color={colors.textMuted} />
            </View>
          )}
          {account?.isLocal && (
            <View style={styles.localPill}>
              <Text style={styles.localPillText}>Local</Text>
            </View>
          )}
          {account?.isPremium && <Crown size={12} color={colors.accentText} />}
          <ChevronDown size={14} color={colors.textMuted} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  brandBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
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
    letterSpacing: -0.3,
  },
  right: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: {
    backgroundColor: colors.bgHover,
  },
  accountPill: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 5,
    paddingRight: 9,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgCard,
  },
  avatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.bgHover,
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  localPill: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radius.pill,
    backgroundColor: colors.blueSoft,
  },
  localPillText: {
    color: colors.blueText,
    fontSize: 9.5,
    fontWeight: "700",
    textTransform: "uppercase",
  },
});
