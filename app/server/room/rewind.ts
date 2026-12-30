import { existsSync, readFileSync, rmSync } from "node:fs";
import type { Chat, LostChanges, Proposal, RewindPreview, Seen, TurnRecord } from "../../model.ts";
import { writeAtomic } from "../disk.ts";
import { ChangedError, UserError } from "../errors.ts";
import type { History } from "../paper/history.ts";
import type { Chats } from "./chats.ts";

interface Undo {
  chats: Chat[];
  proposals: Proposal[];
  snapshot?: string;
  /** The snapshot the author went back to. */
  restored?: string;
}
export interface RewindChoice {
  files: boolean;
  seen: Seen;
}
export interface UndoChoice {
  /** False brings back the chat alone. */
  files?: boolean;
  /** The `state` of the changes that the author agreed to lose. */
  discard?: string;
}

/** The next turn must branch off this one's session. Without a known end point it cannot, and gets the conversation as text. */
export const asShared = ({ session, ...turn }: TurnRecord): TurnRecord => ({
  ...turn,
  shared: true,
  session: turn.cursor && session,
});

export class Rewinds {
  private readonly chats: Chats;
  private readonly history: History;

  constructor(chats: Chats, history: History) {
    this.chats = chats;
    this.history = history;
  }

  private plan(projectId: string, threadId: string, roleId: string, turnId: string) {
    const live = this.chats.open(projectId, threadId, roleId);
    const index = live.chat.turns.findIndex((t) => t.id === turnId);
    const turn = live.chat.turns[index];
    if (!turn) throw new UserError("That message is no longer in the chat.");
    const gone = new Set(live.chat.turns.slice(index).map((t) => t.id));
    const cuts = [{ live, index }];
    for (const other of this.chats.openTeam(projectId, threadId)) {
      const at = other === live ? -1 : other.chat.turns.findIndex((t) => t.askedBy && gone.has(t.askedBy));
      if (at >= 0) cuts.push({ live: other, index: at });
    }
    return {
      turn,
      cuts,
      removed: new Set(cuts.flatMap((cut) => cut.live.chat.turns.slice(cut.index).map((t) => t.id))),
      start: live.chat.messages.find((m) => m.turn === turnId),
      later: live.chat.turns.length - index - 1,
    };
  }

  preview(projectId: string, threadId: string, roleId: string, turnId: string): RewindPreview {
    return this.look(projectId, threadId, roleId, turnId).preview;
  }

  private look(projectId: string, threadId: string, roleId: string, turnId: string) {
    const { turn, removed, later, start } = this.plan(projectId, threadId, roleId, turnId);
    const chat = [...removed].join();
    const message = { text: start?.text ?? "", ...start?.typed, quotes: start?.quotes ?? [] };
    const preview: RewindPreview = { message, later, changes: null, seen: { chat, files: "" } };
    if (!this.history.has(projectId, turn.snapshot)) return { preview, current: "" };
    const current = this.history.take(projectId);
    const lost = this.history.lost(projectId, undefined, turn.snapshot, current, removed);
    const { state: files = "", ...changes } = lost ?? { files: [], answers: [], decisions: false, suggestions: 0 };
    return { preview: { ...preview, changes, seen: { chat, files } }, current };
  }

  rewind(projectId: string, threadId: string, roleId: string, turnId: string, { files, seen }: RewindChoice) {
    const { chats, history } = this;
    const { store } = chats;
    if (files && chats.busy(projectId))
      throw new UserError("Someone is still working on this paper. Stop them, or go back and keep the changes.");
    if (chats.busy(projectId, threadId)) throw new UserError("Stop the reply before you go back.");
    const { turn, cuts, removed } = this.plan(projectId, threadId, roleId, turnId);
    const { snapshot } = turn;
    if (files && !history.has(projectId, snapshot))
      throw new UserError("There is no saved copy of the files from before this message.");
    const { preview: now, current } = this.look(projectId, threadId, roleId, turnId);
    const hasNewFiles = files && now.seen.files && now.seen.files !== seen.files;
    if (now.seen.chat !== seen.chat || hasNewFiles) throw new ChangedError(now);

    const project = store.get(projectId);
    const isDropped = (p: Proposal) => p.status === "open" && removed.has(p.turn);
    const undo: Undo = {
      chats: cuts.map(({ live }) => live.chat),
      proposals: project.proposals.filter((p) => (files ? p.status === "open" : isDropped(p))),
      ...(files && snapshot ? { snapshot: current, restored: snapshot } : {}),
    };
    // What can fail comes first, so the chats change last.
    const path = store.undoPath(projectId, threadId);
    const earlierUndo = existsSync(path) ? readFileSync(path, "utf8") : undefined;
    const thread = store.thread(projectId, threadId);
    writeAtomic(path, JSON.stringify(undo));
    // Written before the files change, so undo is there even if the app stops halfway.
    store.writeThread(projectId, { ...thread, canUndo: true });
    try {
      if (files && snapshot) history.restore(projectId, snapshot, current);
    } catch (error) {
      store.writeThread(projectId, thread);
      if (earlierUndo) writeAtomic(path, earlierUndo);
      else rmSync(path, { force: true });
      throw error;
    }
    for (const { live, index } of cuts) {
      const messages = live.chat.messages.filter((m) => !removed.has(m.turn));
      live.chat = {
        roleId: live.roleId,
        turns: live.chat.turns.slice(0, index).map(asShared),
        messages,
        inherited: Math.min(live.chat.inherited, messages.length),
        news: [],
        queue: live.chat.queue,
      };
      chats.save(live);
    }
    project.proposals = project.proposals.filter((p) => !isDropped(p));
    store.save(project);
    chats.threadChanged(projectId, threadId);
    chats.projectChanged(projectId);
    return now.message;
  }

  /** Returns what undo would discard, and changes nothing, until the author has chosen. */
  undo(projectId: string, threadId: string, { files = true, discard }: UndoChoice = {}): LostChanges | undefined {
    const { chats, history } = this;
    const { store } = chats;
    const path = store.undoPath(projectId, threadId);
    if (!existsSync(path)) throw new UserError("There is nothing to undo.");
    const undo = JSON.parse(readFileSync(path, "utf8")) as Undo;
    const snapshot = files ? undo.snapshot : undefined;
    if (snapshot ? chats.busy(projectId) : chats.busy(projectId, threadId))
      throw new UserError("Someone is still working. Stop them first.");
    if (snapshot) {
      const current = history.take(projectId);
      const lost = history.lost(projectId, undo.restored, snapshot, current);
      if (lost && lost.state !== discard) return lost;
      history.restore(projectId, snapshot, current);
    }
    for (const chat of undo.chats) {
      const live = chats.open(projectId, threadId, chat.roleId);
      live.chat = { ...chat, queue: live.chat.queue };
      chats.save(live);
    }
    const project = store.get(projectId);
    const known = new Set(project.proposals.map((p) => p.id));
    project.proposals.push(...undo.proposals.filter((p) => !known.has(p.id)));
    store.save(project);
    const { canUndo: _, ...thread } = store.thread(projectId, threadId);
    if (undo.snapshot && !files) {
      writeAtomic(path, JSON.stringify({ ...undo, chats: [] } satisfies Undo));
      store.writeThread(projectId, { ...thread, canUndo: "files" });
    } else {
      rmSync(path, { force: true });
      store.writeThread(projectId, thread);
    }
    chats.threadChanged(projectId, threadId);
    chats.projectChanged(projectId);
    return undefined;
  }
}
