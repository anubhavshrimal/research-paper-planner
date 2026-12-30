import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { serveApp } from "../../server/http/files.ts";
import { tempHome } from "../helpers.ts";

test("module workers are sent as JavaScript, or the browser refuses them", async (t) => {
  const folder = tempHome();
  writeFileSync(join(folder, "worker.mjs"), "export {}");
  const server = createServer((_, res) => serveApp(res, "/worker.mjs", folder));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const reply = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  assert.equal(await reply.text(), "export {}");
  assert.match(reply.headers.get("content-type") ?? "", /^text\/javascript/);
});
