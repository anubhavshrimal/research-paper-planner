import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Access, HarnessId, HarnessStatus, Project } from "../model.ts";
import { ACCESS_LEVELS } from "../model.ts";
import { VENUES } from "../questionnaire.ts";
import type { Harness, Turn } from "../server/harness/types.ts";
import { Store } from "../server/paper/store.ts";
import type { Room } from "../server/room/room.ts";
import { runTool } from "../server/team/tools.ts";

const folders: string[] = [];
process.on("exit", () => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => process.exit(1));

export function tempHome() {
  const folder = mkdtempSync(join(tmpdir(), "rpp-test-"));
  folders.push(folder);
  return folder;
}

/** Papers whose author has confirmed the AI guidelines of every venue, so that a test does not have to. */
export class ConfirmedStore extends Store {
  private confirm(project: Project) {
    project.aiPolicy = Object.fromEntries(Object.keys(VENUES).map((venue) => [venue, "2026-01-01"]));
    this.save(project);
    return project;
  }
  override create(title: string, venue: string) {
    return this.confirm(super.create(title, venue));
  }
  override addExample() {
    return this.confirm(super.addExample());
  }
}

export class Fake implements Harness {
  readonly id: HarnessId;
  readonly name: string;
  readonly hint = "Install it.";
  access: readonly Access[];
  path = "/fake";
  turns: Turn[] = [];
  script: (turn: Turn) => Promise<string> | string = () => "ok";
  constructor(id: HarnessId, access: readonly Access[] = ACCESS_LEVELS) {
    this.id = id;
    this.name = id;
    this.access = access;
  }
  find() {
    return this.path;
  }
  check(_signal: AbortSignal): Promise<HarnessStatus> {
    return Promise.resolve({ version: "1", models: [] });
  }
  reset() {}
  stop() {}
  async run(turn: Turn) {
    this.turns.push(turn);
    const session = turn.resume && !turn.resume.branch ? turn.resume.session : `${this.id}-${this.turns.length}`;
    turn.onSession(session);
    turn.onCursor(`c${this.turns.length}`);
    const text = await Promise.race([
      this.script(turn),
      new Promise<string>((r) => turn.signal.addEventListener("abort", () => r(""))),
    ]);
    if (text) turn.onText(text);
  }
}

/** Goes back the way the page does: it looks first, and then agrees to what it saw. */
export function goBack(room: Room, id: string, thread: string, role: string, turn: string, files: boolean) {
  return room.rewinds.rewind(id, thread, role, turn, {
    files,
    seen: room.rewinds.preview(id, thread, role, turn).seen,
  });
}

export async function useTool(turn: Turn, name: string, args: Record<string, unknown>) {
  const tool = turn.tools.find((t) => t.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  const result = await runTool(tool, args, turn.context);
  return result.content[0]?.text ?? "";
}
