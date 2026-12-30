import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";
import type { BuildResult, LatexEngine } from "../../../model.ts";
import { BUILD_LOG, BUILT_PDF, LATEX_NAMES, NATIVE_BUILD } from "../../../model.ts";
import { call, fileUrl } from "../api.ts";
import { TaskButton } from "../chat/TaskButton.tsx";
import { useApp } from "../context.ts";
import { IconButton, IconLink } from "../ui/Icon.tsx";
import { ago } from "../ui/time.ts";

type OnOpen = (path: string, line?: number) => void;

export function useBuild() {
  const { state, act } = useApp();
  return {
    hasLatex: state.files.some((f) => f.path.startsWith("paper/") && f.path.endsWith(".tex")),
    start: (canDownload = false) => void act("POST", "build", { canDownload }),
    stop: () => void act("DELETE", "build"),
  };
}

export function useLatex() {
  const { state, fail } = useApp();
  const { isRunning } = state.build;
  const [engine, setEngine] = useState<LatexEngine | "none">();
  const check = useCallback(
    () => call<{ engine?: LatexEngine }>("GET", "latex").then((found) => setEngine(found.engine ?? "none"), fail),
    [fail],
  );
  // A build that ends at once may have found no LaTeX.
  useEffect(() => {
    if (!isRunning) void check();
  }, [check, isRunning]);
  return { engine, check };
}

export function EngineNote({ engine }: { engine: LatexEngine }) {
  return (
    <p className="muted small">
      {engine === "docker"
        ? "Builds with TeX Live in Docker, without the network. LaTeX sees only a copy of this paper."
        : `Builds with ${LATEX_NAMES[engine]} on this computer. ${NATIVE_BUILD}`}
      {engine === "tectonic" && " Spacing and the page count can differ from Overleaf."}
    </p>
  );
}

function GetLatex({ onCheck }: { onCheck(): void }) {
  return (
    <div className="getlatex">
      <h3>No LaTeX was found on this computer</h3>
      <p>Install one of these. The app never installs anything itself.</p>
      <ul>
        <li>
          <a href="https://tug.org/texlive/" target="_blank" rel="noreferrer">
            TeX Live
          </a>
          , or{" "}
          <a href="https://tug.org/mactex/" target="_blank" rel="noreferrer">
            MacTeX
          </a>{" "}
          on a Mac. It is large, and gives the same result as Overleaf.
        </li>
        <li>
          <a href="https://tectonic-typesetting.github.io/" target="_blank" rel="noreferrer">
            Tectonic
          </a>
          . It is one small program. The page count can differ from Overleaf.
        </li>
        <li>
          Docker, with <code>docker pull texlive/texlive</code>. It takes about 6 GB, and keeps LaTeX away from your
          other files.
        </li>
      </ul>
      <button className="button" onClick={onCheck}>
        Check again
      </button>
    </div>
  );
}

function Failed({ last, hasPdf, onOpen }: { last: BuildResult; hasPdf: boolean; onOpen: OnOpen }) {
  const { start } = useBuild();
  return (
    <div className="buildfailed">
      <p>
        <b className="badtext">The PDF was not built.</b> {hasPdf && "Below is the last one that worked."}
      </p>
      <ul>
        {last.problems.map(({ text, file, line }, i) => (
          <li key={i}>
            {file && (
              <button className="link" onClick={() => onOpen(file, line)}>
                {file.replace(/^paper\//, "")}:{line}
              </button>
            )}{" "}
            {text}
          </li>
        ))}
      </ul>
      {last.engine === "tectonic" && (
        <p className="muted small">
          Tectonic may need packages that it does not have yet.{" "}
          <button className="link" onClick={() => start(true)}>
            Let it download them, and build again
          </button>
        </p>
      )}
      <div className="bar">
        <TaskButton label="Ask the writer to fix it" task="compile" />
        {last.engine && (
          <button className="link small" onClick={() => onOpen(BUILD_LOG)}>
            Build log
          </button>
        )}
      </div>
    </div>
  );
}

export function BuiltPdf({ onOpen, onClose, children }: { onOpen: OnOpen; onClose(): void; children: ReactNode }) {
  const { state } = useApp();
  const { isRunning, last, pdf } = state.build;
  const { hasLatex, start, stop } = useBuild();
  const { engine, check } = useLatex();
  const canBuild = hasLatex && engine !== undefined && engine !== "none";
  const hasFailed = !isRunning && last?.status === "failed";
  return (
    <section className="fileview">
      <header className="sidehead">
        <b>PDF</b>
        {isRunning ? (
          <button className="button small" onClick={stop}>
            Stop
          </button>
        ) : (
          (pdf || last) &&
          canBuild && (
            <button className="button small" onClick={() => start()}>
              {pdf ? "Rebuild" : "Build again"}
            </button>
          )
        )}
        {pdf && <IconLink name="expand" label="Open in a new tab" href={fileUrl(state.project.id, BUILT_PDF)} newTab />}
        <IconButton name="close" label="Close the PDF" onClick={onClose} />
      </header>
      <div className="buildstate">
        <div role="status">
          {isRunning && (
            <p>
              <span className="pulse" /> Building… {pdf && <span className="muted">Below is the last PDF.</span>}
            </p>
          )}
          {!isRunning && last?.status === "stopped" && <p>The build was stopped.</p>}
          {!isRunning && !hasFailed && pdf?.isOld && <p>The paper has changed since this PDF was built.</p>}
        </div>
        {hasFailed && <Failed last={last} hasPdf={Boolean(pdf)} onOpen={onOpen} />}
        {engine === "none" && <GetLatex onCheck={() => void check()} />}
        {!hasLatex && <p>There is no LaTeX paper to build yet. In Tasks, the writer can draft it from your story.</p>}
        {canBuild && !pdf && !last && !isRunning && (
          <div>
            <button className="button primary" onClick={() => start()}>
              Build the PDF
            </button>
          </div>
        )}
        {pdf && (
          <details className="small">
            <summary className="muted">
              Built {ago(pdf.at)}
              {pdf.engine && ` with ${LATEX_NAMES[pdf.engine]}`}
            </summary>
            {canBuild && <EngineNote engine={engine} />}
            <button className="link" onClick={() => onOpen(BUILD_LOG)}>
              Build log
            </button>
          </details>
        )}
        {canBuild && !pdf && <EngineNote engine={engine} />}
      </div>
      {pdf && <div className="filebody">{children}</div>}
    </section>
  );
}
