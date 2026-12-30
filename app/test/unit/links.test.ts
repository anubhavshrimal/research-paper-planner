import assert from "node:assert/strict";
import { test } from "node:test";
import { findFile, kindOf, rowsOf } from "../../web/src/files/links.ts";

test("mentions of project files become links, and nothing else does", () => {
  const paths = [
    "paper/main.tex",
    "paper/sections/method.tex",
    "library/results.csv",
    "notes/method.md",
    "library/a b.png",
    "notes/x/readme.md",
    "library/readme.md",
  ];
  assert.deepEqual(findFile("paper/main.tex:12", paths), { path: "paper/main.tex", line: 12 });
  assert.deepEqual(findFile("paper/main.tex#L3-L9", paths), { path: "paper/main.tex", line: 3 });
  assert.deepEqual(findFile("results.csv", paths), { path: "library/results.csv" });
  assert.deepEqual(findFile("/home/me/.research-paper-planner/projects/my-paper-1a/notes/method.md", paths), {
    path: "notes/method.md",
  });
  assert.deepEqual(findFile("library/a%20b.png", paths), { path: "library/a b.png" });
  assert.deepEqual(findFile("../library/results.csv", paths, "notes"), { path: "library/results.csv" });
  for (const no of ["readme.md", "main", "method", "../../etc/passwd", "/etc/results.csv", "", "0.18"])
    assert.equal(findFile(no, paths), undefined, no);
});

test("tables with quotes, and file kinds", () => {
  assert.deepEqual(rowsOf('a,"b, ""c""\nd"\r\n1,2\n', ","), [
    ["a", 'b, "c"\nd'],
    ["1", "2"],
  ]);
  assert.deepEqual(["a.PNG", "b.htm", "c.tex", "d.xlsx", "e.tsv"].map(kindOf), [
    "image",
    "page",
    "text",
    "other",
    "table",
  ]);
});
