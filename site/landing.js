function showStartLink() {
  const link = document.getElementById("start");
  const papers = globalThis.RPP_SAVED_PAPERS;
  let paper;
  try {
    paper = papers.recent(papers.list(), true);
  } catch {
    // The questionnaire can still be used when browser storage is blocked.
  }
  link.href = paper ? "questionnaire.html?resume" : "questionnaire.html";
  link.textContent = paper ? `Continue with ${paper.title}` : "Open the questionnaire";
}

addEventListener("pageshow", showStartLink);
addEventListener("storage", showStartLink);
