import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { copyPaper } from "../../server/paper/copy.ts";
import { Store } from "../../server/paper/store.ts";
import { Room } from "../../server/room/room.ts";
import { defaultTeam } from "../../server/team/team.ts";
import { Fake, tempHome } from "../helpers.ts";

function folderWith(files: Record<string, string>) {
  const root = tempHome();
  const paper = join(root, "paper");
  mkdirSync(paper);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(paper, name, ".."), { recursive: true });
    writeFileSync(join(paper, name), text);
  }
  return { root, paper, copy: join(root, "copy") };
}
const names = (folder: string) => (readdirSync(folder, { recursive: true }) as string[]).sort();

test("a paper is copied without Git and what a build left behind", () => {
  const { paper, copy } = folderWith({
    "main.tex": "",
    "main.pdf": "",
    "main.aux": "",
    "main.log": "",
    "main.bbl": "",
    "main.blg": "",
    "main.synctex.gz": "",
    "references.bib": "",
    "sections/intro.tex": "text",
    ".git/config": "",
  });
  copyPaper(paper, copy);
  assert.deepEqual(names(copy), ["main.pdf", "main.tex", "references.bib", "sections", "sections/intro.tex"]);
  assert.equal(readFileSync(join(copy, "sections/intro.tex"), "utf8"), "text");
});

test("a bibliography that only exists in its built form is kept", () => {
  const { paper, copy } = folderWith({ "main.tex": "", "main.bbl": "" });
  copyPaper(paper, copy);
  assert.deepEqual(names(copy), ["main.bbl", "main.tex"]);
});

test("links that leave the paper are left out, and the others point into the copy", () => {
  const { root, paper, copy } = folderWith({ "main.tex": "", "figures/new.txt": "new" });
  writeFileSync(join(root, "secret.txt"), "secret");
  symlinkSync("../secret.txt", join(paper, "outside.txt"));
  symlinkSync(root, join(paper, "everything"));
  symlinkSync("nowhere", join(paper, "broken"));
  symlinkSync("outside.txt", join(paper, "through.txt"));
  symlinkSync(join(paper, "figures/new.txt"), join(paper, "figures/latest.txt"));
  symlinkSync("figures", join(paper, "pictures"));
  symlinkSync("..", join(paper, "figures/up"));
  copyPaper(paper, copy);
  assert.deepEqual(readdirSync(copy).sort(), ["figures", "main.tex", "pictures"]);
  assert.equal(readFileSync(join(copy, "pictures/latest.txt"), "utf8"), "new");
  for (const link of ["pictures", "figures/latest.txt", "figures/up"])
    assert.ok(`${realpathSync(join(copy, link))}/`.startsWith(`${realpathSync(copy)}/`), link);
});

test("a paper folder that is itself a link is copied, not linked", () => {
  const { root, paper, copy } = folderWith({ "main.tex": "text" });
  symlinkSync(paper, join(root, "linked"));
  copyPaper(join(root, "linked"), copy);
  assert.equal(realpathSync(join(copy, "main.tex")), join(realpathSync(root), "copy", "main.tex"));
});

test("a reviewer gets no built PDF, outline or way out, but does get other PDFs", async () => {
  const store = new Store(tempHome());
  const claude = new Fake("claude");
  const settings = { team: defaultTeam(["claude"]), rules: { every: {}, venues: {} }, favourites: [] };
  const room = new Room(store, [claude], () => settings);
  const p = store.create("T", "iclr");
  const paper = join(store.dir(p.id), "paper");
  for (const name of ["main.tex", "main.pdf", "outline.md", "supplied.pdf"]) writeFileSync(join(paper, name), "x");
  symlinkSync("../STORY.md", join(paper, "story.md"));
  await room.send(p.id, room.threads.list(p.id)[0]!.id, "reviewer-1", "Review it", { fresh: true });
  assert.deepEqual(names(join(claude.turns[0]!.cwd, "paper")), ["main.tex", "supplied.pdf"]);
});
