// A card's session may be made in another workspace than its board's.

import { type Ctx, type PiRoamPrincipal, type SessionId, until, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";

/** The workspace a session is in. */
export async function parentOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<WorkspaceId | undefined> {
	const own = await ctx.get(Workspace, { workspace: session as string as WorkspaceId });
	return (await until(own.info, () => true, ctx)).parent ?? undefined;
}
