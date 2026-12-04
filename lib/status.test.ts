/** pi-gtd — status line tests */

import { describe, expect, it } from "vitest";
import { statusText, applyStatus } from "./status";
import { addIdea, promoteNext } from "./store";
import type { GtdStore } from "./types";
import type { StatusCtx } from "./status";

let idCounter = 0;
function freshStore(): GtdStore {
	return { version: 1, currentId: null, tasks: [] };
}
function seed(store: GtdStore, text = "idea"): ReturnType<typeof addIdea> {
	return addIdea(store, `${text}-${++idCounter}`, null);
}

describe("statusText", () => {
	it("is undefined when there is nothing to show", () => {
		expect(statusText(freshStore())).toBeUndefined();
	});

	it("shows current task and idea count", () => {
		const store = freshStore();
		const a = seed(store, "task text");
		seed(store);
		seed(store);
		promoteNext(store);
		expect(statusText(store)).toBe(`▶ ${a.id} ${a.text} · 📥 2`);
	});

	it("shows `none` when no current but ideas exist", () => {
		const store = freshStore();
		seed(store);
		expect(statusText(store)).toBe("▶ none · 📥 1");
	});

	it("ellipsizes long current text at 48 chars", () => {
		const store = freshStore();
		const t = seed(store, "x".repeat(60));
		promoteNext(store);
		const out = statusText(store)!;
		expect(out).toContain("…");
		expect(out).toContain(`${t.id} ${"x".repeat(47)}…`); // 48 chars incl. ellipsis
	});
});

describe("applyStatus", () => {
	it("no-ops without UI and never throws on load errors", () => {
		const calls: Array<[string, string | undefined]> = [];
		const ctx: StatusCtx = { hasUI: false, ui: { setStatus: (k, v) => calls.push([k, v]) } };
		expect(applyStatus(ctx, "/nonexistent/gtd.json")).toBeUndefined();
		expect(calls).toEqual([]);

		const uiCtx: StatusCtx = { hasUI: true, ui: { setStatus: (k, v) => calls.push([k, v]) } };
		expect(() => applyStatus(uiCtx, "/nonexistent/gtd.json")).not.toThrow(); // self-heals to empty → undefined
		expect(calls).toEqual([["gtd", undefined]]);
	});
});
