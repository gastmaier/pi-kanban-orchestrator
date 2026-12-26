// The aggregated board on the page, in the looks of the other board: columns of items, each a link to where it lives.
// The last answer shows at once; an old one is read again in the background.

import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, type MakeProps, type ThingViewProps, useAction, useMakeState } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "../web/board.module.css";
import { useNow } from "../web/app/me.ts";
import { ago, useT } from "../web/card-state.ts";
import type { SourcesKind } from "./contract.ts";
import { type Column, COLUMNS, columnOf, type Filter, type Item, shows } from "./items.ts";

export const SOURCES_READ = ["snapshot"] as const;

/** How old an answer may be before it is read again. */
const FRESH_MS = 5 * 60_000;

/** The dot of each column, in the colours the other board gives its stages. */
const DOT: Record<Column, string> = {
	needs: "working",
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

export function SourcesBoard({ held }: ThingViewProps<typeof SourcesKind, typeof SOURCES_READ>) {
	const t = useT();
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
	return (
		<div className={styles.board}>
			<header className={styles.boardHead}>
				<h1>{t("sourcesTitle")}</h1>
				<span className={styles.grow} />
				<span className={styles.quiet}>
					{action.pending
						? t("sourcesReading")
						: snapshot === null
							? ""
							: t("sourcesUpdated", now - snapshot.readAt < 60_000 ? "" : ago(snapshot.readAt, now, t))}
				</span>
				<Button disabled={action.pending || read === undefined} hierarchy="secondary" onClick={load}>
					{t("sourcesRefresh")}
				</Button>
			</header>
			<div className={styles.boardHead}>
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
			<ErrorLine text={action.error} />
			{snapshot?.sources
				.filter((source) => source.error !== "" || source.more)
				.map((source) => (
					<p className={styles.quiet} key={source.owner}>
						{name(source.owner)}: {source.error === "" ? t("sourcesMore") : source.error}
					</p>
				))}
			<div className={styles.columns}>
				{COLUMNS.map((column) => {
					const rows = items.filter((item) => columnOf(item) === column);
					return (
						<section aria-label={t(`column_${column}`)} className={styles.column} key={column}>
							<h2>
								<span className={styles.stageDot} data-stage={DOT[column]} />
								{t(`column_${column}`)}
								<span className={styles.quiet}>{rows.length}</span>
							</h2>
							<div className={styles.cards}>
								{rows.map((item) => (
									<Tile item={item} key={item.url} now={now} />
								))}
								{rows.length === 0 && snapshot !== null ? <p className={styles.empty}>{t("sourcesEmpty")}</p> : null}
							</div>
						</section>
					);
				})}
			</div>
		</div>
	);
}

function Tile({ item, now }: { item: Item; now: number }) {
	const t = useT();
	const [owner = "", repo = ""] = item.repo.split("/");
	return (
		<a
			className={styles.card}
			href={item.url}
			rel="noreferrer"
			style={{ color: "inherit", textDecoration: "none", flex: "none" }}
			target="_blank"
		>
			<div className={styles.cardHead}>
				<span className={styles.number}>#{item.number}</span>
				<span className={styles.cardTitle}>{item.title}</span>
			</div>
			<p className={styles.cardLine}>
				{owner}/{repo} · {ago(Date.parse(item.updatedAt), now, t)}
			</p>
			<div className={styles.cardFoot}>
				{item.decision === "changes" ? (
					<span className={styles.mark} data-tone="negative">
						{t("sourcesChanges")}
					</span>
				) : null}
				{item.asked && !item.mine ? (
					<span className={styles.mark} data-tone={item.direct ? "warning" : "quiet"}>
						{t(item.direct ? "sourcesAsked" : "sourcesAskedTeam")}
					</span>
				) : null}
				{item.decision === "approved" ? (
					<span className={styles.mark} data-tone="information">
						{t("sourcesApproved")}
					</span>
				) : null}
				{item.draft ? <span className={styles.label}>{t("sourcesDraft")}</span> : null}
				{item.pull ? null : <span className={styles.label}>{t("sourcesIssue")}</span>}
				{item.mine ? null : <span className={styles.label}>{item.author}</span>}
			</div>
		</a>
	);
}
