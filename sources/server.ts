// Reads GitHub on the machine of the board (or of its place), and keeps the last answer.

import {
	type Context,
	epochNow,
	eq,
	type FacetHost,
	invalid,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	type Reference,
	str,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import type { MachineKeep } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { messages } from "../messages.ts";
import { boardPlugin } from "../plugin.ts";
import { GitProblem, type Run } from "../server/git.ts";
import { runOn } from "../server/machine.ts";
import { collect } from "./collect.ts";
import { Snapshot, Stacks } from "./contract.ts";

const Row = obj({ thing: str(), body: Snapshot });
const StackRow = obj({ thing: str(), body: Stacks });

export const SourcesStore = boardPlugin.local("sources-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(Row, { one: obj({ thing: str() }) }),
		stacks: queries(StackRow, { one: obj({ thing: str() }) }),
		put: method(obj({ thing: str(), body: Snapshot, stacks: Stacks })),
	},
});

const Snapshots = boardPlugin.table("github-answers", {
	version: 1,
	columns: { thing: str(), body: json(Snapshot, { version: 1 }) },
	key: ["thing"],
});

const Stacked = boardPlugin.table("github-stacks", {
	version: 1,
	columns: { thing: str(), body: json(Stacks, { version: 1 }) },
	key: ["thing"],
});

export function serveSourcesStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SourcesStore, (_params, self) => {
		const snapshots = self.table(Snapshots);
		const stacked = self.table(Stacked);
		return {
			rows: self.queries(
				snapshots,
				{ map: (row) => row, reads: ["thing", "body"] },
				{ one: ({ thing }: { thing: string }) => query(Snapshots).where((row) => eq(row.thing, thing)) },
			),
			stacks: self.queries(
				stacked,
				{ map: (row) => row, reads: ["thing", "body"] },
				{ one: ({ thing }: { thing: string }) => query(Stacked).where((row) => eq(row.thing, thing)) },
			),
			put: ({ thing, body, stacks }, ctx) =>
				self.tx(async (tx) => {
					tx.put(snapshots, { thing, body });
					tx.put(stacked, { thing, body: stacks });
				}, ctx),
		};
	});
}

/** Programs on the board's machine, and the folder they start in. */
export async function machineOf(
	at: {
		readonly things: Reference<typeof Things>;
		readonly keep: MachineKeep;
		readonly runtime: ServerRuntime;
		readonly workspace: WorkspaceId;
		/** The board's own folder, when it has one. */
		readonly folder: { readonly machine: string; readonly folder: string } | null;
	},
	context: Context<PiRoamPrincipal>,
) {
	let folder = at.folder;
	if (folder === null) {
		const { location } = await at.runtime.host.root((root) => nearestDefaults(at.workspace, root), context, {
			principal: context.principal,
		});
		if (location?.kind === "folder") folder = location.location;
	}
	if (folder === null)
		throw invalid("args", "kanbanestrator: no machine", { message: messages.message("sourcesNoMachine") });
	const run = await runOn(at.things, at.keep, at.workspace, folder.machine as never, context);
	return { run, cwd: folder.folder };
}

export async function readSources(
	at: Parameters<typeof machineOf>[0],
	wanted: readonly string[],
	context: Context<PiRoamPrincipal>,
) {
	const { run, cwd } = await machineOf(at, context);
	return { ...(await collect(run, cwd, wanted)), readAt: epochNow() };
}

/** `folder` (a full path, or below `~`) on the run's machine as a full path, made when it isn't there. */
export async function madeFolder(run: Run, cwd: string, folder: string): Promise<string> {
	const script = `d=$1; case $d in "~"|"~/"*) d=$HOME\${d#"~"};; /*) ;; *) echo "Give a full path, or one below ~." >&2; exit 2;; esac
mkdir -p -- "$d" && cd -- "$d" && pwd`;
	const answer = await run(["sh", "-c", script, "sh", folder], { cwd, timeout: 60 });
	if (answer.code !== 0) throw new GitProblem(`The working directory ${folder} can't be used. ${answer.err.trim()}`);
	return answer.out.trim();
}
