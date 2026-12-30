# Working on this repository

The [README](README.md) says what the product does. [docs/architecture.md](docs/architecture.md) says how the app is built: the modules, one message from start to end, the files on disk, and the security model. [docs/adding-an-agent.md](docs/adding-an-agent.md) says how to add an agent program.

## Verify your change

Run commands in `app/`. Install once with `npm ci` and `npx playwright install chromium-headless-shell`. After that, run tools through the npm scripts in `app/`. Never run `npx <tool>` in another folder, because it can download and run an unrelated package.

```bash
npm run format      # fixes the layout of the code
npm run check       # lint, types, server tests and browser tests at the same time, 1 to 3 minutes
npm run test:live   # your own signed-in agents
npm run test:live:pdf   # real builds with TeX Live in Docker
```

- `npm run check` must pass before you commit. It needs no account and uses no fixed port, so several worktrees can run it at once. A part that fails prints its whole output.
- `npm run test:live` sends about 40 short messages to the first two agents on this computer that have Read only, and they count toward the author's plan. `npm run test:live -- kiro claude` picks the agents. Run it once, at the end, when you change `app/server/harness/`, `app/server/room/` or `app/server/team/`.
- `npm run test:live:pdf` needs Docker with the `texlive/texlive` image. Run it when you change `app/server/paper/builds.ts` or `latex.ts`.
- To see a change in the app, or to check a feature by hand, use the `verify` skill in `.agents/skills/verify/`. Its [feature list](.agents/skills/verify/features/README.md) names the test for each feature.
- To run the app itself, set `RPP_HOME` to a new temporary folder and `PORT=0`. The default folder holds the author's real papers.

## Where things belong

| Change | Place |
|---|---|
| What a paper is on disk, its history, checks and guides | `app/server/paper/` |
| Conversations: the queue, stop, fork, rewind and permission requests | `app/server/room/` |
| Roles, tasks and the tools agents can call | `app/server/team/` |
| Starting an agent program and speaking its protocol | `app/server/harness/` |
| Requests, access checks and file serving | `app/server/http/` |
| Types that the server and the interface share | `app/model.ts` |
| Pages, chat and side panel | `app/web/src/` |
| What agents are told | `app/instructions/`, `app/guides/` |
| Questions, venues and the file that the website and the app exchange | `shared/` |
| The website | `index.html`, `questionnaire.html`, `site/` |

## Rules of the code

- `paper/` imports nothing from the other server folders, except `harness/process.ts` to start LaTeX. Only `http/` imports the agent programs. `app/test/unit/docs.test.ts` checks both.
- Write into a paper's folder only with `Store.write`, or to a path from `Store.writePath`. They follow no links. Write the app's other files with `writeAtomic` in `app/server/disk.ts`.
- To read a path that comes from outside, resolve it with `filePath` in `app/server/paper/store.ts`.
- Throw `UserError` for what the author can fix. They see its text. Any other error becomes "Something went wrong" and goes to the terminal.
- Never change a paper whose format the app does not know. `Store.get` refuses it.
- The server runs as TypeScript in Node, so use only syntax that Node can strip: no enums, no parameter properties.
- The website is plain files. It must work when `index.html` is opened from disk.
- Use plain names and few comments. A comment says why, not what.
- Text the author reads is short and in plain words.

## Tests

- Test what an author or an agent can observe: a page, a reply of the web API, a file, or what an agent program was given.
- `app/test/unit/` tests the server. `app/test/e2e/` tests the app and the website in a browser. Both use pretend agents from `app/test/helpers.ts`.
- `app/test/fakes/` holds small programs that speak the protocols of the agents. `acp.ts` plays turns recorded from Kiro. A test that starts the whole app must point every `RPP_<AGENT>_PATH` at one of these or at nothing, or it runs the author's own agents.
- Three tests in `app/test/unit/` play random orders of events: `order.test.ts` (posts, stops, rewinds and crashes), `drafts.test.ts` (messages in the browser) and `unsaved.test.ts` (rules, the team and titles in the browser). When one fails, it prints the shortest order that fails.
- When you add a feature, add its test, its line in the feature list and its place in the docs (`site/docs/`). A section of the docs names its features in `data-covers`. Then break the feature on purpose and see the test fail. For a browser test, use `npm run test:ui`, which builds the interface again each time.
