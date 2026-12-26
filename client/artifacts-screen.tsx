import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import {
  openExternalUrl,
  usePaseo,
  useRpc,
  useSettings,
  useSubscription,
  useWorkspace,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import {
  copyText,
  Icon,
  Loading,
  Modal,
  ScrollView,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, Text, View, type TextStyle } from "react-native";
import {
  ARTIFACT_LINKS_GROUP,
  ARTIFACT_NO_WORKSPACE_GROUP,
  artifactLocation,
  artifactOpenDirectory,
  artifactSourceLabel,
  artifactWorkspaceGroup,
  groupArtifacts,
  isFileArtifactKind,
  type ArtifactGroupSection,
} from "../shared/artifacts";
import {
  artifactRemove,
  artifactsCheck,
  artifactsWatch,
  sideboardPrefsSettings,
  type ArtifactEntry,
  type ArtifactGroup,
  type ArtifactKind,
  type ArtifactSort,
} from "../shared/contract";
import { formatRelativeTime } from "../shared/time";
import { asDom, useHover } from "./dom";

const WATCH_INPUT = {};

const ROW_MENU_WIDTH = 208;
const ROW_MENU_ITEM_HEIGHT = 36;
const ROW_MENU_PADDING = 4;
const ROW_MENU_DIVIDER_HEIGHT = 9;
const CARD_GAP = 12;
const CARD_PADDING = 12;
const CARD_ICON_SIZE = 44;
const CARD_ICON_SIZE_COMPACT = 32;
const CARD_ICON_GLYPH_SIZE = 20;
const CARD_ICON_GLYPH_SIZE_COMPACT = 16;
const CARD_MENU_SIZE = 28;
const CARD_MENU_ICON_SIZE = 15;
const WEB_TITLE_BALANCE =
  Platform.OS === "web" ? ({ textWrap: "balance" } as TextStyle) : undefined;

type ToolbarMenu = "group" | "sort";

const GROUP_OPTIONS: readonly { value: ArtifactGroup; label: string }[] = [
  { value: "date", label: "Date" },
  { value: "folder", label: "Folder" },
  { value: "workspace", label: "Workspace" },
];

const SORT_OPTIONS: readonly { value: ArtifactSort; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "title", label: "Title A–Z" },
];

const KIND_LABELS: Readonly<Record<ArtifactKind, string>> = {
  file: "File",
  image: "Image",
  pullRequest: "Pull request",
  ticket: "Ticket",
  link: "Link",
};

const KIND_ICONS: Readonly<Record<ArtifactKind, string>> = {
  file: "FileText",
  image: "Image",
  pullRequest: "GitPullRequest",
  ticket: "CircleDot",
  link: "Link",
};

function createStyles(theme: PluginTheme, compact: boolean): Record<string, TextStyle> {
  const colors = theme.colors;
  return {
    screen: { flex: 1, position: "relative", backgroundColor: colors.surface0 },
    header: {
      paddingHorizontal: compact ? 14 : 20,
      paddingTop: compact ? 12 : 16,
      paddingBottom: 10,
      gap: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
    title: {
      color: colors.foreground,
      fontSize: 24,
      lineHeight: 30,
      fontWeight: "700",
    },
    searchWrap: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      height: 36,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface1,
    },
    searchInput: {
      flex: 1,
      minWidth: 0,
      color: colors.foreground,
      fontSize: 13,
      lineHeight: 18,
      paddingVertical: 0,
    },
    toolbar: {
      paddingHorizontal: compact ? 14 : 20,
      paddingVertical: 10,
      gap: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.surface0,
      zIndex: 60,
    },
    toolbarRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
    dropdownWrap: { position: "relative" },
    compactControlWrap: { flex: 1, minWidth: 0 },
    controlButton: {
      height: 30,
      borderRadius: 7,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface1,
      paddingHorizontal: 10,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minWidth: 0,
    },
    compactControlButton: { alignSelf: "stretch" },
    controlButtonPressed: { backgroundColor: colors.surface2, borderColor: colors.accent },
    controlText: {
      color: colors.foreground,
      fontSize: 12,
      lineHeight: 16,
      fontWeight: "500",
      flex: 1,
      minWidth: 0,
    },
    dropdownMenu: {
      position: "absolute",
      top: 34,
      right: 0,
      minWidth: 160,
      backgroundColor: colors.surface1,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 9,
      padding: 4,
      zIndex: 70,
      boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
    },
    menuItem: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      paddingHorizontal: 8,
      paddingVertical: compact ? 9 : 6,
      borderRadius: 6,
    },
    menuItemSelected: { backgroundColor: colors.surface2 },
    menuItemPressed: { backgroundColor: colors.surface2 },
    menuItemText: {
      color: colors.foreground,
      fontSize: compact ? 13 : 12.5,
      lineHeight: 17,
    },
    menuItemTextSelected: { color: colors.foreground, fontWeight: "600" },
    menuItemCheck: { color: colors.accent, fontSize: 12, lineHeight: 14 },
    menuScrim: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 40,
      backgroundColor: "transparent",
    },
    rowMenu: {
      position: "absolute",
      width: ROW_MENU_WIDTH,
      padding: ROW_MENU_PADDING,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface1,
      zIndex: 70,
      boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
    },
    rowMenuItem: {
      minHeight: ROW_MENU_ITEM_HEIGHT,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 8,
      paddingVertical: compact ? 10 : 6,
      borderRadius: 6,
    },
    rowMenuItemPressed: { backgroundColor: colors.surface2 },
    rowMenuItemText: {
      color: colors.foreground,
      fontSize: compact ? 14 : 13,
      lineHeight: 18,
    },
    rowMenuDivider: {
      height: 1,
      marginVertical: 4,
      marginHorizontal: 4,
      backgroundColor: colors.border,
    },
    modalSheetContent: {
      paddingHorizontal: 8,
      paddingTop: 6,
      paddingBottom: 12,
      gap: 4,
    },
    body: { flex: 1 },
    listContent: {
      paddingHorizontal: compact ? 14 : 20,
      paddingTop: 12,
      paddingBottom: compact ? 24 : 32,
    },
    shelf: { marginBottom: compact ? 16 : 20 },
    groupHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 4,
      paddingTop: 4,
      paddingBottom: 8,
    },
    groupLabel: {
      color: colors.foregroundMuted,
      fontSize: 12,
      lineHeight: 16,
      fontWeight: "600",
      flex: 1,
    },
    groupDetail: {
      fontWeight: "400",
    },
    shelfGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "flex-start",
      gap: CARD_GAP,
    },
    card: {
      position: "relative",
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      backgroundColor: colors.surface1,
      padding: CARD_PADDING,
      flexGrow: 0,
      flexShrink: 0,
    },
    cardHovered: { backgroundColor: colors.surface2 },
    cardMain: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: CARD_PADDING,
    },
    cardIcon: {
      width: compact ? CARD_ICON_SIZE_COMPACT : CARD_ICON_SIZE,
      height: compact ? CARD_ICON_SIZE_COMPACT : CARD_ICON_SIZE,
      borderRadius: compact ? 10 : 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface2,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    cardIconMissing: {
      borderColor: colors.statusWarning,
      backgroundColor: colors.surface1,
    },
    cardBody: { flex: 1, minWidth: 0, gap: 4 },
    cardEyebrowRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minWidth: 0,
      paddingRight: 32,
    },
    cardEyebrow: {
      color: colors.foregroundMuted,
      fontSize: 11,
      lineHeight: 16,
      fontWeight: "600",
      flexShrink: 1,
    },
    missingChip: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.statusWarning,
      paddingHorizontal: 6,
      paddingVertical: 1,
      flexShrink: 0,
    },
    missingChipText: {
      color: colors.statusWarning,
      fontSize: 10,
      lineHeight: 13,
      fontWeight: "600",
    },
    cardTitle: {
      color: colors.foreground,
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: "600",
    },
    cardMeta: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: 8,
      marginTop: 4,
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    cardMetaLines: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    cardMetaLocation: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      flexShrink: 1,
      minWidth: 0,
    },
    cardMetaText: {
      color: colors.foregroundMuted,
      fontSize: 11,
      lineHeight: 15,
      flexShrink: 1,
    },
    cardTime: {
      color: colors.foregroundMuted,
      fontSize: 11,
      lineHeight: 15,
      flexShrink: 0,
    },
    cardMenuButton: {
      position: "absolute",
      top: 4,
      right: 4,
      width: CARD_MENU_SIZE,
      height: CARD_MENU_SIZE,
      borderRadius: 8,
      alignItems: "center",
      justifyContent: "center",
      zIndex: 1,
    },
    cardMenuButtonActive: { backgroundColor: colors.surface2 },
    cardMenuButtonPressed: { backgroundColor: colors.surface2 },
    cardDetail: {
      marginTop: 12,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      gap: 12,
    },
    detailGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    detailFact: {
      flexBasis: compact ? "100%" : "46%",
      flexGrow: 1,
      minWidth: 160,
      gap: 2,
    },
    detailFactLabel: {
      color: colors.foregroundMuted,
      fontSize: 9,
      lineHeight: 13,
      fontWeight: "600",
      letterSpacing: 0.4,
      textTransform: "uppercase",
    },
    detailFactValue: { color: colors.foreground, fontSize: 12, lineHeight: 17 },
    warningCard: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      padding: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.statusWarning,
      backgroundColor: colors.surface2,
    },
    warningText: { color: colors.statusWarning, fontSize: 12, lineHeight: 16, flex: 1 },
    actions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
    button: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface2,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    primaryButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.accent,
      backgroundColor: colors.surface2,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    primaryButtonPressed: { backgroundColor: colors.surface1, borderColor: colors.accent },
    buttonText: { color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "500" },
    disabledButton: { opacity: 0.5 },
    openActionError: { color: colors.statusDanger, fontSize: 12, lineHeight: 17 },
    emptyState: {
      alignItems: "center",
      justifyContent: "center",
      padding: compact ? 24 : 40,
      gap: 8,
    },
    emptyTitle: {
      color: colors.foreground,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: "600",
      textAlign: "center",
    },
    emptyText: {
      color: colors.foregroundMuted,
      fontSize: 12,
      lineHeight: 17,
      textAlign: "center",
      maxWidth: 360,
    },
    error: { color: colors.statusDanger, fontSize: 12, lineHeight: 17, padding: 16 },
  };
}

export function ArtifactsScreen({ theme, layout, navigation }: PluginScreenProps) {
  const compact = layout.compact;
  const styles = useMemo(() => createStyles(theme, compact), [theme, compact]);
  const toast = useToast();
  const checkMissing = useRpc(artifactsCheck);
  const removeArtifact = useRpc(artifactRemove);
  const settings = useSettings(sideboardPrefsSettings);

  const [entries, setEntries] = useState<ArtifactEntry[] | null>(null);
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [group, setGroup] = useState<ArtifactGroup>("folder");
  const [sort, setSort] = useState<ArtifactSort>("newest");
  const [openMenu, setOpenMenu] = useState<ToolbarMenu | null>(null);
  const [rowMenu, setRowMenu] = useState<{ key: string; x: number; y: number } | null>(null);
  const [screenSize, setScreenSize] = useState({ width: 0, height: 0 });
  const [hydrated, setHydrated] = useState(false);
  const [saveEpoch, setSaveEpoch] = useState(0);
  const touchedGroupRef = useRef(false);
  const touchedSortRef = useRef(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const pendingViewRef = useRef<{ group: ArtifactGroup; sort: ArtifactSort } | null>(null);
  const savingViewRef = useRef(false);
  const failedViewRef = useRef<{ group: ArtifactGroup; sort: ArtifactSort } | null>(null);
  const screenRef = useRef<View | null>(null);

  const subscription = useSubscription(artifactsWatch, WATCH_INPUT, (event) => {
    setEntries(event.entries);
  });

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let live = true;
    void checkMissing({}).then(
      (result) => {
        if (live) setMissing(new Set(result.missing));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [checkMissing, entries]);

  useEffect(() => {
    if (openMenu === null && rowMenu === null) return;
    const target = globalThis as {
      addEventListener?: (type: string, fn: (event: { key?: string }) => void) => void;
      removeEventListener?: (type: string, fn: (event: { key?: string }) => void) => void;
    };
    if (target.addEventListener === undefined) return;
    const onKeyDown = (event: { key?: string }) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
        setRowMenu(null);
      }
    };
    target.addEventListener("keydown", onKeyDown);
    return () => target.removeEventListener?.("keydown", onKeyDown);
  }, [openMenu, rowMenu]);

  const settingsStatus = settings.status;
  const settingsValues = settings.status === "ready" ? settings.values : null;

  const flushViewSave = useCallback(() => {
    if (savingViewRef.current) return;
    const current = settingsRef.current;
    if (current.status !== "ready") return;
    const pending = pendingViewRef.current;
    if (pending === null) return;
    if (
      current.values.artifactsGroup === pending.group &&
      current.values.artifactsSort === pending.sort
    ) {
      pendingViewRef.current = null;
      return;
    }
    pendingViewRef.current = null;
    savingViewRef.current = true;
    void Promise.resolve()
      .then(() =>
        current.save(
          { ...current.values, artifactsGroup: pending.group, artifactsSort: pending.sort },
          current.revision,
        ),
      )
      .then(
        (saved) => {
          if (saved) {
            failedViewRef.current = null;
            return;
          }
          failedViewRef.current = pending;
          void current.reload();
        },
        () => {
          failedViewRef.current = pending;
          void current.reload();
        },
      )
      .finally(() => {
        savingViewRef.current = false;
        setSaveEpoch((epoch) => epoch + 1);
      });
  }, []);

  useEffect(() => {
    if (settingsStatus !== "ready" || settingsValues === null || hydrated) return;
    if (!touchedGroupRef.current) setGroup(settingsValues.artifactsGroup);
    if (!touchedSortRef.current) setSort(settingsValues.artifactsSort);
    setHydrated(true);
  }, [settingsStatus, settingsValues, hydrated]);

  useEffect(() => {
    if (!hydrated || settingsStatus !== "ready" || settingsValues === null) return;
    if (settingsValues.artifactsGroup === group && settingsValues.artifactsSort === sort) {
      pendingViewRef.current = null;
      failedViewRef.current = null;
      return;
    }
    if (failedViewRef.current?.group === group && failedViewRef.current?.sort === sort) return;
    pendingViewRef.current = { group, sort };
    flushViewSave();
  }, [hydrated, group, sort, settingsStatus, settingsValues, saveEpoch, flushViewSave]);

  useEffect(() => {
    if (expandedKey === null || entries === null) return;
    if (!entries.some((entry) => entry.key === expandedKey)) setExpandedKey(null);
  }, [entries, expandedKey]);

  useEffect(() => {
    if (rowMenu === null || entries === null) return;
    if (!entries.some((entry) => entry.key === rowMenu.key)) setRowMenu(null);
  }, [entries, rowMenu]);

  const sections = useMemo(
    () => (entries === null ? [] : groupArtifacts(entries, { group, sort, query })),
    [entries, group, sort, query],
  );

  const rowMenuEntry = useMemo(
    () =>
      rowMenu === null || entries === null
        ? null
        : entries.find((entry) => entry.key === rowMenu.key) ?? null,
    [entries, rowMenu],
  );

  const changeGroup = (next: ArtifactGroup) => {
    touchedGroupRef.current = true;
    failedViewRef.current = null;
    setGroup(next);
  };

  const changeSort = (next: ArtifactSort) => {
    touchedSortRef.current = true;
    failedViewRef.current = null;
    setSort(next);
  };

  const chooseGroup = (next: ArtifactGroup) => {
    changeGroup(next);
    setOpenMenu(null);
  };

  const chooseSort = (next: ArtifactSort) => {
    changeSort(next);
    setOpenMenu(null);
  };

  const toggleGroup = (id: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpanded = useCallback((key: string) => {
    setOpenMenu(null);
    setRowMenu(null);
    setExpandedKey((current) => (current === key ? null : key));
  }, []);

  const copyLocation = useCallback(
    (entry: ArtifactEntry) => {
      const location = artifactLocation(entry);
      if (!location) return;
      const message = isFileArtifactKind(entry.kind) ? "Path copied" : "URL copied";
      void copyText(location).then(
        () => toast.show(message),
        () => toast.error("Copy failed"),
      );
    },
    [toast],
  );

  const openUrl = useCallback((url: string) => {
    void openExternalUrl(url).catch((error) => {
      console.error("[paseo-sideboard] could not open artifact url:", error);
    });
  }, []);

  const closeRowMenu = useCallback(() => setRowMenu(null), []);

  const openRowMenu = useCallback(
    (key: string, clientX: number, clientY: number) => {
      setOpenMenu(null);
      if (compact) {
        setRowMenu({ key, x: 0, y: 0 });
        return;
      }
      if (Platform.OS === "web") {
        const rect = asDom(screenRef.current)?.getBoundingClientRect();
        setRowMenu({ key, x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) });
        return;
      }
      screenRef.current?.measure?.((_x, _y, _width, _height, pageX, pageY) => {
        setRowMenu({ key, x: clientX - pageX, y: clientY - pageY });
      });
    },
    [compact],
  );

  const onRemove = useCallback(
    (entry: ArtifactEntry) => {
      if (removingKey !== null) return;
      setRemovingKey(entry.key);
      void removeArtifact({ key: entry.key })
        .then(
          (result) => {
            if (result.ok) {
              toast.show("Removed from artifacts");
              setExpandedKey((current) => (current === entry.key ? null : current));
            } else {
              toast.error("Couldn't remove from artifacts");
            }
          },
          () => {
            toast.error("Couldn't remove from artifacts");
          },
        )
        .finally(() => setRemovingKey(null));
    },
    [removingKey, removeArtifact, toast],
  );

  if (entries === null) {
    if (subscription.status === "error") {
      return (
        <View style={styles.screen}>
          <Text style={styles.error}>{subscription.error.message}</Text>
        </View>
      );
    }
    return <Loading />;
  }

  const hasQuery = query.trim().length > 0;
  const groupLabel = GROUP_OPTIONS.find((option) => option.value === group)?.label ?? "Date";
  const sortLabel = SORT_OPTIONS.find((option) => option.value === sort)?.label ?? "Newest first";
  const horizontalPadding = compact ? 14 : 20;
  const fallbackWidth = compact ? 390 : 960;
  const availableWidth = Math.max(
    240,
    (screenSize.width || fallbackWidth) - horizontalPadding * 2,
  );
  const columnCount = compact ? 1 : availableWidth >= 900 ? 3 : availableWidth >= 580 ? 2 : 1;
  const cardWidth = Math.max(
    200,
    Math.floor((availableWidth - CARD_GAP * (columnCount - 1)) / columnCount),
  );
  const expandedWidth = Math.floor(availableWidth);

  return (
    <View
      ref={screenRef}
      style={styles.screen}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setScreenSize((prev) =>
          prev.width === width && prev.height === height ? prev : { width, height },
        );
      }}
    >
      <View style={styles.header}>
        {compact ? null : (
          <View style={styles.headerRow}>
            <Text style={styles.title}>Artifacts</Text>
          </View>
        )}
        <View style={styles.searchWrap}>
          <Icon name="Search" size={14} color={theme.colors.foregroundMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search title, path, folder, workspace…"
            placeholderTextColor={theme.colors.foregroundMuted}
            accessibilityLabel="Search artifacts"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={styles.searchInput}
          />
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
              onPress={() => setQuery("")}
            >
              <Icon name="X" size={14} color={theme.colors.foregroundMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={styles.toolbar}>
        <View style={styles.toolbarRow}>
          <View style={[styles.dropdownWrap, compact && styles.compactControlWrap]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Group by, ${groupLabel}`}
              accessibilityState={{ expanded: openMenu === "group" }}
              aria-expanded={openMenu === "group"}
              onPress={() => {
                setRowMenu(null);
                setOpenMenu(openMenu === "group" ? null : "group");
              }}
              style={({ pressed }) => [
                styles.controlButton,
                compact && styles.compactControlButton,
                pressed && styles.controlButtonPressed,
              ]}
            >
              <Text numberOfLines={1} style={styles.controlText}>
                Group: {groupLabel}
              </Text>
              <Icon name="ChevronDown" size={16} color={theme.colors.foregroundMuted} />
            </Pressable>
            {!compact && openMenu === "group" ? (
              <View style={styles.dropdownMenu}>
                <OptionMenu
                  items={GROUP_OPTIONS}
                  value={group}
                  onSelect={chooseGroup}
                  styles={styles}
                />
              </View>
            ) : null}
          </View>
          <View style={[styles.dropdownWrap, compact && styles.compactControlWrap]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Sort by, ${sortLabel}`}
              accessibilityState={{ expanded: openMenu === "sort" }}
              aria-expanded={openMenu === "sort"}
              onPress={() => {
                setRowMenu(null);
                setOpenMenu(openMenu === "sort" ? null : "sort");
              }}
              style={({ pressed }) => [
                styles.controlButton,
                compact && styles.compactControlButton,
                pressed && styles.controlButtonPressed,
              ]}
            >
              <Text numberOfLines={1} style={styles.controlText}>
                Sort: {sortLabel}
              </Text>
              <Icon name="ChevronDown" size={16} color={theme.colors.foregroundMuted} />
            </Pressable>
            {!compact && openMenu === "sort" ? (
              <View style={styles.dropdownMenu}>
                <OptionMenu
                  items={SORT_OPTIONS}
                  value={sort}
                  onSelect={chooseSort}
                  styles={styles}
                />
              </View>
            ) : null}
          </View>
        </View>
      </View>
      <ScrollView style={styles.body} contentContainerStyle={styles.listContent}>
        <ArtifactShelves
          compact={compact}
          theme={theme}
          styles={styles}
          sections={sections}
          group={group}
          missing={missing}
          expandedKey={expandedKey}
          collapsedGroups={collapsedGroups}
          rowMenuKey={rowMenu?.key ?? null}
          cardWidth={cardWidth}
          expandedWidth={expandedWidth}
          now={now}
          navigation={navigation}
          hasQuery={hasQuery}
          query={query}
          removingKey={removingKey}
          onToggleExpand={toggleExpanded}
          onOpenMenu={openRowMenu}
          onToggleGroup={toggleGroup}
          onClearSearch={() => setQuery("")}
          onCopy={copyLocation}
          onOpenUrl={openUrl}
          onRemove={onRemove}
        />
      </ScrollView>
      {compact ? (
        <>
          <Modal
            title="Group by"
            open={openMenu === "group"}
            onOpenChange={(open) => {
              if (!open) setOpenMenu(null);
            }}
          >
            <Modal.Content contentContainerStyle={styles.modalSheetContent}>
              <OptionMenu
                items={GROUP_OPTIONS}
                value={group}
                onSelect={chooseGroup}
                styles={styles}
              />
            </Modal.Content>
          </Modal>
          <Modal
            title="Sort"
            open={openMenu === "sort"}
            onOpenChange={(open) => {
              if (!open) setOpenMenu(null);
            }}
          >
            <Modal.Content contentContainerStyle={styles.modalSheetContent}>
              <OptionMenu
                items={SORT_OPTIONS}
                value={sort}
                onSelect={chooseSort}
                styles={styles}
              />
            </Modal.Content>
          </Modal>
        </>
      ) : null}
      {openMenu !== null && !compact ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          onPress={() => setOpenMenu(null)}
          style={styles.menuScrim}
        />
      ) : null}
      {!compact && rowMenu !== null && rowMenuEntry !== null ? (
        <ArtifactRowMenuLayer
          entry={rowMenuEntry}
          theme={theme}
          styles={styles}
          x={rowMenu.x}
          y={rowMenu.y}
          size={screenSize}
          removing={removingKey === rowMenuEntry.key}
          onCopy={() => {
            const entry = rowMenuEntry;
            setRowMenu(null);
            copyLocation(entry);
          }}
          onRemove={() => {
            const entry = rowMenuEntry;
            setRowMenu(null);
            onRemove(entry);
          }}
          onClose={closeRowMenu}
        />
      ) : null}
      {compact ? (
        <Modal
          title="Artifact actions"
          open={rowMenuEntry !== null}
          onOpenChange={(open) => {
            if (!open) setRowMenu(null);
          }}
        >
          <Modal.Content contentContainerStyle={styles.modalSheetContent}>
            {rowMenuEntry !== null ? (
              <ArtifactRowMenuItems
                entry={rowMenuEntry}
                theme={theme}
                styles={styles}
                removing={removingKey === rowMenuEntry.key}
                onCopy={() => {
                  const entry = rowMenuEntry;
                  setRowMenu(null);
                  copyLocation(entry);
                }}
                onRemove={() => {
                  const entry = rowMenuEntry;
                  setRowMenu(null);
                  onRemove(entry);
                }}
              />
            ) : null}
          </Modal.Content>
        </Modal>
      ) : null}
    </View>
  );
}

interface OptionItem<Value extends string> {
  readonly value: Value;
  readonly label: string;
}

function OptionMenu<Value extends string>({
  items,
  value,
  onSelect,
  styles,
}: {
  items: readonly OptionItem<Value>[];
  value: Value;
  onSelect: (value: Value) => void;
  styles: Record<string, TextStyle>;
}) {
  return (
    <>
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <Pressable
            key={item.value}
            accessibilityRole="menuitem"
            accessibilityLabel={item.label}
            accessibilityState={{ selected }}
            aria-selected={selected}
            onPress={() => onSelect(item.value)}
            style={({ pressed }) => [
              styles.menuItem,
              selected && styles.menuItemSelected,
              pressed && styles.menuItemPressed,
            ]}
          >
            <Text style={[styles.menuItemText, selected && styles.menuItemTextSelected]}>
              {item.label}
            </Text>
            {selected ? <Text style={styles.menuItemCheck}>✓</Text> : null}
          </Pressable>
        );
      })}
    </>
  );
}

function shelfIconName(group: ArtifactGroup, label: string) {
  if (group === "date") return "Calendar";
  if (group === "folder" && label === ARTIFACT_LINKS_GROUP) return "Link";
  if (group === "workspace" && label === ARTIFACT_NO_WORKSPACE_GROUP) return "Link";
  return "Folder";
}

function shelfGroupParts(section: ArtifactGroupSection) {
  if (section.folder) {
    return {
      label: section.folder.name,
      detail: section.folder.parent ? ` in ${section.folder.parent}` : null,
    };
  }
  const project = section.project;
  if (!project) return { label: section.label, detail: null };
  const suffix = ` · ${project}`;
  if (!section.label.endsWith(suffix)) return { label: section.label, detail: null };
  return { label: section.label.slice(0, -suffix.length), detail: suffix };
}

function ArtifactShelves({
  compact,
  theme,
  styles,
  sections,
  group,
  missing,
  expandedKey,
  collapsedGroups,
  rowMenuKey,
  cardWidth,
  expandedWidth,
  now,
  navigation,
  hasQuery,
  query,
  removingKey,
  onToggleExpand,
  onOpenMenu,
  onToggleGroup,
  onClearSearch,
  onCopy,
  onOpenUrl,
  onRemove,
}: {
  compact: boolean;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  sections: ArtifactGroupSection[];
  group: ArtifactGroup;
  missing: ReadonlySet<string>;
  expandedKey: string | null;
  collapsedGroups: ReadonlySet<string>;
  rowMenuKey: string | null;
  cardWidth: number;
  expandedWidth: number;
  now: number;
  navigation?: PluginScreenProps["navigation"];
  hasQuery: boolean;
  query: string;
  removingKey: string | null;
  onToggleExpand: (key: string) => void;
  onOpenMenu: (key: string, clientX: number, clientY: number) => void;
  onToggleGroup: (id: string) => void;
  onClearSearch: () => void;
  onCopy: (entry: ArtifactEntry) => void;
  onOpenUrl: (url: string) => void;
  onRemove: (entry: ArtifactEntry) => void;
}) {
  if (sections.length === 0) {
    return (
      <View style={styles.emptyState}>
        <Icon
          name={hasQuery ? "Search" : "Bookmark"}
          size={24}
          color={theme.colors.foregroundMuted}
        />
        <Text style={styles.emptyTitle}>
          {hasQuery ? "No matching artifacts" : "No artifacts yet"}
        </Text>
        <Text style={styles.emptyText}>
          {hasQuery
            ? `Nothing matches "${query.trim()}".`
            : "Save files, images, links, pull requests, and tickets from Sideboard to find them here."}
        </Text>
        {hasQuery ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={onClearSearch}
            style={styles.button}
          >
            <Text style={styles.buttonText}>Clear search</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View>
      {sections.map((section) => {
        const collapsed = collapsedGroups.has(section.id);
        const { label, detail } = shelfGroupParts(section);
        return (
          <View key={section.id} style={styles.shelf}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${collapsed ? "Expand" : "Collapse"} ${section.label}`}
              accessibilityState={{ expanded: !collapsed }}
              onPress={() => onToggleGroup(section.id)}
              style={styles.groupHeader}
            >
              <Icon
                name={shelfIconName(group, section.label)}
                size={15}
                color={theme.colors.foregroundMuted}
              />
              <Text numberOfLines={1} style={styles.groupLabel}>
                {label}
                {detail ? <Text style={styles.groupDetail}>{detail}</Text> : null}
              </Text>
              <Icon
                name={collapsed ? "ChevronDown" : "ChevronUp"}
                size={16}
                color={theme.colors.foregroundMuted}
              />
            </Pressable>
            {collapsed ? null : (
              <View style={styles.shelfGrid}>
                {section.entries.map((entry) => {
                  const expanded = expandedKey === entry.key;
                  return (
                    <ArtifactCard
                      key={entry.key}
                      entry={entry}
                      group={group}
                      compact={compact}
                      missing={missing.has(entry.key)}
                      expanded={expanded}
                      width={expanded ? expandedWidth : cardWidth}
                      menuOpen={rowMenuKey === entry.key}
                      removing={removingKey === entry.key}
                      now={now}
                      theme={theme}
                      styles={styles}
                      navigation={navigation}
                      onToggleExpand={() => onToggleExpand(entry.key)}
                      onOpenMenu={(clientX, clientY) =>
                        onOpenMenu(entry.key, clientX, clientY)
                      }
                      onCopy={onCopy}
                      onOpenUrl={onOpenUrl}
                      onRemove={onRemove}
                    />
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

function ArtifactCard({
  entry,
  group,
  compact,
  missing,
  expanded,
  width,
  menuOpen,
  removing,
  now,
  theme,
  styles,
  navigation,
  onToggleExpand,
  onOpenMenu,
  onCopy,
  onOpenUrl,
  onRemove,
}: {
  entry: ArtifactEntry;
  group: ArtifactGroup;
  compact: boolean;
  missing: boolean;
  expanded: boolean;
  width: number;
  menuOpen: boolean;
  removing: boolean;
  now: number;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  navigation?: PluginScreenProps["navigation"];
  onToggleExpand: () => void;
  onOpenMenu: (clientX: number, clientY: number) => void;
  onCopy: (entry: ArtifactEntry) => void;
  onOpenUrl: (url: string) => void;
  onRemove: (entry: ArtifactEntry) => void;
}) {
  const { ref, hovered } = useHover();
  const menuButtonRef = useRef<View | null>(null);
  const fileKind = isFileArtifactKind(entry.kind);
  const dateLabel = formatRelativeTime(entry.addedAt, now);
  const workspaceText = entry.origin.workspaceName?.trim() || "";
  const projectText = entry.origin.projectName?.trim() || workspaceText;
  let metaText = projectText;
  let secondaryText = "";
  if (fileKind) {
    if (group === "folder") {
      metaText = workspaceText;
    } else {
      metaText = entry.folder ?? "";
      if (group === "date") secondaryText = workspaceText;
    }
  } else if (!projectText) {
    metaText = artifactSourceLabel(entry);
  }
  const showFolderIcon = fileKind && group !== "folder";
  const lit = hovered || menuOpen;
  return (
    <View
      ref={ref}
      style={[styles.card, hovered && styles.cardHovered, { width }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${expanded ? "Collapse" : "Expand"} details for ${entry.title}`}
        accessibilityState={{ expanded }}
        onPress={onToggleExpand}
        style={({ pressed }) => [styles.cardMain, pressed && { opacity: 0.7 }]}
      >
        <View style={[styles.cardIcon, missing && styles.cardIconMissing]}>
          <Icon
            name={missing ? "AlertTriangle" : KIND_ICONS[entry.kind]}
            size={compact ? CARD_ICON_GLYPH_SIZE_COMPACT : CARD_ICON_GLYPH_SIZE}
            color={missing ? theme.colors.statusWarning : theme.colors.foregroundMuted}
          />
        </View>
        <View style={styles.cardBody}>
          <View style={styles.cardEyebrowRow}>
            <Text numberOfLines={1} style={styles.cardEyebrow}>
              {artifactSourceLabel(entry)}
            </Text>
            {missing ? (
              <View style={styles.missingChip}>
                <Text style={styles.missingChipText}>Missing</Text>
              </View>
            ) : null}
          </View>
          <Text
            numberOfLines={2}
            style={[styles.cardTitle, WEB_TITLE_BALANCE]}
            textBreakStrategy="balanced"
          >
            {entry.title}
          </Text>
          <View style={styles.cardMeta}>
            <View style={styles.cardMetaLines}>
              {metaText ? (
                <View style={styles.cardMetaLocation}>
                  {showFolderIcon ? (
                    <Icon name="Folder" size={12} color={theme.colors.foregroundMuted} />
                  ) : null}
                  <Text numberOfLines={1} style={styles.cardMetaText}>
                    {metaText}
                  </Text>
                </View>
              ) : null}
              {secondaryText ? (
                <Text numberOfLines={1} style={styles.cardMetaText}>
                  {secondaryText}
                </Text>
              ) : null}
            </View>
            {dateLabel ? <Text style={styles.cardTime}>{dateLabel}</Text> : null}
          </View>
        </View>
      </Pressable>
      <Pressable
        ref={menuButtonRef}
        accessibilityRole="button"
        accessibilityLabel={`More actions for ${entry.title}`}
        accessibilityState={{ expanded: menuOpen }}
        aria-expanded={menuOpen}
        hitSlop={{ left: 8, right: 4, bottom: 4 }}
        onPress={(event) => {
          if (Platform.OS === "web") {
            const rect = asDom(menuButtonRef.current)?.getBoundingClientRect();
            if (rect) {
              onOpenMenu(rect.left, rect.bottom);
              return;
            }
          }
          onOpenMenu(event.nativeEvent.pageX, event.nativeEvent.pageY);
        }}
        style={({ pressed }) => [
          styles.cardMenuButton,
          lit && styles.cardMenuButtonActive,
          pressed && styles.cardMenuButtonPressed,
        ]}
      >
        <Icon
          name="MoreHorizontal"
          size={CARD_MENU_ICON_SIZE}
          color={lit ? theme.colors.foreground : theme.colors.foregroundMuted}
        />
      </Pressable>
      {expanded ? (
        <ArtifactExpandedDetails
          entry={entry}
          missing={missing}
          removing={removing}
          theme={theme}
          styles={styles}
          navigation={navigation}
          onCopy={onCopy}
          onOpenUrl={onOpenUrl}
          onRemove={onRemove}
        />
      ) : null}
    </View>
  );
}

function ArtifactRowMenuItems({
  entry,
  theme,
  styles,
  removing,
  onCopy,
  onRemove,
}: {
  entry: ArtifactEntry;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  removing: boolean;
  onCopy: () => void;
  onRemove: () => void;
}) {
  const fileKind = isFileArtifactKind(entry.kind);
  return (
    <>
      <Pressable
        accessibilityRole="menuitem"
        accessibilityLabel={fileKind ? "Copy path" : "Copy URL"}
        onPress={onCopy}
        style={({ pressed }) => [styles.rowMenuItem, pressed && styles.rowMenuItemPressed]}
      >
        <Icon name="Copy" size={14} color={theme.colors.foreground} />
        <Text style={styles.rowMenuItemText}>{fileKind ? "Copy path" : "Copy URL"}</Text>
      </Pressable>
      <View style={styles.rowMenuDivider} />
      <RemoveArtifactMenuItem
        theme={theme}
        styles={styles}
        removing={removing}
        onPress={onRemove}
      />
    </>
  );
}

function RemoveArtifactMenuItem({
  theme,
  styles,
  removing,
  onPress,
}: {
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  removing: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={removing ? "Removing from artifacts" : "Remove from artifacts"}
      accessibilityState={{ disabled: removing }}
      aria-disabled={removing}
      disabled={removing}
      onPress={onPress}
      style={({ pressed }) => [
        styles.rowMenuItem,
        pressed && styles.rowMenuItemPressed,
        removing && styles.disabledButton,
      ]}
    >
      <Icon name="Trash2" size={14} color={theme.colors.foreground} />
      <Text style={styles.rowMenuItemText}>
        {removing ? "Removing…" : "Remove from artifacts"}
      </Text>
    </Pressable>
  );
}

function ArtifactRowMenuLayer({
  entry,
  theme,
  styles,
  x,
  y,
  size,
  removing,
  onCopy,
  onRemove,
  onClose,
}: {
  entry: ArtifactEntry;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  x: number;
  y: number;
  size: { width: number; height: number };
  removing: boolean;
  onCopy: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const height =
    ROW_MENU_ITEM_HEIGHT * 2 + ROW_MENU_DIVIDER_HEIGHT + ROW_MENU_PADDING * 2;
  const left = Math.max(6, Math.min(x, size.width - ROW_MENU_WIDTH - 6));
  const top = Math.max(6, Math.min(y, size.height - height - 6));
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close menu"
        onPress={onClose}
        style={styles.menuScrim}
      />
      <View
        accessibilityRole="menu"
        accessibilityLabel="Artifact actions"
        style={[styles.rowMenu, { left, top }]}
      >
        <ArtifactRowMenuItems
          entry={entry}
          theme={theme}
          styles={styles}
          removing={removing}
          onCopy={onCopy}
          onRemove={onRemove}
        />
      </View>
    </>
  );
}

function ArtifactExpandedDetails({
  entry,
  missing,
  removing,
  theme,
  styles,
  navigation,
  onCopy,
  onOpenUrl,
  onRemove,
}: {
  entry: ArtifactEntry;
  missing: boolean;
  removing: boolean;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  navigation?: PluginScreenProps["navigation"];
  onCopy: (entry: ArtifactEntry) => void;
  onOpenUrl: (url: string) => void;
  onRemove: (entry: ArtifactEntry) => void;
}) {
  const fileKind = isFileArtifactKind(entry.kind);
  const location = artifactLocation(entry);
  const path = entry.path;
  const url = entry.url;
  const workspaceId = entry.origin.workspaceId;
  const addedTime = Date.parse(entry.addedAt);
  const addedAtLabel = Number.isNaN(addedTime)
    ? entry.addedAt
    : new Date(addedTime).toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
  const workspaceText = !entry.origin.workspaceId
    ? "No workspace"
    : entry.origin.workspaceName?.trim() || "Workspace";
  const projectParts = [entry.origin.projectName?.trim(), entry.origin.branch?.trim()].filter(
    (part): part is string => Boolean(part),
  );
  const projectBranch = projectParts.length > 0 ? projectParts.join(" · ") : "—";

  return (
    <View style={styles.cardDetail}>
      {missing ? (
        <View style={styles.warningCard}>
          <Icon name="AlertTriangle" size={15} color={theme.colors.statusWarning} />
          <Text style={styles.warningText}>
            Nothing exists at this path right now. The artifact entry stays until you remove it.
          </Text>
        </View>
      ) : null}
      <View style={styles.detailGrid}>
        <DetailFact
          styles={styles}
          label={fileKind ? "Path" : "URL"}
          value={location || "—"}
          selectable
        />
        <DetailFact
          styles={styles}
          label={fileKind ? "Folder" : "Source"}
          value={fileKind ? entry.folder ?? "—" : artifactSourceLabel(entry)}
        />
        <DetailFact styles={styles} label="Workspace" value={workspaceText} />
        {projectBranch !== "—" ? (
          <DetailFact styles={styles} label="Project / branch" value={projectBranch} />
        ) : null}
        <DetailFact styles={styles} label="Added to artifacts" value={addedAtLabel} />
      </View>
      <View style={styles.actions}>
        {fileKind ? (
          <FileOpenSection
            entry={entry}
            missing={missing}
            path={path}
            workspaceId={workspaceId}
            navigation={navigation}
            theme={theme}
            styles={styles}
          />
        ) : url !== null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open in default browser"
            onPress={() => onOpenUrl(url)}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.primaryButtonPressed,
            ]}
          >
            <Icon name="ExternalLink" size={14} color={theme.colors.foreground} />
            <Text style={styles.buttonText}>Open in default browser</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={fileKind ? "Copy path" : "Copy URL"}
          onPress={() => onCopy(entry)}
          style={styles.button}
        >
          <Icon name="Copy" size={14} color={theme.colors.foreground} />
          <Text style={styles.buttonText}>{fileKind ? "Copy path" : "Copy URL"}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove from artifacts"
          accessibilityState={{ disabled: removing }}
          disabled={removing}
          onPress={() => onRemove(entry)}
          style={[styles.button, removing && styles.disabledButton]}
        >
          <Icon name="Trash2" size={14} color={theme.colors.foreground} />
          <Text style={styles.buttonText}>
            {removing ? "Removing…" : "Remove from artifacts"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function DetailFact({
  styles,
  label,
  value,
  selectable = false,
}: {
  styles: Record<string, TextStyle>;
  label: string;
  value: string;
  selectable?: boolean;
}) {
  return (
    <View style={styles.detailFact}>
      <Text style={styles.detailFactLabel}>{label}</Text>
      <Text selectable={selectable} style={styles.detailFactValue}>
        {value}
      </Text>
    </View>
  );
}

function FileOpenSection({
  entry,
  missing,
  path,
  workspaceId,
  navigation,
  theme,
  styles,
}: {
  entry: ArtifactEntry;
  missing: boolean;
  path: string | null;
  workspaceId: string | null;
  navigation?: PluginScreenProps["navigation"];
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
}) {
  if (missing || path === null || navigation === undefined) return null;
  if (workspaceId !== null) {
    return (
      <OriginatedFileOpenSection
        entry={entry}
        path={path}
        workspaceId={workspaceId}
        navigation={navigation}
        theme={theme}
        styles={styles}
      />
    );
  }
  return (
    <NewWorkspaceOpenSection
      entry={entry}
      path={path}
      navigation={navigation}
      theme={theme}
      styles={styles}
    />
  );
}

function OriginatedFileOpenSection({
  entry,
  path,
  workspaceId,
  navigation,
  theme,
  styles,
}: {
  entry: ArtifactEntry;
  path: string;
  workspaceId: string;
  navigation: NonNullable<PluginScreenProps["navigation"]>;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
}) {
  const workspace = useWorkspace(workspaceId);
  if (workspace === null) {
    return (
      <NewWorkspaceOpenSection
        entry={entry}
        path={path}
        navigation={navigation}
        theme={theme}
        styles={styles}
      />
    );
  }
  return (
    <LiveWorkspaceOpenCard
      path={path}
      workspaceId={workspaceId}
      navigation={navigation}
      theme={theme}
      styles={styles}
    />
  );
}

function LiveWorkspaceOpenCard({
  path,
  workspaceId,
  navigation,
  theme,
  styles,
}: {
  path: string;
  workspaceId: string;
  navigation: NonNullable<PluginScreenProps["navigation"]>;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
}) {
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = () => {
    if (opening) return;
    setOpening(true);
    setError(null);
    try {
      workspaceLayout.open({ panelId: "paseo/file", params: { path } });
      navigation.openWorkspace({ workspaceId });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setOpening(false);
    }
  };
  return (
    <OpenActionCard
      label={opening ? "Opening…" : "Open in Paseo"}
      disabled={opening}
      onPress={open}
      error={error}
      errorPrefix="Couldn't open in Paseo"
      theme={theme}
      styles={styles}
    />
  );
}

function NewWorkspaceOpenSection({
  entry,
  path,
  navigation,
  theme,
  styles,
}: {
  entry: ArtifactEntry;
  path: string;
  navigation: NonNullable<PluginScreenProps["navigation"]>;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
}) {
  const paseo = usePaseo();
  const directory = artifactOpenDirectory(entry);
  const [opening, setOpening] = useState(false);
  const [pendingWorkspaceId, setPendingWorkspaceId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const requestRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  if (directory === null) return null;

  const openInNewWorkspace = () => {
    if (inFlightRef.current || opening || pendingWorkspaceId !== null) return;
    inFlightRef.current = true;
    const request = ++requestRef.current;
    setOpening(true);
    setError(null);
    void Promise.resolve()
      .then(() => paseo.workspaces.open({ cwd: directory }))
      .then(
        (handle) => {
          if (!mountedRef.current || request !== requestRef.current) return;
          setPendingWorkspaceId(handle.id);
        },
        (reason) => {
          if (!mountedRef.current || request !== requestRef.current) return;
          inFlightRef.current = false;
          setOpening(false);
          setError(reason instanceof Error ? reason.message : String(reason));
        },
      );
  };

  const finish = (message: string | null) => {
    if (!mountedRef.current) return;
    inFlightRef.current = false;
    setOpening(false);
    setPendingWorkspaceId(null);
    setError(message);
  };

  return (
    <View>
      <OpenActionCard
        label={opening ? "Opening…" : "Open in new workspace"}
        disabled={opening}
        onPress={openInNewWorkspace}
        error={error}
        errorPrefix="Couldn't open in a new workspace"
        theme={theme}
        styles={styles}
      />
      {pendingWorkspaceId !== null ? (
        <OpenInNewWorkspace
          workspaceId={pendingWorkspaceId}
          path={path}
          navigation={navigation}
          onOpened={() => finish(null)}
          onError={(message) => finish(message)}
        />
      ) : null}
    </View>
  );
}

function OpenInNewWorkspace({
  workspaceId,
  path,
  navigation,
  onOpened,
  onError,
}: {
  workspaceId: string;
  path: string;
  navigation: NonNullable<PluginScreenProps["navigation"]>;
  onOpened: () => void;
  onError: (message: string) => void;
}) {
  const workspace = useWorkspace(workspaceId);
  if (workspace === null) return null;
  return (
    <OpenInExistingWorkspace
      workspaceId={workspaceId}
      path={path}
      navigation={navigation}
      onOpened={onOpened}
      onError={onError}
    />
  );
}

function OpenInExistingWorkspace({
  workspaceId,
  path,
  navigation,
  onOpened,
  onError,
}: {
  workspaceId: string;
  path: string;
  navigation: NonNullable<PluginScreenProps["navigation"]>;
  onOpened: () => void;
  onError: (message: string) => void;
}) {
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const startedRef = useRef(false);
  const callbacksRef = useRef({ onOpened, onError });
  callbacksRef.current = { onOpened, onError };

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    try {
      workspaceLayout.open({ panelId: "paseo/file", params: { path } });
      navigation.openWorkspace({ workspaceId });
      callbacksRef.current.onOpened();
    } catch (reason) {
      callbacksRef.current.onError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [workspaceId, workspaceLayout, path, navigation]);

  return null;
}

function OpenActionCard({
  label,
  disabled,
  onPress,
  error,
  errorPrefix,
  theme,
  styles,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
  error: string | null;
  errorPrefix: string;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
}) {
  return (
    <View style={{ gap: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.primaryButton,
          pressed && styles.primaryButtonPressed,
          disabled && styles.disabledButton,
        ]}
      >
        <Icon name="ExternalLink" size={14} color={theme.colors.foreground} />
        <Text style={styles.buttonText}>{label}</Text>
      </Pressable>
      {error !== null ? (
        <Text style={styles.openActionError}>
          {errorPrefix}: {error}
        </Text>
      ) : null}
    </View>
  );
}
