import fs from "fs";
import path from "path";
import process from "process";

const vaultPath = process.argv[2];

if (!vaultPath) {
  console.error("Usage: node scripts/install-test-vault.mjs <vault-path>");
  process.exit(1);
}

const repoRoot = path.resolve(new URL("..", import.meta.url).pathname);
const pluginDir = path.join(vaultPath, ".obsidian", "plugins");
const target = path.join(pluginDir, "obsidian-whiteboard");

fs.mkdirSync(pluginDir, { recursive: true });

try {
  const existing = fs.lstatSync(target);
  if (!existing.isSymbolicLink()) {
    console.error(`${target} already exists and is not a symbolic link.`);
    process.exit(1);
  }
  fs.unlinkSync(target);
} catch (error) {
  if (error.code !== "ENOENT") {
    throw error;
  }
}

fs.symlinkSync(repoRoot, target, "dir");
console.log(`Linked ${target} -> ${repoRoot}`);

