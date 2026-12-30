import type { Approval } from "../../model.ts";
import { newId } from "../disk.ts";
import { UserError } from "../errors.ts";
import type { ApprovalRequest } from "../harness/types.ts";
import type { Chats, LiveChat } from "./chats.ts";

interface Pending {
  projectId: string;
  approval: Approval;
  settle(ok: boolean, always?: boolean): void;
}

export class Approvals {
  private readonly chats: Chats;
  private pending = new Map<string, Pending>();

  constructor(chats: Chats) {
    this.chats = chats;
  }

  of(projectId: string) {
    return [...this.pending.values()].filter((p) => p.projectId === projectId).map((p) => p.approval);
  }

  private changed(projectId: string) {
    this.chats.emit(projectId, { type: "approvals", approvals: this.of(projectId) });
    this.chats.projectChanged(projectId);
  }

  ask({ projectId, threadId, roleId, allowed }: LiveChat, request: ApprovalRequest, signal: AbortSignal) {
    if (request.always && allowed.has(request.always)) return Promise.resolve(true);
    if (signal.aborted) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const id = newId();
      const settle = (ok: boolean, always = false) => {
        if (!this.pending.delete(id)) return;
        signal.removeEventListener("abort", onStop);
        if (ok && always && request.always) allowed.add(request.always);
        this.changed(projectId);
        resolve(ok);
      };
      const onStop = () => settle(false);
      signal.addEventListener("abort", onStop, { once: true });
      this.pending.set(id, { projectId, approval: { id, threadId, roleId, ...request }, settle });
      this.changed(projectId);
    });
  }

  answer(projectId: string, id: string, ok: boolean, always: boolean) {
    const found = this.pending.get(id);
    if (found?.projectId !== projectId) throw new UserError("That request is no longer open.");
    found.settle(ok, always);
  }
}
