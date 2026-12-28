import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginPaseoApi, PluginScreenProps } from "@getpaseo/plugin/client";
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
  ARTIFACT_WORKSPACE_METADATA,
  artifactLocation,
  artifactOpenDirectories,
  artifactSourceLabel,
  artifactWorkspaceGroup,
  groupArtifacts,
  isFileArtifactKind,
  selectReusableWorkspace,
  type ArtifactGroupSection,
} from "../shared/artifacts";
import {
  artifactArchive,
  artifactRemove,
  artifactRestore,
  artifactsCheck,
  artifactsResolveOpenDirectory,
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
const FILTER_BUTTON_ARIA = { "aria-haspopup": "dialog" } as const;

const ROW_MENU_WIDTH = 208;
const ROW_MENU_ITEM_HEIGHT = 36;
const ROW_MENU_PADDING = 4;
const ROW_MENU_DIVIDER_HEIGHT = 9;
const CARD_GAP = 12;
const CARD_PADDING = 12;
const CARD_ICON_SIZE = 18;
const CARD_MENU_SIZE = 28;
const CARD_MENU_ICON_SIZE = 15;
const WEB_TITLE_BALANCE =
  Platform.OS === "web" ? ({ textWrap: "balance" } as TextStyle) : undefined;

type ToolbarMenu = "group" | "sort" | "filter";

type ArtifactAction = "archive" | "restore" | "delete";

interface BusyAction {
  key: string;
  action: ArtifactAction;
}

interface PendingOpen {
  entry: ArtifactEntry;
  path: string;
  directory: string;
}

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
    filterWrap: { position: "relative", marginLeft: "auto" },
    filterButton: {
      width: 30,
      height: 30,
      alignItems: "center",
      justifyContent: "center",
    },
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
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
    },
    dropdownMenu: {
      position: "absolute",
      top: 34,
      left: 0,
      minWidth: 160,
      backgroundColor: colors.surface1,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 9,
      padding: 4,
      zIndex: 70,
      boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
    },
    filterMenu: {
      position: "absolute",
      top: 34,
      right: 0,
      minWidth: 200,
      backgroundColor: colors.surface1,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 9,
      padding: 4,
      zIndex: 70,
      boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
    },
    filterRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 8,
      paddingVertical: compact ? 9 : 6,
      borderRadius: 6,
    },
    filterLabel: {
      color: colors.foreground,
      fontSize: compact ? 13 : 12.5,
      lineHeight: 17,
      flex: 1,
    },
    filterCount: {
      color: colors.foregroundMuted,
      fontSize: 12,
      lineHeight: 16,
      fontWeight: "500",
    },
    switchTrack: {
      width: 34,
      height: 20,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface2,
      padding: 2,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-start",
    },
    switchTrackOn: {
      borderColor: colors.accent,
      backgroundColor: colors.accent,
      justifyContent: "flex-end",
    },
    switchKnob: {
      width: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: colors.foregroundMuted,
    },
    switchKnobOn: { backgroundColor: colors.accentForeground },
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
      flexDirection: "column",
    },
    cardTopRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      minHeight: 20,
    },
    cardEyebrowRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minWidth: 0,
      marginTop: 8,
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
    archivedChip: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface2,
      paddingHorizontal: 6,
      paddingVertical: 1,
      flexShrink: 0,
    },
    archivedChipText: {
      color: colors.foregroundMuted,
      fontSize: 10,
      lineHeight: 13,
      fontWeight: "600",
    },
    cardTitle: {
      color: colors.foreground,
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: "600",
      marginTop: 4,
    },
    cardMeta: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: 8,
      marginTop: 12,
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
    buttonText: { color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "500" },
    destructiveButton: { borderColor: colors.statusDanger, backgroundColor: colors.statusDanger },
    destructiveButtonText: { color: colors.accentForeground },
    disabledButton: { opacity: 0.5 },
    confirmText: { color: colors.foreground, fontSize: 13, lineHeight: 19 },
    confirmActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" },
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
  const paseo = usePaseo();
  const checkMissing = useRpc(artifactsCheck);
  const resolveOpenDirectory = useRpc(artifactsResolveOpenDirectory);
  const archiveArtifact = useRpc(artifactArchive);
  const restoreArtifact = useRpc(artifactRestore);
  const removeArtifact = useRpc(artifactRemove);
  const settings = useSettings(sideboardPrefsSettings);

  const [entries, setEntries] = useState<ArtifactEntry[] | null>(null);
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const [pendingOpen, setPendingOpen] = useState<PendingOpen | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const [busyAction, setBusyAction] = useState<BusyAction | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ArtifactEntry | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [group, setGroup] = useState<ArtifactGroup>("folder");
  const [sort, setSort] = useState<ArtifactSort>("newest");
  const [showArchived, setShowArchived] = useState(false);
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
    if (pendingOpen === null || entries === null) return;
    if (!entries.some((entry) => entry.key === pendingOpen.entry.key)) setPendingOpen(null);
  }, [entries, pendingOpen]);

  useEffect(() => {
    if (rowMenu === null || entries === null) return;
    if (!entries.some((entry) => entry.key === rowMenu.key)) setRowMenu(null);
  }, [entries, rowMenu]);

  useEffect(() => {
    if (deleteTarget === null || entries === null) return;
    if (!entries.some((entry) => entry.key === deleteTarget.key)) setDeleteTarget(null);
  }, [entries, deleteTarget]);

  const sections = useMemo(
    () => (entries === null ? [] : groupArtifacts(entries, { group, sort, query, showArchived })),
    [entries, group, sort, query, showArchived],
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

  const openEntry = useCallback(
    (entry: ArtifactEntry) => {
      setOpenMenu(null);
      setRowMenu(null);
      if (!isFileArtifactKind(entry.kind)) {
        if (entry.url) openUrl(entry.url);
        return;
      }
      if (missing.has(entry.key)) {
        toast.error("Nothing exists at this path right now");
        return;
      }
      const path = entry.path;
      if (path === null || navigation === undefined) {
        toast.error("Couldn't open artifact");
        return;
      }
      void (async () => {
        const projectRoots: string[] = [];
        if (
          entry.origin.projectId !== null &&
          (!entry.origin.workspaceDirectory || !entry.origin.projectRootPath)
        ) {
          try {
            const { entries: workspaces } = await paseo.workspaces.list();
            for (const workspace of workspaces) {
              if (workspace.projectId !== entry.origin.projectId) continue;
              const directory = workspace.projectRootPath ?? workspace.workspaceDirectory;
              if (directory) projectRoots.push(directory);
            }
          } catch {
            // Best-effort: fall back to the saved origin directories.
          }
        }
        const { directory } = await resolveOpenDirectory({
          directories: artifactOpenDirectories(entry, projectRoots),
        });
        return directory;
      })().then(
        (directory) => {
          if (directory === null) {
            toast.error("Couldn't open artifact");
            return;
          }
          setPendingOpen({ entry, path, directory });
        },
        (reason) => {
          toast.error(
            `Couldn't open artifact: ${reason instanceof Error ? reason.message : String(reason)}`,
          );
        },
      );
    },
    [missing, navigation, openUrl, paseo, resolveOpenDirectory, toast],
  );

  const finishOpen = useCallback(() => setPendingOpen(null), []);
  const failOpen = useCallback(
    (message: string) => {
      setPendingOpen(null);
      toast.error(`Couldn't open artifact: ${message}`);
    },
    [toast],
  );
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

  const archiveEntry = useCallback(
    (entry: ArtifactEntry) => {
      if (busyAction !== null) return;
      setBusyAction({ key: entry.key, action: "archive" });
      void archiveArtifact({ key: entry.key })
        .then(
          (result) => {
            if (result.ok) {
              toast.show("Archived artifact");
              setRowMenu((current) => (current?.key === entry.key ? null : current));
            } else {
              toast.error("Couldn't archive artifact");
            }
          },
          () => {
            toast.error("Couldn't archive artifact");
          },
        )
        .finally(() => setBusyAction(null));
    },
    [archiveArtifact, busyAction, toast],
  );

  const restoreEntry = useCallback(
    (entry: ArtifactEntry) => {
      if (busyAction !== null) return;
      setBusyAction({ key: entry.key, action: "restore" });
      void restoreArtifact({ key: entry.key })
        .then(
          (result) => {
            if (result.ok) {
              toast.show("Restored artifact");
              setRowMenu((current) => (current?.key === entry.key ? null : current));
            } else {
              toast.error("Couldn't restore artifact");
            }
          },
          () => {
            toast.error("Couldn't restore artifact");
          },
        )
        .finally(() => setBusyAction(null));
    },
    [busyAction, restoreArtifact, toast],
  );

  const confirmDelete = useCallback(() => {
    if (deleteTarget === null || busyAction !== null) return;
    setBusyAction({ key: deleteTarget.key, action: "delete" });
    void removeArtifact({ key: deleteTarget.key })
      .then(
        (result) => {
          if (result.ok) {
            toast.show("Removed permanently");
            setDeleteTarget(null);
            setRowMenu(null);
          } else {
            toast.error("Couldn't remove artifact");
          }
        },
        () => {
          toast.error("Couldn't remove artifact");
        },
      )
      .finally(() => setBusyAction(null));
  }, [busyAction, deleteTarget, removeArtifact, toast]);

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
  const archivedCount = entries.filter((entry) => entry.archivedAt !== null).length;
  const hasArchived = archivedCount > 0;
  const deleting =
    deleteTarget !== null &&
    busyAction?.key === deleteTarget.key &&
    busyAction.action === "delete";
  let filterIconColor = theme.colors.foregroundMuted;
  if (showArchived) filterIconColor = theme.colors.accent;
  else if (openMenu === "filter") filterIconColor = theme.colors.foreground;
  const filterButtonState = { expanded: openMenu === "filter", pressed: showArchived };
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
          <View style={styles.filterWrap}>
            <Pressable
              {...FILTER_BUTTON_ARIA}
              accessibilityRole="button"
              accessibilityLabel="Filter artifacts"
              accessibilityState={filterButtonState}
              aria-expanded={openMenu === "filter"}
              hitSlop={8}
              onPress={() => {
                setRowMenu(null);
                setOpenMenu(openMenu === "filter" ? null : "filter");
              }}
              style={styles.filterButton}
            >
              <Icon name="Filter" size={16} color={filterIconColor} />
            </Pressable>
            {openMenu === "filter" ? (
              <View style={styles.filterMenu}>
                <Pressable
                  accessibilityRole="switch"
                  accessibilityLabel="Show archived"
                  accessibilityState={{ checked: showArchived }}
                  aria-checked={showArchived}
                  onPress={() => setShowArchived((value) => !value)}
                  style={styles.filterRow}
                >
                  <Text style={styles.filterLabel}>Show archived</Text>
                  <Text style={styles.filterCount}>{archivedCount}</Text>
                  <View style={[styles.switchTrack, showArchived && styles.switchTrackOn]}>
                    <View style={[styles.switchKnob, showArchived && styles.switchKnobOn]} />
                  </View>
                </Pressable>
              </View>
            ) : null}
          </View>
        </View>
      </View>
      <ScrollView style={styles.body} contentContainerStyle={styles.listContent}>
        <ArtifactShelves
          theme={theme}
          styles={styles}
          sections={sections}
          group={group}
          missing={missing}
          collapsedGroups={collapsedGroups}
          rowMenuKey={rowMenu?.key ?? null}
          cardWidth={cardWidth}
          now={now}
          hasQuery={hasQuery}
          query={query}
          showArchived={showArchived}
          hasArchived={hasArchived}
          onOpen={openEntry}
          onOpenMenu={openRowMenu}
          onToggleGroup={toggleGroup}
          onClearSearch={() => setQuery("")}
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
      {openMenu !== null && (!compact || openMenu === "filter") ? (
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
          missing={missing.has(rowMenuEntry.key)}
          theme={theme}
          styles={styles}
          x={rowMenu.x}
          y={rowMenu.y}
          size={screenSize}
          busy={busyAction}
          onOpen={() => {
            const entry = rowMenuEntry;
            setRowMenu(null);
            openEntry(entry);
          }}
          onCopy={() => {
            const entry = rowMenuEntry;
            setRowMenu(null);
            copyLocation(entry);
          }}
          onArchive={() => {
            const entry = rowMenuEntry;
            archiveEntry(entry);
          }}
          onRestore={() => {
            const entry = rowMenuEntry;
            restoreEntry(entry);
          }}
          onDelete={() => {
            const entry = rowMenuEntry;
            setRowMenu(null);
            setDeleteTarget(entry);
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
                missing={missing.has(rowMenuEntry.key)}
                theme={theme}
                styles={styles}
                busy={busyAction}
                onOpen={() => {
                  const entry = rowMenuEntry;
                  setRowMenu(null);
                  openEntry(entry);
                }}
                onCopy={() => {
                  const entry = rowMenuEntry;
                  setRowMenu(null);
                  copyLocation(entry);
                }}
                onArchive={() => {
                  const entry = rowMenuEntry;
                  archiveEntry(entry);
                }}
                onRestore={() => {
                  const entry = rowMenuEntry;
                  restoreEntry(entry);
                }}
                onDelete={() => {
                  const entry = rowMenuEntry;
                  setRowMenu(null);
                  setDeleteTarget(entry);
                }}
              />
            ) : null}
          </Modal.Content>
        </Modal>
      ) : null}
      <Modal
        title="Remove permanently?"
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <Modal.Content>
          {deleteTarget !== null ? (
            <>
              <Text style={styles.confirmText}>
                Remove "{deleteTarget.title}" from the artifacts catalog? The source file or URL
                is unaffected. This cannot be undone.
              </Text>
              <View style={styles.confirmActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cancel"
                  accessibilityState={{ disabled: deleting }}
                  aria-disabled={deleting}
                  disabled={deleting}
                  onPress={() => setDeleteTarget(null)}
                  style={[styles.button, deleting && styles.disabledButton]}
                >
                  <Text style={styles.buttonText}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={deleting ? "Removing artifact" : "Remove permanently"}
                  accessibilityState={{ disabled: deleting }}
                  aria-disabled={deleting}
                  disabled={deleting}
                  onPress={confirmDelete}
                  style={[
                    styles.button,
                    styles.destructiveButton,
                    deleting && styles.disabledButton,
                  ]}
                >
                  <Text style={[styles.buttonText, styles.destructiveButtonText]}>
                    {deleting ? "Removing…" : "Remove permanently"}
                  </Text>
                </Pressable>
              </View>
            </>
          ) : null}
        </Modal.Content>
      </Modal>
      {pendingOpen !== null && navigation !== undefined ? (
        <ArtifactOpenRunner
          request={pendingOpen}
          navigation={navigation}
          onDone={finishOpen}
          onError={failOpen}
        />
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
  theme,
  styles,
  sections,
  group,
  missing,
  collapsedGroups,
  rowMenuKey,
  cardWidth,
  now,
  hasQuery,
  query,
  showArchived,
  hasArchived,
  onOpen,
  onOpenMenu,
  onToggleGroup,
  onClearSearch,
}: {
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  sections: ArtifactGroupSection[];
  group: ArtifactGroup;
  missing: ReadonlySet<string>;
  collapsedGroups: ReadonlySet<string>;
  rowMenuKey: string | null;
  cardWidth: number;
  now: number;
  hasQuery: boolean;
  query: string;
  showArchived: boolean;
  hasArchived: boolean;
  onOpen: (entry: ArtifactEntry) => void;
  onOpenMenu: (key: string, clientX: number, clientY: number) => void;
  onToggleGroup: (id: string) => void;
  onClearSearch: () => void;
}) {
  if (sections.length === 0) {
    let emptyTitle = "No artifacts yet";
    let emptyText =
      "Save files, images, links, pull requests, and tickets from Sideboard to find them here.";
    if (hasQuery) {
      emptyTitle = "No matching artifacts";
      emptyText = `Nothing matches "${query.trim()}".`;
    } else if (!showArchived && hasArchived) {
      emptyTitle = "No active artifacts";
      emptyText = "Archived artifacts are hidden. Turn on Show archived to see them.";
    }
    return (
      <View style={styles.emptyState}>
        <Icon
          name={hasQuery ? "Search" : "Bookmark"}
          size={24}
          color={theme.colors.foregroundMuted}
        />
        <Text style={styles.emptyTitle}>{emptyTitle}</Text>
        <Text style={styles.emptyText}>{emptyText}</Text>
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
                {section.entries.map((entry) => (
                  <ArtifactCard
                    key={entry.key}
                    entry={entry}
                    group={group}
                    missing={missing.has(entry.key)}
                    width={cardWidth}
                    menuOpen={rowMenuKey === entry.key}
                    now={now}
                    theme={theme}
                    styles={styles}
                    onOpen={() => onOpen(entry)}
                    onOpenMenu={(clientX, clientY) =>
                      onOpenMenu(entry.key, clientX, clientY)
                    }
                  />
                ))}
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
  missing,
  width,
  menuOpen,
  now,
  theme,
  styles,
  onOpen,
  onOpenMenu,
}: {
  entry: ArtifactEntry;
  group: ArtifactGroup;
  missing: boolean;
  width: number;
  menuOpen: boolean;
  now: number;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  onOpen: () => void;
  onOpenMenu: (clientX: number, clientY: number) => void;
}) {
  const { ref, hovered } = useHover();
  const menuButtonRef = useRef<View | null>(null);
  const fileKind = isFileArtifactKind(entry.kind);
  const dateLabel = formatRelativeTime(entry.addedAt, now);
  const workspaceText = entry.origin.workspaceName?.trim() || "";
  const projectText = entry.origin.projectName?.trim() || workspaceText;
  let metaText = projectText;
  let metaIcon: "folder" | "briefcase" | null = projectText ? "briefcase" : null;
  let secondaryText = "";
  if (fileKind) {
    if (group === "folder") {
      metaText = workspaceText;
      metaIcon = workspaceText ? "briefcase" : null;
    } else {
      metaText = entry.folder ?? "";
      metaIcon = metaText ? "folder" : null;
      if (group === "date") secondaryText = workspaceText;
    }
  } else if (!projectText) {
    metaText = artifactSourceLabel(entry);
    metaIcon = null;
  }
  const showFolderIcon = metaIcon === "folder";
  const showBriefcaseIcon = metaIcon === "briefcase";
  const lit = hovered || menuOpen;
  return (
    <View
      ref={ref}
      style={[styles.card, hovered && styles.cardHovered, { width }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${entry.title}`}
        onPress={onOpen}
        style={({ pressed }) => [styles.cardMain, pressed && { opacity: 0.7 }]}
      >
        <View style={styles.cardTopRow}>
          <Icon
            name={missing ? "AlertTriangle" : KIND_ICONS[entry.kind]}
            size={CARD_ICON_SIZE}
            color={missing ? theme.colors.statusWarning : theme.colors.foregroundMuted}
          />
        </View>
        <View style={styles.cardEyebrowRow}>
          <Text numberOfLines={1} style={styles.cardEyebrow}>
            {artifactSourceLabel(entry)}
          </Text>
          {entry.archivedAt !== null ? (
            <View style={styles.archivedChip}>
              <Text style={styles.archivedChipText}>Archived</Text>
            </View>
          ) : null}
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
                {showBriefcaseIcon ? (
                  <Icon name="Briefcase" size={12} color={theme.colors.foregroundMuted} />
                ) : null}
                <Text numberOfLines={1} style={styles.cardMetaText}>
                  {metaText}
                </Text>
              </View>
            ) : null}
            {secondaryText ? (
              <View style={styles.cardMetaLocation}>
                <Icon name="Briefcase" size={12} color={theme.colors.foregroundMuted} />
                <Text numberOfLines={1} style={styles.cardMetaText}>
                  {secondaryText}
                </Text>
              </View>
            ) : null}
          </View>
          {dateLabel ? <Text style={styles.cardTime}>{dateLabel}</Text> : null}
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
    </View>
  );
}

function ArtifactRowMenuItems({
  entry,
  missing,
  theme,
  styles,
  busy,
  onOpen,
  onCopy,
  onArchive,
  onRestore,
  onDelete,
}: {
  entry: ArtifactEntry;
  missing: boolean;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  busy: BusyAction | null;
  onOpen: () => void;
  onCopy: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const fileKind = isFileArtifactKind(entry.kind);
  const archived = entry.archivedAt !== null;
  const mutating = busy !== null;
  const archiveBusy = busy?.key === entry.key && busy.action === "archive";
  const restoreBusy = busy?.key === entry.key && busy.action === "restore";
  return (
    <>
      {missing ? null : (
        <>
          <ArtifactOpenMenuItem entry={entry} theme={theme} styles={styles} onPress={onOpen} />
          <View style={styles.rowMenuDivider} />
        </>
      )}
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
      {archived ? (
        <>
          <RowActionMenuItem
            label="Restore"
            busyLabel="Restoring…"
            icon="RotateCcw"
            busy={restoreBusy}
            disabled={mutating}
            theme={theme}
            styles={styles}
            onPress={onRestore}
          />
          <RowActionMenuItem
            label="Remove permanently…"
            busyLabel="Removing…"
            icon="Trash2"
            busy={false}
            disabled={mutating}
            theme={theme}
            styles={styles}
            onPress={onDelete}
          />
        </>
      ) : (
        <RowActionMenuItem
          label="Archive"
          busyLabel="Archiving…"
          icon="Archive"
          busy={archiveBusy}
          disabled={mutating}
          theme={theme}
          styles={styles}
          onPress={onArchive}
        />
      )}
    </>
  );
}

function ArtifactOpenMenuItem({
  entry,
  theme,
  styles,
  onPress,
}: {
  entry: ArtifactEntry;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  onPress: () => void;
}) {
  if (!isFileArtifactKind(entry.kind)) {
    return (
      <OpenMenuItem label="Open in browser" theme={theme} styles={styles} onPress={onPress} />
    );
  }
  const workspaceId = entry.origin.workspaceId;
  if (workspaceId === null) {
    return (
      <OpenMenuItem
        label="Open in new workspace"
        theme={theme}
        styles={styles}
        onPress={onPress}
      />
    );
  }
  return (
    <WorkspaceOpenMenuItem
      workspaceId={workspaceId}
      theme={theme}
      styles={styles}
      onPress={onPress}
    />
  );
}

function WorkspaceOpenMenuItem({
  workspaceId,
  theme,
  styles,
  onPress,
}: {
  workspaceId: string;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  onPress: () => void;
}) {
  const workspace = useWorkspace(workspaceId);
  const label = workspace === null ? "Open in new workspace" : "Open in workspace";
  return <OpenMenuItem label={label} theme={theme} styles={styles} onPress={onPress} />;
}

function OpenMenuItem({
  label,
  theme,
  styles,
  onPress,
}: {
  label: string;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.rowMenuItem, pressed && styles.rowMenuItemPressed]}
    >
      <Icon name="ExternalLink" size={14} color={theme.colors.foreground} />
      <Text style={styles.rowMenuItemText}>{label}</Text>
    </Pressable>
  );
}

function RowActionMenuItem({
  label,
  busyLabel,
  icon,
  busy,
  disabled,
  theme,
  styles,
  onPress,
}: {
  label: string;
  busyLabel: string;
  icon: string;
  busy: boolean;
  disabled: boolean;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  onPress: () => void;
}) {
  const inactive = busy || disabled;
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={busy ? busyLabel : label}
      accessibilityState={{ disabled: inactive }}
      aria-disabled={inactive}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.rowMenuItem,
        pressed && styles.rowMenuItemPressed,
        inactive && styles.disabledButton,
      ]}
    >
      <Icon name={icon} size={14} color={theme.colors.foreground} />
      <Text style={styles.rowMenuItemText}>{busy ? busyLabel : label}</Text>
    </Pressable>
  );
}

function ArtifactRowMenuLayer({
  entry,
  missing,
  theme,
  styles,
  x,
  y,
  size,
  busy,
  onOpen,
  onCopy,
  onArchive,
  onRestore,
  onDelete,
  onClose,
}: {
  entry: ArtifactEntry;
  missing: boolean;
  theme: PluginTheme;
  styles: Record<string, TextStyle>;
  x: number;
  y: number;
  size: { width: number; height: number };
  busy: BusyAction | null;
  onOpen: () => void;
  onCopy: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const archived = entry.archivedAt !== null;
  const itemCount = (missing ? 1 : 2) + (archived ? 2 : 1);
  const dividerCount = missing ? 1 : 2;
  const height =
    ROW_MENU_ITEM_HEIGHT * itemCount +
    ROW_MENU_DIVIDER_HEIGHT * dividerCount +
    ROW_MENU_PADDING * 2;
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
          missing={missing}
          theme={theme}
          styles={styles}
          busy={busy}
          onOpen={onOpen}
          onCopy={onCopy}
          onArchive={onArchive}
          onRestore={onRestore}
          onDelete={onDelete}
        />
      </View>
    </>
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

function ArtifactOpenRunner({
  request,
  navigation,
  onDone,
  onError,
}: {
  request: PendingOpen;
  navigation: NonNullable<PluginScreenProps["navigation"]>;
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const workspaceId = request.entry.origin.workspaceId;
  if (workspaceId !== null) {
    return (
      <OriginatedOpenRunner
        workspaceId={workspaceId}
        path={request.path}
        directory={request.directory}
        navigation={navigation}
        onDone={onDone}
        onError={onError}
      />
    );
  }
  return (
    <NewWorkspaceOpenRunner
      path={request.path}
      directory={request.directory}
      navigation={navigation}
      onDone={onDone}
      onError={onError}
    />
  );
}

function OriginatedOpenRunner({
  workspaceId,
  path,
  directory,
  navigation,
  onDone,
  onError,
}: {
  workspaceId: string;
  path: string;
  directory: string;
  navigation: NonNullable<PluginScreenProps["navigation"]>;
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const workspace = useWorkspace(workspaceId);
  if (workspace === null) {
    return (
      <NewWorkspaceOpenRunner
        path={path}
        directory={directory}
        navigation={navigation}
        onDone={onDone}
        onError={onError}
      />
    );
  }
  return (
    <OpenInExistingWorkspace
      workspaceId={workspaceId}
      path={path}
      navigation={navigation}
      onOpened={onDone}
      onError={onError}
    />
  );
}

async function resolveArtifactWorkspace(paseo: PluginPaseoApi, directory: string) {
  const { entries } = await paseo.workspaces.list({
    includeBackground: true,
    filter: { cwd: directory },
  });
  const existing = selectReusableWorkspace(entries, directory);
  if (existing !== null) return existing.id;
  const handle = await paseo.workspaces.create({
    source: { kind: "directory", path: directory },
    background: true,
    metadata: ARTIFACT_WORKSPACE_METADATA,
  });
  return handle.id;
}

function NewWorkspaceOpenRunner({
  path,
  directory,
  navigation,
  onDone,
  onError,
}: {
  path: string;
  directory: string;
  navigation: NonNullable<PluginScreenProps["navigation"]>;
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const paseo = usePaseo();
  const [pendingWorkspaceId, setPendingWorkspaceId] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const startedRef = useRef(false);
  const callbacksRef = useRef({ onDone, onError });
  callbacksRef.current = { onDone, onError };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void Promise.resolve()
      .then(() => resolveArtifactWorkspace(paseo, directory))
      .then(
        (workspaceId) => {
          if (!mountedRef.current) return;
          setPendingWorkspaceId(workspaceId);
        },
        (reason) => {
          if (!mountedRef.current) return;
          callbacksRef.current.onError(reason instanceof Error ? reason.message : String(reason));
        },
      );
  }, [directory, paseo]);

  if (pendingWorkspaceId === null) return null;
  return (
    <OpenInNewWorkspace
      workspaceId={pendingWorkspaceId}
      path={path}
      navigation={navigation}
      onOpened={() => callbacksRef.current.onDone()}
      onError={(message) => callbacksRef.current.onError(message)}
    />
  );
}
