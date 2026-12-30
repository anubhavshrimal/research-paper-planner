import { useTool } from "../helpers.ts";
import { expect, test } from "./fixtures.ts";

const select = (page: import("@playwright/test").Page, text: string) =>
  page.evaluate((wanted) => {
    const walker = document.createTreeWalker(document.querySelector(".talk .messages") as Node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = walker.currentNode.textContent?.indexOf(wanted) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, at);
      range.setEnd(walker.currentNode, at + wanted.length);
      getSelection()?.removeAllRanges();
      getSelection()?.addRange(range);
      return;
    }
    throw new Error(`not on the page: ${wanted}`);
  }, text);

test("a message gets a reply, and later ones wait their turn", async ({ planner, page }) => {
  await planner.openPaper();
  let release = () => {};
  planner.claude.script = () =>
    new Promise((done) => {
      release = () => done("the first reply");
    });
  await planner.say("one");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  await planner.say("two");
  await expect(page.locator(".queued")).toHaveText(/two[\s\S]*Queued/);
  planner.claude.script = () => "the second reply";
  release();
  await expect(page.getByText("the first reply")).toBeVisible();
  await expect(page.getByText("the second reply")).toBeVisible();
  await expect(page.locator(".queued")).toHaveCount(0);
});

test("stop holds the queue, and a held message can be edited", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = () => new Promise(() => {});
  await planner.say("one");
  await planner.say("two");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.locator(".queued")).toHaveText(/Held/);
  await page.getByRole("button", { name: "Edit in the message box" }).click();
  await expect(planner.box("Moderator")).toHaveValue("two");
  await expect(page.locator(".queued")).toHaveCount(0);
});

test("a suggestion is picked, edited and saved as the answer", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = async (turn) => {
    await useTool(turn, "propose_answer", {
      question_id: "q1_1",
      text: "Noise hides birds",
      reason: "notes.md",
      alternatives: [{ text: "Cities are loud", from: "advisor-1" }],
    });
    return "Pick one.";
  };
  await planner.say("suggest");
  const card = page.getByRole("region", { name: "Suggested answers" });
  await expect(card).toContainText("Advisor 1");
  await page.keyboard.press("Alt+Digit2");
  await expect(card.getByRole("radio").nth(1)).toBeChecked();
  await card.getByRole("button", { name: "Edit this wording" }).nth(1).click();
  await page.getByRole("textbox", { name: "Your wording" }).fill("Cities are very loud");
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("Cities are very loud");
  await expect(card).toHaveCount(0);
});

test("a typed reply to a suggestion goes to the moderator, and the suggestion stays", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = async (turn) => {
    await useTool(turn, "propose_answer", { question_id: "q1_1", text: "Noise hides birds" });
    return "Here.";
  };
  await planner.say("suggest");
  await expect(planner.chips).toHaveText(/About 1\.1/);
  planner.claude.script = () => "Noted.";
  await planner.say("too vague");
  await expect(page.getByText("Noted.")).toBeVisible();
  expect(planner.claude.turns.at(-1)?.prompt).toMatch(/q1_1[\s\S]*Noise hides birds[\s\S]*too vague/);
  expect(planner.project.proposals[0]?.status).toBe("open");
});

test("selected text is cited with a comment, survives a reload, and reaches the agent", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = () => "Masking helps on loud sites.";
  await planner.say("go");
  await expect(page.getByText("Masking helps on loud sites.")).toBeVisible();
  await select(page, "loud sites");
  await page.getByRole("button", { name: "Cite" }).click();
  await page.getByRole("textbox", { name: "Your comment" }).fill("how loud?");
  await page.keyboard.press("Enter");
  await expect(planner.chips).toHaveText(/how loud\?/);
  await page.reload();
  await expect(planner.chips).toHaveText(/how loud\?/);
  await planner.box("Moderator").press("Enter");
  await expect(page.locator("figure.quote")).toContainText("how loud?");
  await expect.poll(() => planner.claude.turns.length).toBe(2);
  expect(planner.claude.turns[1]?.prompt).toMatch(/> loud sites\nThe author's comment: how loud\?/);
});

test("selected text can be asked about in a side chat, which can be added to the main one", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  planner.claude.script = () => "Masking helps on loud sites.";
  await planner.say("go");
  await expect(page.getByText("Masking helps on loud sites.")).toBeVisible();
  await select(page, "Masking helps");
  await page.getByRole("button", { name: "Ask in side chat" }).click();
  await expect(planner.panel.locator(".composer .chip")).toHaveText(/Masking helps/);
  planner.claude.script = () => "Because of traffic.";
  await planner.panel.getByRole("textbox", { name: "Message Moderator" }).fill("why?");
  await page.keyboard.press("Enter");
  await expect(planner.panel.getByText("Because of traffic.")).toBeVisible();
  await planner.panel.getByRole("button", { name: "Add to chat" }).click();
  await expect(planner.chips).toHaveCount(1);
  await planner.say("use that");
  await expect
    .poll(() => planner.claude.turns.at(-1)?.prompt)
    .toMatch(/<added_conversation[\s\S]*Because of traffic\.[\s\S]*use that/);
});

test("the author goes back to an earlier message, and undoes it", async ({ planner, page }) => {
  await planner.openPaper();
  let n = 0;
  planner.claude.script = () => `reply ${++n}`;
  await planner.say("first");
  await expect(page.getByText("reply 1")).toBeVisible();
  await planner.say("second");
  await expect(page.getByText("reply 2")).toBeVisible();
  planner.app.store.setAnswer(planner.id, "q1_1", "later", "you");
  await page.locator(".bubble.mine").nth(1).hover();
  await page.getByRole("button", { name: "Edit from here" }).nth(1).click();
  await expect(page.getByRole("dialog")).toContainText("Answer 1.1");
  await page.getByRole("button", { name: "Restore files and answers too" }).click();
  await expect(planner.box("Moderator")).toHaveValue("second");
  await expect(page.getByText("reply 2")).toHaveCount(0);
  expect(planner.project.answers.q1_1).toBeUndefined();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("reply 2")).toBeVisible();
  expect(planner.project.answers.q1_1?.text).toBe("later");
});

test("permissions are asked in the chat", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = async (turn) =>
    (await turn.approve({ title: "Run a command", detail: "latexmk main.tex", always: "latexmk" }))
      ? "allowed"
      : "refused";
  await planner.say("build");
  await expect(page.getByRole("alertdialog")).toContainText("latexmk main.tex");
  await page.getByRole("button", { name: "Do not allow" }).click();
  await expect(page.getByText("refused")).toBeVisible();
  await planner.say("again");
  await page.getByRole("button", { name: /^Always allow latexmk/ }).click();
  await expect(page.getByText("allowed")).toBeVisible();
  await planner.say("and again");
  await expect(page.getByText("allowed")).toHaveCount(2);
});

test("the agent and its permission change for one conversation", async ({ planner, page }) => {
  await planner.openPaper();
  await page.getByRole("button", { name: /^Permissions/ }).click();
  await page.getByRole("menuitemradio", { name: /^Supervised/ }).click();
  await expect(page.getByRole("button", { name: "Permissions: Supervised" })).toBeVisible();
  await page.getByRole("button", { name: /Default model/ }).click();
  const picker = page.getByRole("dialog", { name: "Model for Moderator" });
  await picker.getByRole("button", { name: "codex", exact: true }).click();
  await picker.getByRole("button", { name: /^Default model/ }).click();
  await planner.say("hi");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  expect(planner.codex.turns[0]).toMatchObject({ access: "ask" });
});

test("a failed send puts the message back", async ({ planner, page }) => {
  await planner.openPaper();
  await page.route("**/messages/**", (route) => route.fulfill({ status: 500, json: { error: "No luck." } }));
  await planner.say("precious");
  await expect(page.getByRole("alert")).toHaveText("No luck.");
  await expect(planner.box("Moderator")).toHaveValue("precious");
});

test("a page from an agent is shown without running anything in it", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = async (turn) => {
    await useTool(turn, "show", {
      title: "Chart",
      html: "<h1>Static chart</h1><img src=x onerror=\"parent.hacked=1\"><a href='https://example.com' target='_top'>out</a>",
    });
    return "See above.";
  };
  const outside: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith(planner.url) && !r.url().startsWith("data:")) outside.push(r.url());
  });
  await planner.say("draw");
  await expect(page.frameLocator("iframe").getByText("Static chart")).toBeVisible();
  await expect(page.locator("iframe")).toHaveAttribute("sandbox", "");
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
  expect(outside).toEqual([]);
  await page.getByRole("button", { name: "Open beside the chat" }).click();
  await expect(planner.panel.getByRole("button", { name: "Source" })).toBeVisible();
});

test("a file an agent mentions opens beside the chat at its line", async ({ planner, page }) => {
  await planner.openExample();
  planner.claude.script = () => "See `paper/main.tex:3`.";
  await planner.say("where?");
  await page.locator("[data-file='paper/main.tex']").last().click();
  await expect(planner.panel.getByRole("tab", { name: "main.tex" })).toHaveAttribute("aria-selected", "true");
  await expect(planner.panel.locator(".filesource .here i")).toHaveText("3");
});

test("a reply cannot load or run anything from outside", async ({ planner, page }) => {
  await planner.openPaper();
  const outside: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith(planner.url) && !r.url().startsWith("data:")) outside.push(r.url());
  });
  planner.claude.script = () =>
    "![a bird](https://example.com/bird.png) <img src=x onerror='window.hacked=1'><script>window.hacked=1</script> [site](https://example.com) [bad](javascript:window.hacked=1) the end";
  await planner.say("go");
  const reply = page.locator(".bubble").filter({ hasText: "the end" });
  await expect(reply).toContainText("a bird");
  await expect(reply.locator("img, script")).toHaveCount(0);
  await expect(reply.getByRole("link")).toHaveCount(1);
  await expect(reply.getByRole("link")).toHaveAttribute("rel", "noreferrer noopener");
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
  expect(outside).toEqual([]);
});

test("a waiting message is sent at once, or removed", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = () => new Promise(() => {});
  for (const text of ["one", "two", "three"]) await planner.say(text);
  const queued = page.locator(".queued");
  await expect(queued).toHaveCount(2);
  await queued.first().getByRole("button", { name: "Remove from the queue" }).click();
  await expect(queued).toHaveText([/three/]);
  planner.claude.script = () => "the reply to three";
  await page.getByRole("button", { name: "Stop the reply and send this now" }).click();
  await expect(page.getByText("the reply to three")).toBeVisible();
  await expect(queued).toHaveCount(0);
  expect(planner.claude.turns.map((t) => t.prompt.split("\n").at(-1))).toEqual(["one", "three"]);
});

test("several suggestions are paged, folded, rejected, and sent back with a note", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = async (turn) => {
    await useTool(turn, "propose_answer", { question_id: "q1_1", text: "Noise hides birds" });
    await useTool(turn, "propose_answer", { question_id: "q1_2", text: "Cities grow" });
    return "Two.";
  };
  await planner.say("suggest");
  const card = page.getByRole("region", { name: "Suggested answers" });
  await expect(card).toContainText("Noise hides birds");
  await card.getByRole("button", { name: "Fold" }).click();
  await expect(card).toHaveText("1.12 suggested answers");
  await card.getByRole("button", { name: "Show the options" }).click();
  await card.getByRole("button", { name: "Next question" }).click();
  await expect(card).toContainText("Cities grow");
  await card.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(card).toContainText("Noise hides birds");
  planner.claude.script = () => "Shorter then.";
  await card.getByRole("radio").click();
  await planner.box("Moderator").fill("make it shorter");
  await page.getByRole("button", { name: "Send choice and note" }).click();
  await expect(page.getByText("Shorter then.")).toBeVisible();
  expect(planner.claude.turns.at(-1)?.prompt).toMatch(/"Noise hides birds"[\s\S]*make it shorter/);
  expect(planner.project.proposals.map((p) => p.status)).toEqual(["rejected", "rejected"]);
  expect(planner.project.answers).toEqual({});
});

for (const [width, height] of [
  [390, 844],
  [360, 640],
  [844, 390],
] as const)
  test(`the message box and Send stay on a ${width} × ${height} screen`, async ({ planner, page }) => {
    await page.setViewportSize({ width, height });
    await planner.openPaper("Hearing birds in cities at night with cheap microphones and a small network");
    planner.claude.script = async (turn) => {
      const text = "Noise hides the birds that a survey is meant to count. ".repeat(12);
      const reason = `${"It names the gap. ".repeat(20)}The end.`;
      const alternatives = [{ text: `Second. ${text}`, from: "advisor-1" }];
      for (const question_id of ["q1_1", "q1_3", "q3_4"])
        await useTool(turn, "propose_answer", { question_id, text, reason, alternatives });
      return "Three.";
    };
    const area = page.locator(".chat");
    const reachable = async (button: string) => {
      await expect(area.getByRole("button", { name: button, exact: true })).toBeInViewport({ ratio: 1 });
      await expect(planner.box("Moderator")).toBeInViewport({ ratio: 1 });
      expect((await planner.box("Moderator").boundingBox())?.height).toBeGreaterThan(40);
    };
    await planner.say("suggest");
    const card = page.getByRole("region", { name: "Suggested answers" });
    for (const n of [1, 2, 3]) {
      await expect(card).toContainText(`${n}/3`);
      await reachable("Send");
      await card.getByText("The end.").scrollIntoViewIfNeeded();
      await expect(card.getByText("The end.")).toBeInViewport();
      if (n < 3) await card.getByRole("button", { name: "Next question" }).click();
    }
    await card.getByRole("radio").first().click();
    await reachable("Use this answer");
    await planner.box("Moderator").fill("One line\n".repeat(20));
    await reachable("Send choice and note");
    if (width > 720) return;
    await page.getByRole("button", { name: "Side by side" }).click();
    await page.getByRole("button", { name: "Moderator below" }).click();
    const row = page.locator(".prow").last();
    const send = row.getByRole("button", { name: "Send choice and note" });
    const bottom = (e: Element) => e.getBoundingClientRect().bottom;
    expect(await send.evaluate(bottom)).toBeLessThan(await row.evaluate(bottom));
    await send.click();
    await expect.poll(() => planner.claude.turns.length).toBe(2);
  });

test("a suggestion can also be decided on the Questions page, with several choices", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = async (turn) => {
    const alternatives = [{ text: "WREN" }, { text: "ROBIN" }];
    await useTool(turn, "propose_answer", {
      question_id: "q2_1",
      text: "GOLDCREST",
      alternatives,
      choose_several: true,
    });
    return "Names.";
  };
  await planner.say("names?");
  await page.getByRole("button", { name: "1 suggested answer to check" }).click();
  await page.locator(".hint").getByRole("button", { name: "2.1" }).click();
  for (const name of ["GOLDCREST", "ROBIN"]) await page.getByRole("checkbox", { name }).click();
  await page.getByRole("button", { name: "Use the ticked ones" }).click();
  await expect(page.getByRole("textbox", { name: /^2\.1\D/ })).toHaveValue("GOLDCREST\nROBIN");
  expect(planner.project.proposals[0]?.status).toBe("accepted");
});

test("models are searched and starred, and the effort is set for one conversation", async ({ planner, page }) => {
  await planner.openPaper();
  await page.getByRole("button", { name: /Default model/ }).click();
  const picker = page.getByRole("dialog", { name: "Model for Moderator" });
  await picker.getByRole("textbox", { name: "Search models" }).fill("codex");
  await picker.getByRole("button", { name: "Add Default model to favourites" }).click();
  await expect.poll(() => planner.app.store.readSettings()?.favourites).toEqual(["codex:"]);
  await picker.getByRole("textbox", { name: "Search models" }).fill("");
  await picker.getByRole("button", { name: "Favourites", exact: true }).click();
  await expect(picker.getByRole("listitem")).toHaveCount(1);
  await picker.getByRole("combobox", { name: "Effort" }).selectOption("high");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await planner.say("hi");
  await expect.poll(() => planner.claude.turns[0]?.effort).toBe("high");
});

test("the views of the advisors are compared, and a reply is copied or forked", async ({ planner, page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await planner.openPaper();
  planner.codex.script = () => "second view";
  planner.claude.script = async (turn) => {
    if (turn.context.role.kind === "advisor") return "first view";
    await Promise.all(
      ["advisor-1", "advisor-2"].map((teammate) => useTool(turn, "ask_teammate", { teammate, message: "What now?" })),
    );
    return "They differ.";
  };
  await planner.say("ask them");
  await page.getByRole("button", { name: "Compare in a bigger view" }).click();
  const dialog = page.getByRole("dialog", { name: "Advisor 1, Advisor 2" });
  for (const text of ["first view", "second view", "They differ."]) await expect(dialog.getByText(text)).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  const reply = page.locator(".bubble").filter({ hasText: "They differ." });
  await reply.hover();
  await reply.getByRole("button", { name: "Copy" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("They differ.");
  await reply.getByRole("button", { name: "Fork from this response" }).click();
  await expect(page.getByText("Forked from Main thread")).toBeVisible();
});
