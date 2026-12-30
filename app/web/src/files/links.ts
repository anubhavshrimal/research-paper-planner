export interface FileLink {
  path: string;
  line?: number;
}

export function findFile(text: string, paths: string[], from = ""): FileLink | undefined {
  let name = text.trim();
  if (!name || name.length > 400 || /[\n\r]/.test(name)) return undefined;
  try {
    name = decodeURIComponent(name);
  } catch {}
  const at = /(?::(\d+)(?:[-:]\d+)?|#L(\d+)(?:-L?\d+)?)$/.exec(name);
  if (at) name = name.slice(0, at.index);
  name = name
    .replace(/^file:\/\//, "")
    .replaceAll("\\", "/")
    .replace(/^.*\/projects\/[a-z0-9-]+\//, "")
    .replace(/^\.\//, "");
  const line = Number(at?.[1] ?? at?.[2]);
  const found = (path: string): FileLink => ({ path, ...(line ? { line } : {}) });
  if (from) {
    const parts = from.split("/");
    for (const part of name.split("/")) {
      if (part === "..") parts.pop();
      else if (part !== ".") parts.push(part);
    }
    if (paths.includes(parts.join("/"))) return found(parts.join("/"));
  }
  if (paths.includes(name)) return found(name);
  if (!/\.[a-z0-9]{1,6}$/i.test(name) || name.startsWith("/")) return undefined;
  const ends = paths.filter((p) => p.endsWith(`/${name}`));
  return ends.length === 1 && ends[0] ? found(ends[0]) : undefined;
}

export type FileKind = "image" | "pdf" | "page" | "markdown" | "table" | "text" | "other";
export function kindOf(path: string): FileKind {
  const end = path.split(".").at(-1)?.toLowerCase() ?? "";
  if (/^(png|jpe?g|gif|webp|svg)$/.test(end)) return "image";
  if (end === "pdf") return "pdf";
  if (/^html?$/.test(end)) return "page";
  if (/^(md|markdown)$/.test(end)) return "markdown";
  if (/^(csv|tsv)$/.test(end)) return "table";
  return /^(zip|gz|tar|docx?|xlsx?|pptx?|npz|npy|pkl|pt|bin|parquet|eps|ttf|otf|woff2?|mp[34]|mov|wav)$/.test(end)
    ? "other"
    : "text";
}

export function rowsOf(text: string, comma: string, limit = 500) {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length && rows.length < limit; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === comma) {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      rows.push([...row, cell.replace(/\r$/, "")]);
      row = [];
      cell = "";
    } else cell += c;
  }
  if ((cell || row.length) && rows.length < limit) rows.push([...row, cell]);
  return rows;
}
