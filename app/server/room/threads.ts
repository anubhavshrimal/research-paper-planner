import type { ModelChoice, Thread, ThreadInfo, ThreadState } from "../../model.ts";
import { now } from "../disk.ts";
import { checkBase, UserError } from "../errors.ts";
import { emptyChat, newThread } from "../paper/store.ts";
import type { Approvals } from "./approvals.ts";
import type { Chats } from "./chats.ts";
import { asShared } from "./rewind.ts";

export interface ThreadChange {
  title?: string;
  base?: string;
  settled?: boolean;
  main?: true;
  models?: Record<string, ModelChoice | null>;
}
export interface ForkOptions {
  side?: boolean;
  title?: string;
  roleId?: string;
  turnId?: string;
}

export class Threads {
  private readonly chats: Chats;
  private readonly approvals: Approvals;

  constructor(chats: Chats, approvals: Approvals) {
    this.chats = chats;
    this.approvals = approvals;
  }

  list(projectId: string): ThreadInfo[] {
    const { chats, approvals } = this;
    const waiting = new Set(approvals.of(projectId).map((a) => a.threadId));
    return chats.store.threads(projectId).map((t) => ({
      ...t,
      busy: chats.busy(projectId, t.id),
      waiting: waiting.has(t.id),
      empty: !chats.open(projectId, t.id, "moderator").chat.messages.length,
    }));
  }

  state(projectId: string, threadId: string): ThreadState {
    return {
      thread: this.chats.store.thread(projectId, threadId),
      chats: this.chats.openTeam(projectId, threadId).map(({ roleId, chat, running, activity }) => ({
        roleId,
        messages: chat.messages,
        queue: chat.queue,
        inherited: chat.inherited,
        busy: running > 0,
        activity,
      })),
    };
  }

  private sideChats(projectId: string, threadId: string) {
    return this.chats.store.threads(projectId).filter((t) => t.parentId === threadId);
  }

  create(projectId: string, title?: string): Thread {
    this.chats.store.get(projectId);
    const thread = newThread(title);
    this.chats.store.writeThread(projectId, thread);
    this.chats.projectChanged(projectId);
    return thread;
  }

  fork(projectId: string, threadId: string, options: ForkOptions = {}): Thread {
    const { chats } = this;
    const { store } = chats;
    const from = store.thread(projectId, threadId);
    if (options.side && from.parentId) throw new UserError("A side chat cannot have its own side chat.");
    let moment = now();
    if (options.roleId && options.turnId) {
      const turn = chats.open(projectId, threadId, options.roleId).chat.turns.find((t) => t.id === options.turnId);
      if (!turn?.endedAt) throw new UserError("Wait for this reply to finish before you fork from it.");
      moment = turn.endedAt;
    }
    const thread: Thread = {
      ...(options.side ? newThread(options.title, "Side chat") : newThread(options.title ?? `${from.title} (fork)`)),
      models: structuredClone(from.models),
      ...(options.side ? { parentId: from.id } : { forkedFrom: from.id }),
    };
    store.writeThread(projectId, thread);
    if (options.side && from.settledAt) {
      const { settledAt: _, ...reopened } = from;
      store.writeThread(projectId, reopened);
      chats.threadChanged(projectId, threadId);
    }
    for (const { roleId, chat } of chats.openTeam(projectId, threadId)) {
      const end = chat.turns.findIndex((t) => !t.endedAt || t.endedAt > moment);
      const turns = end < 0 ? chat.turns : chat.turns.slice(0, end);
      if (!turns.length) continue;
      const kept = new Set(turns.map((t) => t.id));
      const messages = chat.messages
        .filter((m) => kept.has(m.turn))
        .map((m) => {
          const isLater = m.ask && (m.status === "working" || (m.ask.at ?? "") > moment);
          return m.ask && isLater ? { ...m, status: "stopped" as const, ask: { to: m.ask.to, reply: "" } } : m;
        });
      const copy = { ...emptyChat(roleId), turns: turns.map(asShared), messages, inherited: messages.length };
      store.writeChat(projectId, thread.id, structuredClone(copy));
    }
    chats.projectChanged(projectId);
    return thread;
  }

  update(projectId: string, threadId: string, change: ThreadChange) {
    const { chats } = this;
    const thread = chats.store.thread(projectId, threadId);
    if (change.settled && (thread.main || change.main))
      throw new UserError("The main thread stays open. Make another conversation the main thread first.");
    const title = change.title?.trim();
    if (title) {
      checkBase(thread.title, change.base, title);
      thread.title = title;
      delete thread.unnamed;
    }
    for (const [roleId, choice] of Object.entries(change.models ?? {})) {
      chats.role(roleId);
      if (choice) thread.models[roleId] = choice;
      else delete thread.models[roleId];
    }
    if (change.main) this.makeMain(projectId, thread);
    if (change.settled) this.settle(projectId, thread);
    if (change.settled === false) delete thread.settledAt;
    chats.store.writeThread(projectId, thread);
    chats.threadChanged(projectId, threadId);
    chats.projectChanged(projectId);
    return thread;
  }

  private makeMain(projectId: string, thread: Thread) {
    const { store } = this.chats;
    if (thread.parentId || thread.settledAt) throw new UserError("Only an open conversation can be the main thread.");
    thread.main = true;
    store.writeThread(projectId, thread);
    for (const { main, ...other } of store.threads(projectId)) {
      if (!main || other.id === thread.id) continue;
      store.writeThread(projectId, other);
      this.chats.threadChanged(projectId, other.id);
    }
  }

  private settle(projectId: string, thread: Thread) {
    const sideChats = this.sideChats(projectId, thread.id);
    for (const t of [thread, ...sideChats]) {
      const isActive = this.chats.openTeam(projectId, t.id).some((l) => l.running || l.chat.queue.length);
      if (isActive)
        throw new UserError(`"${t.title}" is still working or has a message waiting. Stop it or let it finish first.`);
    }
    thread.settledAt = now();
    for (const t of sideChats) this.chats.store.writeThread(projectId, { ...t, settledAt: thread.settledAt });
  }

  promote(projectId: string, threadId: string) {
    const { store } = this.chats;
    const { parentId, ...thread } = store.thread(projectId, threadId);
    store.writeThread(projectId, { ...thread, forkedFrom: parentId ?? thread.forkedFrom });
    this.chats.threadChanged(projectId, threadId);
    this.chats.projectChanged(projectId);
  }

  /** A side chat in which nothing was said, also not by someone who has left the team. */
  isUnused(projectId: string, threadId: string) {
    const { chats } = this;
    return (
      Boolean(chats.store.thread(projectId, threadId).parentId) &&
      chats.store
        .chatRoles(projectId, threadId)
        .map((roleId) => chats.open(projectId, threadId, roleId))
        .every(({ chat, running }) => !running && !chat.queue.length && chat.messages.length <= chat.inherited)
    );
  }

  remove(projectId: string, threadId: string) {
    const { chats } = this;
    const { store } = chats;
    if (store.thread(projectId, threadId).main)
      throw new UserError("The main thread cannot be deleted. Make another conversation the main thread first.");
    const family = [threadId, ...this.sideChats(projectId, threadId).map((t) => t.id)];
    if (family.some((t) => chats.busy(projectId, t)))
      throw new UserError("Someone is still working in this conversation. Stop them first.");
    for (const t of family) {
      store.removeThread(projectId, t);
      chats.forget(projectId, t);
    }
    const project = store.get(projectId);
    project.proposals = project.proposals.filter((p) => p.status !== "open" || !family.includes(p.threadId));
    store.save(project);
    chats.projectChanged(projectId);
  }
}
