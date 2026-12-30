import { useRef, useState } from "react";
import { BUILT_PDF } from "../../../model.ts";
import { uploadFile } from "../api.ts";
import { useApp } from "../context.ts";
import { EngineNote, useBuild, useLatex } from "../files/BuiltPdf.tsx";
import { FileView } from "../files/FileView.tsx";
import { GROUPS } from "../files/groups.ts";
import type { FileLink } from "../files/links.ts";
import { Icon } from "../ui/Icon.tsx";
import { ago } from "../ui/time.ts";

const size = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`;

export function Files() {
  const { state, fail, go } = useApp();
  const { project, files, checks } = state;
  const [shown, setShown] = useState<FileLink>();
  const build = useBuild();
  const [isOver, setOver] = useState(false);
  const [isAdding, setAdding] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const add = async (list: File[]) => {
    setAdding(true);
    for (const f of list) await uploadFile(project.id, f).catch(fail);
    setAdding(false);
  };
  const problems = checks.filter((c) => c.level === "problem");
  const hasFailed = state.build.last?.status === "failed";
  const verdict = () => {
    if (problems.length) return `${problems.length} to fix before you submit.`;
    if (hasFailed)
      return `The last build failed. These checks found nothing ${checks.length ? "that blocks" : "else"}.`;
    return checks.length ? "Nothing blocking." : "No problems found.";
  };
  return (
    <div className={`withguide ${shown ? "open wide" : ""}`}>
      <div className="column">
        <header className="head">
          <div>
            <h1>Files</h1>
            <p className="muted">
              Everything lives in one folder: <code>{state.folder}</code>. To change how the paper is written, use{" "}
              <button className="link" onClick={() => go("guides")}>
                Guides
              </button>
              .
            </p>
          </div>
        </header>
        <button
          className={`drop ${isOver ? "over" : ""}`}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void add([...e.dataTransfer.files]);
          }}
        >
          <Icon name="upload" /> {isAdding ? "Adding…" : "Drop files here, or click to choose"}
          <span className="muted small">Notes, drafts, results tables, figures, PDFs, .bib files</span>
        </button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            void add([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        {build.hasLatex && <PdfCard onOpen={() => setShown({ path: BUILT_PDF })} />}
        {build.hasLatex && (
          <section className="card">
            <h2>Paper checks</h2>
            <p className={checks.length ? "muted" : ""}>{verdict()}</p>
            {checks.length > 0 && (
              <ul className="checks">
                {checks.map((c) => (
                  <li key={c.text} className={c.level}>
                    <b>{c.level === "problem" ? "Fix" : "Check"}</b> {c.text}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {GROUPS.map(({ folder, name, about }) => {
          const inside = files.filter((f) => f.path.startsWith(`${folder}/`));
          return (
            <section key={folder}>
              <h2>
                {name} <span className="count">{inside.length}</span>
              </h2>
              <p className="muted small">{about}</p>
              <ul className="filelist">
                {inside.map((f) => (
                  <li key={f.path}>
                    <Icon name="file" />
                    <button className={shown?.path === f.path ? "on" : ""} onClick={() => setShown({ path: f.path })}>
                      {f.path.slice(folder.length + 1)}
                    </button>
                    <span className="muted small">
                      {size(f.size)} · {ago(f.at)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {shown && (
        <aside className="guidepanel">
          <FileView
            path={shown.path}
            line={shown.line}
            onOpen={(path, line) => setShown({ path, line })}
            onClose={() => setShown(undefined)}
          />
        </aside>
      )}
    </div>
  );
}

function PdfCard({ onOpen }: { onOpen(): void }) {
  const { isRunning, last, pdf } = useApp().state.build;
  const { start } = useBuild();
  const { engine } = useLatex();
  const isFirst = !pdf && !last;
  const state = () => {
    if (isRunning) return "Building…";
    if (last?.status === "failed") return "The last build found problems.";
    if (!pdf) return "Not built yet.";
    return `Built ${ago(pdf.at)}. ${pdf.isOld ? "The paper has changed since then." : ""}`;
  };
  const build = () => {
    onOpen();
    start();
  };
  return (
    <section className="card pdfcard">
      <div>
        <h2>PDF</h2>
        <p className="muted">{state()}</p>
        {isFirst && engine && engine !== "none" && <EngineNote engine={engine} />}
      </div>
      {(pdf || last || isRunning) && (
        <button className="button" onClick={onOpen}>
          Open
        </button>
      )}
      {!isRunning && (
        <button className="button primary" disabled={isFirst && !engine} onClick={build}>
          {pdf ? "Rebuild" : "Build the PDF"}
        </button>
      )}
    </section>
  );
}
