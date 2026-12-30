globalThis.RPP_SAVED_PAPERS = (() => {
  const catalogKey = "rpp.papers.v1";
  const selectionKey = "rpp.currentPaper";

  function legacyPapers() {
    const old = JSON.parse(localStorage.getItem("questionnaires") ?? "{}");
    let listed = [];
    try {
      const order = JSON.parse(localStorage.getItem("questionnairesList"));
      if (Array.isArray(order)) listed = order;
    } catch {
      // The picker order is optional. The papers themselves are in questionnaires.
    }
    const names = new Set([...listed, ...Object.keys(old)]);
    return Array.from(names)
      .filter((name) => Object.hasOwn(old, name))
      .map((name) => ({
        id: `legacy:${name}`,
        title: old[name].paperTitle || name,
        venue: old[name].venue ?? "arxiv",
        answers: old[name].answers ?? {},
      }));
  }

  function catalog() {
    const saved = localStorage.getItem(catalogKey);
    return saved === null ? legacyPapers() : JSON.parse(saved);
  }

  function freeTitle(title, papers) {
    const taken = new Set(papers.map((p) => p.title));
    let name = title;
    for (let i = 1; taken.has(name); i++) name = `${title} ${i}`;
    return name;
  }

  const prefix = (id) => `rpp.field.${JSON.stringify(id)}:`;
  function fieldKeys(id) {
    const start = prefix(id);
    return Object.keys(localStorage).filter((key) => key.startsWith(start));
  }

  function list() {
    const papers = catalog();
    for (const paper of papers) {
      const title = localStorage.getItem(`${prefix(paper.id)}title`);
      if (title !== null) paper.title = title;
    }
    return papers;
  }

  function get(id) {
    const paper = catalog().find((p) => p.id === id);
    if (!paper) return;
    paper.versions = {};
    const start = prefix(id);
    for (const key of fieldKeys(id).sort()) {
      const [field] = key.slice(start.length).split("/");
      const value = localStorage.getItem(key);
      if (value === null) continue;
      if (field === "title" || field === "venue") paper[field] = value;
      else {
        paper.versions[field] ??= [];
        paper.versions[field].push({ key, value });
      }
    }
    if (paper.sourceId) {
      // A tab can start typing into the recovered paper just before its published source changes.
      for (const field of Object.keys({ ...paper.answers, ...paper.sourceRevisions, ...paper.versions })) {
        const source = paper.sourceRevisions?.[field] ?? "initial";
        paper.versions[field] ??= [];
        const versions = paper.versions[field];
        if (!versions.some((v) => v.key.endsWith(`/${source}`))) {
          versions.push({ key: `source:${source}`, value: paper.answers[field] ?? "" });
        }
      }
    }
    for (const [field, versions] of Object.entries(paper.versions)) paper.answers[field] = versions[0].value;
    return paper;
  }

  function select(id) {
    localStorage.setItem(selectionKey, id);
  }

  function recent(papers, resume = false) {
    const last = localStorage.getItem(selectionKey) ?? `legacy:${localStorage.getItem("currentQuestionnaire")}`;
    const first = papers.find((p) => p.id === last);
    if (!resume) return first ?? papers[0];
    return [first, ...papers].find(
      (p) =>
        p &&
        (p.title !== "Untitled Research" ||
          Object.values(get(p.id).answers).some((v) => typeof v === "string" && v.trim())),
    );
  }

  // Only catalog changes take a lock. Answer edits use their own storage keys and can finish during pagehide.
  const changeCatalog = (work) =>
    navigator.locks.request(catalogKey, () => {
      const papers = catalog();
      const result = work(papers);
      localStorage.setItem(catalogKey, JSON.stringify(papers));
      return result;
    });

  const changedAnswers = (a, b) => Object.keys({ ...a, ...b }).filter((id) => (a[id] ?? "") !== (b[id] ?? ""));

  function sameSource(paper, old) {
    return (
      paper &&
      (paper.sourceId ?? paper.id) === old.id &&
      (paper.sourceTitle ?? paper.title) === old.title &&
      paper.venue === old.venue &&
      !changedAnswers(paper.answers, old.answers).length
    );
  }

  function add(papers, data = { title: "Untitled Research", venue: "arxiv", answers: {} }) {
    const id = crypto.randomUUID();
    papers.push({ ...data, id });
    return id;
  }

  const latestSource = (papers, old) => papers.findLast((p) => (p.sourceId ?? p.id) === old.id);

  async function open() {
    const existing = localStorage.getItem(catalogKey);
    if (existing !== null) {
      const papers = JSON.parse(existing);
      if (papers.length && legacyPapers().every((old) => sameSource(latestSource(papers, old), old))) return;
    }
    return changeCatalog((papers) => {
      for (const old of legacyPapers()) {
        const previous = latestSource(papers, old);
        if (sameSource(previous, old)) continue;
        if (previous?.sourceId && !fieldKeys(previous.id).length) {
          previous.sourceRevisions ??= {};
          for (const field of changedAnswers(previous.answers, old.answers))
            previous.sourceRevisions[field] = crypto.randomUUID();
          previous.answers = old.answers;
          previous.venue = old.venue;
          previous.sourceTitle = old.title;
          continue;
        }
        // A tab running the published site can still write its old record after migration.
        add(papers, {
          ...old,
          title: freeTitle(`${old.title} (older tab)`, papers),
          sourceId: old.id,
          sourceTitle: old.title,
        });
      }
      if (!papers.length) return add(papers);
    });
  }

  function create({ title, venue = "arxiv", answers = {} }) {
    return changeCatalog((papers) => add(papers, { title: freeTitle(title, list()), venue, answers }));
  }

  async function remove(id) {
    await open();
    await changeCatalog((papers) => {
      const index = papers.findIndex((p) => p.id === id);
      if (index < 0) return;
      const [removed] = papers.splice(index, 1);
      const source = legacyPapers().find((old) => sameSource(removed, old));
      if (source) {
        const name = source.id.slice("legacy:".length);
        const old = JSON.parse(localStorage.getItem("questionnaires"));
        delete old[name];
        localStorage.setItem("questionnaires", JSON.stringify(old));
      }
      if (!papers.length) add(papers);
    });
    for (const key of fieldKeys(id)) localStorage.removeItem(key);
  }

  function edit(id, field, value, seen = [], source = "initial") {
    const papers = list();
    const paper = papers.find((p) => p.id === id);
    if (!paper) return;
    if (field === "title") {
      const others = papers.filter((p) => p.id !== id);
      value = freeTitle(value.trim() || paper.title, others);
    }
    const key = prefix(id) + field;
    if (field === "title" || field === "venue") {
      localStorage.setItem(key, value);
      return { key, value };
    }
    // Publish before removing only the versions this editor saw. Concurrent edits have different keys.
    const revision = `${key}/${crypto.randomUUID()}${paper.sourceId ? `/${source}` : ""}`;
    localStorage.setItem(revision, value);
    for (const version of seen) {
      if (version.key.startsWith(`${key}/`)) localStorage.removeItem(version.key);
    }
    return { key: revision, value };
  }

  return { open, list, get, recent, select, create, remove, edit };
})();
