import { normalizePath, TAbstractFile, TFile, TFolder, type App } from "obsidian";

export function parentPath(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

export function fileName(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? path : path.slice(slash + 1);
}

export function basename(path: string): string {
  const name = fileName(path);
  return name.endsWith(".md") ? name.slice(0, -3) : name;
}

export function whiteboardTitleFromPath(path: string): string {
  const name = basename(path);
  return name.endsWith(".whiteboard") ? name.slice(0, -11) : name;
}

export function joinVaultPath(...parts: string[]): string {
  const joined = parts
    .filter((part) => part.length > 0)
    .join("/")
    .replace(/\/+/g, "/");
  return normalizePath(joined);
}

export function pathWithoutMd(path: string): string {
  return path.endsWith(".md") ? path.slice(0, -3) : path;
}

export function getFile(app: App, path: string): TFile | null {
  const abstractFile = app.vault.getAbstractFileByPath(path);
  return abstractFile instanceof TFile ? abstractFile : null;
}

export function getFolder(app: App, path: string): TFolder | null {
  if (path === "") {
    return app.vault.getRoot();
  }
  const abstractFile = app.vault.getAbstractFileByPath(path);
  return abstractFile instanceof TFolder ? abstractFile : null;
}

export function isMarkdownFile(file: TAbstractFile): file is TFile {
  return file instanceof TFile && file.extension === "md";
}

export function isWhiteboardPath(path: string): boolean {
  return path.endsWith(".whiteboard.md");
}

export function isWhiteboardFile(file: TAbstractFile | null): file is TFile {
  return file instanceof TFile && isWhiteboardPath(file.path);
}

export function resolveWikiTarget(target: string, boardFolder: string): string {
  const cleanTarget = target.split("#")[0].trim();
  const withExtension = cleanTarget.endsWith(".md") ? cleanTarget : `${cleanTarget}.md`;
  if (withExtension.includes("/")) {
    return normalizePath(withExtension);
  }
  return joinVaultPath(boardFolder, withExtension);
}

export function resolveWikiTargetWithApp(app: App, target: string, sourcePath: string, boardFolder: string): string {
  const cleanTarget = target.split("#")[0].trim();
  const metadataTarget = app.metadataCache.getFirstLinkpathDest(cleanTarget, sourcePath);
  if (metadataTarget) {
    return metadataTarget.path;
  }

  const boardRelativePath = resolveWikiTargetRelativeToFolder(cleanTarget, boardFolder);
  const boardRelativeFile = getFile(app, boardRelativePath);
  if (boardRelativeFile) {
    return boardRelativeFile.path;
  }

  return resolveWikiTarget(cleanTarget, boardFolder);
}

function resolveWikiTargetRelativeToFolder(target: string, boardFolder: string): string {
  const withExtension = target.endsWith(".md") ? target : `${target}.md`;
  return joinVaultPath(boardFolder, withExtension);
}

export function pathToWikiTarget(path: string, boardFolder: string): string {
  const normalized = normalizePath(path);
  const folderPrefix = boardFolder.length > 0 ? `${boardFolder}/` : "";
  if (folderPrefix.length > 0 && normalized.startsWith(folderPrefix)) {
    return pathWithoutMd(normalized.slice(folderPrefix.length));
  }
  return pathWithoutMd(normalized);
}

export function wikiLinkForPath(path: string, boardFolder: string, alias?: string): string {
  const target = pathToWikiTarget(path, boardFolder);
  return alias && alias !== target ? `[[${target}|${alias}]]` : `[[${target}]]`;
}

export function sanitizeFileName(name: string): string {
  const sanitized = name.replace(/[\\/:#^[\]|?*"<>]/g, " ").replace(/\s+/g, " ").trim();
  return sanitized.length > 0 ? sanitized : "Untitled";
}

export function makeCardId(path: string, existingIds: Set<string>): string {
  const slug = pathWithoutMd(path)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "card";
  const base = `wb-card-${slug}-${smallHash(path)}`;
  let id = base;
  let index = 2;
  while (existingIds.has(id)) {
    id = `${base}-${index}`;
    index += 1;
  }
  existingIds.add(id);
  return id;
}

export function makeEdgeId(from: string, to: string, existingIds: Set<string>): string {
  const base = `edge-${smallHash(`${from}->${to}`)}`;
  let id = base;
  let index = 2;
  while (existingIds.has(id)) {
    id = `${base}-${index}`;
    index += 1;
  }
  existingIds.add(id);
  return id;
}

export async function ensureFolder(app: App, folderPath: string): Promise<void> {
  if (folderPath === "" || getFolder(app, folderPath)) {
    return;
  }
  const parent = parentPath(folderPath);
  if (parent !== folderPath) {
    await ensureFolder(app, parent);
  }
  await app.vault.createFolder(folderPath);
}

export function defaultWhiteboardPathForFolder(folderPath: string, fixedName: string, mode: "folder-name" | "fixed"): string {
  if (mode === "fixed") {
    return joinVaultPath(folderPath, ensureWhiteboardExtension(fixedName));
  }
  const folderName = folderPath === "" ? "Whiteboard" : fileName(folderPath);
  return joinVaultPath(folderPath, `${folderName}.whiteboard.md`);
}

export interface WhiteboardFolderCandidate {
  folderName: string;
  folderPath: string;
  boardPath: string;
}

export function uniqueChildWhiteboardFolder(
  app: App,
  parentFolderPath: string,
  baseName: string,
  fixedName: string,
  mode: "folder-name" | "fixed"
): WhiteboardFolderCandidate {
  const cleanBase = sanitizeFileName(baseName);
  let index = 1;
  while (true) {
    const folderName = index === 1 ? cleanBase : `${cleanBase} ${index}`;
    const folderPath = joinVaultPath(parentFolderPath, folderName);
    const boardPath = defaultWhiteboardPathForFolder(folderPath, fixedName, mode);
    if (!app.vault.getAbstractFileByPath(folderPath) && !app.vault.getAbstractFileByPath(boardPath)) {
      return { folderName, folderPath, boardPath };
    }
    index += 1;
  }
}

export function ensureWhiteboardExtension(name: string): string {
  if (name.endsWith(".whiteboard.md")) {
    return name;
  }
  if (name.endsWith(".md")) {
    return name.slice(0, -3) + ".whiteboard.md";
  }
  return `${name}.whiteboard.md`;
}

export async function uniqueMarkdownPath(app: App, folderPath: string, baseName: string): Promise<string> {
  const cleanBase = sanitizeFileName(baseName.replace(/\.md$/, ""));
  let candidate = joinVaultPath(folderPath, `${cleanBase}.md`);
  let index = 2;
  while (app.vault.getAbstractFileByPath(candidate)) {
    candidate = joinVaultPath(folderPath, `${cleanBase} ${index}.md`);
    index += 1;
  }
  return candidate;
}

function smallHash(input: string): string {
  let hash = 5381;
  for (let index = 0; index < input.length; index += 1) {
    hash = (hash * 33) ^ input.charCodeAt(index);
  }
  return (hash >>> 0).toString(36);
}
