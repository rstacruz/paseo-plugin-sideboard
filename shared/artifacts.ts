import type {
  ArtifactCandidate,
  ArtifactEntry,
  ArtifactGroup,
  ArtifactOrigin,
  ArtifactSort,
} from "./contract";

export const ARTIFACT_LINKS_GROUP = "Links & references";
export const ARTIFACT_NO_FOLDER_GROUP = "Unknown folder";
export const ARTIFACT_NO_WORKSPACE_GROUP = "No workspace";
export const ARTIFACT_UNKNOWN_DATE_GROUP = "Unknown date";

const KEY_PREFIX: Readonly<Record<ArtifactEntry["kind"], string>> = {
  file: "file",
  image: "image",
  pullRequest: "pr",
  ticket: "ticket",
  link: "link",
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

/** Stable catalog key reusing the sideboard pin-key prefixes. */
export function artifactKey(input: Pick<ArtifactEntry, "kind" | "path" | "url">) {
  const location = artifactLocation(input);
  if (!location) throw new Error(`Artifact ${input.kind} is missing a location`);
  return `${KEY_PREFIX[input.kind]}:${location}`;
}

/** File/image paths resolve to `path`; URL kinds resolve to `url`. */
export function artifactLocation(input: Pick<ArtifactEntry, "kind" | "path" | "url">) {
  return (isFileArtifactKind(input.kind) ? input.path : input.url) ?? "";
}

/** Pick a trimmed title, falling back when the preferred label is blank. */
export function artifactTitle(preferred: string | null | undefined, fallback: string) {
  const value = preferred?.trim();
  return value ? value : fallback.trim();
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
    return { ok: true, key: `${KEY_PREFIX[kind]}:${path}` };
  }
  if (!url) return { ok: false, error: `${kind} artifacts require a url` };
  if (!isHttpUrl(url)) return { ok: false, error: `${kind} artifact url must use http or https` };
  if (path !== null) return { ok: false, error: `${kind} artifacts must not include a path` };
  return { ok: true, key: `${KEY_PREFIX[kind]}:${url}` };
}

function timestampMs(value: string) {
  const time = Date.parse(value);
  return Number.isNaN(time) ? 0 : time;
}

export function artifactDateGroup(addedAt: string) {
  const time = Date.parse(addedAt);
  if (Number.isNaN(time)) return ARTIFACT_UNKNOWN_DATE_GROUP;
  const date = new Date(time);
  const month = MONTHS[date.getUTCMonth()] ?? "";
  return `${month} ${date.getUTCFullYear()}`;
}

export function artifactFolderGroup(entry: Pick<ArtifactEntry, "kind" | "folder">) {
  if (!isFileArtifactKind(entry.kind)) return ARTIFACT_LINKS_GROUP;
  return entry.folder ?? ARTIFACT_NO_FOLDER_GROUP;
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

/**
 * Filter, group, and sort artifacts for the Artifacts screen.
 * Sorting applies inside each group, and groups are ordered by the same key
 * (labels for Title A–Z, the first entry's timestamp for newest/oldest).
 */
export function groupArtifacts(
  entries: readonly ArtifactEntry[],
  options: { group: ArtifactGroup; sort: ArtifactSort; query?: string },
): ArtifactGroupSection[] {
  const query = options.query ?? "";
  const buckets = new Map<string, ArtifactEntry[]>();
  for (const entry of entries) {
    if (!artifactMatchesQuery(entry, query)) continue;
    const label = artifactGroupLabel(entry, options.group);
    const bucket = buckets.get(label);
    if (bucket) bucket.push(entry);
    else buckets.set(label, [entry]);
  }
  const sections = [...buckets.entries()].map(([label, groupEntries]) => ({
    id: `${options.group}:${label}`,
    label,
    entries: sortArtifacts(groupEntries, options.sort),
  }));
  sections.sort((a, b) => compareGroups(a, b, options.sort));
  return sections;
}
