import { readFileSync } from "node:fs";
import { z } from "zod";
import type { ShotId } from "./shots.ts";

export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Subject extends Rectangle {
  id: string;
  text: string;
  complete: boolean;
}

export interface GeometryFrame {
  frame: number;
  time: number;
  shot: ShotId;
  shotFrame: number;
  source: string;
  crop: Rectangle;
  pointer: { x: number; y: number };
  cursor: Rectangle;
  pressed: boolean;
  protected: Subject[];
}

/** Coordinates are in film pixels. */
export function assertCaptionClear(
  frame: GeometryFrame,
  crop: Rectangle,
  bands: readonly (Rectangle & { alpha: number; blurPx?: number })[],
  required: readonly string[] = [],
) {
  const contains = (a: Rectangle, b: Rectangle) =>
    b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height;
  const overlaps = (a: Rectangle, b: Rectangle) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const fail = (id: string, reason: string) => {
    throw new Error(`${frame.shot} frame ${frame.shotFrame}: ${id} ${reason}`);
  };
  if (!frame.protected.length) fail("caption", "has no visible subject");
  for (const id of required) {
    if (!frame.protected.some((subject) => subject.id === id && subject.complete && contains(crop, subject)))
      fail(id, "must be fully visible");
  }
  if (!contains(crop, frame.cursor)) fail("cursor", "is outside the crop");
  for (const subject of [...frame.protected, { id: "cursor", ...frame.cursor }]) {
    for (const band of bands) {
      if (!overlaps(subject, band)) continue;
      if (band.alpha > 0.15) fail(subject.id, "overlaps the shade");
      if ((band.blurPx ?? 0) > 0) fail(subject.id, "overlaps the blur");
    }
  }
}

const bounds = z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() });
const captionPlan = z.array(
  z
    .object({
      crop: bounds,
      bands: z
        .array(bounds.extend({ alpha: z.number().min(0).max(1), blurPx: z.number().nonnegative().optional() }))
        .min(1),
      required: z.array(z.string()).min(1),
    })
    .nullable(),
);

/** A null frame has no caption or shade. */
export function checkCaptionPlan(frames: GeometryFrame[], design: unknown) {
  const plan = captionPlan.parse(design);
  if (plan.length !== frames.length)
    throw new Error(`Caption plan has ${plan.length} frames; film has ${frames.length}.`);
  for (const [i, frame] of frames.entries()) {
    const layout = plan[i];
    if (layout) assertCaptionClear(frame, layout.crop, layout.bands, layout.required);
  }
}

if (import.meta.main) {
  const [, , geometry, plan] = process.argv;
  if (!geometry || !plan) throw new Error("Use node test/film/geometry.ts <geometry.json> <caption-plan.json>.");
  checkCaptionPlan(JSON.parse(readFileSync(geometry, "utf8")).frames, JSON.parse(readFileSync(plan, "utf8")));
}

// Measure the visible parts of elements in the browser.
export function captureSubjects(shot: ShotId): Subject[] {
  const subjects: Subject[] = [];
  const sample = (id: string, element?: Element | null, bounds?: DOMRect, text?: string) => {
    if (!element?.checkVisibility()) return;
    const box = bounds ?? element.getBoundingClientRect();
    let x = Math.max(0, box.left),
      y = Math.max(0, box.top);
    let right = Math.min(innerWidth, box.right),
      bottom = Math.min(innerHeight, box.bottom);
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const b = parent.getBoundingClientRect();
      if (style.overflowX !== "visible") {
        x = Math.max(x, b.left + parent.clientLeft);
        right = Math.min(right, b.left + parent.clientLeft + parent.clientWidth);
      }
      if (style.overflowY !== "visible") {
        y = Math.max(y, b.top + parent.clientTop);
        bottom = Math.min(bottom, b.top + parent.clientTop + parent.clientHeight);
      }
    }
    if (right <= x || bottom <= y) return;
    subjects.push({
      id,
      x,
      y,
      width: right - x,
      height: bottom - y,
      complete: x <= box.left + 1 && y <= box.top + 1 && right >= box.right - 1 && bottom >= box.bottom - 1,
      text: (text ?? element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 140),
    });
  };
  const elements = (css: string, root: ParentNode = document) => Array.from(root.querySelectorAll(css));
  const matching = (css: string, phrase: string, root: ParentNode = document) =>
    elements(css, root)
      .filter((el) => el.textContent?.includes(phrase))
      .at(-1);
  const textBounds = (el: Element) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect();
  };
  const words = (id: string, el?: Element | null) => {
    if (el) sample(id, el, textBounds(el));
  };
  const composer = (name: string, id: string) => {
    const area = document.querySelector(`textarea[aria-label="Message ${name}"]`);
    sample(`${id}-composer`, area, undefined, area?.getAttribute("aria-label") ?? "");
    sample(`${id}-model`, area?.closest("form")?.querySelector("button.model"));
  };
  if (shot === "01-questions") {
    words("question", document.querySelector("label[for=q1_1]"));
    const answer = document.querySelector<HTMLTextAreaElement>("#q1_1");
    sample("answer-box", answer, undefined, answer?.value);
    const guide = document.querySelector(".guidepanel .body");
    words("guidance", guide);
  }
  if (shot === "02-advisors") {
    for (const [i, phrase] of ["Lead with translation quality.", "Lead with the base model."].entries()) {
      const name = `Advisor ${i + 1}`,
        id = `advisor-${i + 1}`;
      const pane = elements(".talk .pane").find((el) => el.querySelector("header b")?.textContent === name);
      if (pane) words(`${id}-answer`, matching(".bubble [data-from]", phrase, pane));
      composer(name, id);
    }
    // Keep the sender visible until both advisors reply.
    if (!subjects.some((s) => s.id === "advisor-2-answer")) composer("Moderator", "sender");
  }
  if (shot === "03-answer") {
    for (const [i, option] of elements(".ask-card [role=radio]").entries()) {
      sample(`option-${i + 1}`, option);
      if (option.getAttribute("aria-checked") === "true") sample("picked-option", option);
    }
    composer("Moderator", "moderator");
    sample("use-answer", matching(".composer button", "Use this answer"));
    words("accepted-answer", document.querySelector(".line[open] .md"));
  }
  if (shot === "04-model") {
    composer("Moderator", "moderator");
    sample("model-menu", document.querySelector(".picker"));
    words("handoff", matching(".handoff, .divider, .change, .system", "moved from Claude Code to Codex"));
    words("new-reply", matching(".bubble [data-from]", "I have the earlier comparison"));
  }
  if (shot === "05-draft") {
    const pending = matching(".composer .chip", "Draft the paper");
    if (pending) {
      sample("draft-task", pending);
      composer("Writer", "writer");
      sample("start-draft", document.querySelector('.composer button[aria-label="Start"]'));
    }
    words("latex", document.querySelector(".filesource"));
  }
  if (shot === "06-pdf") {
    sample("build", matching(".pdfcard button", "Build the PDF"));
    const rebuild = matching(".sidehead button", "Rebuild");
    sample("rebuild", rebuild ?? matching(".pdfcard button", "Rebuild"));
    words(
      "build-status",
      document.querySelector(".buildstate details summary") ?? document.querySelector(".buildstate [role=status] p"),
    );
    const spans = ".textLayer span[role=presentation]";
    words("page-title", matching(spans, "Attention Is All You Need"));
    const second = document.querySelector('.pdfscroll .page[data-page-number="2"]');
    if (second) {
      const header = matching(spans, "Estimated training operations", second);
      const tableCaption = matching(spans, "Table 1:", second);
      const figureCaption = matching(spans, "Figure 1:", second);
      const text = elements(spans, second);
      const captionEnd = (first: Element) => {
        const i = text.indexOf(first);
        return text.slice(i).find((el) => /Table 2\./.test(el.textContent ?? "")) ?? first;
      };
      if (header && tableCaption && figureCaption) {
        const a = header.getBoundingClientRect(),
          b = captionEnd(tableCaption).getBoundingClientRect();
        const first = tableCaption.getBoundingClientRect(),
          fig = figureCaption.getBoundingClientRect();
        const left = Math.min(first.left, fig.left),
          right = Math.max(first.right, fig.right);
        // Include the table rules and plot axes.
        const top = a.top - a.height;
        sample(
          "results-table",
          second,
          new DOMRect(left, top, right - left, b.bottom - top),
          tableCaption.textContent ?? "",
        );
        const end = captionEnd(figureCaption).getBoundingClientRect();
        sample(
          "results-figure",
          second,
          new DOMRect(left, b.bottom, right - left, end.bottom - b.bottom),
          figureCaption.textContent ?? "",
        );
      }
    }
  }
  if (shot === "07-review") {
    const title = matching(".card.task h3", "Fresh review");
    words("fresh-review", title);
    sample("open-review", title?.closest(".task")?.querySelector("button"));
    const task = matching(".composer .chip", "Fresh review");
    if (task) {
      sample("review-task", task);
      sample("start-review", document.querySelector('.composer button[aria-label="Start"]'));
    }
    words("review", matching(".bubble [data-from]", "Clarity: 4/5. Evidence: 3/5."));
  }
  if (shot === "08-team") {
    for (const row of elements(".card.role .row").slice(0, 4)) {
      const name = row.querySelector<HTMLInputElement>("[aria-label=Name]");
      if (!name) continue;
      const key = name.value.toLowerCase().replaceAll(" ", "-");
      sample(`${key}-name`, name, undefined, name.value);
      const agent = row.querySelector<HTMLSelectElement>('select[aria-label^="Harness"]');
      sample(`${key}-agent`, agent, undefined, agent?.selectedOptions[0]?.text);
      const model = row.querySelector<HTMLInputElement>('input[aria-label^="Model"]');
      sample(`${key}-model`, model, undefined, model?.value);
    }
    words("appearance", document.querySelector(".at-team h1, .talk h1"));
  }
  return subjects;
}
