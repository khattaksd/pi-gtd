/** pi-gtd — always-on status line (footer widget via ctx.ui.setStatus) */

import type { GtdStore } from "./types";
import { getCurrent, getIdeas, loadStore } from "./store";

function ellipsize(text: string, max: number): string {
	return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** One compact footer line, or undefined when there's nothing to show. */
export function statusText(store: GtdStore): string | undefined {
	const current = getCurrent(store);
	const ideas = getIdeas(store);
	if (!current && ideas.length === 0) return undefined;
	const cur = current ? `${current.id} ${ellipsize(current.text, 48)}` : "none";
	return `▶ ${cur} · 📥 ${ideas.length}`;
}

/** Structural subset of the extension UI context we need — keeps this importable everywhere. */
export interface StatusCtx {
	hasUI: boolean;
	ui: { setStatus(key: string, text?: string): void };
}

/** Load the store and (re)set the footer status. Safe to call after any mutation. */
export function applyStatus(ctx: StatusCtx, path: string): void {
	if (!ctx.hasUI) return;
	try {
		ctx.ui.setStatus("gtd", statusText(loadStore(path)));
	} catch {
		/* never let status rendering break a task operation */
	}
}
