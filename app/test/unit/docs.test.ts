import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { Acp } from "../../server/harness/acp.ts";
import { kiro } from "../../server/harness/kiro.ts";
import { createApp } from "../../server/http/app.ts";
import { Store } from "../../server/paper/store.ts";
import { defaultTeam } from "../../server/team/team.ts";
import { toolsFor } from "../../server/team/tools.ts";
import { Fake, goBack, tempHome } from "../helpers.ts";

const root = join(import.meta.dirname, "../../..");
const FEATURES = ".agents/skills/verify/features/README.md";
const DOCS = [
  "README.md",
  "AGENTS.md",
  "docs/architecture.md",
  "docs/adding-an-agent.md",
  ".agents/skills/verify/SKILL.md",
  FEATURES,
];
const read = (path: string) => readFileSync(join(root, path), "utf8");
const filesIn = (folder: string) =>
  readdirSync(join(root, folder), { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => relative(root, join(e.parentPath, e.name)));
const matches = (text: string, pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map((m) => m[1] ?? ""))];
const docs = DOCS.map((path) => ({ path, text: read(path) }));

test("commands, links and file names in the documents exist", () => {
  const { scripts } = JSON.parse(read("app/package.json")) as { scripts: Record<string, string> };
  const source = ["app/server", "app/web/src", "app/test", "shared", "site"].flatMap(filesIn);
  const names = new Set([...source, "app/model.ts", "app/questionnaire.ts", ...DOCS].map((f) => f.split("/").at(-1)));
  for (const { path, text } of docs) {
    for (const script of matches(text, /npm run ([\w:-]+)/g)) assert.ok(scripts[script], `${path}: npm run ${script}`);
    for (const link of matches(text, /\]\(([^)#:]+)\)/g))
      assert.ok(existsSync(join(root, dirname(path), link)), `${path}: link to ${link}`);
    for (const file of matches(text, /(?:^|[\s`])((?:app|shared|site|docs|test|\.agents\/skills)\/[\w./-]*)/gm))
      if (!/node_modules|dist/.test(file))
        assert.ok(existsSync(join(root, file)) || existsSync(join(root, "app", file)), `${path}: ${file}`);
    for (const name of matches(text, /`([\w-]+\.(?:ts|tsx|js))`/g)) assert.ok(names.has(name), `${path}: ${name}`);
  }
});

test("the settings in the docs of the website are the ones the server reads", () => {
  const code = filesIn("app/server").map(read).join("\n");
  const fromSystem = ["PATH", "DISPLAY", "WAYLAND_DISPLAY"];
  const used = [/process\.env\.(\w+)/g, /pathVariable: "(\w+)"/g]
    .flatMap((name) => matches(code, name))
    .filter((name) => !fromSystem.includes(name));
  const table = read("site/docs/index.html").split('id="settings"')[1]!.split("</section>")[0]!;
  assert.deepEqual(
    matches(table, /<code>([A-Z][A-Z\d_]+)<\/code>/g)
      .filter((n) => n !== "PATH")
      .sort(),
    used.sort(),
  );
  for (const { path, text } of docs)
    for (const name of matches(text, /\b(RPP_[A-Z_]+)\b/g)) assert.ok(used.includes(name), `${path}: ${name}`);
});

test("every test in the feature list exists, and every tool is in it", () => {
  const text = read(FEATURES);
  let count = 0;
  for (const [, file = "", list = ""] of text.matchAll(/`([\w.]+\.(?:test|spec)\.ts)` ((?:"[^"]+"(?:, )?)+)/g)) {
    const folder = file.endsWith(".spec.ts") ? "app/test/e2e" : "app/test/unit";
    const titles = matches(read(join(folder, file)), /\btest\(\s*["`]([^"`]+)/g);
    for (const name of matches(list, /"([^"]+)"/g)) {
      count++;
      assert.ok(
        titles.some((t) => t.includes(name)),
        `${file} has no test "${name}"`,
      );
    }
  }
  assert.equal(count, text.match(/(?<=^\|.*)"[^"]+"/gm)?.length);
  for (const role of defaultTeam(["claude"]))
    for (const { name } of toolsFor(role))
      assert.ok(text.includes(`\`${name}\``), `${name} is not in the feature list`);
});

test("every feature has one place in the docs of the website", () => {
  const rows = [...read(FEATURES).matchAll(/^\| (.+?) \| `[\w.]+\.(?:test|spec)\.ts`/gm)].map((m) => m[1] ?? "");
  // The docs do not describe the page that leads to them, or advertise the app for phones.
  const features = rows
    .filter((name) => !/landing page|a clip of each feature|in the docs|fits a phone/.test(name))
    .map((name) => name.replace(/ \(`\w+`\)/g, ""));
  const covered = filesIn("site/docs").flatMap((page) =>
    [...read(page).matchAll(/ data-covers="([^"]+)"/g)].flatMap((m) => (m[1] ?? "").split(" | ")),
  );
  assert.ok(features.length > 50);
  assert.deepEqual(covered.sort(), features.sort());
});

test("every clip has one place in the docs", () => {
  const clips = filesIn("site/media/clips").flatMap((file) => /([\w-]+)-light\.mp4$/.exec(file)?.[1] ?? []);
  const shown = filesIn("site/docs").flatMap((page) => {
    const names = [...read(page).matchAll(/ data-video="\.\.\/media\/clips\/([\w-]+)"/g)].map((m) => m[1] ?? "");
    if (names.length) assert.match(read(page), /src="\.\.\/clips\.js"/, page);
    return names;
  });
  assert.ok(clips.length > 10);
  assert.deepEqual(shown.sort(), clips.sort());
});

test("links between the pages of the website lead somewhere", () => {
  const pages = ["index.html", "questionnaire.html", "site/install.html", ...filesIn("site/docs")];
  for (const page of pages)
    for (const link of matches(read(page), /(?:href|src|srcset)="(?!https?:)([^"]+)"/g)) {
      const [path = "", id] = link.split("#");
      const target = path ? join(dirname(page), path.split("?")[0] ?? "") : page;
      assert.ok(existsSync(join(root, target)), `${page}: ${link}`);
      if (id) assert.ok(read(target).includes(` id="${id}"`), `${page}: ${link}`);
    }
});

test("the server folders import each other as AGENTS.md says", () => {
  for (const file of filesIn("app/server")) {
    const folder = file.split("/")[2]!;
    const imports = matches(read(file), /(?:from|import) "(\.\.?\/[^"]+)"/g);
    if (folder === "paper")
      for (const path of imports) assert.doesNotMatch(path, /^\.\.\/(room|team|http|harness(?!\/process\.ts))\//, file);
    if (folder !== "http" && folder !== "harness")
      for (const path of imports) assert.doesNotMatch(path, /harness\/(claude|codex|acp|kiro|antigravity)/, file);
  }
});

test("the files on disk are the ones in docs/architecture.md", async (t) => {
  process.env.RPP_KIRO_PATH = join(root, "app/test/fakes/acp.ts");
  const home = tempHome();
  const kiroAgent = new Acp(kiro(home), () => assert.fail("no turn runs"));
  const app = createApp({ store: new Store(home), harnesses: [new Fake("claude"), new Fake("codex"), kiroAgent] });
  t.after(() => app.close());
  const { store, room } = app;
  await app.agents.status("kiro");
  const { id } = store.create("Kept", "iclr");
  store.remove(store.create("Deleted", "iclr").id);
  store.writeSettings(
    store.readSettings() ?? { team: defaultTeam(["claude"]), rules: { every: {}, venues: {} }, favourites: [] },
  );
  process.env.RPP_LATEX_PATH = join(root, "app/test/fakes/latexmk.ts");
  writeFileSync(join(store.dir(id), "paper/main.tex"), "\\documentclass{article}\\begin{document}\\end{document}");
  assert.equal((await room.builds.start(id)).status, "done");
  const thread = room.threads.list(id)[0]!.id;
  for (const role of ["moderator", "reviewer-1"]) await room.send(id, thread, role, "hello");
  while (room.chats.busy()) await new Promise((done) => setTimeout(done, 5));
  goBack(room, id, thread, "moderator", store.readChat(id, thread, "moderator").turns[0]!.id, false);

  const table = read("docs/architecture.md").split("## Files on disk")[1]!.split("\n## ")[0]!;
  const inFolder = (folder: string) => readdirSync(join(store.home, folder));
  const chat = join("projects", id, "chats", thread);
  const isRole = (name: string) => /^(moderator|reviewer-1)\.json$/.test(name);
  for (const name of [...inFolder(""), ...inFolder(join("projects", id)), ...inFolder(chat).filter((n) => !isRole(n))])
    assert.ok(new RegExp(`[\`/]${name.replace(".", "\\.")}[\`/]`).test(table), `${name} is not in the table`);
  for (const name of matches(table, /`([a-z-]+)[`/]/g).filter((n) => !["running"].includes(n)))
    assert.ok([...inFolder(""), ...inFolder(join("projects", id))].includes(name), `${name} is not on disk`);
});

test("Claude Code and Codex read the same instructions and skill", () => {
  assert.equal(read("CLAUDE.md").trim(), "@AGENTS.md");
  assert.equal(realpathSync(join(root, ".claude/skills/verify")), realpathSync(join(root, ".agents/skills/verify")));
  assert.match(read(".agents/skills/verify/SKILL.md"), /^---\nname: verify\ndescription: .+\n---\n/);
});
