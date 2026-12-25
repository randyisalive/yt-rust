/**
 * Centralized design tokens for yt-rust light theme.
 * Mirrors the CSS custom properties defined in ./theme.css.
 */
export const THEME = {
  mode: "light" as const,
  colors: {
    surface: "#FFFFFF",
    surfaceAlt: "#FAFAFB",
    surfaceHover: "#F5F5F7",
    feedBg: "#F1F1F2",
    border: "#E6E6E8",
    borderStrong: "#D6D6DA",
    textPrimary: "#0F0E17",
    textSecondary: "#5F5F68",
    textMuted: "#9A9AA0",
    accentRed: "#E8354A",
    accentRedHover: "#D32B3F",
    accentRedSoft: "rgba(232, 53, 74, 0.1)",
    accentBlue: "#4FC3F7",
    accentBlueSoft: "rgba(79, 195, 247, 0.16)",
    darkButton: "#0F0E17",
    darkButtonHover: "#22212E",
    darkButtonText: "#FFFFFF",
    overlayDark: "rgba(15, 14, 23, 0.62)",
    overlayPill: "rgba(15, 14, 23, 0.56)",
    overlayWhite: "rgba(255, 255, 255, 0.94)",
    skeletonBase: "#E9E9EC",
    skeletonHighlight: "#F6F6F8",
  },
  fonts: {
    sans: '"Urbanist", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    mono: '"SF Mono", ui-monospace, Menlo, monospace',
  },
  radii: {
    pill: 999,
    card: 14,
    panel: 16,
    control: 10,
    sm: 8,
  },
  shadows: {
    xs: "0 1px 2px rgba(15, 14, 23, 0.04)",
    sm: "0 2px 8px rgba(15, 14, 23, 0.06)",
    md: "0 8px 24px rgba(15, 14, 23, 0.09)",
    lg: "0 16px 40px rgba(15, 14, 23, 0.14)",
  },
  layout: {
    topBarHeight: 86,
    sidebarWidth: 162,
    sidebarCollapsedWidth: 68,
    searchMaxWidth: 408,
    searchHeight: 38,
    categoryRowHeight: 60,
    categoryChipHeight: 31,
    channelRowHeight: 68,
    channelAvatarSize: 39,
    gridColumnGap: 15,
    gridRowGap: 24,
    gridPadding: 22,
    minCardWidth: 250,
    cardAspectRatio: 2.1,
    mobileBottomNavHeight: 60,
  },
} as const;

export type AppTheme = typeof THEME;
