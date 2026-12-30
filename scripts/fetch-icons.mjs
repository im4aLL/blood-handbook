import { mkdir, writeFile, access } from "node:fs/promises";
import { join } from "node:path";

export const ICON_NAMES = [
  "menu", "xmark", "sun-light", "moon-sat", "half-moon", "search", "copy", "check",
  "nav-arrow-left", "nav-arrow-right", "arrow-right", "arrow-up-right", "calendar",
  "clock", "plus", "minus", "info-circle", "warning-triangle", "book", "code",
  "terminal", "github", "play", "flask", "page", "refresh", "multiple-pages", "open-new-window",
  "computer", "smartphone-device", "globe", "cpu", "palette", "sparks", "edit-pencil",
  "fire-flame", "check-circle", "xmark-circle", "help-circle", "list", "filter",
  "flash", "rocket", "settings", "eye", "download", "star", "heart", "chat-bubble-empty",
];

const DIR = new URL("../assets/icons/", import.meta.url);

async function exists(path) {
  try { await access(path); return true; } catch { return false; }
}

async function main() {
  await mkdir(DIR, { recursive: true });
  for (const name of ICON_NAMES) {
    const file = new URL(`${name}.svg`, DIR);
    if (await exists(file)) continue;
    const url = `https://cdn.jsdelivr.net/npm/iconoir@7.11.0/icons/regular/${name}.svg`;
    const res = await fetch(url);
    if (!res.ok) {
      console.error(`missing icon: ${name} (${res.status})`);
      continue;
    }
    const text = await res.text();
    if (!text.trim().startsWith("<svg")) {
      console.error(`invalid icon: ${name}`);
      continue;
    }
    await writeFile(file, text);
  }
  console.log("icons cached");
}

main();
