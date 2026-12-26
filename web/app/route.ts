// The app's addresses.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { CardId } from "../../contract.ts";

/** What the app shows at its address: the board (with a card open), or its settings. */
export type AppRoute =
	| { readonly kind: "main" }
	| { readonly kind: "card"; readonly card: CardId }
	| { readonly kind: "changes"; readonly card: CardId }
	| { readonly kind: "settings" }
	/** The board with its orchestrator beside it. */
	| { readonly kind: "orchestrator" };

export const MAIN: AppRoute = { kind: "main" };

export const appRoute: RouteShape<AppRoute> = {
	parse: (segments) => {
		const [first, second] = segments;
		if (first === "~card" && second !== undefined && segments.length === 2)
			return { value: { kind: "card", card: second }, inner: [] };
		if (first === "~changes" && second !== undefined && segments.length === 2)
			return { value: { kind: "changes", card: second }, inner: [] };
		if (first === "~settings" && segments.length === 1) return { value: { kind: "settings" }, inner: [] };
		if (first === "~orchestrator" && segments.length === 1) return { value: { kind: "orchestrator" }, inner: [] };
		return first?.startsWith("~") ? undefined : { value: MAIN, inner: segments };
	},
	format: (value) => {
		switch (value.kind) {
			case "main":
				return [];
			case "card":
				return ["~card", value.card];
			case "changes":
				return ["~changes", value.card];
			case "settings":
				return ["~settings"];
			case "orchestrator":
				return ["~orchestrator"];
		}
	},
};
