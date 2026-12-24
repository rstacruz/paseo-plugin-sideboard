import { defineRpc, defineSettings, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

export const docEntrySchema = z.object({
  path: z.string(),
  name: z.string(),
  directory: z.string(),
  relativePath: z.string().nullable().default(null),
  kind: z.enum(["markdown", "html"]),
  title: z.string().nullable(),
  sources: z.array(z.enum(["mentioned", "written"])),
  lastActivityAt: z.string(),
});
export type DocEntry = z.output<typeof docEntrySchema>;

export const pullRequestStateSchema = z.enum(["open", "draft", "merged", "closed", "unknown"]);
export type PullRequestState = z.output<typeof pullRequestStateSchema>;

export const pullRequestEntrySchema = z.object({
  url: z.string(),
  forge: z.string(),
  forgeLabel: z.string(),
  prefix: z.string(),
  number: z.number().nullable(),
  title: z.string().nullable(),
  projectPath: z.string().nullable(),
  state: pullRequestStateSchema,
  sources: z.array(z.enum(["mentioned", "workspace"])),
  lastActivityAt: z.string(),
});
export type PullRequestEntry = z.output<typeof pullRequestEntrySchema>;

export const ticketProviderSchema = z.enum(["linear", "github"]);
export type TicketProvider = z.output<typeof ticketProviderSchema>;

export const ticketStateSchema = z.enum([
  "open",
  "in_progress",
  "done",
  "canceled",
  "closed",
  "unknown",
]);
export type TicketState = z.output<typeof ticketStateSchema>;

export const imageSourceSchema = z.enum(["mentioned", "tool", "uploaded"]);
export type ImageSource = z.output<typeof imageSourceSchema>;

export const imageEntrySchema = z.object({
  path: z.string(),
  name: z.string(),
  directory: z.string(),
  relativePath: z.string().nullable().default(null),
  sources: z.array(imageSourceSchema),
  lastActivityAt: z.string(),
});
export type ImageEntry = z.output<typeof imageEntrySchema>;

export const imagesViewSchema = z.enum(["list", "grid"]);
export type ImagesView = z.output<typeof imagesViewSchema>;

export const linkEntrySchema = z.object({
  url: z.string(),
  host: z.string(),
  path: z.string(),
  title: z.string().nullable(),
  lastActivityAt: z.string(),
});
export type LinkEntry = z.output<typeof linkEntrySchema>;

export const ticketEntrySchema = z.object({
  provider: ticketProviderSchema,
  url: z.string(),
  identifier: z.string(),
  title: z.string().nullable(),
  state: ticketStateSchema,
  stateLabel: z.string().nullable(),
  sources: z.array(z.enum(["mentioned"])),
  lastActivityAt: z.string(),
});
export type TicketEntry = z.output<typeof ticketEntrySchema>;

export const sideboardWatch = defineSubscription({
  name: "sideboard.watch",
  input: z.object({ agentId: z.string() }),
  event: z.object({
    type: z.literal("snapshot"),
    files: z.array(docEntrySchema),
    images: z.array(imageEntrySchema),
    pullRequests: z.array(pullRequestEntrySchema),
    tickets: z.array(ticketEntrySchema),
    links: z.array(linkEntrySchema),
  }),
});

export const sideboardRefresh = defineRpc({
  name: "sideboard.refresh",
  input: z.object({ agentId: z.string() }),
  output: z.object({ ok: z.boolean() }),
});

export const sideboardImage = defineRpc({
  name: "sideboard.image",
  input: z.object({ agentId: z.string(), path: z.string() }),
  output: z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), dataUrl: z.string() }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});

/** Per-device sideboard preferences: removed paths/URLs and pinned item keys keyed by agent id. */
export const sideboardPrefsSchema = z.object({
  removed: z.record(z.string(), z.array(z.string())).default({}),
  removedPullRequests: z.record(z.string(), z.array(z.string())).default({}),
  removedImages: z.record(z.string(), z.array(z.string())).default({}),
  removedLinks: z.record(z.string(), z.array(z.string())).default({}),
  removedTickets: z.record(z.string(), z.array(z.string())).default({}),
  pinned: z.record(z.string(), z.array(z.string())).default({}),
  imagesView: imagesViewSchema.default("grid"),
});
export type SideboardPrefs = z.output<typeof sideboardPrefsSchema>;
export const sideboardPrefsSettings = defineSettings({
  id: "preferences",
  scope: "device",
  version: 1,
  schema: sideboardPrefsSchema,
});
