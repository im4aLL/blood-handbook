import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";

const ROOT = resolve(new URL("../", import.meta.url).pathname);
const PORT = Number(process.env.PORT || 4173);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

/** Resolve a URL pathname to a file inside the site root, blocking traversal. */
function resolvePath(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const relative = normalize(decoded).replace(/^(\.\.[/\\])+/, "");
  const candidate = resolve(join(ROOT, relative));
  if (!candidate.startsWith(ROOT)) return null;
  return candidate;
}

const server = createServer(async (request, response) => {
  try {
    let filePath = resolvePath(request.url || "/");
    if (!filePath) {
      response.writeHead(403, { "content-type": "text/plain" });
      response.end("Forbidden");
      return;
    }

    let info = await stat(filePath).catch(() => null);
    if (info?.isDirectory()) {
      filePath = join(filePath, "index.html");
      info = await stat(filePath).catch(() => null);
    }

    if (!info) {
      const notFound = join(ROOT, "404.html");
      const body = await readFile(notFound).catch(() => "Not found");
      response.writeHead(404, { "content-type": TYPES[".html"] });
      response.end(body);
      return;
    }

    const body = await readFile(filePath);
    response.writeHead(200, {
      "content-type": TYPES[extname(filePath).toLowerCase()] || "application/octet-stream",
      "cache-control": "no-cache",
    });
    response.end(body);
  } catch (error) {
    response.writeHead(500, { "content-type": "text/plain" });
    response.end(`Server error: ${error.message}`);
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Blood Handbook preview: http://127.0.0.1:${PORT}`);
});
