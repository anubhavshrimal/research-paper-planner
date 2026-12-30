import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { writeAtomic } from "../disk.ts";
import { HttpError } from "./respond.ts";

const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]"]);
const PROXY_HOST = process.env.RPP_ALLOWED_HOST;
const ONE_YEAR = 31_536_000;

const isSame = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function readKey(home: string) {
  const path = join(home, "access-key");
  if (!existsSync(path)) writeAtomic(path, randomBytes(24).toString("base64url"));
  return readFileSync(path, "utf8").trim();
}

/** A website could reach us through a name that points at this computer, so the host must be local. */
function checkHost({ host = "" }: IncomingMessage["headers"]) {
  const name = URL.canParse(`http://${host}`) ? new URL(`http://${host}`).hostname : "";
  if (!LOCAL.has(name) && (!PROXY_HOST || name !== PROXY_HOST))
    throw new HttpError(403, "Open the app at 127.0.0.1 or localhost.");
}

function checkOrigin({ method, headers: { origin, host } }: IncomingMessage) {
  const isOurs = origin === `http://${host}` || (PROXY_HOST && origin === `https://${PROXY_HOST}`);
  const isPlainGet = !origin && method === "GET";
  if (!isOurs && !isPlainGet) throw new HttpError(403, "Requests from other sites are not allowed.");
}

export function guard(req: IncomingMessage, res: ServerResponse, url: URL, key: string, port: number) {
  checkHost(req.headers);
  checkOrigin(req);
  const cookie = `rpp_${port}`;
  const given = url.searchParams.get("key");
  if (given && req.method === "GET" && url.pathname === "/") {
    if (!isSame(given, key)) throw new HttpError(401, "That link is out of date. Use the one in the terminal.");
    res.writeHead(302, {
      Location: "/",
      "Set-Cookie": `${cookie}=${key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ONE_YEAR}`,
    });
    res.end();
    return false;
  }
  const cookies = req.headers.cookie?.split(/;\s*/) ?? [];
  const held = cookies.find((c) => c.startsWith(`${cookie}=`))?.slice(cookie.length + 1) ?? "";
  if (!isSame(held, key)) throw new HttpError(401, "Open the link shown in the terminal where you started the app.");
  return true;
}

export function guardTools(req: IncomingMessage) {
  checkHost(req.headers);
  if (req.headers.origin) throw new HttpError(403, "Not for browsers.");
}
