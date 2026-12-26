// The aggregated board: a kind of its own. GitHub holds everything; the board keeps only the last answer, so it shows at
// once on every screen while it is read again.

import { arr, bool, EpochMs, editor, int, method, nullable, obj, oneOf, str, type Static } from "@earendil-works/pi-roam/v1";
import { messages } from "../messages.ts";
import { boardPlugin } from "../plugin.ts";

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

const Read = { items: arr(Item), sources: arr(obj({ owner: str(), error: str(), more: bool() })) };

/** The last answer, and when it was read. */
export const Snapshot = obj({ ...Read, readAt: EpochMs });
export type Snapshot = Static<typeof Snapshot>;

export const SourcesView = boardPlugin.view("sources");

/** Version 1 kept nothing. Never changed: a board of it exists. */
const SourcesKindV1 = boardPlugin.thing("sources", {
	version: 1,
	make: { atLeast: editor },
	state: {},
	methods: {
		load: method(obj({}), obj(Read)),
	},
	ticks: {
		// People only, and Editors: it reads with the machine's tokens, private repositories included.
		read: { label: messages.message("sourcesRead"), for: "people", gives: ["load"], atLeast: editor },
	},
	input: obj({}),
});

export const SourcesKind = SourcesKindV1.evolve((e) =>
	e.addState("snapshot", nullable(Snapshot)).changeTick("read", { gives: ["load", "snapshot"] }),
);
