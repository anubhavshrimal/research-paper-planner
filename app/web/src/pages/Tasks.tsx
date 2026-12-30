import type { Task } from "../../../model.ts";
import { TaskButton } from "../chat/TaskButton.tsx";
import { useApp } from "../context.ts";

export function Tasks() {
  const { start, main } = useApp();
  const tasks = start.tasks.filter((t) => !t.hidden);
  return (
    <div className="column">
      <header className="head">
        <div>
          <h1>Tasks</h1>
          <p className="muted">
            Ready-made requests to the right teammate. Each one opens in a side chat of <b>{main.title}</b>, where you
            can add a message before you send it. Use the arrow to pick another place.
          </p>
        </div>
      </header>
      {[...new Set(tasks.map((t) => t.group))].map((group) => (
        <section key={group}>
          <h2>{group}</h2>
          <div className="tasks">
            {tasks
              .filter((t) => t.group === group)
              .map((t) => (
                <TaskCard key={t.id} t={t} />
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function TaskCard({ t }: { t: Task }) {
  const { start } = useApp();
  const who = start.settings.team.filter((r) => r.kind === t.role).map((r) => r.name);
  return (
    <div className="card task">
      <h3>{t.title}</h3>
      <p>{t.about}</p>
      <details className="small">
        <summary className="muted">What does this send?</summary>
        <p className="pre">{t.prompt}</p>
        <p className="muted">
          {t.role === "reviewer"
            ? "Nothing else. Reviewers see only a copy of the paper and the venue guide."
            : "It also sends your message, and any answers or files that changed since the last one."}
        </p>
      </details>
      <div className="bar">
        <span className="muted small">{t.role === "reviewer" ? who.join(", ") : who[0]}</span>
        <span className="grow" />
        <TaskButton label="Open" task={t.id} />
      </div>
    </div>
  );
}
