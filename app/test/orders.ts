import assert from "node:assert/strict";
import type { PageStorage } from "../web/src/kept.ts";

export type Order<Name> = [name: Name, a: number, b: number][];

/** The same orders every time, so that a failure can be repeated. */
export function* randomOrders<Name>(rounds: number, steps: number, names: Name[]): Generator<Order<Name>> {
  for (let seed = 1; seed <= rounds; seed++) {
    let state = seed;
    const next = () => {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      return state >>> 8;
    };
    next();
    yield Array.from({ length: steps }, () => [names[next() % names.length]!, next() % 12, next() % 12]);
  }
}

/** Plays each order. When one fails, it leaves out every step that the failure does not need, and prints the rest. */
export async function shortest<Name>(
  orders: Iterable<Order<Name>>,
  play: (order: Order<Name>) => Promise<Error | undefined>,
) {
  for (const order of orders) {
    if (!(await play(order))) continue;
    let short = order;
    for (let i = short.length - 1; i >= 0; i--) {
      const fewer = short.toSpliced(i, 1);
      if (await play(fewer)) short = fewer;
    }
    const error = await play(short);
    assert.fail(`${error?.message}\nThe shortest order that fails:\n${JSON.stringify(short)}`);
  }
}

export const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((done) => setImmediate(done));
};

/** Tabs that share localStorage. As in a browser, the others hear of a change a moment later. */
export class FakeBrowser {
  private readonly shared = new Map<string, string>();
  private readonly tabs: { isOpen(): boolean; hear(key: string): void }[] = [];

  /** `own` is the sessionStorage of the tab, which a reload keeps. */
  openTab(isOpen: () => boolean, own = new Map<string, string>()): PageStorage {
    const areaOf = (area = "localStorage") => (area === "localStorage" ? this.shared : own);
    const tab = { isOpen, hear: (_key: string) => {} };
    this.tabs.push(tab);
    const tellOthers = (key: string, area: Map<string, string>) => {
      if (area === this.shared)
        for (const other of this.tabs) if (other !== tab) setImmediate(() => other.isOpen() && other.hear(key));
    };
    return {
      remembered: (key, fallback, area) => JSON.parse(areaOf(area).get(key) ?? "null") ?? fallback,
      remember(key, value, area) {
        if (!isOpen()) return;
        areaOf(area).set(key, JSON.stringify(value));
        tellOthers(key, areaOf(area));
      },
      forget(key, area) {
        if (isOpen() && areaOf(area).delete(key)) tellOthers(key, areaOf(area));
      },
      storedKeys: (prefix, area) => [...areaOf(area).keys()].filter((key) => key.startsWith(prefix)),
      onOtherTab(listener) {
        tab.hear = listener;
      },
    };
  }
}
