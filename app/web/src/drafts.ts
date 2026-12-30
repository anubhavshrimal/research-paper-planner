import type { DraftTask, ProjectState, Proposal, Quote } from "../../model.ts";
import { numberOf } from "../../questionnaire.ts";
import { call } from "./api.ts";
import type { PageStorage } from "./kept.ts";
import { Kept, onePerPaper } from "./kept.ts";
import type { Pages } from "./pages.ts";
import * as openPages from "./pages.ts";
import * as pageStorage from "./storage.ts";
import { isUnsavedKey } from "./unsaved.ts";

export interface Message {
  text: string;
  added: string[];
  quotes: Quote[];
  task?: DraftTask;
  /** What the message is about since it was begun: `refOf` a suggestion, or "" for the moderator in general. */
  about?: string;
}
export interface Picks {
  chosen: number[];
  edits: Record<number, string>;
  /** The saved answer when the author began to pick. */
  base?: string;
}
/** A message between the box and the app. */
interface Move {
  /** The page that asked. Until it closes, the other pages leave the move to it. */
  page?: string;
  message: Partial<Message>;
  /** Taken back into the box, instead of sent. */
  isTaken?: true;
  /** Taken out of the chat by going back, which the author can undo. */
  isRewind?: boolean;
  /** `refOf` the suggestion that this answers. */
  suggestion?: string;
  /** The page asked, and heard nothing. */
  isUnsure?: true;
}
/** What is in a message box, or in the note under a suggestion. */
export interface Draft extends Message {
  areSuggestionsFolded?: boolean;
  /** By `refOf` the suggestion. */
  picks?: Record<string, Picks>;
  /** What going back put in the message box. Undo takes it out again. */
  returned?: Partial<Message>;
  /** Moves that have not ended, by submission. */
  sending?: Record<string, Move>;
}
export type AllDrafts = Readonly<Record<string, Draft>>;
export type DraftChange = Partial<Draft> | ((now: Draft) => Partial<Draft>);
type Run<T> = (submission: string) => Promise<T | undefined>;

export const NO_DRAFT: Draft = { text: "", added: [], quotes: [] };
const ASK_AGAIN = 2000;

export const boxKey = (threadId: string, roleId: string) => `${threadId}/${roleId}`;
export const noteKey = (ref: string) => `suggestion/${ref}`;
/** Names a suggestion so that its chat and question are still known when it is gone. */
export const refOf = (p: Proposal) => `${p.threadId}/${p.questionId}/${p.id}`;
export const questionOf = (ref: string) => ref.split("/")[1] ?? "";

export const hasMessage = (d: Draft) => Boolean(d.text.trim() || d.quotes.length);
const isWorthKeeping = (d: Draft) =>
  Boolean(
    d.text.trim() ||
      d.added.length ||
      d.quotes.length ||
      d.task ||
      Object.keys(d.sending ?? {}).length ||
      Object.values(d.picks ?? {}).some((p) => p.chosen.length || Object.keys(p.edits).length),
  );

/** A suggestion takes one answer at a time, from the Questions page or from the Room. */
export const isBeingAnswered = (drafts: AllDrafts, ref: string) =>
  Object.values(drafts).some(({ sending = {} }) => Object.values(sending).some((m) => m.suggestion === ref));

const withTopic = (text: string, ref: string | undefined) =>
  ref && text.trim() ? `About ${numberOf(questionOf(ref))}: ${text}` : text;

/** Puts text back in the message box, before what is there now. Texts about different things go to the moderator. */
export const giveBack =
  (message: Partial<Message>) =>
  (now: Draft): Partial<Draft> => {
    const { text = "", added = [], quotes = [], task, about = now.about } = message;
    const isMixed = hasMessage(now) && (about ?? "") !== (now.about ?? "");
    const texts = isMixed ? [withTopic(text, about), withTopic(now.text, now.about)] : [text, now.text];
    return {
      text: texts.filter((t) => t.trim()).join("\n\n"),
      added: [...new Set([...added, ...now.added])],
      quotes: [...quotes, ...now.quotes],
      task: now.task ?? task,
      about: isMixed ? "" : about,
    };
  };

/** Takes text out of the message box again, unless the author has changed it since. */
const takeAway =
  ({ text = "", added = [], quotes = [], task }: Partial<Message>) =>
  (now: Draft): Partial<Draft> => {
    const all = `\n\n${now.text}\n\n`;
    const at = all.indexOf(`\n\n${text}\n\n`);
    if (text && at < 0) return {};
    const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const around = [all.slice(2, at), all.slice(at + text.length + 4, -2)];
    return {
      text: text ? around.filter(Boolean).join("\n\n") : now.text,
      added: now.added.filter((id) => !added.includes(id)),
      quotes: now.quotes.filter((q) => !quotes.some((mine) => isSame(mine, q))),
      task: isSame(task, now.task) ? undefined : now.task,
    };
  };

/** What the author wrote on suggestions, in one draft. */
function writtenIn([key, { text, picks = {} }]: [string, Draft]) {
  const noted = /^suggestion\/(.+)$/.exec(key)?.[1];
  const refs = new Set([...(noted ? [noted] : []), ...Object.keys(picks)]);
  return [...refs].map((ref) => ({ key, ref, note: ref === noted ? text : "", edits: picks[ref]?.edits }));
}

/** The unsent messages of one paper. Text leaves a draft only when the app has it. */
export class Drafts {
  /** The suggestion on screen above each message box. A message is about that one when the author begins it. */
  readonly onScreen = new Map<string, string>();
  readonly subscribe: Kept<Draft>["subscribe"];
  private readonly kept: Kept<Draft>;
  private readonly pages: Pages;
  private readonly closedPages = new Set<string>();
  private readonly watchedPages = new Set<string>();
  private readonly askApp: (submissions: string[]) => Promise<string[]>;
  /** The moves whose answer this page itself waits for. */
  private readonly awaited = new Set<string>();
  private isAskingLater = false;
  private seen?: Set<string>;

  /** `askApp` answers which of these submissions the app has. The app refuses the others from then on. */
  constructor(projectId: string, storage: PageStorage, pages: Pages, askApp: Drafts["askApp"]) {
    this.pages = pages;
    this.askApp = askApp;
    this.kept = new Kept<Draft>(projectId, storage, {
      areaOf: (key) => (isUnsavedKey(key) ? undefined : "localStorage"),
      read: (stored, now) => ({ ...NO_DRAFT, areSuggestionsFolded: now?.areSuggestionsFolded, ...stored }),
    });
    this.subscribe = this.kept.subscribe;
    this.subscribe(() => this.watchOtherPages());
  }

  get all(): AllDrafts {
    return this.kept.all;
  }

  change(key: string, change: DraftChange) {
    const now = this.all[key] ?? NO_DRAFT;
    const next = { ...now, ...(typeof change === "function" ? change(now) : change) };
    if (hasMessage(now) !== hasMessage(next))
      next.about = hasMessage(next) ? (next.about ?? this.onScreen.get(key)) : undefined;
    this.kept.set(key, next, isWorthKeeping(next));
  }

  /** Sends a message out of the box. The draft keeps it until the app has it, or it is back in the box. */
  async send<T>(key: string, message: Partial<Message>, run: Run<T>, suggestion?: string) {
    const emptied = Object.fromEntries(Object.keys(message).map((k) => [k, NO_DRAFT[k as keyof Message]]));
    const id = this.start(key, { message, suggestion }, emptied);
    const answer = await run(id);
    if (answer === undefined) await this.ask([{ key, id }]);
    else this.settle(key, id, true);
    return answer;
  }

  /** Takes a message back into the box. False when it stayed where it was, or nobody knows. */
  async take<T>(key: string, message: Partial<Message>, takenFrom: "queue" | "chat", run: Run<T>) {
    const id = this.start(key, { message, isTaken: true, isRewind: takenFrom === "chat" });
    if ((await run(id)) === undefined) return (await this.ask([{ key, id }])).includes(id);
    this.settle(key, id, true);
    return true;
  }

  private start(key: string, move: Move, change: Partial<Draft> = {}) {
    const id = crypto.randomUUID();
    this.awaited.add(id);
    this.change(key, ({ sending }) => ({
      ...change,
      sending: { ...sending, [id]: { ...move, page: this.pages.PAGE } },
    }));
    return id;
  }

  /** The message belongs where the app says it is. */
  private settle(key: string, id: string, isReceived: boolean) {
    this.kept.refresh();
    this.awaited.delete(id);
    const { sending: { [id]: move, ...sending } = {} } = this.all[key] ?? NO_DRAFT;
    const isSettledElsewhere = !move;
    if (isSettledElsewhere) return;
    const { message, isTaken, isRewind, suggestion = "" } = move;
    const isInBox = isTaken ? isReceived : !isReceived;
    const canUndo = isReceived && isRewind;
    if (canUndo) for (const other of this.returnedIn(key)) this.change(other, { returned: undefined });
    this.change(key, (now) => {
      const { [suggestion]: _, ...picks } = now.picks ?? {};
      return {
        ...(isInBox ? giveBack(message)(now) : {}),
        ...(canUndo ? { returned: message } : {}),
        sending,
        picks: isReceived ? picks : now.picks,
      };
    });
  }

  /** The boxes of a chat's conversation that hold a message from going back. Undo brings back only the last one. */
  private returnedIn(key: string) {
    const thread = key.slice(0, key.indexOf("/") + 1);
    return Object.keys(this.all).filter((other) => other.startsWith(thread) && this.all[other]?.returned);
  }

  /** After an undo the message is in the chat again, so it leaves the message box. */
  afterUndo(threadId: string) {
    for (const key of this.returnedIn(boxKey(threadId, "")))
      this.change(key, (now) => ({ ...takeAway(now.returned ?? {})(now), returned: undefined }));
  }

  /** Without an answer the moves stay in the draft, and the page asks again later. */
  private async ask(moves: { key: string; id: string }[]) {
    const received = await this.askApp(moves.map((m) => m.id)).catch(() => undefined);
    if (received) {
      for (const { key, id } of moves.toReversed()) this.settle(key, id, received.includes(id));
      return received;
    }
    this.kept.refresh();
    for (const { key, id } of moves) {
      this.awaited.delete(id);
      this.change(key, ({ sending = {} }) => {
        const move = sending[id];
        return move ? { sending: { ...sending, [id]: { ...move, isUnsure: true } } } : {};
      });
    }
    if (!this.isAskingLater) setTimeout(() => void this.settleMoves(), ASK_AGAIN);
    this.isAskingLater = true;
    return [];
  }

  private isOfOtherPage({ page }: Move) {
    return page !== undefined && page !== this.pages.PAGE && !this.closedPages.has(page);
  }

  private watchOtherPages() {
    for (const { sending = {} } of Object.values(this.all))
      for (const move of Object.values(sending)) {
        const { page } = move;
        if (!page || !this.isOfOtherPage(move) || this.watchedPages.has(page)) continue;
        this.watchedPages.add(page);
        void this.pages.whenClosed(page).then(() => {
          this.closedPages.add(page);
          return this.settleMoves();
        });
      }
  }

  /** Finishes the moves whose answer no page heard, because it reloaded or closed. */
  async settleMoves() {
    this.isAskingLater = false;
    this.watchOtherPages();
    const moves = Object.entries(this.all).flatMap(([key, { sending = {} }]) =>
      Object.entries(sending).flatMap(([id, move]) =>
        this.awaited.has(id) || this.isOfOtherPage(move) ? [] : { key, id },
      ),
    );
    if (moves.length) await this.ask(moves);
  }

  /**
   * When a suggestion was answered elsewhere or replaced, what the author wrote on it goes to the moderator's message box.
   * The wording of a rejected one stays, because the author can bring that suggestion back.
   */
  returnNotes({ project, threads }: Pick<ProjectState, "project" | "threads">) {
    this.kept.refresh();
    const suggestions = new Map(project.proposals.map((p) => [refOf(p), p]));
    const written = Object.entries(this.all).flatMap(writtenIn);
    this.seen = new Set([...(this.seen ?? written.map(({ ref }) => ref)), ...suggestions.keys()]);
    for (const { key, ref, note, edits } of written) {
      const p = suggestions.get(ref);
      // Another tab can know a new suggestion before this one does.
      const isGone = p ? p.status !== "open" : this.seen.has(ref);
      if (!isGone || isBeingAnswered(this.all, ref)) continue;
      const isRejected = p?.status === "rejected";
      if (!note.trim() && (isRejected || !edits)) continue;
      const [threadId] = ref.split("/");
      const thread = threads.find((t) => t.id === threadId) ?? threads.find((t) => t.main);
      if (!thread) continue;
      // First out, then in: another tab that sees only half of this must not return it again.
      this.change(key, (now) => {
        const { [ref]: mine, ...picks } = now.picks ?? {};
        return { text: note ? "" : now.text, picks: isRejected && mine ? { ...picks, [ref]: mine } : picks };
      });
      const used = p?.many ? p.text.split("\n") : [p?.text];
      const wordings = Object.values(isRejected ? {} : (edits ?? {})).filter(
        (w) => w.trim() && !used.includes(w.trim()),
      );
      const texts = [
        ...wordings.map((wording) => `My wording for ${numberOf(questionOf(ref))}: ${wording}`),
        withTopic(note, ref),
      ].filter((t) => t.trim());
      if (texts.length) this.change(boxKey(thread.id, "moderator"), giveBack({ text: texts.join("\n\n"), about: "" }));
    }
  }
}

export const draftsIn = onePerPaper(
  (projectId) =>
    new Drafts(projectId, pageStorage, openPages, async (ids) => {
      const path = `projects/${projectId}/submissions`;
      return (await call<{ received: string[] }>("POST", path, { ids })).received;
    }),
);
