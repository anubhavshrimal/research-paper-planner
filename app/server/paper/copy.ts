import { copyFileSync, existsSync, readdirSync, realpathSync, statSync, symlinkSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { makeFolder } from "../disk.ts";

const LEFTOVERS = /\.(aux|log|out|fls|fdb_latexmk|synctex\.gz|blg)$/;
export const isLeftover = (path: string) => LEFTOVERS.test(path);

/** Every link in the copy stays inside the copy, so nothing that works on it can reach the author's files. */
export function copyPaper(from: string, to: string, skip: (path: string) => boolean = () => false) {
  const root = realpathSync(from);
  const isInside = (path: string) => path === root || path.startsWith(root + sep);
  const isLeftOut = (path: string) =>
    relative(root, path).split(sep).includes(".git") || isLeftover(path) || skip(path);

  const folders = [root];
  const files: string[] = [];
  const links: { path: string; target: string }[] = [];
  for (const folder of folders) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (isLeftOut(path)) continue;
      if (entry.isDirectory()) folders.push(path);
      else if (entry.isFile()) files.push(path);
      else if (entry.isSymbolicLink() && existsSync(path)) {
        const target = realpathSync(path);
        if (isInside(target) && !isLeftOut(target)) links.push({ path, target });
      }
    }
  }

  const inCopy = (path: string) => join(to, relative(root, path));
  for (const folder of folders) makeFolder(inCopy(folder));
  // Without a .bib file, a .bbl file is the paper's only bibliography.
  const hasBib = files.some((f) => f.endsWith(".bib"));
  for (const file of files) if (!hasBib || !file.endsWith(".bbl")) copyFileSync(file, inCopy(file));
  for (const { path, target } of links)
    symlinkSync(
      relative(dirname(inCopy(path)), inCopy(target)) || ".",
      inCopy(path),
      statSync(target).isDirectory() ? "dir" : "file",
    );
}
