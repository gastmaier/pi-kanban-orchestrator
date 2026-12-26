// GitHub's REST API, called with curl on the repository's machine: no `gh`.
//
// Where it is, is read from the machine's global or system git config (never the repository's, which agents in a
// worktree write):
//
//   [kanbanestrator]
//       api = http://api.github.com.localhost   ; default: https://api.github.com
//       tokenCommand = cat ~/.secrets/token     ; none: a proxy at `api` adds the token
//       owner = my-organization                 ; whose items the board shows (see sources/collect.ts)

import type { Run } from "./git.ts";

const API = "https://api.github.com";

/** A failure of the API, or of reaching it, in words. */
export class GitHubProblem extends Error {}

export type Slug = { readonly owner: string; readonly name: string };

/** The owner and name a remote's address or a pull request's page names. */
export function slugOf(url: string): Slug | undefined {
	const path = url.replace(/\/pull\/\d+$/, "").replace(/\/+$/, "").replace(/\.git$/, "");
	const match = /[/:]([^/:]+)\/([^/:]+)$/.exec(path);
	return match === null ? undefined : { owner: match[1]!, name: match[2]! };
}

/** Every value of `kanbanestrator.<key>`: the global config's, else the system's. */
export async function settings(run: Run, cwd: string, key: string): Promise<string[]> {
	for (const scope of ["--global", "--system"]) {
		const command = ["git", "config", scope, "--includes", "--get-all", `kanbanestrator.${key}`];
		const answer = await run(command, { cwd, timeout: 60 });
		if (answer.code === 0) return answer.out.split("\n").map((line) => line.trim()).filter(Boolean);
	}
	return [];
}

/** The API's address and the command that prints its token (`""`: none). */
export async function endpoint(run: Run, cwd: string): Promise<{ api: string; tokenCommand: string }> {
	const api = (await settings(run, cwd, "api")).at(-1) ?? API;
	const tokenCommand = (await settings(run, cwd, "tokenCommand")).at(-1) ?? "";
	return { api: api.replace(/\/+$/, ""), tokenCommand };
}

// The token goes to curl on its standard input, so it is in no command line. `printf` is the shell's own.
const SCRIPT = `token=
if [ -n "$4" ]; then token=$(sh -c "$4") || { echo "tokenCommand failed" >&2; exit 90; }; fi
{ [ -z "$token" ] || printf 'header = "Authorization: Bearer %s"\\n' "$token"; } |
curl -sS --max-time 45 -K - -X "$1" -H "Accept: application/vnd.github+json" \${3:+--data-raw} \${3:+"$3"} -w '\\n%{http_code}' "$2"`;

type Answer = { readonly message?: string; readonly errors?: readonly { readonly message?: string }[] };

/** One request to `url` with what `tokenCommand` prints (`""`: no token), and what it answered. */
export async function request(
	run: Run,
	cwd: string,
	tokenCommand: string,
	method: "GET" | "POST",
	url: string,
	body?: unknown,
): Promise<{ readonly status: number; readonly data: unknown }> {
	const sent = body === undefined ? "" : JSON.stringify(body);
	const answer = await run(["sh", "-c", SCRIPT, "sh", method, url, sent, tokenCommand], { cwd, timeout: 60 });
	if (answer.code !== 0) throw new GitHubProblem(answer.err.trim() || `${url} could not be reached.`);
	const end = answer.out.lastIndexOf("\n");
	const status = Number(answer.out.slice(end + 1));
	try {
		return { status, data: JSON.parse(answer.out.slice(0, end)) };
	} catch {
		throw new GitHubProblem(`${url} answered ${status} without JSON.`);
	}
}

/** The words of a refusal. */
export function refusal(data: unknown): string {
	const { message, errors } = data as Answer;
	return [message, ...(errors ?? []).map((each) => each.message)].filter(Boolean).join(" ");
}

/** Calls `path` below `/repos/<owner>/<name>` and answers what the API answered. */
export async function github<T>(
	run: Run,
	cwd: string,
	slug: Slug,
	method: "GET" | "POST",
	path: string,
	body?: unknown,
): Promise<T> {
	const { api, tokenCommand } = await endpoint(run, cwd);
	const url = `${api}/repos/${slug.owner}/${slug.name}${path}`;
	const { status, data } = await request(run, cwd, tokenCommand, method, url, body);
	if (status >= 200 && status < 300) return data as T;
	throw new GitHubProblem(`GitHub answered ${status} for ${slug.owner}/${slug.name}: ${refusal(data)}`);
}
