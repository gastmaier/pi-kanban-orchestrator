// Reads the items of every source from GitHub, on the board's machine. Nothing is kept.
//
// The sources are the `kanbanestrator.owner` values of the machine's git config (see server/github.ts); `*` stands for
// every owner not named. None: the board shows nothing of GitHub.

import type { Run } from "../server/git.ts";
import { endpoint, GitHubProblem, refusal, request, settings } from "../server/github.ts";
import { type Branches, type Item, type Stack, stacksOf } from "./items.ts";

/** `owner` `""`: every owner without a source of their own. */
export type Source = { readonly owner: string; readonly url: string; readonly tokenCommand: string };

/** What one source answered: `error` in words when it failed, `more` when it has more than was read. */
export type SourceState = { readonly owner: string; readonly error: string; readonly more: boolean };

const PAGE = 50;
const PAGES = 3;

export async function sources(run: Run, cwd: string): Promise<Source[]> {
	const owners = await settings(run, cwd, "owner");
	const { api, tokenCommand } = await endpoint(run, cwd);
	// A search names no owner in its path: a proxy takes it in front, to pick the token. GitHub itself takes none.
	return owners.map((name) => {
		const owner = name === "*" ? "" : name;
		const front = owner === "" || api === "https://api.github.com" ? "" : `/${owner}`;
		return { owner, url: `${api}${front}/graphql`, tokenCommand };
	});
}

type Node = {
	readonly number: number;
	readonly title: string;
	readonly url: string;
	readonly updatedAt: string;
	readonly isDraft?: boolean;
	readonly reviewDecision?: string | null;
	readonly baseRefName?: string;
	readonly headRefName?: string;
	/** `null`: the fork is gone. */
	readonly headRepository?: { readonly nameWithOwner: string } | null;
	readonly author: { readonly login: string } | null;
	readonly repository: { readonly nameWithOwner: string };
	readonly assignees: { readonly nodes: readonly { readonly login: string }[] };
};

const SHARED = "number title url updatedAt author { login } repository { nameWithOwner } assignees(first: 10) { nodes { login } }";
const QUERY = `query($query: String!, $cursor: String) {
  search(query: $query, type: ISSUE, first: ${PAGE}, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest { ${SHARED} isDraft reviewDecision baseRefName headRefName headRepository { nameWithOwner } } ... on Issue { ${SHARED} } }
  }
}`;

async function graphql<T>(run: Run, cwd: string, source: Source, query: string, variables: object): Promise<T> {
	const { status, data } = await request(run, cwd, source.tokenCommand, "POST", source.url, { query, variables });
	const answer = data as { data?: T; errors?: readonly { message?: string }[] };
	if (status !== 200 || answer.data === undefined || (answer.errors?.length ?? 0) > 0)
		throw new GitHubProblem(`GitHub answered ${status}: ${refusal(data)}`);
	return answer.data;
}

async function search(run: Run, cwd: string, source: Source, query: string): Promise<{ nodes: Node[]; more: boolean }> {
	type Found = { search: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: (Node | null)[] } };
	const nodes: Node[] = [];
	let cursor: string | null = null;
	for (let page = 0; page < PAGES; page++) {
		const found: Found = await graphql<Found>(run, cwd, source, QUERY, { query, cursor });
		for (const node of found.search.nodes) if (node?.url !== undefined) nodes.push(node);
		if (!found.search.pageInfo.hasNextPage) return { nodes, more: false };
		cursor = found.search.pageInfo.endCursor;
	}
	return { nodes, more: true };
}

function itemFrom(node: Node, source: Source, me: string): Item {
	return {
		source: source.owner,
		url: node.url,
		repo: node.repository.nameWithOwner,
		number: node.number,
		pull: node.isDraft !== undefined,
		title: node.title,
		author: node.author?.login ?? "",
		draft: node.isDraft ?? false,
		decision:
			node.reviewDecision === "APPROVED"
				? "approved"
				: node.reviewDecision === "CHANGES_REQUESTED"
					? "changes"
					: "waiting",
		mine: node.author?.login === me,
		asked: false,
		direct: false,
		assigned: node.assignees.nodes.some((each) => each.login === me),
		updatedAt: node.updatedAt,
		closed: false,
	};
}

async function read(
	run: Run,
	cwd: string,
	source: Source,
	all: readonly Source[],
): Promise<{ items: Item[]; branches: Branches[]; more: boolean }> {
	const { viewer } = await graphql<{ viewer: { login: string } }>(run, cwd, source, "query { viewer { login } }", {});
	const me = viewer.login;
	// The source that covers everything leaves out the owners that have one of their own.
	const scope =
		source.owner === ""
			? all.filter((each) => each.owner !== "").map((each) => ` -org:${each.owner}`).join("")
			: ` org:${source.owner}`;
	const items = new Map<string, Item>();
	const branches = new Map<string, Branches>();
	let more = false;
	// Each query says `is:pr` or `is:issue`: without it, a fine-grained token's search silently finds nothing.
	const searches = ([
		[`is:pr author:${me}`, false, false],
		[`is:issue author:${me}`, false, false],
		[`is:pr assignee:${me}`, false, false],
		[`is:issue assignee:${me}`, false, false],
		[`is:pr review-requested:${me}`, true, false],
		[`is:pr user-review-requested:${me}`, true, true],
	] as const).map(async ([query, asked, direct]) => {
		const found = await search(run, cwd, source, `is:open archived:false ${query} sort:updated-desc${scope}`);
		return { ...found, asked, direct };
	});
	for (const found of await Promise.all(searches)) {
		const { asked, direct } = found;
		more ||= found.more;
		for (const node of found.nodes) {
			if (node.headRepository)
				branches.set(node.url, {
					url: node.url,
					head: `${node.headRepository.nameWithOwner}:${node.headRefName}`,
					base: `${node.repository.nameWithOwner}:${node.baseRefName}`,
				});
			const before = items.get(node.url);
			items.set(node.url, {
				...itemFrom(node, source, me),
				asked: asked || (before?.asked ?? false),
				direct: direct || (before?.direct ?? false),
			});
		}
	}
	return { items: [...items.values()], branches: [...branches.values()], more };
}

const ITEM_FIELDS = `__typename ... on PullRequest { ${SHARED} state isDraft reviewDecision } ... on Issue { ${SHARED} state }`;

/** The items at `urls` of one source, open or not; what can't be read is left out. */
async function lookUp(run: Run, cwd: string, source: Source, urls: readonly string[]): Promise<Item[]> {
	if (urls.length === 0) return [];
	const query = `query { ${urls.map((url, at) => `i${at}: resource(url: ${JSON.stringify(url)}) { ${ITEM_FIELDS} }`).join(" ")} }`;
	const found = await graphql<Record<string, (Node & { state: string }) | null>>(run, cwd, source, query, {});
	return Object.values(found).flatMap((node) =>
		node?.url === undefined
			? []
			: [{ ...itemFrom(node, source, ""), closed: node.state !== "OPEN" }],
	);
}

/**
 * Every source at once: one that fails is named, and the others still show. `wanted`: items that must be listed, open or
 * not (those cards work on).
 */
export async function collect(
	run: Run,
	cwd: string,
	wanted: readonly string[] = [],
): Promise<{ items: Item[]; sources: SourceState[]; stacks: Stack[] }> {
	const all = await sources(run, cwd);
	const answers = await Promise.all(
		all.map(async (source) => {
			try {
				const { items, branches, more } = await read(run, cwd, source, all);
				return { items, branches, state: { owner: source.owner, error: "", more } };
			} catch (problem) {
				if (!(problem instanceof GitHubProblem)) throw problem;
				return { items: [], branches: [], state: { owner: source.owner, error: problem.message, more: false } };
			}
		}),
	);
	const items = new Map<string, Item>();
	for (const answer of answers) for (const item of answer.items) if (!items.has(item.url)) items.set(item.url, item);
	const owned = (url: string) => {
		const owner = url.split("/")[3]?.toLowerCase() ?? "";
		return all.find((each) => each.owner.toLowerCase() === owner) ?? all.find((each) => each.owner === "");
	};
	const missing = wanted.filter((url) => !items.has(url));
	for (const source of all) {
		const urls = missing.filter((url) => owned(url) === source);
		// A look-up that fails leaves its cards where they are.
		const found = await lookUp(run, cwd, source, urls).catch(() => []);
		for (const item of found) items.set(item.url, item);
	}
	return {
		items: [...items.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
		sources: answers.map((answer) => answer.state),
		stacks: stacksOf(answers.flatMap((answer) => answer.branches)),
	};
}
