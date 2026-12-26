// Talking to a board's orchestrator: its one long session beside the board, and before that the field whose first
// message makes it. Also the strip of its runs above the columns.

import { Button } from "@earendil-works/elanor-react";
import { uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	CloseIcon,
	DockToRightIcon,
	EditIcon,
	ErrorLine,
	OpenInFullIcon,
	SmartToyIcon,
	useAction,
	useNarrowViewport,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { useRef } from "react";
import { isAbandoned, isDone, markOf } from "../../shared/cards.ts";
import styles from "../board.module.css";
import type { BoardHeld } from "../board-hold.ts";
import { byIdOf } from "../card/actions.tsx";
import { useT } from "../card-state.ts";
import { WithPanelActions } from "../panel-actions.tsx";
import { Composer, type DraftNow, useDraft } from "../parts/composer.tsx";
import { WorkspaceSelect, useProject } from "../parts/workspace-select.tsx";
import { Wide } from "../slots.ts";

/** Sends a draft to the orchestrator; a retry of the same words says them once. */
/** `workspace`: where the orchestrator is made, if this is the first it hears. */
export function useTell(held: BoardHeld, draft: DraftNow, told: () => void, workspace?: string) {
	const action = useAction(held);
	const id = useRef(uuidv7());
	const tell = held.can.write?.tell;
	const send = () => {
		if (draft.empty || draft.uploading || tell === undefined) return;
		void action
			.run((ctx) =>
				tell(
					{
						id: id.current,
						text: draft.text.trim(),
						files: draft.files.map((file) => file.id),
						...(workspace === undefined ? {} : { workspace }),
					},
					ctx,
				),
			)
			.then((result) => {
				if (result.kind !== "done") return;
				id.current = uuidv7();
				draft.clear();
				told();
			});
	};
	return { send, pending: action.pending, error: action.error };
}

export function OrchestratorPanel({
	held,
	root,
	board,
	onClose,
	onGuide,
}: {
	held: BoardHeld;
	/** The board's own workspace. */
	root: WorkspaceId;
	board: string;
	onClose: () => void;
	onGuide: () => void;
}) {
	const t = useT();
	const narrow = useNarrowViewport();
	const [wide, setWide] = usePageSlot(Wide);
	const { session } = held.data.orchestrator;
	const both = wide && !narrow;
	const head = (
		<>
				<SmartToyIcon />
				<b className={styles.grow}>{t("orchestrator")}</b>
				<button
					aria-label={t("guide")}
					className={styles.iconButton}
					onClick={onGuide}
					title={t("guide")}
					type="button"
				>
					<EditIcon />
				</button>
				{narrow ? null : (
					<button
						aria-label={t(both ? "narrow" : "widen")}
						className={styles.iconButton}
						onClick={() => setWide(!wide)}
						title={t(both ? "narrow" : "widen")}
						type="button"
					>
						{both ? <DockToRightIcon /> : <OpenInFullIcon />}
					</button>
				)}
				<button aria-label={t("close")} className={styles.iconButton} onClick={onClose} type="button">
					<CloseIcon />
				</button>
		</>
	);
	return (
		<aside
			aria-label={t("orchestrator")}
			className={styles.panel}
			data-orchestrator=""
			data-wide={both ? "" : undefined}
		>
			{session === null ? (
				<>
					<header className={styles.panelHead}>{head}</header>
					<First board={board} held={held} root={root} />
				</>
			) : (
				<div className={styles.session}>
					<WithPanelActions actions={head}>
						<SessionFrame key={session} session={session} />
					</WithPanelActions>
				</div>
			)}
		</aside>
	);
}

/** Before its first message: what it is for, in things one might ask of it. */
function First({ held, board, root }: { held: BoardHeld; board: string; root: WorkspaceId }) {
	const project = useProject(root);
	const t = useT();
	const draft = useDraft(held, `${board}:orchestrator`);
	const { send, pending, error } = useTell(held, draft, () => {}, project.workspace);
	return (
		<div className={styles.details}>
			<p>{t("orchestratorIntro")}</p>
			<div className={styles.examples}>
				{[t("exampleRun"), t("examplePlan"), t("exampleState")].map((example) => (
					<button className={styles.example} key={example} onClick={() => draft.setText(example)} type="button">
						{example}
					</button>
				))}
			</div>
			<WorkspaceSelect {...project} />
			<Composer
				autoFocus
				draft={draft}
				error={error}
				held={held}
				label={t("tellOrchestrator")}
				onSubmit={send}
				placeholder={t("tellOrchestrator")}
			>
				<span className={styles.grow} />
				<Button disabled={draft.empty || draft.uploading || pending} hierarchy="primary" onClick={send}>
					{t("send")}
				</Button>
			</Composer>
		</div>
	);
}

/** The active runs: how far each is, and what holds it up. */
export function Runs({ held }: { held: BoardHeld }) {
	const t = useT();
	const action = useAction(held);
	const byId = byIdOf(held);
	const active = held.data.runs.filter((run) => run.state === "active");
	if (active.length === 0) return null;
	return (
		<div className={styles.runs}>
			{active.map((run) => {
				const cards = run.cards.flatMap((id) => byId.get(id) ?? []);
				const marks = cards.map((card) => markOf(card, byId));
				const count = (...which: string[]) => marks.filter((mark) => which.includes(mark)).length;
				const done = cards.filter(isDone).length;
				const given = cards.filter(isAbandoned).length;
				const parts = [
					t("runDone", done, run.cards.length),
					...(given > 0 ? [t("runAbandoned", given)] : []),
					...(count("running", "working") > 0 ? [t("runRunning", count("running", "working"))] : []),
					...(count("queued", "blocked") > 0 ? [t("queuedCount", count("queued", "blocked"))] : []),
				];
				const needs = count("asking", "review", "failed", "stalled", "stopped");
				const write = held.can.write;
				return (
					<section aria-label={run.title} className={styles.run} data-run={run.id} key={run.id} title={run.goal}>
						<b className={styles.runTitle}>{run.title}</b>
						<progress aria-label={t("runDone", done, run.cards.length)} max={run.cards.length} value={done} />
						<span className={styles.quiet}>{parts.join(" · ")}</span>
						{needs === 0 ? null : (
							<span className={styles.mark} data-tone="warning">
								{t("runNeeds", needs)}
							</span>
						)}
						{write === undefined ? null : (
							<button
								className={styles.textButton}
								onClick={() => void action.run((ctx) => write.stopRun({ run: run.id }, ctx))}
								title={t("stopRunHelp")}
								type="button"
							>
								{t("stopRun")}
							</button>
						)}
					</section>
				);
			})}
			<ErrorLine text={action.error} />
		</div>
	);
}
