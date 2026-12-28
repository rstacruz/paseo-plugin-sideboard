import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type {
  ArtifactCandidate,
  ArtifactEntry,
  ArtifactGroup,
  ArtifactOrigin,
  ArtifactSort,
} from "./contract";
import {
  filePinKey,
  imagePinKey,
  linkPinKey,
  pullRequestPinKey,
  ticketPinKey,
} from "./pins";

export const ARTIFACT_LINKS_GROUP = "Links & references";
export const ARTIFACT_NO_FOLDER_GROUP = "Unknown folder";
export const ARTIFACT_NO_WORKSPACE_GROUP = "No workspace";
export const ARTIFACT_UNKNOWN_DATE_GROUP = "Unknown date";

const KEY_BUILDERS: Readonly<Record<ArtifactEntry["kind"], (location: string) => string>> = {
  file: filePinKey,
  image: imagePinKey,
  pullRequest: pullRequestPinKey,
  ticket: ticketPinKey,
  link: linkPinKey,
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function isFileArtifactKind(kind: ArtifactEntry["kind"]) {
  return kind === "file" || kind === "image";
}

/** Stable catalog key reusing the sideboard pin-key prefixes */
export function artifactKey(input: Pick<ArtifactEntry, "kind" | "path" | "url">) {
  const location = artifactLocation(input);
  if (!location) throw new Error(`Artifact ${input.kind} is missing a location`);
  return KEY_BUILDERS[input.kind](location);
}

/** File/image paths resolve to `path`; URL kinds resolve to `url` */
export function artifactLocation(input: Pick<ArtifactEntry, "kind" | "path" | "url">) {
  return (isFileArtifactKind(input.kind) ? input.path : input.url) ?? "";
}

/** Trimmed preferred title, or fallback */
export function artifactTitle(preferred: string | null | undefined, fallback: string) {
  const value = preferred?.trim();
  return value ? value : fallback.trim();
}

const FILE_EXTENSION_LABELS: Readonly<Record<string, string>> = {
  md: "Markdown",
  markdown: "Markdown",
  mdx: "MDX",
  html: "HTML",
  htm: "HTML",
  png: "PNG",
  jpg: "JPEG",
  jpeg: "JPEG",
  gif: "GIF",
  svg: "SVG",
  webp: "WebP",
  pdf: "PDF",
  json: "JSON",
  txt: "Text",
};

const HOST_LABELS: Readonly<Record<string, string>> = {
  "github.com": "GitHub",
  "gitlab.com": "GitLab",
  "bitbucket.org": "Bitbucket",
  "linear.app": "Linear",
  "notion.so": "Notion",
  "figma.com": "Figma",
};

function artifactExtension(filePath: string | null) {
  const value = filePath?.trim();
  if (!value) return null;
  const base = value.slice(Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\")) + 1);
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return null;
  return base.slice(dot + 1).toLowerCase();
}

function artifactHostname(url: string | null) {
  const value = url?.trim();
  if (!value) return null;
  try {
    const host = new URL(value).hostname.replace(/^www\./i, "");
    return host || null;
  } catch {
    return null;
  }
}

/** Short source label shown on compact artifact cards: Markdown, PNG, GitHub, Linear, webaim.org */
export function artifactSourceLabel(
  input: Pick<ArtifactEntry, "kind" | "path" | "url">,
) {
  if (input.kind === "file" || input.kind === "image") {
    const extension = artifactExtension(input.path);
    if (extension === null) return input.kind === "image" ? "Image" : "File";
    return FILE_EXTENSION_LABELS[extension] ?? extension.toUpperCase();
  }
  const host = artifactHostname(input.url);
  if (input.kind === "link") return host ?? "Link";
  if (host === null) return input.kind === "pullRequest" ? "Pull request" : "Ticket";
  return HOST_LABELS[host.toLowerCase()] ?? host;
}

function parentDirectory(filePath: string) {
  const value = filePath.trim();
  if (!value) return null;
  const drive = /^([A-Za-z]:[\\/])(.*)$/.exec(value);
  if (drive) {
    const root = drive[1] ?? "";
    const rest = (drive[2] ?? "").replace(/[\\/]+$/, "");
    if (!rest) return root;
    const index = Math.max(rest.lastIndexOf("/"), rest.lastIndexOf("\\"));
    if (index < 0) return root;
    const parent = rest.slice(0, index).replace(/[\\/]+$/, "");
    return parent ? `${root}${parent}` : root;
  }
  const index = Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"));
  if (index < 0) return null;
  if (index === 0) return value.slice(0, 1);
  const parent = value.slice(0, index).replace(/[\\/]+$/, "");
  return parent || value.slice(0, 1);
}

/** Candidate directories to open for an artifact, most specific first */
export function artifactOpenDirectories(
  entry: ArtifactEntry,
  projectRoots: readonly string[] = [],
) {
  const directories: string[] = [];
  const workspaceDirectory = entry.origin.workspaceDirectory?.trim();
  if (workspaceDirectory) directories.push(workspaceDirectory);
  const projectRootPath = entry.origin.projectRootPath?.trim();
  if (projectRootPath) directories.push(projectRootPath);
  for (const projectRoot of projectRoots) {
    const directory = projectRoot.trim();
    if (directory) directories.push(directory);
  }
  if (isFileArtifactKind(entry.kind) && entry.path) {
    const parent = parentDirectory(entry.path);
    if (parent) directories.push(parent);
  }
  return [...new Set(directories)];
}

/** Directory to prefer for an artifact: workspace, project root, then path parent */
export function artifactOpenDirectory(entry: ArtifactEntry) {
  return artifactOpenDirectories(entry)[0] ?? null;
}

type WorkspaceMetadata = PluginWorkspaceSnapshot["metadata"];
type WorkspaceMetadataValue = NonNullable<WorkspaceMetadata>[string];
type WorkspaceMetadataObject = Exclude<
  WorkspaceMetadataValue,
  null | boolean | number | string | readonly unknown[]
>;

/** Metadata marking a hidden workspace created by Sideboard to host artifact files. */
export const ARTIFACT_WORKSPACE_METADATA = {
  "paseo-sideboard": { artifactWorkspace: true },
} satisfies WorkspaceMetadata;

export interface ArtifactWorkspaceCandidate {
  readonly id: string;
  readonly workspaceDirectory?: string | null;
  readonly background?: boolean | null;
  readonly metadata?: WorkspaceMetadata | null;
}

function comparableWorkspaceDirectory(directory: string) {
  const value = directory.trim();
  if (!value) return "";
  const windows = /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\");
  if (windows) {
    let normalized = value.replace(/[\\/]+/g, "\\");
    if (!/^[A-Za-z]:\\$/.test(normalized)) normalized = normalized.replace(/\\+$/, "");
    return normalized.toLowerCase();
  }
  const normalized = value.replace(/\/+/g, "/");
  return normalized.length > 1 ? normalized.replace(/\/+$/, "") : normalized;
}

function isMetadataObject(value: WorkspaceMetadataValue): value is WorkspaceMetadataObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isArtifactWorkspace(workspace: Pick<ArtifactWorkspaceCandidate, "metadata">) {
  const marker = workspace.metadata?.["paseo-sideboard"];
  if (marker === undefined || !isMetadataObject(marker)) return false;
  return marker["artifactWorkspace"] === true;
}

/**
 * Reuses a visible workspace at the directory (matching `workspaces.open`), otherwise a hidden
 * workspace created by Sideboard. Unrelated background workspaces are left alone.
 */
export function selectReusableWorkspace<T extends ArtifactWorkspaceCandidate>(
  workspaces: readonly T[],
  directory: string,
): T | null {
  const target = comparableWorkspaceDirectory(directory);
  if (!target) return null;
  const matching = workspaces.filter((workspace) => {
    const workspaceDirectory = workspace.workspaceDirectory;
    if (workspaceDirectory === null || workspaceDirectory === undefined) return false;
    return comparableWorkspaceDirectory(workspaceDirectory) === target;
  });
  return (
    matching.find((workspace) => workspace.background !== true) ??
    matching.find(
      (workspace) => workspace.background === true && isArtifactWorkspace(workspace),
    ) ??
    null
  );
}

function isHttpUrl(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export type ArtifactCandidateValidation =
  | { ok: true; key: string }
  | { ok: false; error: string };

export function validateArtifactCandidate(
  candidate: Pick<ArtifactCandidate, "kind" | "title" | "path" | "url">,
): ArtifactCandidateValidation {
  if (!candidate.title.trim()) return { ok: false, error: "Artifact title is required" };
  const { kind, path, url } = candidate;
  if (isFileArtifactKind(kind)) {
    if (!path) return { ok: false, error: `${kind} artifacts require a path` };
    if (!path.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(path) && !path.startsWith("\\\\")) {
      return { ok: false, error: `${kind} artifact path must be absolute` };
    }
    if (url !== null) return { ok: false, error: `${kind} artifacts must not include a url` };
    return { ok: true, key: artifactKey({ kind, path, url }) };
  }
  if (!url) return { ok: false, error: `${kind} artifacts require a url` };
  if (!isHttpUrl(url)) return { ok: false, error: `${kind} artifact url must use http or https` };
  if (path !== null) return { ok: false, error: `${kind} artifacts must not include a path` };
  return { ok: true, key: artifactKey({ kind, path, url }) };
}

function timestampMs(value: string) {
  const time = Date.parse(value);
  return Number.isNaN(time) ? 0 : time;
}

export function artifactDateGroup(addedAt: string) {
  const time = Date.parse(addedAt);
  if (Number.isNaN(time)) return ARTIFACT_UNKNOWN_DATE_GROUP;
  const date = new Date(time);
  const month = MONTHS[date.getMonth()] ?? "";
  return `${month} ${date.getFullYear()}`;
}

export function artifactFolderGroup(entry: Pick<ArtifactEntry, "kind" | "folder">) {
  if (!isFileArtifactKind(entry.kind)) return ARTIFACT_LINKS_GROUP;
  return entry.folder ?? ARTIFACT_NO_FOLDER_GROUP;
}

function folderGroupParts(folder: string) {
  if (folder === ARTIFACT_LINKS_GROUP || folder === ARTIFACT_NO_FOLDER_GROUP) return null;
  const value = folder.trim();
  if (!value) return null;
  const drive = /^([A-Za-z]:[\\/])(.*)$/.exec(value);
  if (drive) {
    const root = drive[1] ?? "";
    const rest = (drive[2] ?? "").replace(/[\\/]+$/, "");
    if (!rest) return null;
    const index = Math.max(rest.lastIndexOf("/"), rest.lastIndexOf("\\"));
    if (index < 0) return { name: rest, parent: root };
    const name = rest.slice(index + 1);
    if (!name) return null;
    const parent = rest.slice(0, index).replace(/[\\/]+$/, "");
    return { name, parent: parent ? `${root}${parent}` : root };
  }
  const trimmed = value.replace(/[\\/]+$/, "");
  if (!trimmed) return null;
  const index = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (index < 0) return { name: trimmed, parent: null };
  const name = trimmed.slice(index + 1);
  if (!name) return null;
  const parent = trimmed.slice(0, index);
  return { name, parent: parent || "/" };
}

export function artifactWorkspaceGroup(origin: ArtifactOrigin) {
  if (!origin.workspaceId) return ARTIFACT_NO_WORKSPACE_GROUP;
  const workspace = origin.workspaceName?.trim() || "Workspace";
  const project = origin.projectName?.trim();
  return project ? `${workspace} · ${project}` : workspace;
}

export function artifactGroupLabel(entry: ArtifactEntry, group: ArtifactGroup) {
  if (group === "date") return artifactDateGroup(entry.addedAt);
  if (group === "folder") return artifactFolderGroup(entry);
  return artifactWorkspaceGroup(entry.origin);
}

export function artifactMatchesQuery(entry: ArtifactEntry, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const { origin } = entry;
  return [
    entry.title,
    entry.path,
    entry.url,
    entry.folder,
    origin.workspaceName,
    origin.projectName,
    origin.branch,
  ].some((value) => value !== null && value.toLowerCase().includes(needle));
}

export function compareArtifacts(a: ArtifactEntry, b: ArtifactEntry, sort: ArtifactSort) {
  if (sort === "title") {
    const byTitle = a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
    return byTitle !== 0 ? byTitle : a.key.localeCompare(b.key);
  }
  const diff = timestampMs(a.addedAt) - timestampMs(b.addedAt);
  if (diff !== 0) return sort === "oldest" ? diff : -diff;
  return a.key.localeCompare(b.key);
}

export function sortArtifacts(entries: readonly ArtifactEntry[], sort: ArtifactSort) {
  return [...entries].sort((a, b) => compareArtifacts(a, b, sort));
}

export interface ArtifactGroupSection {
  id: string;
  label: string;
  project?: string;
  folder?: { name: string; parent: string | null };
  entries: ArtifactEntry[];
}

function compareGroups(
  a: ArtifactGroupSection,
  b: ArtifactGroupSection,
  sort: ArtifactSort,
) {
  if (sort === "title") {
    const byLabel = a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
    return byLabel !== 0 ? byLabel : a.id.localeCompare(b.id);
  }
  const aTime = timestampMs(a.entries[0]?.addedAt ?? "");
  const bTime = timestampMs(b.entries[0]?.addedAt ?? "");
  const diff = aTime - bTime;
  if (diff !== 0) return sort === "oldest" ? diff : -diff;
  return a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
}

/** Filter, group, sort artifacts; groups follow the entry sort key */
export function groupArtifacts(
  entries: readonly ArtifactEntry[],
  options: { group: ArtifactGroup; sort: ArtifactSort; query?: string; showArchived?: boolean },
): ArtifactGroupSection[] {
  const query = options.query ?? "";
  const buckets = new Map<string, ArtifactEntry[]>();
  for (const entry of entries) {
    if (options.showArchived !== true && entry.archivedAt !== null) continue;
    if (!artifactMatchesQuery(entry, query)) continue;
    const label = artifactGroupLabel(entry, options.group);
    const bucket = buckets.get(label);
    if (bucket) bucket.push(entry);
    else buckets.set(label, [entry]);
  }
  const sections = [...buckets.entries()].map(([label, groupEntries]) => ({
    id: `${options.group}:${label}`,
    label,
    project:
      options.group === "workspace"
        ? groupEntries[0]?.origin.projectName?.trim() || undefined
        : undefined,
    folder: options.group === "folder" ? folderGroupParts(label) ?? undefined : undefined,
    entries: sortArtifacts(groupEntries, options.sort),
  }));
  sections.sort((a, b) => compareGroups(a, b, options.sort));
  return sections;
}
