import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, extname, join, resolve, sep } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { newId } from "../disk.ts";
import type { Store } from "../paper/store.ts";
import { HttpError } from "./respond.ts";

const DIST = new URL("../../dist", import.meta.url).pathname;
const MAX_UPLOAD = 100_000_000;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

const APP_POLICY =
  "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const FILE_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";
const PAGE_POLICY =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";

export function serveApp(res: ServerResponse, path: string, folder = DIST) {
  const file = resolve(folder, `.${path === "/" ? "/index.html" : path}`);
  if (!file.startsWith(folder + sep) || !existsSync(file) || !statSync(file).isFile())
    throw new HttpError(404, "Not found.");
  res.writeHead(200, {
    "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
    "Cache-Control": path.startsWith("/assets/") ? "max-age=31536000, immutable" : "no-cache",
    "Content-Security-Policy": APP_POLICY,
  });
  createReadStream(file).pipe(res);
}

function servePage(res: ServerResponse, path: string) {
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-DNS-Prefetch-Control": "off",
    "Content-Security-Policy": PAGE_POLICY,
  });
  createReadStream(path).pipe(res);
}

export function serveFile(req: IncomingMessage, res: ServerResponse, path: string, options: URLSearchParams) {
  // In a tab of its own, nothing would stop a page from going to another address. So only a frame gets it.
  const isFramed = req.headers["sec-fetch-dest"] === "iframe";
  if (options.has("page") && isFramed && /\.html?$/i.test(path)) return servePage(res, path);
  const type = TYPES[extname(path).toLowerCase()] ?? "";
  const isPdf = type === "application/pdf";
  res.writeHead(200, {
    "Content-Type": isPdf || type.startsWith("image/") ? type : "text/plain; charset=utf-8",
    "Content-Length": statSync(path).size,
    "Cache-Control": "no-store",
    "Content-Disposition": `${options.has("download") ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(basename(path))}`,
    // The browser's PDF viewer does not work in a sandbox.
    ...(isPdf ? {} : { "Content-Security-Policy": FILE_POLICY }),
  });
  createReadStream(path).pipe(res);
}

export async function upload(req: IncomingMessage, store: Store, projectId: string, name: string) {
  const path = store.uploadPath(projectId, name);
  const partial = join(store.dir(projectId), `.${newId()}.uploading`);
  let size = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      done(size > MAX_UPLOAD ? new HttpError(413, "Files can be up to 100 MB.") : null, chunk);
    },
  });
  try {
    await pipeline(req, limit, createWriteStream(partial, { mode: 0o600 }));
    renameSync(partial, store.uploadPath(projectId, name));
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  }
  const file = `library/${basename(path)}`;
  store.save(store.get(projectId), `The author added or replaced ${file}.`);
  return { path: file };
}
