# Changelog

## 0.1.1 — 2026-12-31

### Changed

- npm publishing now runs from GitHub Actions via trusted publishing.

## 0.1.0 — 2026-12-31

First npm release as `@rstacruz/paseo-sideboard`.

### Added

- **Sideboard panel**: pull requests, tickets, files, images, and links mentioned in the
  conversation, with sections, pinning, and **Show more** for long lists. Rows update each
  turn, and refresh rescans the chat.
- **Live titles and status**: pull request and ticket titles fetched with `gh` and `linear`;
  rows still open in the browser without them.
- **Images**: thumbnail grid of images the chat touched, with a list view.
- **Artifacts catalog**: bookmarks from any chat, grouped by folder, workspace, or date, with
  the option to open in Paseo or hidden background workspaces.
- **Archive**: archived bookmarks stay in the catalog and can be shown, restored, or removed.
- **Actions**: open rows in Paseo or the browser, copy paths and URLs, and a
  **Sideboard: Open in sidebar** action (Mod+Shift+E).
- GitHub Actions CI and tag-driven release workflow using npm trusted publishing.
- MIT licence.
