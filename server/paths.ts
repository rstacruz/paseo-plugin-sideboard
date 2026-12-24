import { homedir } from "node:os";
import path from "node:path";

export function collapseHomePath(directory: string) {
  const home = homedir();
  if (directory === home) return "~";
  if (directory.startsWith(`${home}${path.sep}`)) return `~${directory.slice(home.length)}`;
  return directory;
}

/** Forward-slash path relative to the workspace root, or null when outside it. */
export function workspaceRelativePath(filePath: string, root: string | null) {
  if (!root) return null;
  const relative = path.relative(root, filePath);
  if (
    !relative ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return null;
  }
  return relative.split(path.sep).join("/");
}

export function resolveCandidate(raw: string, cwd: string | null) {
  let value = raw.trim();
  if (!value) return null;
  if (value === "~") value = homedir();
  else if (value.startsWith("~/")) value = path.join(homedir(), value.slice(2));
  else if (/^sandbox:\//i.test(value)) value = value.slice("sandbox:".length);
  else if (/^file:\/\//i.test(value)) {
    try {
      value = decodeURIComponent(new URL(value).pathname);
    } catch {
      return null;
    }
  }
  if (!value) return null;
  if (!path.isAbsolute(value)) {
    if (!cwd) return null;
    value = path.resolve(cwd, value);
  }
  return path.normalize(value);
}
