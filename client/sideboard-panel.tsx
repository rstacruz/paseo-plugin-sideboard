import type { PluginTheme } from "@getpaseo/plugin";
import {
  type PluginWorkspaceLayoutState,
  type PluginWorkspacePanelProps,
  openExternalUrl,
  useRpc,
  useSettings,
  useSubscription,
  useWorkspace,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { copyText, Icon, Loading, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { z } from "zod";
import {
  artifactArchive,
  artifactSave,
  artifactsWatch,
  sideboardPrefsSettings,
  sideboardRefresh,
  sideboardWatch,
  type DocEntry,
  type ImageEntry,
  type ImagesView,
  type LinkEntry,
  type PullRequestEntry,
  type TicketEntry,
} from "../shared/contract";
import {
  ARTIFACT_BOOKMARK_COLOR,
  artifactCandidateForTarget,
  artifactMenuAction,
  artifactOriginFromWorkspace,
} from "../shared/artifact-candidates";
import { simplifiedLinkUrl } from "../shared/links";
import { pullRequestReference } from "../shared/pull-requests";
import {
  applyPinChanges,
  filePinKey,
  imagePinKey,
  linkPinKey,
  pinnedFirst,
  pullRequestPinKey,
  ticketPinKey,
  type PinChanges,
} from "../shared/pins";
import { addRemovedId, mergeRemoved, withoutRemoved } from "../shared/removal";
import { sectionItems, type SectionKey } from "../shared/sections";
import { formatRelativeTime } from "../shared/time";
import { asDom, useContextMenu, useHover, type DomEvent, type DomEventTarget } from "./dom";
import { ImageGrid } from "./image-grid";

const agentIdParam = z.string().min(1);
const EMPTY_IDS: readonly string[] = [];
const MENU_W = 200;
const MENU_ITEM_H = 30;
const MENU_DIVIDER_H = 9;
const MERGED_COLOR = "#8b5cf6";
const VIEW_TOGGLE_SIZE = 22;
const ROW_MENU_SIZE = 28;
const ROW_MENU_BOTTOM = 2;
const ROW_MENU_TITLE_GAP = 2;
const ROW_PADDING_Y = 6;
const TITLE_LINE_HEIGHT = 17;
const SUBTEXT_LINE_HEIGHT = 15;
const SUBTEXT_RIGHT_INSET = ROW_MENU_SIZE + 4;
const ROW_MENU_ICON_SIZE = 15;
const META_RIGHT_INSET = (ROW_MENU_SIZE - ROW_MENU_ICON_SIZE) / 2;
const PR_CARD_MENU_SIZE = 26;

declare const document: DomEventTarget | undefined;

interface MenuEntry {
  icon: string;
  label: string;
  onPress: () => void;
}

type MenuTarget =
  | { kind: "file"; entry: DocEntry }
  | { kind: "image"; entry: ImageEntry }
  | { kind: "link"; entry: LinkEntry }
  | { kind: "pullRequest"; entry: PullRequestEntry }
  | { kind: "ticket"; entry: TicketEntry };

interface MenuState {
  x: number;
  y: number;
  target: MenuTarget;
}

interface SideboardSnapshot {
  files: DocEntry[];
  images: ImageEntry[];
  pullRequests: PullRequestEntry[];
  tickets: TicketEntry[];
  links: LinkEntry[];
}

interface RemovedPending {
  files: readonly string[];
  images: readonly string[];
  links: readonly string[];
  pullRequests: readonly string[];
  tickets: readonly string[];
}

const EMPTY_PENDING: RemovedPending = {
  files: [],
  images: [],
  links: [],
  pullRequests: [],
  tickets: [],
};
const EMPTY_PIN_CHANGES: PinChanges = {};

function pinKeyForTarget(target: MenuTarget) {
  if (target.kind === "file") return filePinKey(target.entry.path);
  if (target.kind === "image") return imagePinKey(target.entry.path);
  if (target.kind === "link") return linkPinKey(target.entry.url);
  if (target.kind === "pullRequest") return pullRequestPinKey(target.entry.url);
  return ticketPinKey(target.entry.url);
}

/** A light foreground means a dark theme. Hover overlays follow the host sidebar background. */
function overlays(theme: PluginTheme) {
  const fg = theme.colors.foreground;
  let light = 0.9;
  const hex = /^#([0-9a-f]{6})/i.exec(fg);
  const rgb = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(fg);
  if (hex) {
    const v = parseInt(hex[1]!, 16);
    light = (((v >> 16) & 255) + ((v >> 8) & 255) + (v & 255)) / 765;
  } else if (rgb) {
    light = (Number(rgb[1]) + Number(rgb[2]) + Number(rgb[3])) / 765;
  }
  const dark = light > 0.5;
  return {
    hover: dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)",
    active: dark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.08)",
  };
}

function paramAgentId(params: PluginWorkspaceLayoutState["tabs"][number]["params"]) {
  const parsed = agentIdParam.safeParse(params.agentId);
  return parsed.success ? parsed.data : null;
}

function focusedAgentId(state: PluginWorkspaceLayoutState) {
  const focused = state.tabs.find((tab) => tab.id === state.focusedTabId);
  if (focused?.panelId !== "paseo/agent") return null;
  return paramAgentId(focused.params);
}

function firstAgentId(state: PluginWorkspaceLayoutState) {
  for (const tab of state.tabs) {
    if (tab.panelId !== "paseo/agent") continue;
    const agentId = paramAgentId(tab.params);
    if (agentId) return agentId;
  }
  return null;
}

interface RowStatus {
  label: string;
  color: string;
}

function pullRequestRowText(entry: PullRequestEntry) {
  const reference = pullRequestReference(entry);
  return { title: entry.title ?? reference, subtitle: entry.title ? reference : "" };
}

function pullRequestStatus(entry: PullRequestEntry, theme: PluginTheme) {
  switch (entry.state) {
    case "open":
      return { label: "Open", color: theme.colors.statusSuccess };
    case "draft":
      return { label: "Draft", color: theme.colors.foregroundMuted };
    case "merged":
      return { label: "Merged", color: MERGED_COLOR };
    case "closed":
      return { label: "Closed", color: theme.colors.statusDanger };
    default:
      return null;
  }
}

function ticketStatus(entry: TicketEntry, theme: PluginTheme) {
  if (entry.state === "unknown") return null;
  const label = entry.stateLabel ?? entry.state;
  switch (entry.state) {
    case "open":
      return { label, color: theme.colors.accent };
    case "in_progress":
      return { label, color: theme.colors.statusWarning };
    case "done":
      return { label, color: theme.colors.statusSuccess };
    case "canceled":
    case "closed":
      return { label, color: theme.colors.foregroundMuted };
    default:
      return null;
  }
}

function EmptyState({ theme, compact, children }: { theme: PluginTheme; compact: boolean; children: string }) {
  return (
    <View
      style={{
        flex: 1,
        padding: compact ? 16 : 20,
        backgroundColor: theme.colors.surface0,
      }}
    >
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 16 }}>{children}</Text>
    </View>
  );
}

function SideboardBlankState({
  theme,
  compact,
  removedAll,
}: {
  theme: PluginTheme;
  compact: boolean;
  removedAll: boolean;
}) {
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        padding: compact ? 24 : 32,
        gap: 6,
        backgroundColor: theme.colors.surface0,
      }}
    >
      <Icon name="BookOpen" size={20} color={theme.colors.foregroundMuted} />
      <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "500" }}>
        {removedAll ? "Sideboard is empty" : "No pull requests, tickets, files, images, or links yet"}
      </Text>
      <Text
        style={{
          color: theme.colors.foregroundMuted,
          fontSize: 12,
          lineHeight: 16,
          textAlign: "center",
        }}
      >
        {removedAll
          ? "Removed items stay hidden on this device."
          : "Pull requests, tickets, files, images, and links mentioned in this chat will appear here."}
      </Text>
    </View>
  );
}

export function SideboardPanel({ workspaceId, theme, layout, navigation }: PluginWorkspacePanelProps) {
  const openInPaseo = navigation?.openBrowser
    ? (url: string) => navigation.openBrowser?.({ url, workspaceId })
    : undefined;
  const focusedId = useWorkspaceLayout(workspaceId, focusedAgentId);
  const fallbackId = useWorkspaceLayout(workspaceId, firstAgentId);
  const lastAgentRef = useRef<string | null>(null);
  if (focusedId) lastAgentRef.current = focusedId;
  const agentId = focusedId ?? lastAgentRef.current ?? fallbackId;

  if (!agentId) {
    return (
      <EmptyState theme={theme} compact={layout.compact}>
        Open a chat to see its sideboard.
      </EmptyState>
    );
  }

  return (
    <SideboardList
      key={agentId}
      workspaceId={workspaceId}
      agentId={agentId}
      theme={theme}
      compact={layout.compact}
      openInPaseo={openInPaseo}
    />
  );
}

function SideboardList({
  workspaceId,
  agentId,
  theme,
  compact,
  openInPaseo,
}: {
  workspaceId: string;
  agentId: string;
  theme: PluginTheme;
  compact: boolean;
  openInPaseo?: (url: string) => void;
}) {
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const workspace = useWorkspace(workspaceId);
  const toast = useToast();
  const copy = (text: string, message: string) =>
    void copyText(text).then(
      () => toast.show(message),
      () => toast.error("Copy failed"),
    );
  const refreshSideboard = useRpc(sideboardRefresh);
  const saveArtifact = useRpc(artifactSave);
  const archiveArtifact = useRpc(artifactArchive);
  const [savedArtifactKeys, setSavedArtifactKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [refreshing, setRefreshing] = useState(false);
  const [snapshot, setSnapshot] = useState<SideboardSnapshot | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const subscription = useSubscription(sideboardWatch, { agentId }, (event) => {
    if (event.type === "snapshot") {
      setSnapshot({
        files: event.files,
        images: event.images,
        pullRequests: event.pullRequests,
        tickets: event.tickets,
        links: event.links,
      });
    }
  });
  useSubscription(artifactsWatch, {}, (event) => {
    setSavedArtifactKeys(
      new Set(
        event.entries.flatMap((entry) => (entry.archivedAt === null ? [entry.key] : [])),
      ),
    );
  });

  const prefs = useSettings(sideboardPrefsSettings);
  const [pendingRemoved, setPendingRemoved] = useState<RemovedPending>(EMPTY_PENDING);
  const [pendingPinned, setPendingPinned] = useState<PinChanges>(EMPTY_PIN_CHANGES);
  const [pendingImagesView, setPendingImagesView] = useState<ImagesView | null>(null);
  const [expandedSections, setExpandedSections] = useState<Partial<Record<SectionKey, boolean>>>({});
  const [linksOpen, setLinksOpen] = useState(true);
  const attemptedPending = useRef<{
    removed: RemovedPending;
    pins: PinChanges;
    imagesView: ImagesView | null;
  } | null>(null);
  const storedRemovedFiles =
    prefs.status === "ready" ? (prefs.values.removed[agentId] ?? EMPTY_IDS) : EMPTY_IDS;
  const storedRemovedImages =
    prefs.status === "ready" ? (prefs.values.removedImages[agentId] ?? EMPTY_IDS) : EMPTY_IDS;
  const storedRemovedPullRequests =
    prefs.status === "ready" ? (prefs.values.removedPullRequests[agentId] ?? EMPTY_IDS) : EMPTY_IDS;
  const storedRemovedTickets =
    prefs.status === "ready" ? (prefs.values.removedTickets[agentId] ?? EMPTY_IDS) : EMPTY_IDS;
  const storedRemovedLinks =
    prefs.status === "ready" ? (prefs.values.removedLinks[agentId] ?? EMPTY_IDS) : EMPTY_IDS;
  const storedPinned =
    prefs.status === "ready" ? (prefs.values.pinned[agentId] ?? EMPTY_IDS) : EMPTY_IDS;
  const removedFiles = useMemo(
    () => mergeRemoved(storedRemovedFiles, pendingRemoved.files),
    [storedRemovedFiles, pendingRemoved.files],
  );
  const removedImages = useMemo(
    () => mergeRemoved(storedRemovedImages, pendingRemoved.images),
    [storedRemovedImages, pendingRemoved.images],
  );
  const storedImagesView: ImagesView = prefs.status === "ready" ? prefs.values.imagesView : "grid";
  const imagesView: ImagesView = pendingImagesView ?? storedImagesView;
  const removedPullRequests = useMemo(
    () => mergeRemoved(storedRemovedPullRequests, pendingRemoved.pullRequests),
    [storedRemovedPullRequests, pendingRemoved.pullRequests],
  );
  const removedTickets = useMemo(
    () => mergeRemoved(storedRemovedTickets, pendingRemoved.tickets),
    [storedRemovedTickets, pendingRemoved.tickets],
  );
  const removedLinks = useMemo(
    () => mergeRemoved(storedRemovedLinks, pendingRemoved.links),
    [storedRemovedLinks, pendingRemoved.links],
  );
  const pinnedKeys = useMemo(
    () => applyPinChanges(storedPinned, pendingPinned),
    [storedPinned, pendingPinned],
  );
  const pinnedSet = useMemo(() => new Set(pinnedKeys), [pinnedKeys]);

  useEffect(() => {
    if (prefs.status !== "ready" || prefs.saving) return;
    const hasRemovals =
      pendingRemoved.files.length > 0 ||
      pendingRemoved.images.length > 0 ||
      pendingRemoved.links.length > 0 ||
      pendingRemoved.pullRequests.length > 0 ||
      pendingRemoved.tickets.length > 0;
    const hasPinChanges = Object.keys(pendingPinned).length > 0;
    const nextImagesView = pendingImagesView ?? prefs.values.imagesView;
    const viewChanged = nextImagesView !== prefs.values.imagesView;
    if (!hasRemovals && !hasPinChanges && !viewChanged) return;
    const storedFiles = prefs.values.removed[agentId] ?? EMPTY_IDS;
    const storedImages = prefs.values.removedImages[agentId] ?? EMPTY_IDS;
    const storedPrs = prefs.values.removedPullRequests[agentId] ?? EMPTY_IDS;
    const storedTickets = prefs.values.removedTickets[agentId] ?? EMPTY_IDS;
    const storedLinks = prefs.values.removedLinks[agentId] ?? EMPTY_IDS;
    const mergedFiles = mergeRemoved(storedFiles, pendingRemoved.files);
    const mergedImages = mergeRemoved(storedImages, pendingRemoved.images);
    const mergedPrs = mergeRemoved(storedPrs, pendingRemoved.pullRequests);
    const mergedTickets = mergeRemoved(storedTickets, pendingRemoved.tickets);
    const mergedLinks = mergeRemoved(storedLinks, pendingRemoved.links);
    const storedPinned = prefs.values.pinned[agentId] ?? EMPTY_IDS;
    const mergedPinned = applyPinChanges(storedPinned, pendingPinned);
    const removedChanged =
      mergedFiles.length !== storedFiles.length ||
      mergedImages.length !== storedImages.length ||
      mergedLinks.length !== storedLinks.length ||
      mergedPrs.length !== storedPrs.length ||
      mergedTickets.length !== storedTickets.length;
    const pinnedChanged =
      storedPinned.length !== mergedPinned.length ||
      mergedPinned.some((key) => !storedPinned.includes(key));
    if (!removedChanged && !pinnedChanged && !viewChanged) return;
    if (
      attemptedPending.current?.removed === pendingRemoved &&
      attemptedPending.current?.pins === pendingPinned &&
      attemptedPending.current?.imagesView === pendingImagesView
    ) {
      return;
    }
    attemptedPending.current = {
      removed: pendingRemoved,
      pins: pendingPinned,
      imagesView: pendingImagesView,
    };
    void prefs.save(
      {
        ...prefs.values,
        removed: { ...prefs.values.removed, [agentId]: [...mergedFiles] },
        removedImages: { ...prefs.values.removedImages, [agentId]: [...mergedImages] },
        removedPullRequests: { ...prefs.values.removedPullRequests, [agentId]: [...mergedPrs] },
        removedTickets: { ...prefs.values.removedTickets, [agentId]: [...mergedTickets] },
        removedLinks: { ...prefs.values.removedLinks, [agentId]: [...mergedLinks] },
        pinned: { ...prefs.values.pinned, [agentId]: [...mergedPinned] },
        imagesView: nextImagesView,
      },
      prefs.revision,
    );
  }, [pendingRemoved, pendingPinned, pendingImagesView, prefs, agentId]);

  const onRefresh = useCallback(() => {
    if (refreshing) return;
    setRefreshing(true);
    void refreshSideboard({ agentId })
      .catch((error) => {
        console.error("[paseo-sideboard] refresh failed:", error);
      })
      .finally(() => setRefreshing(false));
  }, [refreshing, refreshSideboard, agentId]);

  const setPinned = useCallback((target: MenuTarget, nextPinned: boolean) => {
    const key = pinKeyForTarget(target);
    setPendingPinned((prev) => (prev[key] === nextPinned ? prev : { ...prev, [key]: nextPinned }));
  }, []);

  const saveToArtifacts = useCallback(
    (target: MenuTarget) => {
      const candidate = artifactCandidateForTarget(target, artifactOriginFromWorkspace(workspace));
      void saveArtifact({ candidate }).then(
        (result) => {
          if (result.ok) toast.show("Bookmarked artifact");
          else toast.error("Couldn't bookmark artifact");
        },
        (error) => {
          console.error("[paseo-sideboard] save to artifacts failed:", error);
          toast.error("Couldn't bookmark artifact");
        },
      );
    },
    [saveArtifact, toast, workspace],
  );

  const removeFromArtifacts = useCallback(
    (key: string) => {
      void archiveArtifact({ key }).then(
        (result) => {
          if (result.ok) toast.show("Removed bookmark");
          else toast.error("Couldn't remove bookmark");
        },
        (error) => {
          console.error("[paseo-sideboard] remove from artifacts failed:", error);
          toast.error("Couldn't remove bookmark");
        },
      );
    },
    [archiveArtifact, toast],
  );

  const remove = useCallback((target: MenuTarget) => {
    const key = pinKeyForTarget(target);
    setPendingPinned((prev) => (prev[key] === false ? prev : { ...prev, [key]: false }));
    setPendingRemoved((prev) => {
      if (target.kind === "file") {
        return { ...prev, files: addRemovedId(prev.files, target.entry.path) };
      }
      if (target.kind === "image") {
        return { ...prev, images: addRemovedId(prev.images, target.entry.path) };
      }
      if (target.kind === "link") {
        return { ...prev, links: addRemovedId(prev.links, target.entry.url) };
      }
      if (target.kind === "pullRequest") {
        return { ...prev, pullRequests: addRemovedId(prev.pullRequests, target.entry.url) };
      }
      return { ...prev, tickets: addRemovedId(prev.tickets, target.entry.url) };
    });
  }, []);

  const colors = useMemo(() => overlays(theme), [theme]);
  const rootRef = useRef<View | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [menu, setMenu] = useState<MenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const openMenu = useCallback((clientX: number, clientY: number, target: MenuTarget) => {
    if (Platform.OS === "web") {
      const rect = asDom(rootRef.current)?.getBoundingClientRect();
      setMenu({ x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0), target });
      return;
    }
    rootRef.current?.measure?.((_x, _y, _width, _height, pageX, pageY) => {
      setMenu({ x: clientX - pageX, y: clientY - pageY, target });
    });
  }, []);

  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        backgroundColor: theme.colors.surface0,
      },
      content: {
        paddingVertical: 4,
      },
      error: {
        color: theme.colors.statusDanger,
        fontSize: 12,
        padding: compact ? 16 : 12,
      },
    }),
    [theme, compact],
  );

  if (subscription.status === "error") {
    return (
      <View style={styles.screen}>
        <Text style={styles.error}>{subscription.error.message}</Text>
      </View>
    );
  }

  if (snapshot === null) return <Loading />;

  const visiblePullRequests = pinnedFirst(
    withoutRemoved(snapshot.pullRequests, (entry) => entry.url, removedPullRequests),
    pinnedSet,
    (entry) => pullRequestPinKey(entry.url),
  );
  const visibleTickets = pinnedFirst(
    withoutRemoved(snapshot.tickets, (entry) => entry.url, removedTickets),
    pinnedSet,
    (entry) => ticketPinKey(entry.url),
  );
  const visibleFiles = pinnedFirst(
    withoutRemoved(snapshot.files, (entry) => entry.path, removedFiles),
    pinnedSet,
    (entry) => filePinKey(entry.path),
  );
  const visibleImages = pinnedFirst(
    withoutRemoved(snapshot.images, (entry) => entry.path, removedImages),
    pinnedSet,
    (entry) => imagePinKey(entry.path),
  );
  const visibleLinks = pinnedFirst(
    withoutRemoved(snapshot.links, (entry) => entry.url, removedLinks),
    pinnedSet,
    (entry) => linkPinKey(entry.url),
  );
  const isEmpty =
    visiblePullRequests.length === 0 &&
    visibleTickets.length === 0 &&
    visibleFiles.length === 0 &&
    visibleImages.length === 0 &&
    visibleLinks.length === 0;
  const removedAll =
    snapshot.pullRequests.length > 0 ||
    snapshot.tickets.length > 0 ||
    snapshot.files.length > 0 ||
    snapshot.images.length > 0 ||
    snapshot.links.length > 0;

  const shownPullRequests = sectionItems(visiblePullRequests, expandedSections.pullRequests === true);
  const shownTickets = sectionItems(visibleTickets, expandedSections.tickets === true);
  const shownFiles = sectionItems(visibleFiles, expandedSections.files === true);
  const shownImages = sectionItems(visibleImages, expandedSections.images === true);
  const toggleSection = (key: SectionKey) =>
    setExpandedSections((prev) => ({ ...prev, [key]: prev[key] !== true }));
  const showMoreFooter = (key: SectionKey, total: number, shown: number) =>
    total <= shown ? null : (
      <ShowMoreButton
        theme={theme}
        compact={compact}
        expanded={expandedSections[key] === true}
        remaining={total - shown}
        onPress={() => toggleSection(key)}
      />
    );
  const pinnedLinks = visibleLinks.filter((entry) => pinnedSet.has(linkPinKey(entry.url)));
  const shownLinks = linksOpen
    ? sectionItems(visibleLinks, expandedSections.links === true)
    : pinnedLinks;
  let linksFooter: ReactNode = null;
  if (!linksOpen) {
    if (visibleLinks.length > pinnedLinks.length) {
      const hiddenCount = visibleLinks.length - pinnedLinks.length;
      linksFooter = (
        <ShowMoreButton
          theme={theme}
          compact={compact}
          expanded={false}
          remaining={hiddenCount}
          collapsedLabel={`Show links (${hiddenCount})`}
          onPress={() => setLinksOpen(true)}
        />
      );
    }
  } else if (visibleLinks.length > shownLinks.length) {
    linksFooter = showMoreFooter("links", visibleLinks.length, shownLinks.length);
  } else if (visibleLinks.length > pinnedLinks.length) {
    linksFooter = (
      <ShowMoreButton
        theme={theme}
        compact={compact}
        expanded={true}
        remaining={0}
        onPress={() => {
          setLinksOpen(false);
          setExpandedSections((prev) => ({ ...prev, links: false }));
        }}
      />
    );
  }

  const menuPinKey = menu ? pinKeyForTarget(menu.target) : null;
  const menuPinned = menuPinKey ? pinnedSet.has(menuPinKey) : false;
  const menuUrl =
    menu && menu.target.kind !== "file" && menu.target.kind !== "image"
      ? menu.target.entry.url
      : null;
  const menuFilePath =
    menu && (menu.target.kind === "file" || menu.target.kind === "image")
      ? menu.target.entry.path
      : null;
  const menuRelativePath =
    menu && (menu.target.kind === "file" || menu.target.kind === "image")
      ? menu.target.entry.relativePath
      : null;
  const menuArtifactAction = menu ? artifactMenuAction(menu.target, savedArtifactKeys) : null;
  const menuGroups: MenuEntry[][] = menu
    ? [
        [
          ...(openInPaseo && menuUrl
            ? [
                {
                  icon: "Globe",
                  label: "Open in Paseo",
                  onPress: () => openInPaseo(menuUrl),
                },
              ]
            : []),
          ...(menuUrl
            ? [
                {
                  icon: "ExternalLink",
                  label: "Open in default browser",
                  onPress: () => {
                    void openExternalUrl(menuUrl).catch((error) => {
                      console.error("[paseo-sideboard] could not open link:", error);
                    });
                  },
                },
              ]
            : []),
        ],
        [
          ...(menuUrl
            ? [
                {
                  icon: "Copy",
                  label: "Copy URL",
                  onPress: () => copy(menuUrl, "URL copied"),
                },
              ]
            : []),
          ...(menuFilePath
            ? [
                {
                  icon: "Copy",
                  label: "Copy absolute path",
                  onPress: () => copy(menuFilePath, "Absolute path copied"),
                },
              ]
            : []),
          ...(menuRelativePath
            ? [
                {
                  icon: "Copy",
                  label: "Copy relative path",
                  onPress: () => copy(menuRelativePath, "Relative path copied"),
                },
              ]
            : []),
        ],
        [
          {
            icon: menuPinned ? "PinOff" : "Pin",
            label: menuPinned ? "Unpin" : "Pin",
            onPress: () => setPinned(menu.target, !menuPinned),
          },
          ...(menuArtifactAction
            ? [
                {
                  icon: menuArtifactAction.icon,
                  label: menuArtifactAction.label,
                  onPress: () => {
                    if (menuArtifactAction.kind === "save") saveToArtifacts(menu.target);
                    else removeFromArtifacts(menuArtifactAction.key);
                  },
                },
              ]
            : []),
          { icon: "X", label: "Remove from sideboard", onPress: () => remove(menu.target) },
        ],
      ].filter((group) => group.length > 0)
    : [];

  return (
    <View
      ref={rootRef}
      style={styles.screen}
      onLayout={(event) =>
        setSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })
      }
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-end",
          paddingHorizontal: compact ? 14 : 12,
          paddingTop: 4,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh sideboard"
          disabled={refreshing}
          onPress={onRefresh}
          style={{
            width: ROW_MENU_SIZE,
            height: ROW_MENU_SIZE,
            borderRadius: 6,
            alignItems: "center",
            justifyContent: "center",
            opacity: refreshing ? 0.45 : 1,
          }}
        >
          <Icon name="RefreshCw" size={ROW_MENU_ICON_SIZE} color={theme.colors.foregroundMuted} />
        </Pressable>
      </View>
      {isEmpty ? (
        <SideboardBlankState theme={theme} compact={compact} removedAll={removedAll} />
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} testID="paseo-sideboard">
          {visiblePullRequests.length > 0 ? (
            <SideboardSection
              theme={theme}
              compact={compact}
              title="Pull requests"
              footer={showMoreFooter("pullRequests", visiblePullRequests.length, shownPullRequests.length)}
            >
              {shownPullRequests.map((entry) => (
                <PullRequestCard
                  key={entry.url}
                  entry={entry}
                  pinned={pinnedSet.has(pullRequestPinKey(entry.url))}
                  bookmarked={savedArtifactKeys.has(pullRequestPinKey(entry.url))}
                  now={now}
                  theme={theme}
                  colors={colors}
                  compact={compact}
                  menuOpen={
                    menu?.target.kind === "pullRequest" && menu.target.entry.url === entry.url
                  }
                  onOpen={() => {
                    void openExternalUrl(entry.url).catch((error) => {
                      console.error("[paseo-sideboard] could not open pull request:", error);
                    });
                  }}
                  onOpenMenu={(clientX, clientY) =>
                    openMenu(clientX, clientY, { kind: "pullRequest", entry })
                  }
                />
              ))}
            </SideboardSection>
          ) : null}
          {visibleTickets.length > 0 ? (
            <SideboardSection
              theme={theme}
              compact={compact}
              title="Tickets"
              footer={showMoreFooter("tickets", visibleTickets.length, shownTickets.length)}
            >
              {shownTickets.map((entry) => (
                <TicketRow
                  key={entry.url}
                  entry={entry}
                  pinned={pinnedSet.has(ticketPinKey(entry.url))}
                  bookmarked={savedArtifactKeys.has(ticketPinKey(entry.url))}
                  now={now}
                  theme={theme}
                  colors={colors}
                  compact={compact}
                  menuOpen={menu?.target.kind === "ticket" && menu.target.entry.url === entry.url}
                  onOpen={() => {
                    void openExternalUrl(entry.url).catch((error) => {
                      console.error("[paseo-sideboard] could not open ticket:", error);
                    });
                  }}
                  onOpenMenu={(clientX, clientY) =>
                    openMenu(clientX, clientY, { kind: "ticket", entry })
                  }
                />
              ))}
            </SideboardSection>
          ) : null}
          {visibleFiles.length > 0 ? (
            <SideboardSection
              theme={theme}
              compact={compact}
              title="Files"
              footer={showMoreFooter("files", visibleFiles.length, shownFiles.length)}
            >
              {shownFiles.map((entry) => (
                <FileRow
                  key={entry.path}
                  entry={entry}
                  pinned={pinnedSet.has(filePinKey(entry.path))}
                  bookmarked={savedArtifactKeys.has(filePinKey(entry.path))}
                  now={now}
                  theme={theme}
                  colors={colors}
                  compact={compact}
                  menuOpen={menu?.target.kind === "file" && menu.target.entry.path === entry.path}
                  onOpen={() =>
                    workspaceLayout.open({ panelId: "paseo/file", params: { path: entry.path } })
                  }
                  onOpenMenu={(clientX, clientY) => openMenu(clientX, clientY, { kind: "file", entry })}
                />
              ))}
            </SideboardSection>
          ) : null}
          {visibleImages.length > 0 ? (
            <SideboardSection
              theme={theme}
              compact={compact}
              title="Images"
              trailing={
                <ImagesViewToggle
                  theme={theme}
                  colors={colors}
                  view={imagesView}
                  onChange={setPendingImagesView}
                />
              }
              footer={showMoreFooter("images", visibleImages.length, shownImages.length)}
            >
              {imagesView === "grid" ? (
                <ImageGrid
                  agentId={agentId}
                  entries={shownImages}
                  width={size.width}
                  now={now}
                  theme={theme}
                  colors={colors}
                  compact={compact}
                  pinnedSet={pinnedSet}
                  bookmarkedSet={savedArtifactKeys}
                  menuOpenPath={menu?.target.kind === "image" ? menu.target.entry.path : null}
                  onOpen={(entry) =>
                    workspaceLayout.open({ panelId: "paseo/file", params: { path: entry.path } })
                  }
                  onOpenMenu={(clientX, clientY, entry) =>
                    openMenu(clientX, clientY, { kind: "image", entry })
                  }
                />
              ) : (
                shownImages.map((entry) => (
                  <ImageRow
                    key={entry.path}
                    entry={entry}
                    pinned={pinnedSet.has(imagePinKey(entry.path))}
                    bookmarked={savedArtifactKeys.has(imagePinKey(entry.path))}
                    now={now}
                    theme={theme}
                    colors={colors}
                    compact={compact}
                    menuOpen={menu?.target.kind === "image" && menu.target.entry.path === entry.path}
                    onOpen={() =>
                      workspaceLayout.open({ panelId: "paseo/file", params: { path: entry.path } })
                    }
                    onOpenMenu={(clientX, clientY) => openMenu(clientX, clientY, { kind: "image", entry })}
                  />
                ))
              )}
            </SideboardSection>
          ) : null}
          {visibleLinks.length > 0 ? (
            <SideboardSection theme={theme} compact={compact} title="Links" footer={linksFooter}>
              {shownLinks.map((entry) => (
                <LinkRow
                  key={entry.url}
                  entry={entry}
                  pinned={pinnedSet.has(linkPinKey(entry.url))}
                  bookmarked={savedArtifactKeys.has(linkPinKey(entry.url))}
                  now={now}
                  theme={theme}
                  colors={colors}
                  compact={compact}
                  menuOpen={menu?.target.kind === "link" && menu.target.entry.url === entry.url}
                  onOpen={() => {
                    void openExternalUrl(entry.url).catch((error) => {
                      console.error("[paseo-sideboard] could not open link:", error);
                    });
                  }}
                  onOpenMenu={(clientX, clientY) => openMenu(clientX, clientY, { kind: "link", entry })}
                />
              ))}
            </SideboardSection>
          ) : null}
        </ScrollView>
      )}
      {menu ? (
        <MenuLayer
          theme={theme}
          colors={colors}
          menu={menu}
          groups={menuGroups}
          size={size}
          onClose={closeMenu}
        />
      ) : null}
    </View>
  );
}

function ShowMoreButton({
  theme,
  compact,
  expanded,
  remaining,
  collapsedLabel,
  onPress,
}: {
  theme: PluginTheme;
  compact: boolean;
  expanded: boolean;
  remaining: number;
  collapsedLabel?: string;
  onPress: () => void;
}) {
  const label = expanded ? "Show less" : (collapsedLabel ?? `Show more (${remaining})`);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        paddingHorizontal: compact ? 14 : 12,
        paddingVertical: 6,
        alignSelf: "flex-start",
      }}
    >
      <Text style={{ color: theme.colors.accent, fontSize: 12, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

function SideboardSection({
  theme,
  compact,
  title,
  trailing,
  footer,
  children,
}: {
  theme: PluginTheme;
  compact: boolean;
  title: string;
  trailing?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={{ paddingTop: 6 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          paddingHorizontal: compact ? 14 : 12,
          paddingVertical: 4,
        }}
      >
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>
          {title}
        </Text>
        {trailing ? <View style={{ marginLeft: "auto" }}>{trailing}</View> : null}
      </View>
      {children}
      {footer}
    </View>
  );
}

function ImagesViewToggle({
  theme,
  colors,
  view,
  onChange,
}: {
  theme: PluginTheme;
  colors: { hover: string; active: string };
  view: ImagesView;
  onChange: (view: ImagesView) => void;
}) {
  const options: { value: ImagesView; icon: string; label: string }[] = [
    { value: "list", icon: "List", label: "List view" },
    { value: "grid", icon: "LayoutGrid", label: "Thumbnail view" },
  ];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
      {options.map((option) => {
        const selected = option.value === view;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={{
              width: VIEW_TOGGLE_SIZE,
              height: VIEW_TOGGLE_SIZE,
              borderRadius: 5,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: selected ? colors.active : "transparent",
            }}
          >
            <Icon
              name={option.icon}
              size={14}
              color={selected ? theme.colors.foreground : theme.colors.foregroundMuted}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

function SideboardRow({
  icon,
  iconColor,
  title,
  subtitle,
  subtitleBottom,
  status,
  pinned,
  bookmarked,
  timestamp,
  now,
  theme,
  colors,
  compact,
  menuOpen,
  onOpen,
  onOpenMenu,
}: {
  icon: string;
  iconColor?: string;
  title: string;
  subtitle: string;
  subtitleBottom?: string;
  status?: RowStatus | null;
  pinned: boolean;
  bookmarked: boolean;
  timestamp: string;
  now: number;
  theme: PluginTheme;
  colors: { hover: string; active: string };
  compact: boolean;
  menuOpen: boolean;
  onOpen: () => void;
  onOpenMenu: (clientX: number, clientY: number) => void;
}) {
  const { ref: rowRef, hovered } = useHover();
  const buttonRef = useRef<View | null>(null);
  useContextMenu(rowRef, onOpenMenu);

  const isWeb = Platform.OS === "web";
  const showMenuButton = !isWeb || hovered || menuOpen;
  const lit = hovered || menuOpen;
  const timeLabel = formatRelativeTime(timestamp, now);
  const hasSubtitleRow = Boolean(subtitle || status);
  const subtextLineCount = Number(hasSubtitleRow) + Number(Boolean(subtitleBottom));
  const contentHeight = TITLE_LINE_HEIGHT + subtextLineCount * SUBTEXT_LINE_HEIGHT;
  const minRowHeight =
    ROW_PADDING_Y + TITLE_LINE_HEIGHT + ROW_MENU_TITLE_GAP + ROW_MENU_SIZE + ROW_MENU_BOTTOM;
  const paddingBottom = Math.max(ROW_PADDING_Y, minRowHeight - ROW_PADDING_Y - contentHeight);

  return (
    <View
      ref={rowRef}
      style={{
        flexDirection: "row",
        alignItems: "center",
        position: "relative",
        backgroundColor: lit ? colors.hover : "transparent",
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${title}`}
        onPress={onOpen}
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "flex-start",
          gap: 8,
          paddingHorizontal: compact ? 14 : 12,
          paddingTop: ROW_PADDING_Y,
          paddingBottom,
        }}
      >
        <View
          style={{
            width: 16,
            height: TITLE_LINE_HEIGHT,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name={icon} size={16} color={iconColor ?? theme.colors.foregroundMuted} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                color: theme.colors.foreground,
                fontSize: 13,
                lineHeight: 17,
              }}
            >
              {title}
            </Text>
            {pinned || bookmarked || timeLabel ? (
              <View
                style={{
                  marginLeft: "auto",
                  marginRight: META_RIGHT_INSET,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  flexShrink: 0,
                }}
              >
                {pinned ? <Icon name="Pin" size={12} color={theme.colors.accent} /> : null}
                {bookmarked ? (
                  <Icon name="Bookmark" size={12} color={ARTIFACT_BOOKMARK_COLOR} />
                ) : null}
                {timeLabel ? (
                  <Text
                    numberOfLines={1}
                    style={{
                      flexShrink: 0,
                      minWidth: 28,
                      textAlign: "right",
                      color: theme.colors.foregroundMuted,
                      fontSize: 11,
                      lineHeight: TITLE_LINE_HEIGHT,
                    }}
                  >
                    {timeLabel}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
          {hasSubtitleRow || subtitleBottom ? (
            <View style={{ paddingRight: SUBTEXT_RIGHT_INSET }}>
              {hasSubtitleRow ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0 }}>
                  {subtitle ? (
                    <Text
                      numberOfLines={1}
                      style={{
                        flexShrink: 1,
                        color: theme.colors.foregroundMuted,
                        fontSize: 11,
                        lineHeight: SUBTEXT_LINE_HEIGHT,
                      }}
                    >
                      {subtitle}
                    </Text>
                  ) : null}
                  {subtitle && status ? (
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, lineHeight: SUBTEXT_LINE_HEIGHT }}>·</Text>
                  ) : null}
                  {status ? (
                    <Text
                      numberOfLines={1}
                      style={{ color: status.color, fontSize: 11, lineHeight: SUBTEXT_LINE_HEIGHT, fontWeight: "600" }}
                    >
                      {status.label}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {subtitleBottom ? (
                <Text
                  numberOfLines={1}
                  style={{ color: theme.colors.foregroundMuted, fontSize: 11, lineHeight: SUBTEXT_LINE_HEIGHT }}
                >
                  {subtitleBottom}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        ref={buttonRef}
        accessibilityRole="button"
        accessibilityLabel={`More actions for ${title}`}
        pointerEvents={showMenuButton ? "auto" : "none"}
        hitSlop={{ left: 8, right: 4, bottom: 4 }}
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
          right: compact ? 14 : 12,
          bottom: ROW_MENU_BOTTOM,
          width: ROW_MENU_SIZE,
          height: ROW_MENU_SIZE,
          zIndex: 1,
          borderRadius: 6,
          alignItems: "center",
          justifyContent: "center",
          opacity: showMenuButton ? 1 : 0,
        }}
      >
        <Icon
          name="MoreHorizontal"
          size={ROW_MENU_ICON_SIZE}
          color={lit ? theme.colors.foreground : theme.colors.foregroundMuted}
        />
      </Pressable>
    </View>
  );
}

function FileRow({
  entry,
  pinned,
  bookmarked,
  now,
  theme,
  colors,
  compact,
  menuOpen,
  onOpen,
  onOpenMenu,
}: {
  entry: DocEntry;
  pinned: boolean;
  bookmarked: boolean;
  now: number;
  theme: PluginTheme;
  colors: { hover: string; active: string };
  compact: boolean;
  menuOpen: boolean;
  onOpen: () => void;
  onOpenMenu: (clientX: number, clientY: number) => void;
}) {
  const heading = entry.title;
  return (
    <SideboardRow
      icon={entry.kind === "markdown" ? "FileText" : "FileCode"}
      title={heading ?? entry.name}
      subtitle={heading ? entry.name : entry.directory}
      subtitleBottom={heading ? entry.directory : undefined}
      pinned={pinned}
      bookmarked={bookmarked}
      timestamp={entry.lastActivityAt}
      now={now}
      theme={theme}
      colors={colors}
      compact={compact}
      menuOpen={menuOpen}
      onOpen={onOpen}
      onOpenMenu={onOpenMenu}
    />
  );
}

function ImageRow({
  entry,
  pinned,
  bookmarked,
  now,
  theme,
  colors,
  compact,
  menuOpen,
  onOpen,
  onOpenMenu,
}: {
  entry: ImageEntry;
  pinned: boolean;
  bookmarked: boolean;
  now: number;
  theme: PluginTheme;
  colors: { hover: string; active: string };
  compact: boolean;
  menuOpen: boolean;
  onOpen: () => void;
  onOpenMenu: (clientX: number, clientY: number) => void;
}) {
  return (
    <SideboardRow
      icon="Image"
      title={entry.name}
      subtitle={entry.directory}
      pinned={pinned}
      bookmarked={bookmarked}
      timestamp={entry.lastActivityAt}
      now={now}
      theme={theme}
      colors={colors}
      compact={compact}
      menuOpen={menuOpen}
      onOpen={onOpen}
      onOpenMenu={onOpenMenu}
    />
  );
}

function LinkRow({
  entry,
  pinned,
  bookmarked,
  now,
  theme,
  colors,
  compact,
  menuOpen,
  onOpen,
  onOpenMenu,
}: {
  entry: LinkEntry;
  pinned: boolean;
  bookmarked: boolean;
  now: number;
  theme: PluginTheme;
  colors: { hover: string; active: string };
  compact: boolean;
  menuOpen: boolean;
  onOpen: () => void;
  onOpenMenu: (clientX: number, clientY: number) => void;
}) {
  const title = entry.title ?? entry.host;
  const subtitle = entry.title ? simplifiedLinkUrl(entry) : entry.path;
  return (
    <SideboardRow
      icon="Link"
      title={title}
      subtitle={subtitle}
      pinned={pinned}
      bookmarked={bookmarked}
      timestamp={entry.lastActivityAt}
      now={now}
      theme={theme}
      colors={colors}
      compact={compact}
      menuOpen={menuOpen}
      onOpen={onOpen}
      onOpenMenu={onOpenMenu}
    />
  );
}

function TicketRow({
  entry,
  pinned,
  bookmarked,
  now,
  theme,
  colors,
  compact,
  menuOpen,
  onOpen,
  onOpenMenu,
}: {
  entry: TicketEntry;
  pinned: boolean;
  bookmarked: boolean;
  now: number;
  theme: PluginTheme;
  colors: { hover: string; active: string };
  compact: boolean;
  menuOpen: boolean;
  onOpen: () => void;
  onOpenMenu: (clientX: number, clientY: number) => void;
}) {
  const status = ticketStatus(entry, theme);
  return (
    <SideboardRow
      icon="CircleDot"
      iconColor={status?.color}
      title={entry.title ?? entry.identifier}
      subtitle={entry.title ? entry.identifier : ""}
      status={status}
      pinned={pinned}
      bookmarked={bookmarked}
      timestamp={entry.lastActivityAt}
      now={now}
      theme={theme}
      colors={colors}
      compact={compact}
      menuOpen={menuOpen}
      onOpen={onOpen}
      onOpenMenu={onOpenMenu}
    />
  );
}

function PullRequestCard({
  entry,
  pinned,
  bookmarked,
  now,
  theme,
  colors,
  compact,
  menuOpen,
  onOpen,
  onOpenMenu,
}: {
  entry: PullRequestEntry;
  pinned: boolean;
  bookmarked: boolean;
  now: number;
  theme: PluginTheme;
  colors: { hover: string; active: string };
  compact: boolean;
  menuOpen: boolean;
  onOpen: () => void;
  onOpenMenu: (clientX: number, clientY: number) => void;
}) {
  const { title, subtitle } = pullRequestRowText(entry);
  const status = pullRequestStatus(entry, theme);
  const stateColor = status?.color ?? theme.colors.foregroundMuted;
  const stateTint = /^#[0-9a-f]{6}$/i.test(stateColor) ? `${stateColor}24` : "transparent";
  const { ref: cardRef, hovered } = useHover();
  const buttonRef = useRef<View | null>(null);
  useContextMenu(cardRef, onOpenMenu);
  const lit = hovered || menuOpen;
  const timeLabel = formatRelativeTime(entry.lastActivityAt, now);

  return (
    <View
      ref={cardRef}
      style={{ paddingHorizontal: compact ? 14 : 12, paddingBottom: 8 }}
    >
      <View
        style={{
          backgroundColor: theme.colors.surface2,
          borderWidth: 1,
          borderColor: lit ? theme.colors.foregroundMuted : theme.colors.border,
          borderRadius: 12,
          padding: 12,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${title}`}
            onPress={onOpen}
            style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}
          >
            <View
              style={{
                width: PR_CARD_MENU_SIZE,
                height: PR_CARD_MENU_SIZE,
                borderRadius: 7,
                backgroundColor: stateTint,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name="GitPullRequest" size={15} color={stateColor} />
            </View>
            {status ? (
              <View
                style={{
                  backgroundColor: stateTint,
                  borderRadius: 999,
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                }}
              >
                <Text
                  style={{ color: stateColor, fontSize: 11, lineHeight: 14, fontWeight: "600" }}
                >
                  {status.label}
                </Text>
              </View>
            ) : null}
            {pinned || bookmarked || timeLabel ? (
              <View
                style={{
                  marginLeft: "auto",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  flexShrink: 0,
                }}
              >
                {pinned ? <Icon name="Pin" size={12} color={theme.colors.accent} /> : null}
                {bookmarked ? (
                  <Icon name="Bookmark" size={12} color={ARTIFACT_BOOKMARK_COLOR} />
                ) : null}
                {timeLabel ? (
                  <Text
                    numberOfLines={1}
                    style={{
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
            ) : null}
          </Pressable>
          <Pressable
            ref={buttonRef}
            accessibilityRole="button"
            accessibilityLabel={`More actions for ${title}`}
            hitSlop={{ left: 6, right: 6, bottom: 6 }}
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
              marginLeft: 8,
              width: PR_CARD_MENU_SIZE,
              height: PR_CARD_MENU_SIZE,
              borderRadius: 6,
              backgroundColor: lit ? colors.hover : "transparent",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon
              name="MoreHorizontal"
              size={15}
              color={lit ? theme.colors.foreground : theme.colors.foregroundMuted}
            />
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${title}`}
          onPress={onOpen}
        >
          <Text
            numberOfLines={2}
            style={{
              color: theme.colors.foreground,
              fontSize: 16,
              lineHeight: 21,
              fontWeight: "600",
              marginTop: 8,
            }}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: 12,
                lineHeight: 16,
                marginTop: 3,
              }}
            >
              {subtitle}
            </Text>
          ) : null}
        </Pressable>
      </View>
    </View>
  );
}

function MenuLayer({
  theme,
  colors,
  menu,
  groups,
  size,
  onClose,
}: {
  theme: PluginTheme;
  colors: { hover: string; active: string };
  menu: MenuState;
  groups: MenuEntry[][];
  size: { width: number; height: number };
  onClose: () => void;
}) {
  const backdrop = useRef<View | null>(null);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const away = asDom(backdrop.current);
    const swallow = (event: DomEvent) => {
      event.preventDefault();
      onClose();
    };
    const escape = (event: DomEvent) => {
      if (event.key === "Escape") onClose();
    };
    away?.addEventListener("contextmenu", swallow);
    document?.addEventListener("keydown", escape);
    return () => {
      away?.removeEventListener("contextmenu", swallow);
      document?.removeEventListener("keydown", escape);
    };
  }, [onClose]);

  const itemCount = groups.reduce((count, group) => count + group.length, 0);
  const dividerCount = Math.max(0, groups.length - 1);
  const height = itemCount * MENU_ITEM_H + dividerCount * MENU_DIVIDER_H + 10;
  const left = Math.max(6, Math.min(menu.x, size.width - MENU_W - 6));
  const top = Math.max(6, Math.min(menu.y, size.height - height - 6));

  return (
    <>
      <Pressable
        ref={backdrop}
        accessibilityLabel="Close menu"
        onPress={onClose}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      />
      <View
        style={{
          position: "absolute",
          left,
          top,
          width: MENU_W,
          padding: 4,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
        }}
      >
        {groups.map((group, groupIndex) => (
          <View key={groupIndex}>
            {groupIndex > 0 ? (
              <View
                style={{
                  height: 1,
                  marginVertical: 4,
                  marginHorizontal: 4,
                  backgroundColor: theme.colors.border,
                }}
              />
            ) : null}
            {group.map((item) => (
              <MenuItem
                key={item.label}
                theme={theme}
                colors={colors}
                item={item}
                onPress={() => {
                  onClose();
                  item.onPress();
                }}
              />
            ))}
          </View>
        ))}
      </View>
    </>
  );
}

function MenuItem({
  theme,
  colors,
  item,
  onPress,
}: {
  theme: PluginTheme;
  colors: { hover: string; active: string };
  item: MenuEntry;
  onPress: () => void;
}) {
  const { ref, hovered } = useHover();
  const fg = hovered ? theme.colors.foreground : theme.colors.foregroundMuted;
  return (
    <View ref={ref}>
      <Pressable
        accessibilityRole="menuitem"
        accessibilityLabel={item.label}
        onPress={onPress}
        style={{
          height: MENU_ITEM_H,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 8,
          borderRadius: 6,
          backgroundColor: hovered ? colors.hover : "transparent",
        }}
      >
        <Icon name={item.icon} size={14} color={fg} />
        <Text numberOfLines={1} style={{ color: fg, fontSize: 13 }}>
          {item.label}
        </Text>
      </Pressable>
    </View>
  );
}
