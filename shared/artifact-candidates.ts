import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { artifactTitle, artifactKey } from "./artifacts";
import type {
  ArtifactCandidate,
  ArtifactOrigin,
  DocEntry,
  ImageEntry,
  LinkEntry,
  PullRequestEntry,
  TicketEntry,
} from "./contract";

export type ArtifactWorkspace = Pick<
  PluginWorkspaceSnapshot,
  "id" | "title" | "name" | "projectId" | "projectDisplayName" | "branch"
>;

export type ArtifactTarget =
  | { kind: "file"; entry: Pick<DocEntry, "path" | "name" | "title"> }
  | { kind: "image"; entry: Pick<ImageEntry, "path" | "name"> }
  | { kind: "link"; entry: Pick<LinkEntry, "url" | "host" | "title"> }
  | {
      kind: "pullRequest";
      entry: Pick<
        PullRequestEntry,
        "url" | "title" | "prefix" | "number" | "projectPath" | "forgeLabel"
      >;
    }
  | { kind: "ticket"; entry: Pick<TicketEntry, "url" | "title" | "identifier"> };

export type ArtifactMenuAction =
  | { kind: "save"; label: "Save to Artifacts"; icon: "PackagePlus"; key: string }
  | { kind: "remove"; label: "Remove from Artifacts"; icon: "PackageMinus"; key: string };

const NO_ORIGIN: ArtifactOrigin = {
  workspaceId: null,
  workspaceName: null,
  projectId: null,
  projectName: null,
  branch: null,
};

export function artifactOriginFromWorkspace(workspace: ArtifactWorkspace | null): ArtifactOrigin {
  if (!workspace) return NO_ORIGIN;
  return {
    workspaceId: workspace.id,
    workspaceName: workspace.title ?? workspace.name,
    projectId: workspace.projectId,
    projectName: workspace.projectDisplayName,
    branch: workspace.branch,
  };
}

function pullRequestReference(
  entry: Pick<PullRequestEntry, "url" | "prefix" | "number" | "projectPath" | "forgeLabel">,
) {
  const number = entry.number === null ? "" : `${entry.prefix}${entry.number}`;
  const repo = entry.projectPath ?? entry.forgeLabel;
  return `${repo}${number ? ` ${number}` : ""}`.trim() || entry.url;
}

export function artifactKeyForTarget(target: ArtifactTarget) {
  if (target.kind === "file") {
    return artifactKey({ kind: "file", path: target.entry.path, url: null });
  }
  if (target.kind === "image") {
    return artifactKey({ kind: "image", path: target.entry.path, url: null });
  }
  if (target.kind === "link") {
    return artifactKey({ kind: "link", path: null, url: target.entry.url });
  }
  if (target.kind === "pullRequest") {
    return artifactKey({ kind: "pullRequest", path: null, url: target.entry.url });
  }
  return artifactKey({ kind: "ticket", path: null, url: target.entry.url });
}

export function artifactCandidateForTarget(
  target: ArtifactTarget,
  origin: ArtifactOrigin,
): ArtifactCandidate {
  if (target.kind === "file") {
    return {
      kind: "file",
      title: artifactTitle(target.entry.title, target.entry.name),
      path: target.entry.path,
      url: null,
      origin,
    };
  }
  if (target.kind === "image") {
    return {
      kind: "image",
      title: artifactTitle(target.entry.name, target.entry.name),
      path: target.entry.path,
      url: null,
      origin,
    };
  }
  if (target.kind === "link") {
    return {
      kind: "link",
      title: artifactTitle(target.entry.title, target.entry.host),
      path: null,
      url: target.entry.url,
      origin,
    };
  }
  if (target.kind === "pullRequest") {
    return {
      kind: "pullRequest",
      title: artifactTitle(target.entry.title, pullRequestReference(target.entry)),
      path: null,
      url: target.entry.url,
      origin,
    };
  }
  return {
    kind: "ticket",
    title: artifactTitle(target.entry.title, target.entry.identifier),
    path: null,
    url: target.entry.url,
    origin,
  };
}

export function artifactMenuAction(
  target: ArtifactTarget,
  savedKeys: ReadonlySet<string>,
): ArtifactMenuAction {
  const key = artifactKeyForTarget(target);
  if (savedKeys.has(key)) {
    return { kind: "remove", label: "Remove from Artifacts", icon: "PackageMinus", key };
  }
  return { kind: "save", label: "Save to Artifacts", icon: "PackagePlus", key };
}
