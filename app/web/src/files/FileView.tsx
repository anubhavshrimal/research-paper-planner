import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BUILT_PDF } from "../../../model.ts";
import { fileUrl } from "../api.ts";
import { useApp } from "../context.ts";
import { IconButton, IconLink } from "../ui/Icon.tsx";
import { Markdown } from "../ui/Markdown.tsx";
import { BuiltPdf } from "./BuiltPdf.tsx";
import { kindOf, rowsOf } from "./links.ts";

const PdfView = lazy(() => import("./PdfView.tsx"));

const MAX_TEXT = 1_500_000;

function FileBody({ path, line, source, height }: { path: string; line?: number; source?: boolean; height?: number }) {
  const { state } = useApp();
  const file = state.files.find((f) => f.path === path);
  const exists = file !== undefined;
  const kind = kindOf(path);
  const url = `${fileUrl(state.project.id, path)}&at=${encodeURIComponent(file?.at ?? "")}`;
  const asText = kind === "text" || kind === "markdown" || kind === "table" || (kind === "page" && source);
  const [text, setText] = useState<string>();
  const [problem, setProblem] = useState("");
  const big = (file?.size ?? 0) > MAX_TEXT;
  useEffect(() => {
    if (!asText || big || !exists) return;
    let live = true;
    fetch(url).then(
      async (r) => {
        const body = await r.text();
        if (live) {
          if (r.ok) {
            setText(body);
            setProblem("");
          } else setProblem("This file cannot be opened.");
        }
      },
      () => {
        if (live) setProblem("The app is not running.");
      },
    );
    return () => {
      live = false;
    };
  }, [url, asText, big, exists]);
  const frame = height ? { height: `min(${height}px, 75dvh)` } : undefined;
  if (!file) return <p className="fileinfo muted">{path} is no longer there.</p>;
  if (kind === "image")
    return (
      <div className="filepic">
        <img src={url} alt={path} />
      </div>
    );
  if (kind === "pdf")
    return (
      <Suspense fallback={<p className="fileinfo muted">Opening…</p>}>
        <PdfView url={url} name={`${state.project.id}/${path}`} height={frame?.height} />
      </Suspense>
    );
  if (kind === "page" && !source)
    return <iframe className="fileframe" style={frame} title={path} src={`${url}&page`} sandbox="" />;
  if (kind === "other" || big)
    return (
      <p className="fileinfo muted">
        {big ? "This file is too big to show here." : "This kind of file cannot be shown here."}{" "}
        <a href={`${url}&download`}>Download it</a>
      </p>
    );
  if (problem) return <p className="fileinfo badtext">{problem}</p>;
  if (text === undefined) return <p className="fileinfo muted">Opening…</p>;
  if (kind === "markdown" && !source)
    return (
      <div className="filetext">
        <Markdown text={text} from={path.split("/").slice(0, -1).join("/")} />
      </div>
    );
  if (kind === "table" && !source) return <Table rows={rowsOf(text, path.endsWith(".tsv") ? "\t" : ",")} />;
  return <Source text={text} line={line} />;
}

function Table({ rows }: { rows: string[][] }) {
  const [head, ...body] = rows;
  return (
    <div className="filetable">
      <table>
        <thead>
          <tr>
            {head?.map((c, i) => (
              <th key={i}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={c && !Number.isNaN(Number(c)) ? "num" : ""}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length >= 500 && <p className="muted small">The first 500 rows.</p>}
    </div>
  );
}

function Source({ text, line }: { text: string; line: number | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    box.current?.querySelector(".here")?.scrollIntoView({ block: "center" });
  }, [line, text === ""]);
  return (
    <div className="filesource" ref={box}>
      {text
        .replace(/\n$/, "")
        .split("\n")
        .map((l, i) => (
          <div key={i} className={i + 1 === line ? "here" : ""}>
            <i>{i + 1}</i>
            <span>{l || " "}</span>
          </div>
        ))}
    </div>
  );
}

interface FileViewProps {
  path: string;
  line?: number;
  onOpen(path: string, line?: number): void;
  onClose(): void;
}

export function FileView({ path, line, onOpen, onClose }: FileViewProps) {
  const { state } = useApp();
  const [source, setSource] = useState(false);
  const url = fileUrl(state.project.id, path);
  if (path === BUILT_PDF)
    return (
      <BuiltPdf onOpen={onOpen} onClose={onClose}>
        <FileBody path={path} />
      </BuiltPdf>
    );
  const both = ["markdown", "table", "page"].includes(kindOf(path));
  return (
    <section className="fileview">
      <header className="sidehead">
        <b title={path}>{path}</b>
        {both && (
          <div className="seg">
            <button aria-pressed={!source} onClick={() => setSource(false)}>
              View
            </button>
            <button aria-pressed={source} onClick={() => setSource(true)}>
              Source
            </button>
          </div>
        )}
        {kindOf(path) === "page" ? (
          <a
            className="link small"
            href={`${url}&download`}
            title="Pages are shown without scripts. Download it to open it in your browser"
          >
            Download
          </a>
        ) : (
          <IconLink name="expand" label="Open in a new tab" href={url} newTab />
        )}
        <IconButton name="close" label="Close file" onClick={onClose} />
      </header>
      <div className="filebody">
        <FileBody key={path} path={path} line={line} source={source} />
      </div>
    </section>
  );
}

export function Shown({ show }: { show: { path: string; title: string; height: number } }) {
  const { openFile } = useApp();
  return (
    <figure className="shown">
      <figcaption>
        <b>{show.title}</b>
        <button className="link small" onClick={() => openFile(show.path)}>
          Open beside the chat
        </button>
      </figcaption>
      <div className="shownbody" style={{ maxHeight: `min(${show.height}px, 75dvh)` }}>
        <FileBody path={show.path} height={show.height} />
      </div>
    </figure>
  );
}
