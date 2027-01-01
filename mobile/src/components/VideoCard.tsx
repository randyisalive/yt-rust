import { memo } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { Bookmark, Check, Clock, HardDriveDownload, MoreVertical, Radio } from "lucide-react-native";
import { formatViewCount } from "../lib/filters";
import { colors, radius, spacing } from "../theme";
import type { VideoSummary } from "../types/api";

interface VideoCardProps {
  video: VideoSummary;
  isWantToWatch?: boolean;
  cacheStatus?: string | null;
  onSelect: (video: VideoSummary) => void;
  onOpenChannel?: (channelId: string) => void;
  onOpenMenu?: (video: VideoSummary) => void;
}

export const VideoCard = memo(function VideoCard({
  video,
  isWantToWatch = false,
  cacheStatus = null,
  onSelect,
  onOpenChannel,
  onOpenMenu,
}: VideoCardProps) {
  const isWatched = video.percentWatched >= 85;
  const views = formatViewCount(video.viewCountText);
  const metaParts = [video.channelTitle, views].filter(Boolean);
  const isCachedReady = cacheStatus === "ready";
  const isCaching = cacheStatus === "queued" || cacheStatus === "downloading";

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={() => onSelect(video)}
    >
      <View style={styles.thumbWrap}>
        {video.thumbnailUrl ? (
          <Image source={{ uri: video.thumbnailUrl }} style={styles.thumb} resizeMode="cover" />
        ) : (
          <View style={[styles.thumb, styles.thumbPlaceholder]} />
        )}

        {isWatched && (
          <View style={styles.watchedBadge}>
            <Check size={10} color={colors.green} strokeWidth={3} />
            <Text style={styles.watchedText}>Watched</Text>
          </View>
        )}

        {isWantToWatch && !isWatched && (
          <View style={styles.savedBadge}>
            <Bookmark size={10} color={colors.white} fill={colors.white} />
            <Text style={styles.savedText}>Saved</Text>
          </View>
        )}

        {(isCachedReady || isCaching) && (
          <View
            style={[
              styles.cachedBadge,
              isCaching && styles.cachingBadge,
              (isWatched || isWantToWatch) && { top: 30 },
            ]}
          >
            <HardDriveDownload size={10} color={isCachedReady ? colors.green : colors.blueText} />
            <Text style={[styles.cachedText, isCaching && { color: colors.blueText }]}>
              {isCachedReady ? "Cached" : "Caching…"}
            </Text>
          </View>
        )}

        {video.isAiGenerated && (
          <View style={styles.aiBadge}>
            <Text style={styles.aiText}>AI</Text>
          </View>
        )}

        {video.isLive ? (
          <View style={[styles.durationBadge, styles.liveBadge]}>
            <Radio size={10} color={colors.white} />
            <Text style={styles.durationText}>LIVE</Text>
          </View>
        ) : video.durationText ? (
          <View style={styles.durationBadge}>
            <Text style={styles.durationText}>{video.durationText}</Text>
          </View>
        ) : null}

        {video.percentWatched > 0 && (
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.min(100, Math.max(2, video.percentWatched))}%` },
              ]}
            />
          </View>
        )}
      </View>

      <View style={styles.infoRow}>
        <Pressable
          onPress={() => {
            if (video.channelId && onOpenChannel) onOpenChannel(video.channelId);
          }}
          hitSlop={6}
        >
          {video.channelAvatarUrl ? (
            <Image source={{ uri: video.channelAvatarUrl }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback]}>
              <Text style={styles.avatarInitial}>
                {(video.channelTitle ?? "Y").slice(0, 1).toUpperCase()}
              </Text>
            </View>
          )}
        </Pressable>

        <View style={styles.textCol}>
          <Text style={styles.title} numberOfLines={2}>
            {video.title}
          </Text>
          {metaParts.length > 0 && (
            <Text style={styles.meta} numberOfLines={1}>
              {metaParts.join(" · ")}
            </Text>
          )}
          {video.publishedText ? (
            <View style={styles.publishedRow}>
              <Clock size={11} color={colors.textSubtle} />
              <Text style={styles.publishedText} numberOfLines={1}>
                {video.publishedText}
              </Text>
            </View>
          ) : null}
        </View>

        {onOpenMenu && (
          <Pressable
            style={({ pressed }) => [styles.menuBtn, pressed && styles.menuBtnPressed]}
            onPress={() => onOpenMenu(video)}
            hitSlop={8}
            accessibilityLabel="More actions"
          >
            <MoreVertical size={18} color={colors.textMuted} />
          </Pressable>
        )}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    marginBottom: 18,
  },
  cardPressed: {
    opacity: 0.86,
  },
  thumbWrap: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: colors.bgCard,
  },
  thumb: {
    width: "100%",
    height: "100%",
  },
  thumbPlaceholder: {
    backgroundColor: colors.bgHover,
  },
  watchedBadge: {
    position: "absolute",
    left: 8,
    top: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: "rgba(0,0,0,0.82)",
  },
  watchedText: {
    color: colors.green,
    fontSize: 10,
    fontWeight: "700",
  },
  savedBadge: {
    position: "absolute",
    left: 8,
    top: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: "rgba(255,0,51,0.9)",
  },
  savedText: {
    color: colors.white,
    fontSize: 10,
    fontWeight: "700",
  },
  cachedBadge: {
    position: "absolute",
    left: 8,
    top: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: "rgba(0,0,0,0.82)",
  },
  cachingBadge: {
    backgroundColor: "rgba(23,37,84,0.9)",
  },
  cachedText: {
    color: colors.green,
    fontSize: 10,
    fontWeight: "700",
  },
  publishedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  publishedText: {
    color: colors.textSubtle,
    fontSize: 11.5,
  },
  aiBadge: {
    position: "absolute",
    right: 8,
    top: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: "rgba(245,158,11,0.92)",
  },
  aiText: {
    color: "#111",
    fontSize: 10,
    fontWeight: "800",
  },
  durationBadge: {
    position: "absolute",
    right: 8,
    bottom: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: "rgba(0,0,0,0.84)",
  },
  liveBadge: {
    backgroundColor: colors.accent,
  },
  durationText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: "700",
  },
  progressTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 4,
    backgroundColor: "rgba(255,255,255,0.25)",
  },
  progressFill: {
    height: "100%",
    backgroundColor: colors.accent,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingTop: 10,
    paddingHorizontal: spacing.xs,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.bgHover,
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
  textCol: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    color: colors.text,
    fontSize: 14.5,
    fontWeight: "600",
    lineHeight: 19,
  },
  meta: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 3,
  },
  menuBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  menuBtnPressed: {
    backgroundColor: colors.bgHover,
  },
});
