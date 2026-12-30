# How the app is built

The app is a web server for one person, on their own computer. It keeps papers as plain files and runs the author's own agents, Claude Code, Codex, Kiro and Antigravity, as a team.

## Modules

| Folder | What it does | Main files |
|---|---|---|
| `app/server/main.ts` | Starts the server, stops a second copy for the same folder, and prints the link | |
| `app/server/http/` | Access checks, the web API, file serving, and the tools endpoint for agents | `app.ts`, `guard.ts`, `api.ts`, `files.ts`, `mcp.ts` |
| `app/server/room/` | Conversations | `room.ts` (post, queue, stop), `turn.ts` (one reply), `threads.ts` (fork, settle), `rewind.ts`, `approvals.ts`, `policy.ts` (asks the author to review the AI guidelines), `chats.ts` (what is open now) |
| `app/server/team/` | Roles, tasks and tools | `team.ts`, `tasks.ts`, `tools.ts` |
| `app/server/harness/` | Agent programs | `claude.ts`, `codex.ts`, `acp.ts` (any agent that speaks the Agent Client Protocol, ACP), `kiro.ts` and `antigravity.ts` (what differs for these two), `agents.ts` (what is installed), `process.ts`, `types.ts` |
| `app/server/paper/` | Papers on disk | `store.ts`, `history.ts`, `copy.ts` (for reviewers), `guides.ts`, `story.ts`, `checks.ts`, `literature.ts`, `builds.ts` (one PDF build at a time for each paper), `latex.ts` (finds the LaTeX program, sets its flags and reads its errors) |
| `app/web/src/` | The interface, in React | `App.tsx`, `paper.ts` (state from the server), `drafts.ts` (unsent messages), `unsaved.ts` (rules, the team and titles not yet saved), `answers.ts` (answers not yet saved) |
| `app/model.ts`, `app/questionnaire.ts` | Types and questions for both sides | |
| `shared/` | Questions, venues, colours and the exchange file, for the app and the website | `paper-file.js` |

`http/` calls `room/`, and `room/` calls the agent programs through the `Harness` interface in `app/server/harness/types.ts`. To add an agent, see [adding-an-agent.md](adding-an-agent.md).

## One message, from the author to the answer

1. The message box posts to `/api/projects/<paper>/threads/<conversation>/messages/<role>`. `guard.ts` checks the host, the origin and the cookie.
2. `Room.post` puts the message in the queue of that chat and saves it. A chat is one role in one conversation, and it does one reply at a time. The queue is held after a stop and after a restart, until the author sends something.
3. `runTurn` starts the reply. It saves a copy of the paper's files for **Edit from here**, writes the guide files, and picks the working folder. For a reviewer that is a copy of the paper, and each fresh review gets a new one.
4. `buildPrompt` adds what this agent missed: changed answers, messages that another agent handled, and finished background work.
5. The agent program runs. An ACP agent gets a new process for each turn. If it has a session for this chat, it continues it. After a fork or a rewind it continues in a copy of the session. If the session is gone, or the agent cannot copy it, it gets the conversation as text.
6. Text goes to the page as it arrives, over `/api/projects/<paper>/events`. A tool call runs in `tools.ts`: Claude Code calls it through its SDK. The others call it through `/mcp` with a token for that turn, and a slow call reports progress so that the agent keeps waiting.
7. When the agent asks for permission, the request waits in `approvals.ts` until the author answers, the author stops the reply, or the agent ends.
8. The reply is saved, and the next message in the queue starts.

Before step 5, an agent that may edit the paper waits in `policy.ts` until the author has confirmed that they reviewed the AI guidelines of the venue. The wait is in the server, so it also covers a writer that the moderator starts. A PDF build waits in the same way. The explorer, and the citation expert who adds a reference, do not wait, because they do not write the text of the paper. `project.json` keeps one confirmation for each venue.

When the moderator asks a teammate, the teammate's reply is a turn of its own in its own chat. Stopping the moderator stops it too, unless it was background work.

## A PDF build

`Room` owns one `Builds` object, so the **Build the PDF** button and the writer's `build_pdf` tool share it. A build works on a copy of `paper/` in `builds/`, and the copy is removed at the end. Shell escape is off. In Docker, LaTeX has no network and sees only the copy. Outside Docker it can read what the author can read, so an agent without full access asks first. The last good PDF stays in `build/` until a newer build succeeds. When the app closes, it waits until Docker has stopped the build, for at most 35 seconds.

## Files on disk

Everything is in `~/.research-paper-planner`, or in `RPP_HOME`.

| Path | Contents |
|---|---|
| `access-key` | The key in the link. Only the author's account can read it. |
| `running.pid` | The process that uses this folder |
| `settings.json` | The team, rules for every paper and for each venue, and favourite models |
| `projects/<paper>/project.json` | Title, venue, confirmed AI guidelines, answers, suggestions, decisions, rules for this paper, and a log of changes |
| `projects/<paper>/STORY.md`, `guides/` | Written by the app for the agents |
| `projects/<paper>/library/`, `notes/`, `paper/` | The author's and the agents' files |
| `projects/<paper>/build/` | The last good PDF, and the result and the log of the last build |
| `projects/<paper>/chats/<conversation>/thread.json` | Title, main or side chat, and the agent chosen for each role |
| `projects/<paper>/chats/<conversation>/<role>.json` | Messages, turns with their agent sessions, and the queue |
| `projects/<paper>/chats/<conversation>/undo.json` | What **Undo** brings back after going back |
| `projects/<paper>/submissions.json` | Which messages from a page the app has, and which went back to the message box, so none runs twice |
| `history/<paper>/` | Copies of files, stored once for each content, and one list for each moment. A restore checks every copy before it changes a file. |
| `kiro/` | The settings, agent files and conversations of Kiro, apart from the author's own |
| `builds/` | Copies of papers while they are built |
| `reviews/<review>/` | What a reviewer saw |
| `trash/` | Deleted papers and conversations |

The app replaces each of its files in one step, so a crash leaves the old file or the new one. A paper that this version cannot read is listed on the start page, and no request changes it.

## Two pages, one paper

Several tabs and agents can change the same paper. What replaces saved work says which version it replaces: an answer, a rule, a title and the team carry the old version, and going back carries what the author saw. If that changed, the app changes nothing and answers with `other`, the current version. The page shows it and the author chooses. In the server this is a `ChangedError`.

In the page, what the author typed is never in a component. So it survives a change of page and a reload, and only what the app confirms leaves it. `web/src/kept.ts` stores it and tells the other tabs. `drafts.ts` holds messages, `unsaved.ts` holds text that replaces saved text, and `chat/answering.ts` decides what **Send** sends and where. None of them needs a browser, so tests play them in random orders:

- Each message carries an ID in the `X-Submission` header. A page that never hears the answer asks the app which of its messages it has. Those are done, and the others go back to the message box. Only the page that sent a message asks about it. When that page closes, the other open pages ask, because each page holds a browser lock while it lives (`web/src/pages.ts`). Until the app answers, the page shows them as unclear and asks again.
- A rule, the team, the title and the name of a conversation keep a list of the versions that they may replace: the one the author started from, and each text that was sent. Saves of one text wait for each other, and only the newest one ends the draft or asks the author.
- A suggestion takes one answer at a time, from the Questions page or the Room.
- A message is about what was on screen when the author began it: `about` in the draft names one suggestion, or the moderator in general. The label, Send, a reload and a message that comes back all use it. When that suggestion is no longer open, the text goes to the moderator as a message, and the label says so. A task, or a pick for another suggestion, leaves the text in the box.
- When a suggestion was answered elsewhere or replaced, the note and the edited wording that the author left on it move to the moderator's message box.

`call` in `web/src/api.ts` sends the `PATCH` requests for one path one after the other, so the last choice of a venue or a model wins.

## Security model

The app protects the author's files from other websites, other users of the computer, and web content that agents bring in. It does not protect them from an agent that has full access.

- **Network.** The server listens on `127.0.0.1` only.
- **Requests.** `guard.ts` refuses a host name that is not local, an origin that is not the app, and a request without the key. The key in the link becomes a cookie that scripts cannot read. `RPP_ALLOWED_HOST` adds one host name for a proxy.
- **Tools endpoint.** `/mcp` refuses browsers. It needs a token that works only while that agent replies, and it acts only on that agent's chat.
- **Paths.** A file is served only when its real path, after links, is in `library/`, `notes/`, `paper/`, `guides/` or `build/` of that paper. An upload keeps only its file name and goes to `library/`. The app writes to no link in a paper's folder.
- **Pages from agents.** HTML is shown in a frame with no permissions, and a policy that blocks scripts and the network. Outside a frame it is sent as plain text. Chat text is cleaned, and pictures from the web are not loaded.
- **Permissions.** The author's choice for a role becomes the tools and mode of Claude Code, or the sandbox and approval policy of Codex. For Kiro it becomes an agent file, and Kiro must confirm that file before it gets a message. The app stops an ACP agent that changes its permissions during a turn, and never gives one an answer that lasts longer than the turn. An agent that cannot honour a permission gets no message.
- **Reviewers.** A reviewer is always read only, gets none of the app's tools, and works in a copy without the outline, notes or chats. This keeps the review unbiased. Claude Code refuses reads outside that folder, Codex runs commands in a sandbox that holds only that folder and basic system files, and rules in the agent file of Kiro do the same for its file tools. An agent that cannot do this, such as Antigravity, cannot review. A Codex that cannot do this gets no message. Other agents with **Read only** may still be able to read other files on the computer.
- **Agent programs.** They run in their own process group, which stops when the app ends for any reason. Hooks in the author's Claude Code settings, the author's own tool servers in Codex, and instruction files in the paper's folder are switched off. Kiro gets its own settings folder, so the author's rules, hooks and memory stay out. Antigravity has no such switch: it follows the author's own settings, and with a hooks file in the paper's folder it works only with **Full access**.
