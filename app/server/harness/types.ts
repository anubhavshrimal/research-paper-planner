import type { Access, HarnessId, HarnessStatus } from "../../model.ts";
import type { Tool, ToolContext } from "../team/tools.ts";

export interface ApprovalRequest {
  title: string;
  detail: string;
  always?: string;
}

const MAX_SHOWN = 4000;

/** Text for a request to the author. They must know when they do not see all of it. */
export const shown = (text: string) =>
  text.length > MAX_SHOWN
    ? `${text.slice(0, MAX_SHOWN)}\n[${text.length - MAX_SHOWN} more characters are not shown]`
    : text;

export interface Turn {
  cwd: string;
  prompt: string;
  system: string;
  model: string;
  effort: string;
  access: Access;
  /** It may read nothing outside its folder, whatever the author's own settings for the agent allow. */
  confined: boolean;
  web: boolean;
  resume?: { session: string; branch: boolean; cursor: string | undefined };
  tools: Tool[];
  context: ToolContext;
  signal: AbortSignal;
  onSession(id: string): void;
  onCursor(cursor: string): void;
  onText(delta: string): void;
  onActivity(text: string): void;
  approve(request: ApprovalRequest): Promise<boolean>;
}

/** Where an agent that runs as its own program finds the app's tools, for one turn. */
export type ToolAccess = (turn: Turn) => { url: string; token: string; close(): void };

/** The app writes these itself, so no agent may edit them. */
export const APP_FILES = ["project.json", "STORY.md", "chats/**", "build/**"];

export interface Harness {
  readonly id: HarnessId;
  readonly name: string;
  readonly hint: string;
  /** The permissions this agent can hold itself to. It never gets a turn with another one. */
  readonly access: readonly Access[];
  find(): string | undefined;
  check(signal: AbortSignal): Promise<HarnessStatus>;
  run(turn: Turn): Promise<void>;
  reset(): void;
  stop(): void;
}

export class HarnessError extends Error {
  readonly lostSession: boolean;
  constructor(message: string, lostSession = false) {
    super(message);
    this.lostSession = lostSession;
  }
}

export function simpleCommand(command: string) {
  const text = command.trim();
  if (!text || /[;&|<>`$()\n\\]/.test(text)) return undefined;
  const program = /^[\w./-]+/.exec(text)?.[0];
  // These can run anything, so allowing them once must not allow them always.
  return program && !/(^|\/)(sh|bash|zsh|fish|env|sudo|xargs|eval|rm|curl|wget|ssh|npx|npm|pip3?|git)$/.test(program)
    ? program
    : undefined;
}
