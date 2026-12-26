import { trimUrl } from "./url";

export type PullRequestForge =
  | "github"
  | "gitlab"
  | "bitbucket"
  | "gitea"
  | "forgejo"
  | "codeberg"
  | "azure"
  | "unknown";

export interface ForgeInfo {
  forge: PullRequestForge;
  label: string;
  prefix: "#" | "!";
  noun: "pull request" | "merge request";
}

export const FORGE_INFO: Record<PullRequestForge, ForgeInfo> = {
  github: { forge: "github", label: "GitHub", prefix: "#", noun: "pull request" },
  gitlab: { forge: "gitlab", label: "GitLab", prefix: "!", noun: "merge request" },
  bitbucket: { forge: "bitbucket", label: "Bitbucket", prefix: "#", noun: "pull request" },
  gitea: { forge: "gitea", label: "Gitea", prefix: "#", noun: "pull request" },
  forgejo: { forge: "forgejo", label: "Forgejo", prefix: "#", noun: "pull request" },
  codeberg: { forge: "codeberg", label: "Codeberg", prefix: "#", noun: "pull request" },
  azure: { forge: "azure", label: "Azure DevOps", prefix: "#", noun: "pull request" },
  unknown: { forge: "unknown", label: "", prefix: "#", noun: "pull request" },
};

const CLOUD_FORGE: Record<string, PullRequestForge> = {
  "github.com": "github",
  "gitlab.com": "gitlab",
  "bitbucket.org": "bitbucket",
  "gitea.com": "gitea",
  "codeberg.org": "codeberg",
  "dev.azure.com": "azure",
};

export interface PullRequestRef {
  url: string;
  forge: PullRequestForge;
  forgeLabel: string;
  prefix: "#" | "!";
  projectPath: string | null;
  number: number | null;
}

export interface PullRequestReferenceInput {
  url: string;
  prefix: string;
  number: number | null;
  projectPath: string | null;
  forgeLabel: string;
}

/** Display reference such as `acme/mobile-app #128`, falling back to the URL. */
export function pullRequestReference(entry: PullRequestReferenceInput) {
  const number = entry.number === null ? "" : `${entry.prefix}${entry.number}`;
  const repo = entry.projectPath ?? entry.forgeLabel;
  return `${repo}${number ? ` ${number}` : ""}`.trim() || entry.url;
}

export function forgeInfoFor(id: string) {
  if (!Object.hasOwn(FORGE_INFO, id)) return null;
  return FORGE_INFO[id as PullRequestForge];
}

function positiveInt(value: string | undefined) {
  if (!value || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Lowercase the host and strip fragment, query, and trailing slash. */
export function canonicalPullRequestUrl(raw: string) {
  const value = trimUrl(raw);
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!url.hostname) return null;
  const pathname = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${pathname}`;
}

/** Parse a GitHub/GitLab/Bitbucket/Gitea/Codeberg/Azure/pull-request URL; null for issues and non-PR links. */
export function parsePullRequestUrl(raw: string) {
  const canonical = canonicalPullRequestUrl(raw);
  if (!canonical) return null;
  const url = new URL(canonical);
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const cloudForge = CLOUD_FORGE[host] ?? (host.endsWith(".visualstudio.com") ? "azure" : null);
  const segments: string[] = [];
  for (const part of url.pathname.split("/")) {
    if (!part) continue;
    try {
      segments.push(decodeURIComponent(part));
    } catch {
      segments.push(part);
    }
  }

  const build = (patternForge: PullRequestForge, projectPath: string | null, number: number) => {
    const forge = cloudForge === patternForge ? patternForge : "unknown";
    const info = FORGE_INFO[forge];
    const prefix: "#" | "!" = patternForge === "gitlab" ? "!" : "#";
    return {
      url: canonical,
      forge,
      forgeLabel: info.label || host,
      prefix,
      projectPath,
      number,
    };
  };

  // GitLab: /group/subgroup/project/-/merge_requests/42
  for (let index = 0; index < segments.length; index += 1) {
    if (segments[index] !== "-" || segments[index + 1] !== "merge_requests") continue;
    const number = positiveInt(segments[index + 2]);
    if (number === null || index < 2) return null;
    return build("gitlab", segments.slice(0, index).join("/") || null, number);
  }

  // Azure DevOps: /org/project/_git/repo/pullrequest/12 (or *.visualstudio.com/project/_git/repo/pullrequest/12)
  const gitIndex = segments.indexOf("_git");
  if (gitIndex >= 0) {
    const prIndex = segments.findIndex((segment, index) => index > gitIndex && segment === "pullrequest");
    if (prIndex >= 0) {
      const number = positiveInt(segments[prIndex + 1]);
      const repo = segments[gitIndex + 1] ?? "";
      const projectPath = [...segments.slice(0, gitIndex), repo].filter(Boolean).join("/") || null;
      if (number === null) return null;
      return build("azure", projectPath, number);
    }
  }

  // Bitbucket: /workspace/repo/pull-requests/9
  for (let index = 2; index < segments.length; index += 1) {
    if (segments[index] !== "pull-requests") continue;
    const number = positiveInt(segments[index + 1]);
    if (number === null) return null;
    return build("bitbucket", segments.slice(0, index).join("/"), number);
  }

  // Gitea / Forgejo / Codeberg: /owner/repo/pulls/7
  for (let index = 2; index < segments.length; index += 1) {
    if (segments[index] !== "pulls") continue;
    const number = positiveInt(segments[index + 1]);
    if (number === null) return null;
    const patternForge: PullRequestForge =
      cloudForge === "codeberg" || cloudForge === "gitea" || cloudForge === "github"
        ? cloudForge
        : "unknown";
    return build(patternForge, segments.slice(0, index).join("/"), number);
  }

  // GitHub / GitHub Enterprise: /owner/repo/pull/88 (or noncanonical /pulls/88)
  for (let index = 2; index < segments.length; index += 1) {
    if (segments[index] !== "pull" && segments[index] !== "pulls") continue;
    const number = positiveInt(segments[index + 1]);
    if (number === null) return null;
    return build("github", segments.slice(0, index).join("/"), number);
  }

  return null;
}

/** Extract canonical pull-request/MR links from one assistant message's Markdown text. */
export function extractPullRequestMentions(text: string) {
  const out: PullRequestRef[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) {
    const ref = parsePullRequestUrl(match[0]);
    if (!ref || seen.has(ref.url)) continue;
    seen.add(ref.url);
    out.push(ref);
  }
  return out;
}
