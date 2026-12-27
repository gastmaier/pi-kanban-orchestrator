// A card's session may be made in another workspace than its board's.

import { type Ctx, type PiRoamPrincipal, type SessionId, until, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";

/** The workspace a session is in. */
export async function parentOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<WorkspaceId | undefined> {
	const own = await ctx.get(Workspace, { workspace: session as string as WorkspaceId });
	return (await until(own.info, () => true, ctx)).parent ?? undefined;
}

/** Archives a session in the workspace it is in: Move is needed there, not at the board's. */
export async function archiveSession(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const parent = await parentOf(session, ctx);
	if (parent === undefined) return;
	const move = withTicks(await ctx.get(Workspace, { workspace: parent }), "move");
	await move?.archiveWorkspace({ workspace: session as string as WorkspaceId, archived: true }, ctx);
}
