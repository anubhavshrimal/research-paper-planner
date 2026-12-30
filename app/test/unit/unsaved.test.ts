// Plays random orders of typing, saving, failures, reloads and changes from elsewhere, on text that replaces saved text.
// ROUNDS=20000 plays more.
import assert from "node:assert/strict";
import { test } from "node:test";
import { UnsavedText } from "../../web/src/unsaved.ts";
import type { Order } from "../orders.ts";
import { FakeBrowser, randomOrders, settle, shortest } from "../orders.ts";

const ROUNDS = Number(process.env.ROUNDS ?? 1500);
const STEPS = 30;

class Tab {
  readonly unsaved: UnsavedText;
  private readonly world: World;
  private readonly session: Map<string, string>;
  isOpen = true;
  /** What the page shows as saved. */
  saved: string;

  constructor(world: World, session = new Map<string, string>()) {
    this.world = world;
    this.session = session;
    this.saved = world.saved;
    this.unsaved = new UnsavedText(
      "p",
      world.browser.openTab(() => this.isOpen, session),
    );
    this.unsaved.confirm(world.key, this.saved);
  }
  reloaded() {
    this.isOpen = false;
    return new Tab(this.world, this.session);
  }
  now() {
    return this.unsaved.of(this.world.key);
  }
  save(text: string) {
    const { world } = this;
    const other = this.now()?.other;
    if (other !== undefined) world.agreed.add(other);
    void this.unsaved.save(world.key, text, this.saved, (sent, base) => {
      return new Promise((answer) =>
        world.requests.push({ tab: this, arrive: () => world.replace(sent, base), answer }),
      );
    });
  }
}

class World {
  readonly browser = new FakeBrowser();
  readonly key: string;
  saved = "start";
  readonly accepted = new Set<string>();
  /** The versions that the author started from or chose to replace, and their own. */
  readonly agreed = new Set<string>();
  typed?: string;
  requests: { tab: Tab; arrive(): { other?: string }; answer(result: { other?: string } | undefined): void }[] = [];
  tabs: Tab[];
  /** A request of a page that closed can still arrive, after newer ones. */
  hasLateRequest = false;
  private count = 0;

  constructor(key: string, tabs: number) {
    this.key = key;
    this.tabs = Array.from({ length: tabs }, () => new Tab(this));
  }
  tab(n: number) {
    return this.tabs[n % this.tabs.length]!;
  }
  text(by: string) {
    return `${by} ${++this.count}`;
  }
  /** As `checkBase` in the server. */
  replace(text: string, base: string) {
    if (![base, text].includes(this.saved)) return { other: this.saved };
    assert.ok(this.saved === text || this.agreed.has(this.saved), `${text} replaced ${this.saved} without asking`);
    this.saved = text;
    this.accepted.add(text);
    return {};
  }
}

const actions = {
  type(w: World, a: number, b: number) {
    const tab = w.tab(a);
    if (!tab.now()) w.agreed.add(tab.saved);
    const isBackToSaved = b % 4 === 0;
    w.typed = isBackToSaved ? tab.saved : w.text("mine");
    w.agreed.add(w.typed);
    tab.unsaved.type(w.key, w.typed, tab.saved);
    if (!tab.now()) w.typed = undefined;
  },
  save(w: World, a: number) {
    const tab = w.tab(a);
    const now = tab.now();
    if (now) tab.save(now.text);
  },
  discard(w: World, a: number) {
    w.tab(a).unsaved.discard(w.key);
    w.typed = undefined;
  },
  changeElsewhere(w: World) {
    w.saved = w.text("theirs");
  },
  refresh(w: World, a: number) {
    const tab = w.tab(a);
    tab.saved = w.saved;
    tab.unsaved.confirm(w.key, tab.saved);
  },
  network(w: World, a: number, b: number) {
    const request = w.requests[a % w.requests.length];
    if (!request) return;
    w.requests = w.requests.filter((r) => r !== request);
    const [isLost, isAnswerLost] = [b % 4 === 0, b % 4 === 1];
    const result = isLost ? undefined : request.arrive();
    if (request.tab.isOpen) request.answer(isAnswerLost ? undefined : result);
  },
  reload(w: World, a: number) {
    const tab = w.tab(a);
    w.hasLateRequest ||= w.requests.length > 0;
    w.tabs = w.tabs.map((t) => (t === tab ? t.reloaded() : t));
  },
};
type Name = keyof typeof actions;
type Step = Order<Name>[number];

async function play(order: Order<Name>, key: string, tabs: number) {
  const w = new World(key, tabs);
  const step = async ([name, a, b]: Step) => {
    actions[name](w, a, b);
    await settle();
    const { typed } = w;
    w.accepted.add(w.saved);
    for (const now of w.tabs.map((t) => t.now()))
      if (tabs === 1 && now?.other !== undefined)
        assert.ok(!now.replaces.includes(now.other), "the author is asked about their own version");
    if (typed !== undefined)
      assert.ok(w.accepted.has(typed) || w.tabs.some((t) => t.now()?.text === typed), `${typed} is lost`);
  };
  try {
    for (const next of order) await step(next);
    while (w.requests.length) await step(["network", 0, 2]);
    await step(["refresh", 0, 0]);
    const { typed } = w;
    for (let i = 0; i < 3 && w.tab(0).now(); i++) {
      await step(["save", 0, 0]);
      while (w.requests.length) await step(["network", 0, 2]);
      await step(["refresh", 0, 0]);
    }
    assert.equal(w.tab(0).now(), undefined, "the edit never ends");
    const isOnlyAuthor = tabs === 1 && !w.hasLateRequest && !w.saved.startsWith("theirs");
    if (typed !== undefined && isOnlyAuthor) assert.equal(w.saved, typed, "an older text replaced the last one");
    return undefined;
  } catch (error) {
    return error as Error;
  }
}

for (const [what, key, tabs] of [
  ["a title in one tab", "title", 1],
  ["a rule in two tabs", "rule/general/every/iclr", 2],
] as const)
  test(`whatever the order of events, no edit is lost, and none replaces another version unasked: ${what}`, async () => {
    const names: Name[] = [...(Object.keys(actions) as Name[]), "type", "save", "save", "network", "network"];
    await shortest(randomOrders(ROUNDS, STEPS, names), (order) => play(order, key, tabs));
  });
