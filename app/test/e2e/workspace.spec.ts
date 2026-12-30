import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { useTool } from "../helpers.ts";
import { expect, test } from "./fixtures.ts";

test("a paper is created, its answers save, and guidance opens beside them", async ({ planner, page }) => {
  await page.getByRole("textbox", { name: "Working title" }).fill("Night birds");
  await page.getByRole("combobox", { name: "Venue" }).selectOption("acl");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { name: "Files" })).toBeVisible();
  planner.id = planner.app.store.list()[0]?.id ?? "";
  expect(planner.project).toMatchObject({ title: "Night birds", venue: "acl" });
  await planner.goto("questions");
  await page.getByRole("textbox", { name: /^1\.1\D/ }).fill("Birds are hard to hear");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: /^1\.1\D/ })).toHaveValue("Birds are hard to hear");
  await page.getByRole("button", { name: "Guidance for 1.1", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Defining Your Central Problem" })).toBeVisible();
  await page.getByRole("tab", { name: /^Final checks/ }).click();
  await expect(page.getByRole("textbox", { name: /^3\.1\D/ })).toBeVisible();
});

test("a paper in an unknown format is named on the start page and does not stop the others", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  const folder = join(planner.app.store.home, "projects", "older-paper");
  mkdirSync(folder);
  writeFileSync(join(folder, "project.json"), JSON.stringify({ title: "Older", answers: {} }));
  await page.goto(`${planner.url}/#/`);
  await expect(page.getByRole("button", { name: /^Bird calls/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Papers this version cannot open" })).toBeVisible();
  await expect(page.getByText(folder)).toBeVisible();
  await page.goto(`${planner.url}/#/older-paper/room`);
  await expect(page.getByText(/cannot open this paper/).first()).toBeVisible();
  await page.getByRole("link", { name: "All papers" }).click();
  await expect(page.getByRole("button", { name: /^Bird calls/ })).toBeVisible();
});

test("the example opens, and papers are duplicated and deleted", async ({ planner, page }) => {
  await page.getByRole("button", { name: "Open the example" }).click();
  await expect(planner.box("Moderator")).toBeVisible();
  await page.getByRole("link", { name: "All papers" }).click();
  await page.getByRole("button", { name: /^Duplicate/ }).click();
  await expect(page.getByRole("button", { name: /^Delete/ })).toHaveCount(2);
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /^Delete.*copy/ }).click();
  await expect(page.getByRole("button", { name: /^Delete/ })).toHaveCount(1);
});

test("side panel tabs open and close", async ({ planner, page }) => {
  await planner.openPaper();
  const tabs = planner.panel.getByRole("tab").filter({ hasText: /Questions|Files|Side chat/ });
  const add = async (name: RegExp) => {
    await page.getByRole("button", { name: "Add a tab" }).click();
    await page.getByRole("menuitem", { name }).click();
  };
  await add(/^Files/);
  await add(/^New side chat/);
  await expect(tabs).toHaveText(["Questions", "Files", "Side chat"]);
  await tabs.nth(1).click();
  const cross = page.getByRole("button", { name: "Close Files", exact: true });
  await page.mouse.move(400, 400);
  await expect(cross).toHaveCSS("opacity", "0");
  await tabs.nth(1).hover();
  await expect(cross).toHaveCSS("opacity", "1");
  await cross.click();
  await expect(tabs).toHaveText(["Questions", "Side chat"]);
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await tabs.nth(1).hover();
  await page.getByRole("button", { name: "Close Side chat", exact: true }).click();
  await expect.poll(() => planner.threads().length).toBe(1);
  await page.getByRole("button", { name: "Close Questions", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(planner.panel).toHaveCount(0);
});

test("conversations are renamed, forked, settled, and made the main thread", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.say("hello");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  const more = async (title: string, item: string) => {
    await planner.row(title).click({ button: "right" });
    await page.getByRole("menuitem", { name: item }).click();
  };
  await more("Main thread", "Fork");
  await expect(planner.row("Main thread (fork)")).toBeVisible();
  await more("Main thread (fork)", "Rename…");
  await page.getByRole("textbox", { name: "Conversation name" }).fill("Second try");
  await page.keyboard.press("Enter");
  await more("Second try", "Make this the main thread");
  await expect(planner.row("Second try").locator(".maintag")).toBeVisible();
  await more("Main thread", "Settle");
  await expect(page.getByRole("button", { name: /^Settled/ })).toContainText("1");
  await page.getByRole("button", { name: /^Settled/ }).click();
  await more("Main thread", "Un-settle");
  await expect(page.getByRole("button", { name: /^Settled/ })).toHaveCount(0);
});

test("panes are resized, moved and remembered", async ({ planner, page }) => {
  await planner.openPaper();
  await page.getByRole("button", { name: "Side by side", exact: true }).click();
  const names = page.locator(".pane > header b");
  await expect(names).toHaveText(["Moderator", "Advisor 1", "Advisor 2"]);
  await page.getByRole("button", { name: "Move Advisor 2" }).click();
  await page.getByRole("menuitem", { name: "Move left" }).click();
  await expect(names).toHaveText(["Moderator", "Advisor 2", "Advisor 1"]);
  const first = page.locator(".pane").first();
  const before = (await first.boundingBox())?.width ?? 0;
  await page.getByRole("separator", { name: "Resize the columns" }).first().focus();
  await page.keyboard.press("ArrowRight");
  expect((await first.boundingBox())?.width ?? 0).toBeGreaterThan(before);
  await page.reload();
  await expect(names).toHaveText(["Moderator", "Advisor 2", "Advisor 1"]);
});

test("files are added and shown by kind", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("files");
  await page.locator("input[type=file]").setInputFiles([
    { name: "results.csv", mimeType: "text/csv", buffer: Buffer.from("site,rate\nroad,3.3\n") },
    { name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("# My notes") },
  ]);
  await page.getByRole("button", { name: "results.csv" }).click();
  await expect(page.getByRole("cell", { name: "3.3" })).toBeVisible();
  await page.getByRole("button", { name: "notes.md" }).click();
  await expect(page.getByRole("heading", { name: "My notes" })).toBeVisible();
  await page.getByRole("button", { name: "Source" }).click();
  await expect(page.getByText("# My notes")).toBeVisible();
});

test("rules and the team are saved", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("guides");
  await page.getByRole("textbox", { name: "Your rules: General writing, Every paper" }).fill("Use British spelling.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".levels").getByText("Use British spelling.")).toBeVisible();
  await planner.goto("team");
  await page.getByRole("button", { name: "Add an advisor" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  const settings = JSON.parse(readFileSync(`${planner.app.store.home}/settings.json`, "utf8")) as {
    team: { id: string }[];
    rules: { every: { general: string } };
  };
  expect(settings.team.map((r) => r.id)).toContain("advisor-3");
  expect(settings.rules.every.general).toBe("Use British spelling.");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 800 } });
  test("nothing is wider than the screen", async ({ planner, page }) => {
    await planner.openExample();
    for (const name of ["room", "questions", "files", "tasks", "guides", "team"]) {
      await planner.goto(name);
      await expect(page.locator(`.at-${name}`)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
  });
});

for (const [width, height] of [
  [390, 844],
  [360, 640],
] as const)
  test(`every page and the title are in view on a ${width} × ${height} screen`, async ({ planner, page }) => {
    await page.setViewportSize({ width, height });
    await planner.openPaper("Hearing birds in cities at night with cheap microphones and a small network");
    const title = page.getByRole("textbox", { name: "Paper title" });
    await expect(title).toBeInViewport({ ratio: 1 });
    const lines = await title.evaluate((e) => {
      const { lineHeight, paddingTop } = getComputedStyle(e);
      return (e.clientHeight - Number.parseFloat(paddingTop)) / Number.parseFloat(lineHeight);
    });
    expect(Math.abs(lines - 2)).toBeLessThan(0.06);
    for (const name of ["Questions", "Files", "Tasks", "Guides", "Team"])
      await expect(page.locator(".pages").getByRole("button", { name })).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".side").getByRole("button", { name: "Main thread" })).toBeInViewport();
  });

test("teammates who need permission are in view on a phone", async ({ planner, page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await planner.openPaper();
  const tab = (name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
  await tab("Reviewer 2").click();
  await expect(tab("Reviewer 2")).toBeInViewport({ ratio: 1 });
  planner.claude.script = async (turn) => String(await turn.approve({ title: "Run a command", detail: "make" }));
  for (const name of ["Citation expert", "Writer"]) {
    await tab(name).click();
    await planner.say("build", name);
    await expect(page.getByRole("alertdialog")).toBeVisible();
  }
  await tab("Moderator").click();
  for (const name of ["Citation expert", "Writer"]) {
    const isOnTop = await tab(name).evaluate((e) => {
      const { left, right, top, bottom } = e.getBoundingClientRect();
      return [left + 5, right - 12].every((x) => e.contains(document.elementFromPoint(x, (top + bottom) / 2)));
    });
    expect(isOnTop, name).toBe(true);
  }
});

test("a side chat fits a narrow phone", async ({ planner, page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await planner.openPaper();
  await planner.pickTask("Read my material", /side chat/i);
  await expect(planner.panel.getByRole("button", { name: "Start", exact: true })).toBeInViewport({ ratio: 1 });
  expect((await planner.panel.boundingBox())?.width).toBe(360);
});

test("the tabs of the questions stay at the top of the page", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("questions");
  await page.getByRole("textbox", { name: /^1\.9\D/ }).scrollIntoViewIfNeeded();
  const top = (selector: string) => page.locator(selector).evaluate((e) => e.getBoundingClientRect().top);
  expect(await top(".tabs")).toBe(await top(".withguide > .column"));
});

test("the title and venue change in the sidebar, and the guides follow", async ({ planner, page }) => {
  await planner.openPaper();
  await page.getByRole("textbox", { name: "Paper title" }).fill("Night birds");
  await page.keyboard.press("Enter");
  await page.getByRole("combobox", { name: "Venue" }).selectOption("acl");
  await expect.poll(() => [planner.project.title, planner.project.venue]).toEqual(["Night birds", "acl"]);
  await planner.goto("guides");
  await expect(page.getByRole("button", { name: "ACL papers" })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "Venue", exact: true }).click();
  await expect(page.locator(".levels").getByRole("heading", { name: /^ACL/ })).toBeVisible();
});

test("rules for one venue and for one paper stay where they belong, and can be reset", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("guides");
  const add = async (level: string, rule: string) => {
    await page.getByRole("button", { name: level }).click();
    await page.getByRole("textbox", { name: /^Your rules: General writing/ }).fill(rule);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(".levels").getByText(rule)).toBeVisible();
  };
  await add("NeurIPS papers", "Nine pages.");
  await add("This paper", "Say GOLDCREST.");
  expect(planner.project.rules).toEqual({ general: "Say GOLDCREST." });
  expect(planner.app.store.readSettings()?.rules).toEqual({
    every: {},
    venues: { neurips: { general: "Nine pages." } },
  });
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Reset this level" }).click();
  await expect(page.locator(".levels").getByText("Say GOLDCREST.")).toHaveCount(0);
  expect(planner.project.rules).toEqual({});
});

test("a teammate's agent, model, effort and instructions are used from the next message", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("team");
  await page.getByRole("combobox", { name: "Harness for Moderator" }).selectOption("codex");
  await page.getByRole("combobox", { name: "Model for Moderator" }).fill("small");
  await page.getByRole("combobox", { name: "Effort for Moderator" }).selectOption("high");
  await page.getByText("Your instructions for Moderator").click();
  await page.getByRole("textbox", { name: "Instructions for Moderator" }).fill("Be blunt.");
  await page.getByRole("button", { name: "Remove Advisor 2" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  await planner.goto("room");
  await expect(page.getByRole("tab", { name: "Advisor 2" })).toHaveCount(0);
  await planner.say("hi");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  const [turn] = planner.codex.turns;
  expect(turn).toMatchObject({ model: "small", effort: "high" });
  expect(turn?.system).toContain("Be blunt.");
});

test("a decision shows beside the chat, and the author can remove it", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = async (turn) => {
    await useTool(turn, "record_decision", { decision: "Call it GOLDCREST" });
    return "Noted.";
  };
  await planner.say("the name is GOLDCREST");
  const line = planner.panel.getByRole("listitem").filter({ hasText: "Call it GOLDCREST" });
  await expect(line).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await line.getByRole("button", { name: "Remove" }).click();
  await expect(line).toHaveCount(0);
  expect(planner.project.decisions).toEqual([]);
});

test("the paper checks are listed, and files can be dropped on the page", async ({ planner, page }) => {
  await planner.openExample();
  planner.app.store.write(planner.id, "paper/sections/method.tex", "\\placeholder{one} and \\placeholder{two}");
  planner.app.room.chats.projectChanged(planner.id);
  await planner.goto("files");
  await expect(page.locator(".checks")).toContainText("sections/method.tex has 2 placeholder values");
  await expect(page.getByText("in your own editor, or ask the writer")).toBeVisible();
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["dropped"], "dropped.txt"));
    return transfer;
  });
  await page.locator(".drop").dispatchEvent("drop", { dataTransfer: data });
  await page.getByRole("button", { name: "dropped.txt" }).click();
  await expect(page.locator(".filesource")).toContainText("dropped");
});

test("a side chat becomes its own conversation, and conversations are deleted", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.say("hello");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  for (const title of ["Keep", "Drop"])
    planner.app.room.threads.fork(planner.id, planner.threads()[0]?.id ?? "", { side: true, title });
  const more = async (title: string, item: string) => {
    await planner.row(title).click({ button: "right" });
    await page.getByRole("menuitem", { name: item }).click();
  };
  await expect(planner.row("Keep")).toHaveClass(/child/);
  await more("Keep", "Keep as its own conversation");
  await expect(planner.row("Keep")).not.toHaveClass(/child/);
  page.on("dialog", (d) => d.accept());
  await more("Drop", "Delete…");
  await expect(planner.row("Drop")).toHaveCount(0);
  expect(
    planner
      .threads()
      .map((t) => t.title)
      .sort(),
  ).toEqual(["Keep", "Main thread"]);
});

test("the page says when the app has stopped", async ({ planner, page }) => {
  await planner.openPaper();
  planner.app.close();
  await expect(page.getByText("The app is not responding.")).toBeVisible();
});
