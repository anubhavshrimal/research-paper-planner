import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Store } from "../../server/paper/store.ts";
import { Room } from "../../server/room/room.ts";
import { defaultTeam } from "../../server/team/team.ts";
import { Fake, tempHome } from "../helpers.ts";

const settings = { team: defaultTeam(["claude"]), rules: { every: {}, venues: {} }, favourites: [] };
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok());
};
function openRoom(home = tempHome()) {
  const store = new Store(home);
  const claude = new Fake("claude");
  const room = new Room(store, [claude, new Fake("codex")], () => settings);
  const prompts = (kind: string) => claude.turns.filter((t) => t.context.role.kind === kind).map((t) => t.prompt);
  return { store, claude, room, prompts };
}
function withPaper() {
  const opened = openRoom();
  const { id } = opened.store.create("T", "iclr");
  writeFileSync(join(opened.store.dir(id), "paper", "main.tex"), "x");
  const top = opened.room.threads.list(id)[0]!.id;
  return { ...opened, id, top };
}
const queueOf = (room: Room, id: string, top: string) =>
  room.threads.state(id, top).chats.find((c) => c.roleId === "moderator")!.queue;

test("a comparison cut off by a restart does not block the chat, and can run again", async () => {
  const before = withPaper();
  const { id, top } = before;
  before.claude.script = () => new Promise(() => {});
  before.room.runTask(id, top, "judge");
  await until(() => before.claude.turns.length === 2);

  const { claude, room, prompts } = openRoom(before.store.home);
  const [comparison] = queueOf(room, id, top);
  assert.equal(comparison?.after, undefined);
  assert.equal(comparison?.failed, true);
  room.post(id, top, "moderator", "hello");
  await until(() => !room.chats.busy());
  assert.equal(prompts("moderator").length, 1);
  assert.match(prompts("moderator")[0]!, /hello$/);
  assert.equal(queueOf(room, id, top).length, 1);

  claude.script = () => "text";
  room.sendNow(id, top, "moderator", comparison!.id);
  await until(() => prompts("moderator").length === 2 && !room.chats.busy());
  assert.equal(prompts("reviewer").length, 2);
  assert.equal(queueOf(room, id, top).length, 0);
});

test("a comparison whose reviewers all fail waits for the author, and lets other messages go", async () => {
  const { claude, room, prompts, id, top } = withPaper();
  claude.script = (t) => {
    if (t.context.role.kind === "reviewer") throw new Error("Not signed in.");
    return "ok";
  };
  room.runTask(id, top, "judge");
  room.post(id, top, "moderator", "hello");
  await until(() => prompts("moderator").length === 1 && !room.chats.busy());
  assert.match(prompts("moderator")[0]!, /hello$/);
  assert.equal(queueOf(room, id, top)[0]?.failed, true);
  room.unqueue(id, top, "moderator", queueOf(room, id, top)[0]!.id);
  assert.equal(queueOf(room, id, top).length, 0);
});

test("the moderator gets only this comparison's reports, and who did not finish", async () => {
  const { store, claude, room, prompts, id, top } = withPaper();
  const reviews = join(store.dir(id), "notes", "reviews");
  mkdirSync(reviews, { recursive: true });
  writeFileSync(join(reviews, "2020-01-01T0000-reviewer-2.md"), "about an earlier draft");
  claude.script = (t) => {
    if (t.context.role.id === "reviewer-2") throw new Error("Not signed in.");
    return t.context.role.id === "reviewer-1" ? "about this draft" : "ok";
  };
  room.runTask(id, top, "judge");
  await until(() => prompts("moderator").length === 1 && !room.chats.busy());
  const [prompt = ""] = prompts("moderator");
  const paths = prompt.match(/notes\/reviews\/\S+\.md/g) ?? [];
  assert.equal(paths.length, 1);
  assert.equal(readFileSync(join(store.dir(id), paths[0]!), "utf8").trim(), "about this draft");
  assert.match(prompt, /Reviewer 2 did not finish: Not signed in\./);
  assert.doesNotMatch(prompt, /newest/);
});
