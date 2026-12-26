// GitHub's REST API for a board's pull requests, called with curl on the repository's machine: no `gh`.
//
// Each repository owner may have its own API address and token, read from the machine's global or system git config
// (never the repository's, which agents in a worktree write):
//
//   [kanbanestrator]                    ; any owner
//       api = https://api.github.com
//       tokenCommand = cat ~/.secrets/github-token
//   [kanbanestrator "my-organization"]  ; this owner
//       api = http://api.github.my-organization.localhost
//
// Without `tokenCommand` no token is sent: a proxy at `api` adds it.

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

async function setting(run: Run, cwd: string, owner: string, key: string): Promise<string> {
	for (const name of [`kanbanestrator.${owner}.${key}`, `kanbanestrator.${key}`]) {
		for (const scope of ["--global", "--system"]) {
			const answer = await run(["git", "config", scope, "--includes", "--get", name], { cwd, timeout: 60 });
			if (answer.code === 0) return answer.out.trim();
		}
	}
	return "";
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
	const api = (await setting(run, cwd, slug.owner, "api")) || API;
	const token = await setting(run, cwd, slug.owner, "tokenCommand");
	const url = `${api.replace(/\/+$/, "")}/repos/${slug.owner}/${slug.name}${path}`;
	const { status, data } = await request(run, cwd, token, method, url, body);
	if (status >= 200 && status < 300) return data as T;
	throw new GitHubProblem(`GitHub answered ${status} for ${slug.owner}/${slug.name}: ${refusal(data)}`);
}
