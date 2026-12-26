import assert from "node:assert/strict";
import {
  artifactCandidateForTarget,
  artifactKeyForTarget,
  artifactMenuAction,
  artifactOriginFromWorkspace,
  type ArtifactTarget,
  type ArtifactWorkspace,
} from "../shared/artifact-candidates";
import { validateArtifactCandidate } from "../shared/artifacts";
import type { ArtifactOrigin } from "../shared/contract";

const WORKSPACE: ArtifactWorkspace = {
  id: "ws_auth",
  title: "Auth refactor",
  name: "auth-refactor",
  projectId: "proj_mobile",
  projectDisplayName: "acme/mobile-app",
  branch: "rico/auth-refactor",
  directory: "/home/rsc/Dev/acme/mobile-app",
  projectRootPath: "/home/rsc/Dev/acme/mobile-app",
};

const ORIGIN: ArtifactOrigin = {
  workspaceId: "ws_auth",
  workspaceName: "Auth refactor",
  projectId: "proj_mobile",
  projectName: "acme/mobile-app",
  branch: "rico/auth-refactor",
  workspaceDirectory: "/home/rsc/Dev/acme/mobile-app",
  projectRootPath: "/home/rsc/Dev/acme/mobile-app",
};

function candidateFor(target: ArtifactTarget) {
  const candidate = artifactCandidateForTarget(target, ORIGIN);
  const validation = validateArtifactCandidate(candidate);
  assert.equal(validation.ok, true, validation.ok ? "" : validation.error);
  assert.equal(validation.key, artifactKeyForTarget(target));
  return candidate;
}

function main() {
  assert.deepEqual(artifactOriginFromWorkspace(WORKSPACE), ORIGIN);
  assert.equal(
    artifactOriginFromWorkspace({ ...WORKSPACE, title: null }).workspaceName,
    "auth-refactor",
  );
  assert.deepEqual(artifactOriginFromWorkspace(null), {
    workspaceId: null,
    workspaceName: null,
    projectId: null,
    projectName: null,
    branch: null,
    workspaceDirectory: null,
    projectRootPath: null,
  });

  assert.deepEqual(
    candidateFor({
      kind: "file",
      entry: { path: "/repo/plan.md", name: "plan.md", title: "Auth refactor plan" },
    }),
    {
      kind: "file",
      title: "Auth refactor plan",
      path: "/repo/plan.md",
      url: null,
      origin: ORIGIN,
    },
  );
  assert.equal(
    candidateFor({ kind: "file", entry: { path: "/repo/plan.md", name: "plan.md", title: null } })
      .title,
    "plan.md",
  );

  assert.deepEqual(
    candidateFor({ kind: "image", entry: { path: "/repo/shot.png", name: "shot.png" } }),
    { kind: "image", title: "shot.png", path: "/repo/shot.png", url: null, origin: ORIGIN },
  );

  assert.deepEqual(
    candidateFor({
      kind: "link",
      entry: { url: "https://example.com/docs", host: "example.com", title: null },
    }),
    {
      kind: "link",
      title: "example.com",
      path: null,
      url: "https://example.com/docs",
      origin: ORIGIN,
    },
  );
  assert.equal(
    candidateFor({
      kind: "link",
      entry: { url: "https://example.com/docs", host: "example.com", title: "Docs" },
    }).title,
    "Docs",
  );

  const prEntry = {
    url: "https://github.com/acme/mobile-app/pull/128",
    prefix: "#" as const,
    number: 128,
    projectPath: "acme/mobile-app",
    forgeLabel: "GitHub",
    title: null,
  };
  assert.equal(
    candidateFor({ kind: "pullRequest", entry: prEntry }).title,
    "acme/mobile-app #128",
  );
  assert.equal(
    candidateFor({ kind: "pullRequest", entry: { ...prEntry, title: "Align icons" } }).title,
    "Align icons",
  );
  assert.equal(
    candidateFor({
      kind: "pullRequest",
      entry: { ...prEntry, projectPath: null, forgeLabel: "", number: null },
    }).title,
    "https://github.com/acme/mobile-app/pull/128",
  );

  assert.equal(
    candidateFor({
      kind: "ticket",
      entry: {
        url: "https://linear.app/acme/issue/ENG-123",
        identifier: "ENG-123",
        title: null,
      },
    }).title,
    "ENG-123",
  );

  const fileTarget: ArtifactTarget = {
    kind: "file",
    entry: { path: "/repo/plan.md", name: "plan.md", title: null },
  };
  assert.equal(artifactKeyForTarget(fileTarget), "file:/repo/plan.md");
  assert.equal(
    artifactKeyForTarget({ kind: "image", entry: { path: "/repo/shot.png", name: "shot.png" } }),
    "image:/repo/shot.png",
  );
  assert.equal(
    artifactKeyForTarget({
      kind: "link",
      entry: { url: "https://example.com/", host: "example.com", title: null },
    }),
    "link:https://example.com/",
  );
  assert.equal(artifactKeyForTarget({ kind: "pullRequest", entry: prEntry }), `pr:${prEntry.url}`);
  assert.equal(
    artifactKeyForTarget({
      kind: "ticket",
      entry: {
        url: "https://linear.app/acme/issue/ENG-123",
        identifier: "ENG-123",
        title: null,
      },
    }),
    "ticket:https://linear.app/acme/issue/ENG-123",
  );

  const unsaved = artifactMenuAction(fileTarget, new Set());
  assert.deepEqual(unsaved, {
    kind: "save",
    label: "Bookmark artifact",
    icon: "Bookmark",
    key: "file:/repo/plan.md",
  });
  const saved = artifactMenuAction(fileTarget, new Set(["file:/repo/plan.md"]));
  assert.deepEqual(saved, {
    kind: "remove",
    label: "Remove bookmark",
    icon: "BookmarkMinus",
    key: "file:/repo/plan.md",
  });
}

main();
