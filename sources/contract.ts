// What the board keeps of GitHub: only the last answer. GitHub holds everything.

import { arr, bool, EpochMs, int, obj, oneOf, str, type Static } from "@earendil-works/pi-roam/v1";

const Item = obj({
	source: str(),
	url: str(),
	repo: str(),
	number: int(),
	pull: bool(),
	title: str(),
	author: str(),
	draft: bool(),
	decision: oneOf("approved", "changes", "waiting"),
	mine: bool(),
	asked: bool(),
	direct: bool(),
	assigned: bool(),
	updatedAt: str(),
	/** Closed or merged: listed only for a card that works on it. */
	closed: bool(),
});

/** The last answer, and when it was read. */
export const Snapshot = obj({
	items: arr(Item),
	sources: arr(obj({ owner: str(), error: str(), more: bool() })),
	readAt: EpochMs,
});
export type Snapshot = Static<typeof Snapshot>;

/** The stacked pull requests of the last answer (see `stacksOf`). */
export const Stacks = arr(obj({ url: str(), chain: arr(str()) }));
export type Stacks = Static<typeof Stacks>;

const Said = obj({ author: str(), body: str(), url: str() });

/** What a card shows of its pull request or issue: read when the card is opened, kept nowhere. */
export const Detail = obj({
	url: str(),
	pull: bool(),
	state: oneOf("open", "draft", "merged", "closed"),
	title: str(),
	author: str(),
	body: str(),
	base: str(),
	head: str(),
	additions: int(),
	deletions: int(),
	files: int(),
	commits: int(),
	decision: oneOf("approved", "changes", "waiting"),
	/** `known` false: the token may not read them. */
	checks: obj({
		known: bool(),
		passed: int(),
		pending: int(),
		failed: arr(obj({ name: str(), url: str() })),
	}),
	/** Review comments on lines not yet resolved, and how many are. */
	threads: arr(obj({ path: str(), line: int(), outdated: bool(), comments: arr(Said) })),
	resolved: int(),
	reviews: arr(obj({ author: str(), state: str(), body: str(), url: str() })),
	comments: arr(Said),
});
export type Detail = Static<typeof Detail>;
