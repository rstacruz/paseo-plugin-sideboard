import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import contribute from "../index.server";
import {
  artifactArchive,
  artifactRemove,
  artifactRestore,
  artifactSave,
  artifactsCheck,
  artifactsResolveOpenDirectory,
} from "../shared/contract";
import {
  ARTIFACT_LINKS_GROUP,
  ARTIFACT_NO_FOLDER_GROUP,
  ARTIFACT_NO_WORKSPACE_GROUP,
  ARTIFACT_WORKSPACE_METADATA,
  artifactDateGroup,
  artifactFolderGroup,
  artifactGroupLabel,
  artifactKey,
  artifactLocation,
  artifactOpenDirectories,
  artifactOpenDirectory,
  artifactSourceLabel,
  artifactTitle,
  artifactWorkspaceGroup,
  groupArtifacts,
  selectReusableWorkspace,
  validateArtifactCandidate,
} from "../shared/artifacts";
import {
  artifactCandidateSchema,
  artifactEntrySchema,
  artifactOriginSchema,
  sideboardPrefsSchema,
  type ArtifactCandidate,
  type ArtifactEntry,
  type ArtifactOrigin,
} from "../shared/contract";
import { checkMissing, resolveExistingDirectory } from "../server/artifacts-content";
import { ArtifactsStore } from "../server/artifacts-store";
import { collapseHomePath } from "../server/paths";

const T1 = "2026-12-26T10:15:00.000Z";
const T2 = "2026-12-27T09:30:00.000Z";

function localIso(year: number, monthIndex: number, day: number, hour = 12) {
  return new Date(year, monthIndex, day, hour).toISOString();
}

const ORIGIN: ArtifactOrigin = {
  workspaceId: "ws_auth",
  workspaceName: "Auth refactor",
  projectId: "proj_mobile",
  projectName: "acme/mobile-app",
  branch: "rico/auth-refactor",
  workspaceDirectory: null,
  projectRootPath: null,
};

const OTHER_ORIGIN: ArtifactOrigin = {
  workspaceId: "ws_billing",
  workspaceName: "Billing",
  projectId: "proj_api",
  projectName: "acme/api",
  branch: "rico/billing-fix",
  workspaceDirectory: null,
  projectRootPath: null,
};

const NO_WORKSPACE_ORIGIN: ArtifactOrigin = {
  workspaceId: null,
  workspaceName: null,
  projectId: null,
  projectName: null,
  branch: null,
  workspaceDirectory: null,
  projectRootPath: null,
};

function makeCandidate(overrides: Partial<ArtifactCandidate> = {}) {
  const kind = overrides.kind ?? "file";
  const fileKind = kind === "file" || kind === "image";
  const candidate: ArtifactCandidate = {
    kind,
    title: "Auth refactor plan",
    path: fileKind ? "/tmp/example.md" : null,
    url: fileKind ? null : "https://example.com/item",
    origin: ORIGIN,
    ...overrides,
  };
  return candidate;
}

function makeEntry(
  overrides: Partial<ArtifactEntry> & Pick<ArtifactEntry, "key" | "kind" | "title">,
) {
  const fileKind = overrides.kind === "file" || overrides.kind === "image";
  const entry: ArtifactEntry = {
    path: fileKind ? "/tmp/example.md" : null,
    url: fileKind ? null : "https://example.com/item",
    folder: fileKind ? "~/tmp" : null,
    origin: ORIGIN,
    addedAt: T1,
    archivedAt: null,
    ...overrides,
  };
  return entry;
}

async function main() {
  {
    assert.equal(
      artifactKey({ kind: "file", path: "/tmp/a.md", url: null }),
      "file:/tmp/a.md",
    );
    assert.equal(
      artifactKey({ kind: "image", path: "/tmp/a.png", url: null }),
      "image:/tmp/a.png",
    );
    assert.equal(
      artifactKey({
        kind: "pullRequest",
        path: null,
        url: "https://github.com/acme/mobile-app/pull/128",
      }),
      "pr:https://github.com/acme/mobile-app/pull/128",
    );
    assert.equal(
      artifactKey({
        kind: "ticket",
        path: null,
        url: "https://linear.app/acme/issue/ENG-123",
      }),
      "ticket:https://linear.app/acme/issue/ENG-123",
    );
    assert.equal(
      artifactKey({ kind: "link", path: null, url: "https://example.com/" }),
      "link:https://example.com/",
    );
    assert.throws(() => artifactKey({ kind: "file", path: null, url: null }));
    assert.equal(
      artifactLocation({ kind: "image", path: "/tmp/a.png", url: null }),
      "/tmp/a.png",
    );
    assert.equal(
      artifactLocation({ kind: "link", path: null, url: "https://example.com/" }),
      "https://example.com/",
    );
    assert.equal(artifactTitle(null, "auth-plan.md"), "auth-plan.md");
    assert.equal(artifactTitle("  Auth plan  ", "auth-plan.md"), "Auth plan");
    assert.equal(artifactTitle("   ", "auth-plan.md"), "auth-plan.md");
    assert.equal(
      artifactSourceLabel({ kind: "file", path: "/tmp/notes.md", url: null }),
      "Markdown",
    );
    assert.equal(
      artifactSourceLabel({ kind: "file", path: "/tmp/page.html", url: null }),
      "HTML",
    );
    assert.equal(
      artifactSourceLabel({ kind: "image", path: "/tmp/shot.png", url: null }),
      "PNG",
    );
    assert.equal(
      artifactSourceLabel({ kind: "file", path: "/tmp/archive.unknown", url: null }),
      "UNKNOWN",
    );
    assert.equal(
      artifactSourceLabel({
        kind: "pullRequest",
        path: null,
        url: "https://github.com/acme/mobile-app/pull/128",
      }),
      "GitHub",
    );
    assert.equal(
      artifactSourceLabel({
        kind: "ticket",
        path: null,
        url: "https://linear.app/acme/issue/ENG-123",
      }),
      "Linear",
    );
    assert.equal(
      artifactSourceLabel({
        kind: "link",
        path: null,
        url: "https://www.webaim.org/resources/contrastchecker/",
      }),
      "webaim.org",
    );
    assert.equal(
      artifactSourceLabel({ kind: "link", path: null, url: "not a url" }),
      "Link",
    );
  }

  {
    const valid: Array<[ArtifactCandidate, string]> = [
      [
        makeCandidate({ kind: "file", title: "Auth plan", path: "/tmp/auth.md" }),
        "file:/tmp/auth.md",
      ],
      [
        makeCandidate({ kind: "image", title: "Shot", path: "/tmp/shot.png" }),
        "image:/tmp/shot.png",
      ],
      [
        makeCandidate({
          kind: "pullRequest",
          title: "PR",
          url: "https://github.com/acme/mobile-app/pull/128",
        }),
        "pr:https://github.com/acme/mobile-app/pull/128",
      ],
      [
        makeCandidate({
          kind: "ticket",
          title: "Ticket",
          url: "https://linear.app/acme/issue/ENG-1",
        }),
        "ticket:https://linear.app/acme/issue/ENG-1",
      ],
      [
        makeCandidate({ kind: "link", title: "Docs", url: "https://example.com/docs" }),
        "link:https://example.com/docs",
      ],
    ];
    for (const [candidate, key] of valid) {
      assert.deepEqual(validateArtifactCandidate(candidate), { ok: true, key });
    }

    const invalid: Array<[ArtifactCandidate, string]> = [
      [makeCandidate({ title: "   " }), "Artifact title is required"],
      [makeCandidate({ kind: "file", path: "docs/auth.md" }), "file artifact path must be absolute"],
      [makeCandidate({ kind: "image", path: null }), "image artifacts require a path"],
      [
        makeCandidate({ kind: "file", path: "/tmp/a.md", url: "https://example.com" }),
        "file artifacts must not include a url",
      ],
      [makeCandidate({ kind: "link", url: null }), "link artifacts require a url"],
      [
        makeCandidate({ kind: "link", url: "ftp://example.com/file" }),
        "link artifact url must use http or https",
      ],
      [
        makeCandidate({ kind: "pullRequest", url: "https://example.com/pr/1", path: "/tmp/a.md" }),
        "pullRequest artifacts must not include a path",
      ],
    ];
    for (const [candidate, error] of invalid) {
      assert.deepEqual(validateArtifactCandidate(candidate), { ok: false, error });
    }
    assert.equal(artifactCandidateSchema.safeParse(makeCandidate({ title: "   " })).success, false);
    assert.equal(
      artifactCandidateSchema.parse(makeCandidate({ title: "  Trimmed  " })).title,
      "Trimmed",
    );
  }

  {
    const legacyOrigin = artifactOriginSchema.parse({
      workspaceId: "ws_legacy",
      workspaceName: "Legacy",
      projectId: null,
      projectName: null,
      branch: null,
    });
    assert.deepEqual(legacyOrigin, {
      workspaceId: "ws_legacy",
      workspaceName: "Legacy",
      projectId: null,
      projectName: null,
      branch: null,
      workspaceDirectory: null,
      projectRootPath: null,
    });
    const legacyEntry = artifactEntrySchema.parse({
      key: "file:/tmp/legacy.md",
      kind: "file",
      title: "Legacy",
      path: "/tmp/legacy.md",
      url: null,
      folder: "~/tmp",
      origin: {
        workspaceId: "ws_legacy",
        workspaceName: "Legacy",
        projectId: null,
        projectName: null,
        branch: null,
      },
      addedAt: T1,
    });
    assert.equal(legacyEntry.origin.workspaceDirectory, null);
    assert.equal(legacyEntry.origin.projectRootPath, null);
    assert.equal(legacyEntry.archivedAt, null);
  }

  {
    const fileEntry = makeEntry({
      key: "file:/home/rsc/Dev/acme/mobile-app/docs/auth/auth-plan.md",
      kind: "file",
      title: "Auth plan",
      path: "/home/rsc/Dev/acme/mobile-app/docs/auth/auth-plan.md",
    });

    assert.equal(
      artifactOpenDirectory({
        ...fileEntry,
        origin: {
          ...ORIGIN,
          workspaceDirectory: "/home/rsc/Dev/acme/mobile-app",
          projectRootPath: "/home/rsc/Dev/acme/mobile-app/docs",
        },
      }),
      "/home/rsc/Dev/acme/mobile-app",
    );
    assert.equal(
      artifactOpenDirectory({
        ...fileEntry,
        origin: {
          ...ORIGIN,
          projectRootPath: "/home/rsc/Dev/acme/mobile-app/docs",
        },
      }),
      "/home/rsc/Dev/acme/mobile-app/docs",
    );
    assert.equal(
      artifactOpenDirectory({
        ...fileEntry,
        origin: {
          ...ORIGIN,
          workspaceDirectory: "  ",
          projectRootPath: "/home/rsc/Dev/acme/mobile-app",
        },
      }),
      "/home/rsc/Dev/acme/mobile-app",
    );
    assert.equal(
      artifactOpenDirectory({
        ...fileEntry,
        origin: { ...ORIGIN, workspaceDirectory: "  /home/rsc/Dev/acme  " },
      }),
      "/home/rsc/Dev/acme",
    );
    assert.equal(artifactOpenDirectory(fileEntry), "/home/rsc/Dev/acme/mobile-app/docs/auth");
    const worktreeEntry = {
      ...fileEntry,
      origin: {
        ...ORIGIN,
        workspaceDirectory: "/home/rsc/.paseo/worktrees/abc/branch",
        projectRootPath: "/home/rsc/Dev/acme/mobile-app",
      },
    };
    assert.deepEqual(artifactOpenDirectories(worktreeEntry), [
      "/home/rsc/.paseo/worktrees/abc/branch",
      "/home/rsc/Dev/acme/mobile-app",
      "/home/rsc/Dev/acme/mobile-app/docs/auth",
    ]);
    assert.deepEqual(
      artifactOpenDirectories(worktreeEntry, [
        "/home/rsc/Dev/acme/mobile-app",
        "/home/rsc/Dev/acme/other",
        "  ",
      ]),
      [
        "/home/rsc/.paseo/worktrees/abc/branch",
        "/home/rsc/Dev/acme/mobile-app",
        "/home/rsc/Dev/acme/other",
        "/home/rsc/Dev/acme/mobile-app/docs/auth",
      ],
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({
          key: "image:/home/rsc/shot.png",
          kind: "image",
          title: "shot.png",
          path: "/home/rsc/shot.png",
        }),
      ),
      "/home/rsc",
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({
          key: "file:/auth-plan.md",
          kind: "file",
          title: "Root file",
          path: "/auth-plan.md",
        }),
      ),
      "/",
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({ key: "file:/", kind: "file", title: "Root", path: "/" }),
      ),
      "/",
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({
          key: "file:C:\\dev\\app\\doc.md",
          kind: "file",
          title: "Windows",
          path: "C:\\dev\\app\\doc.md",
        }),
      ),
      "C:\\dev\\app",
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({
          key: "file:C:\\dev\\app",
          kind: "file",
          title: "Windows dir",
          path: "C:\\dev\\app",
        }),
      ),
      "C:\\dev",
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({
          key: "file:C:/dev/doc.md",
          kind: "file",
          title: "Windows slash",
          path: "C:/dev/doc.md",
        }),
      ),
      "C:/dev",
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({
          key: "file:C:\\doc.md",
          kind: "file",
          title: "Windows root file",
          path: "C:\\doc.md",
        }),
      ),
      "C:\\",
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({ key: "file:C:\\", kind: "file", title: "Windows root", path: "C:\\" }),
      ),
      "C:\\",
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({
          key: "file:relative.md",
          kind: "file",
          title: "Relative",
          path: "relative.md",
        }),
      ),
      null,
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({ key: "file:", kind: "file", title: "No path", path: null }),
      ),
      null,
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({
          key: "link:https://example.com",
          kind: "link",
          title: "Link",
          path: null,
          url: "https://example.com",
          folder: null,
        }),
      ),
      null,
    );
    assert.equal(
      artifactOpenDirectory(
        makeEntry({
          key: "link:https://example.com",
          kind: "link",
          title: "Link",
          path: null,
          url: "https://example.com",
          folder: null,
          origin: { ...NO_WORKSPACE_ORIGIN, workspaceDirectory: "/home/rsc/Dev/acme" },
        }),
      ),
      "/home/rsc/Dev/acme",
    );
  }

  {
    assert.equal(
      selectReusableWorkspace(
        [
          {
            id: "ws_artifact",
            workspaceDirectory: "/tmp/work",
            background: true,
            metadata: ARTIFACT_WORKSPACE_METADATA,
          },
          {
            id: "ws_visible",
            workspaceDirectory: "/tmp/work/",
            background: false,
            metadata: null,
          },
        ],
        "/tmp/work",
      )?.id,
      "ws_visible",
    );
    assert.equal(
      selectReusableWorkspace(
        [
          {
            id: "ws_other_background",
            workspaceDirectory: "/tmp/work",
            background: true,
            metadata: { "other-plugin": true },
          },
          {
            id: "ws_artifact",
            workspaceDirectory: "/tmp/work",
            background: true,
            metadata: ARTIFACT_WORKSPACE_METADATA,
          },
        ],
        "/tmp/work",
      )?.id,
      "ws_artifact",
    );
    assert.equal(
      selectReusableWorkspace(
        [
          { id: "ws_descendant", workspaceDirectory: "/tmp/work/docs", background: false },
          {
            id: "ws_unmarked",
            workspaceDirectory: "/tmp/work",
            background: true,
            metadata: { "paseo-sideboard": { artifactWorkspace: false } },
          },
        ],
        "/tmp/work",
      ),
      null,
    );
    assert.equal(
      selectReusableWorkspace(
        [{ id: "ws_windows", workspaceDirectory: "C:\\Users\\Rico\\Work\\", background: false }],
        "c:/users/rico/work",
      )?.id,
      "ws_windows",
    );
  }

  {
    const defaults = sideboardPrefsSchema.parse({});
    assert.equal(defaults.artifactsGroup, "folder");
    assert.equal(defaults.artifactsSort, "newest");
    assert.equal(defaults.imagesView, "grid");
    const custom = sideboardPrefsSchema.parse({
      artifactsGroup: "folder",
      artifactsSort: "title",
    });
    assert.equal(custom.artifactsGroup, "folder");
    assert.equal(custom.artifactsSort, "title");
    assert.equal(sideboardPrefsSchema.safeParse({ artifactsGroup: "kind" }).success, false);
    assert.equal(sideboardPrefsSchema.safeParse({ artifactsSort: "manual" }).success, false);
  }

  {
    const file = makeEntry({
      key: "file:/home/rsc/Dev/acme/mobile-app/docs/auth/auth-plan.md",
      kind: "file",
      title: "Auth refactor plan",
      path: "/home/rsc/Dev/acme/mobile-app/docs/auth/auth-plan.md",
      folder: "~/Dev/acme/mobile-app/docs/auth",
      addedAt: localIso(2026, 11, 26, 10),
    });
    const image = makeEntry({
      key: "image:/home/rsc/Dev/acme/mobile-app/docs/auth/screens/login-states.png",
      kind: "image",
      title: "login-states.png",
      path: "/home/rsc/Dev/acme/mobile-app/docs/auth/screens/login-states.png",
      folder: "~/Dev/acme/mobile-app/docs/auth/screens",
      addedAt: localIso(2026, 10, 20, 9),
    });
    const pr = makeEntry({
      key: "pr:https://github.com/acme/mobile-app/pull/128",
      kind: "pullRequest",
      title: "fix: align sidebar icons and spacing",
      path: null,
      url: "https://github.com/acme/mobile-app/pull/128",
      folder: null,
      addedAt: localIso(2026, 11, 25, 15),
    });
    const link = makeEntry({
      key: "link:https://example.com/design",
      kind: "link",
      title: "Design notes",
      path: null,
      url: "https://example.com/design",
      folder: null,
      origin: NO_WORKSPACE_ORIGIN,
      addedAt: localIso(2026, 11, 1, 8),
    });
    const ticket = makeEntry({
      key: "ticket:https://linear.app/acme/issue/ENG-123",
      kind: "ticket",
      title: "ENG-123 login issue",
      path: null,
      url: "https://linear.app/acme/issue/ENG-123",
      folder: null,
      origin: OTHER_ORIGIN,
      addedAt: localIso(2026, 10, 5, 12),
    });
    const entries = [file, image, pr, link, ticket];

    assert.equal(artifactDateGroup(localIso(2026, 11, 26, 10)), "December 2026");
    assert.equal(artifactDateGroup("not-a-date"), "Unknown date");

    const dateNewest = groupArtifacts(entries, { group: "date", sort: "newest" });
    assert.deepEqual(
      dateNewest.map((section) => section.label),
      ["December 2026", "November 2026"],
    );
    assert.deepEqual(
      dateNewest[0].entries.map((entry) => entry.key),
      [file.key, pr.key, link.key],
    );
    assert.deepEqual(
      dateNewest[1].entries.map((entry) => entry.key),
      [image.key, ticket.key],
    );

    const dateOldest = groupArtifacts(entries, { group: "date", sort: "oldest" });
    assert.deepEqual(
      dateOldest.map((section) => section.label),
      ["November 2026", "December 2026"],
    );
    assert.deepEqual(
      dateOldest[0].entries.map((entry) => entry.key),
      [ticket.key, image.key],
    );
    assert.deepEqual(
      dateOldest[1].entries.map((entry) => entry.key),
      [link.key, pr.key, file.key],
    );

    const dateTitle = groupArtifacts(entries, { group: "date", sort: "title" });
    assert.deepEqual(
      dateTitle.map((section) => section.label),
      ["December 2026", "November 2026"],
    );
    assert.deepEqual(
      dateTitle[0].entries.map((entry) => entry.title),
      ["Auth refactor plan", "Design notes", "fix: align sidebar icons and spacing"],
    );
    assert.deepEqual(
      dateTitle[1].entries.map((entry) => entry.title),
      ["ENG-123 login issue", "login-states.png"],
    );

    assert.equal(artifactFolderGroup({ kind: "file", folder: "~/docs" }), "~/docs");
    assert.equal(
      artifactFolderGroup({ kind: "file", folder: null }),
      ARTIFACT_NO_FOLDER_GROUP,
    );
    assert.equal(
      artifactFolderGroup({ kind: "link", folder: "ignored" }),
      ARTIFACT_LINKS_GROUP,
    );
    assert.equal(
      artifactWorkspaceGroup(ORIGIN),
      "Auth refactor · acme/mobile-app",
    );
    assert.equal(artifactWorkspaceGroup(NO_WORKSPACE_ORIGIN), ARTIFACT_NO_WORKSPACE_GROUP);

    const folderNewest = groupArtifacts(entries, { group: "folder", sort: "newest" });
    assert.deepEqual(
      folderNewest.map((section) => section.label),
      [
        "~/Dev/acme/mobile-app/docs/auth",
        ARTIFACT_LINKS_GROUP,
        "~/Dev/acme/mobile-app/docs/auth/screens",
      ],
    );
    assert.deepEqual(folderNewest[0].folder, {
      name: "auth",
      parent: "~/Dev/acme/mobile-app/docs",
    });
    assert.equal(folderNewest[1].folder, undefined);
    assert.deepEqual(
      folderNewest[1].entries.map((entry) => entry.key),
      [pr.key, link.key, ticket.key],
    );

    const workspaceNewest = groupArtifacts(entries, { group: "workspace", sort: "newest" });
    assert.deepEqual(
      workspaceNewest.map((section) => section.label),
      ["Auth refactor · acme/mobile-app", ARTIFACT_NO_WORKSPACE_GROUP, "Billing · acme/api"],
    );
    assert.deepEqual(
      workspaceNewest[0].entries.map((entry) => entry.key),
      [file.key, pr.key, image.key],
    );
    assert.equal(workspaceNewest[0].project, "acme/mobile-app");
    assert.equal(workspaceNewest[1].project, undefined);

    const workspaceTitle = groupArtifacts(entries, { group: "workspace", sort: "title" });
    assert.deepEqual(
      workspaceTitle.map((section) => section.label),
      ["Auth refactor · acme/mobile-app", "Billing · acme/api", ARTIFACT_NO_WORKSPACE_GROUP],
    );
    assert.equal(artifactGroupLabel(file, "folder"), "~/Dev/acme/mobile-app/docs/auth");

    const searchCases: Array<[string, string, string[]]> = [
      ["LOGIN", "November 2026", [image.key, ticket.key]],
      ["github.com/acme/mobile-app/pull/128", "December 2026", [pr.key]],
      ["screens", "November 2026", [image.key]],
      ["Billing", "November 2026", [ticket.key]],
      ["acme/api", "November 2026", [ticket.key]],
      ["billing-fix", "November 2026", [ticket.key]],
    ];
    for (const [query, label, keys] of searchCases) {
      const matches = groupArtifacts(entries, { group: "date", sort: "newest", query });
      assert.equal(matches.length, 1, `query ${query} keeps one group`);
      assert.equal(matches[0].label, label);
      assert.deepEqual(
        matches[0].entries.map((entry) => entry.key),
        keys,
      );
    }
    const billingMatch = groupArtifacts(entries, {
      group: "workspace",
      sort: "newest",
      query: "Billing",
    });
    assert.deepEqual(
      billingMatch.map((section) => section.label),
      ["Billing · acme/api"],
    );
    assert.deepEqual(
      groupArtifacts(entries, { group: "date", sort: "newest", query: "no-such-thing" }),
      [],
    );
    assert.equal(
      groupArtifacts(entries, { group: "date", sort: "newest", query: "   " }).length,
      2,
    );
    const archivedEntry = makeEntry({
      key: "file:/tmp/archived.md",
      kind: "file",
      title: "Archived",
      path: "/tmp/archived.md",
      archivedAt: T1,
    });
    assert.deepEqual(
      groupArtifacts([...entries, archivedEntry], { group: "folder", sort: "newest" })
        .flatMap((section) => section.entries.map((entry) => entry.key))
        .sort(),
      entries.map((entry) => entry.key).sort(),
    );
    const withArchived = groupArtifacts(
      [...entries, archivedEntry],
      { group: "folder", sort: "newest", showArchived: true },
    );
    assert.equal(
      withArchived.some((section) =>
        section.entries.some((entry) => entry.key === "file:/tmp/archived.md"),
      ),
      true,
    );
  }

  const dir = await mkdtemp(path.join(tmpdir(), "sideboard-artifacts-"));
  const originalError = console.error;
  const originalPaseoHome = process.env.PASEO_HOME;
  try {
    {
      console.error = () => {};
      const filePath = path.join(dir, "catalog", "artifacts.json");
      const docsDir = path.join(dir, "docs");
      await mkdir(docsDir, { recursive: true });
      const file = path.join(docsDir, "auth-plan.md");
      await writeFile(file, "auth content");

      const store = new ArtifactsStore({ filePath, now: () => new Date(T1) });
      assert.deepEqual(store.snapshot(), []);
      const storeEvents: ArtifactEntry[][] = [];
      const offStore = store.subscribe((entries) => storeEvents.push(entries));
      const fileCandidate = makeCandidate({
        kind: "file",
        title: "Auth refactor plan",
        path: file,
      });
      assert.deepEqual(await store.save(fileCandidate), {
        ok: true,
        key: `file:${file}`,
        alreadySaved: false,
      });
      assert.equal(storeEvents.length, 1);
      const snapshot = store.snapshot();
      assert.equal(snapshot.length, 1);
      assert.equal(snapshot[0].key, `file:${file}`);
      assert.equal(snapshot[0].title, "Auth refactor plan");
      assert.equal(snapshot[0].path, file);
      assert.equal(snapshot[0].url, null);
      assert.equal(snapshot[0].folder, collapseHomePath(path.dirname(file)));
      assert.equal(snapshot[0].addedAt, T1);
      assert.deepEqual(snapshot[0].origin, ORIGIN);
      offStore();
      const persisted = JSON.parse(await readFile(filePath, "utf8"));
      assert.equal(persisted.version, 1);
      assert.equal(persisted.entries[0].key, `file:${file}`);

      const reloaded = new ArtifactsStore({ filePath, now: () => new Date(T2) });
      assert.deepEqual(reloaded.snapshot(), snapshot);

      const reloadEvents: ArtifactEntry[][] = [];
      const offReload = reloaded.subscribe((entries) => reloadEvents.push(entries));
      const updatedOrigin: ArtifactOrigin = {
        ...ORIGIN,
        branch: "rico/other-branch",
        workspaceDirectory: "/home/rsc/Dev/acme/mobile-app",
        projectRootPath: "/home/rsc/Dev/acme/mobile-app",
      };
      assert.deepEqual(
        await reloaded.save(
          makeCandidate({
            kind: "file",
            title: "Auth plan v2",
            path: file,
            origin: updatedOrigin,
          }),
        ),
        { ok: true, key: `file:${file}`, alreadySaved: true },
      );
      assert.equal(reloaded.snapshot().length, 1);
      assert.equal(reloaded.snapshot()[0].addedAt, T1);
      assert.equal(reloaded.snapshot()[0].title, "Auth plan v2");
      assert.deepEqual(reloaded.snapshot()[0].origin, updatedOrigin);
      assert.equal(reloadEvents.length, 1);

      const prUrl = "https://github.com/acme/mobile-app/pull/128";
      const linkUrl = "https://example.com/design";
      const concurrent = await Promise.all([
        reloaded.save(
          makeCandidate({ kind: "pullRequest", title: "PR 128", url: prUrl }),
          new Date(T2),
        ),
        reloaded.save(makeCandidate({ kind: "link", title: "Design notes", url: linkUrl }), T2),
      ]);
      assert.ok(concurrent.every((result) => result.ok && !result.alreadySaved));
      const afterConcurrent = new ArtifactsStore({ filePath }).snapshot();
      assert.deepEqual(
        afterConcurrent.map((entry) => entry.key),
        [`file:${file}`, `pr:${prUrl}`, `link:${linkUrl}`],
      );
      assert.equal(
        afterConcurrent[0].origin.workspaceDirectory,
        "/home/rsc/Dev/acme/mobile-app",
      );
      assert.equal(
        afterConcurrent[0].origin.projectRootPath,
        "/home/rsc/Dev/acme/mobile-app",
      );
      const prEntry = afterConcurrent.find((entry) => entry.kind === "pullRequest");
      assert.ok(prEntry);
      assert.equal(prEntry.folder, null);
      assert.equal(prEntry.url, prUrl);
      assert.equal(prEntry.path, null);
      assert.equal(prEntry.addedAt, T2);
      assert.equal(reloadEvents.length, 3);

      const countBeforeRemove = reloaded.snapshot().length;
      assert.deepEqual(await reloaded.remove(`link:${linkUrl}`), { ok: true });
      assert.equal(reloaded.snapshot().length, countBeforeRemove - 1);
      assert.equal(
        reloaded.snapshot().some((entry) => entry.key === `link:${linkUrl}`),
        false,
      );
      assert.deepEqual(await reloaded.remove("file:/not/there"), { ok: true });
      assert.equal(reloadEvents.length, 4);
      assert.equal(new ArtifactsStore({ filePath }).snapshot().length, countBeforeRemove - 1);
      offReload();

      const countBeforeInvalid = reloaded.snapshot().length;
      const invalid: ArtifactCandidate[] = [
        makeCandidate({ kind: "file", title: "   ", path: file }),
        makeCandidate({ kind: "file", title: "Relative", path: "docs/auth-plan.md" }),
      ];
      for (const candidate of invalid) {
        assert.deepEqual(await reloaded.save(candidate), {
          ok: false,
          key: null,
          alreadySaved: false,
        });
      }
      assert.equal(reloaded.snapshot().length, countBeforeInvalid);
      assert.equal(new ArtifactsStore({ filePath }).snapshot().length, countBeforeInvalid);

      assert.deepEqual(await reloaded.checkMissing(), []);
      await rm(file);
      assert.deepEqual(await reloaded.checkMissing(), [`file:${file}`]);
      await reloaded.flush();
    }

    {
      const corruptPath = path.join(dir, "corrupt", "artifacts.json");
      await mkdir(path.dirname(corruptPath), { recursive: true });
      const corruptContent = "{ not json";
      await writeFile(corruptPath, corruptContent);
      const corruptStore = new ArtifactsStore({
        filePath: corruptPath,
        now: () => new Date("2026-12-27T01:02:03.004Z"),
      });
      assert.deepEqual(corruptStore.snapshot(), []);
      const backup = path.join(
        path.dirname(corruptPath),
        "artifacts.corrupt-2026-12-27T01-02-03-004Z.json",
      );
      assert.equal(existsSync(backup), true);
      assert.equal(await readFile(backup, "utf8"), corruptContent);
      assert.equal(existsSync(corruptPath), false);

      const schemaPath = path.join(dir, "bad-schema", "artifacts.json");
      await mkdir(path.dirname(schemaPath), { recursive: true });
      await writeFile(schemaPath, JSON.stringify({ version: 2, entries: [] }));
      assert.deepEqual(new ArtifactsStore({ filePath: schemaPath }).snapshot(), []);
      assert.equal(
        (await readdir(path.dirname(schemaPath))).some((name) =>
          name.startsWith("artifacts.corrupt-"),
        ),
        true,
      );

      const recoveredFile = path.join(dir, "docs", "recovered.md");
      await writeFile(recoveredFile, "hello");
      assert.equal(
        (
          await corruptStore.save(
            makeCandidate({ kind: "file", title: "Recovered", path: recoveredFile }),
          )
        ).ok,
        true,
      );
      const recovered = JSON.parse(await readFile(corruptPath, "utf8"));
      assert.equal(recovered.entries.length, 1);
      assert.equal(await readFile(backup, "utf8"), corruptContent);
    }

    {
      const legacyPath = path.join(dir, "legacy", "artifacts.json");
      await mkdir(path.dirname(legacyPath), { recursive: true });
      await writeFile(
        legacyPath,
        JSON.stringify({
          version: 1,
          entries: [
            {
              key: "file:/tmp/legacy.md",
              kind: "file",
              title: "Legacy",
              path: "/tmp/legacy.md",
              url: null,
              folder: "~/tmp",
              origin: {
                workspaceId: "ws_legacy",
                workspaceName: "Legacy",
                projectId: null,
                projectName: null,
                branch: null,
              },
              addedAt: T1,
            },
          ],
        }),
      );
      const legacyStore = new ArtifactsStore({ filePath: legacyPath });
      assert.deepEqual(legacyStore.snapshot()[0]?.origin, {
        workspaceId: "ws_legacy",
        workspaceName: "Legacy",
        projectId: null,
        projectName: null,
        branch: null,
        workspaceDirectory: null,
        projectRootPath: null,
      });
      assert.equal(legacyStore.snapshot()[0]?.archivedAt, null);
    }

    {
      const archivePath = path.join(dir, "archive", "artifacts.json");
      const archivedFile = path.join(dir, "archived.md");
      await writeFile(archivedFile, "archive content");
      const key = `file:${archivedFile}`;
      const store = new ArtifactsStore({ filePath: archivePath, now: () => new Date(T1) });
      const events: ArtifactEntry[][] = [];
      const offArchive = store.subscribe((entries) => events.push(entries));
      await store.save(makeCandidate({ kind: "file", title: "Archived", path: archivedFile }));
      assert.equal(store.snapshot()[0].archivedAt, null);
      events.length = 0;

      assert.deepEqual(await store.archive("file:/missing"), { ok: true });
      assert.deepEqual(await store.restore("file:/missing"), { ok: true });
      assert.equal(events.length, 0);

      assert.deepEqual(await store.archive(key), { ok: true });
      assert.equal(store.snapshot()[0].archivedAt, T1);
      assert.equal(events.length, 1);
      assert.equal(
        JSON.parse(await readFile(archivePath, "utf8")).entries[0].archivedAt,
        T1,
      );
      assert.deepEqual(await store.archive(key), { ok: true });
      assert.equal(events.length, 1);

      const reloaded = new ArtifactsStore({
        filePath: archivePath,
        now: () => new Date(T2),
      });
      assert.equal(reloaded.snapshot()[0].archivedAt, T1);
      const reloadEvents: ArtifactEntry[][] = [];
      const offReload = reloaded.subscribe((entries) => reloadEvents.push(entries));

      assert.deepEqual(await reloaded.restore(key), { ok: true });
      assert.equal(reloaded.snapshot()[0].archivedAt, null);
      assert.equal(reloadEvents.length, 1);
      assert.equal(
        new ArtifactsStore({ filePath: archivePath }).snapshot()[0].archivedAt,
        null,
      );
      assert.deepEqual(await reloaded.restore(key), { ok: true });
      assert.equal(reloadEvents.length, 1);

      assert.deepEqual(await reloaded.archive(key), { ok: true });
      assert.equal(reloaded.snapshot()[0].archivedAt, T2);
      assert.equal(reloadEvents.length, 2);

      assert.deepEqual(
        await reloaded.save(
          makeCandidate({ kind: "file", title: "Restored title", path: archivedFile }),
        ),
        { ok: true, key, alreadySaved: true },
      );
      assert.equal(reloaded.snapshot()[0].addedAt, T1);
      assert.equal(reloaded.snapshot()[0].archivedAt, null);
      assert.equal(reloaded.snapshot()[0].title, "Restored title");
      assert.equal(reloadEvents.length, 3);

      assert.deepEqual(await reloaded.archive(key), { ok: true });
      assert.deepEqual(await reloaded.remove(key), { ok: true });
      assert.deepEqual(reloaded.snapshot(), []);
      assert.deepEqual(new ArtifactsStore({ filePath: archivePath }).snapshot(), []);
      offReload();
      offArchive();
    }

    {
      console.error = originalError;
      const readsDir = path.join(dir, "reads");
      await mkdir(readsDir, { recursive: true });
      const smallPath = path.join(readsDir, "small.md");
      await writeFile(smallPath, "hello artifacts");
      const smallEntry = makeEntry({
        key: `file:${smallPath}`,
        kind: "file",
        title: "Small",
        path: smallPath,
      });
      const missingPath = path.join(readsDir, "missing.md");
      const missingEntry = makeEntry({
        key: `file:${missingPath}`,
        kind: "file",
        title: "Missing",
        path: missingPath,
      });
      const dirEntry = makeEntry({
        key: `file:${readsDir}`,
        kind: "file",
        title: "Dir",
        path: readsDir,
      });
      const pngPath = path.join(readsDir, "shot.png");
      await writeFile(pngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      const pngEntry = makeEntry({
        key: `image:${pngPath}`,
        kind: "image",
        title: "shot.png",
        path: pngPath,
      });
      const linkEntry = makeEntry({
        key: "link:https://example.com",
        kind: "link",
        title: "Example",
        path: null,
        url: "https://example.com",
      });
      assert.deepEqual(await checkMissing([smallEntry, pngEntry, linkEntry]), []);
      assert.deepEqual(
        await checkMissing([smallEntry, missingEntry, pngEntry, dirEntry, linkEntry]),
        [missingEntry.key, dirEntry.key],
      );

      const mainCheckout = path.join(readsDir, "main-checkout");
      await mkdir(mainCheckout);
      const plainFile = path.join(readsDir, "plain.txt");
      await writeFile(plainFile, "plain");
      assert.equal(
        await resolveExistingDirectory([
          path.join(readsDir, "missing-worktree"),
          plainFile,
          mainCheckout,
        ]),
        mainCheckout,
      );
      assert.equal(
        await resolveExistingDirectory([path.join(readsDir, "missing-worktree"), plainFile]),
        null,
      );
    }

    {
      console.error = () => {};
      const home = path.join(dir, "paseo-home");
      process.env.PASEO_HOME = home;
      const handlers = new Map<string, (input: never, context: never) => unknown>();
      const fakeServer = Object.assign({} as PluginServerContext, {
        handle(contract: { name: string }, handler: (input: never, context: never) => unknown) {
          handlers.set(contract.name, handler);
        },
        addHook() {
          return () => {};
        },
      });
      const cleanup = contribute(fakeServer);
      try {
        for (const name of [
          "artifacts.watch",
          "artifacts.save",
          "artifacts.archive",
          "artifacts.restore",
          "artifacts.remove",
          "artifacts.check",
          "artifacts.resolve-open-directory",
        ]) {
          assert.equal(handlers.has(name), true, `handler registered: ${name}`);
        }

        const pushed: Array<{ entries: ArtifactEntry[] }> = [];
        const controller = new AbortController();
        const watchCleanup = invokeHandler(
          handlers,
          "artifacts.watch",
          {},
          {
            paseo: {},
            signal: controller.signal,
            push: async (event: { entries: ArtifactEntry[] }) => {
              pushed.push(event);
            },
          },
        );
        assert.ok(watchCleanup instanceof Function, "watch returns a cleanup function");
        assert.deepEqual(pushed[0], { entries: [] });

        const sourcePath = path.join(dir, "handler.md");
        await writeFile(sourcePath, "handler content");
        const candidate = makeCandidate({
          kind: "file",
          title: "Handler save",
          path: sourcePath,
        });
        const saveResult = artifactSave.output.parse(
          await invokeHandler(handlers, "artifacts.save", { candidate }, { paseo: {} }),
        );
        assert.deepEqual(saveResult, {
          ok: true,
          key: `file:${sourcePath}`,
          alreadySaved: false,
        });
        assert.equal(pushed.length, 2);
        assert.equal(pushed[1].entries.length, 1);
        assert.equal(pushed[1].entries[0].key, `file:${sourcePath}`);
        assert.equal(
          existsSync(path.join(home, "plugin-data", "paseo-sideboard", "artifacts.json")),
          true,
        );

        assert.deepEqual(
          artifactsCheck.output.parse(
            await invokeHandler(handlers, "artifacts.check", {}, { paseo: {} }),
          ),
          { missing: [] },
        );
        assert.deepEqual(
          artifactsResolveOpenDirectory.output.parse(
            await invokeHandler(
              handlers,
              "artifacts.resolve-open-directory",
              { directories: [path.join(dir, "missing-worktree"), dir] },
              { paseo: {} },
            ),
          ),
          { directory: dir },
        );
        await rm(sourcePath);
        assert.deepEqual(
          artifactsCheck.output.parse(
            await invokeHandler(handlers, "artifacts.check", {}, { paseo: {} }),
          ),
          { missing: [`file:${sourcePath}`] },
        );

        assert.deepEqual(
          artifactArchive.output.parse(
            await invokeHandler(
              handlers,
              "artifacts.archive",
              { key: `file:${sourcePath}` },
              { paseo: {} },
            ),
          ),
          { ok: true },
        );
        assert.equal(pushed.length, 3);
        assert.equal(typeof pushed[2].entries[0].archivedAt, "string");

        assert.deepEqual(
          artifactRestore.output.parse(
            await invokeHandler(
              handlers,
              "artifacts.restore",
              { key: `file:${sourcePath}` },
              { paseo: {} },
            ),
          ),
          { ok: true },
        );
        assert.equal(pushed.length, 4);
        assert.equal(pushed[3].entries[0].archivedAt, null);

        assert.deepEqual(
          artifactRemove.output.parse(
            await invokeHandler(
              handlers,
              "artifacts.remove",
              { key: `file:${sourcePath}` },
              { paseo: {} },
            ),
          ),
          { ok: true },
        );
        assert.equal(pushed.length, 5);
        assert.deepEqual(pushed[4], { entries: [] });

        controller.abort();
        const secondPath = path.join(dir, "handler-2.md");
        await writeFile(secondPath, "second");
        const afterAbort = artifactSave.output.parse(
          await invokeHandler(
            handlers,
            "artifacts.save",
            { candidate: makeCandidate({ kind: "file", title: "After abort", path: secondPath }) },
            { paseo: {} },
          ),
        );
        assert.equal(afterAbort.ok, true);
        assert.equal(pushed.length, 5);
        if (watchCleanup instanceof Function) (watchCleanup as () => void)();
      } finally {
        await cleanup();
      }
    }
  } finally {
    console.error = originalError;
    if (originalPaseoHome === undefined) delete process.env.PASEO_HOME;
    else process.env.PASEO_HOME = originalPaseoHome;
    await rm(dir, { recursive: true, force: true });
  }

  console.log("artifacts tests passed");
}

type RegisteredHandler = (input: never, context: never) => unknown;

function invokeHandler(
  handlers: Map<string, RegisteredHandler>,
  name: string,
  input: object,
  context: object,
) {
  const handler = handlers.get(name);
  if (!handler) throw new Error(`missing handler: ${name}`);
  return handler(input as never, context as never);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
