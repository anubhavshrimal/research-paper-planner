import type { FormEvent } from "react";
import { useRef, useState } from "react";
import type { ProjectSummary } from "../../../model.ts";
import { QUESTIONS, VENUES, venueName } from "../../../questionnaire.ts";
import type { AgentChecks } from "../agents.tsx";
import { CheckAgain, troubleWith } from "../agents.tsx";
import { call } from "../api.ts";
import type { AppStart, Page } from "../context.ts";
import { Icon } from "../ui/Icon.tsx";
import { ago } from "../ui/time.ts";

interface WelcomeProps {
  start: AppStart;
  checks: AgentChecks;
  onError(error: unknown): void;
  onChange(): void;
}

const openPaper = (id: string, page: Page) => {
  location.hash = `#/${id}/${page}`;
};

async function readJson(file: File): Promise<unknown> {
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new Error("That file is not a questionnaire export.");
  }
}

export function Welcome({ start, checks, onError, onChange }: WelcomeProps) {
  const [title, setTitle] = useState("");
  const [venue, setVenue] = useState("arxiv");
  const file = useRef<HTMLInputElement>(null);

  const make = (path: string, body: object, page: Page) =>
    call<{ id: string }>("POST", path, body).then(({ id }) => openPaper(id, page), onError);
  const create = (e: FormEvent) => {
    e.preventDefault();
    void make("projects", { title, venue }, "files");
  };
  const importFile = (chosen: File) =>
    readJson(chosen).then((data) => make("import", { data, venue }, "questions"), onError);

  return (
    <main className="welcome">
      <header>
        <h1>Research Paper Planner</h1>
        <p className="lede">Think your paper through with a team of agents, then write it from what you decided.</p>
      </header>
      <section className="card new">
        <h2>Start a paper</h2>
        <form onSubmit={create}>
          <input
            aria-label="Working title"
            placeholder="Working title or idea"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
          />
          <select aria-label="Venue" value={venue} onChange={(e) => setVenue(e.target.value)}>
            {Object.entries(VENUES).map(([id, { name }]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <button className="button primary">Create</button>
        </form>
        <p className="muted small">
          Already filled in the questionnaire on the website?{" "}
          <button className="link" onClick={() => file.current?.click()}>
            Import its JSON file
          </button>
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              if (chosen) void importFile(chosen);
              e.target.value = "";
            }}
          />
        </p>
      </section>
      {!start.projects.some((p) => p.example) && (
        <section className="card example">
          <div>
            <h2>Explore Attention Is All You Need</h2>
            <p className="muted small">
              Follow a reader’s reconstruction of the published paper. The conversations are illustrative. The original
              authors did not write or endorse this example.
            </p>
          </div>
          <button className="button" onClick={() => void make("example", {}, "room")}>
            Open the example
          </button>
        </section>
      )}
      {start.projects.length > 0 && (
        <section>
          <h2>Your papers</h2>
          <ul className="papers">
            {start.projects.map((p) => (
              <PaperRow key={p.id} p={p} home={start.home} onChange={onChange} onError={onError} />
            ))}
          </ul>
        </section>
      )}
      {start.unsupported.length > 0 && (
        <section>
          <h2>Papers this version cannot open</h2>
          <p className="muted small">
            They may come from another version of the app, or a file may be damaged. Nothing in them was changed.
          </p>
          <ul className="papers">
            {start.unsupported.map((id) => (
              <li key={id}>
                <code>{`${start.home}/projects/${id}`}</code>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>Your agents</h2>
        <ul className="agents">
          {start.harnesses.map((h) => (
            <li key={h.id}>
              <span className={`dot ${h.path && !troubleWith(h) ? "good" : ""}`} /> <b>{h.name}</b>
              {!h.path && <span className="muted small"> not found</span>}
              {h.path && !h.status && <span className="muted small"> checking…</span>}
            </li>
          ))}
        </ul>
        {start.harnesses.map((h) => {
          const trouble = troubleWith(h);
          return (
            trouble && (
              <p key={h.id} className="muted small">
                {h.name}: {trouble}
              </p>
            )
          );
        })}
        <p className="small">
          <CheckAgain {...checks} />
        </p>
        <p className="muted small">
          The app uses the sign-in these tools already have. What you share with the team goes to that provider, under
          your account.
        </p>
      </section>
    </main>
  );
}

function PaperRow({
  p,
  home,
  onChange,
  onError,
}: { p: ProjectSummary; home: string } & Omit<WelcomeProps, "start" | "checks">) {
  const duplicate = () => void call("POST", `projects/${p.id}/duplicate`, {}).then(onChange, onError);
  const remove = () => {
    const question = `Delete "${p.title}"?\n\nIts folder moves to ${home}/trash, so you can still get it back.`;
    if (confirm(question)) void call("DELETE", `projects/${p.id}`).then(onChange, onError);
  };
  return (
    <li>
      <button className="open" onClick={() => openPaper(p.id, "room")}>
        <b>{p.title}</b>
        <span className="muted small">
          {venueName(p.venue)} · {p.answered} of {QUESTIONS.length} answered · {ago(p.updatedAt)}
          {p.example && " · illustrative conversations"}
        </span>
      </button>
      <button
        className="quiet"
        aria-label={`Duplicate ${p.title}`}
        title="Duplicate, without the conversations"
        onClick={duplicate}
      >
        <Icon name="copy" />
      </button>
      <button className="quiet" aria-label={`Delete ${p.title}`} title="Delete" onClick={remove}>
        <Icon name="trash" />
      </button>
    </li>
  );
}
