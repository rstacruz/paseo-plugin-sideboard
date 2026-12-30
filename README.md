# Sideboard for Paseo

A [Paseo](https://paseo.sh) plugin that puts everything a conversation mentions in one sidebar.

- Pull requests, tickets, files, images, and links in one panel.
- Live titles and status for pull requests and tickets.
- A cross-workspace catalog for bookmarks.

See [OVERVIEW.md](OVERVIEW.md) for full behavior.

![Sideboard panel demo](demo/sideboard-demo.png)

## Install

Install from npm (or from git), then open Sideboard from the Command Center.

```bash
paseo plugin add npm:@rstacruz/paseo-sideboard
```

```bash
paseo plugin add git:rstacruz/paseo-plugin-sideboard
```

- Run **Open Sideboard** in a workspace or **Sideboard: Open in sidebar** in a chat, or press Ctrl+Shift+E (Cmd+Shift+E on macOS).
- Needs Paseo 0.22.4+. No build step: the plugin uses only libraries Paseo provides.

## Highlights

### Everything in one sidebar

One panel holds the chat's pull requests, tickets, files, images, and links. It updates each turn, and refresh rescans the chat.

![Sidebar panel](assets/screenshot-overview.png)

### Live titles and status

Pull requests and tickets show live titles and status, fetched with `gh` and `linear`. Without them, rows still open in your browser.

![Pull requests and tickets](assets/screenshot-status.png)

### Images in view

Every image the chat touched is back as thumbnails for tool results and uploads. Switch to a list anytime.

![Image thumbnails](assets/screenshot-images.png)

### Pin and collapse

Pinned rows stay on top, and each section shows six entries with **Show more** for the rest.

![Pinned rows](assets/screenshot-pin.png)

### One catalog for saved items

Bookmark anything from any chat and find it from any workspace, grouped by folder, workspace, or date.

![Artifacts catalog](assets/screenshot-artifacts.png)

### Archive without deleting

Archived bookmarks stay in the catalog: show them, restore them, or remove only the record.

![Archived artifacts](assets/screenshot-artifacts-archive.png)

## Development

Run typecheck and tests after changes.

```bash
npm install
npm run typecheck
npm test
```

- `npm run demo` regenerates the demo pages.
- Local install: `paseo plugin install <path>`; reload with `paseo plugin reload paseo-sideboard`.
- Catalog reset: delete `$PASEO_HOME/plugin-data/paseo-sideboard/artifacts.json` while the plugin is stopped.
- Release: bump `package.json` and `CHANGELOG.md`, commit `Release X.Y.Z`, then
  `git tag vX.Y.Z && git push origin vX.Y.Z`. GitHub Actions publishes with npm trusted publishing.
