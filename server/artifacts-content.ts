import { promises as fs } from "node:fs";
import { isFileArtifactKind } from "../shared/artifacts";
import type { ArtifactEntry } from "../shared/contract";

/** Keys of file/image entries whose path no longer exists */
export async function checkMissing(entries: readonly ArtifactEntry[]) {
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

/** First directory in the candidate list that exists on disk */
export async function resolveExistingDirectory(directories: readonly string[]) {
  for (const directory of directories) {
    try {
      if ((await fs.stat(directory)).isDirectory()) return directory;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}
