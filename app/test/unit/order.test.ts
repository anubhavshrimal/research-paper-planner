// Plays random orders of what an author and the agents can do, and checks after each step what must always hold.
// ROUNDS=1000 plays more.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { HarnessId, Message } from "../../model.ts";
import type { Turn } from "../../server/harness/types.ts";
import { Store } from "../../server/paper/store.ts";
import { Room } from "../../server/room/room.ts";
import { defaultTeam } from "../../server/team/team.ts";
import { Fake, goBack, tempHome, useTool } from "../helpers.ts";
import { randomOrders, settle, shortest } from "../orders.ts";

const ROUNDS = Number(process.env.ROUNDS ?? 60);
const STEPS = 30;
const ROLES = ["moderator", "advisor-1"];

type Step = [name: keyof typeof actions, a: number, b: number];
interface Run {
  turn: Turn;
  chat: string;
  finish(text: string): void;
}
interface Sent {
  text: string;
  chat: string;
  place: "queue" | "agent" | "removed";
}

const pick = <T>(list: T[], n: number) => list[n % list.length];

/** On disk an empty field is absent, so it counts as absent here too. */
const asSaved = <T>(value: T): T => JSON.parse(JSON.stringify(value));

class World {
  store = new Store(tempHome());
  room = this.open();
  readonly id = this.store.create("T", "iclr").id;
  readonly paper = join(this.store.dir(this.id), "paper", "main.tex");
  readonly thread = this.room.threads.list(this.id)[0]!.id;
  running: Run[] = [];
  sent: Sent[] = [];
  held = new Set<string>();
  jumped = new Set<string>();
  files = 0;
  problem = "";

  open(store = this.store) {
    return new Room(store, [this.agent("claude"), this.agent("codex")], () => ({
      team: defaultTeam(["claude", "codex"]),
      rules: { every: {}, venues: {} },
      favourites: [],
    }));
  }
  private agent(id: HarnessId) {
    const agent = new Fake(id);
    agent.script = (turn) =>
      new Promise((finish) => {
        const run = { turn, chat: turn.context.role.id, finish };
        this.running.push(run);
        const end = () => {
          this.running = this.running.filter((r) => r !== run);
        };
        turn.signal.addEventListener("abort", end);
        run.finish = (text) => {
          end();
          finish(text);
        };
        const message = this.sent.find((s) => turn.prompt.endsWith(s.text));
        if (!message) return;
        const next = this.sent.find((s) => s.chat === run.chat && s.place === "queue");
        if (message.place !== "queue") this.problem = `${message.text} was sent twice, or after it was removed`;
        else if (message !== next && !this.jumped.has(message.text)) this.problem = `${message.text} went too early`;
        else if (this.held.has(run.chat)) this.problem = `${message.text} was sent after a stop`;
        message.place = "agent";
      });
    return agent;
  }

  live(role: string) {
    return this.room.chats.open(this.id, this.thread, role);
  }
  chats() {
    return structuredClone(ROLES.map((role) => this.live(role).chat));
  }
  everything() {
    const { answers, proposals } = this.store.get(this.id);
    return asSaved({ chats: this.chats(), answers, proposals, text: readFileSync(this.paper, "utf8") });
  }
}

const actions = {
  post(w: World, a: number) {
    const chat = pick(ROLES, a)!;
    const text = `message-${w.sent.length}.`;
    w.held.delete(chat);
    w.sent.push({ text, chat, place: "queue" });
    w.room.post(w.id, w.thread, chat, text);
  },
  reply(w: World, a: number) {
    pick(w.running, a)?.finish("ok");
  },
  edit(w: World, a: number) {
    if (!w.running.length) return;
    writeFileSync(w.paper, `version ${++w.files}`);
    w.store.setAnswer(w.id, pick(["q1_1", "q1_2"], a)!, `answer ${w.files}`, "you");
  },
  async suggest(w: World, a: number) {
    const run = w.running.find((r) => r.chat === "moderator");
    if (run) await useTool(run.turn, "propose_answer", { question_id: pick(["q1_1", "q1_2"], a), text: "idea" });
  },
  ask(w: World, a: number) {
    const run = w.running.find((r) => r.chat === "moderator");
    if (!run) return;
    const background = a % 2 === 1;
    void useTool(run.turn, "ask_teammate", { teammate: "advisor-1", message: "view?", background });
  },
  approve(w: World, a: number) {
    const run = pick(w.running, a);
    void run?.turn.approve({ title: "Run", detail: "x" });
  },
  answer(w: World, a: number, b: number) {
    const open = pick(w.room.approvals.of(w.id), a);
    if (open) w.room.approvals.answer(w.id, open.id, b % 2 === 0, false);
  },
  stop(w: World, a: number) {
    const chat = pick(ROLES, a)!;
    w.held.add(chat);
    w.room.stop(w.id, w.thread, chat);
    assert.ok(!w.room.approvals.of(w.id).some((x) => x.roleId === chat), "a stopped reply still asks for permission");
  },
  sendNow(w: World, a: number, b: number) {
    const chat = pick(ROLES, a)!;
    const item = pick(w.live(chat).chat.queue, b);
    if (!item) return;
    w.held.delete(chat);
    w.jumped.add(item.text);
    w.room.sendNow(w.id, w.thread, chat, item.id);
  },
  remove(w: World, a: number, b: number) {
    const chat = pick(ROLES, a)!;
    const item = pick(w.live(chat).chat.queue, b);
    if (!item) return;
    w.sent.find((s) => s.text === item.text)!.place = "removed";
    w.room.unqueue(w.id, w.thread, chat, item.id);
  },
  goBackAndUndo(w: World, a: number, b: number) {
    const turn = pick(w.live("moderator").chat.turns, a);
    if (!turn) return;
    const files = b % 2 === 0;
    const before = w.everything();
    if (w.room.chats.busy(w.id)) {
      assert.throws(() => goBack(w.room, w.id, w.thread, "moderator", turn.id, files), /Stop/);
      assert.deepEqual(w.everything(), before);
      return;
    }
    goBack(w.room, w.id, w.thread, "moderator", turn.id, files);
    assert.ok(!w.live("moderator").chat.turns.some((t) => t.id === turn.id));
    w.room.rewinds.undo(w.id, w.thread);
    assert.deepEqual(w.everything(), before, "undo did not bring everything back");
  },
  fork(w: World) {
    const copy = w.room.threads.fork(w.id, w.thread, { side: true });
    for (const role of ROLES) {
      const { queue, messages } = w.room.chats.open(w.id, copy.id, role).chat;
      assert.deepEqual(queue, []);
      assert.ok(!messages.some((m) => m.ask && m.status === "working"));
    }
  },
  crash(w: World) {
    const old = w.store;
    Object.assign(old, { writeChat() {}, writeThread() {}, writeSettings() {}, save() {} });
    w.room.stopAll();
    w.running = [];
    w.store = new Store(old.home);
    w.room = w.open();
    for (const chat of ROLES) if (w.live(chat).chat.queue.length) w.held.add(chat);
  },
};

function check(w: World) {
  assert.ok(!w.problem, w.problem);
  for (const chat of ROLES) {
    const live = w.live(chat);
    const running = w.running.filter((r) => r.chat === chat);
    assert.ok(running.length <= 1, `two replies at once from ${chat}`);
    assert.deepEqual(
      live.chat.queue.map((q) => q.text).sort(),
      w.sent.flatMap((s) => (s.chat === chat && s.place === "queue" ? [s.text] : [])).sort(),
      `the queue of ${chat} lost or gained a message`,
    );
    const isWorking = (m: Message) => m.status === "working";
    if (!live.running) {
      assert.ok(!running.length, `${chat} replies, but does not look busy`);
      assert.ok(w.held.has(chat) || !live.chat.queue.length, `the queue of ${chat} is stuck`);
      assert.ok(!live.chat.messages.some((m) => isWorking(m) && !m.ask), `a reply of ${chat} never ended`);
      if (!live.chat.messages.some(isWorking))
        assert.deepEqual(
          w.open(new Store(w.store.home)).chats.open(w.id, w.thread, chat).chat,
          asSaved(live.chat),
          "not saved",
        );
    }
  }
  const askers = new Set(w.running.map((r) => r.chat));
  for (const a of w.room.approvals.of(w.id)) assert.ok(askers.has(a.roleId), "a permission outlived its reply");
}

async function play(steps: Step[]) {
  const w = new World();
  writeFileSync(w.paper, "version 0");
  try {
    for (const [name, a, b] of steps) {
      await actions[name](w, a, b);
      await settle();
      check(w);
    }
    while (w.running.length) {
      w.running[0]!.finish("ok");
      await settle();
      check(w);
    }
    assert.ok(!w.room.chats.busy(), "someone is still busy after every reply ended");
    return undefined;
  } catch (error) {
    return error as Error;
  } finally {
    w.room.stopAll();
  }
}

test("whatever the order of events, no message is lost, sent twice or sent after a stop, and undo brings all back", async () => {
  const names = Object.keys(actions) as Step[0][];
  const weighted: Step[0][] = [...names, "post", "post", "reply", "reply", "reply", "suggest", "ask", "goBackAndUndo"];
  await shortest(randomOrders(ROUNDS, STEPS, weighted), play);
});
