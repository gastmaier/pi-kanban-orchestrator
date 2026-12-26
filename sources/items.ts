// What an aggregated board shows, and the rules that place it. No state of its own: a column says what the source says.
// Data and pure functions only: the server and the page both import this.

export const COLUMNS = ["needs", "agent", "ready", "review", "progress", "backlog"] as const;
export type Column = (typeof COLUMNS)[number];

export type Item = {
	/** The source it came from: an owner, or `""` for the one that covers every other owner. */
	readonly source: string;
	readonly url: string;
	/** `owner/name`. */
	readonly repo: string;
	readonly number: number;
	readonly pull: boolean;
	readonly title: string;
	readonly author: string;
	readonly draft: boolean;
	readonly decision: "approved" | "changes" | "waiting";
	/** You wrote it. */
	readonly mine: boolean;
	/** Your review is asked for. */
	readonly asked: boolean;
	/** It is asked of you by name, not only of a team of yours. */
	readonly direct: boolean;
	/** You are among its assignees. */
	readonly assigned: boolean;
	readonly updatedAt: string;
};

/** `agent`: what the card working on it says, when one does. */
export function columnOf(item: Item, agent?: "needs" | "working"): Column {
	if (agent !== undefined) return agent === "needs" ? "needs" : "agent";
	if (item.asked && !item.mine) return "needs";
	if (!item.pull) return "backlog";
	if (item.mine && item.decision === "changes") return "needs";
	if (item.draft) return "progress";
	return item.mine && item.decision === "approved" ? "ready" : "review";
}

export type Filter = {
	/** `undefined`: every source. */
	readonly source: string | undefined;
	/** `mine`: what you wrote or are assigned; `review`: what waits for your review. */
	readonly role: "all" | "mine" | "review";
	/** Only what you are assigned, or asked to review by name. */
	readonly assigned: boolean;
};

export function shows(item: Item, filter: Filter): boolean {
	if (filter.source !== undefined && item.source !== filter.source) return false;
	if (filter.role === "mine" && !(item.mine || item.assigned)) return false;
	if (filter.role === "review" && !item.asked) return false;
	return !filter.assigned || item.assigned || item.direct;
}
