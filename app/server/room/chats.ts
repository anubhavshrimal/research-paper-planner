import { EventEmitter } from "node:events";
import type { Chat, Queued, Role, RoomEvent, Settings, Thread } from "../../model.ts";
import { UserError } from "../errors.ts";
import type { Store } from "../paper/store.ts";

export interface LiveChat {
  readonly projectId: string;
  readonly threadId: string;
  readonly roleId: string;
  chat: Chat;
  lastTurn: Promise<unknown>;
  running: number;
  abort?: AbortController;
  activity: string;
  allowed: Set<string>;
  stops: number;
  held: boolean;
}

export function failComparison(item: Queued) {
  delete item.after;
  item.failed = true;
}

export class Chats {
  readonly events = new EventEmitter().setMaxListeners(0);
  readonly store: Store;
  readonly settings: () => Settings;
  private live = new Map<string, LiveChat>();

  constructor(store: Store, settings: () => Settings) {
    this.store = store;
    this.settings = settings;
  }

  emit(projectId: string, event: RoomEvent) {
    this.events.emit(projectId, event);
  }
  projectChanged(projectId: string) {
    this.emit(projectId, { type: "project" });
  }
  threadChanged(projectId: string, threadId: string) {
    this.emit(projectId, { type: "thread", threadId });
  }

  role(roleId: string, thread?: Thread): Role {
    const role = this.settings().team.find((r) => r.id === roleId);
    if (!role) throw new UserError("That teammate is not on the team.");
    return { ...role, ...thread?.models[roleId] };
  }
  name = (roleId: string) => this.settings().team.find((r) => r.id === roleId)?.name ?? roleId;

  open(projectId: string, threadId: string, roleId: string): LiveChat {
    const key = `${projectId}/${threadId}/${roleId}`;
    const known = this.live.get(key);
    if (known) return known;
    const chat = this.store.readChat(projectId, threadId, roleId);
    for (const m of chat.messages) if (m.status === "working") m.status = "stopped";
    for (const t of chat.turns) t.endedAt ??= t.at;
    for (const q of chat.queue) if (q.after) failComparison(q);
    const live: LiveChat = {
      projectId,
      threadId,
      roleId,
      chat,
      lastTurn: Promise.resolve(),
      running: 0,
      activity: "",
      allowed: new Set(),
      stops: 0,
      held: chat.queue.length > 0,
    };
    this.live.set(key, live);
    return live;
  }
  openTeam(projectId: string, threadId: string) {
    return this.settings().team.map((role) => this.open(projectId, threadId, role.id));
  }
  all() {
    return [...this.live.values()];
  }

  busy(projectId?: string, threadId?: string) {
    const matches = (l: LiveChat) =>
      (!projectId || l.projectId === projectId) && (!threadId || l.threadId === threadId);
    return this.all().some((l) => l.running > 0 && matches(l));
  }
  forget(projectId: string, threadId?: string) {
    for (const [key, l] of this.live) {
      if (l.projectId === projectId && (!threadId || l.threadId === threadId)) this.live.delete(key);
    }
  }

  save(live: LiveChat) {
    this.store.writeChat(live.projectId, live.threadId, live.chat);
  }
  queueChanged(live: LiveChat) {
    this.save(live);
    this.showQueue(live);
  }
  showQueue({ projectId, threadId, roleId, chat }: LiveChat) {
    this.emit(projectId, { type: "queue", threadId, roleId, queue: chat.queue });
  }
  busyChanged(live: LiveChat) {
    const { projectId, threadId, roleId, running, activity } = live;
    this.emit(projectId, { type: "busy", threadId, roleId, busy: running > 0, activity });
  }
}
