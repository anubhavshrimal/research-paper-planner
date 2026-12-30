---
name: verify
description: Run and drive the Research Paper Planner app or its website to see that a change works. Use after you change the interface, the server or the website, when you need a picture of the app, or when you must find the test for a feature.
---

# Verify the Research Paper Planner

Run every command in `app/`. Nothing here needs an account, except where it says so.

## Run the checks

```bash
npm ci
npx playwright install chromium-headless-shell   # once for each computer
npm run check
```

It prints one line for each part and the whole output of a part that fails. While you work, run the part you need:

```bash
node --test test/unit/room.test.ts                       # one file
npm run test:ui -- chat -g "stop holds"               # one browser test
```

The browser tests use the built interface in `app/dist`. `npm run test:ui` and `npm run drive` build it first. If you start Playwright another way, run `npm run build` after each change in `app/web/`, or the test runs the old page.

## Drive the app with pretend agents

`test/drive.ts` starts the app on a free port with a temporary home folder and two pretend agents, opens it in Chromium, and runs your steps. Write the steps to a file outside the repository:

```ts
// /tmp/steps.ts
export default async ({ page, planner, shot }) => {
  await planner.openPaper("Bird calls");
  planner.claude.script = () => "Hello from the moderator.";
  await planner.say("Hi");
  await page.getByText("Hello from the moderator.").waitFor();
  await shot("reply");
  console.log(planner.claude.turns[0].prompt, planner.project.answers);
};
```

```bash
npm run drive -- /tmp/steps.ts
```

- `page` is a Playwright page. `planner` is the class in `test/e2e/fixtures.ts`. `openPaper()` opens a paper with no answers and no files of the author, and `openExample()` a full one. Try both. `goto("tasks")` opens a page: `room`, `questions`, `files`, `tasks`, `guides` or `team`.
- `planner.claude.script` and `planner.codex.script` decide each reply. Return a string, or a promise that never ends to keep the agent working. In a script, `useTool(turn, name, args)` from `test/helpers.ts` calls a tool as an agent would. Import it by its absolute path.
- With the default team, Claude plays the moderator, Advisor 1, the citation expert, the writer and Reviewer 1. Codex plays the others.
- `shot("reply")` saves a picture and prints its path in `app/node_modules/.cache/shots/`. Look at the picture. A failed step saves `failed.png`.
- To put a file in the paper, write it under `planner.app.store.dir(planner.id)`, then call `page.reload()`. The app does not watch the disk.
- The command exits with 1 when a step fails or the page has an error. It removes the temporary papers and stops the app.

Without a file, `npm run drive` prints a link and stays open, for your own browser tool.

## Drive the real program

Use this for start-up, the terminal text, or real agents. Real agents use the author's plan.

```bash
RPP_HOME=$(mktemp -d) PORT=0 RPP_NO_OPEN=1 npm start
```

It is ready when it prints a link with `?key=`. Open that link: without the key every request gets 401. Stop it with Ctrl+C, and remove the folder. Never start it without `RPP_HOME`: the default folder holds the author's papers.

The website needs no server. Open `index.html`, or use the `site` fixture in a browser test.

## What counts as proof

- Act as the author does: buttons, keys and files. Use the store only to prepare a paper.
- Check the result where it matters as well as on the page: `planner.project`, a file in the paper's folder, or the `prompt`, `access` and `cwd` of a turn.
- Find controls by role and name, as the tests do.
- Turn what you proved into a test in `test/e2e/` or `test/unit/`, and add it to the [feature list](features/README.md).

## When something looks wrong

| You see | Reason |
|---|---|
| The page is old | `app/dist` was not built after your change. Run `npm run build`. |
| Every browser test fails at its first step | Another command built the interface in this worktree at the same time. Do not run `npm start` or `npm run drive` during `npm run check`. |
| "The app is already running" | Another process uses that `RPP_HOME`. Take a new folder. |
| A reply never comes | The script returned an empty string, or never ends |
| More files than the **Files** page lists | The list from the server includes the `guides/` that the app writes, and the page leaves them out |
| 403 from your own request | It has no `Origin` header, or a host name that is not local |
| `order.test.ts`, `drafts.test.ts` or `unsaved.test.ts` fails | Read the order it prints. It is the shortest one, in the words of the test's `actions`. `ROUNDS=1000 node --test test/unit/order.test.ts` plays more. |

## Record the film and the clips

`npm run film` in `app/` records them. `app/test/film/README.md` says how. When the size of a clip changes, change the `width` and `height` of its poster, and the `--ratio` of the clip, in `index.html` and `site/docs/`.
