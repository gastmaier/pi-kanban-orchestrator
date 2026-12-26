// The plugin on the page: the board as a view (in Coding and anywhere else) and the review form on request cards.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	type RequestFormProps,
	requestForm,
	type ThingSettingsProps,
	type ThingViewProps,
	thingPage,
	useLinks,
	useWorkspace,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { BoardKind, BoardView, Review } from "./contract.ts";
import { messages } from "./messages.ts";
import { cardParts } from "./web/card/card-view.tsx";
import { actionsPart } from "./web/panel-actions.tsx";
import { Board } from "./web/app/board-page.tsx";
import { type AppRoute, appRoute } from "./web/app/route.ts";
import { BoardMake, BoardSettings } from "./web/board/settings.tsx";
import styles from "./web/board.module.css";
import { BOARD_READ } from "./web/board-hold.ts";
import { useT } from "./web/card-state.ts";

export default defineFacet((_host, self) => {
	thingPage(self, BoardKind, {
		title: messages.message("kindTitle"),
		icon: ViewColumn2Icon,
		views: [
			{
				id: BoardView,
				title: messages.message("view"),
				area: "main",
				component: BoardInView,
				route: appRoute,
				read: BOARD_READ,
			},
		],
		make: { component: BoardMake },
		settings: { component: SettingsPart, read: BOARD_READ },
	});
	self.contribute(SessionParts, [...cardParts, actionsPart]);
	requestForm(self, Review, ReviewForm);
	self.contribute(Translations, messages.translations);
});

function BoardInView({ workspace, thing, held, route }: ThingViewProps<typeof BoardKind, typeof BOARD_READ, AppRoute>) {
	const place = useWorkspace(workspace, ["info"]);
	const name = place.kind === "ready" ? place.held.data.info.name : "";
	return <Board held={held} name={name} route={route} thing={thing} workspace={workspace} />;
}

function SettingsPart({ workspace, held }: ThingSettingsProps<typeof BoardKind, typeof BOARD_READ>) {
	return <BoardSettings held={held} workspace={workspace} />;
}

type ReviewProps = RequestFormProps<
	{ board: string; card: string; number: number; title: string; summary: string },
	{ land: true } | { land: false; text: string }
>;

/** A review where Roam shows requests: mark it done, say what to change, or go and look at the card. */
function ReviewForm({ input, workspace, canAnswer, pending, answer }: ReviewProps) {
	const t = useT();
	const links = useLinks();
	const [text, setText] = useState<string>();
	const off = !canAnswer || pending;
	return (
		<div className={styles.needs} data-tone="information">
			<div className={styles.words}>
				<Markdown text={input.summary} />
			</div>
			{text === undefined ? null : (
				<textarea
					aria-label={t("whatChanges")}
					className={styles.field}
					onChange={(event) => setText(event.target.value)}
					placeholder={t("whatChanges")}
					rows={3}
					value={text}
				/>
			)}
			<div className={styles.buttons}>
				{text === undefined ? (
					<>
						<Button disabled={off} hierarchy="primary" onClick={() => void answer({ land: true })}>
							{t("markDone")}
						</Button>
						<Button disabled={off} hierarchy="secondary" onClick={() => setText("")}>
							{t("requestChanges")}
						</Button>
					</>
				) : (
					<>
						<Button
							disabled={off || text.trim() === ""}
							hierarchy="primary"
							onClick={() => void answer({ land: false, text: text.trim() })}
						>
							{t("sendChanges")}
						</Button>
						<Button hierarchy="tertiary" onClick={() => setText(undefined)}>
							{t("cancel")}
						</Button>
					</>
				)}
				<a
					className={styles.link}
					href={links.href(
						{ kind: "thing", workspace, thing: input.board as never },
						{ kind: "piece", piece: ["~changes", input.card] },
					)}
				>
					{t("seeChanges")}
				</a>
				<a
					className={styles.link}
					href={links.href(
						{ kind: "thing", workspace, thing: input.board as never },
						{ kind: "piece", piece: ["~card", input.card] },
					)}
				>
					{t("card")} #{input.number}
				</a>
			</div>
		</div>
	);
}
