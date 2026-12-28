# paseo-sideboard

Sideboard is a Paseo plugin that adds a sidebar panel listing pull requests, tickets, Markdown/HTML files, and images from the focused conversation, plus a host-wide artifacts catalog for bookmarking references to files, images, links, pull requests, and tickets.

![Sideboard panel demo](demo/sideboard-demo.png)

*Demo UI ([`demo/sideboard-demo.html`](demo/sideboard-demo.html)) with illustrative contents.*

## Install

Requires Paseo 0.22.4 or newer.

Install from a local checkout:

```sh
git clone https://github.com/rstacruz/paseo-plugin-sideboard.git ~/Dev/@rstacruz/paseo-plugin-sideboard
cd ~/Dev/@rstacruz/paseo-plugin-sideboard
npm install
paseo plugin install "$PWD"
paseo plugin reload paseo-sideboard
```

Or install an existing checkout:

```sh
paseo plugin install /path/to/paseo-plugin-sideboard
paseo plugin reload paseo-sideboard
```

Check that the plugin is running:

```sh
paseo plugin ls paseo-sideboard
```

Then open the Command Center in Paseo and run **Open Sideboard** (in a workspace) or **Sideboard: Open in sidebar** (in a chat).

## What it shows

- **Pull requests** — GitHub, GitLab, Bitbucket, Gitea, Forgejo, Codeberg, and Azure DevOps PR/MR URLs mentioned by the model, plus the current workspace's change request reported by Paseo. GitHub titles are fetched with `gh pr view`; each pull request shows as a card with a larger title (up to two lines) above `user/repo #1234` and a status pill. Other forges show the reference. Click a card to open it in your browser.
- **Tickets** — Linear tickets and GitHub issues mentioned by the model. Titles and states are fetched with the `linear` CLI (`linear issue view`) and `gh issue view`; rows show the title above the ticket identifier (for example `ENG-123` or `user/repo #123`) and a status label. Without configured CLI credentials, rows still show the identifier and open in your browser.
- **Files** — Markdown and HTML files mentioned by the model or written/edited by completed tool calls. Markdown rows use their first H1 heading as the title; HTML rows use their first `<title>` element, falling back to the first `<h1>`. Titled rows show the filename and directory on two subtext lines beneath; untitled files show the filename as the title and the directory as one subtext line. Paths under the home directory are shown with `~`. Click a row to open it in Paseo's file panel.
- **Images** — local image files from the conversation: screenshots and images rendered from tool results, images you uploaded, image files read or written by completed tool calls, and image paths mentioned by the model. Tool-result images are matched back to the named source file when the producing tool call reports it, and repeats of the same file collapse into one row. Rows show the filename and directory; click one to open it in Paseo's built-in image panel.

Use the **List / Thumbnail** toggle in the Images section header to switch between list rows and a grid of square thumbnails. The choice is remembered per device. Thumbnails load on demand; SVG files and images larger than 5 MB show an icon placeholder instead, and remain openable. Only local `png`, `jpg`, `jpeg`, `gif`, `webp`, and `svg` files are tracked; remote URLs and `data:` URIs are ignored.
- **Links** — generic http(s) web links mentioned by the model or pasted by you, collected in the last section and shown by default like the other sections, with the same six-entry cap. Rows show the Markdown link text above the simplified URL when a link has an explicit label, or the hostname above the URL path for bare links, and open in your browser. Pull request, ticket, and direct image URLs are excluded (they appear in their own sections), as are URLs inside code spans/fences and tool output. Tracking parameters (`utm_*`, `fbclid`, `gclid`) and fragments are stripped when deduplicating. Link labels come from the conversation; page titles are never fetched. Use **Show less** after expanding past six to collapse the section back to pinned links only.

Use the refresh button to rescan the chat and re-fetch GitHub PR and ticket metadata. Pull request cards show the state as a pill; the icon tile and pill are green for open, grey for draft, purple for merged, and red for closed. Ticket icons are colored by state: blue for open, amber for in progress, green for done, and muted for canceled or closed.

Use the three-dot button or right-click a row, pull request card, or image tile to copy, pin, unpin, bookmark an artifact, or remove it from the sideboard. File and image menus offer **Copy absolute path** and, for paths inside the agent's working directory, **Copy relative path**. Pull request, ticket, and link menus offer **Copy URL**, **Open in default browser**, and on desktop (Electron) **Open in Paseo** to view it in Paseo's built-in browser tab, so you can choose where each URL opens. The menu also offers **Bookmark artifact** (Bookmark icon) after Pin/Unpin, switching to **Remove bookmark** (BookmarkMinus icon) when that item is an active entry in the artifacts catalog. Archived catalog entries show **Bookmark artifact** again, and bookmarking one restores it to active; **Remove bookmark** archives the catalog entry rather than removing it permanently. Menu actions are grouped with separators. Pinned items stay in their section, sort above unpinned rows in that section, and show a small accent pin icon immediately to the left of the timestamp (or beside the thumbnail caption); bookmarked items show a blue Bookmark icon (`#4C8DFF`) alongside. Removed and pinned states are remembered per device. The three-dot button sits in the bottom-right corner of each row or tile and the top-right corner of each pull request card; image tiles and pull request cards always show it so it is tappable on touch devices, while list rows show it always on mobile and on hover on desktop.

Each section shows up to six entries by default (pinned entries first), with a **Show more (N)** button to expand it and **Show less** to collapse it again. Expansion is per section and resets when the panel is reopened.

Each row shows a compact relative timestamp at the top-right of the title line based on its last activity in the conversation (for example `just now`, `30m`, `2h`, `2d`, or a short date). Pinned rows place their pin icon immediately to the left of the timestamp, with the blue Bookmark icon beside it when the item is bookmarked.

## Artifacts

![Artifacts screen](assets/screenshot-artifacts.png)

**Artifacts** is a host-wide catalog of bookmarked references, reachable without a workspace. Bookmark a file, image, link, pull request, or ticket from its Sideboard menu with **Bookmark artifact**; the menu item becomes **Remove bookmark** once that item is an active catalog entry. Bookmarking the same item again refreshes its title and origin metadata while keeping the original added date. Bookmarking shows the toast **Bookmarked artifact** (or **Couldn't bookmark artifact** on failure), and **Remove bookmark** shows **Removed bookmark** (or **Couldn't remove bookmark**). Bookmarking never pins the item or changes sideboard removal state. **Remove bookmark** archives the catalog entry instead of removing it permanently: the catalog retains it as archived, and the source file is never touched. Bookmarking an archived entry restores it to active. Removing an item from Sideboard also leaves its artifact entry in place.

Open the global **Artifacts** screen from the **Artifacts** item in Paseo's sidebar header (whose badge counts active artifacts and hides at zero) or from the Command Center action **Artifacts: Open artifacts**. The sidebar item, Command Center entry, and screen empty indicator use the Bookmark icon. The screen header has no artifact count: on compact/mobile the title row is hidden because the top bar already says Artifacts, while the wide layout shows just the Artifacts title. The screen has search plus **Group by** (Date, Folder, Workspace) and **Sort** (Newest first, Oldest first, Title A–Z) controls, followed by a borderless, transparent filter icon that opens a compact popup with a **Show archived** toggle and the archived entry count. **Show archived** is off by default and hides archived entries; when on, archived cards appear in place with an **Archived** chip.

- **Folder** (default) groups files and images by their collapsed parent directory, headed **folder name** in parent path, and URL entries under **Links & references**.
- **Workspace** groups entries by origin workspace and project, or **No workspace**.
- **Date** groups entries by the calendar month they were added to artifacts.
- Search matches the title, path or URL, folder, workspace, project, and branch. Group and sort choices are remembered per device.

The screen lays out each group as a borderless shelf with a collapsible header (group icon, label, and right-aligned chevron). Entries appear as compact cards in a responsive grid inside each shelf; there is no separate detail pane. Each card shows a bare kind icon, a short source label (such as Markdown, HTML, PNG, GitHub, Linear, or a domain like webaim.org), the title, location metadata (workspace in folder grouping, folder in workspace grouping, both in date grouping, or workspace/project for URL entries), the relative time, and a top-right three-dot actions menu. The menu offers **Open in workspace** or **Open in new workspace** for files and images depending on whether the origin workspace is live, **Open in browser** for URL entries, and **Copy path** or **Copy URL**. Active entries also offer **Archive**; archived entries offer **Restore** and **Remove permanently…**. The menu closes after an action, on outside click, or on Escape.

Tapping a card opens the artifact directly: URL entries open in the default browser; files and images open in Paseo's file panel in the origin workspace when it is still live, or in an existing workspace at the saved workspace directory, otherwise in a hidden background workspace created there (falling back to the project root, or for older catalog entries the file's parent folder). There are no inline thumbnails, previews, or expanded detail panels. **Archive** toasts **Archived artifact** (or **Couldn't archive artifact** on failure), and **Restore** toasts **Restored artifact** (or **Couldn't restore artifact**). **Remove permanently…** asks for confirmation, toasts **Removed permanently** (or **Couldn't remove artifact** on failure), and removes only the catalog record, never the source. When archived entries are hidden and nothing else matches, the screen shows an empty state for the hidden archived entries.

If a saved file or image no longer exists on disk, the card stays in its shelf with a **Missing** chip beside the source label. Tapping it shows a toast and offers no open action; the menu hides the open item while **Copy path** and **Archive**, **Restore**, or **Remove permanently…** still work. Missing archived files and images also show the **Missing** chip with no open action.

The artifacts catalog stores only references — paths and URLs with the title, origin metadata (including the workspace directory and project root path captured for new bookmarks), added time, and archive state (`archivedAt`) for archived entries. No files are copied or bundled. Bookmarked pull request and ticket titles are frozen at bookmark time and are not refreshed in the screen; open the live URL for current state. The catalog lives on the daemon host at `$PASEO_HOME/plugin-data/paseo-sideboard/artifacts.json` (defaulting to `~/.paseo/plugin-data/paseo-sideboard/artifacts.json` when `PASEO_HOME` is unset), survives plugin reloads and workspace archival, and does not sync across hosts or devices.

## Ticket metadata prerequisites

- **Linear** — install the [`linear` CLI](https://github.com/schpet/linear-cli) with `mise use -g npm:@schpet/linear-cli@latest`, then authenticate with `linear auth login --oauth` (browser approval; add `--plaintext` on hosts without a system keyring) or `LINEAR_API_KEY`. No Linear API key is required when using OAuth.
- **GitHub issues** — use an authenticated `gh` CLI (already required for GitHub PR metadata).

## Development

```sh
npm run typecheck
npm test
```

The artifacts catalog is a host-local JSON file. To reset it, stop the plugin and delete `$PASEO_HOME/plugin-data/paseo-sideboard/artifacts.json`; a malformed catalog is preserved as `artifacts.corrupt-<timestamp>.json` before replacement.
