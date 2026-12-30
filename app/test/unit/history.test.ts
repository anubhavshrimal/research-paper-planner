import assert from "node:assert/strict";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { History } from "../../server/paper/history.ts";
import { Store } from "../../server/paper/store.ts";
import { Room } from "../../server/room/room.ts";
import { defaultTeam } from "../../server/team/team.ts";
import { Fake, goBack as rewind, tempHome } from "../helpers.ts";

function openRoom(home: string) {
  const store = new Store(home);
  const claude = new Fake("claude");
  const settings = { team: defaultTeam(["claude"]), rules: { every: {}, venues: {} }, favourites: [] };
  const room = new Room(store, [claude, new Fake("codex")], () => settings);
  return { store, room };
}
async function rewound() {
  const { store, room } = openRoom(tempHome());
  const { id } = store.create("T", "iclr");
  const top = room.threads.list(id)[0]!.id;
  const file = join(store.dir(id), "paper", "main.tex");
  const messages = () => room.threads.state(id, top).chats.find((c) => c.roleId === "moderator")!.messages;
  const say = async (text: string) => {
    await room.send(id, top, "moderator", text);
    while (room.chats.busy()) await new Promise((r) => setImmediate(r));
  };
  writeFileSync(file, "A");
  await say("one");
  writeFileSync(file, "B");
  const { turn } = messages()[0]!;
  const goBack = () => rewind(room, id, top, "moderator", turn, true);
  return { store, room, id, top, file, messages, say, goBack };
}

test("undo stops when it would discard later edits and answers, and changes nothing", async () => {
  const { store, room, id, top, file, messages, goBack } = await rewound();
  goBack();
  writeFileSync(file, "C");
  store.setAnswer(id, "q1_1", "written later", "you");
  const lost = room.rewinds.undo(id, top);
  assert.deepEqual(lost && { files: lost.files, answers: lost.answers }, {
    files: ["paper/main.tex"],
    answers: ["q1_1"],
  });
  assert.equal(readFileSync(file, "utf8"), "C");
  assert.equal(store.get(id).answers.q1_1?.text, "written later");
  assert.equal(messages().length, 0);
  assert.equal(room.threads.state(id, top).thread.canUndo, true);
});

test("the author can bring back the chat alone, or discard exactly what they were shown", async () => {
  const kept = await rewound();
  kept.goBack();
  writeFileSync(kept.file, "C");
  assert.equal(kept.room.rewinds.undo(kept.id, kept.top, { files: false }), undefined);
  assert.equal(readFileSync(kept.file, "utf8"), "C");
  assert.equal(kept.messages().length, 2);

  const { store, room, id, top, file, messages, goBack } = await rewound();
  goBack();
  writeFileSync(file, "C");
  const shown = room.rewinds.undo(id, top)!;
  store.setAnswer(id, "q1_1", "written while deciding", "you");
  const more = room.rewinds.undo(id, top, { discard: shown.state })!;
  assert.deepEqual(more.answers, ["q1_1"]);
  assert.equal(readFileSync(file, "utf8"), "C");
  assert.equal(room.rewinds.undo(id, top, { discard: more.state }), undefined);
  assert.equal(readFileSync(file, "utf8"), "B");
  assert.equal(store.get(id).answers.q1_1, undefined);
  assert.equal(messages().length, 2);
});

test("after the chat alone comes back, the earlier files and answers can still come back", async () => {
  const { store, room, id, top, file, messages, say, goBack } = await rewound();
  store.setAnswer(id, "q1_1", "typed before going back", "you");
  goBack();
  writeFileSync(file, "C");
  room.rewinds.undo(id, top, { files: false });
  assert.equal(room.threads.state(id, top).thread.canUndo, "files");
  assert.equal(messages().length, 2);
  const lost = room.rewinds.undo(id, top)!;
  assert.deepEqual(lost.files, ["paper/main.tex"]);
  room.rewinds.undo(id, top, { discard: lost.state });
  assert.equal(readFileSync(file, "utf8"), "B");
  assert.equal(store.get(id).answers.q1_1?.text, "typed before going back");
  assert.equal(room.threads.state(id, top).thread.canUndo, undefined);
  await say("next");
  assert.equal(messages().length, 4);
});

test("undo works after the app stopped in the middle of going back", async (t) => {
  const { store, room, id, top, file, messages, goBack } = await rewound();
  const copy = tempHome();
  const interrupted = t.mock.method(History.prototype, "restore", () => {
    writeFileSync(file, "A");
    cpSync(store.home, copy, { recursive: true });
    throw new Error("stopped");
  });
  assert.throws(goBack, /stopped/);
  assert.equal(room.threads.state(id, top).thread.canUndo, undefined);
  assert.equal(messages().length, 2);
  interrupted.mock.restore();

  const reopened = openRoom(copy);
  assert.equal(reopened.store.thread(id, top).canUndo, true);
  assert.equal(reopened.room.rewinds.undo(id, top), undefined);
  assert.equal(readFileSync(join(reopened.store.dir(id), "paper", "main.tex"), "utf8"), "B");
});

test("messages waiting in the queue stay when the author goes back", async () => {
  const { room, id, top, goBack } = await rewound();
  const live = room.chats.open(id, top, "moderator");
  live.held = true;
  live.chat.queue = [{ id: "q", text: "my next thought", shown: "my next thought" }];
  goBack();
  const { queue } = room.threads.state(id, top).chats.find((c) => c.roleId === "moderator")!;
  assert.deepEqual(
    queue.map((q) => q.text),
    ["my next thought"],
  );
});

test("going back leaves files alone that another program saved in the meantime", () => {
  const store = new Store(tempHome());
  const { id } = store.create("T", "iclr");
  const history = new History(store);
  const file = (name: string) => join(store.dir(id), "paper", name);
  writeFileSync(file("a.tex"), "A");
  const target = history.take(id);
  writeFileSync(file("a.tex"), "B");
  const seen = history.take(id);
  writeFileSync(file("b.tex"), "new");
  assert.deepEqual(history.lost(id, undefined, target, seen)?.files, ["paper/a.tex"]);
  history.restore(id, target, seen);
  assert.equal(readFileSync(file("a.tex"), "utf8"), "A");
  assert.equal(readFileSync(file("b.tex"), "utf8"), "new");
  writeFileSync(file("a.tex"), "C");
  assert.throws(() => history.restore(id, seen, target), /a\.tex just changed/);
  assert.equal(readFileSync(file("a.tex"), "utf8"), "C");
});

test("undo leaves the queue as the author has it now", async () => {
  const { room, id, top, messages, goBack } = await rewound();
  const live = room.chats.open(id, top, "moderator");
  const waiting = (text: string) => ({ id: text, text, shown: text });
  live.held = true;
  live.chat.queue = [waiting("removed"), waiting("kept")];
  goBack();
  room.unqueue(id, top, "moderator", "removed");
  room.rewinds.undo(id, top);
  assert.equal(messages().length, 2);
  assert.deepEqual(
    openRoom(room.chats.store.home)
      .room.chats.open(id, top, "moderator")
      .chat.queue.map((q) => q.text),
    ["kept"],
  );
});

test("undo does not ask about files the author already put back, or changes that undo leaves alone", async () => {
  const { store, room, id, top, file, goBack } = await rewound();
  goBack();
  writeFileSync(file, "B");
  store.get(id).title = "New title";
  assert.equal(room.rewinds.undo(id, top), undefined);
  assert.equal(store.get(id).title, "New title");
});

test("undo names decisions and suggestions made after going back", async () => {
  const { store, room, id, top, goBack } = await rewound();
  goBack();
  const project = store.get(id);
  project.decisions.push({ text: "Use birds", reason: "", rejected: "", at: "2026-01-01" });
  store.save(project);
  assert.equal(room.rewinds.undo(id, top)?.decisions, true);
  project.decisions = [];
  project.proposals.push({
    ...{ id: "p1", questionId: "q1_1", text: "Birds", reason: "", options: [], many: false, by: "moderator" },
    ...{ at: "2026-01-01", status: "open", threadId: top, turn: "t" },
  });
  store.save(project);
  assert.equal(room.rewinds.undo(id, top)?.suggestions, 1);
});

function twoFiles() {
  const store = new Store(tempHome());
  const { id } = store.create("T", "iclr");
  const history = new History(store);
  const paper = join(store.dir(id), "paper");
  const path = (name: string) => join(paper, name);
  writeFileSync(path("a.tex"), "old a");
  writeFileSync(path("b.tex"), "old b");
  store.setAnswer(id, "q1_1", "old answer", "you");
  const snapshot = history.take(id);
  writeFileSync(path("a.tex"), "new a");
  writeFileSync(path("b.tex"), "new b");
  store.setAnswer(id, "q1_1", "new answer", "you");
  const objects = join(store.home, "history", id, "files");
  const saved = (text: string) =>
    readdirSync(objects, { recursive: true, encoding: "utf8" })
      .map((name) => join(objects, name))
      .find((p) => statSync(p).isFile() && readFileSync(p, "utf8") === text)!;
  const isUntouched = () => {
    assert.equal(readFileSync(path("a.tex"), "utf8"), "new a");
    assert.equal(readFileSync(path("b.tex"), "utf8"), "new b");
    assert.equal(store.get(id).answers.q1_1?.text, "new answer");
    assert.deepEqual(
      readdirSync(store.dir(id)).filter((n) => n.startsWith(".restore-")),
      [],
    );
  };
  return { store, id, history, path, snapshot, saved, isUntouched };
}

test("an edit of the same length right after a snapshot is noticed", () => {
  const { id, history, path } = twoFiles();
  for (let i = 0; i < 50; i++) {
    writeFileSync(path("a.tex"), `before ${i % 10}`);
    const snapshot = history.take(id);
    writeFileSync(path("a.tex"), `after  ${i % 10}`);
    assert.deepEqual(history.lost(id, undefined, snapshot, history.take(id))?.files, ["paper/a.tex"], `round ${i}`);
  }
});

test("a restore with a missing or damaged copy changes nothing", () => {
  const { id, history, snapshot, saved, isUntouched } = twoFiles();
  const copy = saved("old b");
  writeFileSync(copy, "damaged");
  assert.throws(() => history.restore(id, snapshot, history.take(id)), /paper\/b\.tex/);
  isUntouched();
  rmSync(copy);
  assert.throws(() => history.restore(id, snapshot, history.take(id)), /paper\/b\.tex/);
  isUntouched();
});

test("a restore repairs a damaged copy of the version it replaces", () => {
  const { id, history, path, snapshot, saved } = twoFiles();
  const latest = history.take(id);
  writeFileSync(saved("new b"), "damaged");
  history.restore(id, snapshot, history.take(id));
  history.restore(id, latest, history.take(id));
  assert.equal(readFileSync(path("b.tex"), "utf8"), "new b");
});

test("a file that cannot be replaced is reported as it is, and the others go back", () => {
  const { id, history, path, isUntouched } = twoFiles();
  mkdirSync(path("locked"));
  writeFileSync(path("locked/z.tex"), "old z");
  const snapshot = history.take(id);
  writeFileSync(path("a.tex"), "older a");
  writeFileSync(path("locked/z.tex"), "new z");
  chmodSync(path("locked"), 0o500);
  try {
    assert.throws(() => history.restore(id, snapshot, history.take(id)), /EACCES/);
  } finally {
    chmodSync(path("locked"), 0o700);
  }
  assert.equal(readFileSync(path("a.tex"), "utf8"), "older a");
  assert.equal(readFileSync(path("locked/z.tex"), "utf8"), "new z");
  writeFileSync(path("a.tex"), "new a");
  isUntouched();
});

test("a restore that fails halfway puts back what it changed", (t) => {
  const { store, id, history, path, snapshot, isUntouched } = twoFiles();
  t.mock.method(
    store,
    "save",
    () => {
      throw new Error("The disk is full.");
    },
    { times: 1 },
  );
  assert.throws(() => history.restore(id, snapshot, history.take(id)), /disk is full/);
  isUntouched();
  history.restore(id, snapshot, history.take(id));
  assert.equal(readFileSync(path("b.tex"), "utf8"), "old b");
});

test("a failed rewind leaves the chat, and an earlier undo, as they were", async () => {
  const { store, room, id, top, file, messages, say, goBack } = await rewound();
  await say("two");
  const second = messages()[2]!.turn;
  rewind(room, id, top, "moderator", second, false);
  const undo = readFileSync(store.undoPath(id, top), "utf8");
  rmSync(join(store.home, "history", id, "files"), { recursive: true });
  mkdirSync(join(store.home, "history", id, "files"));
  assert.throws(goBack, /paper\/main\.tex/);
  assert.equal(readFileSync(file, "utf8"), "B");
  assert.equal(messages().length, 2);
  assert.ok(existsSync(store.undoPath(id, top)));
  assert.equal(readFileSync(store.undoPath(id, top), "utf8"), undo);
  room.rewinds.undo(id, top);
  assert.equal(messages().length, 4);
});
