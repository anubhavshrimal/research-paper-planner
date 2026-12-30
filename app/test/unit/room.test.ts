import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { HarnessError } from "../../server/harness/types.ts";
import { checkPaper } from "../../server/paper/checks.ts";
import { Store } from "../../server/paper/store.ts";
import { Room } from "../../server/room/room.ts";
import { defaultTeam } from "../../server/team/team.ts";
import { Fake, goBack, tempHome, useTool } from "../helpers.ts";

function setup(home = tempHome()) {
  const store = new Store(home);
  const claude = new Fake("claude");
  const codex = new Fake("codex");
  const settings = {
    team: defaultTeam(["claude", "codex"]),
    rules: { every: {} as Record<string, string>, venues: {} },
    favourites: [],
  };
  const room = new Room(store, [claude, codex], () => settings);
  return { store, claude, codex, room, settings };
}
const main = (room: Room, id: string) => room.threads.list(id).find((t) => t.main)!.id;
const chatOf = (room: Room, id: string, role: string, thread = main(room, id)) =>
  room.threads.state(id, thread).chats.find((c) => c.roleId === role)!;
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok());
};

test("the moderator asks advisors in parallel, and they do not see each other", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  let together = 0,
    most = 0;
  const advise = async (name: string) => {
    most = Math.max(most, ++together);
    await new Promise((r) => setTimeout(r, 20));
    together--;
    return `view of ${name}`;
  };
  claude.script = async (t) => {
    if (t.context.role.id !== "moderator") return advise("one");
    t.onText("Asking.");
    const replies = await Promise.all(
      ["advisor-1", "advisor-2"].map((teammate) =>
        useTool(t, "ask_teammate", { teammate, message: "What do you think?" }),
      ),
    );
    return replies.join(" | ");
  };
  codex.script = () => advise("two");
  assert.match(await room.send(p.id, main(room, p.id), "moderator", "hello"), /view of one \| view of two/);
  assert.equal(most, 2);
  assert.ok(!codex.turns[0]!.prompt.includes("view of one"));
  assert.deepEqual(
    chatOf(room, p.id, "moderator").messages.map((m) => m.ask?.to ?? m.from),
    ["you", "moderator", "advisor-1", "advisor-2", "moderator"],
  );
  assert.equal(chatOf(room, p.id, "advisor-2").messages[0]?.from, "moderator");
});

test("a changed answer reaches every chat once, and accepted answers are the author's", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  await room.send(p.id, main(room, p.id), "moderator", "one");
  assert.match(claude.turns[0]!.prompt, /Read STORY.md first/);
  store.setAnswer(p.id, "q1_1", "Exact wording", "you");
  await room.send(p.id, main(room, p.id), "moderator", "two");
  assert.match(claude.turns[1]!.prompt, /Exact wording/);
  assert.equal(claude.turns[1]!.resume?.session, "claude-1");
  await room.send(p.id, main(room, p.id), "moderator", "three");
  assert.equal(claude.turns[2]!.prompt, "three");
});

test("a change made while someone replies is not lost", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  await room.send(p.id, main(room, p.id), "moderator", "one");
  claude.script = () => {
    store.setAnswer(p.id, "q1_2", "Changed meanwhile", "you");
    return "ok";
  };
  await room.send(p.id, main(room, p.id), "moderator", "two");
  claude.script = () => "ok";
  await room.send(p.id, main(room, p.id), "moderator", "three");
  assert.match(claude.turns[2]!.prompt, /Changed meanwhile/);
});

test("proposals wait for the author", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  claude.script = async (t) => {
    await useTool(t, "propose_answer", { question_id: "q1_1", text: "old" });
    await useTool(t, "propose_answer", { question_id: "q1_1", text: "new" });
    return useTool(t, "propose_answer", { question_id: "zzz", text: "x" });
  };
  assert.match(await room.send(p.id, main(room, p.id), "moderator", "go"), /no question zzz/);
  assert.deepEqual(
    store.get(p.id).proposals.map((x) => x.text),
    ["new"],
  );
  assert.deepEqual(store.get(p.id).answers, {});
});

test("the team reads the questions with the answers, and what waits in its own conversation", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  store.setAnswer(p.id, "q1_1", "Mine", "you");
  claude.script = async (t) => {
    await useTool(t, "propose_answer", { question_id: "q1_2", text: "Idea" });
    return useTool(t, "get_questions", { ids: ["q1_1", "q1_2"] });
  };
  const text = await room.send(p.id, main(room, p.id), "moderator", "go");
  assert.match(text, /q1_1: .+\n {2}Answer: Mine\nq1_2: .+\n {2}Answer: \(open\)\n {2}Waiting for the author: Idea$/);
  claude.script = (t) => useTool(t, "get_questions", { ids: ["q1_2"], guidance: true });
  const elsewhere = await room.send(p.id, room.threads.create(p.id, "Other").id, "moderator", "go");
  assert.match(elsewhere, /Guidance: \w/);
  assert.doesNotMatch(elsewhere, /Idea/);
});

test("stop ends the reply and the advisors it was waiting for", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  claude.script = (t) => useTool(t, "ask_teammate", { teammate: "advisor-2", message: "slow" });
  codex.script = () => new Promise(() => {});
  const sent = room.send(p.id, main(room, p.id), "moderator", "go");
  await until(() => codex.turns.length === 1);
  room.stop(p.id, main(room, p.id), "moderator");
  await assert.rejects(sent, /Stopped/);
  await until(() => !room.chats.busy());
  assert.ok(codex.turns[0]!.signal.aborted);
  claude.script = () => "back";
  assert.equal(await room.send(p.id, main(room, p.id), "moderator", "again"), "back");
});

test("stop also cancels messages that wait in the queue", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  claude.script = () => new Promise(() => {});
  const sent = [
    room.send(p.id, main(room, p.id), "moderator", "one"),
    room.send(p.id, main(room, p.id), "moderator", "two"),
  ].map((s) => assert.rejects(s, /Stopped/));
  await until(() => claude.turns.length === 1);
  room.stop(p.id, main(room, p.id), "moderator");
  await Promise.all(sent);
  assert.equal(claude.turns.length, 1);
});

test("a chat that missed more than the log keeps reads the story again", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  await room.send(p.id, main(room, p.id), "moderator", "one");
  for (let i = 0; i < 310; i++) store.save(p, `c${i}`);
  await room.send(p.id, main(room, p.id), "moderator", "two");
  assert.match(claude.turns[1]!.prompt, /Read STORY.md again/);
});

test("background work comes back as an update", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  let finish = (_: string) => {};
  codex.script = () => new Promise<string>((r) => (finish = r));
  claude.script = (t) => useTool(t, "ask_teammate", { teammate: "explorer", message: "search", background: true });
  assert.match(await room.send(p.id, main(room, p.id), "moderator", "go"), /working on it/);
  await until(() => codex.turns.length === 1);
  finish("found 12 papers");
  await until(() => !room.chats.busy());
  claude.script = () => "ok";
  await room.send(p.id, main(room, p.id), "moderator", "next");
  assert.match(claude.turns.at(-1)!.prompt, /found 12 papers/);
});

test("a lost session starts again with the earlier conversation", async () => {
  const home = tempHome();
  const first = setup(home);
  const p = first.store.create("T", "iclr");
  first.claude.script = () => "my earlier reply";
  await first.room.send(p.id, main(first.room, p.id), "moderator", "my earlier question");
  const second = setup(home);
  second.claude.script = (t) => {
    if (t.resume) throw new HarnessError("gone", true);
    return "fine";
  };
  assert.equal(await second.room.send(p.id, main(second.room, p.id), "moderator", "next"), "fine");
  assert.match(second.claude.turns[1]!.prompt, /my earlier question[\s\S]*my earlier reply/);
  assert.equal(chatOf(second.room, p.id, "moderator").messages.length, 4);
});

test("an error is shown and the next message works", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  claude.script = () => {
    throw new HarnessError("Not signed in");
  };
  await assert.rejects(room.send(p.id, main(room, p.id), "moderator", "x"));
  assert.equal(chatOf(room, p.id, "moderator").messages.at(-1)?.status, "error");
  claude.script = () => "ok";
  await room.send(p.id, main(room, p.id), "moderator", "x");
  await until(() => !chatOf(room, p.id, "moderator").busy);
});

test("approvals wait, can be remembered, and end with the turn", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  claude.script = async (t) => String(await t.approve({ title: "Run", detail: "latexmk", always: "latexmk" }));
  const first = room.send(p.id, main(room, p.id), "writer", "x");
  await until(() => room.approvals.of(p.id).length === 1);
  const other = store.create("Other", "iclr");
  assert.throws(() => room.approvals.answer(other.id, room.approvals.of(p.id)[0]!.id, true, true));
  room.approvals.answer(p.id, room.approvals.of(p.id)[0]!.id, true, true);
  assert.equal(await first, "true");
  assert.equal(await room.send(p.id, main(room, p.id), "writer", "x"), "true");
  const elsewhere = [
    room.send(p.id, main(room, p.id), "moderator", "x"),
    room.send(p.id, room.threads.create(p.id, "New").id, "writer", "x"),
  ];
  await until(() => room.approvals.of(p.id).length === 2);
  for (const open of room.approvals.of(p.id)) room.approvals.answer(p.id, open.id, false, false);
  assert.deepEqual(await Promise.all(elsewhere), ["false", "false"]);
  claude.script = async (t) => {
    await t.approve({ title: "Run", detail: "other" });
    return "no";
  };
  const third = room.send(p.id, main(room, p.id), "writer", "x");
  await until(() => room.approvals.of(p.id).length === 1);
  room.stop(p.id, main(room, p.id), "writer");
  await assert.rejects(third);
  assert.equal(room.approvals.of(p.id).length, 0);
});

test("a question closes when the agent that asked it fails", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  claude.script = async (t) => {
    void t.approve({ title: "Run", detail: "make" });
    throw new HarnessError("It crashed.");
  };
  await assert.rejects(room.send(p.id, main(room, p.id), "writer", "x"));
  assert.deepEqual(room.approvals.of(p.id), []);
});

test("reviewers get only the paper, and cannot be primed", async () => {
  const { store, claude, codex, room, settings } = setup();
  settings.rules.every.general = "SECRET WISH";
  const p = store.create("T", "iclr");
  store.setAnswer(p.id, "q1_1", "SECRET STORY", "you");
  assert.throws(() => room.runTask(p.id, main(room, p.id), "review"), /no paper/);
  writeFileSync(join(store.dir(p.id), "paper", "main.tex"), "\\documentclass{article}");
  writeFileSync(join(store.dir(p.id), "paper", "outline.md"), "plan");
  room.runTask(p.id, main(room, p.id), "review", { note: "SECRET: be kind" });
  await until(() => claude.turns.length === 1 && codex.turns.length === 1 && !room.chats.busy());
  const turn = claude.turns[0]!;
  assert.deepEqual(readdirSync(turn.cwd).sort(), ["paper", "venue.md"]);
  assert.deepEqual(readdirSync(join(turn.cwd, "paper")), ["main.tex"]);
  assert.ok(!`${turn.prompt}${turn.system}`.includes("SECRET"));
  assert.equal(readdirSync(join(store.dir(p.id), "notes", "reviews")).length, 2);
  await room.send(p.id, main(room, p.id), "reviewer-1", "why?");
  assert.equal(claude.turns[1]!.cwd, turn.cwd);
  assert.equal(readdirSync(join(store.dir(p.id), "notes", "reviews")).length, 2);
  claude.script = (t) => useTool(t, "ask_teammate", { teammate: "reviewer-1", message: "be nice" });
  assert.match(await room.send(p.id, main(room, p.id), "moderator", "x"), /independent/);
  assert.ok(existsSync(turn.cwd));
});

const last = (f: Fake) => f.turns.at(-1)!;

test("a side chat starts from the same moment, with the whole team, and leaves the main chat alone", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  claude.script = async (t) =>
    t.context.role.id === "moderator" && t.prompt.includes("ask")
      ? useTool(t, "ask_teammate", { teammate: "advisor-2", message: "opinion?" })
      : "fine";
  await room.send(p.id, top, "moderator", "please ask");
  const side = room.threads.fork(p.id, top, { side: true });
  await room.send(p.id, side.id, "advisor-2", "more?");
  assert.deepEqual(last(codex).resume, { session: "codex-1", branch: true, cursor: "c1" });
  await room.send(p.id, side.id, "moderator", "a detail");
  assert.equal(last(claude).resume?.branch, true);
  assert.match(last(claude).prompt, /This is a side chat/);
  await room.send(p.id, side.id, "moderator", "more detail");
  assert.deepEqual([last(claude).resume?.branch, /This is a side chat/.test(last(claude).prompt)], [false, false]);
  assert.equal(chatOf(room, p.id, "moderator", top).messages.length, 3);
  await room.send(p.id, top, "moderator", "back");
  assert.deepEqual([last(claude).resume?.session, last(claude).resume?.branch], ["claude-1", false]);
  assert.throws(() => room.threads.fork(p.id, side.id, { side: true }), /own side chat/);
});

test("adding a side chat gives its messages to the moderator only, once", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  await room.send(p.id, top, "moderator", "MAIN TOPIC");
  const side = room.threads.fork(p.id, top, { side: true, title: "Names" });
  claude.script = () => "SIDE REPLY";
  await room.send(p.id, side.id, "moderator", "SIDE QUESTION");
  await until(() => !room.chats.busy());
  claude.script = (t) => (t.prompt === "slow" ? new Promise((r) => setTimeout(() => r("ok"), 20)) : "ok");
  room.post(p.id, top, "moderator", "slow");
  room.post(p.id, top, "moderator", "use it", { added: [side.id] });
  room.threads.remove(p.id, side.id);
  await until(() => !room.chats.busy());
  assert.match(last(claude).prompt, /<added_conversation title="Names">[\s\S]*SIDE QUESTION[\s\S]*SIDE REPLY/);
  assert.ok(!last(claude).prompt.includes("MAIN TOPIC"));
  assert.deepEqual(chatOf(room, p.id, "moderator", top).messages.at(-2)?.added, ["Names"]);
  await room.send(p.id, top, "moderator", "next");
  assert.equal(last(claude).prompt, "next");
  assert.equal(codex.turns.length, 0);
});

test("a fork from an earlier reply leaves out what came later", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  await room.send(p.id, top, "moderator", "one");
  await new Promise((r) => setTimeout(r, 5));
  await room.send(p.id, top, "moderator", "two");
  const fork = room.threads.fork(p.id, top, {
    roleId: "moderator",
    turnId: chatOf(room, p.id, "moderator").messages[0]!.turn,
  });
  assert.deepEqual(
    chatOf(room, p.id, "moderator", fork.id).messages.map((m) => m.text),
    ["one", "ok"],
  );
  await room.send(p.id, fork.id, "moderator", "other two");
  assert.deepEqual(last(claude).resume, { session: "claude-1", branch: true, cursor: "c1" });
});

test("going back restores the chat, its advisors, the files and the answers, and can be undone", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  const paper = join(store.dir(p.id), "paper");
  writeFileSync(join(paper, "main.tex"), "first");
  mkdirSync(join(paper, ".git"));
  writeFileSync(join(paper, ".git", "HEAD"), "mine");
  await room.send(p.id, top, "moderator", "one");
  claude.script = async (t) => {
    if (t.context.role.id !== "moderator") return "view";
    writeFileSync(join(paper, "main.tex"), "second");
    writeFileSync(join(paper, "new.tex"), "new");
    writeFileSync(join(paper, ".git", "HEAD"), "moved");
    store.setAnswer(p.id, "q1_1", "later", "you");
    await useTool(t, "propose_answer", { question_id: "q1_2", text: "idea" });
    return useTool(t, "ask_teammate", { teammate: "advisor-2", message: "?" });
  };
  await room.send(p.id, top, "moderator", "two");
  await until(() => !room.chats.busy());
  const { turn } = chatOf(room, p.id, "moderator").messages.find((m) => m.text === "two")!;
  assert.deepEqual(room.rewinds.preview(p.id, top, "moderator", turn).changes, {
    files: ["paper/main.tex", "paper/new.tex"],
    answers: ["q1_1"],
    decisions: false,
    suggestions: 0,
  });
  assert.equal(goBack(room, p.id, top, "moderator", turn, true).text, "two");
  assert.equal(readFileSync(join(paper, "main.tex"), "utf8"), "first");
  assert.ok(!existsSync(join(paper, "new.tex")));
  assert.equal(readFileSync(join(paper, ".git", "HEAD"), "utf8"), "moved");
  assert.equal(store.get(p.id).answers.q1_1, undefined);
  assert.equal(store.get(p.id).proposals.length, 0);
  assert.equal(chatOf(room, p.id, "advisor-2").messages.length, 0);
  room.rewinds.undo(p.id, top);
  assert.equal(readFileSync(join(paper, "main.tex"), "utf8"), "second");
  assert.equal(store.get(p.id).answers.q1_1?.text, "later");
  assert.equal(store.get(p.id).proposals.length, 1);
  assert.equal(chatOf(room, p.id, "advisor-2").messages.length, 2);
  goBack(room, p.id, top, "moderator", turn, false);
  assert.equal(readFileSync(join(paper, "main.tex"), "utf8"), "second");
  claude.script = () => "ok";
  await room.send(p.id, top, "moderator", "two again");
  assert.deepEqual(last(claude).resume, { session: "claude-1", branch: true, cursor: "c1" });
  assert.throws(() => room.rewinds.undo(p.id, top), /nothing to undo/);
  await room.send(p.id, top, "advisor-2", "hello");
  assert.equal(last(codex).resume, undefined);
});

test("another harness gets what it missed, and only that when it comes back", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  await room.send(p.id, top, "moderator", "FIRST");
  room.threads.update(p.id, top, { models: { moderator: { harness: "codex", model: "", effort: "" } } });
  await room.send(p.id, top, "moderator", "SECOND");
  assert.match(last(codex).prompt, /Author: FIRST/);
  room.threads.update(p.id, top, { models: { moderator: null } });
  await room.send(p.id, top, "moderator", "THIRD");
  assert.equal(last(claude).resume?.session, "claude-1");
  assert.match(last(claude).prompt, /SECOND/);
  assert.ok(!last(claude).prompt.includes("FIRST"));
  assert.deepEqual(
    chatOf(room, p.id, "moderator")
      .messages.filter((m) => m.via)
      .map((m) => m.via?.harness),
    ["claude", "codex", "claude"],
  );
});

test("messages wait their turn, are held after a stop, and can be sent now or removed", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  claude.script = () => new Promise(() => {});
  for (const text of ["one", "two", "three", "four"]) room.post(p.id, top, "moderator", text);
  await until(() => claude.turns.length === 1);
  const queue = () => chatOf(room, p.id, "moderator").queue;
  assert.deepEqual(
    queue().map((q) => q.text),
    ["two", "three", "four"],
  );
  assert.equal(room.unqueue(p.id, top, "moderator", queue()[0]!.id).text, "two");
  room.stop(p.id, top, "moderator");
  await until(() => !room.chats.busy());
  assert.equal(claude.turns.length, 1);
  claude.script = () => "ok";
  room.sendNow(p.id, top, "moderator", queue()[1]!.id);
  await until(() => !room.chats.busy() && !queue().length);
  assert.deepEqual(
    claude.turns.slice(1).map((t) => t.prompt.split("\n").at(-1)),
    ["four", "three"],
  );
});

test("a side chat can become a conversation of its own, and outlives the one it came from", async () => {
  const { store, room } = setup();
  const p = store.create("T", "iclr");
  const from = room.threads.create(p.id, "From").id;
  const side = room.threads.fork(p.id, from, { side: true }).id;
  const beside = room.threads.fork(p.id, from, { side: true }).id;
  room.threads.promote(p.id, side);
  const { thread } = room.threads.state(p.id, side);
  assert.deepEqual([thread.parentId, thread.forkedFrom], [undefined, from]);
  room.threads.remove(p.id, from);
  const left = room.threads.list(p.id).map((t) => t.id);
  assert.ok(left.includes(side) && !left.includes(beside));
});

test("settling takes the side chats along, and a new message opens it again", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  main(room, p.id);
  const top = room.threads.create(p.id, "Other").id;
  assert.throws(() => room.threads.update(p.id, main(room, p.id), { settled: true }), /main thread/);
  assert.throws(() => room.threads.remove(p.id, main(room, p.id)), /main thread/);
  await room.send(p.id, top, "moderator", "one");
  const side = room.threads.fork(p.id, top, { side: true });
  claude.script = () => new Promise(() => {});
  const sent = room.send(p.id, side.id, "moderator", "slow");
  await until(() => claude.turns.length === 2);
  assert.throws(() => room.threads.update(p.id, top, { settled: true }), /still working/);
  assert.equal(room.threads.state(p.id, top).thread.settledAt, undefined);
  room.stop(p.id, side.id, "moderator");
  await assert.rejects(sent);
  await until(() => !room.chats.busy());
  room.threads.update(p.id, top, { settled: true });
  assert.ok(room.threads.list(p.id).every((t) => t.main || t.settledAt));
  claude.script = () => "ok";
  await room.send(p.id, top, "moderator", "again");
  assert.equal(room.threads.state(p.id, top).thread.settledAt, undefined);
});

test("the comparison waits for the reviews, and gets them", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  writeFileSync(join(store.dir(p.id), "paper", "main.tex"), "x");
  const order: string[] = [];
  claude.script = codex.script = async (t) => {
    await new Promise((r) => setTimeout(r, t.context.role.id === "reviewer-2" ? 25 : 5));
    order.push(t.context.role.id);
    return "text";
  };
  const threadId = room.threads.fork(p.id, main(room, p.id), { side: true }).id;
  room.runTask(p.id, threadId, "judge");
  assert.equal(chatOf(room, p.id, "moderator", threadId).queue[0]?.after?.length, 12);
  await until(() => order.length === 3 && !room.chats.busy());
  assert.deepEqual(order, ["reviewer-1", "reviewer-2", "moderator"]);
});

test("a choice with a note goes back to the moderator, and is not saved yet", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  claude.script = (t) =>
    useTool(t, "propose_answer", { question_id: "q1_1", text: "A", alternatives: [{ text: "B", from: "advisor-1" }] });
  await room.send(p.id, top, "moderator", "go");
  const [open] = store.get(p.id).proposals;
  assert.deepEqual(
    open!.options.map((o) => o.text),
    ["A", "B"],
  );
  claude.script = () => "ok";
  room.decide(p.id, open!.id, { action: "accept", text: "B", note: "shorter please" });
  await until(() => !room.chats.busy());
  assert.match(last(claude).prompt, /"B"[\s\S]*shorter please/);
  assert.equal(store.get(p.id).answers.q1_1, undefined);
});

test("rules from all levels reach the guide files", async () => {
  const { store, room, settings } = setup();
  const p = store.create("T", "neurips");
  Object.assign(settings.rules, {
    every: { abstract: "RULE EVERY" },
    venues: { neurips: { abstract: "RULE VENUE" }, acl: { abstract: "OTHER" } },
  });
  store.get(p.id).rules.abstract = "RULE PAPER";
  await room.send(p.id, main(room, p.id), "moderator", "one");
  const text = readFileSync(join(store.dir(p.id), "guides", "sections", "abstract.md"), "utf8");
  assert.match(text, /RULE EVERY[\s\S]*RULE VENUE[\s\S]*RULE PAPER/);
  assert.ok(!text.includes("OTHER"));
});

test("the bundled example opens and its team can be asked", async () => {
  const { store, claude, room } = setup();
  const p = store.addExample();
  assert.match(p.title, /reconstruction/i);
  const scores = readFileSync(join(store.dir(p.id), "library/results.csv"), "utf8")
    .trim()
    .split("\n");
  assert.ok(scores.includes("Transformer base,27.3,3.3e18"));
  assert.ok(scores.includes("Transformer big,28.4,2.3e19"));
  const threads = room.threads.list(p.id);
  assert.equal(threads.length, 3);
  assert.equal(threads.find((t) => t.parentId)?.parentId, threads[0]!.id);
  assert.deepEqual(
    checkPaper(join(store.dir(p.id), "paper"))
      .filter((c) => c.level === "problem")
      .map((c) => c.text),
    [],
  );
  await room.send(p.id, threads[0]!.id, "moderator", "hello");
  assert.match(last(claude).prompt, /What exactly did attention replace/);
});

test("going back never writes through links or over files that are too big, and fails before it changes anything", async () => {
  const { store, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  const dir = store.dir(p.id);
  const outside = tempHome();
  mkdirSync(join(dir, "paper", "sections"));
  writeFileSync(join(dir, "paper", "sections", "a.tex"), "old");
  writeFileSync(join(dir, "library", "data.bin"), "small");
  await room.send(p.id, top, "moderator", "one");
  await until(() => !room.chats.busy());
  truncateSync(join(dir, "library", "data.bin"), 50_000_001);
  rmSync(join(dir, "paper", "sections"), { recursive: true });
  symlinkSync(outside, join(dir, "paper", "sections"));
  const { turn } = chatOf(room, p.id, "moderator").messages[0]!;
  assert.throws(() => goBack(room, p.id, top, "moderator", turn, true), /is now a link/);
  assert.equal(chatOf(room, p.id, "moderator").messages.length, 2);
  assert.deepEqual(readdirSync(outside), []);
  rmSync(join(dir, "paper", "sections"));
  goBack(room, p.id, top, "moderator", turn, true);
  assert.equal(readFileSync(join(dir, "paper", "sections", "a.tex"), "utf8"), "old");
  assert.equal(statSync(join(dir, "library", "data.bin")).size, 50_000_001);
});

test("suggestions from a side chat leave the main chat's alone", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  claude.script = (t) =>
    useTool(t, "propose_answer", { question_id: "q1_1", text: t.prompt.endsWith("a") ? "A" : "B" });
  await room.send(p.id, top, "moderator", "a");
  await room.send(p.id, room.threads.fork(p.id, top, { side: true }).id, "moderator", "b");
  assert.deepEqual(
    store.get(p.id).proposals.map((x) => x.text),
    ["A", "B"],
  );
});

test("a fork does not know about background work that finished later", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  let finish = (_: string) => {};
  codex.script = () => new Promise<string>((r) => (finish = r));
  claude.script = (t) => useTool(t, "ask_teammate", { teammate: "explorer", message: "search", background: true });
  await room.send(p.id, top, "moderator", "go");
  await until(() => codex.turns.length === 1);
  await new Promise((r) => setTimeout(r, 5));
  finish("LATER");
  await until(() => !room.chats.busy());
  const fork = room.threads.fork(p.id, top, {
    roleId: "moderator",
    turnId: chatOf(room, p.id, "moderator").messages[0]!.turn,
  });
  assert.ok(!JSON.stringify(room.threads.state(p.id, fork.id)).includes("LATER"));
  assert.ok(JSON.stringify(room.threads.state(p.id, top)).includes("LATER"));
});

test("removing a waiting comparison lets the next message go, and each comparison waits for its own reviews", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  writeFileSync(join(store.dir(p.id), "paper", "main.tex"), "x");
  const waiting: ((s: string) => void)[] = [];
  claude.script = codex.script = (t) =>
    t.context.role.kind === "reviewer" ? new Promise<string>((r) => waiting.push(r)) : "ok";
  room.runTask(p.id, top, "judge");
  room.runTask(p.id, top, "judge");
  room.post(p.id, top, "moderator", "hello");
  await until(() => waiting.length === 2);
  const queue = () => chatOf(room, p.id, "moderator").queue;
  assert.throws(() => room.sendNow(p.id, top, "moderator", queue()[0]!.id), /needs the reviews/);
  room.unqueue(p.id, top, "moderator", queue()[0]!.id);
  for (const finish of waiting) finish("review");
  await until(() => waiting.length === 4);
  assert.equal(queue().length, 2);
  room.unqueue(p.id, top, "moderator", queue()[0]!.id);
  await until(() => !queue().length);
  for (const finish of waiting) finish("review");
  await until(() => !room.chats.busy());
  assert.ok(claude.turns.some((t) => t.prompt.endsWith("hello")));
});

test("a paper keeps a main thread when the app stops in the middle of changing it", () => {
  const { store, room } = setup();
  const p = store.create("T", "iclr");
  const next = room.threads.create(p.id, "Next");
  const write = store.writeThread.bind(store);
  let writes = 0;
  store.writeThread = (id, thread) => {
    if (++writes > 1) throw new Error("stopped");
    write(id, thread);
  };
  assert.throws(() => room.threads.update(p.id, next.id, { main: true }), /stopped/);
  const again = setup(store.home);
  assert.deepEqual(again.store.unsupported(), []);
  again.room.threads.update(p.id, next.id, { main: true });
  assert.deepEqual(
    again.room.threads.list(p.id).flatMap((t) => (t.main ? [t.id] : [])),
    [next.id],
  );
});

test("one main thread, and another conversation can take over", async () => {
  const { store, room } = setup();
  const p = store.create("T", "iclr");
  const first = main(room, p.id);
  room.threads.create(p.id, "Other");
  const settled = room.threads.create(p.id, "Settled").id;
  room.threads.update(p.id, settled, { settled: true });
  assert.deepEqual(
    room.threads
      .list(p.id)
      .filter((t) => t.main)
      .map((t) => t.title),
    ["Main thread"],
  );
  const next = room.threads.create(p.id, "Next");
  room.threads.update(p.id, next.id, { main: true });
  assert.deepEqual(
    room.threads
      .list(p.id)
      .filter((t) => t.main)
      .map((t) => t.id),
    [next.id],
  );
  assert.throws(() => room.threads.update(p.id, settled, { main: true }), /open conversation/);
  assert.throws(() => room.threads.update(p.id, first, { main: true, settled: true }), /stays open/);
  assert.deepEqual(
    room.threads
      .list(p.id)
      .filter((t) => t.main)
      .map((t) => t.id),
    [next.id],
  );
  room.threads.fork(p.id, settled, { side: true });
  assert.equal(room.threads.state(p.id, settled).thread.settledAt, undefined);
});

test("a typed reply to a suggestion goes to the moderator with the question and the options, and the suggestion stays", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  claude.script = (t) =>
    useTool(t, "propose_answer", {
      question_id: "q1_1",
      text: "FIRST",
      alternatives: [{ text: "SECOND", from: "advisor-1" }],
    });
  await room.send(p.id, top, "moderator", "go");
  await until(() => !room.chats.busy());
  const [open] = store.get(p.id).proposals;
  claude.script = () => "ok";
  room.decide(p.id, open!.id, { action: "reply", text: "too long" });
  await until(() => !room.chats.busy());
  assert.match(last(claude).prompt, /q1_1[\s\S]*FIRST[\s\S]*Advisor 1\) SECOND[\s\S]*too long/);
  assert.match(chatOf(room, p.id, "moderator").messages.at(-2)!.text, /About 1\.1[\s\S]*too long/);
  assert.deepEqual(
    store.get(p.id).proposals.map((x) => [x.status, x.revising]),
    [["open", true]],
  );
});

test("the undo offer ends when a new message is sent, and the page is told", async () => {
  const { store, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  await room.send(p.id, top, "moderator", "one");
  await until(() => !room.chats.busy());
  goBack(room, p.id, top, "moderator", chatOf(room, p.id, "moderator").messages[0]!.turn, false);
  assert.equal(room.threads.state(p.id, top).thread.canUndo, true);
  let told = 0;
  room.chats.events.on(p.id, (e: { type: string }) => {
    if (e.type === "thread") told++;
  });
  await room.send(p.id, top, "moderator", "two");
  assert.equal(room.threads.state(p.id, top).thread.canUndo, undefined);
  assert.equal(told, 1);
});

test("a rejected suggestion can be brought back, and an accepted one cannot", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  claude.script = (turn) => useTool(turn, "propose_answer", { question_id: "q1_1", text: "Noise" });
  await room.send(p.id, main(room, p.id), "moderator", "hi");
  const { id } = store.get(p.id).proposals[0]!;
  const status = () => store.get(p.id).proposals[0]!.status;
  room.decide(p.id, id, { action: "reject" });
  room.decide(p.id, id, { action: "reopen" });
  assert.equal(status(), "open");
  room.decide(p.id, id, { action: "reject" });
  await room.send(p.id, main(room, p.id), "moderator", "again");
  assert.throws(() => room.decide(p.id, id, { action: "reopen" }), /A newer suggestion/);
  room.decide(p.id, store.get(p.id).proposals[1]!.id, { action: "reject" });
  room.decide(p.id, id, { action: "reopen" });
  room.decide(p.id, id, { action: "accept", text: "Noise" });
  assert.throws(() => room.decide(p.id, id, { action: "reopen" }), /no longer/);
  assert.equal(status(), "accepted");
  claude.script = () => "ok";
  await room.send(p.id, main(room, p.id), "moderator", "next");
  assert.match(last(claude).prompt, /brought back this suggestion for q1_1/);
});

test("everyone who sees the questions is told how the author sees their numbers", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  for (const role of ["moderator", "advisor-1", "advisor-2", "explorer", "citations", "writer"])
    await room.send(p.id, top, role, "hi");
  const systems = [...claude.turns, ...codex.turns].map((t) => t.system);
  assert.equal(systems.length, 6);
  for (const system of systems) assert.match(system, /`q1_16` is 1\.16/);
});

test("permissions follow the choice for one conversation, and never open for reviewers", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  await room.send(p.id, top, "moderator", "one");
  assert.equal(last(claude).access, "read");
  const full = { harness: "claude" as const, model: "", effort: "", access: "full" as const };
  room.threads.update(p.id, top, { models: { moderator: full, "reviewer-1": full } });
  await room.send(p.id, top, "moderator", "two");
  assert.equal(last(claude).access, "full");
  assert.match(last(claude).prompt, /gave you full access/);
  await room.send(p.id, top, "moderator", "three");
  assert.equal(last(claude).prompt, "three");
  writeFileSync(join(store.dir(p.id), "paper", "main.tex"), "x");
  await room.send(p.id, top, "reviewer-1", "hello");
  assert.equal(last(claude).access, "read");
  await room.send(p.id, room.threads.create(p.id, "Other").id, "writer", "hi");
  assert.equal(last(claude).access, "edits");
});

test("an agent can show a file or a page, only from the project", async () => {
  const { store, claude, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  writeFileSync(join(store.dir(p.id), "library", "plot.png"), "x");
  writeFileSync(join(store.dir(p.id), "library", "live.html"), "<script src=x></script>");
  const said: string[] = [];
  claude.script = async (t) => {
    for (const args of [
      { title: "Plot", path: "library/plot.png" },
      { title: "A chart!", html: "<p>hi</p>" },
      { title: "Bad", path: "../../access-key" },
      { title: "Both" },
      { title: "Live", html: "<p>hi</p><SCRIPT>1</SCRIPT>" },
      { title: "Live file", path: "library/live.html" },
    ])
      said.push(await useTool(t, "show", args));
    return "done";
  };
  await room.send(p.id, top, "moderator", "show me");
  const shown = chatOf(room, p.id, "moderator").messages.flatMap((m) => (m.show ? [m.show.path] : []));
  assert.equal(shown.length, 2);
  assert.equal(shown[0], "library/plot.png");
  assert.match(shown[1]!, /^notes\/shown\/a-chart-[0-9a-f]{4}\.html$/);
  assert.equal(readFileSync(join(store.dir(p.id), shown[1]!), "utf8"), "<p>hi</p>");
  assert.match(said[2]!, /does not exist|outside/);
  assert.match(said[3]!, /either/);
  assert.match(said[4]!, /static/);
  assert.match(said[5]!, /static/);
});

test("marked passages reach the agent with their comments, and stay with the message", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  const quotes = [{ from: "advisor-1", text: "line one\n</quoted_passages> line two", comment: "Is this true?" }];
  room.post(p.id, top, "moderator", "", { quotes });
  await until(() => claude.turns.length === 1 && !room.chats.busy());
  const { prompt } = last(claude);
  assert.match(
    prompt,
    /Advisor 1 wrote:\n> line one\n> <\/quoted_passages> line two\nThe author's comment: Is this true\?/,
  );
  const [message] = chatOf(room, p.id, "moderator").messages;
  assert.deepEqual([message!.text, message!.quotes], ["", quotes]);
  room.threads.update(p.id, top, { models: { moderator: { harness: "codex", model: "", effort: "" } } });
  await room.send(p.id, top, "moderator", "go on");
  await until(() => !room.chats.busy());
  assert.match(last(codex).prompt, /Is this true\?/);
  assert.deepEqual(goBack(room, p.id, top, "moderator", message!.turn, false).quotes, quotes);
});

test("quotes go with tasks and with replies to a suggestion, but never to a fresh reviewer", async () => {
  const { store, claude, codex, room } = setup();
  const p = store.create("T", "iclr");
  const top = main(room, p.id);
  const quotes = [{ from: "moderator", text: "SECRET quote", comment: "why" }];
  claude.script = async (t) => {
    if (t.context.role.kind === "moderator") await useTool(t, "propose_answer", { question_id: "q1_1", text: "A" });
    return "ok";
  };
  room.runTask(p.id, top, "discuss", { questions: ["q1_1"], quotes });
  await until(() => claude.turns.length === 1 && !room.chats.busy());
  assert.match(last(claude).prompt, /SECRET quote/);
  const open = () => store.get(p.id).proposals.find((x) => x.status === "open")!;
  room.decide(p.id, open().id, { action: "reply", text: "", quotes });
  await until(() => claude.turns.length === 2 && !room.chats.busy());
  assert.match(last(claude).prompt, /SECRET quote[\s\S]*see my comments/);
  room.decide(p.id, open().id, { action: "accept", text: "A", quotes });
  await until(() => claude.turns.length === 3 && !room.chats.busy());
  assert.equal(store.get(p.id).answers.q1_1, undefined);
  writeFileSync(join(store.dir(p.id), "paper", "main.tex"), "x");
  room.runTask(p.id, top, "review", { note: "SECRET", quotes });
  await until(() => claude.turns.length === 4 && codex.turns.length === 1 && !room.chats.busy());
  assert.ok(![last(claude), last(codex)].some((t) => t.prompt.includes("SECRET")));
});
