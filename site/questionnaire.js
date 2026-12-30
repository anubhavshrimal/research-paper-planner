const PARTS = globalThis.RPP_QUESTIONS;
const VENUES = globalThis.RPP_VENUES;
const PAPER_FILE = globalThis.RPP_PAPER_FILE;
const TAB_NAMES = ["Idea", "Sections", "Final checks"];
const GROUPS = PARTS.flatMap((part) => part.groups);
const QUESTIONS = GROUPS.flatMap((group) => group.questions);
const INFO_ICON =
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 8h.01"/></svg>';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
};
const numberOf = (question) => question.id.slice(1).replace("_", ".");
const letterOf = (group) => String.fromCharCode(65 + GROUPS.indexOf(group));

let current = "";
let saveTimer = 0;
const unsaved = new Set();

const savedPapers = globalThis.RPP_SAVED_PAPERS;
let writable = false;
let retrying;
let editingTitle = false;
let displayed;
const storageMessage = "Not saved. Browser storage is full or blocked, so download a copy.";
function showDeleted() {
  $("saved").textContent = "This paper was deleted in another tab. Save it as a new paper or download a copy.";
  $("recover").hidden = false;
  showNames();
}

async function openPaperList() {
  try {
    await savedPapers.open();
    writable = true;
  } catch {
    writable = false;
  }
  let paper;
  try {
    const papers = savedPapers.list();
    const recent = savedPapers.recent(papers, new URLSearchParams(location.search).has("resume")) ?? papers[0];
    if (recent) paper = savedPapers.get(recent.id);
  } catch {
    // The browser may block reads as well as writes.
  }
  show(paper ?? { id: "", title: "Untitled Research", venue: "arxiv", answers: {} });
}

async function addPaper(data) {
  $("layout").inert = true;
  try {
    const id = await savedPapers.create(data);
    writable = true;
    show(savedPapers.get(id));
    savedPapers.select(id);
  } catch {
    $("saved").textContent = storageMessage;
  } finally {
    $("layout").inert = false;
  }
}

function storedPaper() {
  try {
    return savedPapers.get(current);
  } catch {
    return undefined;
  }
}

function editedPaper(stored = storedPaper() ?? displayed) {
  const field = (id, value) => (unsaved.has(id) || !stored ? $(id).value : value);
  const answer = (id) => {
    const versions = stored?.versions?.[id] ?? [];
    let values;
    if (unsaved.has(id)) {
      const seen = new Set(displayed?.versions?.[id]?.map((v) => v.key));
      values = [$(id).value, ...versions.filter((v) => !seen.has(v.key)).map((v) => v.value)];
    } else values = versions.length ? versions.map((v) => v.value) : [stored?.answers?.[id] ?? ""];
    const distinct = [...new Set(values)];
    if (distinct.length === 1) return distinct[0];
    return [
      "Unresolved versions of this answer",
      ...distinct.map((v, i) => `Version ${i + 1}\n${v || "(Empty answer)"}`),
    ].join("\n\n");
  };
  return {
    title: field("title", stored?.title ?? ""),
    venue: field("venue", stored?.venue ?? "arxiv"),
    answers: Object.fromEntries(QUESTIONS.map(({ id }) => [id, answer(id)])),
  };
}

async function retryStorage() {
  try {
    const blank = await savedPapers.open();
    if (!current) {
      // An unreadable browser may have papers we cannot see.
      current = blank ?? (await savedPapers.create({ title: "Untitled Research" }));
      savedPapers.select(current);
    }
    writable = true;
    save();
  } catch {
    $("saved").textContent = storageMessage;
  } finally {
    retrying = undefined;
  }
}

function save() {
  clearTimeout(saveTimer);
  if (!writable) {
    $("saved").textContent = storageMessage;
    if (!retrying) retrying = retryStorage();
    return;
  }
  try {
    for (const field of unsaved) {
      const version = savedPapers.edit(
        current,
        field,
        $(field).value,
        displayed.versions?.[field],
        displayed.sourceRevisions?.[field],
      );
      if (!version) return showDeleted();
      if (field === "title" || field === "venue") displayed[field] = version.value;
      else {
        displayed.versions ??= {};
        displayed.versions[field] = [version];
        displayed.answers[field] = version.value;
      }
      unsaved.delete(field);
    }
    const paper = storedPaper();
    if (!paper) return showDeleted();
    show(paper);
    $("saved").textContent = "Saved";
  } catch {
    $("saved").textContent = storageMessage;
  }
}

function saveNow() {
  if (unsaved.size) save();
  return unsaved.size === 0;
}

async function saveBeforeSwitch() {
  if (saveNow()) return true;
  if (retrying) await retrying;
  return unsaved.size === 0;
}

function saveSoon(event) {
  if (event.target.id === "title") editingTitle = true;
  unsaved.add(event.target.id);
  $("saved").textContent = "";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 500);
  showProgress();
}

function showNames() {
  let papers = [];
  try {
    papers = savedPapers.list();
  } catch {
    if (displayed) papers = [displayed];
  }
  const options = papers.map(({ id, title }) =>
    el("option", { value: id, textContent: title, selected: id === current }),
  );
  if (!$("recover").hidden) {
    options.unshift(
      el("option", { value: current, textContent: `${displayed.title} (deleted)`, selected: true, disabled: true }),
    );
  }
  $("papers").replaceChildren(...options);
}

function showProgress() {
  const answered = (questions) => questions.filter(({ id }) => $(id).value.trim()).length;
  const done = answered(QUESTIONS);
  $("progress").textContent = `${done} of ${QUESTIONS.length} answered`;
  $("meter").style.width = `${(done / QUESTIONS.length) * 100}%`;
  PARTS.forEach((part, i) => {
    const questions = part.groups.flatMap((group) => group.questions);
    $(`count-${i}`).textContent = `${answered(questions)}/${questions.length}`;
  });
}

function showConflicts(paper) {
  const groups = [];
  for (const question of QUESTIONS) {
    const versions = paper.versions?.[question.id] ?? [];
    const choices = [...new Set(versions.map((v) => v.value))];
    $(question.id).readOnly = choices.length > 1;
    if (choices.length < 2) continue;
    const group = el(
      "fieldset",
      {},
      el("legend", { textContent: `Question ${numberOf(question)} · ${question.text}` }),
    );
    for (const [i, value] of choices.entries()) {
      const keep = () => {
        if (!saveNow()) return;
        try {
          if (!savedPapers.edit(paper.id, question.id, value, versions, paper.sourceRevisions?.[question.id]))
            return showDeleted();
          show(savedPapers.get(paper.id));
          $("saved").textContent = `Saved your choice for Question ${numberOf(question)}.`;
          $("saved").focus();
        } catch {
          $("saved").textContent = storageMessage;
        }
      };
      group.append(
        el(
          "div",
          { className: "version" },
          el("p", { textContent: value || "(Empty answer)" }),
          el("button", { className: "button", textContent: `Keep version ${i + 1}`, onclick: keep }),
        ),
      );
    }
    groups.push(group);
  }
  $("conflict-choices").replaceChildren(...groups);
  $("conflicts").hidden = !groups.length;
}

function show(paper) {
  if (current !== paper.id) editingTitle = false;
  displayed = paper;
  current = paper.id;
  if (!editingTitle) $("title").value = paper.title;
  $("venue").value = Object.hasOwn(VENUES, paper?.venue) ? paper.venue : "arxiv";
  for (const { id } of QUESTIONS) {
    const text = paper?.answers?.[id];
    $(id).value = typeof text === "string" ? text : "";
  }
  unsaved.clear();
  $("recover").hidden = true;
  showConflicts(paper);
  $("saved").textContent = writable ? "" : storageMessage;
  showNames();
  showProgress();
}

function openPart(index) {
  PARTS.forEach((_, i) => {
    $(`part-${i}`).hidden = i !== index;
    const tab = $(`tab-${i}`);
    tab.setAttribute("aria-selected", String(i === index));
    tab.tabIndex = i === index ? 0 : -1;
  });
  showGuide();
  $("next").hidden = index === PARTS.length - 1;
  $("next").onclick = () => {
    openPart(index + 1);
    $(`tab-${index + 1}`).focus();
  };
}

function showGuide(question) {
  $("guide").hidden = !question;
  $("layout").classList.toggle("open", Boolean(question));
  for (const { id } of QUESTIONS) $(`guide-${id}`).setAttribute("aria-expanded", String(id === question?.id));
  if (!question) return;
  $("guide").querySelector(".body").scrollTop = 0;
  $("guide").dataset.question = question.id;
  $("guide-number").textContent = numberOf(question);
  $("guide-question").textContent = question.text;
  $("guide-text").innerHTML = question.guide;
}
const isGuideOpen = () => !$("guide").hidden;

function questionField(question) {
  const guideButton = el("button", {
    id: `guide-${question.id}`,
    className: "ib",
    title: "Guidance",
    ariaLabel: `Guidance for ${numberOf(question)}`,
    innerHTML: INFO_ICON,
    onclick: () => {
      if (isGuideOpen() && $("guide").dataset.question === question.id) return showGuide();
      showGuide(question);
      $("guide-close").focus();
    },
  });
  guideButton.setAttribute("aria-controls", "guide");
  const label = el(
    "label",
    { htmlFor: question.id },
    el("span", { className: "n", textContent: numberOf(question) }),
    question.text,
  );
  return el(
    "div",
    { className: "question" },
    el("div", { className: "qtop" }, label, guideButton),
    el("textarea", {
      id: question.id,
      rows: 3,
      oninput: saveSoon,
      onfocus: () => {
        if (isGuideOpen()) showGuide(question);
      },
    }),
  );
}

function groupSection(group) {
  return el(
    "section",
    {},
    el("h2", { textContent: `${letterOf(group)}. ${group.title}` }),
    ...group.questions.map(questionField),
  );
}

function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = el("a", { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const answerText = (paper, { id }) => paper.answers[id].trim() || "(No answer yet)";

function asMarkdown(paper) {
  const lines = [`# ${paper.title}`, `Venue: ${VENUES[paper.venue]?.name ?? paper.venue}`];
  for (const part of PARTS) {
    lines.push(`## ${part.title}`);
    for (const group of part.groups) {
      lines.push(`### ${group.title}`);
      for (const question of group.questions)
        lines.push(`**${numberOf(question)} ${question.text}**`, answerText(paper, question));
    }
  }
  return `${lines.join("\n\n")}\n`;
}

function fillPrintView() {
  const paper = editedPaper();
  const questions = (part) => part.groups.flatMap((group) => group.questions);
  $("print").replaceChildren(
    el("h1", { textContent: paper.title }),
    ...PARTS.flatMap((part) => [
      el("h2", { textContent: part.title }),
      ...questions(part).flatMap((question) => [
        el("h3", { textContent: `${numberOf(question)} ${question.text}` }),
        el("p", { textContent: answerText(paper, question) }),
      ]),
    ]),
  );
}

async function importFile(event) {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file) return;
  let paper;
  try {
    paper = PAPER_FILE.read(JSON.parse(await file.text()));
  } catch {}
  if (!paper) alert("That file is not a questionnaire download.");
  else if (await saveBeforeSwitch()) addPaper({ ...paper, title: paper.title || "Imported paper" });
}

async function deletePaper() {
  if (!confirm(`Delete "${$("title").value}" from this browser? This cannot be undone.`)) return;
  $("layout").inert = true;
  try {
    await savedPapers.remove(current);
    clearTimeout(saveTimer);
    const paper = savedPapers.list()[0];
    show(savedPapers.get(paper.id));
    savedPapers.select(paper.id);
  } catch {
    $("saved").textContent = storageMessage;
  } finally {
    $("layout").inert = false;
  }
}

$("venue").append(...Object.entries(VENUES).map(([id, venue]) => el("option", { value: id, textContent: venue.name })));
$("tabs").append(
  ...PARTS.map((_, i) => {
    const tab = el(
      "button",
      {
        id: `tab-${i}`,
        role: "tab",
        onclick: () => openPart(i),
        onkeydown: (event) => {
          const last = PARTS.length - 1;
          const next = { ArrowRight: (i + 1) % PARTS.length, ArrowLeft: (i + last) % PARTS.length, Home: 0, End: last }[
            event.key
          ];
          if (next === undefined) return;
          event.preventDefault();
          openPart(next);
          $(`tab-${next}`).focus();
        },
      },
      `${TAB_NAMES[i]} `,
      el("span", { className: "count", id: `count-${i}` }),
    );
    tab.setAttribute("aria-controls", `part-${i}`);
    return tab;
  }),
);
$("parts").append(
  ...PARTS.map((part, i) => {
    const panel = el("div", { id: `part-${i}`, role: "tabpanel" }, ...part.groups.map(groupSection));
    panel.setAttribute("aria-labelledby", `tab-${i}`);
    return panel;
  }),
);

$("title").oninput = saveSoon;
$("title").onblur = () => {
  editingTitle = false;
  if (!unsaved.has("title") && displayed) $("title").value = displayed.title;
};
$("venue").oninput = saveSoon;
$("papers").onchange = async (event) => {
  const id = event.target.value;
  if (!(await saveBeforeSwitch())) return showNames();
  try {
    const paper = savedPapers.get(id);
    if (!paper) return showNames();
    show(paper);
    savedPapers.select(id);
  } catch {
    $("saved").textContent = storageMessage;
  }
};
$("new").onclick = async () => {
  const title = prompt("Working title")?.trim();
  if (title && (await saveBeforeSwitch())) addPaper({ title });
};
$("delete").onclick = deletePaper;
$("recover").onclick = () => addPaper(editedPaper());
$("import").onclick = () => $("file").click();
$("file").onchange = importFile;
function closeGuide() {
  const trigger = $(`guide-${$("guide").dataset.question}`);
  showGuide();
  trigger.focus();
}
$("guide-close").onclick = closeGuide;
$("json").onclick = () => {
  const paper = editedPaper();
  download(PAPER_FILE.fileName(paper, "json"), "application/json", JSON.stringify(PAPER_FILE.write(paper), null, 2));
};
$("markdown").onclick = () => {
  const paper = editedPaper();
  download(PAPER_FILE.fileName(paper, "md"), "text/markdown", asMarkdown(paper));
};
$("pdf").onclick = () => print();

addEventListener("beforeprint", fillPrintView);
addEventListener("pagehide", saveNow);
addEventListener("click", (event) => {
  const menu = document.querySelector(".download");
  if (menu.open && !menu.querySelector("summary").contains(event.target)) {
    menu.open = false;
    if (menu.contains(event.target)) menu.querySelector("summary").focus();
  }
});
addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const menu = document.querySelector(".download");
  if (menu.open) {
    menu.open = false;
    menu.querySelector("summary").focus();
  } else if (isGuideOpen()) closeGuide();
});
addEventListener("storage", async (event) => {
  if (event.key === "questionnaires" && writable) {
    try {
      await savedPapers.open();
    } catch {
      $("saved").textContent = storageMessage;
      return;
    }
  }
  const paper = storedPaper();
  if (paper && !unsaved.size) show(paper);
  else {
    showNames();
    if (!paper && writable) showDeleted();
  }
});

openPart(0);
$("layout").inert = true;
openPaperList().finally(() => {
  $("layout").inert = false;
});
