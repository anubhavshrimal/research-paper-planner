import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { HARNESS_IDS } from "../../model.ts";
import { Store } from "../../server/paper/store.ts";
import { tempHome } from "../helpers.ts";

const main = join(import.meta.dirname, "../../server/main.ts");

function start(home: string, env: Record<string, string> = {}) {
  const none = join(home, "not-installed");
  const agents = Object.fromEntries(HARNESS_IDS.map((id) => [`RPP_${id.toUpperCase()}_PATH`, none]));
  const settings = { RPP_HOME: home, PORT: "0", RPP_NO_OPEN: "1", ...agents };
  const app = spawn(process.execPath, [main], { env: { ...process.env, ...settings, ...env } });
  let output = "";
  const ended = new Promise<number | null>((done) => app.once("close", done));
  const link = new Promise<string>((done) => {
    const read = (text: string) => {
      output += text;
      const found = /http:\/\/127\.0\.0\.1:\d+\/\?key=\S+/.exec(output)?.[0];
      if (found) done(found);
    };
    app.stdout.setEncoding("utf8").on("data", read);
    app.stderr.setEncoding("utf8").on("data", read);
  });
  return { app, link, ended, output: () => output };
}

test("the app starts in the folder it is given, once, and its link opens it", async (t) => {
  const home = tempHome();
  const lock = join(home, "running.pid");
  writeFileSync(lock, "999999999");
  const first = start(home);
  t.after(() => first.app.kill("SIGKILL"));
  const link = await Promise.race([first.link, first.ended]);
  assert.equal(typeof link, "string", first.output());
  const opened = await fetch(String(link), { redirect: "manual" });
  assert.equal(opened.status, 302);
  const cookie = opened.headers.get("set-cookie")?.split(";")[0] ?? "";
  const reply = await fetch(new URL("/api/start", String(link)), { headers: { cookie } });
  const { home: folder, harnesses } = (await reply.json()) as { home: string; harnesses: { path: string }[] };
  assert.equal(folder, home);
  assert.deepEqual(
    harnesses.map((h) => h.path),
    HARNESS_IDS.map(() => ""),
  );
  assert.equal(statSync(join(home, "access-key")).mode & 0o077, 0);

  const second = start(home);
  t.after(() => second.app.kill("SIGKILL"));
  assert.equal(await Promise.race([second.ended, second.link]), 1);
  assert.match(second.output(), /already running/);
  assert.ok(existsSync(lock));

  first.app.kill("SIGTERM");
  assert.equal(await first.ended, 0);
  assert.ok(!existsSync(lock));
});

test("a port in use is named, and the folder is free again", async () => {
  const other = createServer().listen(0, "127.0.0.1");
  await new Promise((done) => other.once("listening", done));
  const home = tempHome();
  const { port } = other.address() as AddressInfo;
  const app = start(home, { PORT: String(port) });
  assert.equal(await app.ended, 1);
  assert.match(app.output(), new RegExp(`Port ${port} is in use`));
  assert.ok(!existsSync(join(home, "running.pid")));
  other.close();
});

test("closing the app waits until Docker has stopped the PDF build", async (t) => {
  const home = tempHome();
  const store = new Store(home);
  const { id } = store.create("Bird calls", "eacl");
  writeFileSync(join(store.dir(id), "paper", "main.tex"), "\\documentclass{article}");
  const bin = join(home, "bin");
  const log = join(home, "docker.log");
  mkdirSync(bin);
  // The first try finds no container, as when Docker is still creating it.
  const docker = `#!/bin/sh
echo "$1" >> "${log}"
case "$1" in
  run) exec /bin/sleep 60 ;;
  rm) [ "$(/bin/grep -c rm "${log}")" -lt 2 ] || echo "$3" ;;
esac
`;
  writeFileSync(join(bin, "docker"), docker);
  chmodSync(join(bin, "docker"), 0o755);
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n") : []);

  const app = start(home, { PATH: bin, RPP_LATEX_PATH: "" });
  t.after(() => app.app.kill("SIGKILL"));
  const link = String(await Promise.race([app.link, app.ended]));
  const opened = await fetch(link, { redirect: "manual" });
  const cookie = opened.headers.get("set-cookie")?.split(";")[0] ?? "";
  const built = await fetch(new URL(`/api/projects/${id}/build`, link), {
    method: "POST",
    headers: { cookie, "Content-Type": "application/json", Origin: new URL(link).origin },
    body: "{}",
  });
  assert.equal(built.status, 202, await built.text());
  while (!calls().includes("run")) await new Promise((done) => setTimeout(done, 20));

  app.app.kill("SIGTERM");
  assert.equal(await app.ended, 0);
  assert.equal(calls().filter((c) => c === "rm").length, 2);
  assert.ok(!existsSync(join(home, "running.pid")));
});
