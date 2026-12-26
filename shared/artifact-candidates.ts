import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { artifactTitle, artifactKey } from "./artifacts";
import { pullRequestReference } from "./pull-requests";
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
  | "id"
  | "title"
  | "name"
  | "projectId"
  | "projectDisplayName"
  | "branch"
  | "directory"
  | "projectRootPath"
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

export const ARTIFACT_BOOKMARK_COLOR = "#4C8DFF";

export type ArtifactMenuAction =
  | { kind: "save"; label: "Bookmark artifact"; icon: "Bookmark"; key: string }
  | { kind: "remove"; label: "Remove bookmark"; icon: "BookmarkMinus"; key: string };

const NO_ORIGIN: ArtifactOrigin = {
  workspaceId: null,
  workspaceName: null,
  projectId: null,
  projectName: null,
  branch: null,
  workspaceDirectory: null,
  projectRootPath: null,
};

export function artifactOriginFromWorkspace(workspace: ArtifactWorkspace | null): ArtifactOrigin {
  if (!workspace) return NO_ORIGIN;
  return {
    workspaceId: workspace.id,
    workspaceName: workspace.title ?? workspace.name,
    projectId: workspace.projectId,
    projectName: workspace.projectDisplayName,
    branch: workspace.branch,
    workspaceDirectory: workspace.directory ?? null,
    projectRootPath: workspace.projectRootPath ?? null,
  };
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
    return { kind: "remove", label: "Remove bookmark", icon: "BookmarkMinus", key };
  }
  return { kind: "save", label: "Bookmark artifact", icon: "Bookmark", key };
}
