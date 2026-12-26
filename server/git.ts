// The git work behind cards, on whatever machine the repository is on: a worktree and branch per started card, landing
// its branch into the base, and removing both. Mechanical steps only: a conflict, a failing check or overlapping edits
// is an answer (`LandAnswer`), never something solved here.
//
// Rules: merging happens in the card's worktree, never in the project folder; what lands is exactly the tree that was
// checked; the base only moves forward from the commit the branch was brought up to; nothing is removed that isn't in
// the base unless the caller says discard. Every step looks at what is there first, so each can run again after a stop.


/** What a program answered. */
export type RunResult = { readonly code: number; readonly out: string; readonly err: string };

/** Runs a program (a list) or a shell command (a string) in `cwd` on the repository's machine. */
export type Run = (
	command: string | readonly string[],
	/** `keep`: the most characters of its output that are kept. */
	options: { readonly cwd: string; readonly timeout?: number; readonly keep?: number },
) => Promise<RunResult>;

/** A failure in words a person can act on. */
export class GitProblem extends Error {}

/** How long a command people configured (setup, checks) may run, in seconds. */
const COMMAND_TIMEOUT = 30 * 60;
const GIT_TIMEOUT = 5 * 60;

/** How much of a command's output a problem keeps: its end, where failures say what went wrong. */
const TAIL = 4_000;

/** How often a landing starts over because the base moved meanwhile. */

/** The repository a board's folder is in. */
export type Repo = {
	/** The checkout's top folder. */
	readonly top: string;
	/** The board's folder below it (`""`: the top itself; else ending in `/`). */
	readonly prefix: string;
	/** Shared by every worktree of the repository: what landings queue by. */
	readonly common: string;
};

async function git(run: Run, cwd: string, args: readonly string[]): Promise<RunResult> {
	return run(["git", ...args], { cwd, timeout: GIT_TIMEOUT });
}

/** Git's answer, trimmed; a failure throws git's own words. */
async function must(run: Run, cwd: string, args: readonly string[]): Promise<string> {
	const answer = await git(run, cwd, args);
	if (answer.code !== 0) throw new GitProblem(words(answer, `git ${args[0]} failed`));
	return answer.out.trim();
}

function words(answer: RunResult, otherwise: string): string {
	const text = (answer.err.trim() || answer.out.trim()).slice(-TAIL);
	return text === "" ? otherwise : text;
}

/** The repository holding `folder`; `undefined` when it is in none. */
export async function repoOf(run: Run, folder: string): Promise<Repo | undefined> {
	const top = await git(run, folder, ["rev-parse", "--show-toplevel"]);
	if (top.code !== 0) return undefined;
	const prefix = await must(run, folder, ["rev-parse", "--show-prefix"]);
	const common = await must(run, folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
	return { top: top.out.trim(), prefix, common };
}

async function commitOf(run: Run, cwd: string, ref: string): Promise<string | undefined> {
	const answer = await git(run, cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
	return answer.code === 0 ? answer.out.trim() : undefined;
}

/** The branch work lands in: `asked`, else the remote's default, `main`, `master`, or the one checked out. */
export async function baseBranch(run: Run, repo: Repo, asked: string): Promise<string> {
	if (asked !== "") {
		if ((await commitOf(run, repo.top, `refs/heads/${asked}`)) === undefined)
			throw new GitProblem(`There is no branch “${asked}” in ${repo.top}.`);
		return asked;
	}
	const remote = await git(run, repo.top, ["symbolic-ref", "--short", "--quiet", "refs/remotes/origin/HEAD"]);
	const candidates = [...(remote.code === 0 ? [remote.out.trim().replace(/^origin\//, "")] : []), "main", "master"];
	for (const name of candidates) if ((await commitOf(run, repo.top, `refs/heads/${name}`)) !== undefined) return name;
	const head = await git(run, repo.top, ["symbolic-ref", "--short", "--quiet", "HEAD"]);
	const name = head.out.trim();
	if (head.code === 0 && (await commitOf(run, repo.top, `refs/heads/${name}`)) !== undefined) return name;
	throw new GitProblem("The repository has no commit to start from yet. Make a first commit, then retry.");
}

/** One worktree as git lists it. */
type Listed = { readonly path: string; readonly branch: string | undefined };

async function worktrees(run: Run, repo: Repo): Promise<Listed[]> {
	const out = await must(run, repo.top, ["worktree", "list", "--porcelain"]);
	return out.split("\n\n").flatMap((block) => {
		const lines = block.split("\n");
		const path = lines.find((line) => line.startsWith("worktree "))?.slice(9);
		const branch = lines.find((line) => line.startsWith("branch refs/heads/"))?.slice(18);
		return path === undefined ? [] : [{ path, branch }];
	});
}

/** Where a card's worktree goes: `folder` (the board's setting) relative to the repository unless a full path. */
export function worktreePath(repo: Repo, folder: string, name: string): string {
	const base = folder === "" ? ".worktrees" : folder.replace(/\/+$/, "");
	return base.startsWith("/") ? `${base}/${name}` : normalized(`${repo.top}/${base}/${name}`);
}

function normalized(path: string): string {
	const parts: string[] = [];
	for (const part of path.split("/")) {
		if (part === "" || part === ".") continue;
		if (part === "..") parts.pop();
		else parts.push(part);
	}
	return `/${parts.join("/")}`;
}

/** Keeps worktrees inside the repository out of `git status`, without touching the project's own files. */
async function exclude(run: Run, repo: Repo, path: string): Promise<void> {
	if (!path.startsWith(`${repo.top}/`)) return;
	const inside = path.slice(repo.top.length + 1, path.lastIndexOf("/"));
	const line = `/${inside}/`;
	if (inside === "") return;
	const answer = await run(
		[
			"sh",
			"-c",
			'mkdir -p "$1/info" && touch "$1/info/exclude" && { grep -qxF "$2" "$1/info/exclude" || printf "\\n%s\\n" "$2" >> "$1/info/exclude"; }',
			"sh",
			repo.common,
			line,
		],
		{ cwd: repo.top, timeout: 30 },
	);
	if (answer.code !== 0) throw new GitProblem(words(answer, "Could not write .git/info/exclude"));
}

/** A card's place in the repository, decided before anything is made. */
export type Place = { readonly path: string; readonly branch: string; readonly base: string };

/** Makes the worktree and branch of `place`, or finds them as an earlier try left them. */
export async function makeWorktree(run: Run, repo: Repo, place: Place, remote: boolean): Promise<void> {
	await must(run, repo.top, ["worktree", "prune"]);
	const there = (await worktrees(run, repo)).find((each) => each.branch === place.branch);
	if (there !== undefined) return;
	await exclude(run, repo, place.path);
	if ((await commitOf(run, repo.top, `refs/heads/${place.branch}`)) !== undefined) {
		await must(run, repo.top, ["worktree", "add", "--quiet", place.path, place.branch]);
		return;
	}
	if (remote) await must(run, repo.top, ["fetch", "--quiet", "origin", place.base]);
	const from = remote ? `refs/remotes/origin/${place.base}` : `refs/heads/${place.base}`;
	await must(run, repo.top, ["worktree", "add", "--quiet", "--no-track", "-b", place.branch, place.path, from]);
}

/** Runs the commands people set for the board, in order; the first failure's words, or none. */
export async function runCommands(run: Run, cwd: string, commands: readonly string[]): Promise<string | undefined> {
	for (const command of commands) {
		const answer = await run(command, { cwd, timeout: COMMAND_TIMEOUT });
		if (answer.code !== 0) {
			const output = `${answer.out}\n${answer.err}`.trim().slice(-TAIL);
			return `\`${command}\` failed with exit code ${answer.code}.\n${output}`;
		}
	}
	return undefined;
}

/** What a card's worktree holds that the base doesn't. */
export type WorkState = {
	/** Changed or new files not committed, as `git status --porcelain` lists them. */
	readonly dirty: readonly string[];
	/** Commits the base doesn't have. */
	readonly ahead: number;
	/** The branch's commit; `""`: no branch. */
	readonly tip: string;
	readonly exists: boolean;
};

/** Reads what `place` holds now. `landed`: a branch commit already merged (a squash leaves it out of the base). */
export async function workState(run: Run, repo: Repo, place: Place, landed = ""): Promise<WorkState> {
	const tip = (await commitOf(run, repo.top, `refs/heads/${place.branch}`)) ?? "";
	const exists = (await worktrees(run, repo)).some((each) => each.branch === place.branch);
	const reachable = exists && (await git(run, place.path, ["rev-parse", "--git-dir"])).code === 0;
	const status = reachable ? await must(run, place.path, ["status", "--porcelain"]) : "";
	const dirty = status === "" ? [] : status.split("\n");
	if (tip === "" || tip === landed) return { dirty, ahead: 0, tip, exists: reachable };
	const against = (await commitOf(run, repo.top, `refs/heads/${place.base}`)) === undefined ? "HEAD" : place.base;
	const count = await must(run, repo.top, ["rev-list", "--count", `${against}..${tip}`]);
	return { dirty, ahead: Number(count), tip, exists: reachable };
}

/**
 * Ignored files a removal would delete that are likely someone's data: settings and databases, not dependencies, builds
 * or caches; a copy of the project's own is none.
 */
export async function preciousIgnored(run: Run, repo: Repo, place: Place): Promise<string[]> {
	const out = await git(run, place.path, [
		"status",
		"--porcelain",
		"--ignored=traditional",
		"--untracked-files=normal",
	]);
	if (out.code !== 0) return [];
	const found = out.out
		.split("\n")
		.filter((line) => line.startsWith("!! "))
		.map((line) => line.slice(3))
		.filter((path) => PRECIOUS.test(path.replace(/\/$/, "").split("/").at(-1) ?? ""));
	const own: string[] = [];
	for (const path of found) {
		const same = await run(["cmp", "-s", `${repo.top}/${path}`, `${place.path}/${path}`], {
			cwd: place.path,
			timeout: 60,
		});
		if (same.code !== 0) own.push(path);
	}
	return own;
}

/** Settings and databases: what people edit by hand or fill with data. */
const PRECIOUS = /^\.env(\..+)?$|\.(sqlite3?|db|pem|key)$/;

/**
 * Removes the worktree and branch of `place`. Without `force`, git refuses modified or untracked files, and the branch
 * goes only while it is still at `tip`, the given commit. `keepBranch` leaves the branch. Safe to repeat.
 */
export async function removeWorktree(
	run: Run,
	repo: Repo,
	place: Place,
	options: { readonly tip: string; readonly force?: boolean; readonly keepBranch?: boolean },
): Promise<void> {
	await must(run, repo.top, ["worktree", "prune"]);
	const there = (await worktrees(run, repo)).find((each) => each.branch === place.branch || each.path === place.path);
	if (there !== undefined)
		await must(run, repo.top, ["worktree", "remove", ...(options.force ? ["--force"] : []), there.path]);
	if (options.keepBranch) return;
	const tip = await commitOf(run, repo.top, `refs/heads/${place.branch}`);
	if (tip === undefined) return;
	if (!options.force && tip !== options.tip)
		throw new GitProblem(`The branch ${place.branch} has commits the base doesn't have.`);
	await must(run, repo.top, ["branch", "--quiet", "-D", place.branch]);
}

/** Commits everything in the worktree, so keeping the branch keeps the work. */
export async function saveWork(run: Run, place: Place): Promise<void> {
	await must(run, place.path, ["add", "-A"]);
	await must(run, place.path, [
		"commit",
		"--quiet",
		"--no-verify",
		"-m",
		"Unfinished work, saved when its card was put away",
	]);
}

/** A short name for a branch and folder from a card's title. */
export function slug(title: string): string {
	const plain = title
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replaceAll("ß", "ss")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40)
		.replace(/-+$/, "");
	return plain === "" ? "card" : plain;
}
