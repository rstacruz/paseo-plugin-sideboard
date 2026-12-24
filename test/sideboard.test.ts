import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import {
  sideboardPrefsSchema,
  type DocEntry,
  type PullRequestEntry,
  type TicketEntry,
} from "../shared/contract";
import {
  extractImageMentions,
  extractInlineImages,
  imageMimeType,
  isImagePath,
} from "../shared/images";
import { docKind, extractDocMentions, isDocPath, toolCallSchema, writtenDocPath } from "../shared/mentions";
import {
  applyPinChanges,
  filePinKey,
  imagePinKey,
  linkPinKey,
  pinnedFirst,
  pullRequestPinKey,
  ticketPinKey,
} from "../shared/pins";
import {
  canonicalPullRequestUrl,
  extractPullRequestMentions,
  parsePullRequestUrl,
} from "../shared/pull-requests";
import { addRemovedId, mergeRemoved, withoutRemoved } from "../shared/removal";
import { sectionItems, SECTION_LIMIT } from "../shared/sections";
import { extractLinkMentions } from "../shared/links";
import { extractTicketMentions, parseTicketUrl } from "../shared/tickets";
import { formatRelativeTime } from "../shared/time";
import {
  collectCandidates,
  collectLinkMentions,
  collectPullRequestMentions,
  collectTicketMentions,
  materializeCandidate,
  mergeEntries,
  mergeLinks,
  mergePullRequests,
  mergeTickets,
  serializeEntries,
  serializeLinks,
  serializePullRequests,
  serializeTickets,
  SideboardIndexRegistry,
  workspacePullRequestEntry,
  type SideboardAgentHandle,
  type SideboardPaseoApi,
  type SideboardSnapshot,
} from "../server/sideboard-index";
import {
  collectImageEntries,
  collectToolCallImageContexts,
  mergeImages,
  serializeImages,
} from "../server/image-candidates";
import { collapseHomePath, resolveCandidate } from "../server/paths";
import { extractHtmlTitle, extractMarkdownTitle, readDocTitle } from "../server/doc-title";
import { createTicketMetadataResolver } from "../server/ticket-metadata";

const T0 = "2026-12-19T06:00:00.000Z";
const T1 = "2026-12-19T06:05:00.000Z";

function entry(
  filePath: string,
  sources: DocEntry["sources"],
  lastActivityAt: string,
  title: string | null = null,
) {
  return {
    path: filePath,
    name: filePath.split("/").pop() ?? filePath,
    directory: filePath.slice(0, filePath.lastIndexOf("/")) || "/",
    relativePath: null,
    kind: "markdown" as const,
    title,
    sources,
    lastActivityAt,
  };
}

const LINEAR_TICKET: TicketEntry = {
  provider: "linear",
  url: "https://linear.app/acme/issue/ENG-123",
  identifier: "ENG-123",
  title: null,
  state: "unknown",
  stateLabel: null,
  sources: ["mentioned"],
  lastActivityAt: T0,
};

const GITHUB_ISSUE_TICKET: TicketEntry = {
  provider: "github",
  url: "https://github.com/o/r/issues/7",
  identifier: "o/r #7",
  title: null,
  state: "unknown",
  stateLabel: null,
  sources: ["mentioned"],
  lastActivityAt: T0,
};

async function main() {
  {
    const text = [
      "Saved to `~/.artefacts/plan-2026-12-19-demo.md`, updated [design](docs/design.html#L10)",
      "and [b](<docs/my file.md>). See https://example.com/README.md and README.md and notes/foo.txt.",
      "Also `index.mdx`, sandbox:/tmp/report.htm, file:///tmp/My%20Doc.md, docs/a.md:12,",
      "docs/b.html:3:4, docs/c.md?raw=1.",
    ].join(" ");
    assert.deepEqual(extractDocMentions(text), [
      "docs/design.html",
      "docs/my file.md",
      "~/.artefacts/plan-2026-12-19-demo.md",
      "index.mdx",
      "/tmp/report.htm",
      "/tmp/My Doc.md",
      "docs/a.md",
      "docs/b.html",
      "docs/c.md",
    ]);
  }

  {
    assert.equal(docKind("docs/plan.MD"), "markdown");
    assert.equal(docKind("page.htm"), "html");
    assert.equal(docKind("notes/foo.txt"), null);
    assert.equal(isDocPath("docs/a.md:12"), true);
  }

  {
    const write = toolCallSchema.parse({
      type: "tool_call",
      status: "completed",
      detail: { type: "write", filePath: "notes/a.md" },
    });
    const edit = toolCallSchema.parse({
      type: "tool_call",
      status: "completed",
      detail: { type: "edit", filePath: "/tmp/page.html" },
    });
    const failed = toolCallSchema.parse({
      type: "tool_call",
      status: "failed",
      detail: { type: "write", filePath: "notes/b.md" },
    });
    const read = toolCallSchema.parse({
      type: "tool_call",
      status: "completed",
      detail: { type: "read", filePath: "notes/c.md" },
    });
    const none = toolCallSchema.parse({
      type: "tool_call",
      status: "completed",
      detail: { type: "write", filePath: "notes/d.txt" },
    });
    assert.equal(writtenDocPath(write), "notes/a.md");
    assert.equal(writtenDocPath(edit), "/tmp/page.html");
    assert.equal(writtenDocPath(failed), null);
    assert.equal(writtenDocPath(read), null);
    assert.equal(writtenDocPath(none), null);
  }

  {
    const candidates = collectCandidates([
      {
        timestamp: T0,
        turnId: "t1",
        item: { type: "assistant_message", text: "See `notes/a.md`." },
      },
      {
        timestamp: T1,
        turnId: "t1",
        item: { type: "tool_call", status: "completed", detail: { type: "write", filePath: "docs/b.html" } },
      },
      {
        timestamp: T1,
        turnId: "t1",
        item: { type: "tool_call", status: "failed", detail: { type: "write", filePath: "docs/c.md" } },
      },
      {
        timestamp: T1,
        turnId: "t1",
        item: { type: "user_message", text: "`docs/d.md`" },
      },
    ]);
    assert.deepEqual(candidates, [
      { path: "notes/a.md", source: "mentioned", timestamp: T0 },
      { path: "docs/b.html", source: "written", timestamp: T1 },
    ]);
  }

  {
    const github = parsePullRequestUrl("https://GitHub.com/o/r/pull/12/?foo=1#discussion");
    assert.deepEqual(github, {
      url: "https://github.com/o/r/pull/12",
      forge: "github",
      forgeLabel: "GitHub",
      prefix: "#",
      projectPath: "o/r",
      number: 12,
    });
    const gitlab = parsePullRequestUrl("https://gitlab.com/group/sub/repo/-/merge_requests/42");
    assert.deepEqual(gitlab, {
      url: "https://gitlab.com/group/sub/repo/-/merge_requests/42",
      forge: "gitlab",
      forgeLabel: "GitLab",
      prefix: "!",
      projectPath: "group/sub/repo",
      number: 42,
    });
    const bitbucket = parsePullRequestUrl("https://bitbucket.org/acme/web/pull-requests/9");
    assert.equal(bitbucket?.forge, "bitbucket");
    assert.equal(bitbucket?.forgeLabel, "Bitbucket");
    assert.equal(bitbucket?.projectPath, "acme/web");
    assert.equal(bitbucket?.number, 9);
    const codeberg = parsePullRequestUrl("https://codeberg.org/acme/lib/pulls/7");
    assert.equal(codeberg?.forge, "codeberg");
    assert.equal(codeberg?.forgeLabel, "Codeberg");
    const gitea = parsePullRequestUrl("https://gitea.com/acme/tool/pulls/5");
    assert.equal(gitea?.forge, "gitea");
    assert.equal(gitea?.forgeLabel, "Gitea");
    const azure = parsePullRequestUrl("https://dev.azure.com/acme/proj/_git/repo/pullrequest/12");
    assert.equal(azure?.forge, "azure");
    assert.equal(azure?.forgeLabel, "Azure DevOps");
    assert.equal(azure?.projectPath, "acme/proj/repo");
    assert.equal(azure?.number, 12);
    const selfHosted = parsePullRequestUrl("https://git.example.com/team/repo/-/merge_requests/3");
    assert.equal(selfHosted?.forge, "unknown");
    assert.equal(selfHosted?.forgeLabel, "git.example.com");
    assert.equal(selfHosted?.prefix, "!");
    assert.equal(selfHosted?.projectPath, "team/repo");
    const githubPulls = parsePullRequestUrl("https://github.com/o/r/pulls/13");
    assert.equal(githubPulls?.forge, "github");
    assert.equal(githubPulls?.forgeLabel, "GitHub");
    assert.equal(githubPulls?.number, 13);
    assert.equal(parsePullRequestUrl("https://github.com/o/r/issues/12"), null);
    assert.equal(parsePullRequestUrl("https://codeberg.org/acme/lib/issues/9"), null);
    assert.equal(parsePullRequestUrl("https://git.example.com/team/repo/issues/4"), null);
    assert.equal(parsePullRequestUrl("https://gitlab.com/group/repo/issues/5"), null);
    assert.equal(parsePullRequestUrl("https://github.com/o/r/pull/not-a-number"), null);
    assert.equal(parsePullRequestUrl("https://github.com/o/r/issues/not-a-number"), null);
    assert.equal(parsePullRequestUrl("ftp://github.com/o/r/pull/1"), null);
    assert.equal(
      canonicalPullRequestUrl("https://GitHub.com/o/r/pull/4/?foo=1#discussion"),
      "https://github.com/o/r/pull/4",
    );
  }

  {
    const refs = extractPullRequestMentions(
      [
        "Opened [PR](https://github.com/o/r/pull/12). Also https://gitlab.com/acme/app/-/merge_requests/42,",
        "duplicate https://github.com/o/r/pull/12 and issue https://github.com/o/r/issues/7",
        "and https://example.com/hello.",
      ].join(" "),
    );
    assert.deepEqual(
      refs.map((ref) => ref.url),
      ["https://github.com/o/r/pull/12", "https://gitlab.com/acme/app/-/merge_requests/42"],
    );
    assert.equal(refs[0]?.projectPath, "o/r");
    assert.equal(refs[0]?.number, 12);
  }

  {
    const text =
      "**PR #9 is open: [o/r#9](https://github.com/o/r/pull/9)** · " +
      "**https://github.com/o/r/pull/13** and ~~https://github.com/o/r/pull/14~~";
    assert.deepEqual(
      extractPullRequestMentions(text).map((ref) => ref.url),
      [
        "https://github.com/o/r/pull/9",
        "https://github.com/o/r/pull/13",
        "https://github.com/o/r/pull/14",
      ],
    );
    assert.deepEqual(extractLinkMentions(text), []);
  }

  {
    assert.deepEqual(
      parseTicketUrl("https://linear.app/blinqme/issue/eng-123/fix-login?foo=1#comment"),
      {
        provider: "linear",
        url: "https://linear.app/blinqme/issue/ENG-123",
        identifier: "ENG-123",
      },
    );
    assert.equal(
      parseTicketUrl("https://LINEAR.app/blinqme/issue/enr-45/")?.url,
      "https://linear.app/blinqme/issue/ENR-45",
    );
    assert.equal(parseTicketUrl("https://linear.app/blinqme/project/foo"), null);
    assert.equal(parseTicketUrl("https://linear.app/blinqme/issue/ENG-1/extra/path"), null);
    assert.deepEqual(
      parseTicketUrl("https://GitHub.com/rstacruz/cheatsheets/issues/2748?ref=x"),
      {
        provider: "github",
        url: "https://github.com/rstacruz/cheatsheets/issues/2748",
        identifier: "rstacruz/cheatsheets #2748",
      },
    );
    assert.equal(parseTicketUrl("https://github.com/rstacruz/cheatsheets/pull/2748"), null);
    assert.equal(parseTicketUrl("https://gitlab.com/group/repo/-/issues/5"), null);
    assert.equal(parseTicketUrl("https://gitlab.com/group/repo/issues/5"), null);
    assert.equal(parseTicketUrl("https://github.com/o/r/issues/not-a-number"), null);
    const refs = extractTicketMentions(
      [
        "Review [ticket](https://linear.app/acme/issue/ENG-42/fix-login?x=1),",
        "also https://linear.app/acme/issue/eng-42 and https://github.com/o/r/issues/7.",
        "Skip https://github.com/o/r/pull/9 and https://example.com/browse/ENG-1.",
      ].join(" "),
    );
    assert.deepEqual(refs, [
      { provider: "linear", url: "https://linear.app/acme/issue/ENG-42", identifier: "ENG-42" },
      { provider: "github", url: "https://github.com/o/r/issues/7", identifier: "o/r #7" },
    ]);
    assert.deepEqual(
      extractTicketMentions("**Issue: [ENG-42](https://linear.app/acme/issue/ENG-42)**").map(
        (ref) => ref.identifier,
      ),
      ["ENG-42"],
    );
  }

  {
    const calls: { command: string; args: string[] }[] = [];
    const outputs = [
      JSON.stringify({
        identifier: "ENG-123",
        title: "  Fix   login ",
        state: { name: "In Progress", type: "started" },
      }),
      JSON.stringify({
        identifier: "ENG-123",
        title: "Fix login (done)",
        state: { name: "Done", type: "completed" },
      }),
    ];
    const resolve = createTicketMetadataResolver({
      exec: async (command, args) => {
        calls.push({ command, args });
        return { stdout: outputs.shift() ?? "{}", stderr: "" };
      },
    });
    assert.deepEqual(await resolve(LINEAR_TICKET), {
      title: "Fix login",
      state: "in_progress",
      stateLabel: "In Progress",
    });
    assert.deepEqual(calls[0], {
      command: "linear",
      args: ["issue", "view", LINEAR_TICKET.url, "--json", "--no-comments", "--no-input"],
    });
    await resolve(LINEAR_TICKET);
    assert.equal(calls.length, 1);
    assert.deepEqual(await resolve(LINEAR_TICKET, { force: true }), {
      title: "Fix login (done)",
      state: "done",
      stateLabel: "Done",
    });
    assert.equal(calls.length, 2);
  }

  {
    const cases = [
      ["Triage", "triage", "open"],
      ["Backlog", "backlog", "open"],
      ["Unstarted", "unstarted", "open"],
      ["In Progress", "started", "in_progress"],
      ["Completed", "completed", "done"],
      ["Canceled", "canceled", "canceled"],
      ["Duplicate", "duplicate", "unknown"],
    ] as const;
    for (const [name, type, expectedState] of cases) {
      const resolve = createTicketMetadataResolver({
        exec: async () => ({
          stdout: JSON.stringify({
            identifier: "ENG-123",
            title: "Fix login",
            state: { name, type },
          }),
          stderr: "",
        }),
      });
      assert.deepEqual(await resolve(LINEAR_TICKET), {
        title: "Fix login",
        state: expectedState,
        stateLabel: expectedState === "unknown" ? null : name,
      });
    }
  }

  {
    const cases = [
      ["OPEN", null, "open", "Open"],
      ["CLOSED", "COMPLETED", "done", "Completed"],
      ["CLOSED", "NOT_PLANNED", "canceled", "Not planned"],
      ["CLOSED", "REOPENED", "closed", "Closed"],
      ["WEIRD", null, "unknown", null],
    ] as const;
    for (const [state, stateReason, expectedState, expectedLabel] of cases) {
      const resolve = createTicketMetadataResolver({
        exec: async (command, args) => {
          assert.equal(command, "gh");
          assert.deepEqual(args, [
            "issue",
            "view",
            GITHUB_ISSUE_TICKET.url,
            "--json",
            "title,state,stateReason",
          ]);
          return {
            stdout: JSON.stringify({ title: "Fix login", state, stateReason }),
            stderr: "",
          };
        },
      });
      assert.deepEqual(await resolve(GITHUB_ISSUE_TICKET), {
        title: "Fix login",
        state: expectedState,
        stateLabel: expectedLabel,
      });
    }
  }

  {
    const resolve = createTicketMetadataResolver({
      exec: async () => {
        throw new Error("No credentials configured");
      },
    });
    assert.equal(await resolve(LINEAR_TICKET), null);
    assert.equal(await resolve(GITHUB_ISSUE_TICKET), null);
    const malformed = createTicketMetadataResolver({
      exec: async () => ({ stdout: "not json", stderr: "" }),
    });
    assert.equal(await malformed(LINEAR_TICKET), null);
  }

  {
    assert.equal(resolveCandidate("docs/a.md", "/home/rsc/command-centre"), "/home/rsc/command-centre/docs/a.md");
    assert.equal(resolveCandidate("docs/a.md", null), null);
    assert.equal(resolveCandidate("~/.artefacts/plan.md", null), path.join(homedir(), ".artefacts/plan.md"));
    assert.equal(resolveCandidate("/tmp/../tmp/x.md", null), "/tmp/x.md");
    assert.equal(resolveCandidate("file:///tmp/My%20Doc.md", null), "/tmp/My Doc.md");
    assert.equal(collapseHomePath(homedir()), "~");
    assert.equal(
      collapseHomePath(path.join(homedir(), "command-centre", "notes")),
      "~/command-centre/notes",
    );
    assert.equal(collapseHomePath("/tmp/command-centre"), "/tmp/command-centre");
  }

  {
    assert.equal(extractMarkdownTitle("# Hello"), "Hello");
    assert.equal(extractMarkdownTitle("\uFEFF# BOM"), "BOM");
    assert.equal(extractMarkdownTitle("# Title ###"), "Title");
    assert.equal(extractMarkdownTitle("# C#"), "C#");
    assert.equal(
      extractMarkdownTitle("# **Bold** [link](https://example.com)"),
      "**Bold** [link](https://example.com)",
    );
    assert.equal(extractMarkdownTitle("#   Spaced   title  "), "Spaced title");
    assert.equal(extractMarkdownTitle("## H2\n\n# H1 after H2"), "H1 after H2");
    assert.equal(extractMarkdownTitle("#\n## Only H2"), null);
    assert.equal(
      extractMarkdownTitle("---\ntitle: frontmatter\n# inside\n---\n# Real"),
      "Real",
    );
    assert.equal(extractMarkdownTitle("---\n# Later"), "Later");
    assert.equal(extractMarkdownTitle("```md\n# inside\n```\n# Outside"), "Outside");
    assert.equal(extractMarkdownTitle("~~~\n# inside\n~~~\n# Outside"), "Outside");
    assert.equal(extractMarkdownTitle("Setext\n======\n"), "Setext");
    assert.equal(extractMarkdownTitle("CRLF\r\n====\r\n"), "CRLF");
    assert.equal(extractMarkdownTitle("    # Indented code\n"), null);
    assert.equal(extractMarkdownTitle("Body text only"), null);
    assert.equal(extractMarkdownTitle("Sub\n---\n# Later"), "Later");
  }

  {
    assert.equal(extractHtmlTitle("<title>Page title</title>"), "Page title");
    assert.equal(
      extractHtmlTitle("<html><head><TITLE>  Page &amp; &quot;Title&quot; </TITLE></head></html>"),
      'Page & "Title"',
    );
    assert.equal(extractHtmlTitle("<h1>Body <em>heading</em></h1>"), "Body heading");
    assert.equal(extractHtmlTitle("<title>  </title><h1>Fallback</h1>"), "Fallback");
    assert.equal(extractHtmlTitle("<title>Page</title><h1>Body</h1>"), "Page");
    assert.equal(extractHtmlTitle("<h1>First</h1><h1>Second</h1>"), "First");
    assert.equal(extractHtmlTitle("<!-- <title>ignored</title> --><title>Real</title>"), "Real");
    assert.equal(
      extractHtmlTitle("<script>const x = '<title>bad</title>';</script><title>Good</title>"),
      "Good",
    );
    assert.equal(
      extractHtmlTitle("<svg><title>Icon title</title></svg><h1>Visible</h1>"),
      "Visible",
    );
    assert.equal(
      extractHtmlTitle("<title>A&nbsp;&mdash; B &#39;C&#x27;</title>"),
      "A — B 'C'",
    );
    assert.equal(extractHtmlTitle("<p>No title</p>"), null);
  }

  {
    const dir = await mkdtemp(path.join(tmpdir(), "paseo-sideboard-"));
    try {
      await writeFile(path.join(dir, "doc.md"), "# Doc title\n\nBody");
      await writeFile(path.join(dir, "plain.md"), "No heading");
      await writeFile(path.join(dir, "page.html"), "<title>HTML title</title>");
      await writeFile(path.join(dir, "plain.html"), "<p>No title</p>");
      const found = await materializeCandidate({ path: "doc.md", source: "mentioned", timestamp: T0 }, dir);
      assert.ok(found);
      assert.equal(found.path, path.join(dir, "doc.md"));
      assert.equal(found.name, "doc.md");
      assert.equal(found.kind, "markdown");
      assert.equal(found.title, "Doc title");
      assert.equal(found.directory, dir);
      assert.equal(found.relativePath, "doc.md");
      const plain = await materializeCandidate({ path: "plain.md", source: "mentioned", timestamp: T0 }, dir);
      assert.equal(plain?.title, null);
      const page = await materializeCandidate({ path: "page.html", source: "mentioned", timestamp: T0 }, dir);
      assert.equal(page?.title, "HTML title");
      const plainHtml = await materializeCandidate({ path: "plain.html", source: "mentioned", timestamp: T0 }, dir);
      assert.equal(plainHtml?.title, null);
      const missing = await materializeCandidate({ path: "missing.md", source: "mentioned", timestamp: T0 }, dir);
      assert.equal(missing, null);
      assert.equal(await readDocTitle(path.join(dir, "missing.md"), "markdown"), null);
      const late = path.join(dir, "late.md");
      await writeFile(late, `${"x".repeat(64 * 1024)}\n# Late`);
      assert.equal(await readDocTitle(late, "markdown"), null);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  {
    const base = mergeEntries(new Map(), [entry("/a.md", ["mentioned"], T0, "First")]);
    const next = mergeEntries(base, [
      entry("/a.md", ["written"], T1, "Second"),
      entry("/b.html", ["mentioned"], "2026-12-19T06:01:00.000Z"),
    ]);
    const sorted = serializeEntries(next);
    assert.equal(sorted.length, 2);
    assert.deepEqual(sorted[0]?.sources, ["mentioned", "written"]);
    assert.equal(sorted[0]?.path, "/a.md");
    assert.equal(sorted[0]?.title, "Second");
    assert.equal(sorted[0]?.lastActivityAt, T1);
    assert.equal(sorted[1]?.path, "/b.html");
    assert.equal(sorted[1]?.title, null);
    const cleared = mergeEntries(next, [entry("/a.md", ["written"], T1)]);
    assert.equal(serializeEntries(cleared)[0]?.title, null);
  }

  {
    const workspace = {
      workspaceDirectory: "/tmp/repo",
      forge: "github",
      githubRuntime: {
        refreshedAt: T1,
        pullRequest: {
          number: 88,
          url: "https://github.com/rstacruz/command-centre/pull/88",
          title: "Add docs sidebar",
          state: "OPEN",
          isMerged: false,
          isDraft: false,
          repoOwner: "rstacruz",
          repoName: "command-centre",
        },
      },
      updatedAt: T0,
    };
    const pr = workspacePullRequestEntry(workspace, T0);
    assert.deepEqual(pr, {
      url: "https://github.com/rstacruz/command-centre/pull/88",
      forge: "github",
      forgeLabel: "GitHub",
      prefix: "#",
      number: 88,
      title: "Add docs sidebar",
      projectPath: "rstacruz/command-centre",
      state: "open",
      sources: ["workspace"],
      lastActivityAt: T1,
    });
    assert.equal(workspacePullRequestEntry(null, T0), null);
    const draft = workspacePullRequestEntry(
      {
        ...workspace,
        githubRuntime: {
          ...workspace.githubRuntime,
          pullRequest: { ...workspace.githubRuntime.pullRequest, isDraft: true },
        },
      },
      T0,
    );
    assert.equal(draft?.state, "draft");
    const merged = workspacePullRequestEntry(
      {
        ...workspace,
        githubRuntime: {
          ...workspace.githubRuntime,
          pullRequest: { ...workspace.githubRuntime.pullRequest, isMerged: true },
        },
      },
      T0,
    );
    assert.equal(merged?.state, "merged");

    const mentions = collectPullRequestMentions([
      {
        timestamp: T0,
        item: {
          type: "assistant_message",
          text: "Opened [PR](https://github.com/rstacruz/command-centre/pull/88).",
        },
      },
    ]);
    assert.equal(mentions.length, 1);
    const workspaceEntry: PullRequestEntry = pr;
    const mergedFirst = serializePullRequests(mergePullRequests(new Map(), [workspaceEntry]));
    const mergedBoth = serializePullRequests(mergePullRequests(mergePullRequests(new Map(), mentions), [workspaceEntry]));
    assert.equal(mergedFirst.length, 1);
    assert.equal(mergedBoth.length, 1);
    assert.equal(mergedBoth[0]?.title, "Add docs sidebar");
    assert.equal(mergedBoth[0]?.state, "open");
    assert.deepEqual(mergedBoth[0]?.sources, ["mentioned", "workspace"]);
    assert.equal(mergedBoth[0]?.lastActivityAt, T1);
    const reverse = serializePullRequests(mergePullRequests(mergePullRequests(new Map(), [workspaceEntry]), mentions));
    assert.equal(reverse[0]?.title, "Add docs sidebar");
    assert.deepEqual(reverse[0]?.sources, ["mentioned", "workspace"]);
  }

  {
    const dir = await mkdtemp(path.join(tmpdir(), "paseo-sideboard-index-"));
    try {
      await writeFile(path.join(dir, "a.md"), "# a");
      await writeFile(path.join(dir, "b.html"), "<title>B page</title>");
      const handle: SideboardAgentHandle = {
        cwd: dir,
        workspaceId: "ws-1",
        refresh: async () => ({ agent: { cwd: dir, workspaceId: "ws-1" } }),
        timeline: {
          refetch: async (options) => {
            if (options?.wholeTurns) {
              return {
                entries: [
                  {
                    timestamp: T1,
                    turnId: "t1",
                    item: {
                      type: "assistant_message",
                      text: "Created https://gitlab.com/acme/app/-/merge_requests/42.",
                    },
                  },
                  {
                    timestamp: T1,
                    turnId: "t1",
                    item: { type: "tool_call", status: "completed", detail: { type: "write", filePath: "b.html" } },
                  },
                ],
                hasOlder: false,
                startCursor: null,
              };
            }
            return {
              entries: [
                {
                  timestamp: T0,
                  turnId: "t1",
                  item: {
                    type: "assistant_message",
                    text: "See `a.md` and https://github.com/o/r/pull/88.",
                  },
                },
              ],
              hasOlder: false,
              startCursor: null,
            };
          },
        },
      };
      const workspace = {
        workspaceDirectory: dir,
        forge: "github",
        githubRuntime: {
          refreshedAt: T1,
          pullRequest: {
            number: 88,
            url: "https://github.com/o/r/pull/88",
            title: "Add docs sidebar",
            state: "open",
            isMerged: false,
            repoOwner: "o",
            repoName: "r",
          },
        },
        updatedAt: T1,
      };
      const paseo: SideboardPaseoApi = {
        agents: { ref: () => handle },
        workspaces: { ref: () => ({ refresh: async () => workspace }) },
      };
      const registry = new SideboardIndexRegistry(async () => null);
      const snapshots: SideboardSnapshot[] = [];
      const { promise: initial, resolve } = Promise.withResolvers<void>();
      const stop = registry.watch("agent-1", paseo, (snapshot) => {
        snapshots.push(snapshot);
        resolve();
      });
      await initial;
      assert.deepEqual(snapshots[0]?.files.map((item) => item.name), ["a.md"]);
      assert.deepEqual(snapshots[0]?.images, []);
      assert.equal(snapshots[0]?.files[0]?.title, "a");
      assert.equal(snapshots[0]?.pullRequests.length, 1);
      assert.equal(snapshots[0]?.pullRequests[0]?.title, "Add docs sidebar");
      assert.deepEqual(snapshots[0]?.pullRequests[0]?.sources, ["mentioned", "workspace"]);
      await registry.includeTurn("agent-1", paseo, "t1");
      assert.deepEqual(snapshots[1]?.files.map((item) => item.name).sort(), ["a.md", "b.html"]);
      assert.deepEqual(
        snapshots[1]?.pullRequests.map((item) => item.url).sort(),
        ["https://github.com/o/r/pull/88", "https://gitlab.com/acme/app/-/merge_requests/42"],
      );
      const written = snapshots[1]?.files.find((item) => item.name === "b.html");
      assert.deepEqual(written?.sources, ["written"]);
      assert.equal(written?.title, "B page");
      stop();
      await registry.includeTurn("agent-1", paseo, "t1");
      assert.equal(snapshots.length, 2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  {
    const dir = await mkdtemp(path.join(tmpdir(), "paseo-sideboard-title-"));
    try {
      const handle: SideboardAgentHandle = {
        cwd: dir,
        workspaceId: "ws-title",
        refresh: async () => ({ agent: { cwd: dir, workspaceId: "ws-title" } }),
        timeline: {
          refetch: async () => ({
            entries: [
              {
                timestamp: T0,
                item: {
                  type: "assistant_message",
                  text: "Opened [PR](https://github.com/rstacruz/cheatsheets/pull/2748).",
                },
              },
            ],
            hasOlder: false,
            startCursor: null,
          }),
        },
      };
      const paseo: SideboardPaseoApi = {
        agents: { ref: () => handle },
        workspaces: { ref: () => ({ refresh: async () => null }) },
      };
      const lookedUp: { url: string; force: boolean }[] = [];
      const registry = new SideboardIndexRegistry(async (item, options) => {
        lookedUp.push({ url: item.url, force: options?.force ?? false });
        if (lookedUp.length === 1) {
          return { title: "[RL-QBVZ] Add lsof cheatsheet", state: "open" };
        }
        return { title: "[RL-QBVZ] Add lsof cheatsheet (merged)", state: "merged" };
      });
      const snapshots: SideboardSnapshot[] = [];
      const { promise: titled, resolve: resolveTitled } = Promise.withResolvers<void>();
      const { promise: updated, resolve: resolveUpdated } = Promise.withResolvers<void>();
      const stop = registry.watch("agent-title", paseo, (snapshot) => {
        snapshots.push(snapshot);
        const entry = snapshot.pullRequests[0];
        if (entry?.title === "[RL-QBVZ] Add lsof cheatsheet" && entry.state === "open") {
          resolveTitled();
        }
        if (entry?.title === "[RL-QBVZ] Add lsof cheatsheet (merged)" && entry.state === "merged") {
          resolveUpdated();
        }
      });
      await titled;
      assert.deepEqual(lookedUp, [
        { url: "https://github.com/rstacruz/cheatsheets/pull/2748", force: false },
      ]);
      const resolved = snapshots.at(-1)?.pullRequests[0];
      assert.equal(resolved?.title, "[RL-QBVZ] Add lsof cheatsheet");
      assert.equal(resolved?.state, "open");
      assert.equal(await registry.refresh("agent-title", paseo), true);
      await updated;
      assert.deepEqual(lookedUp, [
        { url: "https://github.com/rstacruz/cheatsheets/pull/2748", force: false },
        { url: "https://github.com/rstacruz/cheatsheets/pull/2748", force: true },
      ]);
      assert.equal(snapshots.at(-1)?.pullRequests[0]?.title, "[RL-QBVZ] Add lsof cheatsheet (merged)");
      assert.equal(snapshots.at(-1)?.pullRequests[0]?.state, "merged");
      stop();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  {
    const mentions = collectTicketMentions([
      {
        timestamp: T0,
        item: {
          type: "assistant_message",
          text: "Fix https://linear.app/acme/issue/ENG-123 and https://github.com/o/r/issues/7.",
        },
      },
      {
        timestamp: T0,
        item: { type: "user_message", text: "https://linear.app/acme/issue/ENG-124" },
      },
    ]);
    assert.deepEqual(
      mentions.map((ticket) => ticket.url),
      ["https://linear.app/acme/issue/ENG-123", "https://github.com/o/r/issues/7"],
    );
    assert.equal(mentions[0]?.state, "unknown");
    const merged = mergeTickets(new Map([[LINEAR_TICKET.url, { ...LINEAR_TICKET, title: "Fix login", state: "open", stateLabel: "Todo" }]]), [
      { ...LINEAR_TICKET, lastActivityAt: T1 },
    ]);
    const serialized = serializeTickets(merged);
    assert.equal(serialized.length, 1);
    assert.equal(serialized[0]?.title, "Fix login");
    assert.equal(serialized[0]?.state, "open");
    assert.equal(serialized[0]?.stateLabel, "Todo");
    assert.equal(serialized[0]?.lastActivityAt, T1);
    const sorted = serializeTickets(
      new Map([
        [LINEAR_TICKET.url, LINEAR_TICKET],
        [GITHUB_ISSUE_TICKET.url, { ...GITHUB_ISSUE_TICKET, lastActivityAt: T1 }],
      ]),
    );
    assert.deepEqual(
      sorted.map((ticket) => ticket.url),
      [GITHUB_ISSUE_TICKET.url, LINEAR_TICKET.url],
    );
  }

  {
    const dir = await mkdtemp(path.join(tmpdir(), "paseo-sideboard-ticket-"));
    try {
      const handle: SideboardAgentHandle = {
        cwd: dir,
        workspaceId: "ws-ticket",
        refresh: async () => ({ agent: { cwd: dir, workspaceId: "ws-ticket" } }),
        timeline: {
          refetch: async (options) => {
            if (options?.wholeTurns) {
              return {
                entries: [
                  {
                    timestamp: T1,
                    turnId: "t2",
                    item: {
                      type: "assistant_message",
                      text: "Also https://github.com/o/r/issues/8.",
                    },
                  },
                ],
                hasOlder: false,
                startCursor: null,
              };
            }
            return {
              entries: [
                {
                  timestamp: T0,
                  turnId: "t1",
                  item: {
                    type: "assistant_message",
                    text: "Fixed https://linear.app/acme/issue/ENG-123/fix-login and https://github.com/o/r/issues/7.",
                  },
                },
              ],
              hasOlder: false,
              startCursor: null,
            };
          },
        },
      };
      const paseo: SideboardPaseoApi = {
        agents: { ref: () => handle },
        workspaces: { ref: () => ({ refresh: async () => null }) },
      };
      const ticketLookups: { url: string; force: boolean }[] = [];
      const registry = new SideboardIndexRegistry(
        async () => null,
        async (ticket, options) => {
          const force = options?.force ?? false;
          ticketLookups.push({ url: ticket.url, force });
          if (ticket.provider === "linear") {
            if (force) return { title: "Fix login flow", state: "done", stateLabel: "Done" };
            return { title: "Fix login flow", state: "in_progress", stateLabel: "In Progress" };
          }
          if (ticket.url.endsWith("/issues/8")) {
            return { title: "Second issue", state: "open", stateLabel: "Open" };
          }
          if (force) return { title: "Issue title", state: "canceled", stateLabel: "Not planned" };
          return { title: "Issue title", state: "open", stateLabel: "Open" };
        },
      );
      const snapshots: SideboardSnapshot[] = [];
      const initial = Promise.withResolvers<void>();
      const refreshed = Promise.withResolvers<void>();
      const turned = Promise.withResolvers<void>();
      const stop = registry.watch("agent-ticket", paseo, (snapshot) => {
        snapshots.push(snapshot);
        const linear = snapshot.tickets.find((ticket) => ticket.provider === "linear");
        const github = snapshot.tickets.find((ticket) => ticket.url.endsWith("/issues/7"));
        if (linear?.title === "Fix login flow" && linear.state === "in_progress" && github?.state === "open") {
          initial.resolve();
        }
        if (linear?.state === "done" && github?.state === "canceled") {
          refreshed.resolve();
        }
        if (snapshot.tickets.some((ticket) => ticket.url.endsWith("/issues/8"))) {
          turned.resolve();
        }
      });
      await initial.promise;
      const first = snapshots.at(-1);
      assert.equal(first?.tickets.length, 2);
      const linear = first?.tickets.find((ticket) => ticket.provider === "linear");
      const github = first?.tickets.find((ticket) => ticket.url.endsWith("/issues/7"));
      assert.deepEqual(linear, {
        provider: "linear",
        url: "https://linear.app/acme/issue/ENG-123",
        identifier: "ENG-123",
        title: "Fix login flow",
        state: "in_progress",
        stateLabel: "In Progress",
        sources: ["mentioned"],
        lastActivityAt: T0,
      });
      assert.equal(github?.identifier, "o/r #7");
      assert.equal(github?.state, "open");
      assert.equal(github?.stateLabel, "Open");
      assert.equal(ticketLookups.length, 2);
      assert.deepEqual(ticketLookups.map((item) => item.force), [false, false]);
      assert.equal(await registry.refresh("agent-ticket", paseo), true);
      await refreshed.promise;
      assert.equal(ticketLookups.length, 4);
      assert.ok(ticketLookups.slice(2).every((item) => item.force));
      assert.equal(snapshots.at(-1)?.tickets.find((ticket) => ticket.provider === "linear")?.state, "done");
      assert.equal(snapshots.at(-1)?.tickets.find((ticket) => ticket.url.endsWith("/issues/7"))?.state, "canceled");
      await registry.includeTurn("agent-ticket", paseo, "t2");
      await turned.promise;
      const final = snapshots.at(-1);
      assert.equal(final?.tickets.length, 3);
      assert.equal(final?.tickets.find((ticket) => ticket.url.endsWith("/issues/8"))?.title, "Second issue");
      stop();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  {
    const a = entry("/a.md", ["mentioned"], T0);
    const b = entry("/b.html", ["written"], T1);
    const files = [a, b];
    assert.equal(
      withoutRemoved(files, (file) => file.path, []),
      files,
    );
    assert.deepEqual(
      withoutRemoved(files, (file) => file.path, ["/b.html"]),
      [a],
    );
    assert.deepEqual(addRemovedId(["/a.md"], "/a.md"), ["/a.md"]);
    assert.deepEqual(addRemovedId(["/a.md"], "/b.html"), ["/a.md", "/b.html"]);
    assert.deepEqual(mergeRemoved(["/a.md"], ["/a.md", "/b.html"]), ["/a.md", "/b.html"]);
    const prefs = sideboardPrefsSchema.parse({ removed: { "agent-1": ["/a.md"] } });
    assert.deepEqual(prefs.removed["agent-1"], ["/a.md"]);
    assert.deepEqual(prefs.removedPullRequests, {});
    assert.deepEqual(prefs.removedTickets, {});
    assert.deepEqual(prefs.removedImages, {});
    assert.deepEqual(prefs.removedLinks, {});
    assert.equal(prefs.imagesView, "grid");
    assert.deepEqual(prefs.pinned, {});
    const emptyPrefs = sideboardPrefsSchema.parse({});
    assert.deepEqual(emptyPrefs.removed, {});
    assert.deepEqual(emptyPrefs.removedPullRequests, {});
    assert.deepEqual(emptyPrefs.removedTickets, {});
    assert.deepEqual(emptyPrefs.pinned, {});
    const ticketPrefs = sideboardPrefsSchema.parse({
      removedTickets: { "agent-1": [LINEAR_TICKET.url] },
    });
    assert.deepEqual(ticketPrefs.removedTickets["agent-1"], [LINEAR_TICKET.url]);
    assert.deepEqual(ticketPrefs.removed, {});
    assert.deepEqual(ticketPrefs.pinned, {});
    const pinPrefs = sideboardPrefsSchema.parse({
      pinned: { "agent-1": [filePinKey("/a.md"), ticketPinKey(LINEAR_TICKET.url)] },
    });
    assert.deepEqual(pinPrefs.pinned["agent-1"], [
      filePinKey("/a.md"),
      ticketPinKey(LINEAR_TICKET.url),
    ]);
    assert.deepEqual(pinPrefs.removed, {});
    const prA: PullRequestEntry = {
      url: "https://github.com/o/r/pull/1",
      forge: "github",
      forgeLabel: "GitHub",
      prefix: "#",
      number: 1,
      title: null,
      projectPath: "o/r",
      state: "unknown",
      sources: ["mentioned"],
      lastActivityAt: T0,
    };
    assert.deepEqual(
      withoutRemoved([prA], (item) => item.url, ["https://github.com/o/r/pull/1"]),
      [],
    );
  }

  {
    const a = entry("/a.md", ["mentioned"], T0);
    const b = entry("/b.md", ["mentioned"], T0);
    assert.equal(filePinKey(a.path), "file:/a.md");
    assert.equal(imagePinKey("/a.png"), "image:/a.png");
    assert.equal(linkPinKey("https://example.com/a"), "link:https://example.com/a");
    assert.equal(pullRequestPinKey("https://github.com/o/r/pull/1"), "pr:https://github.com/o/r/pull/1");
    assert.equal(ticketPinKey("https://github.com/o/r/issues/7"), "ticket:https://github.com/o/r/issues/7");
    const items = [{ key: "a" }, { key: "b" }, { key: "c" }, { key: "d" }];
    assert.deepEqual(
      pinnedFirst(items, new Set(["c", "a"]), (item) => item.key).map((item) => item.key),
      ["a", "c", "b", "d"],
    );
    assert.deepEqual(items.map((item) => item.key), ["a", "b", "c", "d"]);
    assert.deepEqual(
      pinnedFirst(items, new Set(), (item) => item.key).map((item) => item.key),
      ["a", "b", "c", "d"],
    );
    const stored = [filePinKey(a.path), pullRequestPinKey("https://github.com/o/r/pull/1")];
    assert.deepEqual(
      applyPinChanges(stored, { [ticketPinKey("https://github.com/o/r/issues/7")]: true }),
      [...stored, ticketPinKey("https://github.com/o/r/issues/7")],
    );
    assert.deepEqual(applyPinChanges(stored, { [filePinKey(a.path)]: false }), [stored[1]]);
    assert.deepEqual(applyPinChanges(stored, {}), stored);
    assert.notEqual(applyPinChanges(stored, {}), stored);
  }

  {
    const now = Date.parse("2026-12-20T12:00:00.000Z");
    const ago = (ms: number) => new Date(now - ms).toISOString();
    assert.equal(formatRelativeTime(ago(0), now), "just now");
    assert.equal(formatRelativeTime(ago(59_999), now), "just now");
    assert.equal(formatRelativeTime(ago(60_000), now), "1m");
    assert.equal(formatRelativeTime(ago(30 * 60_000), now), "30m");
    assert.equal(formatRelativeTime(ago(59 * 60_000), now), "59m");
    assert.equal(formatRelativeTime(ago(60 * 60_000), now), "1h");
    assert.equal(formatRelativeTime(ago(23 * 60 * 60_000), now), "23h");
    assert.equal(formatRelativeTime(ago(24 * 60 * 60_000), now), "1d");
    assert.equal(formatRelativeTime(ago(2 * 24 * 60 * 60_000), now), "2d");
    assert.equal(formatRelativeTime(ago(6 * 24 * 60 * 60_000), now), "6d");
    assert.equal(formatRelativeTime(new Date(now + 30_000).toISOString(), now), "just now");
    assert.equal(formatRelativeTime("not a date", now), null);
    assert.equal(formatRelativeTime(new Date(2026, 0, 15, 12).toISOString(), now), "Jan 15");
    assert.equal(formatRelativeTime(new Date(2025, 0, 15, 12).toISOString(), now), "Jan 15, 2025");
  }

  {
    assert.equal(imageMimeType("shot.PNG"), "image/png");
    assert.equal(imageMimeType("~/.artefacts/shot.webp?raw=1"), "image/webp");
    assert.equal(imageMimeType("docs/a.md:12"), null);
    assert.equal(imageMimeType("https://example.com/a.png"), null);
    assert.equal(isImagePath("docs/a.svg"), true);

    const text = [
      "![Image](file:///tmp/a%20shot.webp)",
      "and ![Second](</tmp/b.png> 'title')",
      "and ![Third](https://example.com/remote.png).",
      "See [shot](docs/shot.png?x=1), `~/c.jpg`, and shot.gif.",
    ].join(" ");
    assert.deepEqual(extractInlineImages(text), ["/tmp/a shot.webp", "/tmp/b.png"]);
    assert.deepEqual(extractImageMentions(text), ["docs/shot.png", "~/c.jpg", "shot.gif"]);
  }

  {
    const dir = await mkdtemp(path.join(tmpdir(), "paseo-sideboard-images-"));
    try {
      const named = path.join(dir, "named.png");
      const second = path.join(dir, "second.png");
      const guide = path.join(dir, "guide.svg");
      const upload = path.join(dir, "upload.jpg");
      const fallback = path.join(dir, "fallback.webp");
      const outOfRange = path.join(dir, "out-of-range.webp");
      for (const file of [named, second, guide, upload, fallback, outOfRange]) {
        await writeFile(file, "image");
      }
      const entries = [
        {
          timestamp: T0,
          item: {
            type: "tool_call",
            status: "completed",
            callId: "c1",
            detail: { type: "plain_text", text: `Saved ${named} and ${second}` },
          },
        },
        {
          timestamp: T0,
          item: {
            type: "assistant_message",
            messageId: "tool-image:c1:0",
            text: `![Image](file://${path.join(dir, "att.webp")})`,
          },
        },
        {
          timestamp: T1,
          item: {
            type: "assistant_message",
            messageId: "tool-image:c1:1",
            text: `![Image](file://${path.join(dir, "att.webp")})`,
          },
        },
        {
          timestamp: T1,
          item: {
            type: "tool_call",
            status: "completed",
            callId: "c2",
            detail: { type: "read", filePath: guide },
          },
        },
        {
          timestamp: T1,
          item: {
            type: "tool_call",
            status: "completed",
            callId: "c3",
            detail: { type: "read", filePath: second },
          },
        },
        {
          timestamp: T1,
          item: { type: "user_message", images: [{ path: upload }] },
        },
        {
          timestamp: T1,
          item: { type: "assistant_message", text: `See \`${second}\` and missing.png` },
        },
        {
          timestamp: T1,
          item: {
            type: "assistant_message",
            messageId: "tool-image:c9:0",
            text: `![Image](file://${fallback})`,
          },
        },
        {
          timestamp: T1,
          item: {
            type: "assistant_message",
            messageId: "tool-image:c1:9",
            text: `![Image](file://${outOfRange})`,
          },
        },
        {
          timestamp: T1,
          item: {
            type: "tool_call",
            status: "failed",
            callId: "c4",
            detail: { type: "read", filePath: path.join(dir, "missing.png") },
          },
        },
      ];
      const contexts = collectToolCallImageContexts(entries, dir);
      assert.deepEqual(contexts.get("c1")?.outputImagePaths, [named, second]);
      assert.equal(contexts.get("c2")?.filePath, guide);
      const images = await collectImageEntries(entries, { cwd: dir, toolCalls: contexts });
      const byPath = new Map(images.map((image) => [image.path, image]));
      const merged = mergeImages(
        new Map([[named, { path: named, name: "named.png", directory: dir, relativePath: "named.png", sources: ["mentioned"], lastActivityAt: T0 }]]),
        [{ path: named, name: "named.png", directory: dir, relativePath: "named.png", sources: ["tool"], lastActivityAt: T1 }],
      );
      assert.deepEqual(serializeImages(merged), [
        { path: named, name: "named.png", directory: dir, relativePath: "named.png", sources: ["mentioned", "tool"], lastActivityAt: T1 },
      ]);
      assert.equal(byPath.size, 6);
      assert.equal(byPath.get(named)?.relativePath, "named.png");
      assert.deepEqual(byPath.get(named)?.sources, ["mentioned"]);
      assert.deepEqual(byPath.get(second)?.sources, ["mentioned", "tool"]);
      assert.deepEqual(byPath.get(guide)?.sources, ["tool"]);
      assert.deepEqual(byPath.get(upload)?.sources, ["uploaded"]);
      assert.deepEqual(byPath.get(fallback)?.sources, ["mentioned"]);
      assert.deepEqual(byPath.get(outOfRange)?.sources, ["mentioned"]);
      assert.equal(byPath.get(second)?.name, "second.png");
      assert.equal(byPath.get(second)?.directory, dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  {
    const dir = await mkdtemp(path.join(tmpdir(), "paseo-sideboard-image-rpc-"));
    try {
      const shot = path.join(dir, "shot.png");
      const large = path.join(dir, "large.png");
      await writeFile(shot, Buffer.from([1, 2, 3]));
      await writeFile(large, Buffer.alloc(5 * 1024 * 1024 + 1));
      const handle: SideboardAgentHandle = {
        cwd: dir,
        workspaceId: "ws-image",
        refresh: async () => ({ agent: { cwd: dir, workspaceId: "ws-image" } }),
        timeline: {
          refetch: async () => ({
            entries: [
              {
                timestamp: T0,
                item: {
                  type: "assistant_message",
                  text: `![Image](file://${shot}) and ![Large](file://${large})`,
                },
              },
            ],
            hasOlder: false,
            startCursor: null,
          }),
        },
      };
      const paseo: SideboardPaseoApi = {
        agents: { ref: () => handle },
        workspaces: { ref: () => ({ refresh: async () => null }) },
      };
      const registry = new SideboardIndexRegistry(async () => null, async () => null);
      const ready = Promise.withResolvers<void>();
      const stop = registry.watch("agent-image", paseo, () => ready.resolve());
      await ready.promise;
      assert.deepEqual(await registry.image("agent-image", shot), {
        ok: true,
        dataUrl: `data:image/png;base64,${Buffer.from([1, 2, 3]).toString("base64")}`,
      });
      assert.deepEqual(await registry.image("agent-image", "/tmp/nope.png"), {
        ok: false,
        error: "Image is not in this sideboard",
      });
      assert.deepEqual(await registry.image("agent-image", large), {
        ok: false,
        error: "Image is too large to preview",
      });
      assert.deepEqual(await registry.image("unknown-agent", shot), {
        ok: false,
        error: "No sideboard is open for this chat",
      });
      stop();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  {
    const items = ["a", "b", "c", "d", "e", "f", "g", "h"];
    assert.equal(SECTION_LIMIT, 6);
    assert.deepEqual(sectionItems(items, false), items.slice(0, 6));
    assert.deepEqual(sectionItems(items, true), items);
    assert.deepEqual(sectionItems(items.slice(0, 3), false), items.slice(0, 3));
  }

  {
    const text = [
      "See [the guide](https://developer.mozilla.org/en-US/docs/Web/CSS/gap?utm_source=x#top) and https://example.com.",
      "PR https://github.com/rstacruz/paseo-plugin-sideboard/pull/42 and issue https://github.com/rstacruz/paseo-plugin-sideboard/issues/5.",
      "Ticket https://linear.app/acme/issue/DEV-123/language-fix and image https://example.com/shot.png.",
      "Code `curl https://ignored.example/tool` and `[fake](https://ignored.example/markdown)` and a fence:",
      "```sh",
      "curl https://ignored.example/fenced [fenced](https://ignored.example/fenced-link)",
      "```",
      "Dev server http://localhost:5173/preview?x=1 and repeat https://example.com/#frag.",
    ].join(" ");
    assert.deepEqual(extractLinkMentions(text), [
      {
        url: "https://developer.mozilla.org/en-US/docs/Web/CSS/gap",
        host: "developer.mozilla.org",
        path: "/en-US/docs/Web/CSS/gap",
        title: "the guide",
      },
      { url: "https://example.com/", host: "example.com", path: "", title: null },
      {
        url: "http://localhost:5173/preview?x=1",
        host: "localhost:5173",
        path: "/preview",
        title: null,
      },
    ]);

    assert.deepEqual(
      extractLinkMentions(
        "**See [the guide](https://example.com/guide)** and *https://example.com/italic* " +
          "and ~~https://example.com/struck~~ and _https://example.com/under_.",
      ),
      [
        { url: "https://example.com/guide", host: "example.com", path: "/guide", title: "the guide" },
        { url: "https://example.com/italic", host: "example.com", path: "/italic", title: null },
        { url: "https://example.com/struck", host: "example.com", path: "/struck", title: null },
        { url: "https://example.com/under", host: "example.com", path: "/under", title: null },
      ],
    );

    assert.deepEqual(
      extractLinkMentions(
        [
          "Read [**Scoring** and `scoring.ts`](https://example.com/scoring) first.",
          "[here](https://example.com/generic) and [`file.ts`](https://example.com/file).",
          "[https://example.com/raw-label](https://example.com/labelled).",
          "Bare https://example.com/raw then [Explicit title](https://example.com/raw).",
        ].join(" "),
      ),
      [
        {
          url: "https://example.com/scoring",
          host: "example.com",
          path: "/scoring",
          title: "Scoring and scoring.ts",
        },
        { url: "https://example.com/generic", host: "example.com", path: "/generic", title: null },
        { url: "https://example.com/file", host: "example.com", path: "/file", title: "file.ts" },
        { url: "https://example.com/labelled", host: "example.com", path: "/labelled", title: null },
        { url: "https://example.com/raw", host: "example.com", path: "/raw", title: "Explicit title" },
      ],
    );

    const entries = [
      { timestamp: T0, item: { type: "user_message", text: "look at https://example.com/a" } },
      {
        timestamp: T1,
        item: { type: "assistant_message", text: "and https://example.com/a plus https://b.example/x." },
      },
      { timestamp: T1, item: { type: "tool_call", status: "completed", callId: "c", detail: { output: "https://ignored.example/tool" } } },
    ];
    const collected = collectLinkMentions(entries);
    assert.equal(collected.length, 3);
    const merged = mergeLinks(new Map(), collected);
    assert.deepEqual(serializeLinks(merged), [
      { url: "https://b.example/x", host: "b.example", path: "/x", title: null, lastActivityAt: T1 },
      { url: "https://example.com/a", host: "example.com", path: "/a", title: null, lastActivityAt: T1 },
    ]);

    const labelled = collectLinkMentions([
      {
        timestamp: T0,
        item: { type: "assistant_message", text: "See [Example A](https://example.com/a)." },
      },
      {
        timestamp: T1,
        item: { type: "assistant_message", text: "Also https://example.com/a and https://b.example/x." },
      },
    ]);
    assert.deepEqual(serializeLinks(mergeLinks(new Map(), labelled)), [
      { url: "https://b.example/x", host: "b.example", path: "/x", title: null, lastActivityAt: T1 },
      {
        url: "https://example.com/a",
        host: "example.com",
        path: "/a",
        title: "Example A",
        lastActivityAt: T1,
      },
    ]);
  }

  console.log("sideboard tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
