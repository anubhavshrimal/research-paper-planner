import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Store } from "../../server/paper/store.ts";
import { Room } from "../../server/room/room.ts";
import { defaultTeam } from "../../server/team/team.ts";
import { Fake, goBack, tempHome } from "../helpers.ts";

async function until(check: () => boolean) {
  while (!check()) await new Promise((r) => setTimeout(r, 2));
}

function setup() {
  const store = new Store(tempHome());
  const claude = new Fake("claude");
  const settings = { team: defaultTeam(["claude"]), rules: { every: {}, venues: {} }, favourites: [] };
  const room = new Room(store, [claude], () => settings);
  const { id } = store.create("T", "iclr");
  const thread = room.threads.list(id)[0]!.id;
  const send = (role: string, text: string, fresh = false) => room.send(id, thread, role, text, { fresh });
  const messages = (role: string) =>
    room.threads
      .state(id, thread)
      .chats.find((c) => c.roleId === role)!
      .messages.map((m) => [m.from, m.status, m.text]);
  return { room, claude, id, thread, send, messages, folder: store.dir(id) };
}

test("every fresh review keeps its own report", async () => {
  const { claude, send, folder } = setup();
  writeFileSync(join(folder, "paper", "main.tex"), "x");
  for (const text of ["first", "second"]) {
    claude.script = () => text;
    await send("reviewer-1", "Review it", true);
  }
  const reviews = join(folder, "notes", "reviews");
  const reports = readdirSync(reviews).map((name) => readFileSync(join(reviews, name), "utf8"));
  assert.deepEqual(reports.sort(), ["first\n", "second\n"]);
});

test("a message stays in the chat when its turn cannot be prepared, and can be sent again", async () => {
  const { room, claude, id, thread, send, messages, folder } = setup();
  rmSync(join(folder, "paper"), { recursive: true });
  await assert.rejects(send("reviewer-1", "Look at my paper"), /no paper to review/);
  assert.equal(claude.turns.length, 0);
  const [question, failure, ...rest] = messages("reviewer-1");
  assert.deepEqual(question, ["you", "done", "Look at my paper"]);
  assert.deepEqual(failure?.slice(0, 2), ["reviewer-1", "error"]);
  assert.deepEqual(rest, []);
  assert.equal(room.chats.busy(), false);

  mkdirSync(join(folder, "paper"));
  const { turn } = room.threads.state(id, thread).chats.find((c) => c.roleId === "reviewer-1")!.messages[0]!;
  assert.equal(goBack(room, id, thread, "reviewer-1", turn, false).text, "Look at my paper");
  await send("reviewer-1", "Look at my paper");
  assert.deepEqual(messages("reviewer-1").at(-1), ["reviewer-1", "done", "ok"]);
});

test("a reviewer keeps its copy of the paper after a turn that failed", async () => {
  const { claude, send, folder } = setup();
  writeFileSync(join(folder, "paper", "main.tex"), "x");
  await send("reviewer-1", "Review it", true);
  await rmSync(join(folder, "paper"), { recursive: true });
  await assert.rejects(send("reviewer-1", "Review it", true));
  await send("reviewer-1", "Why?");
  assert.equal(claude.turns[1]!.cwd, claude.turns[0]!.cwd);
});

test("going back to a task returns the task and what the author typed, not the title it was shown with", async () => {
  const { room, id, thread, send } = setup();
  const back = async (n: number) => {
    await until(() => !room.chats.busy());
    const { turn } = room.threads.state(id, thread).chats[0]!.messages[n]!;
    return goBack(room, id, thread, "moderator", turn, false);
  };
  room.runTask(id, thread, "discuss", { note: "Is it new?", questions: ["q1_1"] });
  assert.deepEqual(await back(0), {
    text: "Is it new?",
    task: { id: "discuss", questions: ["q1_1"] },
    quotes: [],
  });
  await send("moderator", "**Mine**");
  assert.equal((await back(0)).text, "**Mine**");
});

test("the first message names a conversation, unless the author did", async () => {
  const { room, id, thread } = setup();
  const titleAfter = async (threadId: string, text: string) => {
    await room.send(id, threadId, "moderator", text);
    return room.threads.state(id, threadId).thread.title;
  };
  assert.equal(await titleAfter(room.threads.create(id).id, "Which birds?"), "Which birds?");
  const side = room.threads.fork(id, thread, { side: true });
  assert.equal(side.title, "Side chat");
  assert.equal(await titleAfter(side.id, "Which **calls**?"), "Which calls?");
  assert.equal(await titleAfter(side.id, "And now?"), "Which calls?");
  const renamed = room.threads.create(id);
  room.threads.update(id, renamed.id, { title: "Side chat" });
  assert.equal(await titleAfter(renamed.id, "Which birds?"), "Side chat");
});

test("a reply stopped before it began is stored without text", async () => {
  const { room, claude, id, thread, send, messages } = setup();
  claude.script = () => new Promise(() => {});
  const work = send("moderator", "go");
  await until(() => claude.turns.length === 1);
  room.stop(id, thread, "moderator");
  await assert.rejects(work);
  assert.deepEqual(messages("moderator").at(-1), ["moderator", "stopped", ""]);
  room.chats.forget(id);
  assert.deepEqual(messages("moderator").at(-1), ["moderator", "stopped", ""]);
});
