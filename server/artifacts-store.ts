import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { promises as fs } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import {
  artifactCandidateSchema,
  artifactEntrySchema,
  type ArtifactCandidate,
  type ArtifactEntry,
} from "../shared/contract";
import { isFileArtifactKind, validateArtifactCandidate } from "../shared/artifacts";
import { checkMissing } from "./artifacts-content";
import { collapseHomePath } from "./paths";

const catalogSchema = z.object({
  version: z.literal(1),
  entries: z.array(artifactEntrySchema),
});

export function defaultArtifactsPath() {
  const home = process.env.PASEO_HOME || path.join(homedir(), ".paseo");
  return path.join(home, "plugin-data", "paseo-sideboard", "artifacts.json");
}

export interface ArtifactSaveResult {
  ok: boolean;
  key: string | null;
  alreadySaved: boolean;
}

export interface ArtifactsStoreOptions {
  filePath?: string;
  now?: () => Date;
}

const EMPTY_RESULT: ArtifactSaveResult = { ok: false, key: null, alreadySaved: false };

/** Host-local artifact catalog with serialized writes, atomic rename, and subscriptions */
export class ArtifactsStore {
  private entries: ArtifactEntry[] = [];
  private readonly listeners = new Set<(entries: ArtifactEntry[]) => void>();
  private readonly filePath: string;
  private readonly now: () => Date;
  private queue: Promise<void> = Promise.resolve();

  constructor(options: ArtifactsStoreOptions = {}) {
    this.filePath = options.filePath ?? defaultArtifactsPath();
    this.now = options.now ?? (() => new Date());
    this.load();
  }

  private load() {
    let raw: string;
    try {
      raw = readFileSync(this.filePath, "utf8");
    } catch (error) {
      const missing = error instanceof Error && "code" in error && error.code === "ENOENT";
      if (!missing) {
        console.error("[paseo-sideboard] failed to read artifacts catalog:", error);
        this.preserveCorruptFile();
      }
      return;
    }
    try {
      const parsed = catalogSchema.parse(JSON.parse(raw));
      this.entries = parsed.entries;
    } catch (error) {
      console.error("[paseo-sideboard] invalid artifacts catalog:", error);
      this.preserveCorruptFile();
    }
  }

  private preserveCorruptFile() {
    const dir = path.dirname(this.filePath);
    const base = path.basename(this.filePath, ".json");
    const stamp = this.now().toISOString().replace(/[:.]/g, "-");
    let backup = path.join(dir, `${base}.corrupt-${stamp}.json`);
    for (let counter = 1; existsSync(backup); counter += 1) {
      backup = path.join(dir, `${base}.corrupt-${stamp}-${counter}.json`);
    }
    try {
      mkdirSync(dir, { recursive: true });
      renameSync(this.filePath, backup);
    } catch (error) {
      console.error("[paseo-sideboard] failed to preserve corrupt artifacts catalog:", error);
    }
  }

  snapshot() {
    return this.entries.map((entry) => ({ ...entry, origin: { ...entry.origin } }));
  }

  subscribe(listener: (entries: ArtifactEntry[]) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    for (const listener of this.listeners) {
      try {
        listener(this.snapshot());
      } catch (error) {
        console.error("[paseo-sideboard] artifacts subscriber failed:", error);
      }
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /** Wait for all queued mutations to settle */
  async flush() {
    await this.queue;
  }

  private async writeEntries(entries: ArtifactEntry[]) {
    const tmp = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const payload = `${JSON.stringify({ version: 1, entries }, null, 2)}\n`;
      await fs.writeFile(tmp, payload, "utf8");
      await fs.rename(tmp, this.filePath);
      return true;
    } catch (error) {
      console.error("[paseo-sideboard] failed to write artifacts catalog:", error);
      await fs.rm(tmp, { force: true }).catch(() => {});
      return false;
    }
  }

  save(candidate: ArtifactCandidate, now?: Date | string): Promise<ArtifactSaveResult> {
    return this.enqueue(async () => {
      const parsed = artifactCandidateSchema.safeParse(candidate);
      if (!parsed.success) {
        console.error("[paseo-sideboard] invalid artifact candidate:", parsed.error.message);
        return EMPTY_RESULT;
      }
      const validated = validateArtifactCandidate(parsed.data);
      if (!validated.ok) {
        console.error("[paseo-sideboard] invalid artifact candidate:", validated.error);
        return EMPTY_RESULT;
      }
      const { data } = parsed;
      const key = validated.key;
      const existingIndex = this.entries.findIndex((entry) => entry.key === key);
      const existing = existingIndex >= 0 ? this.entries[existingIndex] : undefined;
      const addedAt =
        existing?.addedAt ??
        (now instanceof Date ? now.toISOString() : now ?? this.now().toISOString());
      const fileKind = isFileArtifactKind(data.kind);
      const entry: ArtifactEntry = {
        key,
        kind: data.kind,
        title: data.title,
        path: fileKind ? data.path : null,
        url: fileKind ? null : data.url,
        folder:
          fileKind && data.path ? collapseHomePath(path.dirname(data.path)) : null,
        origin: { ...data.origin },
        addedAt,
        archivedAt: null,
      };
      const nextEntries =
        existingIndex >= 0
          ? this.entries.map((item, index) => (index === existingIndex ? entry : item))
          : [...this.entries, entry];
      if (!(await this.writeEntries(nextEntries))) return EMPTY_RESULT;
      this.entries = nextEntries;
      this.notify();
      return { ok: true, key, alreadySaved: existing !== undefined };
    });
  }

  archive(key: string): Promise<{ ok: boolean }> {
    return this.setArchived(key, true);
  }

  restore(key: string): Promise<{ ok: boolean }> {
    return this.setArchived(key, false);
  }

  private setArchived(key: string, archived: boolean) {
    return this.enqueue(async () => {
      const index = this.entries.findIndex((entry) => entry.key === key);
      if (index < 0) return { ok: true };
      const existing = this.entries[index];
      const isArchived = existing.archivedAt !== null;
      if (isArchived === archived) return { ok: true };
      const archivedAt = archived ? this.now().toISOString() : null;
      const nextEntries = this.entries.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, archivedAt } : entry,
      );
      if (!(await this.writeEntries(nextEntries))) return { ok: false };
      this.entries = nextEntries;
      this.notify();
      return { ok: true };
    });
  }

  remove(key: string): Promise<{ ok: boolean }> {
    return this.enqueue(async () => {
      const nextEntries = this.entries.filter((entry) => entry.key !== key);
      if (nextEntries.length === this.entries.length) return { ok: true };
      if (!(await this.writeEntries(nextEntries))) return { ok: false };
      this.entries = nextEntries;
      this.notify();
      return { ok: true };
    });
  }

  async checkMissing() {
    return checkMissing(this.snapshot());
  }
}
