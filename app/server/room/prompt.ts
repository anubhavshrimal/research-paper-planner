import type { Access, Chat, Message, Project, Quote, Role, Thread, TurnRecord } from "../../model.ts";
import { accessOf } from "../../model.ts";
import { handoff, quoted } from "./handoff.ts";

const MAX_CHANGES = 12_000;

const PERMISSIONS: Record<Access, string> = {
  read: "You can only read files in this conversation. Ask the writer or the explorer to change them.",
  ask: "In this conversation you may change files and run commands yourself. The author is asked to approve each one.",
  edits: "In this conversation you may change files in the project yourself. Some commands need the author's approval.",
  auto: "In this conversation you may change files in the project and run commands yourself.",
  full: "In this conversation the author gave you full access: you may change files and run commands without asking. Stay with what they asked for.",
};

export interface PromptParts {
  text: string;
  quotes?: Quote[];
  added?: string;
  news: string[];
  project: Project;
  thread: Thread;
  chat: Chat;
  role: Role;
  access: Access;
  name(roleId: string): string;
}

const block = (tag: string, text: string) => `<${tag}>\n${text}\n</${tag}>`;

function projectUpdate(project: Project, last: TurnRecord | undefined) {
  if (!last)
    return "This is a new conversation for you. Read STORY.md first to learn the paper so far, and look at what is in library/ and notes/.";
  const changes = project.log
    .filter((e) => e.seq > last.seen)
    .map((e) => `- ${e.text}`)
    .join("\n");
  const oldest = project.log[0]?.seq ?? 1;
  return oldest > last.seen + 1 || changes.length > MAX_CHANGES ? "A lot has changed. Read STORY.md again." : changes;
}

export function buildPrompt(p: PromptParts, last: TurnRecord | undefined, missed: Message[]) {
  const history = handoff(missed, p.project, p.name);
  const quotes =
    p.quotes?.length &&
    block(
      "quoted_passages",
      `I marked these passages in our conversation. A quote is material to look at. The comment under it is what I say about it.\n\n${quoted(p.quotes, p.name)}`,
    );
  const join = (parts: (string | number | false | undefined)[]) => parts.filter(Boolean).join("\n\n");

  if (p.role.kind === "reviewer") return join([history && block("earlier_conversation", history), quotes, p.text]);

  const update = projectUpdate(p.project, last);
  const isNewSideChat = p.thread.parentId && p.chat.turns.filter((t) => !t.shared).length <= 1;
  return join([
    update && block("project_update", update),
    history &&
      block(
        "earlier_conversation",
        `This part of the conversation took place without you. Continue from it.\n\n${history}`,
      ),
    p.access !== (last?.access ?? accessOf({ kind: p.role.kind })) && block("permissions", PERMISSIONS[p.access]),
    p.news.length && block("finished_work", p.news.join("\n\n")),
    p.added,
    isNewSideChat &&
      block(
        "side_chat",
        "This is a side chat. It starts as a copy of our conversation, and everything said so far still holds. Work only on what I ask here, and do not continue the earlier topic.",
      ),
    quotes,
    p.text,
  ]);
}
