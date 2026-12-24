/**
 * Generates demo/sideboard-demo.html and demo/catalogue.html from one fixture.
 *
 * The fixture entries are typed with the real contract schemas and the
 * rendering uses the real shared helpers (sectionItems, pinnedFirst,
 * formatRelativeTime), so caps, ordering, and timestamps cannot drift from
 * the plugin. Panel markup and CSS are still a parallel HTML rendering of
 * the React Native panel (host theme tokens are not defined in this repo);
 * test/demo.test.ts guards the visible labels against client/sideboard-panel.tsx.
 *
 * Run: npx tsx demo/render.ts   (rewrites both HTML files)
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  DocEntry,
  ImageEntry,
  LinkEntry,
  PullRequestEntry,
  TicketEntry,
} from "../shared/contract";
import { simplifiedLinkUrl } from "../shared/links";
import {
  filePinKey,
  imagePinKey,
  linkPinKey,
  pinnedFirst,
} from "../shared/pins";
import { SECTION_LIMIT, sectionItems } from "../shared/sections";
import { formatRelativeTime } from "../shared/time";

/** Fixed "now" so generated pages and PNG renders are deterministic. */
export const NOW = Date.parse("2026-12-23T12:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const DOCS = "~/projects/mobile-app/docs";
const docPath = (name: string) => `/home/user/projects/mobile-app/docs/${name}`;
const imagePath = (name: string) => `/home/user/projects/mobile-app/design/${name}`;

export const fixture = {
  pullRequests: [
    {
      url: "https://github.com/acme/mobile-app/pull/128",
      forge: "github",
      forgeLabel: "GitHub",
      prefix: "#",
      number: 128,
      title: "fix: align sidebar icons and spacing",
      projectPath: "acme/mobile-app",
      state: "open",
      sources: ["mentioned"],
      lastActivityAt: ago(2 * HOUR),
    },
    {
      url: "https://github.com/acme/mobile-app/pull/131",
      forge: "github",
      forgeLabel: "GitHub",
      prefix: "#",
      number: 131,
      title: "feat: add image thumbnails to the sidebar",
      projectPath: "acme/mobile-app",
      state: "merged",
      sources: ["mentioned"],
      lastActivityAt: ago(26 * HOUR),
    },
  ] as PullRequestEntry[],
  tickets: [
    {
      provider: "linear",
      url: "https://linear.app/acme/issue/MOB-482",
      identifier: "MOB-482",
      title: "Fix flaky login redirect test",
      state: "in_progress",
      stateLabel: "In Progress",
      sources: ["mentioned"],
      lastActivityAt: ago(3 * HOUR),
    },
    {
      provider: "github",
      url: "https://github.com/acme/mobile-app/issues/57",
      identifier: "acme/mobile-app #57",
      title: "Design settings empty state",
      state: "open",
      stateLabel: "Open",
      sources: ["mentioned"],
      lastActivityAt: ago(50 * HOUR),
    },
  ] as TicketEntry[],
  files: [
    { name: "api-design.md", title: "API design", ms: 1 * HOUR },
    { name: "onboarding-guide.md", title: "Onboarding guide", ms: 1 * HOUR },
    { name: "release-checklist.md", title: "Release checklist", ms: 4 * HOUR },
    { name: "architecture.md", title: "Architecture overview", ms: 24 * HOUR },
    { name: "testing-strategy.md", title: "Testing strategy", ms: 50 * HOUR },
    { name: "accessibility-audit.md", title: "Accessibility audit", ms: 74 * HOUR },
    { name: "roadmap-2027.md", title: "Roadmap 2027", ms: 98 * HOUR },
    { name: "support-playbook.md", title: null, ms: 122 * HOUR },
  ].map(
    ({ name, title, ms }): DocEntry => ({
      path: docPath(name),
      name,
      directory: DOCS,
      relativePath: `docs/${name}`,
      kind: "markdown",
      title,
      sources: ["mentioned"],
      lastActivityAt: ago(ms),
    }),
  ),
  images: [
    { name: "onboarding-screen.png", ms: 33 * MINUTE },
    { name: "settings-dark.png", ms: 33 * MINUTE },
    { name: "profile-header.png", ms: 29 * MINUTE },
    { name: "chart-weekly.png", ms: 29 * MINUTE },
    { name: "dashboard-overview.png", ms: 33 * MINUTE },
    { name: "empty-state.png", ms: 23 * MINUTE },
    ...Array.from({ length: 14 }, (_, i) => ({
      name: `screenshot-${7 + i}.png`,
      ms: (i + 2) * HOUR,
    })),
  ].map(
    ({ name, ms }): ImageEntry => ({
      path: imagePath(name),
      name,
      directory: "~/projects/mobile-app/design",
      relativePath: `design/${name}`,
      sources: ["tool"],
      lastActivityAt: ago(ms),
    }),
  ),
  links: [
    {
      url: "https://developer.mozilla.org/en-US/docs/Web/CSS/gap",
      host: "developer.mozilla.org",
      path: "/en-US/docs/Web/CSS/gap",
      title: "CSS gap",
      lastActivityAt: ago(2 * HOUR),
    },
    {
      url: "https://react.dev/learn",
      host: "react.dev",
      path: "/learn",
      title: "Learn React",
      lastActivityAt: ago(5 * HOUR),
    },
    {
      url: "https://nodejs.org/en/docs",
      host: "nodejs.org",
      path: "/en/docs",
      title: null,
      lastActivityAt: ago(28 * HOUR),
    },
    {
      url: "https://www.typescriptlang.org/docs/handbook/intro.html",
      host: "www.typescriptlang.org",
      path: "/docs/handbook/intro.html",
      title: "TypeScript Handbook",
      lastActivityAt: ago(52 * HOUR),
    },
    {
      url: "https://developer.mozilla.org/en-US/docs/Web/CSS/grid",
      host: "developer.mozilla.org",
      path: "/en-US/docs/Web/CSS/grid",
      title: "CSS grid",
      lastActivityAt: ago(76 * HOUR),
    },
    {
      url: "https://linear.app/docs",
      host: "linear.app",
      path: "/docs",
      title: null,
      lastActivityAt: ago(100 * HOUR),
    },
    {
      url: "https://stripe.com/docs/payments",
      host: "stripe.com",
      path: "/docs/payments",
      title: "Stripe payments",
      lastActivityAt: ago(124 * HOUR),
    },
    {
      url: "https://vercel.com/docs/deployments/overview",
      host: "vercel.com",
      path: "/docs/deployments/overview",
      title: null,
      lastActivityAt: ago(148 * HOUR),
    },
    {
      url: "https://github.com/features/actions",
      host: "github.com",
      path: "/features/actions",
      title: "GitHub Actions",
      lastActivityAt: ago(172 * HOUR),
    },
  ] as LinkEntry[],
  pinned: new Set([
    filePinKey(docPath("api-design.md")),
    linkPinKey("https://developer.mozilla.org/en-US/docs/Web/CSS/gap"),
  ]),
};

type Fixture = typeof fixture;

const esc = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const timeLabel = (iso: string) => formatRelativeTime(iso, NOW) ?? "";

const ICONS = {
  refresh:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg>',
  dots: (size: number) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`,
  gitBranch:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><line x1="6" y1="9" x2="6" y2="21"/></svg>',
  ticket:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/></svg>',
  file: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
  pin: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.6a2 2 0 0 1-1 1.7V15h8v-2.7a2 2 0 0 1-1-1.7L14 5h1V3H9v2h1z"/></svg>',
  link: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  listView:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
  gridView:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg>',
  bookOpen: (size: number, strokeWidth = 2) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`,
};

const pinHtml = (pinned: boolean) =>
  pinned ? `<span class="pin">${ICONS.pin}</span>` : "";

/** Mirrors pullRequestStatus() labels in client/sideboard-panel.tsx. */
const PR_PILL: Record<PullRequestEntry["state"], string | null> = {
  open: "Open",
  draft: "Draft",
  merged: "Merged",
  closed: "Closed",
  unknown: null,
};

function prCard(entry: PullRequestEntry) {
  const reference = `${entry.projectPath ?? entry.forgeLabel} #${entry.number ?? ""}`.trim();
  const pill = PR_PILL[entry.state];
  return `<article class="card">
            <div class="top">
              <span class="badge-ic ${esc(entry.state)}">${ICONS.gitBranch}</span>
              ${pill ? `<span class="pill ${esc(entry.state)}">${pill}</span>` : ""}
              <span class="time">${timeLabel(entry.lastActivityAt)}</span>
              <button class="menu-btn" type="button">${ICONS.dots(15)}</button>
            </div>
            <h3>${esc(entry.title ?? reference)}</h3>
            <p class="ref">${esc(reference)}</p>
          </article>`;
}

/** Ticket icon colors mirror ticketStatus() in client/sideboard-panel.tsx. */
const TICKET_COLOR: Record<TicketEntry["state"], string> = {
  open: "var(--accent)",
  in_progress: "var(--amber)",
  done: "var(--green)",
  canceled: "var(--muted)",
  closed: "var(--muted)",
  unknown: "var(--muted)",
};

function ticketRow(entry: TicketEntry) {
  const color = TICKET_COLOR[entry.state];
  const status =
    entry.state === "unknown"
      ? ""
      : ` · <span class="st" style="color:${color}">${esc(entry.stateLabel ?? entry.state)}</span>`;
  return `<div class="row">
      <span class="ic" style="color:${color}">${ICONS.ticket}</span>
      <div class="main"><div class="t1"><span class="title">${esc(entry.title ?? entry.identifier)}</span><span class="time">${timeLabel(entry.lastActivityAt)}</span></div><div class="sub">${esc(entry.identifier)}${status}</div></div>
    </div>`;
}

function fileRow(entry: DocEntry, pinned: boolean) {
  const subs = entry.title
    ? `<div class="sub">${esc(entry.name)}</div><div class="sub">${esc(entry.directory)}</div>`
    : `<div class="sub">${esc(entry.directory)}</div>`;
  return `<div class="row">
      <span class="ic">${ICONS.file}</span>
      <div class="main"><div class="t1"><span class="title">${esc(entry.title ?? entry.name)}</span>${pinHtml(pinned)}<span class="time">${timeLabel(entry.lastActivityAt)}</span></div>${subs}</div>
    </div>`;
}

const THUMB_KINDS = ["diagram-dark", "diagram-dark", "page-light", "code", "diagram-dark", "page-light"] as const;

function imageTile(entry: ImageEntry, index: number, pinned: boolean) {
  const kind = THUMB_KINDS[index % THUMB_KINDS.length];
  const inner =
    kind === "code"
      ? `<span class="code-lines"><i></i><i></i><i></i><i></i></span>`
      : kind === "page-light"
        ? `<span class="page-lines"><i></i><i></i><i></i><i></i></span>`
        : `<span class="diagram"></span>`;
  const thumbClass = kind === "code" ? "thumb" : kind === "page-light" ? "thumb light" : "thumb dark";
  return `<div class="tile"><div class="${thumbClass}">${inner}<button class="menu-btn" type="button">${ICONS.dots(14)}</button></div><div class="cap"><span class="name">${esc(entry.name)}</span>${pinHtml(pinned)}<span class="time">${timeLabel(entry.lastActivityAt)}</span></div></div>`;
}

function linkRow(entry: LinkEntry, pinned: boolean) {
  const title = entry.title ?? entry.host;
  const subtitle = entry.title ? simplifiedLinkUrl(entry) : entry.path;
  return `<div class="row">
      <span class="ic">${ICONS.link}</span>
      <div class="main"><div class="t1"><span class="title">${esc(title)}</span>${pinHtml(pinned)}<span class="time">${timeLabel(entry.lastActivityAt)}</span></div><div class="sub">${esc(subtitle)}</div></div>
    </div>`;
}

interface SectionSpec<T> {
  readonly shown: readonly T[];
  readonly total: number;
  readonly expanded?: boolean;
  /** Links only: collapsed behind "Show links (N)", pinned rows visible. */
  readonly collapsed?: boolean;
}

interface PanelSpec {
  readonly pullRequests: SectionSpec<PullRequestEntry>;
  readonly tickets: SectionSpec<TicketEntry>;
  readonly files: SectionSpec<DocEntry>;
  readonly images: SectionSpec<ImageEntry>;
  readonly links: SectionSpec<LinkEntry>;
}

const expando = (spec: SectionSpec<unknown>) =>
  spec.total <= SECTION_LIMIT
    ? ""
    : spec.expanded
      ? `<button class="showmore" type="button">Show less</button>`
      : `<button class="showmore" type="button">Show more (${spec.total - spec.shown.length})</button>`;

function sectionHead(title: string, trailing = "") {
  return `<div class="section-head"><p class="section-title">${title}</p>${trailing}</div>`;
}

export function renderPanel(fx: Fixture, spec: PanelSpec) {
  const isPinned = (key: string) => fx.pinned.has(key);
  const imagesToggle = `<div class="toggle"><button type="button" aria-pressed="false">${ICONS.listView}</button><button type="button" aria-pressed="true">${ICONS.gridView}</button></div>`;
  const linksHidden = spec.links.total - spec.links.shown.length;
  // Empty sections are hidden, matching the panel.
  const sections: string[] = [];
  if (spec.pullRequests.shown.length > 0) {
    sections.push(`${sectionHead("Pull requests")}
    <div class="card-stack">
      ${spec.pullRequests.shown.map(prCard).join("\n      ")}
    </div>
    ${expando(spec.pullRequests)}`);
  }
  if (spec.tickets.shown.length > 0) {
    sections.push(`${sectionHead("Tickets")}
    ${spec.tickets.shown.map(ticketRow).join("\n    ")}
    ${expando(spec.tickets)}`);
  }
  if (spec.files.shown.length > 0) {
    sections.push(`${sectionHead("Files")}
    ${spec.files.shown.map((f) => fileRow(f, isPinned(filePinKey(f.path)))).join("\n    ")}
    ${expando(spec.files)}`);
  }
  if (spec.images.shown.length > 0) {
    sections.push(`${sectionHead("Images", imagesToggle)}
    <div class="grid">
      ${spec.images.shown.map((im, i) => imageTile(im, i, isPinned(imagePinKey(im.path)))).join("\n      ")}
    </div>
    ${expando(spec.images)}`);
  }
  if (spec.links.total > 0) {
    const footer = spec.links.collapsed
      ? linksHidden > 0
        ? `<button class="showmore" type="button">Show links (${linksHidden})</button>`
        : ""
      : expando(spec.links);
    sections.push(`${sectionHead("Links")}
    ${spec.links.shown.map((l) => linkRow(l, isPinned(linkPinKey(l.url)))).join("\n    ")}
    ${footer}`);
  }
  return `<div class="panel" role="img" aria-label="Sideboard panel showing pull request cards, tickets, files, an image thumbnail grid, and links">
    <div class="refresh">${ICONS.refresh}</div>
    ${sections.join("\n    ")}
  </div>`;
}

/** Collapsed-by-default spec used by the full demo page: real SECTION_LIMIT cap. */
function collapsedSpec(fx: Fixture) {
  const prs = pinnedFirst(fx.pullRequests, fx.pinned, (e) => `pr:${e.url}`);
  const tickets = pinnedFirst(fx.tickets, fx.pinned, (e) => `ticket:${e.url}`);
  const files = pinnedFirst(fx.files, fx.pinned, (e) => filePinKey(e.path));
  const images = pinnedFirst(fx.images, fx.pinned, (e) => imagePinKey(e.path));
  const links = pinnedFirst(fx.links, fx.pinned, (e) => linkPinKey(e.url));
  return {
    pullRequests: { shown: sectionItems(prs, false), total: prs.length },
    tickets: { shown: sectionItems(tickets, false), total: tickets.length },
    files: { shown: sectionItems(files, false), total: files.length },
    images: { shown: sectionItems(images, false), total: images.length },
    links: { shown: sectionItems(links, false), total: links.length },
  };
}

const PANEL_CSS = `
  :root {
    color-scheme: dark;
    --panel: #111114;
    --surface2: #1b1b1f;
    --border: #2a2a30;
    --fg: #f2f2f3;
    --muted: #9c9ca3;
    --accent: #7aa2f7;
    --green: #3fb68b;
    --green-bg: rgba(63, 182, 139, .14);
    --purple: #a371f7;
    --purple-bg: rgba(163, 113, 247, .14);
    --amber: #e3a008;
    --blue-bg: rgba(122, 162, 247, .14);
  }
  * { box-sizing: border-box; }
  .panel {
    width: 400px; background: var(--panel); border: 1px solid var(--border); border-radius: 14px;
    padding: 6px 0 14px; color: var(--fg);
  }
  .refresh { text-align: right; color: var(--muted); padding: 2px 14px 0; line-height: 0; }
  .section-head { display: flex; align-items: center; gap: 8px; padding: 10px 14px 6px; }
  .section-title { font-size: 12px; font-weight: 600; color: var(--muted); margin: 0; }
  .toggle { margin-left: auto; display: flex; gap: 2px; align-items: center; }
  .toggle button { width: 22px; height: 22px; border-radius: 5px; border: 0; cursor: pointer; display: grid; place-items: center; background: transparent; color: var(--muted); padding: 0; }
  .toggle button[aria-pressed="true"] { background: rgba(255,255,255,.10); color: var(--fg); }
  .card-stack { display: flex; flex-direction: column; gap: 8px; padding: 2px 12px 2px; }
  .card { background: var(--surface2); border: 1px solid var(--border); border-radius: 12px; padding: 12px; position: relative; }
  .card .top { display: flex; align-items: center; gap: 8px; }
  .card .top .menu-btn { position: static; margin-left: 8px; }
  .badge-ic { width: 26px; height: 26px; border-radius: 7px; flex: 0 0 26px; display: grid; place-items: center; color: var(--muted); }
  .badge-ic.open { background: var(--green-bg); color: var(--green); }
  .badge-ic.merged { background: var(--purple-bg); color: var(--purple); }
  .badge-ic.draft { background: rgba(156,156,163,.14); color: var(--muted); }
  .badge-ic.closed { background: rgba(248,81,73,.14); color: #f85149; }
  .pill { font-size: 11px; font-weight: 600; line-height: 14px; padding: 3px 8px; border-radius: 999px; }
  .pill.open { background: var(--green-bg); color: var(--green); }
  .pill.merged { background: var(--purple-bg); color: var(--purple); }
  .pill.draft { background: rgba(156,156,163,.14); color: var(--muted); }
  .pill.closed { background: rgba(248,81,73,.14); color: #f85149; }
  .time { margin-left: auto; font-size: 11px; color: var(--muted); flex: 0 0 auto; font-variant-numeric: tabular-nums; }
  .card h3 { font-size: 16px; line-height: 21px; font-weight: 600; margin: 8px 0 0; text-wrap: pretty; }
  .card .ref { font-size: 12px; line-height: 16px; color: var(--muted); margin: 3px 0 0; }
  .menu-btn { position: absolute; right: 6px; top: 6px; width: 26px; height: 26px; border-radius: 6px; display: grid; place-items: center; color: var(--muted); background: transparent; border: 0; cursor: pointer; padding: 0; }
  .row { display: flex; gap: 8px; padding: 6px 14px 7px; align-items: flex-start; position: relative; }
  .row .ic { width: 16px; height: 17px; flex: 0 0 16px; padding-top: 1px; color: var(--muted); }
  .row .main { min-width: 0; flex: 1; }
  .row .t1 { display: flex; align-items: center; gap: 6px; }
  .row .title { font-size: 13px; line-height: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; }
  .row .sub { font-size: 11px; line-height: 15px; color: var(--muted); margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row .sub .st { font-weight: 600; }
  .pin { color: var(--accent); flex: 0 0 auto; display: grid; place-items: center; }
  .showmore { display: block; background: none; border: 0; padding: 6px 14px 4px; color: var(--accent); font-size: 12px; font-weight: 600; cursor: pointer; text-align: left; font-family: inherit; }
  .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; padding: 2px 12px 4px; }
  .tile { min-width: 0; }
  .tile .thumb { aspect-ratio: 1; border-radius: 8px; border: 1px solid var(--border); position: relative; overflow: hidden; background-color: #141a2e; }
  .tile .thumb.dark { background: #101623; }
  .tile .thumb.light { background: #e8e6df; }
  .tile .menu-btn { right: 4px; top: auto; bottom: 4px; width: 24px; height: 24px; background: rgba(0,0,0,.45); color: #fff; }
  .tile .cap { display: flex; align-items: baseline; gap: 6px; padding-top: 3px; }
  .tile .cap .name { font-size: 12px; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; }
  .tile .cap .time { margin-left: 0; font-size: 11px; }
  .diagram { position: absolute; inset: 14% 12%; border: 1.5px solid rgba(150,180,255,.55); border-radius: 6px; }
  .diagram::before { content: ""; position: absolute; left: 12%; right: 12%; top: 30%; height: 12%; border: 1.5px solid rgba(150,180,255,.4); border-radius: 4px; }
  .diagram::after { content: ""; position: absolute; left: 12%; right: 38%; bottom: 18%; height: 12%; border: 1.5px solid rgba(150,180,255,.4); border-radius: 4px; }
  .code-lines { position: absolute; inset: 16% 14%; }
  .code-lines i { display: block; height: 7px; border-radius: 3px; background: rgba(122,162,247,.55); margin-bottom: 9px; }
  .code-lines i:nth-child(2) { width: 72%; background: rgba(63,182,139,.6); }
  .code-lines i:nth-child(3) { width: 86%; background: rgba(156,156,163,.5); }
  .code-lines i:nth-child(4) { width: 58%; }
  .page-lines { position: absolute; inset: 18% 16%; }
  .page-lines i { display: block; height: 6px; border-radius: 3px; background: rgba(70,70,60,.55); margin-bottom: 8px; }
  .page-lines i:first-child { width: 64%; height: 9px; background: rgba(50,50,45,.7); }
  .page-lines i:nth-child(3) { width: 80%; }
`;

export function renderDemoPage(fx: Fixture = fixture) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sideboard — demo UI</title>
<style>
  body {
    margin: 0; background: #080809; color: var(--fg);
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    -webkit-font-smoothing: antialiased;
    display: flex; flex-direction: column; align-items: center;
    padding: 24px 12px 28px;
  }
  .panel { width: min(400px, 100%); }
  .caption { margin: 14px 0 0; font-size: 11px; color: #5c5c64; }
${PANEL_CSS}
</style>
</head>
<body>
  ${renderPanel(fx, collapsedSpec(fx))}
  <p class="caption">Sideboard demo · illustrative contents · demo/sideboard-demo.html (generated by demo/render.ts)</p>
</body>
</html>
`;
}

const FRAME_CSS = `
  body { margin: 0; width: 1600px; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; -webkit-font-smoothing: antialiased; }
  .frame {
    width: 1600px; height: 1000px; position: relative; overflow: hidden;
    background-color: #0a0b0d;
    background-image:
      radial-gradient(circle, rgba(255, 255, 255, .05) 1px, transparent 1.4px),
      radial-gradient(1050px 760px at 76% 44%, #22262f 0%, #14161a 52%, #0a0b0d 100%);
    background-size: 26px 26px, auto;
    color: #f5f6f8;
  }
  .frame .copy { position: absolute; left: 140px; top: 50%; transform: translateY(-50%); width: 620px; }
  .eyebrow { display: flex; align-items: center; gap: 14px; font-size: 21px; }
  .eyebrow .tile-ic { width: 44px; height: 44px; border-radius: 12px; background: #22262f; border: 1px solid #333845; display: grid; place-items: center; color: #fff; flex: 0 0 auto; }
  .eyebrow strong { font-weight: 700; color: #ffffff; }
  .eyebrow span { color: #8b93a1; font-weight: 400; }
  .frame h2 { font-size: 66px; font-weight: 700; letter-spacing: -.025em; line-height: 1.04; margin: 28px 0 0; text-wrap: pretty; color: #f7f8fa; }
  .frame .lede { margin: 24px 0 0; font-size: 24px; line-height: 1.45; color: #9aa1ad; max-width: 560px; text-wrap: pretty; }
  .frame .shot { position: absolute; right: 120px; top: 50%; transform: translateY(-50%) scale(1.3); transform-origin: center right; }
  .frame .panel { border-radius: 18px; box-shadow: 0 40px 90px rgba(0, 0, 0, .55), 0 8px 24px rgba(0, 0, 0, .45); }
  .frame .showmore { margin: 0; }
`;

export function renderCataloguePage(fx: Fixture = fixture) {
  const ordered = {
    pullRequests: pinnedFirst(fx.pullRequests, fx.pinned, (e) => `pr:${e.url}`),
    tickets: pinnedFirst(fx.tickets, fx.pinned, (e) => `ticket:${e.url}`),
    files: pinnedFirst(fx.files, fx.pinned, (e) => filePinKey(e.path)),
    images: pinnedFirst(fx.images, fx.pinned, (e) => imagePinKey(e.path)),
    links: pinnedFirst(fx.links, fx.pinned, (e) => linkPinKey(e.url)),
  };
  const noLinks: SectionSpec<LinkEntry> = { shown: [], total: 0 };
  const takeFirst = (counts: Partial<Record<keyof typeof ordered, number>>) => {
    const slice = <T,>(items: readonly T[], key: keyof typeof ordered) => ({
      shown: items.slice(0, counts[key] ?? 0),
      total: items.length,
      expanded: (counts[key] ?? 0) >= items.length,
    });
    return {
      pullRequests: slice(ordered.pullRequests, "pullRequests"),
      tickets: slice(ordered.tickets, "tickets"),
      files: slice(ordered.files, "files"),
      images: slice(ordered.images, "images"),
      links: slice(ordered.links, "links"),
    };
  };

  const frames: { id: string; headline: string; sub: string; panel: PanelSpec }[] = [
    {
      id: "overview",
      headline: "Everything in this conversation, in one sidebar",
      sub: "Pull requests, tickets, files, images, and links from the chat, grouped in one panel.",
      panel: {
        ...takeFirst({ pullRequests: 1, tickets: 1, files: 2, images: 3 }),
        links: { shown: ordered.links.slice(0, 1), total: ordered.links.length },
      },
    },
    {
      id: "images",
      headline: "Screenshots and images, back in view",
      sub: "Thumbnails for every image the conversation touched, from tool results to uploads. Toggle to a list anytime.",
      panel: { ...takeFirst({ images: SECTION_LIMIT }), links: noLinks },
    },
    {
      id: "status",
      headline: "Pull requests and tickets, current at a glance",
      sub: "Titles and live status fetched on your machine with gh and the linear CLI. No credentials? The rows still work.",
      panel: { ...takeFirst({ pullRequests: SECTION_LIMIT, tickets: SECTION_LIMIT }), links: noLinks },
    },
    {
      id: "pin",
      headline: "Pin what matters. Collapse the rest.",
      sub: "Pinned rows stay on top in their section, remembered per device.",
      panel: {
        ...takeFirst({ files: SECTION_LIMIT }),
        links: { shown: ordered.links.slice(0, 2), total: ordered.links.length },
      },
    },
  ];

  const eyebrow = `<p class="eyebrow"><span class="tile-ic">${ICONS.bookOpen(24)}</span><strong>Sideboard</strong><span>sidebar panel for Paseo</span></p>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sideboard — catalogue frames</title>
<style>
${PANEL_CSS}
${FRAME_CSS}
</style>
</head>
<body>
${frames
  .map(
    (f) => `  <!-- Frame: ${f.id} -->
  <section class="frame" id="${f.id}">
    <div class="copy">
      ${eyebrow}
      <h2>${esc(f.headline)}</h2>
      <p class="lede">${esc(f.sub)}</p>
    </div>
    <div class="shot">
      ${renderPanel(fx, f.panel)}
    </div>
  </section>`,
  )
  .join("\n\n")}
</body>
</html>
`;
}

async function main() {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  await writeFile(path.join(dir, "sideboard-demo.html"), renderDemoPage());
  await writeFile(path.join(dir, "catalogue.html"), renderCataloguePage());
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
