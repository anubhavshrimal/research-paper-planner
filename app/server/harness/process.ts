import type { ChildProcess } from "node:child_process";
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const windows = process.platform === "win32";

export function findProgram(name: string, override?: string) {
  if (override) return existsSync(override) ? override : undefined;
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    for (const ext of windows ? [".exe", ".cmd"] : [""]) {
      const path = join(dir, name + ext);
      if (dir && existsSync(path)) return path;
    }
  }
  return undefined;
}

export async function outputOf(
  path: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; signal: AbortSignal },
) {
  const { stdout } = await run(path, args, { ...options, killSignal: "SIGKILL" });
  return stdout.trim();
}

export async function versionOf(path: string, signal: AbortSignal, env = agentEnv()) {
  try {
    return (await outputOf(path, ["--version"], { signal, env })).split("\n")[0] ?? "";
  } catch {
    return "";
  }
}

// A Claude Code session that starts this app sets these. A Claude we start must not join that session.
const HOST_SESSION = [
  "CLAUDECODE",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_HOST_SESSION_ID",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_EXECPATH",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_EFFORT",
  "CLAUDE_PID",
  "CLAUDE_AGENT_SDK_VERSION",
];

export function agentEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env))
    if (value !== undefined && !HOST_SESSION.includes(key)) env[key] = value;
  return { ...env, ...extra };
}

// Adapted from T3 Code (MIT, Copyright (c) 2026 T3 Tools Inc.).
// Agents keep working after their pipes close, so a watcher stops their process group when the app ends for any reason.
const WATCH = `{ trap '' TERM; read -r _ <&3; kill -TERM 0; sleep 3; kill -KILL 0; } </dev/null >/dev/null 2>&1 &
exec "$@" 3<&-`;

export function spawnAgent(
  command: string,
  args: string[],
  options: { cwd?: string; env: NodeJS.ProcessEnv; signal?: AbortSignal; onStderr?: (text: string) => void },
): ChildProcess {
  const { cwd, env, signal } = options;
  const child = windows
    ? spawn(command, args, { cwd, env, signal, windowsHide: true })
    : spawn("/bin/sh", ["-c", WATCH, "agent", command, ...args], {
        cwd,
        env,
        signal,
        detached: true,
        stdio: ["pipe", "pipe", "pipe", "pipe"],
      });
  child.stderr?.setEncoding("utf8").on("data", (text: string) => options.onStderr?.(text));
  child.stdin?.on("error", () => {});
  child.once("exit", () => stopGroup(child));
  return child;
}

export function stopGroup(child: ChildProcess) {
  if (!child.pid) return;
  try {
    if (windows) child.kill();
    else process.kill(-child.pid, "SIGKILL");
  } catch {}
}

export function exited(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const force = setTimeout(() => stopGroup(child), 5000);
    child.once("exit", () => {
      clearTimeout(force);
      resolve();
    });
  });
}
