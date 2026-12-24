import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { ImageEntry, ImageSource } from "../shared/contract";
import { extractImageMentions, extractInlineImages, isImagePath } from "../shared/images";
import { normalizeMentionTarget } from "../shared/mentions";
import { collapseHomePath, resolveCandidate, workspaceRelativePath } from "./paths";

const IMAGE_SOURCE_ORDER: readonly ImageSource[] = ["mentioned", "tool", "uploaded"];

const assistantImageSchema = z.object({
  type: z.literal("assistant_message"),
  text: z.string(),
  messageId: z.string().optional(),
});

const userImageSchema = z.object({
  type: z.literal("user_message"),
  images: z.array(z.object({ path: z.string().optional() })).optional(),
});

const toolImageSchema = z.object({
  type: z.literal("tool_call"),
  status: z.string().optional(),
  callId: z.string().optional(),
  detail: z
    .object({
      filePath: z.string().optional(),
      text: z.string().optional(),
      output: z.string().optional(),
      content: z.string().optional(),
    })
    .optional(),
});

interface ImageCandidate {
  readonly path: string;
  readonly source: ImageSource;
  readonly timestamp: string;
}

export interface ToolCallImageContext {
  /** Resolved `detail.filePath` when it names an image; else null. */
  readonly filePath: string | null;
  /** Resolved image paths in tool `detail` text/output/content, in order, deduped. */
  readonly outputImagePaths: readonly string[];
}

interface TimelineImageEntry {
  readonly timestamp: string;
  readonly item: unknown;
}

/** Resolve a local image reference to an absolute path; null for non-image or non-local values. */
function resolveImageTarget(raw: string, cwd: string | null) {
  const normalized = normalizeMentionTarget(raw);
  if (!normalized || !isImagePath(normalized)) return null;
  return resolveCandidate(normalized, cwd);
}

function toolOutputImagePaths(texts: readonly (string | undefined)[], cwd: string | null) {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const rawToken of text.split(/\s+/)) {
      const normalized = normalizeMentionTarget(rawToken);
      if (!normalized || !isImagePath(normalized) || !normalized.includes("/")) continue;
      const resolved = resolveCandidate(normalized, cwd);
      if (!resolved || seen.has(resolved)) continue;
      seen.add(resolved);
      out.push(resolved);
    }
  }
  return out;
}

/** Collect per-call image context from `tool_call` entries (pure; any status). */
export function collectToolCallImageContexts(
  entries: readonly TimelineImageEntry[],
  cwd: string | null,
) {
  const contexts = new Map<string, ToolCallImageContext>();
  for (const entry of entries) {
    const tool = toolImageSchema.safeParse(entry.item);
    if (!tool.success || !tool.data.callId) continue;
    const detail = tool.data.detail;
    contexts.set(tool.data.callId, {
      filePath: detail?.filePath ? resolveImageTarget(detail.filePath, cwd) : null,
      outputImagePaths: toolOutputImagePaths(
        [detail?.text, detail?.output, detail?.content],
        cwd,
      ),
    });
  }
  return contexts;
}

/** Resolve + existence-check all image signals in `entries` into image entries. */
export async function collectImageEntries(
  entries: readonly TimelineImageEntry[],
  options: { cwd: string | null; toolCalls: ReadonlyMap<string, ToolCallImageContext> },
): Promise<ImageEntry[]> {
  const { cwd, toolCalls } = options;
  const statCache = new Map<string, boolean>();
  const exists = async (filePath: string) => {
    const cached = statCache.get(filePath);
    if (cached !== undefined) return cached;
    let ok = false;
    try {
      ok = (await fs.stat(filePath)).isFile();
    } catch {
      ok = false;
    }
    statCache.set(filePath, ok);
    return ok;
  };

  const candidates: ImageCandidate[] = [];
  const add = (filePath: string | null, source: ImageSource, timestamp: string) => {
    if (filePath) candidates.push({ path: filePath, source, timestamp });
  };

  for (const entry of entries) {
    const assistant = assistantImageSchema.safeParse(entry.item);
    if (assistant.success) {
      for (const target of extractInlineImages(assistant.data.text)) {
        let chosen = resolveImageTarget(target, cwd);
        if (chosen) {
          const match = /^tool-image:([^:]+):(\d+)$/.exec(assistant.data.messageId ?? "");
          if (match) {
            const call = toolCalls.get(match[1]!);
            const named = call?.filePath ?? call?.outputImagePaths[Number(match[2])] ?? null;
            if (named && (await exists(named))) chosen = named;
          }
        }
        if (chosen && (await exists(chosen))) add(chosen, "mentioned", entry.timestamp);
      }
      for (const mention of extractImageMentions(assistant.data.text)) {
        const resolved = resolveImageTarget(mention, cwd);
        if (resolved && (await exists(resolved))) add(resolved, "mentioned", entry.timestamp);
      }
      continue;
    }

    const user = userImageSchema.safeParse(entry.item);
    if (user.success) {
      for (const image of user.data.images ?? []) {
        const resolved = image.path ? resolveImageTarget(image.path, cwd) : null;
        if (resolved && (await exists(resolved))) add(resolved, "uploaded", entry.timestamp);
      }
      continue;
    }

    const tool = toolImageSchema.safeParse(entry.item);
    if (tool.success && tool.data.status === "completed" && tool.data.detail?.filePath) {
      const resolved = resolveImageTarget(tool.data.detail.filePath, cwd);
      if (resolved && (await exists(resolved))) add(resolved, "tool", entry.timestamp);
    }
  }

  return [
    ...mergeImages(
      new Map(),
      candidates.map((candidate) => toImageEntry(candidate, cwd)),
    ).values(),
  ];
}

function toImageEntry(candidate: ImageCandidate, cwd: string | null): ImageEntry {
  return {
    path: candidate.path,
    name: path.basename(candidate.path),
    directory: collapseHomePath(path.dirname(candidate.path)),
    relativePath: workspaceRelativePath(candidate.path, cwd),
    sources: [candidate.source],
    lastActivityAt: candidate.timestamp,
  };
}

export function mergeImages(
  base: ReadonlyMap<string, ImageEntry>,
  incoming: readonly ImageEntry[],
) {
  const next = new Map(base);
  for (const entry of incoming) {
    const existing = next.get(entry.path);
    if (!existing) {
      next.set(entry.path, { ...entry, sources: [...entry.sources] });
      continue;
    }
    const sources = [...new Set([...existing.sources, ...entry.sources])].sort(
      (a, b) => IMAGE_SOURCE_ORDER.indexOf(a) - IMAGE_SOURCE_ORDER.indexOf(b),
    );
    next.set(entry.path, {
      ...existing,
      name: entry.name,
      directory: entry.directory,
      relativePath: entry.relativePath,
      sources,
      lastActivityAt:
        entry.lastActivityAt > existing.lastActivityAt ? entry.lastActivityAt : existing.lastActivityAt,
    });
  }
  return next;
}

export function serializeImages(entries: ReadonlyMap<string, ImageEntry>) {
  return [...entries.values()]
    .map((entry) => ({ ...entry, sources: [...entry.sources] }))
    .sort((a, b) =>
      a.lastActivityAt === b.lastActivityAt
        ? a.path.localeCompare(b.path)
        : b.lastActivityAt.localeCompare(a.lastActivityAt),
    );
}
