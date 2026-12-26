// The git layer against real repositories in temporary folders: a card's worktree from start to removal, every way to
// land, and each refusal that must keep work safe.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	baseBranch,
	makeWorktree,
	type Place,
	preciousIgnored,
	type Repo,
	type Run,
	removeWorktree,
	repoOf,
	saveWork,
	slug,
	workState,
	worktreePath,
} from "../server/git.ts";

const ENV = {
	...process.env,
	GIT_AUTHOR_NAME: "T",
	GIT_AUTHOR_EMAIL: "t@example.com",
	GIT_COMMITTER_NAME: "T",
	GIT_COMMITTER_EMAIL: "t@example.com",
	GIT_CONFIG_GLOBAL: "/dev/null",
};

const run: Run = (command, { cwd }) =>
	new Promise((resolve) => {
		const [file, args] = typeof command === "string" ? ["sh", ["-c", command]] : [command[0]!, command.slice(1)];
		execFile(file, args, { cwd, env: ENV }, (error, out, err) => {
			resolve({ code: error === null ? 0 : typeof error.code === "number" ? error.code : 1, out, err });
		});
	});

let root: string;
let top: string;
let repo: Repo;

async function sh(cwd: string, command: string): Promise<string> {
	const answer = await run(command, { cwd });
	assert.equal(answer.code, 0, answer.err);
	return answer.out.trim();
}


async function started(name: string): Promise<Place> {
	const place = { path: worktreePath(repo, "", name), branch: `card/${name}`, base: "main" };
	await makeWorktree(run, repo, place, false);
	return place;
}

beforeEach(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), "kanbanestrator-git-")));
	top = join(root, "project");
	await mkdir(top);
	await sh(top, "git init -q -b main && echo one > a && echo .env > .gitignore && git add . && git commit -qm first");
	repo = (await repoOf(run, top))!;
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("a worktree", () => {
	it("is made once, stays out of git status, and is found again", async () => {
		const place = await started("x");
		await makeWorktree(run, repo, place, false);
		assert.equal(await sh(top, "git status --porcelain"), "");
		assert.equal(await sh(place.path, "git branch --show-current"), "card/x");
		assert.equal((await readFile(join(top, ".git/info/exclude"), "utf8")).match(/worktrees/g)?.length, 1);
	});

	it("comes back from its branch when its folder is gone", async () => {
		const place = await started("x");
		await sh(place.path, "echo two > b && git add . && git commit -qm b");
		await rm(place.path, { recursive: true });
		await makeWorktree(run, repo, place, false);
		assert.ok(existsSync(join(place.path, "b")));
	});

	it("can live outside the project", () => {
		assert.equal(worktreePath(repo, "../trees", "x"), join(root, "trees/x"));
		assert.equal(worktreePath(repo, "/tmp/trees/", "x"), "/tmp/trees/x");
	});
});

describe("unlanded work", () => {
	it("is never removed without force", async () => {
		const place = await started("x");
		await sh(place.path, "echo b > b");
		assert.deepEqual((await workState(run, repo, place)).dirty, ["?? b"]);
		await assert.rejects(removeWorktree(run, repo, place, { tip: "" }));
		await saveWork(run, place);
		assert.equal((await workState(run, repo, place)).ahead, 1);
		await removeWorktree(run, repo, place, { tip: "", keepBranch: true });
		assert.equal(await sh(top, "git show card/x:b"), "b");
		await assert.rejects(removeWorktree(run, repo, place, { tip: "" }), /commits the base doesn't have/);
		await removeWorktree(run, repo, place, { tip: "", force: true });
		assert.equal(await sh(top, "git branch --list 'card/*'"), "");
	});

	it("names ignored files that look like someone's data", async () => {
		const place = await started("x");
		await sh(place.path, "echo KEY=1 > .env");
		assert.deepEqual(await preciousIgnored(run, repo, place), [".env"]);
		await sh(top, "echo KEY=1 > .env");
		assert.deepEqual(await preciousIgnored(run, repo, place), []);
	});
});

it("finds the base branch and says when there is no commit", async () => {
	assert.equal(await baseBranch(run, repo, ""), "main");
	await assert.rejects(baseBranch(run, repo, "gone"), /no branch/);
	const empty = join(root, "empty");
	await mkdir(empty);
	assert.equal(await repoOf(run, empty), undefined);
	await sh(empty, "git init -q -b main");
	await assert.rejects(baseBranch(run, (await repoOf(run, empty))!, ""), /first commit/);
});

it("makes names from titles", () => {
	assert.equal(slug("Größere Übersicht: Fix THE bug!"), "grossere-ubersicht-fix-the-bug");
	assert.equal(slug("日本"), "card");
});
