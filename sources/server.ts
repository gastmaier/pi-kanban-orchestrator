// Reads the sources on the machine the board's workspace works on.

import { epochNow, type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { messages } from "../messages.ts";
import { runOn } from "../server/machine.ts";
import { collect } from "./collect.ts";
import { SourcesKind } from "./contract.ts";
import { SourcesStore, serveSourcesStore } from "./store.ts";

export function serveSources(host: FacetHost<PiRoamPrincipal>): void {
	serveSourcesStore(host);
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
