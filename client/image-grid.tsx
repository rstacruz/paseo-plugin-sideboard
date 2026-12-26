import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Image as RNImage, Platform, Pressable, Text, View } from "react-native";
import { ARTIFACT_BOOKMARK_COLOR } from "../shared/artifact-candidates";
import { sideboardImage, type ImageEntry } from "../shared/contract";
import { imagePinKey } from "../shared/pins";
import { formatRelativeTime } from "../shared/time";
import { asDom, useContextMenu, useHover } from "./dom";

const GRID_GAP = 16;
const GRID_MIN_TILE = 120;
const TILE_MENU_SIZE = 24;

type ThumbState =
  | { status: "loading" }
  | { status: "ready"; dataUrl: string }
  | { status: "error" };

const thumbnailCache = new Map<string, ThumbState>();

function useThumbnail(agentId: string, imagePath: string, enabled: boolean) {
  const loadImage = useRpc(sideboardImage);
  const loadImageRef = useRef(loadImage);
  loadImageRef.current = loadImage;
  const key = `${agentId}|${imagePath}`;
  const [state, setState] = useState<ThumbState>(() => thumbnailCache.get(key) ?? { status: "loading" });

  useEffect(() => {
    if (!enabled) return;
    const cached = thumbnailCache.get(key);
    if (cached) {
      setState(cached);
      return;
    }
    let live = true;
    setState({ status: "loading" });
    void loadImageRef.current({ agentId, path: imagePath })
      .then((result) => {
        const next: ThumbState = result.ok
          ? { status: "ready", dataUrl: result.dataUrl }
          : { status: "error" };
        thumbnailCache.set(key, next);
        if (live) setState(next);
      })
      .catch(() => {
        const next: ThumbState = { status: "error" };
        thumbnailCache.set(key, next);
        if (live) setState(next);
      });
    return () => {
      live = false;
    };
  }, [agentId, imagePath, key, enabled]);

  return state;
}

export function ImageGrid({
  agentId,
  entries,
  width,
  now,
  theme,
  colors,
  compact,
  pinnedSet,
  bookmarkedSet,
  menuOpenPath,
  onOpen,
  onOpenMenu,
}: {
  agentId: string;
  entries: readonly ImageEntry[];
  width: number;
  now: number;
  theme: PluginTheme;
  colors: { hover: string; active: string };
  compact: boolean;
  pinnedSet: ReadonlySet<string>;
  bookmarkedSet: ReadonlySet<string>;
  menuOpenPath: string | null;
  onOpen: (entry: ImageEntry) => void;
  onOpenMenu: (clientX: number, clientY: number, entry: ImageEntry) => void;
}): ReactNode {
  const side = compact ? 14 : 12;
  const columns = Math.max(
    2,
    Math.min(4, Math.floor((width - side * 2 + GRID_GAP) / GRID_MIN_TILE)),
  );
  const tileWidth = Math.max(0, (width - side * 2 - GRID_GAP * (columns - 1)) / columns);

  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        gap: GRID_GAP,
        paddingHorizontal: side,
        paddingTop: 2,
        paddingBottom: 6,
      }}
    >
      {entries.map((entry) => (
        <ImageTile
          key={entry.path}
          agentId={agentId}
          entry={entry}
          width={tileWidth}
          now={now}
          theme={theme}
          pinned={pinnedSet.has(imagePinKey(entry.path))}
          bookmarked={bookmarkedSet.has(imagePinKey(entry.path))}
          menuOpen={menuOpenPath === entry.path}
          onOpen={() => onOpen(entry)}
          onOpenMenu={(clientX, clientY) => onOpenMenu(clientX, clientY, entry)}
        />
      ))}
    </View>
  );
}

function ImageTile({
  agentId,
  entry,
  width,
  now,
  theme,
  pinned,
  bookmarked,
  menuOpen,
  onOpen,
  onOpenMenu,
}: {
  agentId: string;
  entry: ImageEntry;
  width: number;
  now: number;
  theme: PluginTheme;
  pinned: boolean;
  bookmarked: boolean;
  menuOpen: boolean;
  onOpen: () => void;
  onOpenMenu: (clientX: number, clientY: number) => void;
}) {
  const { ref: tileRef, hovered } = useHover();
  const buttonRef = useRef<View | null>(null);
  useContextMenu(tileRef, onOpenMenu);
  const isSvg = /\.svg$/i.test(entry.path);
  const thumb = useThumbnail(agentId, entry.path, !isSvg);
  const timeLabel = formatRelativeTime(entry.lastActivityAt, now);

  return (
    <View ref={tileRef} style={{ width }}>
      <View style={{ position: "relative" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${entry.name}`}
          onPress={onOpen}
          style={{
            width: "100%",
            aspectRatio: 1,
            borderRadius: 8,
            overflow: "hidden",
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface2,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {thumb.status === "ready" && !isSvg ? (
            <RNImage
              source={{ uri: thumb.dataUrl }}
              resizeMode="cover"
              style={{ width: "100%", height: "100%" }}
            />
          ) : (
            <Icon name="Image" size={20} color={theme.colors.foregroundMuted} />
          )}
        </Pressable>
        <Pressable
          ref={buttonRef}
          accessibilityRole="button"
          accessibilityLabel={`More actions for ${entry.name}`}
          hitSlop={{ left: 6, right: 4, bottom: 4 }}
          onPress={(event) => {
            if (Platform.OS === "web") {
              const rect = asDom(buttonRef.current)?.getBoundingClientRect();
              if (rect) {
                onOpenMenu(rect.left, rect.bottom);
                return;
              }
            }
            onOpenMenu(event.nativeEvent.pageX, event.nativeEvent.pageY);
          }}
          style={{
            position: "absolute",
            right: 4,
            bottom: 4,
            width: TILE_MENU_SIZE,
            height: TILE_MENU_SIZE,
            zIndex: 1,
            borderRadius: 5,
            backgroundColor: hovered || menuOpen ? "rgba(0,0,0,0.7)" : "rgba(0,0,0,0.5)",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="MoreHorizontal" size={14} color="#ffffff" />
        </Pressable>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingTop: 3 }}>
        {pinned ? <Icon name="Pin" size={11} color={theme.colors.accent} /> : null}
        {bookmarked ? (
          <Icon name="Bookmark" size={11} color={ARTIFACT_BOOKMARK_COLOR} />
        ) : null}
        <Text
          numberOfLines={1}
          style={{
            flexShrink: 1,
            color: theme.colors.foreground,
            fontSize: 12,
            lineHeight: 16,
          }}
        >
          {entry.name}
        </Text>
        {timeLabel ? (
          <Text
            numberOfLines={1}
            style={{
              marginLeft: "auto",
              flexShrink: 0,
              color: theme.colors.foregroundMuted,
              fontSize: 11,
              lineHeight: 16,
            }}
          >
            {timeLabel}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
