// Builds real papers with the LaTeX image in Docker. It never downloads the image.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { BUILD_LOG, BUILT_PDF } from "../../model.ts";
import { Builds } from "../../server/paper/builds.ts";
import { findEngine } from "../../server/paper/latex.ts";
import { Store } from "../../server/paper/store.ts";
import { tempHome } from "../helpers.ts";

const engine = await findEngine();
console.log(`Engine: ${engine?.id ?? "none"}`);
assert.equal(engine?.id, "docker", "This test needs Docker with texlive/texlive, and no other LaTeX.");

const store = new Store(tempHome());
const builds = new Builds(store, () => {});
const containers = () =>
  execFileSync("docker", ["ps", "-q", "--filter", "name=rpp-build-"], { encoding: "utf8" }).trim();

function paper(tex: string, files: Record<string, string> = {}) {
  const { id } = store.create("Live", "acl");
  const folder = join(store.dir(id), "paper");
  for (const [name, text] of Object.entries({ "main.tex": tex, ...files })) writeFileSync(join(folder, name), text);
  const read = (name: string) => readFileSync(join(store.dir(id), name), "utf8");
  return { id, folder, log: () => read(BUILD_LOG) };
}
const article = (body: string, before = "") =>
  `\\documentclass{article}\n${before}\\begin{document}\n${body}\n\\end{document}\n`;

async function pageText(path: string) {
  const loading = getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 });
  try {
    const document = await loading.promise;
    const pages: string[] = [];
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i);
      const { items } = await page.getTextContent();
      pages.push(
        items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ")
          .replace(/\s+/g, " ")
          .trim(),
      );
    }
    return pages;
  } finally {
    await loading.destroy();
  }
}

const checks: Record<string, () => Promise<void>> = {
  "the example paper builds": async () => {
    const { id } = store.addExample();
    const output = join(store.dir(id), BUILT_PDF);
    const bundled = await pageText(output);
    const result = await builds.start(id);
    assert.deepEqual([result.status, result.pages], ["done", 2]);
    assert.deepEqual(await pageText(output), bundled);
  },
  "biblatex with biber builds": async () => {
    const bib = "\\usepackage{biblatex}\n\\addbibresource{r.bib}\n";
    const { id } = paper(article("\\cite{a}\\printbibliography", bib), {
      "r.bib": "@article{a, author={A. Bird}, title={Calls}, year={2020}, journal={J}}",
    });
    assert.equal((await builds.start(id)).status, "done");
  },
  "biber's errors name the file and line": async () => {
    const bib = "\\usepackage{biblatex}\n\\addbibresource{r.bib}\n";
    const { id } = paper(article("\\cite{a}\\printbibliography", bib), {
      "r.bib": "@article{a,\n  title={Calls}\n  year={2020},\n}\n",
    });
    const { file, line } = (await builds.start(id)).problems[0] ?? {};
    assert.deepEqual([file, line], ["paper/r.bib", 3]);
  },
  "XeLaTeX builds": async () => {
    const { id } = paper(`% !TEX program = xelatex\n${article("Vögel", "\\usepackage{fontspec}\n")}`);
    assert.deepEqual((await builds.start(id)).problems, []);
  },
  "errors name the file and line": async () => {
    const { id } = paper(article("\\input{intro}\n\\cite{a}\\bibliographystyle{plain}\\bibliography{none}"), {
      "intro.tex": "Fine.\nBad \\nosuchmacro here.\n",
    });
    const { status, problems } = await builds.start(id);
    assert.equal(status, "failed");
    assert.deepEqual(problems[0], {
      text: "Undefined control sequence: \\nosuchmacro",
      file: "paper/intro.tex",
      line: 2,
    });
  },
  "a broken bibliography is named": async () => {
    const { id } = paper(article("\\cite{a}\\bibliographystyle{plain}\\bibliography{r}"), {
      "r.bib": "@article{a, title={One}, author={A}, year=2020}\n@article{a, title={Two}}\n",
    });
    const { problems } = await builds.start(id);
    assert.deepEqual(problems[0], { text: "Repeated entry", file: "paper/r.bib", line: 2 });
  },
  "a paper cannot run commands or read this computer": async () => {
    const secret = join(store.home, "secret.txt");
    writeFileSync(secret, "do-not-print");
    const { id, log } = paper(
      article(
        `Text \\immediate\\write18{touch ran}\\IfFileExists{ran}{\\typeout{IT RAN}}{\\typeout{NOTHING RAN}}\\IfFileExists{${secret}}{\\typeout{SAW IT}}{\\typeout{NOT THERE}}`,
      ),
      { ".latexmkrc": "system('touch ran-by-rc'); print 'RC RAN';", latexmkrc: "print 'RC RAN';" },
    );
    assert.equal((await builds.start(id)).status, "done");
    assert.match(log(), /NOT THERE/);
    assert.doesNotMatch(log(), /RC RAN|SAW IT/);
    assert.match(log(), /NOTHING RAN/);
  },
};

let failed = 0;
await Promise.all(
  Object.entries(checks).map(async ([name, check]) => {
    const from = Date.now();
    const seconds = () => ((Date.now() - from) / 1000).toFixed(0);
    await check().then(
      () => console.log(`PASS ${name} (${seconds()} s)`),
      (error: Error) => {
        failed++;
        console.log(`FAIL ${name}: ${error.message}`);
      },
    );
  }),
);

const { id } = paper(article("\\loop\\iftrue\\repeat"));
const building = builds.start(id);
for (let i = 0; i < 100 && !containers(); i++) await new Promise((done) => setTimeout(done, 100));
assert.ok(containers(), "the container started");
builds.stop(id);
assert.equal((await building).status, "stopped");
assert.equal(containers(), "", "the container is gone");
console.log("PASS stopping a build stops its container");
process.exit(failed ? 1 : 0);
