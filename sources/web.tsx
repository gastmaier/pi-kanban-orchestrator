// GitHub's items in the board's own columns, below its cards. An item with a card at work is that card; the others can be
// given to an agent, which makes the card on this board.

import { Button } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useThing } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { type BoardId, BoardKind, type Card, type Stage } from "../contract.ts";
import { useNow } from "../web/app/me.ts";
import styles from "../web/board.module.css";
import type { BoardHeld } from "../web/board-hold.ts";
import { ago, useT } from "../web/card-state.ts";
import { FOLDER_LINE, type Filter, type Item, rankOf, shows, stageOf } from "./items.ts";

/** How old an answer may be before it is read again. */
const FRESH_MS = 5 * 60_000;
const READ = ["sources"] as const;

/** How each kind of item is worked on, and how its card is left. Written as a person asks: what to do. */
function task(item: Item): string {
	const api = `http://api.github.com.localhost/repos/${item.repo}`;
	const clone = `the working directory, a clone of http://git.github.com.localhost/${item.repo} (clone it there if it holds none yet)`;
	const reviews =
		`- ${api}/pulls/${item.number} (description and branches)\n` +
		`- ${api}/pulls/${item.number}/reviews\n` +
		`- ${api}/pulls/${item.number}/comments (review comments on lines)\n` +
		`- ${api}/issues/${item.number}/comments (conversation)`;
	const checks =
		`- ${api}/commits/<head sha>/check-runs, and ${api}/check-runs/<id>/annotations for each run with annotations ` +
		`(on a 403, use ${api}/actions/runs?head_sha=<head sha> and each run's /jobs)`;
	if (!item.pull)
		return (
			`Read ${api}/issues/${item.number} and its /comments with curl. Find the cause and fix it in ${clone}, in a git ` +
			"worktree on a new branch, and commit the fix.\n\n" +
			"Then offer the card with `ready`: say what you changed and where the worktree is. I will tell you when to " +
			"`git push` and open the pull request."
		);
	if (!item.mine)
		return (
			`Review this pull request. Read it with curl:\n${reviews}\n${checks}\n\n` +
			"Then close the card with `finish`, with your review as the summary, ready for me to submit."
		);
	return (
		"Address the reviews of my pull request and make its checks pass: every review comment and suggestion, every " +
		`failing check and every annotation.\n\nRead them with curl:\n${reviews}\n${checks}\n\n` +
		`Make the changes in ${clone}, in a git worktree on the pull request's branch. Commit each change with ` +
		"`git commit --fixup=<sha>`, naming the commit of the branch it belongs to; give a change that belongs to none a " +
		"commit of its own. Keep the fixups separate for now.\n\n" +
		"Then offer the card with `ready`: list each comment, failure and annotation with the commit that resolves it, or " +
		"your reason to leave it, note anything you were unable to read, and give the worktree's path.\n\n" +
		"I will reply `autosquash` (run `git rebase -i --autosquash` from the merge base, accepting the todo list, and show " +
		"me the result), `git push` (push the branch; after an autosquash, with `--force-with-lease`), or with more changes."
	);
}

/** What the person is offered to tell a card's agent. The item's address goes before it: the card is found by that. */
const assignment = (item: Item) =>
	`${item.pull ? "Pull request" : "Issue"} ${item.repo}#${item.number}: ${item.title}\n\n${task(item)}`;

export type GitHubItems = {
	/** The filters, and what went wrong. */
	readonly bar: React.ReactNode;
	/** The tiles of a stage's column. */
	readonly tiles: (stage: Stage) => React.ReactNode[];
	/** The prompt being written. */
	readonly dialog: React.ReactNode;
};

export function useGitHub(
	workspace: WorkspaceId,
	board: ThingId,
	held: BoardHeld,
	cards: readonly Card[],
	narrow: boolean,
): GitHubItems {
	const t = useT();
	const now = useNow();
	// Held apart: who may not read GitHub with the machine's tokens still has the board.
	const hold = useThing(BoardKind, workspace, board as BoardId, READ);
	const snapshot = hold.kind === "ready" ? hold.held.data.sources : null;
	const read = held.can.github;
	const write = held.can.write;
	const reading = useAction(held);
	const starting = useAction(held);
	const [filter, setFilter] = useState<Filter>({ source: undefined, role: "me" });
	const [words, setWords] = useState("");
	const [asked, setAsked] = useState<Item>();

	const load = () => {
		if (read !== undefined) void reading.overlap((ctx) => read.readSources({}, ctx));
	};
	const stale = snapshot === null || now - snapshot.readAt > FRESH_MS;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once each time the answer turns old.
	useEffect(() => {
		if (hold.kind === "ready" && stale) load();
	}, [stale, hold.kind, read === undefined]);

	// The card at work on an item: its description starts with the item's address.
	const taken = (item: Item) =>
		cards.some((card) => !card.archived && card.stage !== "done" && `${card.excerpt} `.startsWith(`${item.url} `));
	const sought = words.trim().toLowerCase();
	const items = (snapshot?.items ?? [])
		.filter(
			(item) =>
				!taken(item) &&
				shows(item, filter) &&
				(sought === "" || `${item.repo} ${item.title}`.toLowerCase().includes(sought)),
		)
		.sort((a, b) => rankOf(a) - rankOf(b) || b.updatedAt.localeCompare(a.updatedAt));

	const start = (item: Item, folder: string, prompt: string) => {
		setAsked(undefined);
		if (write === undefined) return;
		const title = `${item.repo}#${item.number} ${item.title}`.slice(0, 200);
		void starting.run((ctx) =>
			write.create(
				{ cards: [{ title, description: `${item.url}\n\n${FOLDER_LINE}${folder}\n\n${prompt}`, begin: "now" }] },
				ctx,
			),
		);
	};

	const name = (owner: string) => (owner === "" ? t("sourcesOthers") : owner);
	// Nothing configured, or not yours to read: the board as it was.
	const none = read === undefined || (snapshot !== null && snapshot.sources.length === 0);
	const controls = (
		<div className={styles.boardHead} style={{ flexWrap: "wrap" }}>
			<input
				aria-label={t("sourcesSearch")}
				className={styles.select}
				onChange={(event) => setWords(event.target.value)}
				placeholder={t("sourcesSearch")}
				type="search"
				value={words}
			/>
			<select
				aria-label={t("sourcesSource")}
				className={styles.select}
				onChange={(event) =>
					setFilter({ ...filter, source: event.target.value === "*" ? undefined : event.target.value })
				}
				value={filter.source ?? "*"}
			>
				<option value="*">{t("sourcesAll")}</option>
				{snapshot?.sources.map((source) => (
					<option key={source.owner} value={source.owner}>
						{name(source.owner)}
					</option>
				))}
			</select>
			<select
				aria-label={t("sourcesRole")}
				className={styles.select}
				onChange={(event) => setFilter({ ...filter, role: event.target.value as Filter["role"] })}
				value={filter.role}
			>
				<option value="me">{t("sourcesRoleMe")}</option>
				<option value="review">{t("sourcesRoleReview")}</option>
				<option value="all">{t("sourcesRoleAll")}</option>
			</select>
			<Button disabled={reading.pending} hierarchy="tertiary" onClick={load}>
				{reading.pending
					? t("sourcesReading")
					: snapshot === null
						? t("sourcesRefresh")
						: t("sourcesUpdated", now - snapshot.readAt < 60_000 ? "" : ago(snapshot.readAt, now, t))}
			</Button>
		</div>
	);

	return {
		bar: none ? null : (
			<>
				{narrow ? (
					<details>
						<summary className={styles.quiet}>{t("sourcesFilters")}</summary>
						{controls}
					</details>
				) : (
					controls
				)}
				<ErrorLine text={reading.error ?? starting.error} />
				{snapshot?.sources
					.filter((source) => source.error !== "" || source.more)
					.map((source) => (
						<p className={styles.quiet} key={source.owner}>
							{name(source.owner)}: {source.error === "" ? t("sourcesMore") : source.error}
						</p>
					))}
			</>
		),
		tiles: (stage) =>
			none
				? []
				: items
						.filter((item) => stageOf(item) === stage)
						.map((item) => (
							<Tile item={item} key={item.url} now={now}>
								{write === undefined ? null : (
									<button
										className={styles.quickStart}
										disabled={starting.pending}
										onClick={() => setAsked(item)}
										type="button"
									>
										{t("runAgent")}
									</button>
								)}
							</Tile>
						)),
		dialog:
			asked === undefined ? null : (
				<Prompt item={asked} key={asked.url} onClose={() => setAsked(undefined)} onStart={start} />
			),
	};
}

/** The agent's prompt, filled in to be changed, before anything starts. */
function Prompt({
	item,
	onStart,
	onClose,
}: {
	item: Item;
	onStart: (item: Item, folder: string, prompt: string) => void;
	onClose: () => void;
}) {
	const t = useT();
	const [prompt, setPrompt] = useState(() => assignment(item));
	const [folder, setFolder] = useState(() => `~/work/${item.repo.split("/")[1]}`);
	const dialog = useRef<HTMLDialogElement>(null);
	useEffect(() => dialog.current?.showModal(), []);
	return (
		<dialog aria-label={t("sourcesPrompt")} className={styles.prompt} onClose={onClose} ref={dialog}>
			<strong>
				{item.repo}#{item.number} {item.title}
			</strong>
			<span className={styles.quiet}>{item.url}</span>
			<label className={styles.folder}>
				{t("sourcesFolder")}
				<input
					className={styles.field}
					onChange={(event) => setFolder(event.target.value)}
					spellCheck={false}
					value={folder}
				/>
			</label>
			<textarea
				aria-label={t("sourcesPrompt")}
				className={styles.field}
				onChange={(event) => setPrompt(event.target.value)}
				rows={10}
				value={prompt}
			/>
			<div className={styles.buttons}>
				<Button
					disabled={prompt.trim() === "" || !/^(~|\/)/.test(folder.trim())}
					hierarchy="primary"
					onClick={() => onStart(item, folder.trim(), prompt.trim())}
				>
					{t("runAgent")}
				</Button>
				<Button hierarchy="secondary" onClick={onClose}>
					{t("cancel")}
				</Button>
			</div>
		</dialog>
	);
}

function Tile({ item, now, children }: { item: Item; now: number; children: React.ReactNode }) {
	const t = useT();
	const marks = [
		item.decision === "changes" && (["negative", "sourcesChanges"] as const),
		item.asked &&
			!item.mine &&
			(item.direct ? (["warning", "sourcesAsked"] as const) : (["quiet", "sourcesAskedTeam"] as const)),
		item.decision === "approved" && (["information", "sourcesApproved"] as const),
	].filter((each) => each !== false);
	return (
		<article className={styles.card} style={{ cursor: "default", flex: "none" }}>
			<div className={styles.cardHead}>
				<span className={styles.number}>#{item.number}</span>
				<a
					className={styles.cardTitle}
					href={item.url}
					rel="noreferrer"
					style={{ color: "inherit", textDecoration: "none" }}
					target="_blank"
				>
					{item.title}
				</a>
			</div>
			<p className={styles.cardLine}>
				{item.repo} · {ago(Date.parse(item.updatedAt), now, t)}
			</p>
			<div className={styles.cardFoot}>
				{marks.map(([tone, key]) => (
					<span className={styles.mark} data-tone={tone} key={key}>
						{t(key)}
					</span>
				))}
				{item.draft ? <span className={styles.label}>{t("sourcesDraft")}</span> : null}
				{item.pull ? null : <span className={styles.label}>{t("sourcesIssue")}</span>}
				{item.mine ? null : <span className={styles.label}>{item.author}</span>}
				{children}
			</div>
		</article>
	);
}
