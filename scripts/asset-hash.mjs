import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

const CSS_IMPORT_RE = /(@import\s+url\(["'])([^"'?]+\.css)(?:\?v=[a-f0-9]+)?(["']\)\s*;)/g;

/**
 * Return an 8-character sha256 content hash for a file.
 * @param {string} absPath
 * @returns {Promise<string>}
 */
export async function hashFile(absPath) {
  const buf = await readFile(absPath);
  return createHash("sha256").update(buf).digest("hex").slice(0, 8);
}

/**
 * Return an 8-character sha256 hash across a CSS directory tree.
 * @param {string} rootDir
 * @param {string} cssDir
 * @param {Set<string>} [exclude]
 * @returns {Promise<string>}
 */
export async function hashCssTree(rootDir, cssDir, exclude = new Set()) {
  const hash = createHash("sha256");

  /**
   * Walk directory entries deterministically and feed CSS files into the hash.
   * @param {string} current
   * @returns {Promise<void>}
   */
  async function walk(current) {
    const entries = (await readdir(current, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    for (const entry of entries) {
      const full = join(current, entry.name);
      const rel = relative(rootDir, full).replace(/\\/g, "/");

      if (exclude.has(rel)) {
        continue;
      }

      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.name.endsWith(".css")) {
        hash.update(rel);
        hash.update(await readFile(full));
      }
    }
  }

  await walk(cssDir);
  return hash.digest("hex").slice(0, 8);
}

/**
 * Stamp every local CSS @import inside an entry stylesheet with its content hash.
 * @param {string} entryCssPath
 * @returns {Promise<void>}
 */
export async function stampCssImports(entryCssPath) {
  const baseDir = dirname(entryCssPath);
  const original = await readFile(entryCssPath, "utf8");
  const matches = [...original.matchAll(CSS_IMPORT_RE)];

  if (matches.length === 0) {
    return;
  }

  const hashes = new Map();

  for (const match of matches) {
    const relPath = match[2];

    if (hashes.has(relPath)) {
      continue;
    }

    const targetPath = resolve(baseDir, relPath);
    hashes.set(relPath, await hashFile(targetPath));
  }

  const updated = original.replace(
    CSS_IMPORT_RE,
    (_, prefix, relPath, suffix) => `${prefix}${relPath}?v=${hashes.get(relPath)}${suffix}`,
  );

  if (updated !== original) {
    await writeFile(entryCssPath, updated);
  }
}
