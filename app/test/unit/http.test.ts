import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { BuildState, RewindPreview, RuleChange, Settings, SettingsChange } from "../../model.ts";
import { createApp } from "../../server/http/app.ts";
import { Store } from "../../server/paper/store.ts";
import { Fake, tempHome } from "../helpers.ts";

process.env.RPP_LATEX_PATH = join(import.meta.dirname, "../fakes/latexmk.ts");
const claude = new Fake("claude");
const app = createApp({ store: new Store(tempHome()), harnesses: [claude, new Fake("codex")] });
let port = 0;
before(async () => {
  port = await app.listen(0);
});
after(() => app.close());

function call(
  method: string,
  path: string,
  { headers = {}, body, auth = true }: { headers?: Record<string, string>; body?: unknown; auth?: boolean } = {},
) {
  return new Promise<{ status: number; text: string; headers: Record<string, unknown> }>((resolve, reject) => {
    const all = {
      ...(auth ? { Cookie: `rpp_${port}=${app.key}`, Origin: `http://127.0.0.1:${port}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    };
    const req = request({ host: "127.0.0.1", port, method, path, headers: all }, (res) => {
      let text = "";
      res
        .on("data", (c) => (text += c))
        .on("end", () => resolve({ status: res.statusCode ?? 0, text, headers: res.headers }));
    });
    req.on("error", reject);
    req.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
  });
}

test("it listens on this computer only", () => {
  assert.equal((app.server.address() as { address: string }).address, "127.0.0.1");
});

test("requests need the key, a local host and the same origin", async () => {
  assert.equal((await call("GET", "/api/start", { auth: false })).status, 401);
  assert.equal(
    (await call("GET", "/api/start", { auth: false, headers: { Cookie: `rpp_${port}=wrong` } })).status,
    401,
  );
  assert.equal((await call("GET", "/?key=wrong", { auth: false })).status, 401);
  assert.equal((await call("GET", "/api/start", { headers: { Host: `evil.example:${port}` } })).status, 403);
  assert.equal((await call("GET", "/api/start", { headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal(
    (
      await call("POST", "/api/projects", {
        auth: false,
        headers: { Cookie: `rpp_${port}=${app.key}` },
        body: { title: "x", venue: "iclr" },
      })
    ).status,
    403,
  );
  const login = await call("GET", `/?key=${app.key}`, { auth: false });
  assert.equal(login.status, 302);
  assert.match(String(login.headers["set-cookie"]), /HttpOnly; SameSite=Strict/);
  assert.equal((await call("GET", "/api/start")).status, 200);
});

test("the tools endpoint refuses browsers and unknown tokens", async () => {
  assert.equal((await call("POST", "/mcp", { body: {} })).status, 403);
  assert.equal(
    (await call("POST", "/mcp", { auth: false, headers: { Authorization: "Bearer nope" }, body: {} })).status,
    401,
  );
});

test("the tools endpoint refuses other host names", async () => {
  const headers = { Host: `evil.example:${port}`, Authorization: "Bearer nope" };
  assert.equal((await call("POST", "/mcp", { auth: false, headers, body: {} })).status, 403);
});

test("a new title, venue and rules reach the team and the guide files", async () => {
  const p = app.store.create("Old title", "iclr");
  const change = (body: unknown) => call("PATCH", `/api/projects/${p.id}`, { body });
  await change({ title: "New title", venue: "acl", rule: { guide: "abstract", text: "RULE", base: "" } });
  assert.deepEqual([p.title, p.venue], ["New title", "acl"]);
  assert.match(p.log.at(-1)!.text, /New title[\s\S]*guides\/venue\.md[\s\S]*rules/);
  const guide = (name: string) => readFileSync(join(app.store.dir(p.id), "guides", name), "utf8");
  assert.match(guide("venue.md"), /# ACL/);
  assert.match(guide("sections/abstract.md"), /RULE/);
  assert.match(readFileSync(join(app.store.dir(p.id), "STORY.md"), "utf8"), /New title/);
});

test("the team stays as it is while someone replies, and favourites can still change", async () => {
  const p = app.store.create("Busy", "iclr");
  const { settings } = JSON.parse((await call("GET", "/api/start")).text) as { settings: Settings };
  let finish = (_: string) => {};
  claude.script = () => new Promise((done) => (finish = done));
  const reply = app.room.send(p.id, app.room.threads.list(p.id)[0]!.id, "moderator", "hi");
  const save = (change: SettingsChange) => call("PATCH", "/api/settings", { body: change });
  const team = settings.team.map((r) => ({ ...r, name: `${r.name}!` }));
  const newTeam = { team: { roles: team, base: settings.team } };
  assert.match((await save(newTeam)).text, /still replying/);
  assert.equal((await save({ favourite: { key: "claude:opus", isOn: true } })).status, 200);
  finish("ok");
  await reply;
  while (app.room.chats.busy()) await new Promise((r) => setTimeout(r, 5));
  assert.equal((await save(newTeam)).status, 200);
  assert.deepEqual(app.store.readSettings()?.team, team);
});

test("an upload over the limit leaves nothing behind", async () => {
  const p = app.store.create("Big", "iclr");
  const chunk = Buffer.alloc(10_000_000);
  const status = await new Promise((done) => {
    const headers = { Cookie: `rpp_${port}=${app.key}`, Origin: `http://127.0.0.1:${port}` };
    const path = `/api/projects/${p.id}/files/big.bin`;
    const req = request({ host: "127.0.0.1", port, method: "PUT", path, headers }, (res) => done(res.statusCode));
    req.on("error", () => {});
    for (let i = 0; i < 11; i++) req.write(chunk);
    req.end();
  });
  assert.equal(status, 413);
  assert.deepEqual(readdirSync(join(app.store.dir(p.id), "library")), []);
  assert.ok(!readdirSync(app.store.dir(p.id)).some((name) => name.endsWith(".uploading")));
});

test("a project can be filled, uploaded to, chatted about and exported", async () => {
  const { id } = JSON.parse((await call("POST", "/api/projects", { body: { title: "Test", venue: "iclr" } })).text) as {
    id: string;
  };
  assert.equal((await call("PUT", `/api/projects/${id}/answers/q1_1`, { body: { text: "Hi" } })).status, 200);
  assert.equal((await call("PUT", `/api/projects/${id}/answers/nope`, { body: { text: "Hi" } })).status, 400);
  assert.equal(
    (
      await call("PUT", `/api/projects/${id}/files/..%2F..%2Fpage.html`, {
        headers: { "Content-Type": "text/html" },
        body: "<script>1</script>",
      })
    ).status,
    200,
  );
  const file = await call("GET", `/api/projects/${id}/files?path=library/page.html`);
  assert.match(String(file.headers["content-type"]), /text\/plain/);
  assert.match(String(file.headers["content-security-policy"]), /sandbox/);
  const page = await call("GET", `/api/projects/${id}/files?path=library/page.html&page`, {
    headers: { "Sec-Fetch-Dest": "iframe" },
  });
  assert.match(
    String((await call("GET", `/api/projects/${id}/files?path=library/page.html&page`)).headers["content-type"]),
    /text\/plain/,
  );
  assert.match(String(page.headers["content-type"]), /text\/html/);
  assert.match(String(page.headers["content-security-policy"]), /^sandbox; default-src 'none'/);
  assert.ok(!String(page.headers["content-security-policy"]).match(/allow-|script-src/));
  assert.equal((await call("GET", `/api/projects/${id}/files?path=../../access-key`)).status, 400);
  claude.script = () => "Hello there";
  const threadId = (JSON.parse((await call("GET", `/api/projects/${id}`)).text) as { threads: { id: string }[] })
    .threads[0]?.id;
  const thread = `/api/projects/${id}/threads/${threadId}`;
  assert.equal((await call("POST", `${thread}/messages/moderator`, { body: { text: "Hi" } })).status, 202);
  assert.equal((await call("POST", `${thread}/messages/moderator`, { body: { text: " " } })).status, 400);
  assert.equal(
    (
      await call("POST", `${thread}/messages/moderator`, {
        body: { text: "", quotes: [{ from: "moderator", text: "x".repeat(8001), comment: "" }] },
      })
    ).status,
    400,
  );
  while (app.room.chats.busy()) await new Promise((r) => setTimeout(r, 5));
  assert.match((await call("GET", thread)).text, /Hello there/);
  assert.equal(
    (
      await call("PATCH", thread, {
        body: { title: "Renamed", models: { moderator: { harness: "claude", model: "--x", effort: "" } } },
      })
    ).status,
    400,
  );
  assert.equal((await call("PATCH", thread, { body: { title: "Renamed" } })).status, 200);
  const fork = JSON.parse((await call("POST", `${thread}/fork`, { body: { side: true } })).text) as {
    id: string;
    parentId: string;
  };
  assert.equal(fork.parentId, threadId);
  assert.equal((await call("DELETE", `/api/projects/${id}/threads/${fork.id}`)).status, 200);
  assert.equal((await call("GET", `/api/projects/${id}/threads/..%2F..`)).status, 400);
  const exported = (await call("GET", `/api/projects/${id}/export`)).text;
  assert.equal(
    (await call("POST", "/api/import", { body: { data: JSON.parse(exported), venue: "iclr" } })).status,
    200,
  );
  assert.equal((await call("DELETE", `/api/projects/${id}`)).status, 200);
  assert.equal((await call("GET", `/api/projects/${id}`)).status, 400);
});

test("an answer is not saved over one that changed in the meantime", async () => {
  const { store } = app;
  const { id } = store.create("Two tabs", "iclr");
  const put = async (body: object) =>
    JSON.parse((await call("PUT", `/api/projects/${id}/answers/q1_1`, { body })).text) as object;
  const text = () => store.get(id).answers.q1_1?.text;
  assert.ok("savedAt" in (await put({ text: "a", base: "", edit: { id: "tab-1", step: 1 } })));
  assert.ok("savedAt" in (await put({ text: "ab", base: "", edit: { id: "tab-1", step: 3 } })));
  assert.deepEqual(await put({ text: "a", base: "", edit: { id: "tab-1", step: 2 } }), { other: "ab" });
  assert.deepEqual(await put({ text: "c", base: "", edit: { id: "tab-2", step: 1 } }), { other: "ab" });
  assert.equal(text(), "ab");
  assert.ok("savedAt" in (await put({ text: "c", base: "ab", edit: { id: "tab-2", step: 2 } })));
  assert.deepEqual(await put({ text: "abc", base: "", edit: { id: "tab-1", step: 4 } }), { other: "c" });
  assert.equal(text(), "c");
});

test("a message sent twice runs once, and one that the page took back is refused", async () => {
  const p = app.store.create("Once", "iclr");
  const top = app.room.threads.list(p.id)[0]!.id;
  const before = claude.turns.length;
  claude.script = () => "ok";
  const say = (id: string) =>
    call("POST", `/api/projects/${p.id}/threads/${top}/messages/moderator`, {
      headers: { "X-Submission": id },
      body: { text: id },
    });
  const ask = async (...ids: string[]) =>
    JSON.parse((await call("POST", `/api/projects/${p.id}/submissions`, { body: { ids } })).text) as object;
  assert.equal((await say("one")).status, 202);
  assert.equal((await say("one")).status, 202);
  assert.deepEqual(await ask("one", "two"), { received: ["one"] });
  assert.match((await say("two")).text, /went back to the message box/);
  assert.deepEqual(await ask("two"), { received: [] });
  while (app.room.chats.busy()) await new Promise((r) => setTimeout(r, 5));
  assert.equal(claude.turns.length, before + 1);
  assert.deepEqual(new Store(app.store.home).submissions(p.id), { received: ["one"], withdrawn: ["two"] });
});

test("a crash right after a message was noted loses nothing", async () => {
  const p = app.store.create("Crash", "iclr");
  const top = app.room.threads.list(p.id)[0]!.id;
  const chat = `/api/projects/${p.id}/threads/${top}`;
  const note = app.store.noteSubmission;
  const onDisk: string[] = [];
  app.store.noteSubmission = (...args) => {
    note.apply(app.store, args);
    const { queue, messages } = new Store(app.store.home).readChat(p.id, top, "moderator");
    onDisk.push([...queue, ...messages].map((m) => m.text).join());
  };
  let finish = (_: string) => {};
  claude.script = () => new Promise((done) => (finish = done));
  const say = (text: string) =>
    call("POST", `${chat}/messages/moderator`, { headers: { "X-Submission": text }, body: { text } });
  await say("one");
  await say("two");
  const [waiting] = app.room.chats.open(p.id, top, "moderator").chat.queue;
  const take = () => call("DELETE", `${chat}/queue/moderator/${waiting!.id}`, { headers: { "X-Submission": "take" } });
  const { status } = await take();
  app.store.noteSubmission = note;
  finish("ok");
  claude.script = () => "ok";
  while (app.room.chats.busy()) await new Promise((r) => setTimeout(r, 5));
  assert.equal(status, 200);
  assert.deepEqual(onDisk, ["one", "two,one", "two,one"]);
});

test("a message that was sent already cannot be taken out of the queue", async () => {
  const p = app.store.create("Gone", "iclr");
  const top = app.room.threads.list(p.id)[0]!.id;
  const path = `/api/projects/${p.id}/threads/${top}/queue/moderator/gone`;
  assert.equal((await call("DELETE", path, { headers: { "X-Submission": "t" } })).status, 400);
  const { text } = await call("POST", `/api/projects/${p.id}/submissions`, { body: { ids: ["t"] } });
  assert.deepEqual(JSON.parse(text), { received: [] });
});

test("closing a chat keeps it when someone who left the team spoke in it, or when it is no side chat now", async () => {
  const p = app.store.create("Close", "iclr");
  const { threads } = app.room;
  const top = threads.list(p.id)[0]!.id;
  const [empty, old, own] = [1, 2, 3].map(() => threads.fork(p.id, top, { side: true }).id);
  const message = { id: "m", from: "gone", text: "hi", at: "", status: "done" as const, turn: "t" };
  app.store.writeChat(p.id, old!, { ...app.store.readChat(p.id, old!, "gone"), messages: [message] });
  threads.promote(p.id, own!);
  for (const id of [empty, old, own])
    assert.equal((await call("DELETE", `/api/projects/${p.id}/threads/${id}?unused`)).status, 200);
  assert.deepEqual(
    threads
      .list(p.id)
      .map((t) => t.id)
      .sort(),
    [top, old!, own!].sort(),
  );
});

test("a message that the app refused can be sent again", async () => {
  const p = app.store.create("Refused", "iclr");
  const top = app.room.threads.list(p.id)[0]!.id;
  const review = () =>
    call("POST", `/api/projects/${p.id}/threads/${top}/tasks/judge`, { headers: { "X-Submission": "r" }, body: {} });
  assert.equal((await review()).status, 400);
  writeFileSync(join(app.store.dir(p.id), "paper", "main.tex"), "x");
  assert.equal((await review()).status, 202);
  while (app.room.chats.busy()) await new Promise((r) => setTimeout(r, 5));
});

test("files go back only with the state that the author saw", async () => {
  const p = app.store.create("Seen", "iclr");
  const top = app.room.threads.list(p.id)[0]!.id;
  await app.room.send(p.id, top, "moderator", "hi");
  while (app.room.chats.busy()) await new Promise((r) => setTimeout(r, 5));
  const [turn] = app.room.chats.open(p.id, top, "moderator").chat.turns;
  const path = `/api/projects/${p.id}/threads/${top}/rewind/moderator/${turn!.id}`;
  const post = async (body: object) => JSON.parse((await call("POST", path, { body })).text) as Record<string, unknown>;
  app.store.setAnswer(p.id, "q1_1", "seen", "you");
  const { seen } = JSON.parse((await call("GET", path)).text) as RewindPreview;
  assert.equal((await call("POST", path, { body: { files: true } })).status, 400);
  app.store.setAnswer(p.id, "q1_2", "not seen", "you");
  const { other } = (await post({ files: true, seen })) as { other: RewindPreview };
  assert.deepEqual(other.changes?.answers, ["q1_1", "q1_2"]);
  assert.equal(p.answers.q1_2?.text, "not seen");
  assert.equal((await post({ files: true, seen: other.seen })).text, "hi");
  assert.deepEqual(p.answers, {});
});

test("a suggestion is not accepted blank, or over an answer that the author has not seen", async () => {
  const p = app.store.create("Suggested", "iclr");
  const threadId = app.room.threads.list(p.id)[0]!.id;
  const add = (id: string) =>
    p.proposals.push({
      ...{ id, questionId: "q1_1", text: "theirs", reason: "", options: [], many: false, by: "moderator" },
      ...{ at: "", status: "open", threadId, turn: "" },
    });
  const accept = (id: string, body: object) =>
    call("POST", `/api/projects/${p.id}/proposals/${id}`, { body: { action: "accept", ...body } });
  add("a");
  assert.match((await accept("a", { text: " " })).text, /Write an answer first/);
  app.store.setAnswer(p.id, "q1_1", "mine", "you");
  assert.deepEqual(JSON.parse((await accept("a", { text: "theirs", base: "" })).text), { other: "mine" });
  assert.equal(p.answers.q1_1?.text, "mine");
  await accept("a", { text: "theirs", base: "mine" });
  assert.equal(p.answers.q1_1?.text, "theirs");
});

test("a request with no known change is refused, and nothing changes", async () => {
  const p = app.store.create("Unchanged", "iclr");
  const before = structuredClone(p);
  const top = app.room.threads.list(p.id)[0]!.id;
  for (const [method, path] of [
    ["PATCH", `/api/projects/${p.id}`],
    ["PATCH", `/api/projects/${p.id}/threads/${top}`],
    ["PATCH", "/api/settings"],
  ] as const)
    for (const body of [{}, { rules: { general: "Keep this" } }, { base: "Unchanged" }]) {
      const { status, text } = await call(method, path, { body });
      assert.equal(status, 400, path);
      assert.match(text, /There is no change in that request/, path);
    }
  assert.deepEqual(app.store.get(p.id), before);
});

test("a rule for one paper is not saved over one that changed in the meantime", async () => {
  const p = app.store.create("Rules", "iclr");
  const save = async (rule: RuleChange) =>
    JSON.parse((await call("PATCH", `/api/projects/${p.id}`, { body: { rule } })).text) as { other?: string };
  await save({ guide: "general", text: "a", base: "" });
  await save({ guide: "abstract", text: "b", base: "" });
  assert.deepEqual(await save({ guide: "general", text: "c", base: "" }), { other: "a" });
  assert.deepEqual(p.rules, { general: "a", abstract: "b" });
  await save({ guide: "general", text: "", base: "a" });
  assert.deepEqual(p.rules, { abstract: "b" });
});

test("no request changes a paper in an unknown format", async () => {
  const folder = join(app.store.home, "projects", "older");
  const thread = join(folder, "chats", "abc", "thread.json");
  mkdirSync(join(folder, "chats", "abc"), { recursive: true });
  writeFileSync(join(folder, "project.json"), JSON.stringify({ title: "Older" }));
  writeFileSync(thread, JSON.stringify({ id: "abc", title: "Talk", createdAt: "", updatedAt: "" }));
  const text = readFileSync(thread, "utf8");
  for (const [method, path] of [
    ["PATCH", "threads/abc"],
    ["DELETE", "threads/abc"],
    ["POST", "threads"],
    ["PUT", "files/x.txt"],
    ["DELETE", ""],
  ] as const) {
    const reply = await call(
      method,
      `/api/projects/older/${path}`,
      method === "DELETE" ? {} : { body: { title: "Changed" } },
    );
    assert.equal(reply.status, 400);
    assert.match(reply.text, /cannot open this paper/);
  }
  assert.equal(readFileSync(thread, "utf8"), text);
  assert.deepEqual(readdirSync(folder).sort(), ["chats", "project.json"]);
  assert.deepEqual(readdirSync(join(folder, "chats")), ["abc"]);
});

test("the largest paper a browser can store can be imported", async () => {
  const data = { paperTitle: "Long", answers: { q1_1: "\u8a9e".repeat(5_000_000) } };
  assert.equal((await call("POST", "/api/import", { body: { data, venue: "acl" } })).status, 200);
});

test("two uploads of the same file at once leave one whole file", async () => {
  const p = app.store.create("Up", "iclr");
  const sizes = [2_000_000, 3_000_000];
  const done = await Promise.all(
    sizes.map((n) =>
      call("PUT", `/api/projects/${p.id}/files/a.txt`, {
        headers: { "Content-Type": "text/plain" },
        body: String(n)[0]!.repeat(n),
      }),
    ),
  );
  assert.deepEqual(
    done.map((r) => r.status),
    [200, 200],
  );
  const { text } = await call("GET", `/api/projects/${p.id}/files?path=library/a.txt`);
  assert.ok(sizes.includes(text.length) && new Set(text).size === 1);
});

test("the author can withdraw a decision", async () => {
  const p = app.store.create("Decide", "iclr");
  p.decisions.push({ text: "Call it X", reason: "", rejected: "", at: "2026-01-01T00:00:00.000Z" });
  assert.equal(
    (await call("DELETE", `/api/projects/${p.id}/decisions/${encodeURIComponent("2026-01-01T00:00:00.000Z")}`)).status,
    200,
  );
  assert.equal(p.decisions.length, 0);
  assert.match(p.log.at(-1)?.text ?? "", /withdrew/);
});

test("accepting a suggestion makes it the answer, with the author's edits", async () => {
  const p = app.store.create("Suggest", "iclr");
  const rest = {
    reason: "",
    by: "moderator",
    at: "",
    status: "open" as const,
    options: [],
    many: false,
    threadId: "",
    turn: "",
  };
  p.proposals.push(
    { id: "a", questionId: "q1_1", text: "theirs", ...rest },
    { id: "b", questionId: "q1_2", text: "no", ...rest },
  );
  const empty = { action: "reply", text: "  " };
  assert.equal((await call("POST", `/api/projects/${p.id}/proposals/a`, { body: empty })).status, 400);
  assert.equal(p.proposals[0]?.status, "open");
  await call("POST", `/api/projects/${p.id}/proposals/a`, { body: { action: "accept", text: "mine" } });
  await call("POST", `/api/projects/${p.id}/proposals/b`, { body: { action: "reject" } });
  assert.equal(app.store.get(p.id).answers.q1_1?.text, "mine");
  assert.equal(app.store.get(p.id).answers.q1_2, undefined);
  assert.match(app.store.get(p.id).log.at(-1)?.text ?? "", /rejected/);
});

test("the example PDF is current until the author edits a source file", async () => {
  const opened = await call("POST", "/api/example", { body: {} });
  assert.equal(opened.status, 200);
  const { id } = JSON.parse(opened.text) as { id: string };
  const path = `/api/projects/${id}`;
  const pdf = async () => (JSON.parse((await call("GET", path)).text) as { build: BuildState }).build.pdf;
  assert.equal((await call("GET", `${path}/files?path=build/paper.pdf`)).headers["content-type"], "application/pdf");
  assert.equal((await pdf())?.isOld, false);
  app.store.write(id, "paper/sections/introduction.tex", "A different opening.");
  assert.equal((await pdf())?.isOld, true);
});

test("a build is started, watched and stopped, and a paper is not deleted under it", async () => {
  const { id } = app.store.create("Builds", "acl");
  const main = join(app.store.dir(id), "paper", "main.tex");
  const path = `/api/projects/${id}`;
  const state = async () => (JSON.parse((await call("GET", path)).text) as { build: BuildState }).build;
  const finished = async () => {
    for (let i = 0; i < 500 && (await state()).isRunning; i++) await new Promise((done) => setTimeout(done, 10));
    return state();
  };
  assert.deepEqual(JSON.parse((await call("GET", "/api/latex")).text), { engine: "latexmk" });
  assert.equal((await call("GET", `${path}/files?path=build/paper.pdf`)).status, 400);

  writeFileSync(main, "\\documentclass{article}\n\\slow\n");
  assert.equal((await call("POST", `${path}/build`, { body: {} })).status, 202);
  assert.equal((await state()).isRunning, true);
  assert.equal((await call("POST", `${path}/build`, { body: {} })).status, 400);
  assert.match((await call("DELETE", path)).text, /still being built/);
  assert.equal((await call("DELETE", `${path}/build`)).status, 200);
  assert.equal((await finished()).last?.status, "stopped");

  writeFileSync(main, "\\documentclass{article}\n");
  await call("POST", `${path}/build`, { body: {} });
  assert.equal((await finished()).pdf?.pages, 3);
  const pdf = await call("GET", `${path}/files?path=build/paper.pdf`);
  assert.equal(pdf.headers["content-type"], "application/pdf");
  assert.equal(pdf.headers["x-content-type-options"], "nosniff");
  assert.equal((await call("GET", `${path}/files?path=build/paper.pdf`, { auth: false })).status, 401);
  assert.equal(
    (await call("POST", `${path}/build`, { headers: { Origin: "https://evil.example" }, body: {} })).status,
    403,
  );
  assert.equal((await call("DELETE", path)).status, 200);
});
