import type { Page } from "@playwright/test";
import type { Proposal } from "../../model.ts";
import type { Planner } from "./fixtures.ts";
import { expect, hold, test } from "./fixtures.ts";

const REPLY = /my reply to your suggested answers for question (q\d_\d)/;
const card = (page: Page) => page.getByRole("region", { name: "Suggested answers" });
const send = (page: Page) => page.getByRole("button", { name: "Send", exact: true });
const suggestion = (page: Page, questionId: string) =>
  page
    .locator(".question")
    .filter({ has: page.locator(`#${questionId}`) })
    .locator(".suggestion");
const change = (planner: Planner, edit: (proposals: Proposal[]) => Proposal[]) => {
  const { project } = planner;
  project.proposals = edit(project.proposals);
  planner.app.store.save(project);
  planner.app.room.chats.projectChanged(planner.id);
};

let turn = 0;
/** As the moderator does it: a new suggestion replaces one that waits for the same question. */
function propose(planner: Planner, questionId: string, text: string) {
  turn += 1;
  const proposal: Proposal = {
    id: crypto.randomUUID(),
    questionId,
    text,
    reason: "",
    options: [{ from: "moderator", text }],
    many: false,
    by: "moderator",
    at: new Date(Date.UTC(2026, 0, 1, 0, turn)).toISOString(),
    status: "open",
    threadId: planner.threads()[0]!.id,
    turn: `turn-${turn}`,
  };
  change(planner, (all) => [...all.filter((p) => p.questionId !== questionId || p.status !== "open"), proposal]);
}
const answer = (planner: Planner, questionId: string) =>
  change(planner, (all) => all.map((p) => (p.questionId === questionId ? { ...p, status: "accepted" } : p)));

async function lastMessage(planner: Planner, count: number) {
  await expect.poll(() => planner.claude.turns.length).toBe(count);
  const { prompt } = planner.claude.turns.at(-1)!;
  return { about: REPLY.exec(prompt)?.[1] ?? "", prompt };
}

test("what the author wrote on a suggestion that was replaced goes to the message box", async ({ planner, page }) => {
  await planner.openPaper();
  propose(planner, "q1_1", "First wording");
  await expect(card(page)).toContainText("First wording");
  await planner.box("Moderator").fill("already typed");
  await planner.goto("questions");
  const first = suggestion(page, "q1_1");
  await first.getByRole("button", { name: "Edit this wording" }).click();
  await first.getByRole("textbox", { name: "Your wording" }).fill("My own observation");
  await first.getByRole("button", { name: "Done" }).click();
  await first.getByRole("textbox", { name: "Note for the moderator" }).fill("Include the August sample");
  propose(planner, "q1_1", "Second wording");
  await expect(first).toContainText("Second wording");
  await expect(first.getByRole("textbox", { name: "Note for the moderator" })).toHaveValue("");
  await planner.goto("room");
  const text =
    "My wording for 1.1: My own observation\n\nAbout 1.1: Include the August sample\n\nAbout 1.1: already typed";
  await expect(planner.box("Moderator")).toHaveValue(text);
  await page.reload();
  await expect(card(page)).toContainText("Second wording");
  await expect(planner.box("Moderator")).toHaveValue(text);
  await planner.box("Moderator").press("Enter");
  const { about, prompt } = await lastMessage(planner, 1);
  expect(about).toBe("");
  expect(prompt).toContain("Include the August sample");
});

test("a wording edited in the Room comes back when its suggestion is replaced, once in two tabs", async ({
  planner,
  page,
  context,
}) => {
  await planner.openPaper();
  propose(planner, "q1_1", "First wording");
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(card(other)).toContainText("First wording");
  await card(page).getByRole("button", { name: "Edit this wording" }).click();
  await card(page).getByRole("textbox", { name: "Your wording" }).fill("My own observation");
  await planner.box("Moderator").fill("shorter");
  propose(planner, "q1_1", "Second wording");
  const text = "My wording for 1.1: My own observation\n\nAbout 1.1: shorter";
  await expect(planner.box("Moderator")).toHaveValue(text);
  await expect(card(other)).toContainText("Second wording");
  await expect(other.getByRole("textbox", { name: "Message Moderator" })).toHaveValue(text);
  await page.reload();
  await expect(planner.box("Moderator")).toHaveValue(text);
});

test("a note under a suggestion that was answered in the Room becomes a message to the moderator", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  propose(planner, "q1_2", "Cities grow");
  propose(planner, "q1_1", "Birds");
  await planner.goto("questions");
  await suggestion(page, "q1_1").getByRole("textbox", { name: "Note for the moderator" }).fill("Name the species");
  await planner.goto("room");
  await card(page).getByRole("radio").click();
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("Birds");
  await expect(card(page)).toContainText("Cities grow");
  await expect(planner.box("Moderator")).toHaveValue("About 1.1: Name the species");
  await page.reload();
  await expect(page.getByText("This goes to the moderator.")).toBeVisible();
  await planner.box("Moderator").press("Enter");
  const { about, prompt } = await lastMessage(planner, 1);
  expect(about).toBe("");
  expect(prompt).toContain("Name the species");
});

test("a wording for a rejected suggestion waits until the suggestion is brought back", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = () => "Hello.";
  propose(planner, "q1_1", "Birds");
  await planner.goto("questions");
  await planner.goto("room");
  await card(page).getByRole("button", { name: "Edit this wording" }).click();
  await card(page).getByRole("textbox", { name: "Your wording" }).fill("Urban birds");
  await card(page).getByRole("button", { name: "Reject", exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(planner.box("Moderator")).toHaveValue("");
  const { id } = planner.project.proposals[0]!;
  await planner.request("POST", `projects/${planner.id}/proposals/${id}`, { action: "reopen" });
  await expect(card(page)).toContainText("Urban birds");
});

test("a message begun before a suggestion arrives stays a message to the moderator", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.box("Moderator").fill("Separately, review the bibliography.");
  propose(planner, "q1_1", "Urban birds");
  await expect(card(page)).toContainText("Urban birds");
  await expect(page.getByText("This goes to the moderator.")).toBeVisible();
  await card(page).getByRole("radio").click();
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("Urban birds");
  await expect(planner.box("Moderator")).toHaveValue("Separately, review the bibliography.");
  propose(planner, "q1_2", "Cities grow");
  await expect(card(page)).toContainText("Cities grow");
  await planner.box("Moderator").press("Enter");
  expect((await lastMessage(planner, 1)).about).toBe("");
  await planner.say("shorter");
  expect((await lastMessage(planner, 2)).about).toBe("q1_2");
});

test("the author can point a message at the suggestion on screen, and an empty box follows the screen", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  propose(planner, "q1_2", "Cities grow");
  propose(planner, "q1_1", "Birds");
  await expect(planner.chips).toHaveText(/About 1\.1/);
  await planner.box("Moderator").fill("too long");
  await card(page).getByRole("button", { name: "Next question" }).click();
  await expect(planner.chips).toHaveText(/About 1\.1/);
  await planner.box("Moderator").fill("");
  await expect(planner.chips).toHaveText(/About 1\.2/);
  await card(page).getByRole("button", { name: "Previous question" }).click();
  await planner.box("Moderator").fill("too long");
  await card(page).getByRole("button", { name: "Next question" }).click();
  await page.getByRole("button", { name: "Reply about 1.2" }).click();
  await planner.box("Moderator").press("Enter");
  expect((await lastMessage(planner, 1)).about).toBe("q1_2");
});

test("a pick takes only the note that was written for it", async ({ planner, page }) => {
  await planner.openPaper();
  propose(planner, "q1_2", "Cities grow");
  propose(planner, "q1_1", "Birds");
  await expect(card(page)).toContainText("Birds");
  await card(page).getByRole("radio").click();
  await planner.box("Moderator").fill("note on birds");
  await card(page).getByRole("button", { name: "Next question" }).click();
  await expect(planner.chips).toHaveText(/About 1\.1/);
  await expect(page.getByRole("button", { name: "Send choice and note" })).toBeVisible();
  await card(page).getByRole("radio").click();
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => planner.project.answers.q1_2?.text).toBe("Cities grow");
  await expect(planner.box("Moderator")).toHaveValue("note on birds");
  propose(planner, "q1_3", "Third");
  await expect(card(page)).toContainText("Third");
  await page.getByRole("button", { name: "Send choice and note" }).click();
  const { prompt } = await lastMessage(planner, 1);
  expect(prompt).toMatch(/question q1_1 I choose this wording:\s+"Birds"[\s\S]*note on birds/);
});

test("a second tab sends a message to the suggestion that it was begun for", async ({ planner, page, context }) => {
  await planner.openPaper();
  propose(planner, "q1_2", "Cities grow");
  propose(planner, "q1_1", "Birds");
  const other = await context.newPage();
  await other.goto(page.url());
  await card(other).getByRole("button", { name: "Next question" }).click();
  await expect(card(other)).toContainText("Cities grow");
  await expect(card(page)).toContainText("Birds");
  await planner.box("Moderator").fill("too long");
  const otherBox = other.getByRole("textbox", { name: "Message Moderator" });
  await expect(otherBox).toHaveValue("too long");
  await otherBox.press("End");
  await otherBox.pressSequentially(" by half");
  await expect(planner.box("Moderator")).toHaveValue("too long by half");
  await otherBox.press("Enter");
  expect((await lastMessage(planner, 1)).about).toBe("q1_1");
  await expect(planner.box("Moderator")).toHaveValue("");
});

for (const isReplaced of [false, true])
  test(`a reply that failed comes back with its suggestion${isReplaced ? ", which was replaced" : ""}`, async ({
    planner,
    page,
  }) => {
    await planner.openPaper();
    propose(planner, "q1_1", "Birds");
    await expect(card(page)).toContainText("Birds");
    const { held, release } = await hold(page, "**/proposals/**", "POST");
    await planner.say("too long");
    await expect.poll(() => held.length).toBe(1);
    propose(planner, "q1_2", "Cities grow");
    if (isReplaced) propose(planner, "q1_1", "Birds, again");
    await expect(card(page)).toContainText(isReplaced ? "Birds, again" : "Cities grow");
    await held.splice(0)[0]!.abort();
    await release();
    await expect(planner.box("Moderator")).toHaveValue("too long");
    await page.reload();
    if (isReplaced) await expect(page.getByText("The suggestion for 1.1 is no longer open.")).toBeVisible();
    else await expect(planner.chips).toHaveText(/About 1\.1/);
    await planner.box("Moderator").press("Enter");
    expect((await lastMessage(planner, 1)).about).toBe(isReplaced ? "" : "q1_1");
  });

test("a message that comes back joins a reply without becoming part of it", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.say("What is next?");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  propose(planner, "q1_1", "Birds");
  await expect(card(page)).toContainText("Birds");
  await planner.box("Moderator").fill("too long");
  await page.locator(".bubble.mine").hover();
  await page.getByRole("button", { name: "Edit from here" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Go back/ })
    .click();
  await expect(planner.box("Moderator")).toHaveValue("What is next?\n\nAbout 1.1: too long");
  await expect(page.getByText("This goes to the moderator.")).toBeVisible();
  await planner.box("Moderator").press("Enter");
  expect((await lastMessage(planner, 2)).about).toBe("");
});

test("while the Questions page answers a suggestion, only other messages can go", async ({ planner, page }) => {
  await planner.openPaper();
  propose(planner, "q1_1", "Birds");
  await expect(card(page)).toContainText("Birds");
  await planner.box("Moderator").fill("too long");
  await planner.goto("questions");
  const { held, release } = await hold(page, "**/proposals/**", "POST");
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => held.length).toBe(1);
  await planner.goto("room");
  await expect(card(page)).toHaveAttribute("inert");
  await expect(send(page)).toBeDisabled();
  await planner.box("Moderator").fill("");
  await planner.box("Moderator").fill("What is next?");
  await send(page).click();
  const { about, prompt } = await lastMessage(planner, 1);
  expect(about).toBe("");
  expect(prompt).toContain("What is next?");
  await release();
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("Birds");
});

test("a shortened wording comes back when the longer one was accepted on the Questions page", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  propose(planner, "q1_1", "Urban birds in cities");
  await card(page).getByRole("button", { name: "Edit this wording" }).click();
  await card(page).getByRole("textbox", { name: "Your wording" }).fill("Urban birds");
  await planner.goto("questions");
  await suggestion(page, "q1_1").getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("Urban birds in cities");
  await planner.goto("room");
  await expect(planner.box("Moderator")).toHaveValue("My wording for 1.1: Urban birds");
});

test("a wording set back to the original is not an edit", async ({ planner, page }) => {
  await planner.openPaper();
  propose(planner, "q1_2", "Cities grow");
  propose(planner, "q1_1", "Birds");
  await expect(card(page)).toContainText("Birds");
  await card(page).getByRole("button", { name: "Edit this wording" }).click();
  await card(page).getByRole("textbox", { name: "Your wording" }).fill("Urban birds");
  await card(page).getByRole("textbox", { name: "Your wording" }).fill("Birds");
  await card(page).getByRole("button", { name: "Next question" }).click();
  await planner.box("Moderator").fill("too long");
  propose(planner, "q1_1", "Birds, again");
  await expect(card(page)).toContainText("Birds, again");
  await expect(planner.box("Moderator")).toHaveValue("too long");
  await expect(planner.chips).toHaveText(/About 1\.2/);
});

test("rejecting on the Questions page keeps the wording for later, and the note", async ({ planner, page }) => {
  await planner.openPaper();
  propose(planner, "q1_1", "Birds");
  await planner.goto("questions");
  const first = suggestion(page, "q1_1");
  await first.getByRole("button", { name: "Edit this wording" }).click();
  await first.getByRole("textbox", { name: "Your wording" }).fill("Urban birds");
  await first.getByRole("textbox", { name: "Note for the moderator" }).fill("Name the species");
  await first.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(first).toHaveCount(0);
  const { id } = planner.project.proposals[0]!;
  await planner.request("POST", `projects/${planner.id}/proposals/${id}`, { action: "reopen" });
  await expect(first).toContainText("Urban birds");
  await planner.goto("room");
  await expect(planner.box("Moderator")).toHaveValue("About 1.1: Name the species");
});

test("undo takes the message out of the box also when a note came in above it", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.say("What is next?");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  propose(planner, "q1_1", "Birds");
  await planner.goto("questions");
  await suggestion(page, "q1_1").getByRole("textbox", { name: "Note for the moderator" }).fill("Name the species");
  await planner.goto("room");
  await page.locator(".bubble.mine").hover();
  await page.getByRole("button", { name: "Edit from here" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Go back and keep changes" }).click();
  await expect(planner.box("Moderator")).toHaveValue("What is next?");
  propose(planner, "q1_1", "Birds, again");
  await expect(planner.box("Moderator")).toHaveValue("About 1.1: Name the species\n\nWhat is next?");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await expect(planner.box("Moderator")).toHaveValue("About 1.1: Name the species");
});

test("a task starts without a reply that was begun before it", async ({ planner, page }) => {
  await planner.openPaper();
  propose(planner, "q1_1", "Birds");
  await expect(card(page)).toContainText("Birds");
  await planner.box("Moderator").fill("too long");
  await planner.goto("questions");
  await planner.choosePlace("Start a task", /^Main thread/);
  await expect(planner.chips).toHaveCount(2);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  const { prompt } = await lastMessage(planner, 1);
  expect(prompt).not.toContain("too long");
  await expect(planner.box("Moderator")).toHaveValue("too long");
  await expect(planner.chips).toHaveText(/About 1\.1/);
  await planner.box("Moderator").press("Enter");
  expect((await lastMessage(planner, 2)).about).toBe("q1_1");
});

const orders = <T>(all: T[]): T[][] =>
  all.length < 2 ? [all] : all.flatMap((x) => orders(all.filter((y) => y !== x)).map((rest) => [x, ...rest]));

const EVENTS = ["page", "arrive", "reload"];
for (const [end, first] of [
  ["", ""],
  ...["replaced", "answered"].flatMap((end) => [...EVENTS, end].map((first) => [end, first])),
] as [string, string][])
  test(`a reply keeps its destination in every order of events${end && `, also when its suggestion is ${end}, from ${first}`}`, async ({
    planner,
    page,
  }) => {
    await planner.openPaper();
    let count = 0;
    for (const events of orders([...EVENTS, ...(end ? [end] : [])]).filter(([event]) => !first || event === first)) {
      await test.step(events.join(", "), async () => {
        change(planner, () => []);
        await expect(card(page)).toHaveCount(0);
        propose(planner, "q1_3", "Third");
        propose(planner, "q1_2", "Second");
        propose(planner, "q1_1", "First");
        await expect(card(page)).toContainText("First");
        await expect(card(page)).toContainText("1/3");
        await planner.box("Moderator").fill("too long");
        for (const event of events) {
          const before = await card(page).textContent();
          if (event === "page") await card(page).getByRole("button", { name: "Next question" }).click();
          if (event === "arrive") propose(planner, "q1_4", "Fourth");
          if (event === "reload") await page.reload();
          if (event === "replaced") propose(planner, "q1_1", "First, again");
          if (event === "answered") answer(planner, "q1_1");
          if (event === "reload") await expect(card(page)).toBeVisible();
          else await expect(card(page)).not.toHaveText(before ?? "");
        }
        await expect(planner.box("Moderator")).toHaveValue("too long");
        if (end) await expect(page.getByText("The suggestion for 1.1 is no longer open.")).toBeVisible();
        else await expect(planner.chips).toHaveText(/About 1\.1/);
        await planner.box("Moderator").press("Enter");
        count += 1;
        expect((await lastMessage(planner, count)).about).toBe(end ? "" : "q1_1");
        await expect(page.locator(".thinking")).toHaveCount(0);
      });
    }
  });
