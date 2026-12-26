// GitHub's items in the board's own columns, below its cards. An item with a card at work is that card; the others can be
// given to an agent, which makes the card on this board.

import { Button } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, RefreshIcon, useAction, useThing } from "@earendil-works/pi-roam/v1/web";
import { Fragment, useEffect, useRef, useState } from "react";
import { type BoardId, BoardKind, type Card, type CardId, type Stage } from "../contract.ts";
import { markOf } from "../shared/cards.ts";
import { useNow } from "../web/app/me.ts";
import styles from "../web/board.module.css";
import { useProject, WorkspaceSelect } from "../web/parts/workspace-select.tsx";
import type { BoardHeld } from "../web/board-hold.ts";
import { ago, useT } from "../web/card-state.ts";
import { type Agent, FOLDER_LINE, inWorkspace, type Filter, type Item, itemOf, rankOf, shows, stageOf } from "./items.ts";

/** How old an answer may be before it is read again. */
const FRESH_MS = 5 * 60_000;
const READ = ["sources", "stacks"] as const;

type Preset = "review" | "resolve" | "fix" | "investigate";

const presetsOf = (item: Item): readonly Preset[] => (item.pull ? ["review", "resolve"] : ["fix", "investigate"]);

/** The one an item starts with: someone else's pull request is reviewed, yours has its reviews resolved. */
const firstOf = (item: Item): Preset => (!item.pull ? "fix" : item.mine ? "resolve" : "review");

/** What a stacked pull request adds to what is asked. */
function stacked(chain: readonly string[], preset: Preset): string {
	if (chain.length === 0) return "";
	const list = `This pull request is in a stack, each one based on the branch of the one before (bottom first):\n${chain.map((url) => `- ${url}`).join("\n")}\n`;
	return preset === "review"
		? `\n\n${list}Review its own changes, reading the ones below it as their base.`
		: `\n\n${list}Keep each change in the pull request it belongs to, and rebase with \`git rebase --update-refs\` so the branches of the stack move together.`;
}

/** What each preset asks, and how its card is left. Written as a person asks: what to do. */
function task(item: Item, preset: Preset): string {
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
	if (preset === "investigate")
		return (
			`Read ${api}/issues/${item.number} and its /comments with curl. Find the cause in ${clone}.\n\n` +
			"Then close the card with `finish`: say what the cause is, how you know, and how you would fix it."
		);
	if (preset === "fix")
		return (
			`Read ${api}/issues/${item.number} and its /comments with curl. Find the cause and fix it in ${clone}, in a git ` +
			"worktree on a new branch, and commit the fix.\n\n" +
			"Then offer the card with `ready`: say what you changed and where the worktree is. I will tell you when to " +
			"`git push` and open the pull request."
		);
	if (preset === "review")
		return (
			`Review this pull request. Read it with curl:\n${reviews}\n${checks}\n\n` +
			"Then close the card with `finish`, with your review as the summary, ready for me to submit."
		);
	return (
		"Address the reviews of this pull request and make its checks pass: every review comment and suggestion, every " +
		`failing check, annotation and finding.\n\nRead them with curl:\n${reviews}\n${checks}\n` +
		`- ${api}/code-scanning/alerts?ref=refs/pull/${item.number}/head (findings, where code scanning is on)\n\n` +
		`Make the changes in ${clone}, in a git worktree on the pull request's branch. Commit each change with ` +
		"`git commit --fixup=<sha>`, naming the commit of the branch it belongs to; give a change that belongs to none a " +
		"commit of its own. Keep the fixups separate for now.\n\n" +
		"Then offer the card with `ready`: list each comment, failure, annotation and finding with the commit that resolves it, or " +
		"your reason to leave it, note anything you were unable to read, and give the worktree's path.\n\n" +
		"I will reply `autosquash` (run `git rebase -i --autosquash` from the merge base, accepting the todo list, and show " +
		"me the result), `git push` (push the branch; after an autosquash, with `--force-with-lease`), or with more changes."
	);
}

/** What the person is offered to tell a card's agent. The item's address goes before it: the card is found by that. */
const assignment = (item: Item, preset: Preset, chain: readonly string[]) =>
	`${item.pull ? "Pull request" : "Issue"} ${item.repo}#${item.number}: ${item.title}\n\n${task(item, preset)}${stacked(chain, preset)}`;

export type GitHubItems = {
	/** The filters, and what went wrong. */
	readonly bar: React.ReactNode;
	/** The tiles of a stage's column. */
	readonly tiles: (stage: Stage) => React.ReactNode[];
	/** The prompt being written. */
	readonly dialog: React.ReactNode;
	/** Whether a card stays among the columns' own: not when its item shows it, or the agent filter leaves it out. */
	readonly keeps: (card: Card) => boolean;
};

/** A card's agent, as the filter names it. */
function agentOf(card: Card, byId: ReadonlyMap<CardId, Card>): Agent {
	const mark = markOf(card, byId);
	if (mark === "asking" || mark === "review") return "needs";
	if (mark === "failed" || mark === "stalled" || mark === "stopped") return "stuck";
	if (mark === "running" || mark === "working" || mark === "queued") return "running";
	return card.stage === "done" ? "done" : "idle";
}

const AGENTS = ["running", "needs", "stuck", "idle", "done", "none"] as const;

export function useGitHub(
	workspace: WorkspaceId,
	board: ThingId,
	held: BoardHeld,
	cards: readonly Card[],
	onOpen: (card: CardId) => void,
): GitHubItems {
	const t = useT();
	const now = useNow();
	// Held apart: who may not read GitHub with the machine's tokens still has the board.
	const hold = useThing(BoardKind, workspace, board as BoardId, READ);
	const snapshot = hold.kind === "ready" ? hold.held.data.sources : null;
	const chains = new Map(
		(hold.kind === "ready" ? (hold.held.data.stacks ?? []) : []).map((each) => [each.url, each.chain]),
	);
	const read = held.can.github;
	const write = held.can.write;
	const reading = useAction(held);
	const starting = useAction(held);
	const [filter, setFilter] = useState<Filter>({ source: undefined, role: "mine" });
	const [words, setWords] = useState("");
	const [asked, setAsked] = useState<Item>();
	const [agent, setAgent] = useState<Agent | "any">("any");
	// Tickets of another tracker are issues here: only what has a branch to merge is a pull request.
	const [type, setType] = useState<"any" | "pull" | "issue">("any");

	const load = () => {
		if (read !== undefined) void reading.overlap((ctx) => read.readSources({}, ctx));
	};
	const stale = snapshot === null || now - snapshot.readAt > FRESH_MS;
	// A card about an item the answer lacks (closed since) is looked up by reading again.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once each time the answer turns old.
	useEffect(() => {
		if (hold.kind === "ready" && stale) load();
	}, [stale, hold.kind, read === undefined]);

	// An item's card: the newest one still on the board whose description starts with the item's address.
	const byId = new Map(cards.map((card) => [card.id, card]));
	const cardOf = new Map<string, Card>();
	for (const card of [...cards].sort((a, b) => a.number - b.number)) {
		const url = card.archived ? undefined : itemOf(card.excerpt);
		if (url !== undefined) cardOf.set(url, card);
	}
	const listed = new Set((snapshot?.items ?? []).map((item) => item.url));
	const agentAt = (url: string): Agent => {
		const card = cardOf.get(url);
		return card === undefined ? "none" : agentOf(card, byId);
	};
	const sought = words.trim().toLowerCase();
	const items = (snapshot?.items ?? [])
		.filter(
			(item) =>
				// What an agent worked on shows whatever the role says; closed ones only for that.
				(cardOf.has(item.url) ? filter.source === undefined || item.source === filter.source : shows(item, filter)) &&
				(item.closed !== true || cardOf.has(item.url)) &&
				(type === "any" || item.pull === (type === "pull")) &&
				(agent === "any" || agentAt(item.url) === agent) &&
				(sought === "" || `${item.repo} ${item.title}`.toLowerCase().includes(sought)),
		)
		.sort((a, b) => rankOf(a) - rankOf(b) || b.updatedAt.localeCompare(a.updatedAt));

	const start = (item: Item, folder: string, prompt: string, at: string | undefined) => {
		setAsked(undefined);
		if (write === undefined) return;
		const title = `${item.repo}#${item.number} ${item.title}`.slice(0, 200);
		void starting.run((ctx) =>
			write.create(
				{
					cards: [
						{
							title,
							description: inWorkspace(`${item.url}\n\n${FOLDER_LINE}${folder}\n\n${prompt}`, at),
							begin: "now",
						},
					],
				},
				ctx,
			),
		);
	};

	const name = (owner: string) => (owner === "" ? t("sourcesOthers") : owner);
	// Nothing configured, or not yours to read: the board as it was.
	const none = read === undefined || (snapshot !== null && snapshot.sources.length === 0);
	// How old the answer is, beside the icon; in words for who hovers or listens.
	const age =
		snapshot === null
			? ""
			: now - snapshot.readAt < 60_000
				? t("now")
				: t("sourcesAgo", ago(snapshot.readAt, now, t));
	const fetched = reading.pending
		? t("sourcesReading")
		: snapshot === null
			? t("sourcesRefresh")
			: t("sourcesUpdated", now - snapshot.readAt < 60_000 ? "" : ago(snapshot.readAt, now, t));
	const controls = (
		<div aria-label={t("sourcesFilters")} className={styles.filters} role="group">
			<input
				aria-label={t("sourcesSearch")}
				className={styles.select}
				onChange={(event) => setWords(event.target.value)}
				placeholder={t("sourcesSearch")}
				type="search"
				value={words}
			/>
			<label className={styles.filter}>
				{t("sourcesSource")}
				<select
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
			</label>
			<label className={styles.filter}>
				{t("sourcesType")}
				<select
					className={styles.select}
					onChange={(event) => setType(event.target.value as typeof type)}
					value={type}
				>
					<option value="any">{t("sourcesTypeAny")}</option>
					<option value="pull">{t("sourcesTypePull")}</option>
					<option value="issue">{t("sourcesTypeIssue")}</option>
				</select>
			</label>
			<label className={styles.filter}>
				{t("sourcesRole")}
				<select
					className={styles.select}
					onChange={(event) => setFilter({ ...filter, role: event.target.value as Filter["role"] })}
					value={filter.role}
				>
					<option value="mine">{t("sourcesRoleMine")}</option>
					<option value="asked">{t("sourcesRoleAsked")}</option>
					<option value="all">{t("sourcesRoleAll")}</option>
				</select>
			</label>
			<label className={styles.filter}>
				{t("sourcesAgent")}
				<select
					className={styles.select}
					onChange={(event) => setAgent(event.target.value as Agent | "any")}
					value={agent}
				>
					<option value="any">{t("agentIs_any")}</option>
					{AGENTS.map((each) => (
						<option key={each} value={each}>
							{t(`agentIs_${each}`)}
						</option>
					))}
				</select>
			</label>
			<Button
				aria-label={fetched}
				disabled={reading.pending}
				hierarchy="tertiary"
				onClick={load}
				title={fetched}
			>
				<span className={styles.fetched}>
					{reading.pending ? <span className={styles.spinner} /> : <RefreshIcon />}
					{age}
				</span>
			</Button>
		</div>
	);

	return {
		bar: none ? null : (
			<>
				{controls}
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
						.map((item) => {
							const card = cardOf.get(item.url);
							const state = card === undefined ? "none" : agentOf(card, byId);
							return (
								<Tile chain={chains.get(item.url) ?? []} item={item} key={item.url} now={now}>
									{card === undefined ? null : (
										<button className={styles.quickStart} onClick={() => onOpen(card.id)} type="button">
											#{card.number} {t(`agent_${state}`)}
										</button>
									)}
									{write === undefined || item.closed === true || (card !== undefined && state !== "done") ? null : (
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
							);
						}),
		keeps: (card) => {
			const url = itemOf(card.excerpt);
			// Shown by its item; kept while GitHub hasn't been read for it, so no card ever goes unseen.
			if (!none && url !== undefined && listed.has(url)) return false;
			return agent === "any" || (!card.archived && agentOf(card, byId) === agent);
		},
		dialog:
			asked === undefined ? null : (
				<Prompt
					chain={chains.get(asked.url) ?? []}
					item={asked}
					key={asked.url}
					onClose={() => setAsked(undefined)}
					onStart={start}
					root={workspace}
				/>
			),
	};
}

/** The agent's prompt, filled in to be changed, before anything starts. */
function Prompt({
	root,
	item,
	chain,
	onStart,
	onClose,
}: {
	/** The board's own workspace. */
	root: WorkspaceId;
	item: Item;
	chain: readonly string[];
	onStart: (item: Item, folder: string, prompt: string, at: string | undefined) => void;
	onClose: () => void;
}) {
	const t = useT();
	const [prompt, setPrompt] = useState(() => assignment(item, firstOf(item), chain));
	const project = useProject(root);
	const [folder, setFolder] = useState(() => `~/work/${item.repo.split("/")[1]}`);
	const dialog = useRef<HTMLDialogElement>(null);
	useEffect(() => dialog.current?.showModal(), []);
	return (
		<dialog aria-label={t("sourcesPrompt")} className={styles.prompt} onClose={onClose} ref={dialog}>
			<strong>
				{item.repo}#{item.number} {item.title}
			</strong>
			<span className={styles.quiet}>{item.url}</span>
			<WorkspaceSelect {...project} />
			<label className={styles.folder}>
				{t("sourcesFolder")}
				<input
					className={styles.field}
					onChange={(event) => setFolder(event.target.value)}
					spellCheck={false}
					value={folder}
				/>
			</label>
			<div className={styles.buttons}>
				{presetsOf(item).map((preset) => (
					<button
						aria-pressed={prompt === assignment(item, preset, chain)}
						className={styles.example}
						key={preset}
						onClick={() => setPrompt(assignment(item, preset, chain))}
						type="button"
					>
						{t(`preset_${preset}`)}
					</button>
				))}
			</div>
			<textarea
				aria-label={t("sourcesPrompt")}
				className={styles.field}
				onChange={(event) => setPrompt(event.target.value)}
				rows={10}
				value={prompt}
			/>
			<div className={styles.buttons}>
				<Button
					disabled={
						prompt.trim() === "" ||
						!/^(~|\/)/.test(folder.trim()) ||
						(project.projects.length > 0 && project.workspace === undefined)
					}
					hierarchy="primary"
					onClick={() => onStart(item, folder.trim(), prompt.trim(), project.workspace)}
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

function Tile({
	item,
	chain,
	now,
	children,
}: {
	item: Item;
	chain: readonly string[];
	now: number;
	children: React.ReactNode;
}) {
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
			{chain.length === 0 ? null : (
				<p className={styles.quiet}>
					{t("sourcesStack")}{" "}
					{chain.map((url, at) => (
						<Fragment key={url}>
							{at === 0 ? null : " ← "}
							{url === item.url ? (
								<strong>#{item.number}</strong>
							) : (
								<a className={styles.link} href={url} rel="noreferrer" target="_blank">
									#{url.split("/").at(-1)}
								</a>
							)}
						</Fragment>
					))}
				</p>
			)}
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
