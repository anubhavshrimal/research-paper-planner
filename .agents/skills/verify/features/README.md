# Features and their tests

Each line names one thing an author can do, where they do it, and the test that fails when it breaks. Unit tests are `*.test.ts` in `app/test/unit/`. Browser tests are `*.spec.ts` in `app/test/e2e/`. `app/test/unit/docs.test.ts` checks that every test named here exists and that every tool is listed. Put a file name in backticks and then part of a test's name in double quotes. Do not use double quotes for anything else.

## Start page

| Feature | Test |
|---|---|
| Start the app, use another folder or port, refuse a second copy | `start.test.ts` "the app starts in the folder it is given", "a port in use is named" |
| Create a paper | `workspace.spec.ts` "a paper is created" |
| Import the website's file, export it again | `site.spec.ts` "a paper moves from the website to the app and back"; `paper.test.ts` "website exports go in and out unchanged"; `newcomer.spec.ts` "after an import, the page says what comes next" |
| Open the example, duplicate and delete papers | `workspace.spec.ts` "the example opens, and papers are duplicated and deleted"; `paper.test.ts` "a duplicate has the files", "deleting moves the project to the trash" |
| See papers in an unknown format, which stay as they are | `workspace.spec.ts` "a paper in an unknown format"; `http.test.ts` "no request changes a paper in an unknown format" |
| See which agents are ready, and check again | `agents.spec.ts` "the app opens before its agents answer", "an agent installed while the app runs" |

## Sidebar

| Feature | Test |
|---|---|
| Change the title and the venue | `workspace.spec.ts` "the title and venue change in the sidebar"; `versions.spec.ts` "a title typed while another is being saved", "a name does not replace one that changed", "a title set back while a new one", "a title typed just before a reload", "only the newest title asks", "the same title saved again", "two choices for one setting"; `http.test.ts` "a new title, venue and rules" |
| Rename, fork, settle, and choose the main thread | `workspace.spec.ts` "conversations are renamed, forked, settled"; `versions.spec.ts` "a conversation name that was not saved"; `room.test.ts` "settling takes the side chats along", "one main thread" |
| Keep a side chat as its own conversation, delete a conversation | `workspace.spec.ts` "a side chat becomes its own conversation"; `room.test.ts` "a side chat can become a conversation of its own" |
| Be told that the app has stopped | `workspace.spec.ts` "the page says when the app has stopped" |

## Room

| Feature | Test |
|---|---|
| Send a message, get a reply, queue the next ones | `chat.spec.ts` "a message gets a reply", "a failed send puts the message back" |
| Stop, and edit, send or remove a waiting message | `chat.spec.ts` "stop holds the queue", "a waiting message is sent at once"; `codex.test.ts` "a stop that Codex does not confirm"; `order.test.ts` "whatever the order of events" |
| Side by side view: show, move and resize panes | `workspace.spec.ts` "panes are resized, moved and remembered"; `tasks.spec.ts` "closing a pane keeps it closed" |
| Side panel tabs | `workspace.spec.ts` "side panel tabs open and close" |
| Ask in a side chat, add it to the main chat | `chat.spec.ts` "selected text can be asked about in a side chat"; `room.test.ts` "adding a side chat gives its messages" |
| Cite selected text with a comment | `chat.spec.ts` "selected text is cited with a comment"; `room.test.ts` "marked passages reach the agent" |
| Edit from here, restore files, undo | `chat.spec.ts` "the author goes back to an earlier message"; `room.test.ts` "going back restores the chat", "going back never writes through links"; `newcomer.spec.ts` "undo takes the message out of the box", "undo leaves the message of another teammate", "a message that comes back does not become a reply" |
| Be asked before undo discards later work | `keep.spec.ts` "undo shows what it would discard"; `history.test.ts` "undo stops when it would discard later edits" |
| Be asked again when something changed since the author looked | `versions.spec.ts` "going back asks again when an answer changed", "going back asks again when newer messages", "closing a side chat that just got a message"; `http.test.ts` "files go back only with the state", "closing a chat keeps it"; `history.test.ts` "going back leaves files alone" |
| Send a message once, even when its answer is lost | `versions.spec.ts` "a message the agent already handled does not come back", "a message with a lost answer runs once", "what the author typed after a message with a lost answer", "of several messages with lost answers", "words typed while the page asks", "the message comes back when the page never heard"; `http.test.ts` "a message sent twice runs once", "a crash right after a message was noted"; `drafts.test.ts` "whatever the order of events" |
| Find unsent messages again after a reload or in another tab | `keep.spec.ts` "two tabs keep drafts for different chats", "a message being sent comes back after a reload", "opening a second tab does not cancel", "an open tab gets back the message" |
| Fork from a reply, copy a reply | `chat.spec.ts` "the views of the advisors are compared"; `room.test.ts` "a fork from an earlier reply" |
| Compare what the advisors said (`ask_teammate`) | `chat.spec.ts` "the views of the advisors are compared"; `room.test.ts` "the moderator asks advisors in parallel", "background work comes back"; `codex.test.ts` "an advisor's opinion from Codex has no progress notes", "what an advisor wrote as a note is kept" |
| Allow or refuse a command | `chat.spec.ts` "permissions are asked in the chat"; `room.test.ts` "approvals wait, can be remembered"; `newcomer.spec.ts` "a reload keeps the teammate whose permission" |
| See what a file change removes and adds before allowing it | `programs.test.ts` "a request from Claude Code to change a file"; `acp.test.ts` "a long edit says how much"; `codex.test.ts` "a long change says how much" |
| Change the agent, model, effort and permission in a conversation | `chat.spec.ts` "the agent and its permission change", "models are searched and starred"; `room.test.ts` "another harness gets what it missed" |
| See a page or a figure in the chat (`show`) | `chat.spec.ts` "a page from an agent is shown"; `room.test.ts` "an agent can show a file or a page" |
| Open a file that an agent mentions | `chat.spec.ts` "a file an agent mentions opens"; `links.test.ts` "mentions of project files become links" |
| Decisions: recorded, shown and removed (`record_decision`) | `workspace.spec.ts` "a decision shows beside the chat"; `http.test.ts` "the author can withdraw a decision" |

## Questions and suggestions

| Feature | Test |
|---|---|
| Type an answer, which saves itself, with guidance beside it | `workspace.spec.ts` "a paper is created, its answers save"; `keep.spec.ts` "an answer typed just before a reload is saved" |
| Choose when two tabs changed the same answer | `keep.spec.ts` "the same answer changed in two tabs", "a reloaded tab keeps its unsaved answer"; `http.test.ts` "an answer is not saved over one" |
| Agents read the questions and the answers (`get_questions`), and use their numbers | `room.test.ts` "the team reads the questions", "everyone who sees the questions is told" |
| Pick, edit, reject or page suggestions (`propose_answer`) | `chat.spec.ts` "a suggestion is picked, edited and saved", "several suggestions are paged"; `newcomer.spec.ts` "a rejected suggestion can be used again", "another view stays on the same suggestion" |
| Reply to a suggestion, or send a choice back with a note | `chat.spec.ts` "a typed reply to a suggestion"; `room.test.ts` "a choice with a note"; `newcomer.spec.ts` "the author can answer the moderator while", "a message to the moderator stays one while"; `about.spec.ts` "a message begun before a suggestion arrives", "the author can point a message", "a pick takes only the note", "a second tab sends a message", "a reply that failed comes back", "a message that comes back joins", "a task starts without a reply", "while the Questions page answers", "a reply keeps its destination in every order" |
| Get back what was written on a suggestion that was replaced or answered | `about.spec.ts` "what the author wrote on a suggestion that was replaced", "a wording edited in the Room comes back", "a note under a suggestion that was answered", "a wording for a rejected suggestion waits", "a shortened wording comes back", "a wording set back to the original", "rejecting on the Questions page keeps", "undo takes the message out of the box also when"; `drafts.test.ts` "whatever the order of events" |
| Keep an answer that changed since a suggestion was shown | `versions.spec.ts` "a suggestion does not replace an answer", "a suggestion picked before the answer changed", "a suggestion cannot be edited while", "Questions compares with the answer", "Questions asks for the preselected option", "Questions compares with the text in the field", "a picked option, and the answer", "a suggestion that is being answered on the Questions page", "a note on the Questions page stays"; `http.test.ts` "a suggestion is not accepted blank" |
| Decide on the Questions page, and keep several | `chat.spec.ts` "a suggestion can also be decided on the Questions page" |

## Files, tasks, guides and team

| Feature | Test |
|---|---|
| Add files with the button or by dropping them, and see them by kind | `workspace.spec.ts` "files are added and shown by kind", "the paper checks are listed" |
| Checks on the paper (`check_paper`) | `paper.test.ts` "paper checks find real problems"; `pdf.spec.ts` "the paper checks do not call a paper fine" |
| Build the PDF and read it beside the paper (`build_pdf`) | `pdf.spec.ts` "the PDF is built and read in the app", "a build can be stopped", "without LaTeX the app says how to get it"; `builds.test.ts` "a build makes the PDF in its own folder", "the writer builds with the app" |
| Confirm the AI guidelines before agents write or the PDF is built | `policy.spec.ts` "the author confirms the AI guidelines", "the author can put the PDF build off"; `policy.test.ts` "the writer starts once", "without the confirmation the writer does not start", "the moderator cannot start the writer around", "agents that only read or write notes", "each venue has its own confirmation", "stopping the writer also ends", "a PDF build waits", "a late answer from another tab", "the writer works for the venue", "the build tool asks again" |
| See each build error at its line, and keep the last good PDF | `pdf.spec.ts` "a build error opens its line"; `builds.test.ts` "a failed build names the file and line" |
| Open every task in any place and view | `tasks.spec.ts` "waits as a chip in" |
| Start a task with a note, from a page or a question | `tasks.spec.ts` "a task opens in a side chat", "questions become chips too" |
| Fresh reviews, and the comparison with the author's view | `tasks.spec.ts` "a fresh review never gets what the author typed"; `room.test.ts` "the comparison waits for the reviews", "reviewers get only the paper"; `turn.test.ts` "every fresh review keeps its own report"; `keep.spec.ts` "an interrupted comparison offers to run the reviews again"; `newcomer.spec.ts` "what a fresh reviewer gets stays on the page" |
| Search for papers (`search_papers`) and add references (`add_reference`) | `paper.test.ts` "search still works when a source fails", "references come from the official record" |
| Writing rules for every paper, a venue or one paper | `workspace.spec.ts` "rules for one venue and for one paper"; `room.test.ts` "rules from all levels" |
| Edit rules or the team while they are being saved, or in two tabs | `versions.spec.ts` "a rule typed while another is being saved", "two tabs save different rules", "a team edit made during a save", "two tabs that change the team", "a rule or a team edit typed right after", "a rule cleared while it is being saved", "a rule edited again after the page never heard", "a rule that was discarded while it waited", "a team edit made after leaving"; `http.test.ts` "a request with no known change is refused"; `unsaved.test.ts` "whatever the order of events" |
| Choose the team | `workspace.spec.ts` "a teammate's agent, model, effort and instructions", "rules and the team are saved"; `paper.test.ts` "a team must be complete" |

## Website

| Feature | Test |
|---|---|
| See the app on the landing page, in light and dark, and copy the installation commands | `site.spec.ts` "picture of the landing page loads", "the landing page copies the four installation commands", "a reader without JavaScript" |
| Watch a clip of each feature beside its text, one at a time, and pause or enlarge it | `site.spec.ts` "a clip loads near the screen", "one clip at a time plays", "with reduced motion a clip waits", "on a narrow screen a tap", "each feature fits a" |
| Read about each feature in the docs, also from the address `site/install.html` | `site.spec.ts` "the old address of the install page", "the docs play a clip", "a link to a section stops"; `docs.test.ts` "every clip has one place in the docs" |
| Fill in the questionnaire, and keep several papers | `site.spec.ts` "several papers live side by side", "papers in the format of the public website are kept", "guidance follows the question in use", "nothing shows above the questionnaire tabs" |
| Download as Markdown, print or save as PDF | `downloads.spec.ts` "answers leave the website as Markdown and on paper"; `site.spec.ts` "a downloaded questionnaire is named" |
| The same questions as in the app | `site.spec.ts` "the website and the app show the same questions" |

## Promises

| Promise | Test |
|---|---|
| Only this computer, with the key, from the app's own page | `http.test.ts` "it listens on this computer only", "requests need the key", "the tools endpoint refuses"; `mcp.test.ts` "a tool credential works for one reply only" |
| No path leads out of the paper's folder | `paper.test.ts` "only files in the project folders can be read"; `writes.test.ts` "an upload does not follow a link", "conversations are not written through a link"; `copy.test.ts` "links that leave the paper are left out" |
| Pages and replies cannot run code or reach the network | `chat.spec.ts` "a page from an agent is shown without running", "a reply cannot load or run anything" |
| LaTeX runs with its safety flags, and without the network in Docker | `builds.test.ts` "LaTeX runs with its safety flags", "each engine runs without the network" |
| Each permission limits the agent program | `programs.test.ts` "each permission reaches Claude Code", "each permission reaches Codex"; `acp.test.ts` "no prompt is sent when Kiro does not take our permissions", "a turn ends when Kiro leaves our permissions", "only one-time answers are given", "a yes is not given when", "a request before the prompt", "Kiro does not trust the paper's folder", "Antigravity does not start where a file"; `access.test.ts` "an agent never gets a prompt with a permission it cannot honour" |
| Reviewers are read only and see only the paper | `programs.test.ts` "a reviewer can only read a copy of the paper"; `claude.test.ts` "Claude Code keeps a reviewer inside its folder"; `codex.test.ts` "Codex keeps a reviewer inside its folder", "a Codex that cannot do that gets no prompt"; `acp.test.ts` "a reviewer's file denies everything but reading", "a confined turn is refused everything"; `room.test.ts` "permissions follow the choice" |
| A crash leaves whole files, and no message is lost | `paper.test.ts` "a save replaces the whole file"; `order.test.ts` "whatever the order of events"; `history.test.ts` "a restore that fails halfway puts back what it changed" |
| No agent runs on after the app | `programs.test.ts` "no agent is left running", "a command that an agent started stops" |
| No PDF build runs on in Docker after the app | `start.test.ts` "closing the app waits until Docker has stopped" |
| The app's tools work in every message of a conversation | `programs.test.ts` "the app's tools still work in the next message"; `codex.test.ts` "a Codex that keeps a conversation in memory" |
| It fits a phone | `workspace.spec.ts` "nothing is wider than the screen", "every page and the title are in view", "teammates who need permission are in view", "a side chat fits a narrow phone"; `chat.spec.ts` "the message box and Send stay on"; `site.spec.ts` "the website fits a"; `newcomer.spec.ts` "on a phone, a conversation opens instead" |
