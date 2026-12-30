import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { renderCodeBlock } from "./render-code.mjs";
import { replaceIcons } from "./icons.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const SAMPLES = {
  basics: {
    title: "src/app.blood",
    lang: "blood",
    code: `namespace app

@derive(Copy)
pub struct Point { x: i64, y: i64 }

@derive(Copy)
pub enum Shape { Dot, Line { a: Point, b: Point } }

pub fn area(s: Shape) -> i64 {
    match s {
        Shape.Line { a, b } => (b.x - a.x) * (b.y - a.y),
        Shape.Dot => 0,
    }
}

pub fn checked(n: i64) -> i64 fails { std.Malformed } {
    if n < 0 { fail std.Malformed { at: 0 } }
    n
}

test "shapes" {
    let p = Point { x: 1, y: 2 }
    let s = Shape.Line { a: p, b: Point { x: 5, y: 6 } }
    let total = area(s)
    total = total + checked(2)?
    assert total == 18
    assert area(Shape.Dot) == 0
}`,
  },
  effects: {
    title: "src/page_size.blood",
    lang: "blood",
    code: `fn page_size() -> u64 needs { std.sys.Fs } {
    let text = std.sys.Fs.read_text("page_size.txt") ?? ""
    std.num.parse_u64(text.trim()) ?? 25
}

test "read the page size from a file" {
    provide { std.sys.MemFs } {
        std.sys.write_text("page_size.txt", "50\\n")?
        assert page_size() == 50
    }
}`,
  },
};

/**
 * Return an 8-character sha256 content hash for a file.
 * @param {string} absPath
 * @returns {Promise<string>}
 */
async function hashFile(absPath) {
  const buf = await readFile(absPath);
  return createHash("sha256").update(buf).digest("hex").slice(0, 8);
}

/**
 * Return an 8-character sha256 hash across a CSS directory tree.
 * @param {string} dir
 * @param {Set<string>} [exclude]
 * @returns {Promise<string>}
 */
async function hashCssTree(dir, exclude = new Set()) {
  const hash = createHash("sha256");

  /**
   * Walk directory entries deterministically and feed CSS files into the hash.
   * @param {string} current
   * @returns {Promise<void>}
   */
  async function walk(current) {
    const entries = (await readdir(current, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const full = join(current, entry.name);
      const rel = relative(ROOT, full).replace(/\\/g, "/");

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

  await walk(dir);
  return hash.digest("hex").slice(0, 8);
}

/**
 * Append version query parameters to design-system stylesheet and script URLs.
 * @param {string} html
 * @param {Record<string, string>} versions
 * @returns {string}
 */
function applyAssetVersions(html, versions) {
  let result = html;

  for (const [assetPath, version] of Object.entries(versions)) {
    result = result
      .replace(`href="${assetPath}"`, `href="${assetPath}?v=${version}"`)
      .replace(`src="${assetPath}"`, `src="${assetPath}?v=${version}"`);
  }

  return result;
}

/**
 * Build design-system.html from src/design-system.html with highlighted code, icons, and versioned assets.
 * @returns {Promise<void>}
 */
async function main() {
  let html = await readFile(join(ROOT, "src", "design-system.html"), "utf8");

  const assetVersions = {
    "css/main.css": await hashCssTree(
      join(ROOT, "css"),
      new Set(["css/modules/playground.css", "css/modules/quiz.css", "css/modules/ds.css"]),
    ),
    "css/modules/ds.css": await hashFile(join(ROOT, "css", "modules", "ds.css")),
    "js/main.js": await hashFile(join(ROOT, "js", "main.js")),
  };

  for (const [key, sample] of Object.entries(SAMPLES)) {
    const block = await renderCodeBlock(sample);
    html = html.split(`{{codeblock:${key}}}`).join(block);
  }

  html = applyAssetVersions(html, assetVersions);
  html = await replaceIcons(html);
  await writeFile(join(ROOT, "design-system.html"), html);
  console.log("built design-system.html");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
