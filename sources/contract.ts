// The aggregated board: a kind of its own with no state. Its one method reads GitHub.

import { arr, bool, editor, int, method, obj, oneOf, str } from "@earendil-works/pi-roam/v1";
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

export const SourcesView = boardPlugin.view("sources");

export const SourcesKind = boardPlugin.thing("sources", {
	version: 1,
	make: { atLeast: editor },
	state: {},
	methods: {
		load: method(obj({}), obj({ items: arr(Item), sources: arr(obj({ owner: str(), error: str(), more: bool() })) })),
	},
	ticks: {
		// People only, and Editors: it reads with the machine's tokens, private repositories included.
		read: { label: messages.message("sourcesRead"), for: "people", gives: ["load"], atLeast: editor },
	},
	input: obj({}),
});
