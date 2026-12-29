# Sideboard overview

A [Paseo](https://paseo.sh) plugin that puts everything a conversation mentions in one sidebar.

- Pull requests, tickets, files, images, and links in one panel.
- Live titles and status for pull requests and tickets.
- A cross-workspace catalog for bookmarks.

![Sideboard panel demo](demo/sideboard-demo.png)

## Highlights

### Everything in one sidebar

One panel holds the chat's pull requests, tickets, files, images, and links. It updates each turn, refresh rescans the chat, and clicking a row opens it in Paseo or your browser.

![Sidebar panel](assets/screenshot-overview.png)

### Live titles and status

Pull requests and tickets show live titles and status, fetched with `gh` and `linear`. Without them, rows still open in your browser.

![Pull requests and tickets](assets/screenshot-status.png)

### Images in view

Every image the chat touched is back as thumbnails for tool results and uploads. Switch to a list anytime; the choice is saved per device.

![Image thumbnails](assets/screenshot-images.png)

### Pin and collapse

Pinned rows stay on top, and each section shows six entries with **Show more** for the rest. Pin state is saved per device.

![Pinned rows](assets/screenshot-pin.png)

### One catalog for saved items

Bookmark anything from any chat and find it from any workspace, grouped by folder, workspace, or date.

![Artifacts catalog](assets/screenshot-artifacts.png)

### Archive without deleting

Archived bookmarks stay in the catalog: show them, restore them, or remove only the record.

![Archived artifacts](assets/screenshot-artifacts-archive.png)

## Sections

Five sections cover what the chat mentions.

- **Pull requests**: pull request links from GitHub, GitLab, Bitbucket, Gitea, Forgejo, Codeberg, and Azure DevOps, plus the workspace's current change request.
- **Tickets**: Linear and GitHub issue links.
- **Files**: Markdown and HTML files mentioned or written by completed tool calls.
- **Images**: local images from tool results, uploads, and file reads or writes. Repeats collapse into one row.
- **Links**: other web links from the chat. Markdown labels become titles.

## Row actions

Every row has a menu to open, copy, pin, bookmark, or remove it.

- **Open and copy**: open files and images in Paseo, or links in your browser. Menus also copy paths and URLs.
- **Pin**: pinned items sort first in their section and are saved per device.
- **Bookmark**: save the item to Artifacts; removing a bookmark archives it.
- **Remove from sideboard**: hides the row on this device. The catalog entry stays.

## Artifacts

Artifacts is a bookmark catalog shared across all workspaces.

- **Open**: the **Artifacts** item in Paseo's sidebar header, or **Artifacts: Open artifacts** in the Command Center.
- **Bookmark**: save any file, image, link, pull request, or ticket from its menu.
- **Find**: search, group by **Folder**, **Workspace**, or **Date**, and sort by **Newest**, **Oldest**, or **Title A–Z**.
- **Manage**: click a card to open it, or use its menu to copy its path or URL, archive it, restore it, or remove the record permanently. **Show archived** reveals archived cards with an **Archived** chip.
- **Storage**: stores paths, URLs, and metadata only. No files are copied. It stays on the host where it was saved and does not sync across hosts.

## Setup

Needs Paseo 0.22.4+; live metadata uses local CLIs.

- Open with Ctrl+Shift+E (Cmd+Shift+E on macOS) or from the Command Center.
- Live metadata needs authenticated `gh` and `linear` CLIs.

## Notes and limits

Sideboard reads only the focused chat and the files it lists.

- Subagent chats are not included.
- Conversation content stays on the host. Metadata comes from `gh` and `linear` with your CLI credentials; no other network calls are made.
- Tracks Markdown and HTML files, and local PNG, JPG, GIF, WebP, and SVG images. Remote images are not tracked.
- Pull requests appear only when linked in chat or reported as the workspace's change request.
- Tickets are limited to Linear and GitHub issue links; Jira and GitLab issues are not detected.
- Sideboard never writes or deletes workspace files.
