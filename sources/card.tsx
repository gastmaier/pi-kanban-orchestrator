// The pull request or issue of a card, at the top of the card: what one looks at before anything an agent said.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { Card } from "../contract.ts";
import { useT } from "../web/card-state.ts";
import styles from "../web/board.module.css";
import type { BoardHeld } from "../web/board-hold.ts";
import type { Detail } from "./contract.ts";

/** What was read before, so a card opened again shows at once. */
const seen = new Map<string, Detail>();

export function GitHubCard({ held, card }: { held: BoardHeld; card: Card }) {
	const t = useT();
	const read = held.can.github;
	const action = useAction(held);
	const [detail, setDetail] = useState(() => seen.get(card.id));
	useEffect(() => {
		if (read === undefined) return;
		void action
			.overlap((ctx) => read.readItem({ card: card.id }, ctx))
			.then((result) => {
				if (result.kind !== "done") return;
				seen.set(card.id, result.value);
				setDetail(result.value);
			});
	}, [card.id, read === undefined]);
	if (detail === undefined)
		return action.error === undefined ? (
			<p className={styles.quiet}>{t("sourcesReading")}</p>
		) : (
			<ErrorLine text={action.error} />
		);
	const { checks } = detail;
	const link = (url: string, text: string) => (
		<a className={styles.link} href={url} rel="noreferrer" target="_blank">
			{text}
		</a>
	);
	return (
		<section className={styles.github}>
			<div className={styles.cardFoot}>
				<span className={styles.mark} data-tone={detail.state === "open" ? "information" : "quiet"}>
					{t(`itemState_${detail.state}`)}
				</span>
				{detail.decision === "waiting" ? null : (
					<span className={styles.mark} data-tone={detail.decision === "changes" ? "negative" : "information"}>
						{t(detail.decision === "changes" ? "sourcesChanges" : "sourcesApproved")}
					</span>
				)}
				<span className={styles.quiet}>{detail.author}</span>
				{link(detail.url, t("openGitHub"))}
			</div>
			{detail.pull ? (
				<p className={styles.quiet}>
					<code>{detail.head}</code> → <code>{detail.base}</code> · {t("itemSize", detail.commits, detail.files)} ·{" "}
					<span className={styles.added}>+{detail.additions}</span>{" "}
					<span className={styles.removedLines}>−{detail.deletions}</span>
				</p>
			) : null}
			{detail.pull ? (
				<>
					<h3>{checks.known ? t("itemChecks", checks.passed, checks.failed.length, checks.pending) : t("itemNoChecks")}</h3>
					{checks.failed.map((check) => (
						<div key={`${check.name}${check.url}`}>✗ {check.url === "" ? check.name : link(check.url, check.name)}</div>
					))}
					<h3>{t("itemThreads", detail.threads.length, detail.resolved)}</h3>
				</>
			) : null}
			{detail.threads.map((thread) => (
				<div className={styles.gitThread} key={thread.comments[0]?.url}>
					{link(thread.comments[0]?.url ?? detail.url, thread.line === 0 ? thread.path : `${thread.path}:${thread.line}`)}
					{thread.outdated ? <span className={styles.quiet}> · {t("itemOutdated")}</span> : null}
					{thread.comments.map((comment) => (
						<Said body={comment.body} key={comment.url} who={comment.author} />
					))}
				</div>
			))}
			{detail.reviews.map((review) => (
				<Said
					body={review.body}
					key={review.url}
					who={`${review.author} · ${review.state.toLowerCase().replaceAll("_", " ")}`}
				/>
			))}
			{detail.comments.map((comment) => (
				<Said body={comment.body} key={comment.url} who={comment.author} />
			))}
			{detail.body.trim() === "" ? null : (
				<details>
					<summary>{t("itemDescription")}</summary>
					<div className={styles.words}>
						<Markdown text={detail.body} />
					</div>
				</details>
			)}
		</section>
	);
}

function Said({ who, body }: { who: string; body: string }) {
	return (
		<div>
			<strong>{who}</strong>
			{body.trim() === "" ? null : (
				<div className={styles.words}>
					<Markdown text={body} />
				</div>
			)}
		</div>
	);
}
