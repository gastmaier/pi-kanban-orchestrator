// Which project a new session is made in.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "../board.module.css";
import { useT } from "../card-state.ts";

const PREFERRED = "git-internal";

const REMEMBERED = "mitsuhiko.kanbanestrator.workspace";

/** The projects below `root` and the one chosen: the last one picked, else the preferred, else `root` itself. */
export function useProject(root: WorkspaceId) {
	const held = useWorkspace(root, ["children"]);
	const [picked, setPicked] = useState(() => localStorage.getItem(REMEMBERED));
	const projects =
		held.kind === "ready" ? held.held.data.children.rows.filter((row) => row.kind === "pi.coding.project") : [];
	const chosen =
		projects.find((row) => row.workspace === picked) ?? projects.find((row) => row.name === PREFERRED);
	const pick = (workspace: string) => {
		localStorage.setItem(REMEMBERED, workspace);
		setPicked(workspace);
	};
	return { projects, workspace: chosen?.workspace, pick };
}

export function WorkspaceSelect({ projects, workspace, pick }: ReturnType<typeof useProject>) {
	const t = useT();
	if (projects.length === 0) return null;
	return (
		<label className={styles.folder}>
			{t("sourcesWorkspace")}
			<select className={styles.select} onChange={(event) => pick(event.target.value)} value={workspace ?? ""}>
				{workspace === undefined ? <option value="">—</option> : null}
				{projects.map((row) => (
					<option key={row.workspace} value={row.workspace}>
						{row.name}
					</option>
				))}
			</select>
		</label>
	);
}
