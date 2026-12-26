// The aggregated board on the page, in the looks of the other board: columns of items, each a link to where it lives.
// The last answer shows at once; an old one is read again in the background.

import { Button } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	type MakeProps,
	SmartToyIcon,
	type ThingViewProps,
	useAction,
	useLinks,
	useMakeIn,
	useMakeState,
	useNarrowViewport,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { BoardApp, BoardKind, type Card } from "../contract.ts";
import { markOf } from "../shared/cards.ts";
import { useBoard } from "../web/board-hold.ts";
import styles from "../web/board.module.css";
import { useNow } from "../web/app/me.ts";
import { ago, shownOf, useT } from "../web/card-state.ts";
import type { SourcesKind } from "./contract.ts";
import { type Column, COLUMNS, columnOf, type Filter, type Item, shows } from "./items.ts";

export const SOURCES_READ = ["snapshot"] as const;

/** How old an answer may be before it is read again. */
const FRESH_MS = 5 * 60_000;

/** The dot of each column, in the colours the other board gives its stages. */
const DOT: Record<Column, string> = {
	needs: "working",
	agent: "working",
	ready: "done",
	review: "review",
	progress: "working",
	backlog: "backlog",
};

export function SourcesMake({ onState }: MakeProps<Record<string, never>>) {
	const t = useT();
	useMakeState(onState, () => ({ kind: "ready", input: {} }), []);
	return <p>{t("sourcesHelp")}</p>;
}

/** What the person is offered to tell a card's agent. The item's address goes before it: the card is found by that. */
const assignment = (item: Item) =>
	`${item.pull ? "Pull request" : "Issue"}: ${item.title}\n\n` +
	`Work on it in a clone of ${item.repo} (look in ~/work first), in a git worktree on a branch of its own. ` +
	(item.pull && !item.mine
		? "Review it and report your findings here; don't post to GitHub."
		: "When done, say what you changed. Push or open a pull request only when asked.");

/** The workspace's own board, whose agents work on items. */
function useAgents(workspace: ThingViewProps<typeof SourcesKind, typeof SOURCES_READ>["workspace"]) {
	const things = useThings(workspace, { kind: BoardKind, from: "here" });
	const thing = things.kind === "ready" ? things.rows[0]?.thing : undefined;
	const hold = useBoard(workspace, thing);
	return hold.kind === "ready" && thing !== undefined ? { thing, held: hold.held } : undefined;
}

export function SourcesBoard({ workspace, held }: ThingViewProps<typeof SourcesKind, typeof SOURCES_READ>) {
	const t = useT();
	const links = useLinks();
	const board = useAgents(workspace);
	const write = board?.held.can.write;
	const cards = board?.held.data.cards ?? [];
	const byId = new Map(cards.map((card) => [card.id, card]));
	const starting = useAction(board?.held);
	const makeIn = useMakeIn();
	const adding = useAction(undefined);
	/** The item whose prompt is being written. */
	const [asked, setAsked] = useState<Item>();
	/** A start that waits for the Board made for it. */
	const [waiting, setWaiting] = useState<Start>();
	const narrow = useNarrowViewport();
	const [tab, setTab] = useState<Column>("needs");
	const onBoard = (piece: string[]) =>
		board === undefined
			? undefined
			: links.href({ kind: "thing", workspace, thing: board.thing }, { kind: "app", app: BoardApp, piece });
	// The card at work on an item: its description starts with the item's address.
	const cardOf = (item: Item) =>
		cards.find(
			(card) => !card.archived && card.stage !== "done" && `${card.excerpt} `.startsWith(`${item.url} `),
		);
	const agentOf = (card: Card | undefined) => {
		if (card === undefined) return undefined;
		const mark = markOf(card, byId);
		return ["failed", "asking", "stalled", "review"].includes(mark) ? "needs" : "working";
	};
	const create = ({ item, prompt }: Start) => {
		if (write === undefined) return;
		const title = `${item.repo}#${item.number} ${item.title}`.slice(0, 200);
		void starting.run((ctx) =>
			write.create({ cards: [{ title, description: `${item.url}\n\n${prompt}`, begin: "now" }] }, ctx),
		);
	};
	const start = (next: Start) => {
		setAsked(undefined);
		if (board !== undefined) return create(next);
		setWaiting(next);
		void adding.run((ctx) => makeIn(workspace, BoardKind, { name: "Board", input: {} }, ctx));
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: once the Board is there.
	useEffect(() => {
		if (waiting === undefined || write === undefined) return;
		setWaiting(undefined);
		create(waiting);
	}, [waiting, write === undefined]);
	const read = held.can.read;
	const snapshot = held.data.snapshot;
	const action = useAction(held);
	const now = useNow();
	const [filter, setFilter] = useState<Filter>({ source: undefined, role: "all", assigned: false });
	const [words, setWords] = useState("");

	const load = () => {
		if (read !== undefined) void action.overlap((ctx) => read.load({}, ctx));
	};
	const stale = snapshot === null || now - snapshot.readAt > FRESH_MS;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once each time the answer turns old.
	useEffect(() => {
		if (stale) load();
	}, [stale, read === undefined]);

	const name = (owner: string) => (owner === "" ? t("sourcesOthers") : owner);
	const sought = words.trim().toLowerCase();
	const items = (snapshot?.items ?? []).filter(
		(item) => shows(item, filter) && (sought === "" || `${item.repo} ${item.title}`.toLowerCase().includes(sought)),
	);
	const columnItems = (column: Column) => items.filter((item) => columnOf(item, agentOf(cardOf(item))) === column);
	const when =
		snapshot === null ? "" : t("sourcesUpdated", now - snapshot.readAt < 60_000 ? "" : ago(snapshot.readAt, now, t));
	const filters = (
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
				<option value="all">{t("sourcesRoleAll")}</option>
				<option value="mine">{t("sourcesRoleMine")}</option>
				<option value="review">{t("sourcesRoleReview")}</option>
			</select>
			<label className={styles.check}>
				<input
					checked={filter.assigned}
					onChange={(event) => setFilter({ ...filter, assigned: event.target.checked })}
					type="checkbox"
				/>
				{t("sourcesAssigned")}
			</label>
		</div>
	);
	return (
		<div className={styles.board}>
			<header className={styles.boardHead}>
				<h1>{t("sourcesTitle")}</h1>
				<span className={styles.grow} />
				{narrow ? null : <span className={styles.quiet}>{action.pending ? t("sourcesReading") : when}</span>}
				<Button disabled={action.pending || read === undefined} hierarchy="secondary" onClick={load}>
					{action.pending && narrow ? t("sourcesReading") : t("sourcesRefresh")}
				</Button>
				{board === undefined ? null : (
					<a
						aria-label={t("orchestrator")}
						className={styles.lead}
						href={onBoard(["~orchestrator"])}
						style={{ textDecoration: "none" }}
					>
						<SmartToyIcon />
						{narrow ? null : t("orchestrator")}
					</a>
				)}
			</header>
			{narrow ? (
				<details>
					<summary className={styles.quiet}>
						{t("sourcesFilters")} · {when}
					</summary>
					{filters}
				</details>
			) : (
				filters
			)}
			<ErrorLine text={action.error ?? starting.error ?? adding.error} />
			{snapshot?.sources
				.filter((source) => source.error !== "" || source.more)
				.map((source) => (
					<p className={styles.quiet} key={source.owner}>
						{name(source.owner)}: {source.error === "" ? t("sourcesMore") : source.error}
					</p>
				))}
			{narrow ? (
				<div className={styles.tabs} role="tablist">
					{COLUMNS.map((column) => (
						<button
							aria-selected={column === tab}
							key={column}
							onClick={() => setTab(column)}
							role="tab"
							type="button"
						>
							{t(`column_${column}`)} <span className={styles.quiet}>{columnItems(column).length}</span>
						</button>
					))}
				</div>
			) : null}
			<div className={styles.columns}>
				{COLUMNS.filter((column) => !narrow || column === tab).map((column) => {
					const rows = columnItems(column);
					return (
						<section aria-label={t(`column_${column}`)} className={styles.column} key={column}>
							{narrow ? null : (
								<h2>
									<span className={styles.stageDot} data-stage={DOT[column]} />
									{t(`column_${column}`)}
									<span className={styles.quiet}>{rows.length}</span>
								</h2>
							)}
							<div className={styles.cards}>
								{rows.map((item) => {
									const card = cardOf(item);
									return (
										<Tile item={item} key={item.url} now={now}>
											{card !== undefined ? (
												<a className={styles.link} href={onBoard(["~card", card.id])}>
													#{card.number} {shownOf(card, byId, t).label ?? t("working")}
												</a>
											) : (
												<button
													className={styles.quickStart}
													disabled={starting.pending || adding.pending || waiting !== undefined}
													onClick={() => setAsked(item)}
													type="button"
												>
													{t("startShort")}
												</button>
											)}
										</Tile>
									);
								})}
								{rows.length === 0 && snapshot !== null ? <p className={styles.empty}>{t("sourcesEmpty")}</p> : null}
							</div>
						</section>
					);
				})}
			</div>
			{asked === undefined ? null : (
				<Prompt item={asked} key={asked.url} onClose={() => setAsked(undefined)} onStart={start} />
			)}
		</div>
	);
}

type Start = { readonly item: Item; readonly prompt: string };

/** The agent's prompt, filled in to be changed, before anything starts. */
function Prompt({ item, onStart, onClose }: { item: Item; onStart: (start: Start) => void; onClose: () => void }) {
	const t = useT();
	const [prompt, setPrompt] = useState(() => assignment(item));
	const dialog = useRef<HTMLDialogElement>(null);
	useEffect(() => dialog.current?.showModal(), []);
	return (
		<dialog aria-label={t("sourcesPrompt")} className={styles.prompt} onClose={onClose} ref={dialog}>
			<strong>
				{item.repo}#{item.number} {item.title}
			</strong>
			<span className={styles.quiet}>{item.url}</span>
			<textarea
				aria-label={t("sourcesPrompt")}
				className={styles.field}
				onChange={(event) => setPrompt(event.target.value)}
				rows={10}
				value={prompt}
			/>
			<div className={styles.buttons}>
				<Button
					disabled={prompt.trim() === ""}
					hierarchy="primary"
					onClick={() => onStart({ item, prompt: prompt.trim() })}
				>
					{t("startShort")}
				</Button>
				<Button hierarchy="secondary" onClick={onClose}>
					{t("cancel")}
				</Button>
			</div>
		</dialog>
	);
}

function Tile({ item, now, children }: { item: Item; now: number; children: ReactNode }) {
	const t = useT();
	const marks = [
		item.decision === "changes" && (["negative", "sourcesChanges"] as const),
		item.asked && !item.mine && (item.direct ? (["warning", "sourcesAsked"] as const) : (["quiet", "sourcesAskedTeam"] as const)),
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
