// Plays random orders of typing, sending, failures, reloads and new suggestions in up to two tabs.
// Every word is unique, so the test knows when one is lost, sent twice or sent to the wrong place. ROUNDS=5000 plays more.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { Project, Proposal, ProposalChoice, ThreadInfo } from "../../model.ts";
import { numberOf } from "../../questionnaire.ts";
import { answeringFor, outgoing } from "../../web/src/chat/answering.ts";
import type { AppContext } from "../../web/src/context.ts";
import type { Message } from "../../web/src/drafts.ts";
import { boxKey, Drafts, hasMessage, isBeingAnswered, NO_DRAFT, noteKey, refOf } from "../../web/src/drafts.ts";
import { FakeBrowser, randomOrders, settle, shortest } from "../orders.ts";

const ROUNDS = Number(process.env.ROUNDS ?? 400);
const STEPS = 40;
const ASK_AGAIN = 2000;
const MAIN = "aaa111";
const BOX = boxKey(MAIN, "moderator");
const QUESTIONS = ["q1_1", "q1_2", "q1_3"];
const pick = <T>(list: T[], n: number) => list[n % list.length];
const wordsIn = (value: unknown) => JSON.stringify(value).match(/word\d+\./g) ?? [];

/** What the app keeps, and how it answers. */
class App {
  proposals: Proposal[] = [];
  answers: string[] = [];
  chat: { text: string; about: string }[] = [];
  queue: { text: string; about: string }[] = [];
  undone?: { text: string; about: string };
  private received: string[] = [];
  private withdrawn: string[] = [];
  private count = 0;

  open() {
    return this.proposals.filter((p) => p.status === "open");
  }
  project() {
    return structuredClone({ id: "p", proposals: this.proposals, answers: {} }) as unknown as Project;
  }
  propose(questionId: string) {
    const id = `s${++this.count}`;
    const text = `idea ${id}`;
    this.proposals = this.proposals.filter((p) => p.questionId !== questionId || p.status !== "open");
    this.proposals.unshift({
      id,
      questionId,
      text,
      reason: "",
      options: [{ from: "moderator", text }],
      many: false,
      by: "moderator",
      at: "",
      status: "open",
      threadId: MAIN,
      turn: id,
    });
  }
  once(submission: string | undefined, run: () => unknown) {
    if (submission && this.withdrawn.includes(submission)) return undefined;
    if (submission && this.received.includes(submission)) return {};
    const result = run();
    if (result && submission) this.received.push(submission);
    return result;
  }
  settleSubmissions(ids: string[]) {
    this.withdrawn.push(...ids.filter((id) => !this.received.includes(id)));
    return ids.filter((id) => this.received.includes(id));
  }
  post(text: string, about: string) {
    this.undone = undefined;
    (this.count++ % 2 ? this.queue : this.chat).push({ text, about });
    return {};
  }
  decide(id: string, choice: ProposalChoice) {
    const p = this.open().find((x) => x.id === id);
    if (!p) return undefined;
    if (choice.action === "reply") return this.post(choice.text, refOf(p));
    if (choice.action !== "accept") return undefined;
    if (choice.note) {
      p.status = "rejected";
      return this.post(`${choice.text} ${choice.note}`, refOf(p));
    }
    Object.assign(p, { status: "accepted", text: choice.text });
    this.answers.push(choice.text);
    return {};
  }
  take(from: "queue" | "chat", text: string) {
    const message = this[from].find((m) => m.text === text);
    if (!message) return undefined;
    this[from] = this[from].filter((m) => m !== message);
    if (from === "chat") this.undone = message;
    return {};
  }
  undo() {
    if (!this.undone) return undefined;
    this.chat.push(this.undone);
    this.undone = undefined;
    return {};
  }
  everything() {
    return [...this.answers, ...[...this.chat, ...this.queue].map((m) => m.text)];
  }
}

interface Request {
  tab: Tab;
  arrive(): unknown;
  answer(result: unknown): void;
}

class Tab {
  readonly drafts: Drafts;
  private readonly world: World;
  readonly page: string;
  readonly closed: Promise<void>;
  close = () => {};
  isOpen = true;
  isLate = false;
  index = 0;
  project: Project;

  constructor(world: World) {
    this.world = world;
    this.project = world.app.project();
    this.page = `page${world.pages.size}`;
    world.pages.set(this.page, this);
    this.closed = new Promise((resolve) => {
      this.close = () => {
        this.isOpen = false;
        resolve();
      };
    });
    this.drafts = new Drafts(
      "p",
      world.browser.openTab(() => this.isOpen),
      { PAGE: this.page, whenClosed: (page) => world.pages.get(page)!.closed },
      async (ids) => {
        const isOfOthers = (id: string) => world.senders.get(id) !== this && world.senders.get(id)?.isOpen;
        if (this.isOpen && ids.some(isOfOthers)) world.hasInterfered = true;
        const received = (await this.request(() => world.app.settleSubmissions(ids))) as string[] | undefined;
        if (!received) throw new Error("The app is not running.");
        return received;
      },
    );
    this.show();
    void this.drafts.settleMoves();
  }

  private request(arrive: Request["arrive"]) {
    return new Promise<unknown>((answer) => this.world.requests.push({ tab: this, arrive, answer }));
  }
  readonly act = ((method: string, path: string, body: ProposalChoice & Message, submission?: string) => {
    const { app } = this.world;
    const id = /^proposals\/(\w+)$/.exec(path)?.[1];
    assert.equal(method, "POST");
    if (!id) assert.equal(path, `threads/${MAIN}/messages/moderator`);
    if (submission) this.world.senders.set(submission, this);
    return this.request(() => app.once(submission, () => (id ? app.decide(id, body) : app.post(body.text, ""))));
  }) as AppContext["act"];

  suggestion() {
    return pick(
      this.project.proposals.filter((p) => p.status === "open"),
      this.index,
    );
  }
  offered() {
    const p = this.suggestion();
    return p && !isBeingAnswered(this.drafts.all, refOf(p)) ? p : undefined;
  }
  /** As the page does after each change. */
  show() {
    if (!this.isLate) this.project = this.world.app.project();
    this.drafts.returnNotes({ project: this.project, threads: [{ id: MAIN, main: true } as ThreadInfo] });
    const offered = this.offered();
    this.drafts.onScreen.set(BOX, offered ? refOf(offered) : "");
  }
  box() {
    return this.drafts.all[BOX] ?? NO_DRAFT;
  }
  answering() {
    return answeringFor(this.box(), undefined, this.offered(), this.project.proposals);
  }
  take(from: "queue" | "chat", text: string) {
    const { app } = this.world;
    for (const word of wordsIn(text)) this.world.meant.set(word, "");
    const move = (submission: string) => {
      this.world.senders.set(submission, this);
      return this.request(() => app.once(submission, () => app.take(from, text)));
    };
    return this.drafts.take(BOX, { text, about: "" }, from, move);
  }
}

class World {
  readonly app = new App();
  readonly browser = new FakeBrowser();
  requests: Request[] = [];
  readonly pages = new Map<string, Tab>();
  readonly senders = new Map<string, Tab>();
  /** A tab asked about a message that another open tab is still sending. That can cancel the message. */
  hasInterfered = false;
  /** What each word was about when the author typed it. */
  readonly meant = new Map<string, string>();
  /** Sent after the page said that their suggestion is no longer open. */
  readonly toldGone = new Set<string>();
  /** Undo leaves text that the author has changed since, so these can be in the chat and in the box. */
  readonly kept = new Set<string>();
  tabs = [new Tab(this)];

  tab(n: number) {
    return pick(this.tabs, n)!;
  }
  word(about: string) {
    const word = `word${this.meant.size}.`;
    this.meant.set(word, about);
    return word;
  }
}

const actions = {
  type(w: World, a: number) {
    const tab = w.tab(a);
    const { text } = tab.box();
    const word = w.word(tab.answering().about);
    tab.drafts.change(BOX, { text: text ? `${text} ${word}` : word });
  },
  editWording(w: World, a: number) {
    const tab = w.tab(a);
    const p = tab.offered();
    if (!p) return;
    const ref = refOf(p);
    const wording = tab.box().picks?.[ref]?.edits[0] ?? "Mine:";
    const edits = { 0: `${wording} ${w.word(ref)}` };
    tab.drafts.change(BOX, (now) => ({ picks: { ...now.picks, [ref]: { chosen: [0], edits, base: "" } } }));
  },
  writeNote(w: World, a: number) {
    const tab = w.tab(a);
    const p = tab.offered();
    if (!p) return;
    const key = noteKey(refOf(p));
    tab.drafts.change(key, (now) => ({ text: `${now.text} ${w.word(refOf(p))}`.trim() }));
  },
  /** "Answer the moderator", or "Reply about" the suggestion on screen. */
  pointElsewhere(w: World, a: number) {
    const tab = w.tab(a);
    const p = tab.offered();
    if (!p || !hasMessage(tab.box())) return;
    const about = tab.answering().about === refOf(p) ? "" : refOf(p);
    for (const word of wordsIn(tab.box().text)) w.meant.set(word, about);
    tab.drafts.change(BOX, { about });
  },
  page(w: World, a: number, b: number) {
    w.tab(a).index = b;
  },
  send(w: World, a: number) {
    const tab = w.tab(a);
    const answering = tab.answering();
    const { about, topic, proposal, picks } = answering;
    if (proposal && isBeingAnswered(tab.drafts.all, refOf(proposal))) return;
    const place = { thread: { id: MAIN } as ThreadInfo, roleId: "moderator", job: undefined };
    const message = outgoing(tab.act, place, tab.box(), answering, "");
    if (about && !topic) for (const word of wordsIn(tab.box().text)) w.toldGone.add(word);
    if (message)
      void tab.drafts.send(
        BOX,
        message.used,
        message.send,
        picks.chosen.length && proposal ? refOf(proposal) : undefined,
      );
  },
  answerOnQuestions(w: World, a: number) {
    const tab = w.tab(a);
    const p = tab.offered();
    if (!p) return;
    const key = noteKey(refOf(p));
    const note = tab.drafts.all[key]?.text ?? "";
    const choice = { action: "accept", text: p.text, note, base: "" };
    void tab.drafts.send(key, { text: note }, (id) => tab.act("POST", `proposals/${p.id}`, choice, id), refOf(p));
  },
  network(w: World, a: number, b: number) {
    const request = pick(w.requests, a);
    if (!request) return;
    w.requests = w.requests.filter((r) => r !== request);
    const [isLost, isAnswerLost, isAnswerSlow] = [b % 5 === 0, b % 5 === 1, b % 5 === 2];
    const result = isLost ? undefined : request.arrive();
    if (isAnswerSlow) w.requests.push({ ...request, arrive: () => result });
    else if (request.tab.isOpen) request.answer(isAnswerLost ? undefined : result);
  },
  askAgain() {
    mock.timers.tick(ASK_AGAIN);
  },
  reload(w: World, a: number) {
    const tab = w.tab(a);
    tab.close();
    w.tabs = w.tabs.map((t) => (t === tab ? new Tab(w) : t));
  },
  openOrClose(w: World, a: number) {
    if (w.tabs.length === 1) return void w.tabs.push(new Tab(w));
    const tab = w.tab(a);
    tab.close();
    w.tabs = w.tabs.filter((t) => t !== tab);
  },
  late(w: World, a: number) {
    const tab = w.tab(a);
    tab.isLate = !tab.isLate;
  },
  propose(w: World, a: number) {
    w.app.propose(pick(QUESTIONS, a)!);
  },
  answerElsewhere(w: World, a: number, b: number) {
    const p = pick(w.app.open(), a);
    if (p) p.status = b % 2 ? "accepted" : "rejected";
  },
  bringBack(w: World, a: number) {
    const p = pick(
      w.app.proposals.filter((x) => x.status === "rejected"),
      a,
    );
    if (p && !w.app.open().some((x) => x.questionId === p.questionId)) p.status = "open";
  },
  editQueued(w: World, a: number, b: number) {
    const message = pick(w.app.queue, b);
    if (message) void w.tab(a).take("queue", message.text);
  },
  goBack(w: World, a: number) {
    const message = w.app.chat.at(-1);
    if (message) void w.tab(a).take("chat", message.text);
  },
  undo(w: World, a: number) {
    const tab = w.tab(a);
    const text = w.app.undone?.text;
    if (!text || !w.app.undo()) return;
    const isUnchanged = `\n\n${tab.box().text}\n\n`.includes(`\n\n${text}\n\n`);
    tab.drafts.afterUndo(MAIN);
    if (!isUnchanged) for (const word of wordsIn(text)) w.kept.add(word);
  },
};
type Step = [name: keyof typeof actions, a: number, b: number];

/** A word may leave its suggestion only for the moderator, and then the text or the page says so. */
function checkPlace(w: World, { text, about }: { text: string; about: string }) {
  for (const word of wordsIn(text)) {
    const meant = w.meant.get(word)!;
    if (about === meant) continue;
    assert.equal(about, "", `${word} was about ${meant || "nothing"}, and went to ${about}`);
    const isNamed = text.slice(0, text.indexOf(word)).includes(numberOf(meant.split("/")[1]!));
    assert.ok(isNamed || w.toldGone.has(word), `${word} lost what it was about, ${meant}`);
  }
}

function check(w: World) {
  assert.ok(!w.hasInterfered, "a tab asked about a message that another open tab is sending");
  const inApp = wordsIn(w.app.everything());
  const inTabs = w.tabs.map((tab) => new Set(wordsIn(tab.drafts.all)));
  for (const word of w.meant.keys()) {
    const sent = inApp.filter((x) => x === word).length;
    assert.ok(sent <= 1 || w.kept.has(word), `${word} was sent twice`);
    for (const words of inTabs) assert.ok(sent || words.has(word), `${word} is lost`);
  }
  for (const { text, about } of w.tabs.map((tab) => tab.box()))
    for (const word of about ? wordsIn(text) : [])
      assert.ok(w.meant.get(word) === about || w.kept.has(word), `${word} became a reply about ${about}`);
}

async function play(steps: Step[]) {
  mock.timers.enable({ apis: ["setTimeout"] });
  const w = new World();
  const checked = new Set<object>();
  const step = async ([name, a, b]: Step) => {
    actions[name](w, a, b);
    for (const message of [...w.app.chat, ...w.app.queue]) {
      if (!checked.has(message)) checkPlace(w, message);
      checked.add(message);
    }
    await settle();
    for (const tab of w.tabs) tab.show();
    await settle();
    check(w);
  };
  try {
    for (const next of steps) await step(next);
    const finish = async () => {
      for (let i = 0; i < 3; i++) {
        while (w.requests.length) await step(["network", 0, 3]);
        await step(["askAgain", 0, 0]);
      }
      const drafts = w.tabs.flatMap((tab) => Object.values(tab.drafts.all));
      assert.ok(!drafts.some((d) => Object.keys(d.sending ?? {}).length), "a move never ended");
    };
    // The open tabs finish what a closed tab was sending. A reload also finds what was written on old suggestions.
    await finish();
    for (const [i] of w.tabs.entries()) await step(["reload", i, 0]);
    await finish();
    const inApp = wordsIn(w.app.everything());
    const shown = w.app.proposals.filter((p) => p.status !== "accepted").map(refOf);
    for (const { drafts } of w.tabs) {
      const refs = Object.entries(drafts.all).flatMap(([key, { text, picks = {} }]) => [
        ...Object.keys(picks),
        ...(text && key !== BOX ? [key.slice(noteKey("").length)] : []),
      ]);
      for (const ref of refs) assert.ok(shown.includes(ref), `text on ${ref} is out of reach`);
      const inDrafts = wordsIn(Object.values(drafts.all).map(({ text, picks }) => [text, picks]));
      for (const word of w.meant.keys()) {
        const copies = [...inApp, ...inDrafts].filter((x) => x === word).length;
        assert.ok(copies === 1 || w.kept.has(word), `${word} is in ${copies} places`);
      }
    }
    return undefined;
  } catch (error) {
    return error as Error;
  } finally {
    mock.timers.reset();
  }
}

test("whatever the order of events, no text is lost, sent twice or sent to the wrong place", async () => {
  const names = Object.keys(actions) as Step[0][];
  const weighted: Step[0][] = [...names, "type", "type", "send", "send", "network", "network", "network", "propose"];
  await shortest(randomOrders(ROUNDS, STEPS, weighted), play);
});

test("what returns to the box keeps its order, and undo leaves no blank line", async () => {
  const w = new World();
  const tab = w.tab(0);
  w.app.propose("q1_1");
  tab.show();
  const ref = refOf(w.app.proposals[0]!);
  const note = (text: string) => tab.drafts.change(noteKey(ref), { text });
  note("note");
  tab.drafts.change(BOX, { picks: { [ref]: { chosen: [0], edits: { 0: "wording" } } } });
  note("longer note");
  w.app.propose("q1_1");
  tab.show();
  assert.equal(tab.box().text, "My wording for 1.1: wording\n\nAbout 1.1: longer note");

  const message = { text: "sent before", about: "" };
  tab.drafts.change(BOX, { text: "" });
  await tab.drafts.take(BOX, message, "chat", () => Promise.resolve({}));
  tab.drafts.change(BOX, { text: "\nsent before\n\nnext" });
  tab.drafts.afterUndo(MAIN);
  assert.equal(tab.box().text, "next");
});

test("a tab that cannot reach the app leaves what another tab just wrote", async () => {
  const w = new World();
  const sender = w.tab(0);
  const [first, second] = [new Tab(w), new Tab(w)];
  sender.drafts.change(BOX, { text: "sent" });
  void sender.drafts.send(BOX, { text: "sent" }, () => new Promise(() => {}));
  await settle();
  sender.close();
  await settle();
  const [asked, failed] = [first, second].map((tab) => w.requests.find((r) => r.tab === tab)!);
  asked!.answer(asked!.arrive());
  await Promise.resolve()
    .then(() => {})
    .then(() => {})
    .then(() => {});
  first.drafts.change(BOX, (now) => ({ text: `${now.text} and more` }));
  failed!.answer(undefined);
  await settle();
  for (const tab of [first, second]) assert.equal(tab.box().text, "sent and more");
});
