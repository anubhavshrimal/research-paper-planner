// Runs every check at once. A part that fails prints its whole output, and the others print one line.
import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const PARTS = [
  { script: "lint", summary: /Checked .*/ },
  { script: "typecheck" },
  { script: "test", summary: /pass \d+/ },
  { script: "test:ui", summary: /\d+ passed.*/ },
];

const cache = join(import.meta.dirname, "../node_modules/.cache");
const temporary = mkdtempSync(join(tmpdir(), "rpp-check-"));
const children: ChildProcess[] = [];
const seconds = (from: number) => `${((Date.now() - from) / 1000).toFixed(1)} s`;

function run({ script, summary }: (typeof PARTS)[number]) {
  const from = Date.now();
  let output = "";
  const child = spawn("npm", ["run", "--silent", script], {
    env: {
      ...process.env,
      TMPDIR: temporary,
      NODE_COMPILE_CACHE: join(cache, "node"),
      PWTEST_CACHE_DIR: join(cache, "playwright-code"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  child.stdout.on("data", (text) => (output += text));
  child.stderr.on("data", (text) => (output += text));
  return new Promise<boolean>((done) => {
    child.on("error", (error) => (output += error.message));
    child.on("close", (code) => {
      const isGood = code === 0;
      const plain = stripVTControlCharacters(output);
      const detail = isGood && summary ? `  ${summary.exec(plain)?.[0] ?? ""}` : "";
      console.log(`${isGood ? "PASS" : "FAIL"}  ${script.padEnd(9)}  ${seconds(from).padStart(6)}${detail}`);
      if (!isGood) console.log(`\n----- npm run ${script} -----\n${output.trim()}\n-----\n`);
      done(isGood);
    });
  });
}

process.on("exit", () => rmSync(temporary, { recursive: true, force: true }));
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    for (const child of children) child.kill(signal);
    process.exit(1);
  });

const start = Date.now();
const results = await Promise.all(PARTS.map(run));
const left = readdirSync(temporary);
if (left.length) console.log(`FAIL  These were left in the temporary folder: ${left.join(", ")}`);
const isGood = results.every(Boolean) && !left.length;
console.log(`\n${isGood ? "All checks passed" : "Some checks failed"} in ${seconds(start)}.`);
process.exit(isGood ? 0 : 1);
