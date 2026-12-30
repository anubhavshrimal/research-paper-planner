import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { createApp } from "../../server/http/app.ts";
import { writeGuides } from "../../server/paper/guides.ts";
import type { Store } from "../../server/paper/store.ts";
import { ConfirmedStore, Fake, tempHome, useTool } from "../helpers.ts";

const SETTINGS = { team: [], rules: { every: {}, venues: {} }, favourites: [] };

/** A project where the given folder is a link to a folder elsewhere. */
function withLink(folder: string) {
  const store = new ConfirmedStore(tempHome());
  const { id } = store.create("T", "iclr");
  const outside = tempHome();
  const path = join(store.dir(id), folder);
  rmSync(path, { recursive: true, force: true });
  symlinkSync(outside, path);
  return { store, id, outside };
}

async function serve(t: TestContext, store: Store, claude = new Fake("claude")) {
  const app = createApp({ store, harnesses: [claude] });
  t.after(() => app.close());
  const port = await app.listen(0);
  const headers = { Cookie: `rpp_${port}=${app.key}`, Origin: `http://127.0.0.1:${port}` };
  const call = (method: string, path: string, body?: string) =>
    new Promise<{ status: number; text: string }>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, method, path: `/api/projects/${path}`, headers }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c)).on("end", () => resolve({ status: res.statusCode ?? 0, text }));
      });
      req.on("error", reject);
      req.end(body);
    });
  return { app, call };
}

test("an upload does not follow a link out of the project", async (t) => {
  const { store, id, outside } = withLink("library");
  const { call } = await serve(t, store);
  const reply = await call("PUT", `${id}/files/notes.md`, "hello");
  assert.equal(reply.status, 400);
  assert.match(reply.text, /library.*is a link/);
  assert.deepEqual(readdirSync(outside), []);
  assert.deepEqual(
    readdirSync(store.dir(id)).filter((name) => name.endsWith(".uploading")),
    [],
  );
});

test("guides are not written through a link, and the paper still opens and says why", async (t) => {
  const { store, id, outside } = withLink("guides");
  assert.throws(() => writeGuides(store, store.get(id), SETTINGS), /guides.*is a link/);
  const { call } = await serve(t, store);
  const reply = await call("GET", id);
  assert.equal(reply.status, 200);
  const { checks } = JSON.parse(reply.text) as { checks: { level: string; text: string }[] };
  assert.equal(checks[0]?.level, "problem");
  assert.match(checks[0]?.text ?? "", /guides.*is a link/);
  assert.deepEqual(readdirSync(outside), []);
});

test("reviews, references and shown pages are not written through a link", async (t) => {
  const { store, id, outside } = withLink("notes");
  const claude = new Fake("claude");
  const { app } = await serve(t, store, claude);
  const thread = app.room.threads.list(id)[0]!.id;
  writeFileSync(join(store.dir(id), "paper", "main.tex"), "x");
  await assert.rejects(app.room.send(id, thread, "reviewer-1", "Review it", { fresh: true }), /notes.*is a link/);
  claude.script = (turn) => useTool(turn, "show", { title: "Chart", html: "<p>Hi</p>" });
  assert.match(await app.room.send(id, thread, "writer", "Show it"), /notes.*is a link/);

  const bib = join(store.dir(id), "paper", "references.bib");
  writeFileSync(join(outside, "shared.bib"), "mine");
  symlinkSync(join(outside, "shared.bib"), bib);
  claude.script = (turn) => useTool(turn, "add_reference", { id: "1706.03762" });
  assert.match(await app.room.send(id, thread, "writer", "Add it"), /references\.bib.*is a link/);
  assert.deepEqual(readdirSync(outside), ["shared.bib"]);
  assert.equal(readFileSync(join(outside, "shared.bib"), "utf8"), "mine");
});

test("conversations are not written through a link", () => {
  const { store, id, outside } = withLink("chats");
  assert.throws(
    () => store.writeThread(id, { id: "abc", title: "T", createdAt: "", updatedAt: "", models: {} }),
    /link/,
  );
  assert.deepEqual(readdirSync(outside), []);
});

test("a name cannot climb out of the project", () => {
  const store = new ConfirmedStore(tempHome());
  const { id } = store.create("T", "iclr");
  for (const path of ["../x", "notes/../../x", "/etc/x", ""]) assert.throws(() => store.write(id, path, "x"), path);
  mkdirSync(join(store.dir(id), "notes", "a"));
  store.write(id, "notes/a/b/c.md", "x");
  assert.ok(existsSync(join(store.dir(id), "notes/a/b/c.md")));
});
