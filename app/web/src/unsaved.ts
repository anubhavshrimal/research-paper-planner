import type { PageStorage } from "./kept.ts";
import { Kept, onePerPaper } from "./kept.ts";
import * as pageStorage from "./storage.ts";

/** Text that will replace saved text. */
export interface Unsaved {
  text: string;
  /** The versions it may replace: the one that the author started from, and then each text that this page sent. */
  replaces: string[];
  /** What someone else saved in the meantime. The author chooses. */
  other?: string;
}
type Result = { saved?: string; other?: string } | undefined;
/** Saves text over `base`. The answer is what is saved now, or the version of someone else, which stays. */
export type Replace = (text: string, base: string) => Promise<Result>;

const OF_ONE_TAB = /^(title|team|name\/.*)$/;
const SHARED = /^rule\//;
export const isUnsavedKey = (key: string) => OF_ONE_TAB.test(key) || SHARED.test(key);

/** Rules, the team, the title and names of conversations, from the first key until the app has them. */
export class UnsavedText {
  private readonly kept: Kept<Unsaved>;
  private readonly newestSaves = new Map<string, Promise<Result>>();
  readonly subscribe: Kept<Unsaved>["subscribe"];

  constructor(projectId: string, storage: PageStorage) {
    this.kept = new Kept<Unsaved>(projectId, storage, {
      areaOf: (key) => (OF_ONE_TAB.test(key) ? "sessionStorage" : SHARED.test(key) ? "localStorage" : undefined),
      read: ({ text, replaces, other } = {}) =>
        text !== undefined && replaces ? { text, replaces, other } : undefined,
    });
    this.subscribe = this.kept.subscribe;
  }

  of(key: string): Unsaved | undefined {
    return this.kept.all[key];
  }

  type(key: string, text: string, saved: string) {
    const { replaces = [saved], other } = this.of(key) ?? {};
    const isAsSaved = replaces.length === 1 && text === saved;
    this.kept.set(key, isAsSaved ? undefined : { text, replaces, other });
  }

  discard(key: string) {
    this.kept.set(key, undefined);
  }

  /**
   * Saves of one text wait for each other, and only the newest one ends the edit or asks the author. The answer is
   * undefined when the save failed, was discarded, or is not the newest.
   */
  async save(key: string, text: string, saved: string, send: Replace): Promise<Result> {
    const before = this.newestSaves.get(key);
    const now = this.of(key);
    if (before && now?.replaces.at(-1) === text) return undefined;
    const { text: typed = "", replaces = [saved], other } = now ?? {};
    this.kept.set(key, {
      text: typed.trim() === text.trim() ? text : typed || text,
      replaces: [...replaces, ...(other === undefined ? [] : [other]), text],
    });
    const work = this.sendAfter(before, key, text, saved, send);
    this.newestSaves.set(key, work);
    const result = await work;
    const isNewest = this.newestSaves.get(key) === work;
    if (isNewest) this.newestSaves.delete(key);
    if (!result || (result.other !== undefined && !isNewest)) return undefined;
    this.finish(key, text, result, isNewest);
    return isNewest ? result : undefined;
  }

  private async sendAfter(
    before: Promise<Result> | undefined,
    key: string,
    text: string,
    saved: string,
    send: Replace,
  ) {
    await before;
    const { replaces = [] } = this.of(key) ?? {};
    const isDiscarded = !replaces.includes(text);
    if (isDiscarded) return undefined;
    let base = replaces.includes(saved) ? saved : (replaces[0] ?? saved);
    while (true) {
      const result = await send(text, base);
      const other = result?.other;
      const isOwnVersion = other !== undefined && this.of(key)?.replaces.includes(other);
      if (!isOwnVersion) return result;
      base = other;
    }
  }

  private finish(key: string, text: string, { saved = text, other }: NonNullable<Result>, isNewest: boolean) {
    const now = this.of(key);
    if (!now) return;
    const { replaces } = now;
    if (other !== undefined) this.kept.set(key, { ...now, other });
    else if (isNewest && now.text === text && replaces.at(-1) === text) this.discard(key);
    else this.kept.set(key, { ...now, replaces: [saved, ...replaces.slice(replaces.indexOf(text, 1) + 1)] });
  }

  /** Ends an edit whose save was answered on no page: its text is what is saved, and nothing was sent after it. */
  confirm(key: string, saved: string) {
    const now = this.of(key);
    if (!now || this.newestSaves.has(key)) return;
    const { text, replaces, other } = now;
    const isLastSent = replaces.length === 1 || replaces.at(-1) === saved;
    if (text === saved && isLastSent && other === undefined) this.discard(key);
  }
}

export const unsavedIn = onePerPaper((projectId) => new UnsavedText(projectId, pageStorage));
