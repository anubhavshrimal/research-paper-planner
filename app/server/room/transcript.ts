import type { Message } from "../../model.ts";
import { newId, now } from "../disk.ts";
import type { Chats, LiveChat } from "./chats.ts";

export class Transcript {
  reply = "";
  private readonly chats: Chats;
  private readonly live: LiveChat;
  private readonly turnId: string;
  private current: Message | undefined;

  constructor(chats: Chats, live: LiveChat, turnId: string) {
    this.chats = chats;
    this.live = live;
    this.turnId = turnId;
  }

  show(message: Message) {
    const { projectId, threadId, roleId } = this.live;
    this.chats.emit(projectId, { type: "message", threadId, roleId, message });
  }

  add(from: string, text: string, status: Message["status"], extra: Partial<Message> = {}) {
    const message: Message = { id: newId(), from, text, at: now(), status, turn: this.turnId, ...extra };
    this.live.chat.messages.push(message);
    this.show(message);
    return message;
  }

  write(delta: string) {
    const { projectId, threadId, roleId } = this.live;
    const text = this.current ? delta : delta.trimStart();
    if (!text) return;
    this.current ??= this.add(roleId, "", "working");
    this.current.text += text;
    this.reply += text;
    this.chats.emit(projectId, { type: "delta", threadId, roleId, messageId: this.current.id, text });
  }

  addCard(extra: Partial<Message>, text = "", status: Message["status"] = "done") {
    if (this.current) {
      this.end("done");
      this.reply += "\n\n";
    }
    return this.add(this.live.roleId, text, status, extra);
  }

  end(status: Message["status"]) {
    if (!this.current) return false;
    this.current.status = status;
    this.show(this.current);
    this.current = undefined;
    return true;
  }
}
