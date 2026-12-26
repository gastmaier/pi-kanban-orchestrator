// The one thing kept of a sources board: its last answer.

import {
	type FacetHost,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	eq,
	str,
} from "@earendil-works/pi-roam/v1";
import { boardPlugin } from "../plugin.ts";
import { Snapshot } from "./contract.ts";

const Row = obj({ thing: str(), body: Snapshot });

export const SourcesStore = boardPlugin.local("sources-store", {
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

export function serveSourcesStore(host: FacetHost<PiRoamPrincipal>): void {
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
