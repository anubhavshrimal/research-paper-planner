import { existsSync, lstatSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type { AcpProfile, PermissionRequest } from "./acp.ts";
import { versionOf } from "./process.ts";
import type { Turn } from "./types.ts";
import { APP_FILES, HarnessError } from "./types.ts";

const HOOKS = join(".agents", "hooks.json");
const isAppFile = (path: string) => APP_FILES.some((file) => path.startsWith(file.replace("**", "").toLowerCase()));

function realPath(path: string): string {
  // Throws for a link to nowhere, which refuses the change.
  if (lstatSync(path, { throwIfNoEntry: false })) return realpathSync(path);
  return join(realPath(dirname(path)), basename(path));
}

/** Whether a change to this file is one the author accepts unseen. Hidden folders can hold hooks that run commands. */
function isPlainPaperFile(cwd: string, path: string) {
  const inside = relative(cwd, realPath(resolve(cwd, path))).toLowerCase();
  return inside !== "" && !inside.split(sep).some((part) => part.startsWith(".")) && !isAppFile(inside);
}

/** Antigravity's own mode for edits would also accept a new hook, so it asks, and the app accepts plain files. */
function decide({ toolCall }: PermissionRequest, { access, cwd }: Turn) {
  const paths = (toolCall.locations ?? []).map((l) => l.path);
  const isPlainEdit = toolCall.kind === "edit" && paths.length > 0 && paths.every((p) => isPlainPaperFile(cwd, p));
  return access === "edits" && isPlainEdit ? true : undefined;
}

export const antigravity: AcpProfile = {
  id: "antigravity",
  name: "Antigravity",
  hint: "Install Antigravity CLI from https://antigravity.google, then run `agy acp --login`.",
  signIn: "Run `agy acp --login` in a terminal, then try again.",
  // It cannot forbid changes, so it has no "read" and cannot review.
  access: ["ask", "edits", "full"],
  program: "agy",
  pathVariable: "RPP_ANTIGRAVITY_PATH",
  async check(path, signal) {
    const version = await versionOf(path, signal);
    if (!version)
      throw new HarnessError("Antigravity is installed but does not start. Run `agy` in a terminal to see why.");
    return { version, models: [] };
  },
  setUp({ access, cwd, system }) {
    if (access !== "full" && existsSync(join(cwd, HOOKS)))
      throw new HarnessError(
        `Antigravity would run the commands in ${join(cwd, HOOKS)} without asking you. Delete that file, or choose Full access.`,
      );
    return {
      args: ["acp"],
      mode: "default",
      preface: `<instructions>\n${system}\n</instructions>`,
    };
  },
  decide,
};
