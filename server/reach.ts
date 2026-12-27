// A workspace can hide what comes down to it (a project does by default): an agent there can't reach the board then,
// so none of the card tools work.

import { type Context, type ThingId, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";

/** Switches the board on in `place`, where an agent of it is about to start. */
export async function showBoard(
	root: { get(contract: typeof Workspace, params: { workspace: WorkspaceId }): Promise<unknown> },
	board: ThingId,
	place: WorkspaceId,
	context: Context,
): Promise<void> {
	try {
		const ref = (await root.get(Workspace, { workspace: place })) as Parameters<typeof withTicks>[0];
		const hide = withTicks(ref as never, "hide") as
			| { hideThing(input: { thing: ThingId; shown: boolean }, context: Context): Promise<unknown> }
			| undefined;
		await hide?.hideThing({ thing: board, shown: true }, context);
	} catch (error) {
		// The start goes on: the agent says so if it can't reach the board.
		console.warn(`kanbanestrator: the board was not switched on in ${place}: ${(error as Error).message}`);
	}
}
