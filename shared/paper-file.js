{
  const questionIds = globalThis.RPP_QUESTIONS.flatMap((part) =>
    part.groups.flatMap((group) => group.questions.map((question) => question.id)),
  );

  globalThis.RPP_PAPER_FILE = {
    fileName({ title }, end) {
      // Browsers and file systems do not take these characters, or a dot at either end.
      const clean = title.replace(/[\p{Cc}<>:"/\\|?*]+/gu, " ").replace(/\s+/g, " ");
      const name = [...clean]
        .slice(0, 60)
        .join("")
        .replace(/^[\s.]+|[\s.]+$/g, "");
      return `${name || "research_paper_questionnaire"}.${end}`;
    },

    write({ title, venue, answers }) {
      return {
        paperTitle: title,
        venue,
        answers: Object.fromEntries(questionIds.map((id) => [id, answers[id] ?? ""])),
        metadata: { exportDate: new Date().toISOString(), version: "2.0" },
      };
    },

    read(data) {
      if (!data?.answers || typeof data.answers !== "object") return undefined;
      const isAnswered = (id) => typeof data.answers[id] === "string" && data.answers[id].trim();
      return {
        title: typeof data.paperTitle === "string" ? data.paperTitle.trim() : "",
        venue: Object.hasOwn(globalThis.RPP_VENUES, data.venue) ? data.venue : undefined,
        answers: Object.fromEntries(questionIds.filter(isAnswered).map((id) => [id, data.answers[id]])),
      };
    },
  };
}
