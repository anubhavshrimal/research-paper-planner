import assert from "node:assert/strict";
import { test } from "node:test";
import type { Access, HarnessId } from "../../model.ts";
import { createApp } from "../../server/http/app.ts";
import { Store } from "../../server/paper/store.ts";
import { Room } from "../../server/room/room.ts";
import { defaultTeam } from "../../server/team/team.ts";
import { Fake, tempHome } from "../helpers.ts";

function setup(access: Access[]) {
  const store = new Store(tempHome());
  const agent = new Fake("claude", access);
  const settings = { team: defaultTeam(["claude"]), rules: { every: {}, venues: {} }, favourites: [] };
  const room = new Room(store, [agent], () => settings);
  const p = store.create("T", "iclr");
  const thread = room.threads.list(p.id)[0]!.id;
  const choose = (role: string, choice: { harness?: string; access?: Access }) =>
    room.threads.update(p.id, thread, {
      models: { [role]: { model: "", effort: "", ...choice, harness: (choice.harness ?? "claude") as HarnessId } },
    });
  const lastMessage = (role: string) =>
    room.threads
      .state(p.id, thread)
      .chats.find((c) => c.roleId === role)
      ?.messages.at(-1);
  return { agent, choose, lastMessage, send: (role: string) => room.send(p.id, thread, role, "hello") };
}

test("an agent never gets a prompt with a permission it cannot honour", async () => {
  const { agent, choose, lastMessage, send } = setup(["read", "ask", "edits", "full"]);
  choose("moderator", { access: "auto" });
  await assert.rejects(send("moderator"), /claude cannot work with the permission "Auto".*Moderator/);
  assert.equal(agent.turns.length, 0);
  assert.equal(lastMessage("moderator")?.status, "error");
  choose("moderator", { access: "ask" });
  await send("moderator");
  assert.equal(agent.turns.length, 1);
});

test("an agent without Read only cannot review, whatever the author picked", async () => {
  const { agent, choose, send } = setup(["ask", "edits", "full"]);
  choose("reviewer-1", { access: "full" });
  await assert.rejects(send("reviewer-1"), /"Read only"/);
  assert.equal(agent.turns.length, 0);
  await send("writer");
  assert.equal(agent.turns.length, 1);
});

test("an agent this version does not know is named", async () => {
  const { choose, lastMessage, send } = setup(["read"]);
  choose("moderator", { harness: "other" });
  await assert.rejects(send("moderator"), /does not know the agent "other".*Moderator/);
  assert.equal(lastMessage("moderator")?.status, "error");
});

test("the first team uses installed agents that can read without changing anything", async (t) => {
  const [writer, missing, good] = [new Fake("claude", ["edits"]), new Fake("claude"), new Fake("codex")];
  missing.path = "";
  const app = createApp({ store: new Store(tempHome()), harnesses: [writer, missing, good] });
  t.after(() => app.close());
  const { id } = app.store.create("T", "iclr");
  await app.room.send(id, app.room.threads.list(id)[0]!.id, "moderator", "hello");
  assert.equal(good.turns.length, 1);
});
