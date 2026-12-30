import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { createApp } from "../../server/http/app.ts";
import { Store } from "../../server/paper/store.ts";
import { Fake, tempHome, useTool } from "../helpers.ts";
import { settle } from "../orders.ts";

function setup(t: TestContext) {
  const claude = new Fake("claude");
  const app = createApp({ store: new Store(tempHome()), harnesses: [claude] });
  t.after(() => app.close());
  const { store, room } = app;
  const { id } = store.create("T", "neurips");
  const thread = room.threads.list(id)[0]!.id;
  const send = (role: string) => room.send(id, thread, role, "Please start");
  const messages = (role: string) => room.threads.state(id, thread).chats.find((c) => c.roleId === role)!.messages;
  return { app, store, room, claude, id, thread, send, messages };
}

test("the writer starts once the author has confirmed the AI guidelines, and then never asks again", async (t) => {
  const { room, claude, id, send } = setup(t);
  const first = send("writer");
  await settle();
  assert.ok(room.policy.isAsked(id));
  assert.equal(claude.turns.length, 0);
  room.policy.answer(id, "neurips", true);
  assert.equal(await first, "ok");
  assert.equal(room.policy.isAsked(id), false);
  assert.equal(await send("writer"), "ok");
});

test("without the confirmation the writer does not start, and the message stays in the chat", async (t) => {
  const { room, claude, id, send, messages } = setup(t);
  const refused = assert.rejects(send("writer"), /not confirmed that you reviewed the AI guidelines/);
  await settle();
  room.policy.answer(id, "neurips", false);
  await refused;
  assert.equal(claude.turns.length, 0);
  assert.deepEqual(
    messages("writer").map((m) => m.status),
    ["done", "error"],
  );
  void send("writer").catch(() => {});
  await settle();
  assert.ok(room.policy.isAsked(id));
});

test("the moderator cannot start the writer around the confirmation", async (t) => {
  const { room, claude, id, send } = setup(t);
  claude.script = (turn) =>
    turn.context.role.id === "moderator"
      ? useTool(turn, "ask_teammate", { teammate: "writer", message: "Draft it" })
      : "Drafted.";
  const asked = send("moderator");
  await settle();
  assert.deepEqual(
    claude.turns.map((turn) => turn.context.role.id),
    ["moderator"],
  );
  room.policy.answer(id, "neurips", true);
  assert.match(await asked, /Drafted\./);
});

test("agents that only read or write notes need no confirmation, and one that may edit does", async (t) => {
  const { room, id, thread, send } = setup(t);
  for (const role of ["moderator", "advisor-1", "explorer", "citations"]) assert.equal(await send(role), "ok");
  room.threads.update(id, thread, {
    models: { moderator: { harness: "claude", model: "", effort: "", access: "edits" } },
  });
  void send("moderator").catch(() => {});
  await settle();
  assert.ok(room.policy.isAsked(id));
});

test("each venue has its own confirmation", async (t) => {
  const { store, room, id, send } = setup(t);
  room.policy.answer(id, "neurips", true);
  store.get(id).venue = "icml";
  const waiting = send("writer");
  await settle();
  assert.ok(room.policy.isAsked(id));
  assert.throws(() => room.policy.answer(id, "neurips", true), /The venue is ICML now/);
  store.get(id).venue = "neurips";
  room.policy.venueChanged(id);
  assert.equal(await waiting, "ok");
  assert.deepEqual(Object.keys(new Store(store.home).get(id).aiPolicy ?? {}), ["neurips"]);
});

test("stopping the writer also ends the question", async (t) => {
  const { room, id, thread, send } = setup(t);
  const stopped = assert.rejects(send("writer"), /Stopped/);
  await settle();
  room.stop(id, thread, "writer");
  await stopped;
  assert.equal(room.policy.isAsked(id), false);
});

test("a PDF build waits for the confirmation", async (t) => {
  process.env.RPP_LATEX_PATH = resolve(import.meta.dirname, "../fakes/latexmk.ts");
  t.after(() => delete process.env.RPP_LATEX_PATH);
  const { store, room, id } = setup(t);
  writeFileSync(join(store.dir(id), "paper", "main.tex"), "\\documentclass{article}\\begin{document}x\\end{document}");
  room.build(id, false);
  assert.ok(room.policy.isAsked(id));
  assert.equal(room.builds.isRunning(id), false);
  room.policy.answer(id, "neurips", true);
  await settle();
  assert.ok(room.builds.isRunning(id));
  await room.builds.stopAll();
});
