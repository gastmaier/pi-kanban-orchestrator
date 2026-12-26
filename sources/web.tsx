// The aggregated board on the page: columns of items, each a link to where it lives. Read again now and then.

import { Button } from "@earendil-works/elanor-react";
import { type MakeProps, ErrorLine, type ThingViewProps, useAction, useMakeState } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { useT } from "../web/card-state.ts";
import type { SourcesKind } from "./contract.ts";
import { COLUMNS, columnOf, type Filter, type Item, shows } from "./items.ts";
import styles from "./sources.module.css";

const AGAIN_MS = 5 * 60_000;

type Loaded = {
	readonly items: readonly Item[];
	readonly sources: readonly { readonly owner: string; readonly error: string; readonly more: boolean }[];
};

export function SourcesMake({ onState }: MakeProps<Record<string, never>>) {
	const t = useT();
	useMakeState(onState, () => ({ kind: "ready", input: {} }), []);
	return <p>{t("sourcesHelp")}</p>;
}

export function SourcesBoard({ held }: ThingViewProps<typeof SourcesKind, []>) {
	const t = useT();
	const read = held.can.read;
	const action = useAction(held);
	const [loaded, setLoaded] = useState<Loaded>();
	const [filter, setFilter] = useState<Filter>({ source: undefined, role: "all", assigned: false });

	const load = async () => {
		if (read === undefined) return;
		const done = await action.overlap((ctx) => read.load({}, ctx));
		if (done.kind === "done") setLoaded(done.value);
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: when Read is there, then on the clock.
	useEffect(() => {
		void load();
		const timer = setInterval(() => void load(), AGAIN_MS);
		return () => clearInterval(timer);
	}, [read === undefined]);

	const name = (owner: string) => (owner === "" ? t("sourcesOthers") : owner);
	const items = (loaded?.items ?? []).filter((item) => shows(item, filter));
	return (
		<div className={styles.page}>
			<div className={styles.bar}>
				<select
					aria-label={t("sourcesSource")}
					onChange={(event) =>
						setFilter({ ...filter, source: event.target.value === "*" ? undefined : event.target.value })
					}
					value={filter.source ?? "*"}
				>
					<option value="*">{t("sourcesAll")}</option>
					{loaded?.sources.map((source) => (
						<option key={source.owner} value={source.owner}>
							{name(source.owner)}
						</option>
					))}
				</select>
				<select
					aria-label={t("sourcesRole")}
					onChange={(event) => setFilter({ ...filter, role: event.target.value as Filter["role"] })}
					value={filter.role}
				>
					<option value="all">{t("sourcesRoleAll")}</option>
					<option value="mine">{t("sourcesRoleMine")}</option>
					<option value="review">{t("sourcesRoleReview")}</option>
				</select>
				<label>
					<input
						checked={filter.assigned}
						onChange={(event) => setFilter({ ...filter, assigned: event.target.checked })}
						type="checkbox"
					/>{" "}
					{t("sourcesAssigned")}
				</label>
				<Button disabled={action.pending || read === undefined} hierarchy="secondary" onClick={() => void load()}>
					{t("sourcesRefresh")}
				</Button>
				{loaded === undefined && action.pending ? <span>{t("sourcesReading")}</span> : null}
			</div>
			<ErrorLine text={action.error} />
			{loaded?.sources
				.filter((source) => source.error !== "" || source.more)
				.map((source) => (
					<p className={styles.problem} key={source.owner}>
						{name(source.owner)}: {source.error === "" ? t("sourcesMore") : source.error}
					</p>
				))}
			<div className={styles.columns}>
				{COLUMNS.map((column) => {
					const rows = items.filter((item) => columnOf(item) === column);
					return (
						<section aria-label={t(`column_${column}`)} className={styles.column} key={column}>
							<h2 className={styles.heading}>
								{t(`column_${column}`)} <span className={styles.quiet}>{rows.length}</span>
							</h2>
							{rows.map((item) => (
								<a className={styles.card} href={item.url} key={item.url} rel="noreferrer" target="_blank">
									<span className={styles.quiet}>
										{item.repo} #{item.number}
									</span>
									<span>{item.title}</span>
									<span className={styles.quiet}>
										{[
											item.pull ? t("sourcesPull") : t("sourcesIssue"),
											item.draft ? t("sourcesDraft") : "",
											item.decision === "approved" ? t("sourcesApproved") : "",
											item.decision === "changes" ? t("sourcesChanges") : "",
											item.asked ? t(item.direct ? "sourcesAsked" : "sourcesAskedTeam") : "",
											item.mine ? "" : item.author,
										]
											.filter(Boolean)
											.join(" · ")}
									</span>
								</a>
							))}
						</section>
					);
				})}
			</div>
		</div>
	);
}
