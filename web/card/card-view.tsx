// A card's agent works in a session of its own: there the card is a view beside the conversation, moved and sized as any
// other, and opened by itself.

import { type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLinks, useThings, useWorkspace, ViewColumn2Icon } from "@earendil-works/pi-roam/v1/web";
import { type SessionPart, sidePart, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { BoardApp, BoardKind, type CardId } from "../../contract.ts";
import { messages } from "../../messages.ts";
import { boardPlugin } from "../../plugin.ts";
import { boardWeb } from "../../web-plugin.ts";
import styles from "../board.module.css";
import { useBoard } from "../board-hold.ts";
import { useT } from "../card-state.ts";
import { CardDetails } from "./card-panel.tsx";

const CardPane = boardWeb.sidePart<undefined>("card");

/** The card of `session`, on the board of the place the session is in. */
function useCardOf(session: SessionId) {
	// A session's place has the session's id.
	const own = useWorkspace(session as string as WorkspaceId, ["info"]);
	const parent = own.kind === "ready" ? own.held.data.info.parent : undefined;
	// The board is the nearest one at or above the session's place.
	const at = (parent ?? (session as string)) as WorkspaceId;
	const things = useThings(at, { kind: BoardKind });
	const row = parent === undefined || parent === null || things.kind !== "ready" ? undefined : things.rows.at(0);
	const thing = row?.thing;
	const workspace = row?.from ?? at;
	const hold = useBoard(workspace, thing);
	if (hold.kind !== "ready" || thing === undefined) return undefined;
	const card = hold.held.data.cards.find((each) => each.session === session);
	return card === undefined ? undefined : { card, held: hold.held, workspace, board: thing };
}

function CardView({ session }: { session: SessionId }) {
	const t = useT();
	const links = useLinks();
	const found = useCardOf(session);
	if (found === undefined) return <p className={styles.empty}>{t("noCardHere")}</p>;
	const { workspace, board } = found;
	const open = (card: CardId) =>
		links.open({ kind: "thing", workspace, thing: board }, { kind: "app", app: BoardApp, piece: ["~card", card] });
	return (
		<div className={styles.cardView}>
			<div className={styles.details}>
				<CardDetails {...found} onOpen={open} />
			</div>
		</div>
	);
}

/** Opens the Card view once in a card's session; draws nothing. */
function CardOpener({ session }: { session: SessionId }) {
	const side = useSessionSide();
	const card = useCardOf(session)?.card.id;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per card shown; closing it stays closed.
	useEffect(() => {
		if (card !== undefined) side?.open(CardPane, undefined, { focus: false });
	}, [card, side?.area]);
	return null;
}

export const cardParts: readonly SessionPart[] = [
	sidePart({
		token: CardPane,
		title: messages.message("cardView"),
		icon: ViewColumn2Icon,
		component: CardView,
		opens: "open",
	}),
	{ slot: "header", part: boardPlugin.id("card-opener"), component: CardOpener },
];
