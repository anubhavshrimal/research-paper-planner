import assert from "node:assert/strict";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { QUESTIONS } from "../../questionnaire.ts";
import { simpleCommand } from "../../server/harness/types.ts";
import { checkPaper } from "../../server/paper/checks.ts";
import { addReference, bibField, bibKeys, merge, searchPapers } from "../../server/paper/literature.ts";
import { checkSettings, defaultTeam } from "../../server/team/team.ts";
import { ConfirmedStore, tempHome } from "../helpers.ts";

test("projects survive a restart, and website exports go in and out unchanged", () => {
  const home = tempHome();
  const store = new ConfirmedStore(home);
  const p = store.importAnswers(
    { paperTitle: "My paper", answers: { q1_1: "A problem", q3_5: "Yes", nonsense: "x", q1_2: 7 } },
    "iclr",
  );
  const again = new ConfirmedStore(home);
  assert.equal(again.get(p.id).title, "My paper");
  assert.deepEqual(Object.keys(again.get(p.id).answers), ["q1_1", "q3_5"]);
  const out = again.exportAnswers(p.id);
  assert.equal(out.answers.q1_1, "A problem");
  assert.equal(Object.keys(out.answers).length, QUESTIONS.length);
  assert.equal(again.importAnswers(out, "iclr").answers.q3_5?.text, "Yes");
  assert.match(readFileSync(join(again.dir(p.id), "STORY.md"), "utf8"), /A problem/);
  assert.throws(() => again.importAnswers({ hello: 1 }, "iclr"), /no questionnaire answers/);
});

test("a save replaces the whole file, so nobody ever reads half of it", async (t) => {
  const store = new ConfirmedStore(tempHome());
  const p = store.create("First", "iclr");
  const thread = store.threads(p.id)[0]!;
  const chat = store.readChat(p.id, thread.id, "moderator");
  const bib = join(store.dir(p.id), "paper", "references.bib");
  store.writeSettings({ team: [], rules: { every: {}, venues: {} }, favourites: [] });
  store.writeChat(p.id, thread.id, chat);
  writeFileSync(bib, "");
  const entry = "@article{x, title={New}, author={A B}, year={2024}}";
  t.mock.method(globalThis, "fetch", async () => new Response(entry));
  const chats = join(store.dir(p.id), "chats", thread.id);
  for (const [path, save] of [
    [join(store.dir(p.id), "project.json"), () => store.save(p, "changed")],
    [join(store.dir(p.id), "STORY.md"), () => store.save({ ...p, title: "Second" })],
    [join(chats, "thread.json"), () => store.writeThread(p.id, { ...thread, title: "Other" })],
    [join(chats, "moderator.json"), () => store.writeChat(p.id, thread.id, { ...chat, news: ["new"] })],
    [join(store.home, "settings.json"), () => store.writeSettings({ ...store.readSettings()!, favourites: ["new"] })],
    [bib, () => addReference(bib, "10.1000/xyz")],
  ] as const) {
    const before = readFileSync(path, "utf8");
    const reader = openSync(path, "r");
    await save();
    assert.equal(readFileSync(reader, "utf8"), before, path);
    closeSync(reader);
    assert.notEqual(readFileSync(path, "utf8"), before, path);
    assert.ok(!readdirSync(dirname(path)).some((name) => name.endsWith(".tmp")));
  }
});

test("a duplicate has the files, answers, rules and decisions, but not the conversations or suggestions", () => {
  const store = new ConfirmedStore(tempHome());
  const p = store.create("One", "acl");
  store.setAnswer(p.id, "q1_1", "Answer", "you");
  p.rules.abstract = "Rule";
  p.decisions.push({ text: "Decided", reason: "", rejected: "", at: "now" });
  writeFileSync(join(store.dir(p.id), "library", "a.txt"), "data");
  const copy = store.duplicate(p.id);
  assert.deepEqual([copy.title, copy.venue], ["One (copy)", "acl"]);
  const { answers, rules, decisions } = p;
  assert.deepEqual(
    { answers: copy.answers, rules: copy.rules, decisions: copy.decisions },
    { answers, rules, decisions },
  );
  assert.equal(readFileSync(join(store.dir(copy.id), "library", "a.txt"), "utf8"), "data");
  assert.notEqual(store.threads(copy.id)[0]!.id, store.threads(p.id)[0]!.id);
  store.setAnswer(copy.id, "q1_1", "Changed", "you");
  assert.equal(p.answers.q1_1?.text, "Answer");
});

test("papers in a format this version does not know are listed apart, and left alone", () => {
  const home = tempHome();
  const good = new ConfirmedStore(home).create("Good", "iclr");
  const write = (id: string, text: string) => {
    mkdirSync(join(home, "projects", id), { recursive: true });
    writeFileSync(join(home, "projects", id, "project.json"), text);
  };
  const old = JSON.stringify({ id: "old", title: "Old", venue: "iclr", updatedAt: "", answers: {}, guidelines: "" });
  write("old", old);
  write("broken", "{");
  write("no-chats", readFileSync(join(home, "projects", good.id, "project.json"), "utf8"));
  const store = new ConfirmedStore(home);
  assert.deepEqual(
    store.list().map((p) => p.id),
    [good.id],
  );
  assert.deepEqual(store.unsupported().sort(), ["broken", "no-chats", "old"]);
  assert.throws(() => store.get("old"), /cannot open this paper/);
  assert.throws(() => store.remove("old"), /cannot open this paper/);
  assert.equal(readFileSync(join(home, "projects", "old", "project.json"), "utf8"), old);
  assert.deepEqual(readdirSync(join(home, "projects", "old")), ["project.json"]);
});

test("deleting moves the project to the trash", () => {
  const store = new ConfirmedStore(tempHome());
  const p = store.create("Gone", "arxiv");
  store.remove(p.id);
  assert.equal(store.list().length, 0);
  assert.ok(existsSync(join(store.home, "trash")));
});

test("only files in the project folders can be read", () => {
  const store = new ConfirmedStore(tempHome());
  const p = store.create("Files", "arxiv");
  writeFileSync(join(store.dir(p.id), "library", "a.txt"), "hi");
  writeFileSync(join(store.home, "secret"), "no");
  symlinkSync(join(store.home, "secret"), join(store.dir(p.id), "library", "link.txt"));
  assert.match(store.filePath(p.id, "library/a.txt"), /a\.txt$/);
  for (const bad of [
    "../../secret",
    "/etc/passwd",
    "project.json",
    "library/link.txt",
    "library",
    "library/../project.json",
  ])
    assert.throws(() => store.filePath(p.id, bad), bad);
  assert.throws(() => store.dir("../x"));
  assert.match(store.uploadPath(p.id, "../../evil.sh"), /library\/evil\.sh$/);
  assert.match(store.uploadPath(p.id, "..\\..\\.bashrc"), /library\/bashrc$/);
  assert.throws(() => store.uploadPath(p.id, "..."));
});

test("paper checks find real problems and ignore comments and definitions", () => {
  const dir = join(tempHome(), "paper");
  assert.equal(checkPaper(dir).length, 1);
  mkdirSync(join(dir, "figures"), { recursive: true });
  writeFileSync(join(dir, "references.bib"), "@article{good, title={A}}\n@article{unused, title={B}}");
  writeFileSync(join(dir, "figures", "ok.pdf"), "");
  writeFileSync(
    join(dir, "main.tex"),
    String.raw`\documentclass{article}
\newcommand{\placeholder}[1]{\textbf{#1}}
\citep[see][p. 3]{good, missing} % \cite{commented}
\includegraphics[width=1in]{figures/ok}\includegraphics{figures/lost.png}
\label{fig:a}\ref{fig:b} \placeholder{12.3}`,
  );
  const text = checkPaper(dir)
    .map((c) => `${c.level}: ${c.text}`)
    .join("\n");
  for (const want of [
    "cite{missing}",
    "unused is never cited",
    "ref{fig:b}",
    "fig:a is never",
    "lost.png is missing",
    "1 placeholder value ",
  ])
    assert.ok(text.includes(want), want);
  for (const not of ["commented", "figures/ok", "cite{good}"]) assert.ok(!text.includes(not), not);
});

test("references come from the official record and are never added twice", async (t) => {
  const bib = join(tempHome(), "references.bib");
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("@article{x_1, title={The {Great} Paper}, author={Müller, Ana and Li, B}, year={2024}}"),
  );
  const first = await addReference(bib, "https://arxiv.org/abs/2401.01234v2");
  assert.equal(first.key, "muller2024great");
  assert.equal((await addReference(bib, "10.1000/xyz")).added, false);
  assert.deepEqual(bibKeys(readFileSync(bib, "utf8")), ["muller2024great"]);
  assert.equal(bibField(first.entry, "title"), "The {Great} Paper");
  await assert.rejects(addReference(bib, "Attention is all you need"), /Give a DOI/);
  t.mock.method(globalThis, "fetch", async () => new Response("<html>not bibtex</html>"));
  await assert.rejects(addReference(bib, "10.1000/abc"), /did not return/);
});

test("search still works when a source fails", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    if (String(url).includes("openalex"))
      return Response.json({
        results: [
          {
            id: "u",
            title: "Same Title",
            publication_year: 2023,
            doi: "https://doi.org/10.1/a",
            abstract_inverted_index: { world: [1], hello: [0] },
          },
        ],
      });
    if (String(url).includes("arxiv"))
      return new Response(
        "<entry><id>http://arxiv.org/abs/2301.00001v1</id><title>Same title</title><published>2023-01-01</published></entry>",
      );
    return new Response("no", { status: 400 });
  });
  const { papers, failed } = await searchPapers("x y", ["openalex", "semanticscholar", "arxiv"], 5);
  assert.equal(papers.length, 1);
  assert.equal(papers[0]?.arxiv, "2301.00001");
  assert.equal(papers[0]?.abstract, "hello world");
  assert.equal(failed.length, 1);
  const since = async (year: number) => (await searchPapers("x y", ["openalex", "arxiv"], 5, year)).papers.length;
  assert.deepEqual([await since(2023), await since(2024)], [1, 0]);
  assert.equal(merge([]).length, 0);
});

test("only plain commands can be allowed for the whole chat", () => {
  assert.equal(simpleCommand("latexmk -pdf main.tex"), "latexmk");
  for (const c of ["bash -c x", "latexmk; rm x", "curl http://x", "a && b", "x > y", "echo $(id)", "sudo ls", ""])
    assert.equal(simpleCommand(c), undefined, c);
});

test("a team must be complete", () => {
  const team = defaultTeam(["claude", "codex"]);
  const none = { rules: { every: {}, venues: {} }, favourites: [] };
  assert.equal(checkSettings({ team, ...none }).team.length, 8);
  assert.ok(defaultTeam(["codex"]).every((r) => r.harness === "codex"));
  assert.throws(() => checkSettings({ team: team.slice(1), ...none }), /moderator/);
  assert.throws(() => checkSettings({ team: team.map((r) => ({ ...r, model: "--flag" })), ...none }), /model/);
  assert.throws(() => checkSettings({ team: [...team, team[1]], ...none }));
  for (const wrong of [null, 7, {}, { ...team[0], harness: "none" }, { ...team[0], id: "../x" }])
    assert.throws(() => checkSettings({ team: [wrong, ...team.slice(1)], ...none }), /not valid/);
  assert.throws(() => checkSettings(null), /not valid/);

  const [first, ...rest] = team;
  const cleaned = checkSettings({
    team: [
      { ...first, name: ` ${"n".repeat(70)}`, model: " opus ", effort: 3, instructions: undefined, more: 1 },
      ...rest,
    ],
    rules: {
      every: { general: "Be brief", nonsense: "x" },
      venues: { iclr: { abstract: " " }, acl: { abstract: "Short" }, constructor: { abstract: "x" } },
    },
    favourites: ["claude:opus", 7],
  });
  assert.deepEqual(cleaned.team[0], { ...first, name: "n".repeat(59), model: "opus" });
  assert.deepEqual(cleaned.rules, { every: { general: "Be brief" }, venues: { acl: { abstract: "Short" } } });
  assert.deepEqual(cleaned.favourites, ["claude:opus"]);
  assert.deepEqual(checkSettings({ team, favourites: [] }).rules, { every: {}, venues: {} });
});
