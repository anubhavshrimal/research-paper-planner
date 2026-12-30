import { expect } from "@playwright/test";
import { defaultTeam } from "../../server/team/team.ts";
import { DemoAgent } from "./agents.ts";
import { middle, runFeature } from "./feature.ts";

const crop = { width: 704, height: 426 };
await runFeature({
  id: "08-team",
  title: "Translation results",
  camera: { viewport: { width: 1000, height: 800 }, crop, output: { width: 1056, height: 640 } },
  track:
    "WEBVTT\n\n00:00:00.000 --> 00:00:02.650\nThe Team page lists the agent and model for each role. Choose Codex for Advisor 2.\n\n00:00:02.650 --> 00:00:08.500\nSet its model to GPT-6.3 Astra and save the new assignment.\n",
  harnesses(store) {
    const pool = { claude: new DemoAgent("claude"), codex: new DemoAgent("codex"), kiro: new DemoAgent("kiro") };
    const team = defaultTeam(["claude", "codex"]);
    for (const role of team) {
      const harness =
        role.id === "advisor-1" ? "kiro" : ["advisor-2", "moderator"].includes(role.id) ? "claude" : "codex";
      role.harness = harness;
      role.model = pool[harness].model.id;
      role.effort = "high";
    }
    store.writeSettings({ team, rules: { every: {}, venues: {} }, favourites: [] });
    return Object.values(pool);
  },
  async record({ page, store, shot }) {
    await page.locator(".side .pages").getByRole("button", { name: "Team", exact: true }).click();
    const roles = page.locator(".roles > .role");
    const field = page.getByRole("combobox", { name: "Harness for Advisor 2", exact: true });
    const model = page.getByLabel("Model for Advisor 2", { exact: true });
    const save = page.getByRole("button", { name: "Save", exact: true });
    await expect(field).toHaveValue("claude");
    const board = async () => {
      const first = await roles.first().boundingBox();
      const fourth = await roles.nth(3).boundingBox();
      if (!first || !fourth) throw Error("The first four roles must be visible.");
      const height = fourth.y + fourth.height - first.y;
      if (first.width > crop.width - 4 || height > crop.height - 4) throw Error("A role card falls outside the frame.");
      return { x: first.x + first.width / 2, y: first.y + height / 2 };
    };
    const inputFits = () =>
      roles.evaluateAll((cards) =>
        cards.slice(0, 4).every((card) =>
          [...card.querySelectorAll(".row input, .row select")].every((el) => {
            if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return false;
            const font = getComputedStyle(el);
            const context = document.createElement("canvas").getContext("2d")!;
            context.font = font.font;
            const select = el instanceof HTMLSelectElement;
            const name = select ? (el.selectedOptions[0]?.text ?? "") : el.value;
            const reserve = parseFloat(font.paddingLeft) + parseFloat(font.paddingRight) + (select ? 20 : 0);
            return context.measureText(name).width + reserve < el.getBoundingClientRect().width;
          }),
        ),
      );
    expect(await inputFits()).toBe(true);
    const header = await page.locator(".head").boundingBox();
    if (!header) throw Error("The Save button needs its Team heading.");
    const initial = await board();
    const headView = { x: initial.x, y: header.y - 20 + crop.height / 2 };
    const scroller = page.locator(".page");
    const showBoard = () =>
      scroller.evaluate((target, y) => target.scrollTo({ top: y, behavior: "instant" }), initial.y - headView.y);
    await showBoard();
    const fieldBox = await field.boundingBox();
    if (!fieldBox) throw Error("Advisor 2 needs an agent selector.");
    const arrow = { x: fieldBox.x + fieldBox.width - 16, y: fieldBox.y + fieldBox.height / 2 };
    const anchor = await board();
    await shot.frame(1.25, { x: arrow.x - 20, y: arrow.y + 30 }, { focus: anchor });
    await field.focus();
    await shot.frame(0.8, arrow, { focus: anchor, click: true });
    await field.selectOption("codex");
    await expect(model).toHaveValue("");
    await shot.frame(0.6, arrow, { focus: await board() });
    await model.click();
    const entry = await middle(model);
    await model.pressSequentially("gpt-6.3");
    await shot.frame(0.55, { x: entry.x + 37, y: entry.y + 14 }, { focus: await board() });
    await model.pressSequentially("-astra");
    await model.blur();
    await shot.frame(1.25, { x: entry.x + 37, y: entry.y + 14 }, { focus: await board() });
    // Cut between two complete views so a moving edge never crosses a word.
    await scroller.evaluate((target) => target.scrollTo({ top: 0, behavior: "instant" }));
    const savePos = await middle(save);
    await shot.frame(0.85, save, { focus: headView, click: true });
    await save.click();
    await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeVisible();
    await expect
      .poll(() => store.readSettings()?.team.find((r) => r.id === "advisor-2"))
      .toMatchObject({ harness: "codex", model: "gpt-6.3-astra" });
    await shot.frame(0.7, savePos, { focus: headView });
    await showBoard();
    const final = await model.boundingBox();
    if (!final) throw Error("The saved model must be visible.");
    expect(await inputFits()).toBe(true);
    await shot.frame(
      1.7,
      { x: final.x + final.width - 11, y: final.y + final.height - 6 },
      { focus: await board(), poster: true },
    );
    shot.loop(0.8);
  },
});
