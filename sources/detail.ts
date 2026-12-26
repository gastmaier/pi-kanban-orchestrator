// One pull request or issue, read from GitHub for the card that works on it.

import type { Run } from "../server/git.ts";
import { GitHubProblem, refusal, request } from "../server/github.ts";
import { sources } from "./collect.ts";
import { ITEM } from "./items.ts";
import type { Detail } from "./contract.ts";

const SAID = "author { login } body url";
const QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issueOrPullRequest(number: $number) {
      __typename
      ... on Issue { state title body author { login } comments(last: 20) { nodes { ${SAID} } } }
      ... on PullRequest {
        state isDraft title body author { login } baseRefName headRefName additions deletions changedFiles reviewDecision
        comments(last: 20) { nodes { ${SAID} } }
        reviews(last: 30) { nodes { state ${SAID} } }
        reviewThreads(first: 80) { nodes { path line isResolved isOutdated comments(first: 10) { nodes { ${SAID} } } } }
        all: commits { totalCount }
        head: commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
          ... on CheckRun { name status conclusion detailsUrl }
          ... on StatusContext { context state targetUrl }
        } } } } } }
      }
    }
  }
}`;

type Said = { readonly author: { readonly login: string } | null; readonly body: string; readonly url: string };
type Many<T> = { readonly nodes: readonly (T | null)[] };
type Check = {
	readonly name?: string;
	readonly status?: string;
	readonly conclusion?: string | null;
	readonly detailsUrl?: string | null;
	readonly context?: string;
	readonly state?: string;
	readonly targetUrl?: string | null;
};
type Node = {
	readonly __typename: "Issue" | "PullRequest";
	readonly state: string;
	readonly isDraft?: boolean;
	readonly title: string;
	readonly body: string;
	readonly author: { readonly login: string } | null;
	readonly baseRefName?: string;
	readonly headRefName?: string;
	readonly additions?: number;
	readonly deletions?: number;
	readonly changedFiles?: number;
	readonly reviewDecision?: string | null;
	readonly comments: Many<Said>;
	readonly reviews?: Many<Said & { readonly state: string }>;
	readonly reviewThreads?: Many<{
		readonly path: string;
		readonly line: number | null;
		readonly isResolved: boolean;
		readonly isOutdated: boolean;
		readonly comments: Many<Said>;
	}>;
	readonly all?: { readonly totalCount: number };
	readonly head?: Many<{ readonly commit: { readonly statusCheckRollup: { readonly contexts: Many<Check> } | null } }>;
};

const some = <T>(many: Many<T> | undefined): T[] => (many?.nodes ?? []).filter((each): each is T => each !== null);
const said = (each: Said) => ({ author: each.author?.login ?? "", body: each.body, url: each.url });

const PASSED = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

function checksOf(node: Node): Detail["checks"] {
	const commit = some(node.head)[0]?.commit;
	if (commit === undefined || commit === null) return { known: false, passed: 0, pending: 0, failed: [] };
	let passed = 0;
	let pending = 0;
	const failed: { name: string; url: string }[] = [];
	for (const check of some(commit.statusCheckRollup?.contexts)) {
		// A check run says how it ended; a commit status is its state.
		const ended = check.context === undefined ? (check.status === "COMPLETED" ? check.conclusion : "PENDING") : check.state;
		if (PASSED.has(ended ?? "")) passed++;
		else if (ended === "PENDING" || ended === "EXPECTED") pending++;
		else failed.push({ name: check.name ?? check.context ?? "", url: check.detailsUrl ?? check.targetUrl ?? "" });
	}
	return { known: true, passed, pending, failed };
}

export async function readDetail(run: Run, cwd: string, url: string): Promise<Detail> {
	const [, owner = "", name = "", number = ""] = ITEM.exec(url) ?? [];
	const all = await sources(run, cwd);
	const source = all.find((each) => each.owner.toLowerCase() === owner.toLowerCase()) ?? all.find((each) => each.owner === "");
	if (source === undefined) throw new GitHubProblem(`No source reads ${owner}.`);
	const variables = { owner, name, number: Number(number) };
	const { status, data } = await request(run, cwd, source.tokenCommand, "POST", source.url, { query: QUERY, variables });
	// What the token may not read comes as null beside an error: the rest still shows.
	const node = (data as { data?: { repository?: { issueOrPullRequest?: Node } | null } }).data?.repository
		?.issueOrPullRequest;
	if (status !== 200 || !node) throw new GitHubProblem(`GitHub answered ${status}: ${refusal(data)}`);
	const threads = some(node.reviewThreads);
	const state = node.state.toLowerCase() as "open" | "merged" | "closed";
	return {
		url,
		pull: node.__typename === "PullRequest",
		state: state === "open" && node.isDraft === true ? "draft" : state,
		title: node.title,
		author: node.author?.login ?? "",
		body: node.body,
		base: node.baseRefName ?? "",
		head: node.headRefName ?? "",
		additions: node.additions ?? 0,
		deletions: node.deletions ?? 0,
		files: node.changedFiles ?? 0,
		commits: node.all?.totalCount ?? 0,
		decision:
			node.reviewDecision === "APPROVED"
				? "approved"
				: node.reviewDecision === "CHANGES_REQUESTED"
					? "changes"
					: "waiting",
		checks: checksOf(node),
		threads: threads
			.filter((each) => !each.isResolved)
			.map((each) => ({
				path: each.path,
				line: each.line ?? 0,
				outdated: each.isOutdated,
				comments: some(each.comments).map(said),
			})),
		resolved: threads.filter((each) => each.isResolved).length,
		reviews: some(node.reviews)
			.filter((each) => each.state !== "COMMENTED" || each.body !== "")
			.map((each) => ({ ...said(each), state: each.state })),
		comments: some(node.comments).map(said),
	};
}
