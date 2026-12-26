// The rules that place a GitHub item on the board. No state of its own: a column says what GitHub says.
// Data and pure functions only: the server and the page both import this.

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
	/** Closed or merged: listed only for a card that works on it. */
	readonly closed: boolean;
};

/** The stage of the board's columns it belongs in: what GitHub says, whatever an agent is doing. */
export function stageOf(item: Item): "backlog" | "working" | "review" | "done" {
	if (item.closed === true) return "done";
	if (item.asked && !item.mine) return "review";
	if (!item.pull) return "backlog";
	return item.draft || (item.mine && item.decision === "changes") ? "working" : "review";
}

/** Lower first: what waits for you by name. */
export const rankOf = (item: Item): number =>
	item.mine && item.decision !== "waiting" ? 0 : item.asked && item.direct ? 1 : 2;

export type Filter = {
	/** `undefined`: every source. */
	readonly source: string | undefined;
	/**
	 * `mine`: what you wrote. `asked`: others' work that waits on you, a review asked of you (a team of yours too) or
	 * assigned to you. The two sides of `adi_project_manager --role`.
	 */
	readonly role: "mine" | "asked" | "all";
};

export function shows(item: Item, filter: Filter): boolean {
	if (filter.source !== undefined && item.source !== filter.source) return false;
	if (filter.role === "mine") return item.mine;
	return filter.role === "all" || (!item.mine && (item.asked || item.assigned));
}

/** A pull request's branches, each as `owner/name:branch`. */
export type Branches = { readonly url: string; readonly head: string; readonly base: string };

/** A pull request among the ones stacked on each other: their addresses, the bottom one first. */
export type Stack = { readonly url: string; readonly chain: readonly string[] };

/**
 * One stands on another when its base branch is the other's head. Followed only while there is a single such neighbour,
 * as `adi_project_manager` does: where a stack forks, each branch of it shows its own way down.
 */
export function stacksOf(pulls: readonly Branches[]): Stack[] {
	const only = (found: readonly Branches[]) => (found.length === 1 ? found[0] : undefined);
	return pulls.flatMap((pull) => {
		const chain = [pull];
		const grow = (next: () => Branches | undefined, add: (each: Branches) => void) => {
			for (let each = next(); each !== undefined && !chain.includes(each); each = next()) add(each);
		};
		grow(
			() => only(pulls.filter((each) => each.head === chain[0]!.base)),
			(each) => chain.unshift(each),
		);
		grow(
			() => only(pulls.filter((each) => each.base === chain.at(-1)!.head)),
			(each) => chain.push(each),
		);
		return chain.length === 1 ? [] : [{ url: pull.url, chain: chain.map((each) => each.url) }];
	});
}

export const ITEM = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/(?:pull|issues)\/(\d+)$/;

/** The pull request or issue a card is about: the address its description starts with. */
export const itemOf = (text: string): string | undefined => {
	const [first = ""] = text.trim().split(/\s/);
	return ITEM.test(first) ? first : undefined;
};


/** The line of a card's description that names the folder its agent's session starts in. */
export const FOLDER_LINE = "Working directory: ";

export const folderOf = (description: string): string | undefined =>
	description.split("\n").find((line) => line.startsWith(FOLDER_LINE))?.slice(FOLDER_LINE.length).trim() || undefined;

/** The line of a card's description that names the workspace its agent's session is made in. */
const WORKSPACE_LINE = "Workspace: ";

export const workspaceOf = (description: string): string | undefined =>
	description.split("\n").find((line) => line.startsWith(WORKSPACE_LINE))?.slice(WORKSPACE_LINE.length).trim() ||
	undefined;

/** The description naming `workspace` and no other; `undefined`: naming none. */
export const inWorkspace = (description: string, workspace: string | undefined): string => {
	const rest = description.split("\n").filter((line) => !line.startsWith(WORKSPACE_LINE));
	if (workspace !== undefined) rest.push("", `${WORKSPACE_LINE}${workspace}`);
	return rest.join("\n").trim();
};

/** What an item's agent is doing, as the board's filter names it. */
export type Agent = "none" | "running" | "needs" | "stuck" | "idle" | "done";
