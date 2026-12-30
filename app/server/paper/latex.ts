import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, posix, relative, sep } from "node:path";
import { promisify } from "node:util";
import type { BuildProblem, LatexEngine } from "../../model.ts";
import { UserError } from "../errors.ts";
import { findProgram } from "../harness/process.ts";
import { texFiles } from "./checks.ts";

const run = promisify(execFile);
const IMAGE = "texlive/texlive:latest";
const IN_DOCKER = "/w";
const MAC_TEX = "/Library/TeX/texbin/latexmk";
const MAX_PROBLEMS = 30;
// LaTeX prints the log in 79 columns, which cuts file names in two.
const WIDE_LOG = { max_print_line: "1000" };

export interface Engine {
  id: LatexEngine;
  path: string;
}

async function hasImage(docker: string) {
  try {
    await run(docker, ["image", "inspect", "--format", "{{.Id}}", IMAGE], { timeout: 10_000, killSignal: "SIGKILL" });
    return true;
  } catch {
    return false;
  }
}

export async function findEngine(): Promise<Engine | undefined> {
  const chosen = process.env.RPP_LATEX_PATH;
  if (chosen) {
    const path = findProgram("", chosen);
    return path ? { id: /^tectonic/i.test(basename(path)) ? "tectonic" : "latexmk", path } : undefined;
  }
  const latexmk = findProgram("latexmk") ?? (process.platform === "darwin" ? findProgram("", MAC_TEX) : undefined);
  if (latexmk) return { id: "latexmk", path: latexmk };
  const tectonic = findProgram("tectonic");
  if (tectonic) return { id: "tectonic", path: tectonic };
  const docker = findProgram("docker");
  return docker && (await hasImage(docker)) ? { id: "docker", path: docker } : undefined;
}

export interface Main {
  /** From the paper folder, with forward slashes. */
  path: string;
  mode: "-pdf" | "-pdfxe";
}

// latexmk puts this name in a shell command.
const SAFE_NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_. -]*\.tex$/u;

export function findMain(paperDir: string): Main {
  const mains = texFiles(paperDir).flatMap((file) => {
    const tex = readFileSync(file, "utf8");
    const kind = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/.exec(tex.replace(/(?<!\\)%.*$/gm, ""))?.[1];
    if (!kind || /^(standalone|subfiles)$/.test(kind.trim())) return [];
    return { path: relative(paperDir, file).split(sep).join("/"), tex };
  });
  if (!mains.length) throw new UserError("There is no LaTeX file with \\documentclass in paper/ yet.");
  const depth = (path: string) => path.split("/").length;
  const top = Math.min(...mains.map((m) => depth(m.path)));
  const highest = mains.filter((m) => depth(m.path) === top);
  const main = highest.find((m) => basename(m.path) === "main.tex") ?? highest[0];
  if (!main || (highest.length > 1 && basename(main.path) !== "main.tex"))
    throw new UserError(
      `More than one file could be the paper: ${highest.map((m) => m.path).join(", ")}. Name the right one main.tex.`,
    );
  if (!SAFE_NAME.test(basename(main.path)))
    throw new UserError(`Give ${main.path} a name with only letters, digits, spaces, dots, dashes and underscores.`);
  const program = /^\s*%\s*!TEX\s+(?:TS-)?program\s*=\s*(\w+)/im.exec(main.tex)?.[1]?.toLowerCase();
  if (program === "lualatex")
    throw new UserError("This paper asks for LuaLaTeX. The app builds with pdfLaTeX or XeLaTeX only.");
  return { path: main.path, mode: program === "xelatex" ? "-pdfxe" : "-pdf" };
}

export interface Job {
  folder: string;
  main: Main;
  container: string;
  seconds: number;
  canDownload: boolean;
}

// LaTeX can print the environment it runs in, so it gets only what these programs need.
const NEEDED =
  /^(PATH|PATHEXT|HOME|USER|LANG|LC_.*|TMPDIR|TEMP|TMP|XDG_.*|DOCKER_.*|TEX.*|BIBINPUTS|BSTINPUTS|TECTONIC_.*|SYSTEMROOT|WINDIR|COMSPEC|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA)$/i;

export function commandFor({ id, path }: Engine, { folder, main, container, seconds, canDownload }: Job) {
  const file = basename(main.path);
  const env: NodeJS.ProcessEnv = { ...WIDE_LOG };
  for (const [key, value] of Object.entries(process.env)) if (NEEDED.test(key)) env[key] = value;
  const cwd = join(folder, dirname(main.path));
  const latexmk = ["-norc", main.mode, "-no-shell-escape", "-interaction=nonstopmode", "-file-line-error", file];
  if (id === "latexmk") {
    const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
    env[pathKey] = [dirname(path), env[pathKey]].filter(Boolean).join(process.platform === "win32" ? ";" : ":");
    return { command: path, args: latexmk, cwd, env };
  }
  if (id === "tectonic") {
    const offline = canDownload ? [] : ["--only-cached"];
    return { command: path, args: ["-X", "compile", "--untrusted", "--keep-logs", ...offline, file], cwd, env };
  }
  const user = process.getuid && process.getgid ? ["--user", `${process.getuid()}:${process.getgid()}`] : [];
  const args = [
    ...["run", "--rm", "--init", "--pull", "never", "--name", container],
    ...["--network", "none", "--read-only", "--tmpfs", "/tmp:exec", "--cap-drop", "ALL"],
    ...["--security-opt", "no-new-privileges", "--pids-limit", "256", "--memory", "2g", ...user],
    ...["--mount", `type=bind,source=${folder},target=${IN_DOCKER}`],
    ...["--workdir", posix.join(IN_DOCKER, posix.dirname(main.path))],
    ...["--env", "HOME=/tmp", "--env", `max_print_line=${WIDE_LOG.max_print_line}`, IMAGE],
    // If the app ends without stopping the container, this does.
    ...["timeout", "-k", "5", String(seconds), "latexmk", ...latexmk],
  ];
  return { command: path, args, cwd, env };
}

export async function stopContainer(docker: string, name: string) {
  // Docker may still be creating it, and "kill" does nothing to a container that has not started.
  for (let tries = 0; tries < 3; tries++) {
    const removed = await run(docker, ["rm", "--force", name], { timeout: 10_000, killSignal: "SIGKILL" }).catch(
      () => undefined,
    );
    // For a container that does not exist, Docker prints no name and may still report success.
    if (removed?.stdout.trim()) return;
    await new Promise((done) => setTimeout(done, 1000));
  }
}

const AT_LINE = /^(?:error: )?((?:[A-Za-z]:)?[^:]+\.\w+):(\d+): *(.+)$/;
const BIB_AT_LINE = /^(.+?)---line (\d+) of file (.+\.bib)$/;
const BIBER_AT_LINE = /^ERROR - BibTeX subsystem: (.+?), line (\d+), (.+)$/;
const WITHOUT_LINE = /^(?:! ?|error: |ERROR - )(.+)$|^(I couldn't open .+)$/;
const FOLLOWS_AN_ERROR = /Emergency stop|==> Fatal error|^halted on potentially-recoverable/;

function detailOf(text: string, after: string[]) {
  if (/^Undefined control sequence/.test(text)) {
    const command = /^l\.\d+ .*?(\\(?:[A-Za-z@]+|.))\s*$/.exec(after.find((l) => /^l\.\d+ /.test(l)) ?? "")?.[1];
    return command ? `Undefined control sequence: ${command}` : text;
  }
  if (/shell[- ]escape/i.test(text))
    return `${text} The app always keeps shell escape off, so this package cannot run.`;
  return text;
}

/** `folder` is where LaTeX saw the paper, and `cwd` where it ran, both as it prints them. */
export function problemsIn(log: string, folder: string, cwd: string, isPaperFile: (path: string) => boolean) {
  const lines = log.split(/\r?\n/);
  const found = new Map<string, BuildProblem>();
  const add = (text: string, printed?: string, line?: string) => {
    if (FOLLOWS_AN_ERROR.test(text) || found.size >= MAX_PROBLEMS) return;
    const full = printed && (isAbsolute(printed) || posix.isAbsolute(printed) ? printed : join(cwd, printed));
    const path = full && relative(folder, full).split(sep).join("/");
    const isOurs = path && !path.startsWith("../") && isPaperFile(path);
    const problem: BuildProblem = isOurs
      ? { text, file: `paper/${path}`, line: Number(line) }
      : { text: printed ? `${basename(printed)}:${line}: ${text}` : text };
    found.set(JSON.stringify(problem), problem);
  };
  for (const [i, line] of lines.entries()) {
    if (line.startsWith("warning:")) continue;
    const at = AT_LINE.exec(line);
    const bib = BIB_AT_LINE.exec(line);
    const biber = BIBER_AT_LINE.exec(line);
    const plain = WITHOUT_LINE.exec(line);
    if (at) add(detailOf(at[3] ?? "", lines.slice(i + 1, i + 12)), at[1], at[2]);
    else if (bib) add(bib[1] ?? "", bib[3], bib[2]);
    else if (biber) add(biber[3] ?? "", biber[1], biber[2]);
    else if (plain) add(plain[1] ?? plain[2] ?? "");
  }
  if (!found.size)
    add(
      lines.includes("No pages of output.")
        ? "The paper has no text yet, so it has no pages."
        : "LaTeX stopped without naming a line. The build log has the details.",
    );
  return [...found.values()];
}

export function pagesIn(log: string) {
  const pages = [...log.matchAll(/^Output written on .+? \((\d+) pages?/gm)].at(-1)?.[1];
  return pages ? Number(pages) : undefined;
}

export const folderSeen = (id: LatexEngine, folder: string) => (id === "docker" ? IN_DOCKER : folder);
