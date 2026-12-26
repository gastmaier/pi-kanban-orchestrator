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
import { columnOf, type Item, shows } from "../sources/items.ts";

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
};

describe("sources", () => {
	it("places an item by what its source says", () => {
		assert.equal(columnOf(item), "review");
		assert.equal(columnOf(item, "working"), "agent");
		assert.equal(columnOf(item, "needs"), "needs");
		assert.equal(columnOf({ ...item, decision: "approved" }), "ready");
		assert.equal(columnOf({ ...item, decision: "changes" }), "needs");
		assert.equal(columnOf({ ...item, draft: true }), "progress");
		assert.equal(columnOf({ ...item, pull: false }), "backlog");
		assert.equal(columnOf({ ...item, mine: false, asked: true }), "needs");
		assert.equal(columnOf({ ...item, mine: false, decision: "approved" }), "review");
		assert.equal(shows(item, { source: "x", role: "all", assigned: false }), false);
		assert.equal(shows(item, { source: undefined, role: "review", assigned: false }), false);
		assert.equal(shows(item, { source: "", role: "mine", assigned: false }), true);
	});

	it("reads every owner with its own token, leaves them out of the rest, and survives one failing", async () => {
		const queries: string[] = [];
		const api = createServer((request, response) => {
			let body = "";
			request.on("data", (part) => {
				body += part;
			});
			request.on("end", () => {
				const { query, variables } = JSON.parse(body) as { query: string; variables: { query?: string } };
				if (request.url === "/broken/graphql")
					return response.writeHead(401).end('{"message":"Bad credentials"}');
				const who = request.headers.authorization === "Bearer secret" ? "work" : "home";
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
		await writeFile(
			file,
			`[kanbanestrator]\n\tapi = ${at}\n[kanbanestrator "Acme"]\n\tapi = ${at}\n\ttokenCommand = echo secret\n[kanbanestrator "gone"]\n\tapi = ${at}/broken\n`,
		);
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
