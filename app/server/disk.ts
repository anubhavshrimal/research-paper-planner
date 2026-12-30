import { randomBytes } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const now = () => new Date().toISOString();
export const newId = () => randomBytes(6).toString("hex");
export const makeFolder = (path: string) => mkdirSync(path, { recursive: true, mode: 0o700 });

export const slug = (text: string, fallback: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || fallback;

export function writeAtomic(path: string, text: string) {
  makeFolder(dirname(path));
  const temporary = `${path}.${process.pid}.${newId()}.tmp`;
  writeFileSync(temporary, text, { mode: 0o600 });
  renameSync(temporary, path);
}
