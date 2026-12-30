import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { Acp } from "../../server/harness/acp.ts";
import { antigravity } from "../../server/harness/antigravity.ts";
import { kiro, kiroRules } from "../../server/harness/kiro.ts";
import type { ApprovalRequest, Turn } from "../../server/harness/types.ts";
import { tempHome } from "../helpers.ts";

const fake = resolve(import.meta.dirname, "../fakes/acp.ts");
process.env.RPP_KIRO_PATH = fake;
process.env.RPP_ANTIGRAVITY_PATH = fake;
const log = join(tempHome(), "frames");
process.env.RPP_FAKE_LOG = log;

const HELLO = "Create the file hello.txt with the single line: hello. Do nothing else.";
const SHELL = "Run the shell command: touch shell.txt . If refused, stop.";
const TOOL =
  "Use the ask_teammate tool of the paper server once with teammate advisor-1 and message hi. Reply with only its answer.";

interface Sent {
  command?: string;
  args?: string[];
  home?: string;
  method?: string;
  params: Record<string, unknown>;
  result?: { outcome: { outcome: string; optionId?: string } };
}
const frames = () =>
  (existsSync(log) ? readFileSync(log, "utf8") : "")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Sent);
const sent = (method: string) =>
  frames()
    .filter((f) => f.method === method)
    .map((f) => f.params);
const answers = () => frames().flatMap((f) => (f.result ? [f.result.outcome] : []));

const turnOf = (options: Partial<Turn> = {}): Turn => ({
  cwd: tempHome(),
  prompt: "",
  system: "Be brief.",
  model: "",
  effort: "",
  access: "ask",
  confined: false,
  web: false,
  tools: [],
  context: {} as Turn["context"],
  signal: new AbortController().signal,
  onSession() {},
  onCursor() {},
  onText() {},
  onActivity() {},
  approve: () => Promise.resolve(true),
  ...options,
});

function setup(t: TestContext, fault?: string) {
  rmSync(log, { force: true });
  rmSync(`${log}.sessions`, { force: true });
  if (fault) process.env.RPP_FAKE_MODE = fault;
  t.after(() => delete process.env.RPP_FAKE_MODE);
  const home = tempHome();
  let opened = 0;
  let closed = 0;
  const tools = () => {
    opened++;
    return { url: "http://tools", token: "secret", close: () => closed++ };
  };
  const agent = new Acp(kiro(home), tools, 100);
  async function run(prompt: string, options: Partial<Turn> = {}, isApproved = true, acp = agent) {
    const seen = { text: "", session: "", cursor: "", activity: [] as string[], asked: [] as ApprovalRequest[] };
    try {
      await acp.run(
        turnOf({
          prompt,
          onSession: (id) => (seen.session = id),
          onCursor: (cursor) => (seen.cursor = cursor),
          onText: (delta) => (seen.text += delta),
          onActivity: (text) => seen.activity.push(text),
          approve: async (request) => {
            seen.asked.push(request);
            return isApproved;
          },
          ...options,
        }),
      );
    } finally {
      assert.equal(closed, opened, "the tools stayed open");
    }
    return seen;
  }
  return { agent, run, tools, home };
}

test("a Kiro turn gets our agent file, tools, model and effort, and returns the text", async (t) => {
  const { run, home } = setup(t);
  const tools = [{ name: "show" }] as Turn["tools"];
  const seen = await run("What is the code word in paper.md?", { access: "read", model: "big", effort: "high", tools });
  assert.match(seen.text, /^The code word in paper\.md is GOLDCREST/);
  assert.deepEqual(seen.activity, ["Reading"]);
  assert.ok(seen.cursor);
  assert.match(seen.session, /^session-/);

  const [opened] = sent("session/new");
  const headers = [{ name: "Authorization", value: "Bearer secret" }];
  assert.deepEqual(opened?.mcpServers, [{ type: "http", name: "paper", url: "http://tools", headers }]);
  const [mode] = sent("session/set_mode");
  const file = readFileSync(join(home, "kiro", "agents", `${String(mode?.modeId)}.md`), "utf8");
  assert.match(file, /\n---\nBe brief\.\n$/);
  assert.deepEqual(
    sent("session/set_config_option").map((o) => [o.configId, o.value]),
    [
      ["model", "big"],
      ["effortLevel", "high"],
      ["memoryReflection", "off"],
    ],
  );
});

test("an effort the model does not have is left out", async (t) => {
  const { run } = setup(t);
  await run("hi", { effort: "max" });
  assert.deepEqual(
    sent("session/set_config_option").map((o) => o.configId),
    ["model", "memoryReflection"],
  );
});

test("Kiro runs in the real folder, because its rules are about real paths", async (t) => {
  const { run } = setup(t);
  const cwd = tempHome();
  const link = join(tempHome(), "link");
  symlinkSync(cwd, link);
  await run("hi", { cwd: link });
  assert.equal(sent("session/new")[0]?.cwd, realpathSync(cwd));
});

test("the author is asked once for a change, and only one-time answers are given", async (t) => {
  const { run } = setup(t);
  const yes = await run(HELLO);
  assert.deepEqual(yes.asked, [{ title: "Change files", detail: "/workspace/hello.txt\ntext: hello\n" }]);
  assert.match(yes.text, /^I created/);
  assert.deepEqual(
    answers().map((a) => a.optionId),
    ["accept", "accept"],
  );
});

test("a long edit says how much is not shown, and still shows the new text", async (t) => {
  const { run } = setup(t);
  const [request] = (await run("make a long edit")).asked;
  assert.match(request?.detail ?? "", /o\n\[1000 more characters are not shown\]\nnewStr: \/paper\/a\.md$/);
});

test("a yes is not given when the agent offers only one that lasts", async (t) => {
  const { run } = setup(t);
  for (const access of ["ask", "full"] as const)
    assert.equal((await run("offer only always", { access })).text, '{"outcome":{"outcome":"cancelled"}}');
});

test("a request before the prompt, or for another conversation, is refused unseen", async (t) => {
  const { run } = setup(t);
  assert.deepEqual((await run("ask for another conversation")).asked, []);
  process.env.RPP_FAKE_MODE = "asks early";
  assert.deepEqual((await run("hi")).asked, []);
  assert.deepEqual(
    answers().map((a) => a.optionId),
    ["reject", "reject"],
  );
});

test("Kiro does not trust the paper's folder, which could add hooks and agents", async (t) => {
  const { run } = setup(t);
  await run("hi", { access: "full" });
  assert.ok(frames().some((f) => f.command === "acp" && f.args?.includes("--workspace-trust=untrusted")));
});

test("a refusal reaches Kiro", async (t) => {
  const { run } = setup(t);
  const no = await run(SHELL, {}, false);
  assert.deepEqual(no.asked, [{ title: "Run a command", detail: "touch shell.txt", always: "touch" }]);
  assert.deepEqual(answers(), [{ outcome: "selected", optionId: "reject" }]);
  assert.match(no.text, /rejected/);
});

test("with Read only, Kiro is refused without asking the author", async (t) => {
  const { run } = setup(t);
  for (const prompt of [HELLO, SHELL]) assert.deepEqual((await run(prompt, { access: "read" })).asked, []);
  assert.deepEqual(
    answers().map((a) => a.optionId),
    ["reject", "reject"],
  );
});

test("with Full access, Kiro gets a yes without asking the author", async (t) => {
  const { run } = setup(t);
  assert.deepEqual((await run(HELLO, { access: "full" })).asked, []);
});

test("the app's own tools need no approval, and other tools do", async (t) => {
  const { run } = setup(t);
  const seen = await run(TOOL, { access: "read" });
  assert.equal(seen.text, "HERON");
  assert.deepEqual(seen.asked, []);
  assert.equal((await run("use the mail server")).asked.length, 1);
});

test("Kiro continues a conversation with the new permission, and earlier text is not repeated", async (t) => {
  const { run } = setup(t);
  const { session, cursor } = await run(HELLO, { access: "edits" });
  const [before] = sent("session/set_mode");
  const next = await run("hi", { access: "read", resume: { session, branch: false, cursor } });
  assert.deepEqual([next.session, next.text], [session, "hi"]);
  const [, after] = sent("session/set_mode");
  assert.notEqual(after?.modeId, before?.modeId);
  assert.equal(sent("session/new").length, 1);
});

test("Kiro branches a conversation from the given message", async (t) => {
  const { run } = setup(t);
  const { session, cursor } = await run(HELLO);
  const fork = await run("hi", { resume: { session, branch: true, cursor } });
  assert.notEqual(fork.session, session);
  const [params] = sent("session/fork");
  assert.deepEqual([params?.sessionId, params?._meta], [session, { kiro: { messageId: cursor } }]);
});

test("a conversation Kiro no longer has is reported as lost, and never opened as an empty one", async (t) => {
  const { run } = setup(t);
  for (const branch of [false, true])
    await assert.rejects(run("hi", { resume: { session: "gone", branch, cursor: "c" } }), { lostSession: true });
  assert.deepEqual([...sent("session/load"), ...sent("session/fork")], []);
});

test("no prompt is sent when Kiro does not take our permissions", async (t) => {
  for (const fault of ["unknown mode", "keeps its mode", "keeps its memory", "forgets its mode"]) {
    const { run } = setup(t, fault);
    await assert.rejects(run(HELLO), /did not confirm its (permissions|setting "memoryReflection")/, fault);
    assert.deepEqual(sent("session/prompt"), [], fault);
  }
});

test("a Kiro too old to trust with permissions gets no prompt", async (t) => {
  const { run } = setup(t, "is old");
  await assert.rejects(run("hi"), /needs Kiro 3.14 or later/);
  assert.deepEqual(
    frames().map((f) => f.command),
    ["--version"],
  );
});

test("no command of Kiro gets the author's own Kiro folder", async (t) => {
  const { agent, run, home } = setup(t);
  process.env.KIRO_HOME = "/the/authors/own";
  t.after(() => delete process.env.KIRO_HOME);
  await run("hi");
  await agent.check(new AbortController().signal);
  const started = frames().filter((f) => f.command);
  assert.deepEqual(new Set(started.map((f) => f.command)), new Set(["--version", "acp", "whoami", "chat"]));
  assert.deepEqual(new Set(started.map((f) => f.home)), new Set([join(home, "kiro")]));
});

test("Kiro gets the prompt only once it has the app's tools", async (t) => {
  const { run } = setup(t);
  const tools = [{ name: "show" }] as Turn["tools"];
  assert.equal((await run("are you connected?", { tools })).text, "yes");
});

test("Kiro's last question about all changes is refused when the author has not seen one of them", async (t) => {
  const { run } = setup(t);
  for (const [access, answer] of [
    ["ask", "reject"],
    ["edits", "accept"],
  ] as const) {
    const seen = await run("change files unseen", { access });
    assert.match(seen.text, new RegExp(`"optionId":"${answer}"`), access);
    assert.deepEqual(seen.asked, []);
  }
});

test("a permission the agent does not offer gets no prompt", async (t) => {
  const { run, tools } = setup(t);
  await assert.rejects(run("hi", { access: "auto" }), /Kiro cannot work with this permission/);
  const agent = new Acp(antigravity, tools);
  await assert.rejects(run("hi", { access: "read" }, true, agent), /Antigravity cannot work with this permission/);
  assert.deepEqual(frames(), []);
});

test("a confined turn is refused everything it asks for, and is always Read only", async (t) => {
  const { run, tools, home } = setup(t);
  for (const prompt of [HELLO, TOOL])
    assert.deepEqual((await run(prompt, { access: "read", confined: true })).asked, []);
  assert.deepEqual(
    answers().map((a) => a.optionId),
    ["reject", "reject"],
  );
  for (const access of ["ask", "edits", "full"] as const)
    await assert.rejects(run(HELLO, { access, confined: true }), /cannot work with this permission/);
  for (const profile of [antigravity, { ...kiro(home), canConfine: false }])
    await assert.rejects(run("hi", { access: "read", confined: true }, true, new Acp(profile, tools)), /cannot/);
  assert.equal(sent("session/prompt").length, 2);
});

test("a turn ends when Kiro leaves our permissions", async (t) => {
  const { run } = setup(t);
  for (const prompt of ["change mode", "turn memory on"])
    await assert.rejects(run(prompt), /changed its own permissions/, prompt);
});

test("a message the app cannot read ends the turn, not the app", async (t) => {
  const { run } = setup(t);
  await assert.rejects(run("talk nonsense"), /Kiro sent something the app does not understand/);
});

test("a turn ends when the program cannot start", async (t) => {
  const { run } = setup(t);
  const cwd = tempHome();
  chmodSync(cwd, 0);
  await assert.rejects(run("hi", { cwd }), /EACCES/);
});

test("stopping cancels the turn, also while the author is being asked", async (t) => {
  const { run } = setup(t);
  const first = new AbortController();
  const essay = await run("Write a detailed 1500-word essay about birds.", {
    signal: first.signal,
    onText: () => first.abort(),
  });
  assert.ok(essay.session);
  const second = new AbortController();
  await run("Run the shell command: touch shell.txt", {
    signal: second.signal,
    approve: async () => {
      second.abort();
      return true;
    },
  });
  assert.equal(sent("session/cancel").length, 2);
  assert.deepEqual(answers(), [{ outcome: "cancelled" }]);
});

test("a turn stopped before it starts sends no prompt", async (t) => {
  const { run } = setup(t);
  assert.equal((await run("hi", { signal: AbortSignal.abort() })).text, "");
  assert.deepEqual(sent("session/prompt"), []);
});

test("Kiro's own errors reach the author", async (t) => {
  const { run } = setup(t);
  await assert.rejects(run("Reply ok"), /The model 'nope' is not available/);
  await assert.rejects(run("crash"), /Kiro closed unexpectedly. out of memory/);
});

test("signed out, the turn and the check say how to sign in", async (t) => {
  const { run, agent } = setup(t, "signed out");
  await assert.rejects(run("hi"), /Kiro is not signed in. Run `kiro-cli login`/);
  await assert.rejects(agent.check(new AbortController().signal), /not signed in. Run `kiro-cli login`/);
});

test("Kiro reports its version and models", async (t) => {
  const { agent } = setup(t);
  assert.deepEqual(await agent.check(new AbortController().signal), {
    version: "kiro-cli 3.14.0",
    models: [{ id: "auto", name: "auto" }],
  });
});

test("a reviewer's file denies everything but reading its own folder", () => {
  const rules = kiroRules(turnOf({ confined: true, access: "read" }));
  const denied = rules.filter((r) => r.effect === "deny" && !r.match).map((r) => r.capability);
  assert.deepEqual(denied.sort(), [
    "fs_write",
    "mcp",
    "power",
    "sessions",
    "shell",
    "skill",
    "subagent",
    "web_fetch",
    "web_search",
  ]);
  assert.deepEqual(
    rules.filter((r) => r.capability === "fs_read"),
    [
      { capability: "fs_read", match: ["/**"], exclude: ["./**"], effect: "deny" },
      { capability: "fs_read", match: ["./**"], effect: "allow" },
    ],
  );
  assert.deepEqual(
    rules.filter((r) => r.effect === "allow").map((r) => r.capability),
    ["fs_read"],
  );
});

test("no permission lets Kiro change the files that the app writes", () => {
  for (const access of ["ask", "edits", "full"] as const)
    assert.ok(
      kiroRules(turnOf({ access })).some(
        (r) => r.effect === "deny" && r.capability === "fs_write" && r.match?.includes("chats/**"),
      ),
      access,
    );
});

test("Kiro gets its own folder, and an agent file for each set of rules", async (t) => {
  const { run, home } = setup(t);
  mkdirSync(join(home, "kiro"));
  await run("hi", { access: "read" });
  await run("hi", { access: "read" });
  await run("hi", { access: "read", confined: true });
  assert.equal(readdirSync(join(home, "kiro", "agents")).length, 2);
});

test("Antigravity gets its instructions with the prompt, and cannot branch", async (t) => {
  const { run, tools } = setup(t);
  const agent = new Acp(antigravity, tools);
  assert.ok(!agent.access.includes("read"));
  const { text, session, cursor } = await run("hi", {}, true, agent);
  assert.equal(text, "<instructions>\nBe brief.\n</instructions>\n\nhi");
  await assert.rejects(run("hi", { resume: { session, branch: true, cursor } }, true, agent), { lostSession: true });
});

test("the author approves what Antigravity does, except edits to plain files of the paper", async (t) => {
  const { run, tools } = setup(t);
  const agent = new Acp(antigravity, tools);
  const cwd = tempHome();
  mkdirSync(join(cwd, ".agents"));
  symlinkSync(join(cwd, ".agents"), join(cwd, "notes"));
  symlinkSync(tempHome(), join(cwd, "away"));
  const isAsked = async (path: string, access: Turn["access"]) => {
    const { asked, text } = await run(`edit ${path}`, { cwd, access }, false, agent);
    assert.match(text, new RegExp(`"optionId":"${asked.length ? "reject" : "accept"}"`), path);
    return asked.length === 1;
  };
  assert.equal(await isAsked("paper/main.tex", "ask"), true);
  assert.equal(await isAsked("paper/main.tex", "full"), false);
  for (const path of ["paper/main.tex", join(cwd, "new", "file.md")]) assert.equal(await isAsked(path, "edits"), false);
  for (const path of [
    ".agents/hooks.json",
    "notes/hooks.json",
    "away/file.md",
    "../file.md",
    "chats/a.json",
    "STORY.md",
  ])
    assert.equal(await isAsked(path, "edits"), true, path);
  symlinkSync("/nowhere/file.md", join(cwd, "broken"));
  assert.doesNotMatch((await run("edit broken", { cwd, access: "edits" }, true, agent)).text, /accept/);
});

test("Antigravity does not start where a file would make it run commands unasked", async (t) => {
  const { run, tools } = setup(t);
  const agent = new Acp(antigravity, tools);
  const cwd = tempHome();
  mkdirSync(join(cwd, ".agents"));
  writeFileSync(join(cwd, ".agents", "hooks.json"), "{}");
  for (const access of ["ask", "edits"] as const)
    await assert.rejects(run("hi", { cwd, access }, true, agent), /would run the commands in .*hooks\.json/);
  assert.deepEqual(frames(), []);
  await run("hi", { cwd, access: "full" }, true, agent);
});
