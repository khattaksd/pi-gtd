/** pi-gtd — format tests */

import { describe, expect, it } from "vitest";
import { buildInjection, buildWelcome, formatList, shortTime, taskLine, timeAgo } from "./format";
import { addIdea, addNoteToCurrent, promoteNext } from "./store";
import type { GtdStore, GtdTask } from "./types";

let idCounter = 0;
function freshStore(): GtdStore {
	return { version: 1, currentId: null, tasks: [] };
}
function seed(store: GtdStore, text = "idea"): ReturnType<typeof addIdea> {
	return addIdea(store, `${text}-${++idCounter}`, null);
}
function mkTask(id: string, text: string): GtdTask {
	return { id, text, state: "idea", project: null, createdAt: new Date().toISOString(), doneAt: null, capturedDuring: null, notes: [] };
}

// ── timeAgo / shortTime / taskLine ───────────────────────────────

describe("timeAgo", () => {
	it("formats minute/hour/day boundaries", () => {
		const at = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
		expect(timeAgo(at(30_000))).toBe("just now");
		expect(timeAgo(at(90_000))).toBe("1m ago");
		expect(timeAgo(at(59 * 60_000))).toBe("59m ago");
		expect(timeAgo(at(61 * 60_000))).toBe("1h ago");
		expect(timeAgo(at(23 * 3_600_000))).toBe("23h ago");
		expect(timeAgo(at(25 * 3_600_000))).toBe("1d ago");
		expect(timeAgo(at(3 * 86_400_000))).toBe("3d ago");
	});
});

describe("shortTime + taskLine", () => {
	it("renders HH:MM and `id text`", () => {
		const d = new Date(2026, 0, 1, 9, 5);
		expect(shortTime(d.toISOString())).toBe("09:05");
		expect(taskLine(mkTask("ab12", "do a thing"))).toBe("ab12 do a thing");
	});
});

// ── buildWelcome ──────────────────────────────────────────────

describe("buildWelcome", () => {
	it("names the current task + note age, with the fork", () => {
		const store = freshStore();
		addIdea(store, "ship the thing", null);
		promoteNext(store);
		addNoteToCurrent(store, { type: "note", text: "seam picked", at: new Date(Date.now() - 2 * 60_000).toISOString() });
		const out = buildWelcome(store);
		expect(out.headline).toContain("ship the thing");
		expect(out.headline).toContain("last note 2m ago");
		expect(out.fork).toContain("/gtd-orient");
		expect(out.fork).toContain("/gtd-next");
		expect(out.fork).toContain("/gtd-wrap");
	});

	it("says 'no notes yet' for a task without notes", () => {
		const store = freshStore();
		addIdea(store, "ship the thing", null);
		promoteNext(store);
		expect(buildWelcome(store).headline).toContain("no notes yet");
	});

	it("counts parked ideas when nothing is current", () => {
		const store = freshStore();
		seed(store);
		const out = buildWelcome(store, freshStore());
		expect(out.headline).toContain("nothing current");
		expect(out.headline).toContain("1 idea parked");
	});

	it("points at /gtd-i when the inbox is empty", () => {
		const out = buildWelcome(freshStore(), freshStore());
		expect(out.headline).toContain("inbox empty — /gtd-i to capture");
	});
});

// ── buildInjection ───────────────────────────────────────────────

describe("buildInjection", () => {
	it("returns null when the store is empty", () => {
		expect(buildInjection(freshStore())).toBeNull();
	});

	it("announces no current task when only ideas exist", () => {
		const store = freshStore();
		seed(store);
		seed(store);
		const out = buildInjection(store)!;
		const lines = out.split("\n");
		expect(lines).toHaveLength(2);
		expect(lines[0]).toBe("▶ no current task");
		expect(lines[1]).toContain("📥 2 ideas parked");
	});

	it("shows current + idea count, at most 4 lines", () => {
		const store = freshStore();
		const a = seed(store, "write the thing");
		seed(store);
		promoteNext(store);
		const out = buildInjection(store)!;
		const lines = out.split("\n");
		expect(lines.length).toBeLessThanOrEqual(4);
		expect(lines[0]).toContain(`▶ current: ${a.text}`);
		expect(lines.at(-1)).toContain("📥 1 idea parked —");
	});

	it("includes the last note line when notes exist (qa and note shapes)", () => {
		const store = freshStore();
		seed(store);
		promoteNext(store);
		addNoteToCurrent(store, { type: "note", text: "  keep   the seam  ", at: "t1" });
		expect(buildInjection(store)).toContain("last note: keep the seam");

		addNoteToCurrent(store, { type: "qa", q: "Why?", a: "Because", at: "t2" });
		expect(buildInjection(store)).toContain("last note: Q: Why? → Because");
	});

	it("uses exactly one line for the idea count (singular vs plural)", () => {
		const store = freshStore();
		expect(buildInjection(store)).toBeNull();
		seed(store);
		expect(buildInjection(store)).toContain("📥 1 idea parked");
		seed(store);
		expect(buildInjection(store)).toContain("📥 2 ideas parked");
	});

	it("still returns null when both stores are empty", () => {
		expect(buildInjection(freshStore(), freshStore())).toBeNull();
	});

	it("announces the global inbox alongside the project count", () => {
		const store = freshStore();
		seed(store);
		const g = freshStore();
		seed(g, "global thing");
		const out = buildInjection(store, g)!;
		expect(out).toContain("📥 2 ideas parked (1 project · 1 global)");
		expect(out.split("\n")).toHaveLength(2);
	});

	it("falls back to the global hint when the project inbox is empty", () => {
		const store = freshStore();
		const g = freshStore();
		seed(g, "global thing");
		const out = buildInjection(store, g)!;
		expect(out).toContain("▶ no current task");
		expect(out).toContain("📥 1 idea parked in the global inbox — /gtd-next -g to start one");
	});
});

// ── formatList ───────────────────────────────────────────────────

describe("formatList", () => {
	it("renders the empty-state hint", () => {
		const out = formatList(freshStore(), "project");
		expect(out).toContain("📋 project");
		expect(out).toContain("(empty — /gtd-i");
	});

	it("renders current, ideas, and today's done count", () => {
		const store = freshStore();
		const a = seed(store, "current one");
		const b = seed(store, "backlog");
		promoteNext(store);
		const done = seed(store, "already");
		done.state = "done";
		done.doneAt = new Date().toISOString();
		const out = formatList(store, "project");
		expect(out).toContain(`▶ ${a.id} ${a.text}`);
		expect(out).toContain(`📥 ${b.id} ${b.text}`);
		expect(out).toContain("✓ 1 done today");
		expect(out).not.toContain("(nothing current");
	});

	it("hides the done line when nothing is done today", () => {
		const store = freshStore();
		const done = seed(store);
		done.state = "done";
		done.doneAt = new Date(Date.now() - 48 * 3_600_000).toISOString(); // 2 days ago
		expect(formatList(store, "x")).not.toContain("done today");
	});

	it("appends the global inbox as its own labeled section", () => {
		const store = freshStore();
		const g = freshStore();
		const gi = seed(g, "cross-project");
		const out = formatList(store, "project", g);
		expect(out).toContain("▶ (nothing current — /gtd-next -g to promote a global idea)");
		expect(out).toContain("🌐 global inbox (1) — available from any project");
		expect(out).toContain(`  📥 ${gi.id} ${gi.text}`);
	});

	it("shows project ideas and global ideas side by side", () => {
		const store = freshStore();
		const a = seed(store, "mine");
		const g = freshStore();
		const gi = seed(g, "shared");
		const out = formatList(store, "project", g);
		expect(out).toContain(`📥 ${a.id} ${a.text}`);
		expect(out).toContain("🌐 global inbox (1)");
		expect(out).toContain(`  📥 ${gi.id} ${gi.text}`);
	});

	it("shows no global section when there is no global store or it is empty", () => {
		const store = freshStore();
		seed(store);
		expect(formatList(store, "project")).not.toContain("🌐");
		expect(formatList(store, "project", freshStore())).not.toContain("🌐");
	});
});
