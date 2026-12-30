import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { test } from "node:test";
import type { HarnessStatus, Settings } from "../../model.ts";
import { Agents } from "../../server/harness/agents.ts";
import { createApp } from "../../server/http/app.ts";
import { Store } from "../../server/paper/store.ts";
import { Fake, tempHome } from "../helpers.ts";

async function open(t: TestContext, harnesses: Fake[]) {
  const app = createApp({ store: new Store(tempHome()), harnesses });
  t.after(() => app.close());
  const port = await app.listen(0);
  const origin = `http://127.0.0.1:${port}`;
  const headers = { Cookie: `rpp_${port}=${app.key}`, Origin: origin, "Content-Type": "application/json" };
  return async (method: string, path: string, body?: unknown) => {
    const signal = AbortSignal.timeout(2000);
    const reply = await fetch(`${origin}/api/${path}`, { method, headers, signal, body: JSON.stringify(body) });
    return { status: reply.status, body: (await reply.json()) as Record<string, unknown> };
  };
}

const forever = () => new Promise<HarnessStatus>(() => {});

test("the app opens while an agent's check hangs", async (t) => {
  const claude = new Fake("claude");
  claude.check = forever;
  const call = await open(t, [claude, new Fake("codex")]);
  const { body } = await call("GET", "start");
  assert.deepEqual(
    (body.harnesses as { id: string; path: string }[]).map((h) => [h.id, h.path]),
    [
      ["claude", "/fake"],
      ["codex", "/fake"],
    ],
  );
  assert.deepEqual((await call("GET", "agents/codex")).body, { version: "1", models: [] });
  assert.equal((await call("GET", "agents/other")).status, 400);
});

test("a check that fails or takes too long is that agent's problem only", async (t) => {
  // The time limit alone does not keep Node running.
  const awake = setInterval(() => {}, 1000);
  t.after(() => clearInterval(awake));
  const [broken, slow] = [new Fake("claude"), new Fake("codex")];
  broken.check = () => Promise.reject(new Error("It broke."));
  slow.check = forever;
  const agents = new Agents([broken, slow], 20);
  assert.equal((await agents.status("claude")).problem, "It broke.");
  assert.equal((await agents.status("codex")).problem, "codex did not answer within 0.02 seconds.");
});

test("a check runs once, and again when asked or when the program moves", async () => {
  const claude = new Fake("claude");
  let checks = 0;
  claude.check = async () => ({ version: String(++checks), models: [] });
  const agents = new Agents([claude]);
  const version = async (status: Promise<HarnessStatus>) => (await status).version;
  assert.deepEqual(await Promise.all([version(agents.status("claude")), version(agents.status("claude"))]), ["1", "1"]);
  assert.equal(await version(agents.checkAgain("claude")), "2");
  claude.path = "/elsewhere";
  assert.equal(await version(agents.status("claude")), "3");
  claude.path = "";
  assert.equal(await version(agents.status("claude")), "");
  assert.equal(checks, 3);
});

test("until the author saves a team, it takes in what they install", async (t) => {
  const [claude, codex] = [new Fake("claude"), new Fake("codex")];
  codex.path = "";
  const call = await open(t, [claude, codex]);
  const settings = async () => (await call("GET", "start")).body.settings as Settings;
  const reviewer = async () => (await settings()).team.find((r) => r.id === "reviewer-2")?.harness;
  assert.equal(await reviewer(), "claude");
  codex.path = "/fake";
  assert.equal(await reviewer(), "codex");
  const { team } = await settings();
  assert.equal((await call("PATCH", "settings", { team: { roles: team, base: team } })).status, 200);
  codex.path = "";
  assert.equal(await reviewer(), "codex");
});

test("starring a model leaves the agents alone, and new rules reach them", async (t) => {
  const codex = new Fake("codex");
  let resets = 0;
  codex.reset = () => resets++;
  const call = await open(t, [new Fake("claude"), codex]);
  await call("PATCH", "settings", { favourite: { key: "codex:", isOn: true } });
  assert.equal(resets, 0);
  await call("PATCH", "settings", { rule: { guide: "general", text: "Be brief.", base: "" } });
  assert.equal(resets, 1);
});
