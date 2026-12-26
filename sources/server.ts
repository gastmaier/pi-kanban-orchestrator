// Reads the sources on the machine the board's workspace works on.

import { type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { messages } from "../messages.ts";
import { runOn } from "../server/machine.ts";
import { collect } from "./collect.ts";
import { SourcesKind } from "./contract.ts";

export function serveSources(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, SourcesKind, {
		implement: ({ workspace, self }) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);
			return {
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
					return collect(run, folder?.folder ?? "/");
				},
			};
		},
	});
}
