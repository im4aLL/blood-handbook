import { readFile } from "node:fs/promises";

const ALIASES = {
  "external-link": "open-new-window",
  layers: "multiple-pages",
  "chevron-down": "nav-arrow-down",
};

const cache = new Map();

/**
 * Load an official Iconoir SVG from the local subset cache and return inline SVG markup.
 * @param {string} name
 * @returns {Promise<string>}
 */
export async function inlineIcon(name) {
  const file = ALIASES[name] ?? name;
  if (!cache.has(file)) {
    const path = new URL(`../assets/icons/${file}.svg`, import.meta.url);
    let svg;
    try {
      svg = await readFile(path, "utf8");
    } catch {
      throw new Error(`Missing cached Iconoir icon: ${file}`);
    }
    svg = svg.replace(/<svg\b([^>]*)>/, (_match, attrs) => {
      const cleaned = attrs
        .replace(/\s(?:width|height|class|aria-hidden)="[^"]*"/g, "")
        .trim();
      return `<svg class="icon icon--${file}" ${cleaned} aria-hidden="true" focusable="false">`;
    });
    cache.set(file, svg.trim());
  }
  return cache.get(file);
}

/**
 * Replace {{icon:name}} markers with inline Iconoir SVG markup.
 * @param {string} html
 * @returns {Promise<string>}
 */
export async function replaceIcons(html) {
  const names = [...new Set([...html.matchAll(/\{\{icon:([a-z0-9-]+)\}\}/g)].map((match) => match[1]))];
  let output = html;
  for (const name of names) {
    const svg = await inlineIcon(name);
    output = output.split(`{{icon:${name}}}`).join(svg);
  }
  return output;
}

/**
 * Escape text for safe insertion into HTML.
 * @param {string} text
 * @returns {string}
 */
export function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
