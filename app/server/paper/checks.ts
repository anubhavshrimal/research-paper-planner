import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import type { Check } from "../../model.ts";
import { bibKeys } from "./literature.ts";

export function texFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(".tex"))
    .map((e) => join(e.parentPath, e.name))
    .sort();
}

const keysIn = (tex: string, command: string) =>
  new Set(
    [...tex.matchAll(new RegExp(`\\\\(?:${command})\\*?(?:\\[[^\\]]*\\])*\\{([^}]+)\\}`, "g"))]
      .flatMap((m) => (m[1] ?? "").split(",").map((k) => k.trim()))
      .filter(Boolean),
  );

export function checkPaper(paperDir: string): Check[] {
  const files = texFiles(paperDir);
  if (!files.length) return [{ level: "problem", text: "There is no paper yet. Draft it first." }];
  const out: Check[] = [];
  const problem = (text: string) => out.push({ level: "problem", text });
  const warn = (text: string) => out.push({ level: "warning", text });
  const texts = files.map((f) => ({
    name: relative(paperDir, f),
    tex: readFileSync(f, "utf8").replace(/(?<!\\)%.*$/gm, ""),
  }));
  const all = texts.map((t) => t.tex).join("\n");

  const cited = keysIn(all, "[Cc]ite[a-zA-Z]*|nocite");
  cited.delete("*");
  const known = new Set(
    readdirSync(paperDir)
      .filter((f) => f.endsWith(".bib"))
      .flatMap((f) => bibKeys(readFileSync(join(paperDir, f), "utf8"))),
  );
  for (const key of cited) if (!known.has(key)) problem(`\\cite{${key}} is not in the bibliography.`);
  for (const key of known) if (!cited.has(key)) warn(`Reference ${key} is never cited.`);

  const labels = keysIn(all, "label");
  const refs = keysIn(all, "ref|eqref|autoref|[cC]ref|pageref");
  for (const ref of refs) if (!labels.has(ref)) problem(`\\ref{${ref}} points to nothing.`);
  for (const label of labels)
    if (/^(fig|tab)/i.test(label) && !refs.has(label)) warn(`${label} is never mentioned in the text.`);

  for (const image of keysIn(all, "includegraphics")) {
    const tries = extname(image) ? [image] : [".pdf", ".png", ".jpg", ".jpeg"].map((e) => image + e);
    if (!["", "figures/"].some((d) => tries.some((t) => existsSync(join(paperDir, d, t)))))
      problem(`The figure file ${image} is missing.`);
  }
  for (const { name, tex } of texts) {
    const uses =
      tex.replace(/\\(?:provide|new|renew)command\*?\s*\{?\\placeholder\}?.*/g, "").match(/\\placeholder\s*\{/g)
        ?.length ?? 0;
    if (uses) problem(`${name} has ${uses} placeholder ${uses === 1 ? "value" : "values"} without a source.`);
    if (/\b(TODO|FIXME|XXX)\b/.test(tex)) warn(`${name} still has a TODO.`);
  }
  if (!/\\documentclass/.test(all)) problem("No main file with \\documentclass was found.");
  return out;
}
