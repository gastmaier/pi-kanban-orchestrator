// The aggregated board's rules and its reading of several sources, against a stand-in for GitHub.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { Run } from "../server/git.ts";
import { collect } from "../sources/collect.ts";
import { type Item, shows, stacksOf, stageOf } from "../sources/items.ts";

const item: Item = {
	source: "",
	url: "u",
	repo: "o/r",
	number: 1,
	pull: true,
	title: "t",
	author: "me",
	draft: false,
	decision: "waiting",
	mine: true,
	asked: false,
	direct: false,
	assigned: false,
	updatedAt: "",
	closed: false,
};

describe("sources", () => {
	it("places an item by what GitHub says", () => {
		assert.equal(stageOf(item), "review");
		assert.equal(stageOf({ ...item, decision: "changes" }), "working");
		assert.equal(stageOf({ ...item, draft: true }), "working");
		assert.equal(stageOf({ ...item, closed: true, draft: true }), "done");
		assert.equal(stageOf({ ...item, pull: false }), "backlog");
		assert.equal(stageOf({ ...item, mine: false, asked: true, draft: true }), "review");
		assert.equal(shows(item, { source: "x", role: "all" }), false);
		assert.equal(shows(item, { source: undefined, role: "asked" }), false);
		assert.equal(shows(item, { source: "", role: "mine" }), true);
		const theirs = { ...item, mine: false, asked: true };
		assert.equal(shows(theirs, { source: undefined, role: "mine" }), false);
		assert.equal(shows(theirs, { source: undefined, role: "asked" }), true);
		assert.equal(shows({ ...theirs, asked: false, assigned: true }, { source: undefined, role: "asked" }), true);
	});

	it("chains pull requests whose base is another's head, up to a fork", () => {
		const pull = (url: string, base: string) => ({ url, head: url, base });
		const stacks = stacksOf([pull("c", "b"), pull("a", "main"), pull("b", "a"), pull("x", "main")]);
		assert.deepEqual(
			stacks.map((each) => [each.url, each.chain.join("")]),
			[["c", "abc"], ["a", "abc"], ["b", "abc"]],
		);
		const forked = stacksOf([pull("a", "main"), pull("b", "a"), pull("c", "a")]);
		assert.deepEqual(
			forked.map((each) => [each.url, each.chain.join("")]),
			[["b", "ab"], ["c", "ac"]],
		);
	});

	it("reads every owner behind its own path, leaves them out of the rest, and survives one failing", async () => {
		const queries: string[] = [];
		const api = createServer((request, response) => {
			let body = "";
			request.on("data", (part) => {
				body += part;
			});
			request.on("end", () => {
				const { query, variables } = JSON.parse(body) as { query: string; variables: { query?: string } };
				if (request.url === "/gone/graphql")
					return response.writeHead(401).end('{"message":"Bad credentials"}');
				const who = request.url === "/Acme/graphql" ? "work" : "home";
				if (query.includes("viewer")) return response.end(`{"data":{"viewer":{"login":"${who}"}}}`);
				queries.push(`${who}: ${variables.query}`);
				const asked = variables.query?.includes("review-requested") === true;
				const node = {
					number: 2,
					title: "A",
					url: `https://github.com/${who}/r/pull/2`,
					updatedAt: "2026-01-01",
					isDraft: false,
					reviewDecision: "APPROVED",
					author: { login: asked ? "other" : who },
					repository: { nameWithOwner: `${who}/r` },
					assignees: { nodes: [] },
				};
				const nodes = /is:pr (author|review-requested)/.test(variables.query ?? "") ? [node] : [];
				response.end(JSON.stringify({ data: { search: { pageInfo: { hasNextPage: false }, nodes } } }));
			});
		});
		await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
		const at = `http://127.0.0.1:${(api.address() as { port: number }).port}`;
		const root = await mkdtemp(join(tmpdir(), "kanbanestrator-sources-"));
		const file = join(root, "gitconfig");
		await writeFile(file, `[kanbanestrator]\n\tapi = ${at}\n\towner = *\n\towner = Acme\n\towner = gone\n`);
		const run: Run = (command, { cwd }) =>
			new Promise((resolve) => {
				const [name, ...args] = command as string[];
				const env = { ...process.env, GIT_CONFIG_GLOBAL: file, GIT_CONFIG_SYSTEM: "/dev/null" };
				execFile(name!, args, { cwd, env }, (error, out, err) => {
					resolve({ code: error === null ? 0 : 1, out, err });
				});
			});
		try {
			const read = await collect(run, root);
			assert.deepEqual(
				read.sources.map((each) => [each.owner, each.error !== ""]),
				[["", false], ["Acme", false], ["gone", true]],
			);
			assert.equal(read.items.length, 2);
			assert.ok(read.items.every((each) => each.asked));
			assert.ok(queries.includes("home: is:open archived:false is:pr author:home sort:updated-desc -org:Acme -org:gone"));
			assert.ok(queries.includes("work: is:open archived:false is:issue author:work sort:updated-desc org:Acme"));
		} finally {
			api.close();
			await rm(root, { recursive: true });
		}
	});
});
