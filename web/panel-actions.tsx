// A panel beside or around a session puts its buttons in that session's own header, not in a row of its own above it:
// the panel says which through this, and the plugin's header item draws them.

import type { SessionPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { createContext, type ReactNode, useContext } from "react";
import { boardPlugin } from "../plugin.ts";
import styles from "./board.module.css";

const PanelActions = createContext<ReactNode>(null);

export function WithPanelActions({ actions, children }: { actions: ReactNode; children: ReactNode }) {
	return <PanelActions.Provider value={actions}>{children}</PanelActions.Provider>;
}

/** Nothing in a session no panel of ours shows. */
function HeaderActions() {
	const actions = useContext(PanelActions);
	return actions === null ? null : <div className={styles.headerActions}>{actions}</div>;
}

export const actionsPart: SessionPart = { slot: "header", part: boardPlugin.id("panel-actions"), component: HeaderActions };
