// Reads the items of every source from GitHub, on the board's machine. Nothing is kept.
//
// The sources are the API addresses in the machine's global or system git config (see server/github.ts):
// `kanbanestrator.<owner>.api` is that owner; `kanbanestrator.api` covers every other owner.

import type { Run } from "../server/git.ts";
import { GitHubProblem, refusal, request } from "../server/github.ts";
import type { Item } from "./items.ts";

export type Source = { readonly owner: string; readonly api: string; readonly tokenCommand: string };

/** What one source answered: `error` in words when it failed, `more` when it has more than was read. */
export type SourceState = { readonly owner: string; readonly error: string; readonly more: boolean };

const PAGE = 50;
const PAGES = 3;

async function config(run: Run, cwd: string): Promise<Map<string, string>> {
	const found = new Map<string, string>();
	// Global settings win over the system's, as with git.
	for (const scope of ["--system", "--global"]) {
		const answer = await run(
			["git", "config", scope, "--includes", "--get-regexp", "^kanbanestrator\\..*(api|tokencommand)$"],
			{ cwd, timeout: 60 },
		);
		if (answer.code !== 0) continue;
		for (const line of answer.out.split("\n")) {
			const space = line.indexOf(" ");
			if (space > 0) found.set(line.slice(0, space), line.slice(space + 1).trim());
		}
	}
	return found;
}

export async function sources(run: Run, cwd: string): Promise<Source[]> {
	const set = await config(run, cwd);
	// git lowercases the section and the key, and keeps the owner as written.
	const anyApi = set.get("kanbanestrator.api");
	const anyToken = set.get("kanbanestrator.tokencommand") ?? "";
	const owned: Source[] = [];
	for (const [name, value] of set) {
		const owner = /^kanbanestrator\.(.+)\.api$/.exec(name)?.[1];
		if (owner !== undefined)
			owned.push({ owner, api: value, tokenCommand: set.get(`kanbanestrator.${owner}.tokencommand`) ?? anyToken });
	}
	// Nothing set: no sources, and the board shows none.
	if (anyApi !== undefined || anyToken !== "")
		owned.unshift({ owner: "", api: anyApi ?? "https://api.github.com", tokenCommand: anyToken });
	return owned;
}

type Node = {
	readonly number: number;
	readonly title: string;
	readonly url: string;
	readonly updatedAt: string;
	readonly isDraft?: boolean;
	readonly reviewDecision?: string | null;
	readonly author: { readonly login: string } | null;
	readonly repository: { readonly nameWithOwner: string };
	readonly assignees: { readonly nodes: readonly { readonly login: string }[] };
};

const SHARED = "number title url updatedAt author { login } repository { nameWithOwner } assignees(first: 10) { nodes { login } }";
const QUERY = `query($query: String!, $cursor: String) {
  search(query: $query, type: ISSUE, first: ${PAGE}, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest { ${SHARED} isDraft reviewDecision } ... on Issue { ${SHARED} } }
  }
}`;

async function graphql<T>(run: Run, cwd: string, source: Source, query: string, variables: object): Promise<T> {
	const url = `${source.api.replace(/\/+$/, "")}/graphql`;
	const { status, data } = await request(run, cwd, source.tokenCommand, "POST", url, { query, variables });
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

async function read(run: Run, cwd: string, source: Source, all: readonly Source[]): Promise<{ items: Item[]; more: boolean }> {
	const { viewer } = await graphql<{ viewer: { login: string } }>(run, cwd, source, "query { viewer { login } }", {});
	const me = viewer.login;
	// The source that covers everything leaves out the owners that have one of their own.
	const scope =
		source.owner === ""
			? all.filter((each) => each.owner !== "").map((each) => ` -org:${each.owner}`).join("")
			: ` org:${source.owner}`;
	const items = new Map<string, Item>();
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
			const before = items.get(node.url);
			items.set(node.url, {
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
				asked: asked || (before?.asked ?? false),
				direct: direct || (before?.direct ?? false),
				assigned: node.assignees.nodes.some((each) => each.login === me),
				updatedAt: node.updatedAt,
			});
		}
	}
	return { items: [...items.values()], more };
}

/** Every source at once: one that fails is named, and the others still show. */
export async function collect(run: Run, cwd: string): Promise<{ items: Item[]; sources: SourceState[] }> {
	const all = await sources(run, cwd);
	const answers = await Promise.all(
		all.map(async (source) => {
			try {
				const { items, more } = await read(run, cwd, source, all);
				return { items, state: { owner: source.owner, error: "", more } };
			} catch (problem) {
				if (!(problem instanceof GitHubProblem)) throw problem;
				return { items: [], state: { owner: source.owner, error: problem.message, more: false } };
			}
		}),
	);
	const items = new Map<string, Item>();
	for (const answer of answers) for (const item of answer.items) if (!items.has(item.url)) items.set(item.url, item);
	return {
		items: [...items.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
		sources: answers.map((answer) => answer.state),
	};
}
