// Serves dist/ with vercel.json's headers and rewrites, so the CSP and the
// logos can be tried before a deploy: `vite build`, then `node preview.mjs`.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const { headers, rewrites } = JSON.parse(await readFile(join(here, "vercel.json"), "utf8"));
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/** Where a rewrite sends this path, if one takes it: `/a/:file` to `https://b/:file`. */
function rewritten(path) {
  for (const { source, destination } of rewrites) {
    const [from, to] = [source, destination].map((s) => s.slice(0, s.lastIndexOf("/") + 1));
    const file = path.startsWith(from) ? path.slice(from.length) : "";
    if (file && !file.includes("/")) return to + encodeURIComponent(decodeURIComponent(file));
  }
}

createServer(async (request, response) => {
  const path = normalize(new URL(request.url ?? "/", "http://localhost").pathname);
  for (const { key, value } of headers[0].headers) response.setHeader(key, value);
  try {
    const elsewhere = rewritten(path);
    if (elsewhere) {
      const answer = await fetch(elsewhere);
      response.statusCode = answer.status;
      response.setHeader("Content-Type", answer.headers.get("content-type") ?? "text/html");
      return response.end(Buffer.from(await answer.arrayBuffer()));
    }
    const body = await readFile(join(here, "dist", path === "/" ? "index.html" : path));
    response.setHeader(
      "Content-Type",
      types[extname(path) || ".html"] ?? "application/octet-stream",
    );
    response.end(body);
  } catch {
    response.writeHead(404).end("not found");
  }
}).listen(5181, "127.0.0.1", () => console.log("http://localhost:5181/"));
