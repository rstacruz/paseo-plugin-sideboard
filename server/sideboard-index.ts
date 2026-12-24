import { promises as fs } from "node:fs";
import path from "node:path";
import type { DocEntry, ImageEntry, LinkEntry, PullRequestEntry, TicketEntry } from "../shared/contract";
import { imageMimeType } from "../shared/images";
import { extractLinkMentions } from "../shared/links";
import {
  assistantMessageSchema,
  docKind,
  extractDocMentions,
  toolCallSchema,
  userMessageSchema,
  writtenDocPath,
  type DocKind,
} from "../shared/mentions";
import {
  canonicalPullRequestUrl,
  extractPullRequestMentions,
  FORGE_INFO,
  forgeInfoFor,
  parsePullRequestUrl,
} from "../shared/pull-requests";
import { extractTicketMentions } from "../shared/tickets";
import { readDocTitle } from "./doc-title";
import {
  collectImageEntries,
  collectToolCallImageContexts,
  mergeImages,
  serializeImages,
  type ToolCallImageContext,
} from "./image-candidates";
import { collapseHomePath, resolveCandidate, workspaceRelativePath } from "./paths";
import {
  createPullRequestMetadataResolver,
  type PullRequestMetadata,
  type PullRequestMetadataResolver,
} from "./pr-metadata";
import {
  createTicketMetadataResolver,
  type TicketMetadata,
  type TicketMetadataResolver,
} from "./ticket-metadata";

export interface TimelineEntryLike {
  readonly timestamp: string;
  readonly turnId?: string;
  readonly item: unknown;
}

export interface DocCandidate {
  readonly path: string;
  readonly source: "mentioned" | "written";
  readonly timestamp: string;
}

export interface SideboardSnapshot {
  files: DocEntry[];
  images: ImageEntry[];
  pullRequests: PullRequestEntry[];
  tickets: TicketEntry[];
  links: LinkEntry[];
}

interface WorkspacePullRequestRuntime {
  readonly number?: number | null;
  readonly url: string;
  readonly title: string;
  readonly state: string;
  readonly isMerged: boolean;
  readonly isDraft?: boolean | null;
  readonly repoOwner?: string | null;
  readonly repoName?: string | null;
}

interface WorkspaceForSideboard {
  readonly workspaceDirectory?: string | null;
  readonly forge?: string | null;
  readonly githubRuntime?: {
    readonly pullRequest?: WorkspacePullRequestRuntime | null;
    readonly refreshedAt?: string | null;
  } | null;
  readonly updatedAt?: string | null;
  readonly activityAt?: string | null;
}

export interface SideboardTimelineCursor {
  readonly epoch: string;
  readonly seq: number;
}

export interface SideboardTimelineRefetchOptions {
  readonly direction?: "tail" | "before";
  readonly cursor?: SideboardTimelineCursor;
  readonly limit?: number;
  readonly wholeTurns?: boolean;
}

export interface SideboardTimelinePage {
  readonly entries: readonly TimelineEntryLike[];
  readonly hasOlder: boolean;
  readonly startCursor?: SideboardTimelineCursor | null;
}

export interface SideboardAgentHandle {
  readonly cwd: string | null;
  readonly workspaceId: string | null;
  refresh(): Promise<{ readonly agent: { readonly cwd: string; readonly workspaceId?: string | null } } | null>;
  readonly timeline: {
    refetch(options?: SideboardTimelineRefetchOptions): Promise<SideboardTimelinePage>;
  };
}

export interface SideboardWorkspaceHandle {
  refresh(): Promise<WorkspaceForSideboard | null>;
}

export interface SideboardPaseoApi {
  readonly agents: {
    ref(id: string): SideboardAgentHandle;
  };
  readonly workspaces: {
    ref(id: string): SideboardWorkspaceHandle;
  };
}

const PAGE_SIZE = 100;
const DOC_SOURCE_ORDER = ["mentioned", "written"] as const;
const PR_SOURCE_ORDER = ["mentioned", "workspace"] as const;
const MAX_TOOL_CALL_CONTEXTS = 500;
const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;

export function collectCandidates(entries: readonly TimelineEntryLike[]) {
  const out: DocCandidate[] = [];
  for (const entry of entries) {
    const assistant = assistantMessageSchema.safeParse(entry.item);
    if (assistant.success) {
      for (const candidatePath of extractDocMentions(assistant.data.text)) {
        out.push({ path: candidatePath, source: "mentioned", timestamp: entry.timestamp });
      }
      continue;
    }
    const tool = toolCallSchema.safeParse(entry.item);
    if (tool.success) {
      const candidatePath = writtenDocPath(tool.data);
      if (candidatePath) out.push({ path: candidatePath, source: "written", timestamp: entry.timestamp });
    }
  }
  return out;
}

export function collectPullRequestMentions(entries: readonly TimelineEntryLike[]) {
  const out: PullRequestEntry[] = [];
  for (const entry of entries) {
    const assistant = assistantMessageSchema.safeParse(entry.item);
    if (!assistant.success) continue;
    for (const ref of extractPullRequestMentions(assistant.data.text)) {
      out.push({
        url: ref.url,
        forge: ref.forge,
        forgeLabel: ref.forgeLabel,
        prefix: ref.prefix,
        number: ref.number,
        title: null,
        projectPath: ref.projectPath,
        state: "unknown",
        sources: ["mentioned"],
        lastActivityAt: entry.timestamp,
      });
    }
  }
  return out;
}

export function collectTicketMentions(entries: readonly TimelineEntryLike[]) {
  const out: TicketEntry[] = [];
  for (const entry of entries) {
    const assistant = assistantMessageSchema.safeParse(entry.item);
    if (!assistant.success) continue;
    for (const ref of extractTicketMentions(assistant.data.text)) {
      out.push({
        provider: ref.provider,
        url: ref.url,
        identifier: ref.identifier,
        title: null,
        state: "unknown",
        stateLabel: null,
        sources: ["mentioned"],
        lastActivityAt: entry.timestamp,
      });
    }
  }
  return out;
}

function normalizePullRequestState(pr: WorkspacePullRequestRuntime) {
  if (pr.isMerged) return "merged";
  if (pr.isDraft) return "draft";
  const state = pr.state.toLowerCase();
  if (state === "open") return "open";
  if (state === "closed") return "closed";
  if (state === "merged") return "merged";
  return "unknown";
}

export function workspacePullRequestEntry(workspace: WorkspaceForSideboard | null, fallbackTimestamp: string): PullRequestEntry | null {
  const pr = workspace?.githubRuntime?.pullRequest;
  if (!pr) return null;
  const canonical = canonicalPullRequestUrl(pr.url);
  if (!canonical) return null;
  const parsed = parsePullRequestUrl(canonical);
  const forge = workspace?.forge || parsed?.forge || "unknown";
  const info = forgeInfoFor(forge) ?? (parsed ? FORGE_INFO[parsed.forge] : null);
  const forgeLabel = info?.label || parsed?.forgeLabel || forge;
  const prefix = info?.prefix ?? parsed?.prefix ?? "#";
  const repoOwner = pr.repoOwner ?? null;
  const repoName = pr.repoName ?? null;
  const projectPath = repoOwner && repoName ? `${repoOwner}/${repoName}` : (parsed?.projectPath ?? null);
  const lastActivityAt =
    workspace?.githubRuntime?.refreshedAt ??
    workspace?.updatedAt ??
    workspace?.activityAt ??
    fallbackTimestamp;
  return {
    url: canonical,
    forge,
    forgeLabel,
    prefix,
    number: pr.number ?? parsed?.number ?? null,
    title: pr.title || null,
    projectPath,
    state: normalizePullRequestState(pr),
    sources: ["workspace"],
    lastActivityAt,
  };
}

export async function materializeCandidate(candidate: DocCandidate, cwd: string | null) {
  const resolved = resolveCandidate(candidate.path, cwd);
  if (!resolved) return null;
  const kind: DocKind | null = docKind(resolved);
  if (!kind) return null;
  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) return null;
  } catch {
    return null;
  }
  const title = await readDocTitle(resolved, kind);
  return {
    path: resolved,
    name: path.basename(resolved),
    directory: collapseHomePath(path.dirname(resolved)),
    relativePath: workspaceRelativePath(resolved, cwd),
    kind,
    title,
    sources: [candidate.source],
    lastActivityAt: candidate.timestamp,
  };
}

export function mergeEntries(base: ReadonlyMap<string, DocEntry>, incoming: readonly DocEntry[]) {
  const next = new Map(base);
  for (const entry of incoming) {
    const existing = next.get(entry.path);
    if (!existing) {
      next.set(entry.path, { ...entry, sources: [...entry.sources] });
      continue;
    }
    const sources = [...new Set([...existing.sources, ...entry.sources])].sort(
      (a, b) => DOC_SOURCE_ORDER.indexOf(a) - DOC_SOURCE_ORDER.indexOf(b),
    );
    next.set(entry.path, {
      ...existing,
      kind: entry.kind,
      name: entry.name,
      directory: entry.directory,
      relativePath: entry.relativePath,
      title: entry.title,
      sources,
      lastActivityAt:
        entry.lastActivityAt > existing.lastActivityAt ? entry.lastActivityAt : existing.lastActivityAt,
    });
  }
  return next;
}

export function serializeEntries(entries: ReadonlyMap<string, DocEntry>) {
  return [...entries.values()]
    .map((entry) => ({ ...entry, sources: [...entry.sources] }))
    .sort((a, b) =>
      a.lastActivityAt === b.lastActivityAt
        ? a.path.localeCompare(b.path)
        : b.lastActivityAt.localeCompare(a.lastActivityAt),
    );
}

export function mergePullRequests(
  base: ReadonlyMap<string, PullRequestEntry>,
  incoming: readonly PullRequestEntry[],
) {
  const next = new Map(base);
  for (const entry of incoming) {
    const existing = next.get(entry.url);
    if (!existing) {
      next.set(entry.url, { ...entry, sources: [...entry.sources] });
      continue;
    }
    const preferEntry = entry.sources.includes("workspace");
    const sources = [...new Set([...existing.sources, ...entry.sources])].sort(
      (a, b) => PR_SOURCE_ORDER.indexOf(a) - PR_SOURCE_ORDER.indexOf(b),
    );
    let forge = existing.forge;
    if ((preferEntry || forge === "unknown") && entry.forge !== "unknown") forge = entry.forge;
    let forgeLabel = existing.forgeLabel;
    if (preferEntry || !forgeLabel) forgeLabel = entry.forgeLabel || forgeLabel;
    let prefix = existing.prefix;
    if (preferEntry || !prefix) prefix = entry.prefix || prefix;
    let title = existing.title;
    if (preferEntry) title = entry.title ?? existing.title;
    else if (!title) title = entry.title;
    let projectPath = existing.projectPath;
    if (preferEntry) projectPath = entry.projectPath ?? existing.projectPath;
    else if (!projectPath) projectPath = entry.projectPath;
    let number = existing.number;
    if (preferEntry) number = entry.number ?? existing.number;
    else if (number === null) number = entry.number;
    let state = existing.state;
    if (preferEntry) {
      if (entry.state !== "unknown") state = entry.state;
    } else if (state === "unknown" && entry.state !== "unknown") {
      state = entry.state;
    }
    next.set(entry.url, {
      url: entry.url,
      forge,
      forgeLabel,
      prefix,
      number,
      title,
      projectPath,
      state,
      sources,
      lastActivityAt:
        entry.lastActivityAt > existing.lastActivityAt ? entry.lastActivityAt : existing.lastActivityAt,
    });
  }
  return next;
}

export function serializePullRequests(entries: ReadonlyMap<string, PullRequestEntry>) {
  return [...entries.values()]
    .map((entry) => ({ ...entry, sources: [...entry.sources] }))
    .sort((a, b) =>
      a.lastActivityAt === b.lastActivityAt
        ? a.url.localeCompare(b.url)
        : b.lastActivityAt.localeCompare(a.lastActivityAt),
    );
}

export function mergeTickets(
  base: ReadonlyMap<string, TicketEntry>,
  incoming: readonly TicketEntry[],
) {
  const next = new Map(base);
  for (const entry of incoming) {
    const existing = next.get(entry.url);
    if (!existing) {
      next.set(entry.url, { ...entry, sources: [...entry.sources] });
      continue;
    }
    const title = existing.title ?? entry.title;
    const state =
      existing.state === "unknown" && entry.state !== "unknown" ? entry.state : existing.state;
    const stateLabel = existing.stateLabel ?? entry.stateLabel;
    next.set(entry.url, {
      provider: existing.provider,
      url: entry.url,
      identifier: existing.identifier,
      title,
      state,
      stateLabel,
      sources: [...new Set([...existing.sources, ...entry.sources])],
      lastActivityAt:
        entry.lastActivityAt > existing.lastActivityAt ? entry.lastActivityAt : existing.lastActivityAt,
    });
  }
  return next;
}

export function collectLinkMentions(entries: readonly TimelineEntryLike[]) {
  const out: LinkEntry[] = [];
  for (const entry of entries) {
    const assistant = assistantMessageSchema.safeParse(entry.item);
    const user = assistant.success ? null : userMessageSchema.safeParse(entry.item);
    const text = assistant.success ? assistant.data.text : user?.success ? user.data.text : null;
    if (!text) continue;
    for (const ref of extractLinkMentions(text)) {
      out.push({ ...ref, lastActivityAt: entry.timestamp });
    }
  }
  return out;
}

export function mergeLinks(base: ReadonlyMap<string, LinkEntry>, incoming: readonly LinkEntry[]) {
  const next = new Map(base);
  for (const entry of incoming) {
    const existing = next.get(entry.url);
    if (!existing) {
      next.set(entry.url, entry);
      continue;
    }
    if (entry.lastActivityAt > existing.lastActivityAt) {
      next.set(entry.url, { ...entry, title: entry.title ?? existing.title });
      continue;
    }
    if (!existing.title && entry.title) next.set(entry.url, { ...existing, title: entry.title });
  }
  return next;
}

export function serializeLinks(entries: ReadonlyMap<string, LinkEntry>) {
  return [...entries.values()].sort((a, b) =>
    a.lastActivityAt === b.lastActivityAt
      ? a.url.localeCompare(b.url)
      : b.lastActivityAt.localeCompare(a.lastActivityAt),
  );
}

export function serializeTickets(entries: ReadonlyMap<string, TicketEntry>) {
  return [...entries.values()]
    .map((entry) => ({ ...entry, sources: [...entry.sources] }))
    .sort((a, b) =>
      a.lastActivityAt === b.lastActivityAt
        ? a.url.localeCompare(b.url)
        : b.lastActivityAt.localeCompare(a.lastActivityAt),
    );
}

class SideboardIndex {
  private files = new Map<string, DocEntry>();
  private images = new Map<string, ImageEntry>();
  private toolCalls = new Map<string, ToolCallImageContext>();
  private mentionedPullRequests = new Map<string, PullRequestEntry>();
  private mentionedTickets = new Map<string, TicketEntry>();
  private mentionedLinks = new Map<string, LinkEntry>();
  private workspacePullRequest: PullRequestEntry | null = null;
  private watchers = new Set<(snapshot: SideboardSnapshot) => void>();
  private metadataAttempted = new Set<string>();
  private metadataInFlight = new Set<string>();
  private ticketMetadataAttempted = new Set<string>();
  private ticketMetadataInFlight = new Set<string>();
  private cwd: string | null = null;
  private workspaceId: string | null = null;
  private ready: Promise<void>;
  private queue: Promise<void>;

  constructor(
    private readonly agentId: string,
    paseo: SideboardPaseoApi,
    private readonly resolveMetadata: PullRequestMetadataResolver,
    private readonly resolveTicketMetadata: TicketMetadataResolver,
    private readonly onEmpty: () => void,
  ) {
    this.ready = this.load(paseo).catch((error) => {
      console.error(`[paseo-sideboard] initial scan failed for ${this.agentId}:`, error);
    });
    this.queue = this.ready;
  }

  addWatcher(watcher: (snapshot: SideboardSnapshot) => void) {
    this.watchers.add(watcher);
    void this.ready.then(() => {
      if (!this.watchers.has(watcher)) return;
      watcher(this.snapshot());
    });
    return () => {
      this.watchers.delete(watcher);
      if (this.watchers.size === 0) this.onEmpty();
    };
  }

  async includeTurn(paseo: SideboardPaseoApi, turnId: string | null) {
    if (!turnId) return;
    const run = async () => {
      const handle = paseo.agents.ref(this.agentId);
      await this.resolveContext(paseo);
      const page = await handle.timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
      const entries = page.entries.filter((entry) => entry.turnId === turnId);
      if (entries.length === 0) {
        await this.rescan(paseo);
      } else {
        await this.ingest(entries);
      }
      void this.scheduleMetadata();
      this.notify();
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch((error) => {
      console.error(`[paseo-sideboard] turn update failed for ${this.agentId}:`, error);
    });
    return next;
  }

  private snapshot(): SideboardSnapshot {
    const incoming = this.workspacePullRequest ? [this.workspacePullRequest] : [];
    const pullRequests = mergePullRequests(this.mentionedPullRequests, incoming);
    return {
      files: serializeEntries(this.files),
      images: serializeImages(this.images),
      pullRequests: serializePullRequests(pullRequests),
      tickets: serializeTickets(this.mentionedTickets),
      links: serializeLinks(this.mentionedLinks),
    };
  }

  private async load(paseo: SideboardPaseoApi) {
    await this.resolveContext(paseo);
    await this.rescan(paseo);
    void this.scheduleMetadata();
  }

  private async resolveContext(paseo: SideboardPaseoApi) {
    const handle = paseo.agents.ref(this.agentId);
    try {
      const refreshed = await handle.refresh();
      this.cwd = refreshed?.agent.cwd ?? handle.cwd ?? this.cwd;
      this.workspaceId = refreshed?.agent.workspaceId ?? handle.workspaceId ?? this.workspaceId;
    } catch (error) {
      this.cwd = handle.cwd ?? this.cwd;
      console.error(`[paseo-sideboard] agent refresh failed for ${this.agentId}:`, error);
    }
    if (!this.workspaceId) return;
    try {
      const workspace = await paseo.workspaces.ref(this.workspaceId).refresh();
      if (!this.cwd && workspace?.workspaceDirectory) this.cwd = workspace.workspaceDirectory;
      this.workspacePullRequest = workspacePullRequestEntry(workspace ?? null, new Date().toISOString());
    } catch (error) {
      console.error(`[paseo-sideboard] workspace refresh failed for ${this.agentId}:`, error);
    }
  }

  private async rescan(paseo: SideboardPaseoApi) {
    const handle = paseo.agents.ref(this.agentId);
    let page = await handle.timeline.refetch({ direction: "tail", limit: PAGE_SIZE });
    await this.ingest(page.entries);
    while (page.hasOlder && page.startCursor) {
      page = await handle.timeline.refetch({ direction: "before", cursor: page.startCursor, limit: PAGE_SIZE });
      await this.ingest(page.entries);
    }
  }

  private async ingest(entries: readonly TimelineEntryLike[]) {
    const candidates = collectCandidates(entries);
    if (candidates.length > 0) {
      const materialized = await Promise.all(
        candidates.map((candidate) => materializeCandidate(candidate, this.cwd)),
      );
      const incoming = materialized.filter((entry): entry is DocEntry => entry !== null);
      if (incoming.length > 0) this.files = mergeEntries(this.files, incoming);
    }
    const mentions = collectPullRequestMentions(entries);
    if (mentions.length > 0) {
      this.mentionedPullRequests = mergePullRequests(this.mentionedPullRequests, mentions);
    }
    const ticketMentions = collectTicketMentions(entries);
    if (ticketMentions.length > 0) {
      this.mentionedTickets = mergeTickets(this.mentionedTickets, ticketMentions);
    }
    const linkMentions = collectLinkMentions(entries);
    if (linkMentions.length > 0) {
      this.mentionedLinks = mergeLinks(this.mentionedLinks, linkMentions);
    }
    const contexts = collectToolCallImageContexts(entries, this.cwd);
    for (const [callId, context] of contexts) {
      this.toolCalls.delete(callId);
      this.toolCalls.set(callId, context);
    }
    while (this.toolCalls.size > MAX_TOOL_CALL_CONTEXTS) {
      const oldest = this.toolCalls.keys().next().value;
      if (oldest === undefined) break;
      this.toolCalls.delete(oldest);
    }
    const incomingImages = await collectImageEntries(entries, {
      cwd: this.cwd,
      toolCalls: this.toolCalls,
    });
    if (incomingImages.length > 0) this.images = mergeImages(this.images, incomingImages);
  }

  async loadImage(imagePath: string) {
    if (!this.images.has(imagePath)) return { ok: false as const, error: "Image is not in this sideboard" };
    const mime = imageMimeType(imagePath);
    if (!mime) return { ok: false as const, error: "Unsupported image type" };
    try {
      const stat = await fs.stat(imagePath);
      if (!stat.isFile()) return { ok: false as const, error: "Image file is missing" };
      if (stat.size > MAX_THUMBNAIL_BYTES) {
        return { ok: false as const, error: "Image is too large to preview" };
      }
      const bytes = await fs.readFile(imagePath);
      return { ok: true as const, dataUrl: `data:${mime};base64,${bytes.toString("base64")}` };
    } catch {
      return { ok: false as const, error: "Image file is missing" };
    }
  }

  private scheduleMetadata(force = false) {
    if (this.watchers.size === 0) return Promise.resolve();
    const tasks: Promise<void>[] = [];
    const snapshot = this.snapshot();
    for (const entry of snapshot.pullRequests) {
      if (!force && entry.title !== null) continue;
      if (!force && (this.metadataInFlight.has(entry.url) || this.metadataAttempted.has(entry.url))) {
        continue;
      }
      if (force && this.metadataInFlight.has(entry.url)) continue;
      this.metadataAttempted.add(entry.url);
      this.metadataInFlight.add(entry.url);
      const task = this.resolveMetadata(entry, { force })
        .then((metadata) => {
          this.metadataInFlight.delete(entry.url);
          if (!metadata) return;
          if (this.applyMetadata(entry.url, metadata)) this.notify();
        })
        .catch((error) => {
          this.metadataInFlight.delete(entry.url);
          console.error(`[paseo-sideboard] metadata lookup failed for ${entry.url}:`, error);
        });
      tasks.push(task);
    }
    for (const entry of snapshot.tickets) {
      if (!force && entry.title !== null) continue;
      if (
        !force &&
        (this.ticketMetadataInFlight.has(entry.url) ||
          this.ticketMetadataAttempted.has(entry.url))
      ) {
        continue;
      }
      if (force && this.ticketMetadataInFlight.has(entry.url)) continue;
      this.ticketMetadataAttempted.add(entry.url);
      this.ticketMetadataInFlight.add(entry.url);
      const task = this.resolveTicketMetadata(entry, { force })
        .then((metadata) => {
          this.ticketMetadataInFlight.delete(entry.url);
          if (!metadata) return;
          if (this.applyTicketMetadata(entry.url, metadata)) this.notify();
        })
        .catch((error) => {
          this.ticketMetadataInFlight.delete(entry.url);
          console.error(`[paseo-sideboard] ticket metadata lookup failed for ${entry.url}:`, error);
        });
      tasks.push(task);
    }
    return Promise.all(tasks).then(() => undefined);
  }

  async refresh(paseo: SideboardPaseoApi) {
    const run = async () => {
      await this.resolveContext(paseo);
      await this.rescan(paseo);
      this.metadataAttempted.clear();
      this.ticketMetadataAttempted.clear();
      await this.scheduleMetadata(true);
      this.notify();
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch((error) => {
      console.error(`[paseo-sideboard] refresh failed for ${this.agentId}:`, error);
    });
    await next;
  }

  private applyTicketMetadata(url: string, metadata: TicketMetadata) {
    const existing = this.mentionedTickets.get(url);
    if (!existing) return false;
    const title = metadata.title ?? existing.title;
    const state = metadata.state === "unknown" ? existing.state : metadata.state;
    const stateLabel = metadata.stateLabel ?? existing.stateLabel;
    if (
      title === existing.title &&
      state === existing.state &&
      stateLabel === existing.stateLabel
    ) {
      return false;
    }
    const next = new Map(this.mentionedTickets);
    next.set(url, { ...existing, title, state, stateLabel });
    this.mentionedTickets = next;
    return true;
  }

  private applyMetadata(url: string, metadata: PullRequestMetadata) {
    let changed = false;
    const existing = this.mentionedPullRequests.get(url);
    if (existing) {
      const title = metadata.title ?? existing.title;
      const state = metadata.state === "unknown" ? existing.state : metadata.state;
      if (title !== existing.title || state !== existing.state) {
        const next = new Map(this.mentionedPullRequests);
        next.set(url, { ...existing, title, state });
        this.mentionedPullRequests = next;
        changed = true;
      }
    }
    const workspace = this.workspacePullRequest;
    if (workspace?.url === url) {
      const title = metadata.title ?? workspace.title;
      const state = metadata.state === "unknown" ? workspace.state : metadata.state;
      if (title !== workspace.title || state !== workspace.state) {
        this.workspacePullRequest = { ...workspace, title, state };
        changed = true;
      }
    }
    return changed;
  }

  private notify() {
    if (this.watchers.size === 0) return;
    const snapshot = this.snapshot();
    for (const watcher of [...this.watchers]) {
      try {
        watcher(snapshot);
      } catch (error) {
        console.error("[paseo-sideboard] watcher failed:", error);
      }
    }
  }
}

export class SideboardIndexRegistry {
  private readonly indexes = new Map<string, SideboardIndex>();

  constructor(
    private readonly resolveMetadata: PullRequestMetadataResolver = createPullRequestMetadataResolver(),
    private readonly resolveTicketMetadata: TicketMetadataResolver = createTicketMetadataResolver(),
  ) {}

  watch(agentId: string, paseo: SideboardPaseoApi, onSnapshot: (snapshot: SideboardSnapshot) => void) {
    let index = this.indexes.get(agentId);
    if (!index) {
      index = new SideboardIndex(
        agentId,
        paseo,
        this.resolveMetadata,
        this.resolveTicketMetadata,
        () => {
          if (this.indexes.get(agentId) === index) this.indexes.delete(agentId);
        },
      );
      this.indexes.set(agentId, index);
    }
    return index.addWatcher(onSnapshot);
  }

  async includeTurn(agentId: string, paseo: SideboardPaseoApi, turnId: string | null) {
    const index = this.indexes.get(agentId);
    if (!index) return;
    await index.includeTurn(paseo, turnId);
  }

  async image(agentId: string, imagePath: string) {
    const index = this.indexes.get(agentId);
    if (!index) return { ok: false as const, error: "No sideboard is open for this chat" };
    return index.loadImage(imagePath);
  }

  async refresh(agentId: string, paseo: SideboardPaseoApi) {
    const index = this.indexes.get(agentId);
    if (!index) return false;
    try {
      await index.refresh(paseo);
      return true;
    } catch (error) {
      console.error(`[paseo-sideboard] refresh failed for ${agentId}:`, error);
      return false;
    }
  }
}
