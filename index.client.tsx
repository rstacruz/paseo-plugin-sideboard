import type { PluginClientContext, PluginWorkspaceLayout } from "@getpaseo/plugin/client";
import { ArtifactsScreen } from "./client/artifacts-screen";
import { ArtifactsSidebarItem } from "./client/artifacts-sidebar-item";
import { SideboardPanel } from "./client/sideboard-panel";

function openSideboardInSidebar(workspaceLayout: PluginWorkspaceLayout) {
  workspaceLayout.open({ panelId: "paseo-sideboard/sideboard" }, { placement: { type: "explorer" } });
  workspaceLayout.explorer.show();
}

export default function contribute(client: PluginClientContext) {
  const cleanupAction = client.addAction({
    id: "open",
    title: "Open Sideboard",
    icon: "BookOpen",
    context: "workspace",
    run({ workspaceLayout }) {
      openSideboardInSidebar(workspaceLayout);
    },
  });

  const cleanupKeybinding = client.addKeybinding({
    action: "open",
    combo: "Mod+Shift+E",
  });

  const cleanupPanel = client.addWorkspacePanel({
    id: "sideboard",
    title: "Sideboard",
    icon: "BookOpen",
    locations: ["workspace", "explorer"],
    Component: SideboardPanel,
  });

  const cleanupAgentCommand = client.addCommandCenterItem({
    id: "sideboard-open-agent",
    title: "Sideboard: Open in sidebar",
    icon: "BookOpen",
    keywords: [
      "sideboard",
      "docs",
      "markdown",
      "html",
      "files",
      "images",
      "screenshots",
      "pull requests",
      "tickets",
      "issues",
      "linear",
      "github",
    ],
    context: "agent",
    onSelect({ workspaceLayout }) {
      openSideboardInSidebar(workspaceLayout);
    },
  });

  const cleanupWorkspaceCommand = client.addCommandCenterItem({
    id: "sideboard-open-workspace",
    action: "open",
    keywords: [
      "sideboard",
      "docs",
      "markdown",
      "html",
      "files",
      "images",
      "screenshots",
      "pull requests",
      "tickets",
      "issues",
      "linear",
      "github",
    ],
  });

  const cleanupArtifactsScreen = client.addScreen({
    id: "artifacts",
    title: "Artifacts",
    Component: ArtifactsScreen,
  });

  const cleanupArtifactsSidebar = client.addSidebarHeaderItem({
    id: "artifacts",
    title: "Artifacts",
    Component: ArtifactsSidebarItem,
  });

  const cleanupArtifactsCommand = client.addCommandCenterItem({
    id: "artifacts-open",
    title: "Artifacts: Open artifacts",
    icon: "Bookmark",
    keywords: [
      "artifacts",
      "saved",
      "catalog",
      "files",
      "images",
      "links",
      "pull requests",
      "tickets",
    ],
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: "artifacts" });
    },
  });

  return () => {
    cleanupAction();
    cleanupKeybinding();
    cleanupPanel();
    cleanupAgentCommand();
    cleanupWorkspaceCommand();
    cleanupArtifactsScreen();
    cleanupArtifactsSidebar();
    cleanupArtifactsCommand();
  };
}
