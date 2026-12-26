import { promises as fs } from "node:fs";
import { TextDecoder } from "node:util";
import { isFileArtifactKind } from "../shared/artifacts";
import type { ArtifactEntry } from "../shared/contract";
import { imageMimeType } from "../shared/images";

export const MAX_ARTIFACT_TEXT_BYTES = 64 * 1024;
export const MAX_ARTIFACT_IMAGE_BYTES = 5 * 1024 * 1024;

export type ArtifactReadResult =
  | { ok: true; kind: "text"; text: string; truncated: boolean }
  | { ok: true; kind: "image"; dataUrl: string }
  | { ok: false; error: string };

function readError(error: Error & { code?: string }): ArtifactReadResult {
  if (error.code === "ENOENT" || error.code === "ENOTDIR") {
    return { ok: false, error: "Artifact is missing" };
  }
  return { ok: false, error: "Could not read artifact" };
}

/** Keys of file/image entries whose path no longer exists */
export async function checkMissing(entries: readonly ArtifactEntry[]): Promise<string[]> {
  const flags = await Promise.all(
    entries.map(async (entry) => {
      if (!isFileArtifactKind(entry.kind)) return false;
      if (!entry.path) return true;
      try {
        return !(await fs.stat(entry.path)).isFile();
      } catch {
        return true;
      }
    }),
  );
  return entries.flatMap((entry, index) => (flags[index] ? [entry.key] : []));
}

async function readText(filePath: string): Promise<ArtifactReadResult> {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) return { ok: false, error: "Artifact is not a file" };
    const truncated = stat.size > MAX_ARTIFACT_TEXT_BYTES;
    const limit = Math.min(stat.size, MAX_ARTIFACT_TEXT_BYTES);
    const handle = await fs.open(filePath, "r");
    try {
      const buffer = Buffer.alloc(limit);
      const { bytesRead } = await handle.read(buffer, 0, limit, 0);
      const text = new TextDecoder().decode(buffer.subarray(0, bytesRead), { stream: truncated });
      return { ok: true, kind: "text", text, truncated };
    } finally {
      await handle.close();
    }
  } catch (error) {
    return readError(error instanceof Error ? error : new Error(String(error)));
  }
}

async function readImage(filePath: string): Promise<ArtifactReadResult> {
  const mime = imageMimeType(filePath);
  if (!mime) return { ok: false, error: "Unsupported image type" };
  try {
    const handle = await fs.open(filePath, "r");
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) return { ok: false, error: "Artifact is not a file" };
      if (stat.size > MAX_ARTIFACT_IMAGE_BYTES) {
        return { ok: false, error: "Image is too large to preview" };
      }
      const buffer = Buffer.alloc(stat.size);
      const { bytesRead } = await handle.read(buffer, 0, buffer.byteLength, 0);
      const bytes = buffer.subarray(0, bytesRead);
      return {
        ok: true,
        kind: "image",
        dataUrl: `data:${mime};base64,${bytes.toString("base64")}`,
      };
    } finally {
      await handle.close();
    }
  } catch (error) {
    return readError(error instanceof Error ? error : new Error(String(error)));
  }
}

/** Stored entry preview: 64 KiB text or 5 MB image */
export async function readArtifact(entry: ArtifactEntry): Promise<ArtifactReadResult> {
  if (!isFileArtifactKind(entry.kind)) {
    return { ok: false, error: "Only saved files and images can be previewed" };
  }
  if (!entry.path) return { ok: false, error: "Artifact path is missing" };
  return entry.kind === "image" ? readImage(entry.path) : readText(entry.path);
}
