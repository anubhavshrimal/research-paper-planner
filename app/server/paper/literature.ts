import { existsSync, readFileSync } from "node:fs";
import { writeAtomic } from "../disk.ts";
import { UserError } from "../errors.ts";

export interface Paper {
  title: string;
  authors: string[];
  year?: number;
  venue: string;
  doi: string;
  arxiv: string;
  citations?: number;
  abstract: string;
  url: string;
  sources: string[];
}
export const SOURCES = ["openalex", "semanticscholar", "arxiv"] as const;
export type Source = (typeof SOURCES)[number];

async function get(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    headers: { "User-Agent": "research-paper-planner", ...headers },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

const bareDoi = (doi?: string | null) => (doi ?? "").replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").toLowerCase();
const plain = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
const titleKey = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

interface OpenAlexWork {
  title?: string;
  publication_year?: number;
  doi?: string;
  cited_by_count?: number;
  id: string;
  authorships?: { author: { display_name: string } }[];
  primary_location?: { landing_page_url?: string; source?: { display_name?: string } | null } | null;
  abstract_inverted_index?: Record<string, number[]> | null;
}
async function openalex(query: string, limit: number): Promise<Paper[]> {
  const data = (await (
    await get(`https://api.openalex.org/works?per-page=${limit}&search=${encodeURIComponent(query)}`)
  ).json()) as { results: OpenAlexWork[] };
  return data.results.map((w) => {
    const words: string[] = [];
    for (const [word, places] of Object.entries(w.abstract_inverted_index ?? {}))
      for (const i of places) words[i] = word;
    const doi = bareDoi(w.doi);
    const url = w.primary_location?.landing_page_url ?? w.doi ?? w.id;
    return {
      title: plain(w.title ?? ""),
      authors: (w.authorships ?? []).map((a) => a.author.display_name),
      year: w.publication_year,
      venue: w.primary_location?.source?.display_name ?? "",
      doi,
      arxiv: /arxiv\.org\/abs\/([\d.]+)/.exec(url)?.[1] ?? /10\.48550\/arxiv\.([\d.]+)/.exec(doi)?.[1] ?? "",
      citations: w.cited_by_count,
      abstract: words.join(" "),
      url,
      sources: ["OpenAlex"],
    };
  });
}

interface S2Paper {
  title: string;
  year?: number;
  venue?: string;
  abstract?: string;
  url: string;
  citationCount?: number;
  authors?: { name: string }[];
  externalIds?: { DOI?: string; ArXiv?: string };
}
async function semanticScholar(query: string, limit: number): Promise<Paper[]> {
  const key = process.env.S2_API_KEY;
  const fields = "title,abstract,year,venue,authors,externalIds,citationCount,url";
  const data = (await (
    await get(
      `https://api.semanticscholar.org/graph/v1/paper/search?limit=${limit}&fields=${fields}&query=${encodeURIComponent(query)}`,
      key ? { "x-api-key": key } : {},
    )
  ).json()) as { data?: S2Paper[] };
  return (data.data ?? []).map((p) => ({
    title: p.title,
    authors: (p.authors ?? []).map((a) => a.name),
    year: p.year,
    venue: p.venue ?? "",
    doi: bareDoi(p.externalIds?.DOI),
    arxiv: p.externalIds?.ArXiv ?? "",
    citations: p.citationCount,
    abstract: p.abstract ?? "",
    url: p.url,
    sources: ["Semantic Scholar"],
  }));
}

async function arxiv(query: string, limit: number): Promise<Paper[]> {
  const words =
    query
      .match(/[\p{L}\p{N}-]+/gu)
      ?.slice(0, 12)
      .map((w) => `all:${w}`)
      .join(" AND ") ?? "";
  const xml = await (
    await get(`https://export.arxiv.org/api/query?max_results=${limit}&search_query=${encodeURIComponent(words)}`)
  ).text();
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e = ""]) => {
    const tag = (name: string) => plain(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(e)?.[1] ?? "");
    const id = /abs\/([^v<]+)/.exec(tag("id"))?.[1] ?? "";
    return {
      title: tag("title"),
      authors: [...e.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => plain(m[1] ?? "")),
      year: Number(tag("published").slice(0, 4)) || undefined,
      venue: "arXiv",
      doi: bareDoi(tag("arxiv:doi")),
      arxiv: id,
      abstract: tag("summary"),
      url: `https://arxiv.org/abs/${id}`,
      sources: ["arXiv"],
    };
  });
}

const SEARCH: Record<Source, (query: string, limit: number) => Promise<Paper[]>> = {
  openalex,
  semanticscholar: semanticScholar,
  arxiv,
};

export function merge(papers: Paper[]): Paper[] {
  const byTitle = new Map<string, Paper>();
  for (const p of papers) {
    if (!p.title) continue;
    const same = byTitle.get(titleKey(p.title));
    if (!same) byTitle.set(titleKey(p.title), { ...p });
    else {
      same.doi ||= p.doi;
      same.arxiv ||= p.arxiv;
      same.abstract ||= p.abstract;
      same.venue ||= p.venue;
      same.citations ??= p.citations;
      same.sources = [...new Set([...same.sources, ...p.sources])];
    }
  }
  return [...byTitle.values()];
}

export async function searchPapers(query: string, sources: Source[], limit: number, fromYear = 0) {
  const results = await Promise.allSettled(sources.map((s) => SEARCH[s](query, limit)));
  const failed = results.flatMap((r, i) =>
    r.status === "rejected" ? [`${sources[i]}: ${(r.reason as Error).message}`] : [],
  );
  const lists = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const mixed = Array.from({ length: limit }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat();
  return {
    papers: merge(mixed)
      .filter((p) => !fromYear || (p.year ?? 0) >= fromYear)
      .slice(0, limit * 2),
    failed,
  };
}

export function bibField(entry: string, name: string) {
  const start = new RegExp(`[,{\\s]${name}\\s*=\\s*`, "i").exec(entry);
  if (!start) return "";
  let i = start.index + start[0].length;
  if (entry[i] !== "{" && entry[i] !== '"') return /^[^,}\s]+/.exec(entry.slice(i))?.[0] ?? "";
  const quoted = entry[i] === '"';
  const from = ++i;
  for (let depth = 0; i < entry.length; i++) {
    if (entry[i] === "{") depth++;
    else if (quoted ? entry[i] === '"' && depth === 0 : entry[i] === "}" && depth === 0) break;
    else if (entry[i] === "}") depth--;
  }
  return entry.slice(from, i).replace(/\s+/g, " ").trim();
}

export const bibKeys = (bib: string) =>
  [...bib.matchAll(/@(?!comment|string|preamble)\w+\s*\{\s*([^,\s]+)\s*,/gi)].map((m) => m[1] ?? "");

function makeKey(entry: string, taken: string[]) {
  const ascii = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[^A-Za-z]/g, "")
      .toLowerCase();
  const first = bibField(entry, "author").split(/\s+and\s+/i)[0] ?? "";
  const last = first.includes(",") ? first.split(",")[0] : first.split(" ").at(-1);
  const word =
    bibField(entry, "title")
      .split(/\s+/)
      .map(ascii)
      .find((w) => w.length > 3) ?? "paper";
  const base = `${ascii(last ?? "") || "unknown"}${bibField(entry, "year")}${word}`;
  let key = base;
  for (let n = 0; taken.includes(key); n++) key = base + (n < 26 ? String.fromCharCode(97 + n) : n);
  return key;
}

export async function addReference(bibPath: string, identifier: string) {
  const id = identifier.trim();
  const arxivId = /(?:arxiv\.org\/(?:abs|pdf)\/|arxiv[:.])?(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?$/i.exec(id)?.[1];
  const doi = /10\.\d{4,9}\/\S+/.exec(id)?.[0];
  if (!arxivId && !doi)
    throw new UserError("Give a DOI (10.…) or an arXiv id (2401.01234). Use search_papers to find one.");
  const url = arxivId ? `https://arxiv.org/bibtex/${arxivId}` : `https://doi.org/${encodeURI(doi ?? "")}`;
  let entry: string;
  try {
    entry = (await (await get(url, arxivId ? {} : { Accept: "application/x-bibtex" })).text()).trim();
  } catch (error) {
    throw new UserError(`No record found for ${id} (${(error as Error).message}).`);
  }
  if (!/^@\w+\s*\{/.test(entry) || !bibField(entry, "title"))
    throw new UserError(`${id} did not return a BibTeX record.`);
  const bib = existsSync(bibPath) ? readFileSync(bibPath, "utf8") : "";
  const existing = bib
    .split(/(?=^@)/m)
    .find((e) => titleKey(bibField(e, "title")) === titleKey(bibField(entry, "title")));
  if (existing) return { key: bibKeys(existing)[0] ?? "", added: false, entry: existing.trim() };
  const key = makeKey(entry, bibKeys(bib));
  const renamed = entry.replace(/^@(\w+)\s*\{\s*[^,]*,/, `@$1{${key},`);
  writeAtomic(bibPath, `${bib.trimEnd()}${bib.trim() ? "\n\n" : ""}${renamed}\n`);
  return { key, added: true, entry: renamed };
}
