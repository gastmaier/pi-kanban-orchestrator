// Reads the sources on the machine the board's workspace works on.

import {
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
	str,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { messages } from "../messages.ts";
import { boardPlugin } from "../plugin.ts";
import { runOn } from "../server/machine.ts";
import { collect } from "./collect.ts";
import { Snapshot, SourcesKind } from "./contract.ts";

const Row = obj({ thing: str(), body: Snapshot });

const SourcesStore = boardPlugin.local("sources-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(Row, { one: obj({ thing: str() }) }),
		put: method(Row),
	},
});

const Snapshots = boardPlugin.table("source-snapshots", {
	version: 1,
	columns: { thing: str(), body: json(Snapshot, { version: 1 }) },
	key: ["thing"],
});

function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SourcesStore, (_params, self) => {
		const snapshots = self.table(Snapshots);
		return {
			rows: self.queries(
				snapshots,
				{ map: (row) => row, reads: ["thing", "body"] },
				{ one: ({ thing }: { thing: string }) => query(Snapshots).where((row) => eq(row.thing, thing)) },
			),
			put: (row, ctx) => self.tx(async (tx) => void tx.put(snapshots, row), ctx),
		};
	});
}

export function serveSources(host: FacetHost<PiRoamPrincipal>): void {
	serveStore(host);
	thingServer(host, SourcesKind, {
		implement: ({ thing, workspace, self }) => {
			const store = self.get(SourcesStore, {});
			const rows = self.liveQuery(store.rows.one, { thing }, { first: 1 });
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);
			return {
				snapshot: () => self.derive([rows], ([{ rows }]) => rows[0]?.body ?? null),
				load: async (_, ctx) => {
					const { location } = await runtime.value.host.root((root) => nearestDefaults(workspace, root), ctx, {
						principal: ctx.principal,
					});
					if (location === null)
						throw invalid("args", "kanbanestrator: no machine", { message: messages.message("sourcesNoMachine") });
					const folder = location.kind === "folder" ? location.location : undefined;
					const machine = folder?.machine ?? (location.kind === "scratch" ? location.machine : undefined);
					if (machine === undefined)
						throw invalid("args", "kanbanestrator: no machine", { message: messages.message("sourcesNoMachine") });
					const run = await runOn(things, keep.value, workspace, machine, ctx);
					const read = await collect(run, folder?.folder ?? "/");
					await store.put({ thing, body: { ...read, readAt: epochNow() } }, ctx);
					return read;
				},
			};
		},
	});
}
