import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { HarnessStatus } from "../../model.ts";
import { writeAtomic } from "../disk.ts";
import type { AcpProfile, PermissionRequest } from "./acp.ts";
import type { Json } from "./jsonrpc.ts";
import { agentEnv, outputOf, versionOf } from "./process.ts";
import type { Turn } from "./types.ts";
import { APP_FILES, HarnessError } from "./types.ts";

const SIGN_IN = "Run `kiro-cli login` in a terminal, then check again.";

interface Rule {
  capability: string;
  match?: string[];
  exclude?: string[];
  effect: "allow" | "deny";
}
const allow = (capability: string, match?: string[]): Rule => ({ capability, match, effect: "allow" });
const deny = (capability: string, match?: string[], exclude?: string[]): Rule => ({
  capability,
  match,
  exclude,
  effect: "deny",
});

/** In Kiro a deny rule wins over every other rule. What no rule covers, Kiro asks about. */
export function kiroRules({ access, web, tools, confined }: Turn): Rule[] {
  const webTools = ["web_fetch", "web_search"];
  return [
    // Other conversations, and anything that could start a second agent with other rules.
    ...["subagent", "sessions", "skill", "power"].map((c) => deny(c)),
    ...(tools.length ? [deny("mcp", ["*"], ["paper/*"]), allow("mcp", ["paper/*"])] : [deny("mcp")]),
    ...webTools.map((c) => (web ? allow(c) : deny(c))),
    ...(confined ? [deny("fs_read", ["/**"], ["./**"])] : []),
    allow("fs_read", ["./**"]),
    ...(access === "read" ? [deny("fs_write"), deny("shell")] : [deny("fs_write", APP_FILES)]),
    ...(access === "edits" ? [allow("fs_write", ["./**"])] : []),
    ...(access === "full" ? [allow("all")] : []),
  ];
}

// Kiro's short name for these, "read", leaves out everything but read_file.
const READ_TOOLS = ["read_file", "list_directory", "file_search", "grep_search"];

function agentFile(turn: Turn) {
  const tools = [
    ...READ_TOOLS,
    ...(turn.access === "read" ? [] : ["write", "shell"]),
    ...(turn.web ? ["web"] : []),
    ...(turn.tools.length ? ["@paper"] : []),
  ];
  const settings = [
    "description: Works on a paper in Research Paper Planner",
    `tools: ${JSON.stringify(tools)}`,
    "includeMcpJson: false",
    "includePowers: false",
    "permissions:",
    "  rules:",
    ...kiroRules(turn).map((rule) => `    - ${JSON.stringify(rule)}`),
  ].join("\n");
  const name = `rpp-${createHash("sha256").update(`${settings}\n${turn.system}`).digest("hex").slice(0, 16)}`;
  return { name, text: `---\nname: ${name}\n${settings}\n---\n${turn.system}\n` };
}

const SETTINGS = JSON.stringify({
  // Otherwise the paper's AGENTS.md and similar files would change what the agent is told.
  "chat.disableInheritingDefaultResources": true,
  "app.disableAutoupdates": true,
  // The author's own choices are in the Kiro folder that the app does not use, so take the private ones.
  "telemetry.enabled": false,
  "codeWhisperer.shareCodeWhispererContentWithAWS": false,
});

function writeIfChanged(path: string, text: string) {
  if (!existsSync(path) || readFileSync(path, "utf8") !== text) writeAtomic(path, text);
}

const kiroMeta = (from: Json) => ((from._meta as Json | undefined)?.kiro ?? {}) as Json;

function decide(request: PermissionRequest, { access }: Turn, approved: ReadonlySet<string>) {
  const { mcpTool, type, files } = kiroMeta(request) as {
    mcpTool?: { identity?: { serverName?: string } };
    type?: string;
    files?: { toolCallId?: string }[];
  };
  if (mcpTool?.identity?.serverName === "paper") return true;
  // After the edits of a turn, Kiro asks once more about all of them together.
  if (type !== "turn_approval" || !files?.length) return undefined;
  // It names only the files, so what the author has not seen is refused.
  return access === "edits" || access === "full" || files.every((f) => approved.has(f.toolCallId ?? ""));
}

/** Kiro gets its own folder here, so it never reads or changes the author's Kiro rules, hooks, memory or agents. */
export function kiro(home: string): AcpProfile {
  const folder = join(home, "kiro");
  const env = { KIRO_HOME: folder };

  async function check(path: string, signal: AbortSignal): Promise<HarnessStatus> {
    const version = await versionOf(path, signal, agentEnv(env));
    if (!version)
      throw new HarnessError("Kiro CLI is installed but does not start. Run `kiro-cli` in a terminal to see why.");
    writeIfChanged(join(folder, "settings", "cli.json"), SETTINGS);
    const ask = (...args: string[]) => outputOf(path, args, { env: agentEnv(env), signal });
    // Signed out, the list of models would open a browser to sign in, so this comes first.
    const account = await ask("whoami", "--format", "json").catch(() => undefined);
    if (!account) throw new HarnessError(`Kiro CLI is installed but not signed in. ${SIGN_IN}`);
    const { models } = JSON.parse(await ask("chat", "--list-models", "--format", "json")) as {
      models: { model_id: string; model_name: string }[];
    };
    return { version, models: models.map((m) => ({ id: m.model_id, name: m.model_name })) };
  }

  return {
    id: "kiro",
    name: "Kiro",
    hint: "Install Kiro CLI from https://kiro.dev/cli, then run `kiro-cli login`.",
    signIn: SIGN_IN,
    // Kiro's own check of routine actions asks about everything, so there is no "auto".
    access: ["read", "ask", "edits", "full"],
    oldest: "3.14",
    canConfine: true,
    defaultModel: "auto",
    program: "kiro-cli",
    pathVariable: "RPP_KIRO_PATH",
    env,
    check,
    setUp(turn) {
      const { name, text } = agentFile(turn);
      writeIfChanged(join(folder, "settings", "cli.json"), SETTINGS);
      // Older files stay, because a saved conversation names the one it started with.
      writeIfChanged(join(folder, "agents", `${name}.md`), text);
      return {
        // An untrusted folder cannot add agents, hooks or MCP servers of its own.
        args: ["acp", "--agent-engine=v3", "--auth-method=cli", "--workspace-trust=untrusted"],
        mode: name,
        // Kiro's memory would carry what one teammate knows to the reviewers.
        options: { memoryReflection: "off" },
      };
    },
    decide,
    areToolsReady(method, params) {
      if (method !== "_kiro/mcp/status") return undefined;
      const servers = params.servers as { name: string; status: string }[];
      return servers.some((s) => s.name === "paper" && s.status === "connected");
    },
    cursorOf(update) {
      const { kind, userMessageId } = kiroMeta(update);
      return kind === "user_message_id_assigned" ? String(userMessageId) : undefined;
    },
    forkAt: (cursor) => ({ _meta: { kiro: { messageId: cursor } } }),
  };
}
