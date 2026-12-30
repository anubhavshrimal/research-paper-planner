import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BUILD_LOG, BUILT_PDF } from "../../model.ts";
import { Builds } from "../../server/paper/builds.ts";
import { commandFor, findEngine, findMain, problemsIn } from "../../server/paper/latex.ts";
import { Store } from "../../server/paper/store.ts";
import { Room } from "../../server/room/room.ts";
import { defaultTeam } from "../../server/team/team.ts";
import { Fake, tempHome, useTool } from "../helpers.ts";

const FAKE = join(import.meta.dirname, "../fakes/latexmk.ts");
process.env.RPP_LATEX_PATH = FAKE;

const MAIN = "\\documentclass{article}\n\\title{Birds}\n\\begin{document}\nText\n\\end{document}\n";
function paper(files: Record<string, string> = { "main.tex": MAIN }, timeLimit?: number) {
  const store = new Store(tempHome());
  const { id } = store.create("Birds", "neurips");
  const events: string[] = [];
  const builds = new Builds(store, (p) => events.push(p), timeLimit);
  const path = (name: string) => join(store.dir(id), name);
  const write = (name: string, text: string) => {
    mkdirSync(join(path("paper"), name, ".."), { recursive: true });
    writeFileSync(join(path("paper"), name), text);
  };
  for (const [name, text] of Object.entries(files)) write(name, text);
  return { store, id, builds, events, path, write };
}
async function until(check: () => boolean) {
  for (let i = 0; i < 500 && !check(); i++) await new Promise((done) => setTimeout(done, 10));
  assert.ok(check());
}

test("a build makes the PDF in its own folder and leaves the paper folder as it was", async () => {
  const { store, id, builds, events, path } = paper();
  const building = builds.start(id);
  assert.equal(builds.state(id).isRunning, true);
  const result = await building;
  assert.deepEqual([result.status, result.pages, result.problems], ["done", 3, []]);
  assert.match(readFileSync(path(BUILT_PDF), "latin1"), /^%PDF/);
  assert.deepEqual(readdirSync(path("paper")), ["main.tex"]);
  assert.deepEqual(readdirSync(join(store.home, "builds")), []);
  assert.deepEqual(events, [id, id]);
  const { isRunning, pdf } = builds.state(id);
  assert.deepEqual([isRunning, pdf?.isOld], [false, false]);
});

test("LaTeX runs with its safety flags, away from the paper and without the app's secrets", async () => {
  process.env.S2_API_KEY = "secret";
  const { store, id, builds, path } = paper();
  await builds.start(id);
  const log = readFileSync(path(BUILD_LOG), "utf8");
  assert.match(log, /arguments \["-norc","-pdf","-no-shell-escape",.*"main.tex"\]/);
  assert.ok(log.includes(`folder ${join(store.home, "builds")}`));
  assert.doesNotMatch(log, /S2_API_KEY|RPP_/);
});

test("a failed build names the file and line, and the old PDF stays until the paper builds again", async () => {
  const { id, builds, path, write } = paper();
  await builds.start(id);
  const before = readFileSync(path(BUILT_PDF), "latin1");
  write("sections/intro.tex", "Fine.\nSome text \\badmacro here\n");
  assert.equal(builds.state(id).pdf?.isOld, true);
  const result = await builds.start(id);
  assert.equal(result.status, "failed");
  assert.deepEqual(result.problems, [
    { text: "Undefined control sequence: \\badmacro", file: "paper/sections/intro.tex", line: 2 },
  ]);
  assert.equal(readFileSync(path(BUILT_PDF), "latin1"), before);
  assert.equal(builds.state(id).pdf?.status, "done");
  rmSync(join(path("paper"), "sections/intro.tex"));
  assert.equal(builds.state(id).pdf?.isOld, false);
});

test("a paper has one build at a time, and an agent's build waits its turn", async () => {
  const { id, builds } = paper();
  const first = builds.start(id);
  assert.throws(() => builds.start(id), /already being built/);
  const second = builds.startNext(id);
  assert.equal((await first).status, "done");
  const result = await second;
  assert.equal(result.status, "done");
  assert.notEqual(result.at, (await first).at);
});

test("stopping a build ends every process it started", async () => {
  const { store, id, builds } = paper({ "main.tex": `${MAIN}\\slow` });
  const building = builds.start(id);
  const work = join(store.home, "builds");
  await until(() => existsSync(work) && readdirSync(work).some((folder) => existsSync(join(work, folder, "started"))));
  builds.stop(id);
  assert.equal((await building).status, "stopped");
  const pids = /processes (\d+) (\d+)/.exec(readFileSync(join(store.dir(id), BUILD_LOG), "utf8"));
  assert.ok(pids);
  for (const pid of [Number(pids[1]), Number(pids[2])]) {
    await until(() => {
      try {
        process.kill(pid, 0);
        return false;
      } catch {
        return true;
      }
    });
  }
  assert.deepEqual(readdirSync(join(store.home, "builds")), []);
});

test("a build that takes too long is stopped and says so", async () => {
  const { id, builds } = paper({ "main.tex": `${MAIN}\\slow` }, 1);
  const result = await builds.start(id);
  assert.equal(result.status, "failed");
  assert.match(result.problems[0]?.text ?? "", /limit of 1 seconds/);
});

test("the main file is main.tex, or the only one that can be", () => {
  const dir = (files: Record<string, string>) => join(paper(files).path("paper"));
  assert.equal(findMain(dir({ "main.tex": MAIN, "other.tex": MAIN })).path, "main.tex");
  assert.equal(findMain(dir({ "acl_latex.tex": MAIN, "sec/intro.tex": "Text" })).path, "acl_latex.tex");
  assert.equal(findMain(dir({ "latex/paper.tex": MAIN })).path, "latex/paper.tex");
  assert.equal(findMain(dir({ "..\\..\\up/paper.tex": MAIN })).path, "..\\..\\up/paper.tex");
  assert.equal(
    findMain(dir({ "p.tex": MAIN, "a.tex": "\\documentclass[tikz]{standalone}", "b.tex": "% \\documentclass{x}" }))
      .path,
    "p.tex",
  );
  assert.equal(findMain(dir({ "main.tex": `% !TEX program = xelatex\n${MAIN}` })).mode, "-pdfxe");
  assert.throws(() => findMain(dir({ "a.tex": MAIN, "b.tex": MAIN })), /a\.tex, b\.tex/);
  assert.throws(() => findMain(dir({})), /no LaTeX file/);
  assert.throws(() => findMain(dir({ "main.tex": `% !TEX program = lualatex\n${MAIN}` })), /LuaLaTeX/);
  for (const name of ["-pdf.tex", 'a";touch x;".tex', "$(touch x).tex", "`x`.tex"])
    assert.throws(() => findMain(dir({ [name]: MAIN })), /Give .* a name/);
});

test("a problem with the main file is shown like any other", async () => {
  const { id, builds } = paper({});
  assert.match((await builds.start(id)).problems[0]?.text ?? "", /no LaTeX file/);
  assert.equal(builds.state(id).last?.status, "failed");
});

test("the app looks for latexmk, then Tectonic, then a Docker image that is already here", async () => {
  const bin = tempHome();
  const program = (name: string, code: number) => {
    writeFileSync(join(bin, name), `#!/bin/sh\necho "$@" >> ${join(bin, "calls")}\nexit ${code}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  const { PATH } = process.env;
  delete process.env.RPP_LATEX_PATH;
  process.env.PATH = bin;
  try {
    assert.equal(await findEngine(), undefined);
    program("docker", 1);
    assert.equal(await findEngine(), undefined);
    program("docker", 0);
    assert.equal((await findEngine())?.id, "docker");
    assert.doesNotMatch(readFileSync(join(bin, "calls"), "utf8"), /pull|run/);
    program("tectonic", 0);
    assert.equal((await findEngine())?.id, "tectonic");
    program("latexmk", 0);
    assert.equal((await findEngine())?.id, "latexmk");
    process.env.RPP_LATEX_PATH = join(bin, "tectonic");
    assert.equal((await findEngine())?.id, "tectonic");
    process.env.RPP_LATEX_PATH = join(bin, "missing");
    assert.equal(await findEngine(), undefined);
  } finally {
    process.env.PATH = PATH;
    process.env.RPP_LATEX_PATH = FAKE;
  }
});

test("without LaTeX a build says so and is not remembered as a failure", async () => {
  const { id, builds } = paper();
  process.env.RPP_LATEX_PATH = "/missing";
  try {
    const result = await builds.start(id);
    assert.match(result.problems[0]?.text ?? "", /No LaTeX was found/);
    assert.deepEqual(builds.state(id), { isRunning: false });
  } finally {
    process.env.RPP_LATEX_PATH = FAKE;
  }
});

test("each engine runs without the network, or asks first", () => {
  const job = {
    folder: "/tmp/x",
    main: { path: "sub/main.tex", mode: "-pdf" as const },
    container: "rpp-build-1",
    seconds: 180,
    canDownload: false,
  };
  const docker = commandFor({ id: "docker", path: "/docker" }, job).args.join(" ");
  for (const part of [
    "--network none",
    "--pull never",
    "--read-only",
    "--cap-drop ALL",
    "--mount type=bind,source=/tmp/x,target=/w ",
    "--workdir /w/sub",
    "-norc -pdf -no-shell-escape",
  ])
    assert.ok(docker.includes(part), part);
  assert.equal(docker.match(/--mount|--volume|-v /g)?.length, 1);
  const tectonic = commandFor({ id: "tectonic", path: "/tectonic" }, job).args;
  assert.ok(tectonic.includes("--untrusted") && tectonic.includes("--only-cached"));
  assert.ok(!commandFor({ id: "tectonic", path: "/t" }, { ...job, canDownload: true }).args.includes("--only-cached"));
});

test("problems come from the logs of LaTeX, BibTeX, Biber and Tectonic", () => {
  const log = [
    "./main.tex:5: LaTeX Error: File `neurips_2026.sty' not found.",
    "./main.tex:6: Emergency stop.",
    "./main.tex:6:  ==> Fatal error occurred, no output PDF file produced!",
    "/w/sec/a b.tex:3: Missing $ inserted.",
    "/w/sec/a b.tex:3: Missing $ inserted.",
    "/usr/share/texmf/minted.sty:9: Package minted Error: You must invoke LaTeX with the -shell-escape flag.",
    "Repeated entry---line 12 of file references.bib",
    "I couldn't open database file missing.bib",
    "ERROR - Cannot find 'x.bib'!",
    'ERROR - BibTeX subsystem: references.bib, line 4, syntax error: found "year"',
    "error: main.tex:7: Undefined control sequence",
    "warning: main.tex:8: Overfull \\hbox (3pt too wide)",
    "LaTeX Warning: Citation `x' on page 1 undefined on input line 12.",
  ].join("\n");
  const problems = problemsIn(log, "/w", "/w", (path) => ["main.tex", "sec/a b.tex", "references.bib"].includes(path));
  assert.deepEqual(problems, [
    { text: "LaTeX Error: File `neurips_2026.sty' not found.", file: "paper/main.tex", line: 5 },
    { text: "Missing $ inserted.", file: "paper/sec/a b.tex", line: 3 },
    {
      text: "minted.sty:9: Package minted Error: You must invoke LaTeX with the -shell-escape flag. The app always keeps shell escape off, so this package cannot run.",
    },
    { text: "Repeated entry", file: "paper/references.bib", line: 12 },
    { text: "I couldn't open database file missing.bib" },
    { text: "Cannot find 'x.bib'!" },
    { text: 'syntax error: found "year"', file: "paper/references.bib", line: 4 },
    { text: "Undefined control sequence", file: "paper/main.tex", line: 7 },
  ]);
});

test("a build that stops without an error still says something", () => {
  const texts = (log: string) => problemsIn(log, "/w", "/w", () => true).map((p) => p.text);
  assert.match(texts("No pages of output.")[0] ?? "", /no text yet/);
  assert.match(texts("Latexmk: Errors, so I did not complete making targets")[0] ?? "", /build log/);
});

test("a PDF is not replaced when its result cannot be saved", async () => {
  const { id, builds, path, write } = paper();
  await builds.start(id);
  const before = readFileSync(path(BUILT_PDF), "latin1");
  mkdirSync(path("build/result.new.json"));
  write("main.tex", MAIN.replace("Birds", "Bats"));
  await assert.rejects(builds.start(id));
  assert.equal(readFileSync(path(BUILT_PDF), "latin1"), before);
  assert.equal(builds.state(id).pdf?.isOld, true);
});

test("a queued build uses the engine the author agreed to", async () => {
  const { id, builds, path } = paper();
  const engine = { id: "docker" as const, path: "/missing/docker" };
  const first = builds.start(id);
  const second = builds.startNext(id, { engine });
  await first;
  assert.equal((await second).engine, "docker");
  assert.doesNotMatch(readFileSync(path(BUILD_LOG), "utf8"), /arguments/);
});

test("a build folder that links elsewhere gets nothing", async () => {
  const { id, builds, path } = paper();
  const elsewhere = tempHome();
  rmSync(path("build"), { recursive: true });
  symlinkSync(elsewhere, path("build"));
  await assert.rejects(builds.start(id), /because it is a link/);
  assert.deepEqual(readdirSync(elsewhere), []);
});

function room() {
  const store = new Store(tempHome());
  const { id } = store.create("Birds", "neurips");
  writeFileSync(join(store.dir(id), "paper/main.tex"), MAIN);
  const claude = new Fake("claude");
  const settings = { team: defaultTeam(["claude"]), rules: { every: {}, venues: {} }, favourites: [] };
  const made = new Room(store, [claude], () => settings);
  return { store, id, claude, room: made, threadId: made.threads.list(id)[0]?.id ?? "" };
}

test("the writer builds with the app, and the author allows a build outside Docker", async () => {
  const { store, id, claude, room: r, threadId } = room();
  claude.script = (turn) => useTool(turn, "build_pdf", {});
  const refused = r.send(id, threadId, "writer", "build");
  await until(() => r.approvals.of(id).length === 1);
  assert.match(r.approvals.of(id)[0]?.detail ?? "", /can read any file/);
  r.approvals.answer(id, r.approvals.of(id)[0]?.id ?? "", false, false);
  assert.match(await refused, /did not allow/);
  assert.equal(existsSync(join(store.dir(id), BUILT_PDF)), false);

  const allowed = r.send(id, threadId, "writer", "build");
  await until(() => r.approvals.of(id).length === 1);
  r.approvals.answer(id, r.approvals.of(id)[0]?.id ?? "", true, true);
  assert.match(await allowed, /Built \[the PDF\]\(build\/paper\.pdf\) with latexmk\. It has 3 pages\./);

  writeFileSync(join(store.dir(id), "paper/main.tex"), `${MAIN}\\badmacro`);
  assert.match(await r.send(id, threadId, "writer", "again"), /- paper\/main\.tex:6: Undefined control sequence/);
});

test("stopping the writer stops its build", async () => {
  const { store, id, claude, room: r, threadId } = room();
  writeFileSync(join(store.dir(id), "paper/main.tex"), `${MAIN}\\slow`);
  r.threads.update(id, threadId, { models: { writer: { harness: "claude", model: "", effort: "", access: "full" } } });
  claude.script = (turn) => useTool(turn, "build_pdf", {});
  const turn = r.send(id, threadId, "writer", "build");
  await until(() => r.builds.isRunning(id));
  r.stop(id, threadId, "writer");
  await assert.rejects(turn, /Stopped/);
  await until(() => !r.builds.isRunning(id));
  assert.equal(r.builds.state(id).last?.status, "stopped");
});
