## [Unreleased]

### Fixed

- Delete works on a card whose agent ran in another project.
- An agent started in a project that hid the board can use its card: the board is switched on there first.

### Added

- Card agents are asked to follow the repository's style, in code, commit messages and pull request texts.
- Run agent has presets that fill the prompt: Review and Resolve reviews for a pull request, Fix and Investigate for an
  issue.
- Run agent and the first message to the orchestrator pick the workspace (project) the session is made in, so one
  board at the top can serve every project. Above a session's own project, only its cards' agents and its
  orchestrator may use a board.
- In a card's session the card is a view beside the conversation, moved and sized as any other. A widened card is that
  session, and the card's and the orchestrator's buttons are in their session's header instead of a row above it.
- Choose the working directory of an agent started on an item.
- A card about a pull request or issue shows it: state, branches, checks, review comments and description.
- Delete a card for good, once nothing of it is on disk.
- A board shows your open pull requests, issues and review requests from several GitHub owners in its own columns.
  **Start** on one gives it to an agent through a card.

### Changed

- On a phone a card with an agent opens as its session alone, the card a tab of it, with one header.
- The search and the filters are one line that scrolls sideways, also on a phone.
- Filter the board's items by type: pull requests or issues.
- What you created and what is asked of you are separate choices of the role filter; the board opens on yours.
- A stacked pull request shows its stack, and its agent is told of it.
- On a phone the columns lie side by side and snap into place when swiped, instead of one column behind tabs.
- The Kanbanestrator app (sidebar, To do, overview, inbox, sessions), its Home tile, adding boards from it and editing
  columns are gone: the board is the view of its thing.
- Land is gone: the board merges nothing and opens no pull request. A person marks a card done; a worktree's commits and
  uncommitted changes stay on its branch. Agents push their own work.
- Board settings no longer ask for checks before landing, worktree setup and folder, landing branch, land shape,
  publishing or whether agents may land: a board uses the defaults.
- The new-card field at the top of a board is gone.
- The agent's tools are `kanban__…` (was `mitsuhiko__kanbanestrator__board__…`).
- Pull requests use GitHub's REST API instead of `gh`, with the API's address set in the machine's git config.

## [0.5.0]

### Added

- A column for abandoned cards, on every board. Abandoning stops the agent and removes the worktree; unfinished work stays
  on its branch. Cards waiting for an abandoned one still wait. It can be taken up again.

## [0.4.2]

### Changed

- An open card or the orchestrator at full width leaves the sidebar where it is.

### Fixed

- At full width they left a fifth of the window to the board.

## [0.4.1]

### Added

- The sidebar, the file list beside changes and the card panel can be dragged wider or narrower. Double-click the line to
  reset it.

## [0.4.0]

### Added

- A page with everything a card changed: side by side or in one column, by file, with comments on lines that go to the
  agent together. Cards show how much they changed. Landed cards show what landed.
- The orchestrator can comment on lines (`note`).

### Fixed

- A running card without a progress line showed its description's Markdown marks.

## [0.3.0]

### Added

- An orchestrator per board: one long session to talk to beside the board, with instructions people write.
- Runs: batches of cards worked through towards a goal, with their progress above the columns.

### Fixed

- The settings page took every click for the folder picker's.

## [0.2.0]

### Added

- A limit on how many agents of a board work at once (three unless changed), and a queue that starts the next by itself.
- The sidebar shows what each board's agents are doing.

### Changed

- The list of every session in Pi became a page of its own with the sessions of no card.

### Fixed

- Descriptions and comments use the app's typeface.
- A card's title no longer disappears when its panel is taller than the window.

## [0.1.0]

### Added

- Boards of cards for a project, with columns that belong to four fixed stages, dependencies, labels and an archive.
- A session and git worktree per started card, landing (squash, merge or rebase; local, push or pull request) with checks,
  and cleaning up. Jobs go on after a restart.
- Comments and files on cards. Pictures reach agents inside the message.
- Agent tools to plan, start and report cards, and review requests in Pi's Inbox.
- Adding a board asks for the project, or makes a new one, and the Inbox opens in the app.
- The app: To do over all boards, the board, the open card beside its session, the overview, and a tile on Home.
