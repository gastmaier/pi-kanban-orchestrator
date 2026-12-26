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
});

export const Snapshot = obj({
	items: arr(Item),
	sources: arr(obj({ owner: str(), error: str(), more: bool() })),
	readAt: EpochMs,
});
export type Snapshot = Static<typeof Snapshot>;
