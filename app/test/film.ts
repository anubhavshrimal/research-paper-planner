import { mkdtempSync, readFileSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { createApp } from "../server/http/app.ts";
import { findEngine } from "../server/paper/latex.ts";
import { Store } from "../server/paper/store.ts";
import { defaultTeam } from "../server/team/team.ts";
import { DemoAgent } from "./film/agents.ts";
import { daytimeZone } from "./film/daytime.ts";
import { Recorder, screen } from "./film/record.ts";
import { SHOTS } from "./film/shots.ts";
import { useTool } from "./helpers.ts";

const [onlyTheme, from] = process.argv.slice(2);
const firstShot = from ? SHOTS.findIndex((shot) => shot.id === from) : 0;
if (firstShot < 0 || (onlyTheme && !["light", "dark"].includes(onlyTheme))) {
  throw new Error("Use [light|dark] [first shot id].");
}
const engine = await findEngine();
if (!engine) throw new Error("Install latexmk, Tectonic with its packages, or the texlive/texlive Docker image.");
const work = mkdtempSync(join(tmpdir(), "rpp-film-"));
process.env.PORT = "0";
process.env.RPP_HOME = work;
const browser = await chromium.launch();

const response1 =
  "**Lead with translation quality.** The big Transformer reaches 28.4 BLEU on WMT 2014 English-to-German. The best earlier ensemble in Table 2 scores 26.36. That comparison uses the same translation test.";
const response2 =
  "**Lead with the base model.** Its 27.3 BLEU cost an estimated 3.3 × 10¹⁸ training operations. Single-model ConvS2S scored 25.16 BLEU at 9.6 × 10¹⁸ operations on the same task. Table 2 supports a claim about both quality and cost.";
const synthesis =
  "**My recommendation:** Open with the big model’s translation result. Compare the base model’s cost with single-model ConvS2S in the next paragraph. Name the model each time so readers can tell which run supplied each number.";
const review =
  "**Strength.** The opening identifies the model, language pair and test score. Table 2 supports that comparison.\n\n**Weakness.** The big Transformer costs more to train than single-model ConvS2S on English-to-German. Which baseline supports the cost claim?\n\n**Clarity: 4/5. Evidence: 3/5.** Name the baseline in the cost sentence.";

async function record(theme: "light" | "dark") {
  const context = await browser.newContext({
    viewport: screen,
    deviceScaleFactor: 2,
    colorScheme: theme,
    timezoneId: daytimeZone(),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  const claude = new DemoAgent("claude"),
    codex = new DemoAgent("codex"),
    kiro = new DemoAgent("kiro");
  const store = new Store(join(work, theme));
  const team = defaultTeam(["claude", "codex", "kiro"]).map((role) => {
    const harness = role.id === "advisor-1" ? "kiro" : role.harness;
    return { ...role, harness, model: (harness === "kiro" ? kiro : harness === "codex" ? codex : claude).model.id };
  });
  store.writeSettings({ team, rules: { every: {}, venues: {} }, favourites: [] });
  const app = createApp({ store, harnesses: [claude, codex, kiro] });
  try {
    const project = store.addExample(),
      id = project.id;
    const main = app.room.threads.list(id).find((t) => t.main)!;
    const thread = app.room.threads.fork(id, main.id, { title: "Translation results" });
    const proposal = project.proposals.find((p) => p.questionId === "q2_12" && p.status === "open");
    const quality = proposal?.options.find((o) => o.from === "advisor-1")?.text;
    const cost = proposal?.options.find((o) => o.from === "advisor-2")?.text;
    if (!quality || !cost) throw new Error("The example needs both opening sentences for question 2.12.");
    const paths = ["paper/sections/introduction.tex", "paper/sections/experiments.tex"];
    const sections = paths.map((path) => ({ path, text: readFileSync(store.filePath(id, path), "utf8") }));
    for (const path of [...paths, "build/paper.pdf", "build/result.json"]) unlinkSync(store.writePath(id, path));
    const port = await app.listen(0);
    await page.goto(`http://127.0.0.1:${port}/?key=${app.key}#/${id}/room/${main.id}`);
    const reel = new Recorder(page, await context.newPage(), work, theme, firstShot);
    await reel.ready();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const nav = (name: string) => page.locator(".side .pages").getByRole("button", { name: new RegExp(`^${name}`) });
    const room = page.locator(".talk");
    const panel = page.locator(".panel");
    const box = (label: string) => page.getByRole("textbox", { name: `Message ${label}` }).first();
    const split = button("Side by side"),
      chat = button("Chat");
    const setSplit = async (want: boolean) => {
      if ((await split.getAttribute("aria-pressed")) !== String(want)) await (want ? split : chat).click();
    };
    const closePanel = async () => {
      const control = room.getByRole("button", { name: "Side panel", exact: true });
      if ((await control.getAttribute("aria-pressed")) === "true") await control.click();
    };
    const setMainView = async () => {
      await button(main.title).click();
      await setSplit(true);
      await closePanel();
      await button("Moderator below").click();
      const fold = room.getByRole("button", { name: "Fold", exact: true });
      if (await fold.count()) await fold.first().click();
      await expect(room.locator(".pane .bubble").first()).toBeVisible();
    };
    const divider = page.getByRole("separator", { name: "Resize the side panel" });
    await box("Moderator").waitFor();
    if (await divider.count()) {
      const b = await divider.boundingBox();
      if (b) {
        await page.mouse.move(b.x + 2, b.y + 150);
        await page.mouse.down();
        await page.mouse.move(820, b.y + 150, { steps: 12 });
        await page.mouse.up();
      }
    }
    await setMainView();
    await reel.scene("01-questions", async () => {
      await reel.click(nav("Questions"));
      const guide = button("Guidance for 1.1");
      await guide.waitFor();
      await reel.hold(0.38);
      await reel.click(guide);
      await page.getByRole("heading", { name: "Defining Your Central Problem" }).waitFor();
    });

    await button(thread.title).click();
    await setSplit(true);
    await closePanel();
    await button("Moderator below").click();
    kiro.script = () => response1;
    codex.script = () => response2;
    claude.script = async (turn) => {
      await Promise.all(
        ["advisor-1", "advisor-2"].map((teammate) =>
          useTool(turn, "ask_teammate", { teammate, message: "Which result belongs in the opening?" }),
        ),
      );
      return synthesis;
    };
    await reel.scene("02-advisors", async () => {
      const moderator = box("Moderator");
      await reel.type(moderator, "Which result belongs in the opening?");
      await reel.hold(0.24);
      await reel.click(moderator.locator("..").getByRole("button", { name: "Send", exact: true }));
      await expect(room.getByText("My recommendation:", { exact: true }).last()).toBeVisible();
      await expect(room.getByText("Lead with translation quality.", { exact: true }).first()).toBeVisible();
      const answer = room
        .locator(".pane .bubble [data-from]")
        .filter({ hasText: "Lead with translation quality." })
        .first();
      await reel.parkBeside(answer, "above-left");
      expect(kiro.turns.at(-1)?.model).toBe(kiro.model.id);
      expect(codex.turns.at(-1)?.model).toBe(codex.model.id);
    });

    await setSplit(false);
    await room.getByRole("tab", { name: "Moderator", exact: true }).click();
    claude.script = async (turn) => {
      await useTool(turn, "propose_answer", {
        question_id: "q2_12",
        text: quality,
        alternatives: [{ from: "advisor-2", text: cost }],
        reason: "Vaswani et al., Table 2.",
      });
      return "Choose the sentence to keep in your plan.";
    };
    await box("Moderator").fill("Suggest the two openings.");
    await box("Moderator").press("Enter");
    const card = room.getByRole("region", { name: "Suggested answers" });
    await card.waitFor();
    await reel.scene("03-answer", async () => {
      await reel.click(card.getByRole("radio", { name: /28\.4/ }));
      await reel.hold(3.6);
      reel.poster();
      await reel.click(button("Use this answer"));
      await expect.poll(() => store.get(id).answers.q2_12?.text).toBe(quality);
      const saved = room.locator(".line").filter({ hasText: "accepted" }).last();
      await reel.click(saved.locator("summary"));
      await expect(saved).toContainText(quality);
    });

    await reel.scene("04-model", async () => {
      const model = room.locator(".model").first();
      await reel.click(model);
      const picker = page.getByRole("dialog", { name: "Model for Moderator" });
      await reel.click(picker.getByRole("button", { name: "Codex", exact: true }));
      const choice = picker.getByRole("button", { name: /^GPT-6\.3 Astra Codex/ });
      await choice.waitFor();
      await reel.focus(picker);
      await reel.hold(1.25);
      reel.poster();
      await reel.click(choice);
      await expect(model).toContainText(codex.model.name);
      codex.script = () =>
        "I have the earlier comparison. I’ll keep the big model’s translation result in the opening.";
      const moderator = box("Moderator");
      await moderator.fill("Keep that choice.");
      await moderator.press("Enter");
      const reply = room.getByText(/I have the earlier comparison/);
      await reply.waitFor();
      await reply.scrollIntoViewIfNeeded();
      await expect(room.getByText(/moved from Claude Code to Codex/).last()).toBeInViewport();
      await expect(reply).toBeInViewport();
      expect(codex.turns.at(-1)?.prompt).toContain(quality);
    });

    const prepTask = async (title: string) => {
      await nav("Tasks").click();
      const item = page.locator(".card.task").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
      const open = item.getByRole("button", { name: "Open", exact: true });
      await open.scrollIntoViewIfNeeded();
      return open;
    };
    const start = page.locator(".composer").getByRole("button", { name: "Start", exact: true });
    const draft = await prepTask("Draft the paper");
    claude.script = (turn) => {
      if (turn.context.role.kind !== "writer") throw new Error("The draft task must go to the writer.");
      for (const section of sections) store.write(id, section.path, section.text);
      return "Drafted [introduction.tex](paper/sections/introduction.tex) and [experiments.tex](paper/sections/experiments.tex) from your accepted answers. The opening reports the big model’s translation score; the results compare training costs.";
    };
    await reel.scene("05-draft", async () => {
      await reel.click(draft);
      await start.waitFor();
      await reel.hold(0.4);
      await reel.click(start);
      const file = panel.locator("[data-file='paper/sections/introduction.tex']").last();
      await file.waitFor();
      await reel.hold(0.6);
      await reel.click(file);
      await panel
        .locator(".filesource")
        .getByText(/The big Transformer scored 28\.4 BLEU/)
        .waitFor();
    });

    await nav("Files").click();
    const build = page.locator(".pdfcard").getByRole("button", { name: "Build the PDF" });
    await expect(build).toBeEnabled();
    await reel.scene("06-pdf", async () => {
      await reel.click(build);
      await page.getByRole("button", { name: "Stop", exact: true }).waitFor();
      await reel.hold(0.45);
      const pdf = page.locator(".pdfscroll");
      await pdf.locator(".page canvas").first().waitFor({ timeout: 120000 });
      await pdf.locator(".textLayer span").first().waitFor({ timeout: 25000 });
      expect(app.room.builds.state(id).last).toMatchObject({ status: "done", engine: engine!.id, pages: 2 });
      await reel.hold(3.2);
      const viewport = await pdf.boundingBox();
      if (!viewport) throw Error("The PDF viewer is off screen");
      const travel = await pdf.evaluate((scroll) => {
        const second = scroll.querySelectorAll<HTMLElement>(".page")[1];
        if (!second) throw new Error("The PDF must have a results page.");
        return Math.max(
          0,
          Math.min(scroll.scrollHeight - scroll.clientHeight, second.offsetTop + second.offsetHeight * 0.1),
        );
      });
      await reel.scroll(pdf, travel, 2.8);
      const table = pdf
        .locator(".textLayer")
        .getByText(/Table 1:/)
        .last();
      const figure = pdf
        .locator(".textLayer")
        .getByText(/Figure 1:/)
        .last();

      await expect(table).toBeInViewport();
      await expect(figure).toBeInViewport();
      const tableBox = await table.boundingBox(),
        figureBox = await figure.boundingBox();
      if (!tableBox || !figureBox) throw Error("The results floats are missing.");
      await reel.pointAt({ x: Math.min(tableBox.x, figureBox.x) - 14, y: (tableBox.y + figureBox.y) / 2 });
      reel.poster();
      await reel.hold(3);
    });

    const fresh = await prepTask("Fresh review");
    claude.script = () => review;
    codex.script = () =>
      "**Strength.** The paper names both translation tasks. **Weakness.** The encoder can train in parallel, but the decoder still generates one token at a time. **Precision: 3/5.** Limit the parallelism claim to training. (Sections 3.1 and 4.)";
    await reel.scene("07-review", async () => {
      const choose = fresh.locator("..").getByRole("button", { name: "Choose where: Open", exact: true });
      await reel.click(choose);
      await reel.click(page.getByRole("menuitem", { name: /New conversation/ }));
      await closePanel();
      await start.waitFor();
      await reel.hold(0.5);
      await reel.click(start);
      const verdict = page.getByText("Clarity: 4/5. Evidence: 3/5.", { exact: true }).last();
      await verdict.waitFor();
      await reel.parkBeside(
        room.locator(".bubble [data-from]").filter({ hasText: "Clarity: 4/5. Evidence: 3/5." }).last(),
        "right",
      );
    });
    await nav("Team").click();
    await page.getByRole("heading", { name: "Team", exact: true }).waitFor();
    const teamModel = page.getByLabel("Model for Advisor 2", { exact: true });
    await expect(teamModel).toHaveValue("gpt-6.3-astra");
    const modelFields = page.locator('input[aria-label^="Model for "]');
    await expect
      .poll(() =>
        modelFields.evaluateAll((fields) =>
          fields.every((n) => {
            if (!(n instanceof HTMLInputElement)) return false;
            const css = getComputedStyle(n),
              context = document.createElement("canvas").getContext("2d")!;
            context.font = css.font;
            return (
              context.measureText(n.value).width <=
              n.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - 14
            );
          }),
        ),
      )
      .toBe(true);
    await reel.scene("08-team", async () => {
      await reel.hold(2.15);
      await reel.appearance();
      reel.poster();
      await reel.hold(3.35);
      reel.loop();
    });
    expect(errors).toEqual([]);
    reel.finish();
  } finally {
    await context.close();
    await app.close();
  }
}
try {
  for (const theme of ["light", "dark"] as const) if (!onlyTheme || onlyTheme === theme) await record(theme);
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
