import type { PluginServerContext } from "@getpaseo/plugin/server";
import { ArtifactsStore } from "./server/artifacts-store";
import { readArtifact } from "./server/artifacts-content";
import { SideboardIndexRegistry } from "./server/sideboard-index";
import {
  artifactRead,
  artifactRemove,
  artifactSave,
  artifactsCheck,
  artifactsWatch,
  sideboardImage,
  sideboardRefresh,
  sideboardWatch,
  type ArtifactEntry,
} from "./shared/contract";

export default function contribute(server: PluginServerContext) {
  const registry = new SideboardIndexRegistry();
  const artifacts = new ArtifactsStore();

  server.handle(sideboardRefresh, async ({ agentId }, { paseo }) => {
    return { ok: await registry.refresh(agentId, paseo) };
  });

  server.handle(sideboardImage, async ({ agentId, path }) => {
    return registry.image(agentId, path);
  });

  server.handle(sideboardWatch, ({ agentId }, { push, signal, paseo }) => {
    const cleanup = registry.watch(agentId, paseo, (snapshot) => {
      if (signal.aborted) return;
      void push({
        type: "snapshot",
        files: snapshot.files,
        images: snapshot.images,
        pullRequests: snapshot.pullRequests,
        tickets: snapshot.tickets,
        links: snapshot.links,
      }).catch((error) => {
        console.error("[paseo-sideboard] push failed:", error);
      });
    });
    return cleanup;
  });

  server.handle(artifactsWatch, (_input, { push, signal }) => {
    const publish = (entries: ArtifactEntry[]) => {
      if (signal.aborted) return;
      void push({ entries }).catch((error) => {
        console.error("[paseo-sideboard] artifacts push failed:", error);
      });
    };
    publish(artifacts.snapshot());
    return artifacts.subscribe(publish);
  });

  server.handle(artifactSave, ({ candidate }) => artifacts.save(candidate));

  server.handle(artifactRemove, ({ key }) => artifacts.remove(key));

  server.handle(artifactsCheck, async () => ({ missing: await artifacts.checkMissing() }));

  server.handle(artifactRead, async ({ key }) => {
    const entry = artifacts.snapshot().find((item) => item.key === key);
    if (!entry) return { ok: false as const, error: "Artifact is not in the catalog" };
    return readArtifact(entry);
  });

  const removeHook = server.addHook("agent.turn.after", async (event, context) => {
    try {
      await registry.includeTurn(event.agent.id, context.paseo, event.turnId);
    } catch (error) {
      console.error("[paseo-sideboard] turn hook failed:", error);
    }
  });

  return async () => {
    removeHook();
    await artifacts.flush();
  };
}
