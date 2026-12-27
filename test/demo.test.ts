import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  artifactFixture,
  fixture,
  renderArtifactsDemoPage,
  renderArtifactsScreen,
  renderCataloguePage,
  renderDemoPage,
} from "../demo/render";
import { SECTION_LIMIT } from "../shared/sections";

async function main() {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const panel = await readFile(path.join(root, "client/sideboard-panel.tsx"), "utf8");
  const artifactsScreenSource = await readFile(
    path.join(root, "client/artifacts-screen.tsx"),
    "utf8",
  );
  const renderer = await readFile(path.join(root, "demo/render.ts"), "utf8");
  const demo = renderDemoPage();
  const catalogue = renderCataloguePage();
  const artifacts = renderArtifactsDemoPage();

  for (const label of ["Pull requests", "Tickets", "Files", "Images", "Links", "Show more (", "Open", "Merged"]) {
    assert.ok(panel.includes(label), `panel source is missing label: ${label}`);
    assert.ok(demo.includes(label), `demo page is missing label: ${label}`);
  }
  // State-dependent labels: present in the panel source and in the renderer's
  // maps/expanded branch, even though the static pages may not display them.
  for (const label of ["Show less", "Draft", "Closed", "Show links ("]) {
    assert.ok(panel.includes(label), `panel source is missing label: ${label}`);
    assert.ok(renderer.includes(label), `renderer is missing label: ${label}`);
  }

  assert.ok(
    demo.includes(`Show more (${fixture.files.length - SECTION_LIMIT})`),
    "demo files section collapses at SECTION_LIMIT",
  );
  assert.ok(
    demo.includes(`Show more (${fixture.images.length - SECTION_LIMIT})`),
    "demo images section collapses at SECTION_LIMIT",
  );
  assert.ok(
    fixture.links.slice(0, SECTION_LIMIT).every((link) => demo.includes(link.host)),
    "demo links section shows links by default",
  );
  assert.ok(
    fixture.links
      .slice(0, SECTION_LIMIT)
      .some((link) => link.title !== null && demo.includes(link.title)),
    "demo link rows show explicit link titles",
  );
  assert.ok(!demo.includes("Show links ("), "demo links section is not collapsed");
  assert.ok(!catalogue.includes("Show links ("), "catalogue links follow the shown-by-default panel");
  assert.ok(catalogue.includes("Everything in this conversation, in one sidebar"));
  for (const label of [
    "Artifacts",
    "Search title, path, folder, workspace",
    "Group: ",
    "Sort: ",
    "Show archived",
    "Archived",
  ]) {
    assert.ok(artifactsScreenSource.includes(label), `artifacts screen is missing label: ${label}`);
  }
  for (const label of ["Artifacts", "Search title, path, folder, workspace", "Links &amp; references"]) {
    assert.ok(artifacts.includes(label), `artifacts demo page is missing label: ${label}`);
  }
  for (const label of ["Markdown", "PNG", "GitHub", "Linear", "developer.mozilla.org"]) {
    assert.ok(artifacts.includes(label), `artifacts demo page is missing source label: ${label}`);
  }
  for (const entry of artifactFixture.filter((item) => item.archivedAt === null)) {
    assert.ok(artifacts.includes(entry.title), `artifacts demo page is missing: ${entry.title}`);
  }
  assert.ok(artifacts.includes("Group: Folder"), "artifacts default grouping is Folder");
  assert.ok(artifacts.includes("Sort: Newest first"), "artifacts default sort is Newest first");
  assert.ok(
    !artifacts.includes(">Archived<"),
    "archived entries stay hidden until Show archived is enabled",
  );
  const archived = renderArtifactsScreen(artifactFixture, {
    showArchived: true,
    filterOpen: true,
  });
  assert.ok(archived.includes("Show archived"), "archived frame shows the filter toggle");
  assert.ok(archived.includes(">Archived<"), "Show archived reveals archived cards");
  assert.ok(archived.includes("Old plan"), "archived fixture card is shown");
  assert.ok(catalogue.includes('id="artifacts"'), "catalogue includes the artifacts frame");
  assert.ok(
    catalogue.includes('id="artifacts-archive"'),
    "catalogue includes the artifacts archive frame",
  );
  assert.ok(!demo.toLowerCase().includes("blood"), "demo fixture stays generic");
  assert.ok(!catalogue.toLowerCase().includes("blood"), "catalogue fixture stays generic");

  console.log("demo tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
