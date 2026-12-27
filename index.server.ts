import type { PluginServerContext } from "@getpaseo/plugin/server";
import { resolveExistingDirectory } from "./server/artifacts-content";
import { ArtifactsStore } from "./server/artifacts-store";
import { SideboardIndexRegistry } from "./server/sideboard-index";
import {
  artifactArchive,
  artifactRemove,
  artifactRestore,
  artifactSave,
  artifactsCheck,
  artifactsResolveOpenDirectory,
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

  server.handle(artifactArchive, ({ key }) => artifacts.archive(key));

  server.handle(artifactRestore, ({ key }) => artifacts.restore(key));

  server.handle(artifactRemove, ({ key }) => artifacts.remove(key));

  server.handle(artifactsCheck, async () => ({ missing: await artifacts.checkMissing() }));

  server.handle(artifactsResolveOpenDirectory, async ({ directories }) => ({
    directory: await resolveExistingDirectory(directories),
  }));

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
