// Every board the reader may see, found by walking the places below one: each place's own board and the places in it.
// The walk stays mounted for the app's life, so To do and the counts are right on every screen.

import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import { BoardKind } from "../contract.ts";
import { SourcesKind } from "../sources/contract.ts";
import { type BoardHeld, useBoard } from "./board-hold.ts";

export type Found = {
	readonly workspace: WorkspaceId;
	readonly place: string;
	readonly thing: ThingId;
	readonly name: string;
	readonly held: BoardHeld;
};
export type Sources = { readonly workspace: WorkspaceId; readonly place: string; readonly thing: ThingId };
export type Boards = {
	readonly boards: readonly Found[];
	/** The sources boards found on the way. */
	readonly sources: readonly Sources[];
};

type Told = {
	readonly board: (thing: ThingId, found: Found | undefined) => void;
	readonly sources: (thing: ThingId, found: Sources | undefined) => void;
};

/** The boards found so far, and the walk that finds them: render it once. */
export function useBoards(root: WorkspaceId) {
	const [boards, setBoards] = useState<ReadonlyMap<ThingId, Found>>(new Map());
	const [sources, setSources] = useState<ReadonlyMap<ThingId, Sources>>(new Map());
	const told = useMemo<Told>(
		() => ({
			board: (thing, found) => setBoards((all) => changed(all, thing, found)),
			sources: (thing, found) => setSources((all) => changed(all, thing, found)),
		}),
		[],
	);
	const all = useMemo<Boards>(
		() => ({
			boards: [...boards.values()].sort((a, b) => a.place.localeCompare(b.place)),
			sources: [...sources.values()].sort((a, b) => a.place.localeCompare(b.place)),
		}),
		[boards, sources],
	);
	return { all, walk: <Level root={root} told={told} workspace={root} /> };
}

function changed<K, V>(all: ReadonlyMap<K, V>, key: K, value: V | undefined): ReadonlyMap<K, V> {
	if (all.get(key) === value) return all;
	const next = new Map(all);
	if (value === undefined) next.delete(key);
	else next.set(key, value);
	return next;
}

const LEVEL = ["info", "children"] as const;

function Level({ workspace, root, told }: { workspace: WorkspaceId; root: WorkspaceId; told: Told }) {
	const hold = useWorkspace(workspace, LEVEL);
	const things = useThings(workspace, { kind: BoardKind, from: "here" });
	const sources = useThings(workspace, { kind: SourcesKind, from: "here" });
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	const place = info?.name ?? "";
	const rows = things.kind === "ready" ? things.rows.filter((row) => row.letIn && row.available) : undefined;
	if (hold.kind !== "ready") return null;
	return (
		<>
			{sources.kind === "ready"
				? sources.rows
						.filter((row) => row.letIn && row.available)
						.map((row) => (
							<Listed key={row.thing} place={place} thing={row.thing} told={told} workspace={workspace} />
						))
				: null}
			{rows?.map((row) => (
				<Watched
					key={row.thing}
					name={row.name}
					place={place}
					thing={row.thing}
					told={told}
					workspace={workspace}
				/>
			))}
			{/* A session is a leaf: it holds no boards of its own worth a look. */}
			{hold.held.data.children.rows
				.filter((row) => !row.leaf)
				.map((row) => (
					<Level key={row.workspace} root={root} told={told} workspace={row.workspace} />
				))}
		</>
	);
}

function Watched({
	workspace,
	thing,
	place,
	name,
	told,
}: {
	workspace: WorkspaceId;
	thing: ThingId;
	place: string;
	name: string;
	told: Told;
}) {
	const hold = useBoard(workspace, thing);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const cards = held?.data.cards;
	const info = held?.data.info;
	// biome-ignore lint/correctness/useExhaustiveDependencies: told again whenever what the board shows changed.
	useEffect(() => {
		if (held === undefined) return;
		told.board(thing, { workspace, place, thing, name, held });
		// Told again whenever what the board shows changed.
	}, [told, thing, workspace, place, name, held, cards, info]);
	useEffect(() => () => told.board(thing, undefined), [told, thing]);
	return null;
}

function Listed({ workspace, thing, place, told }: Sources & { told: Told }) {
	useEffect(() => told.sources(thing, { workspace, thing, place }), [told, thing, workspace, place]);
	useEffect(() => () => told.sources(thing, undefined), [told, thing]);
	return null;
}
