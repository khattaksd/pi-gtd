/** pi-gtd — store tests
 *
 * HOME is redirected to a temp dir *before* ./store is imported, so the
 * module-level GLOBAL_STORE lands inside the sandbox and every path test runs
 * against throwaway directories.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), "pi-gtd-home-"));
const projRoot = path.join(fakeHome, "proj");
fs.mkdirSync(path.join(projRoot, ".pi"), { recursive: true });
process.env.HOME = fakeHome;

const {
	findProjectRoot,
	storePathFor,
	storeLabel,
	loadStore,
	saveStore,
	addIdea,
	promoteNext,
	completeCurrent,
	deleteTask,
	getCurrent,
	getIdeas,
	getDone,
	countDoneToday,
	addNoteToCurrent,
	addNoteToTask,
	hasRecentNote,
	setState,
	takeFirstIdea,
	localDateKey,
	GLOBAL_STORE,
} = await import("./store");
import type { GtdStore } from "./types";

afterAll(() => {
	fs.rmSync(fakeHome, { recursive: true, force: true });
});

// ── helpers ──────────────────────────────────────────────────────

let idCounter = 0;
function freshStore(): GtdStore {
	return { version: 1, currentId: null, tasks: [] };
}
function seed(store: GtdStore, text = "seed"): ReturnType<typeof addIdea> {
	return addIdea(store, `${text}-${++idCounter}`, null);
}
function tmpDir(label: string): string {
	return fs.mkdtempSync(path.join(os.tmpdir(), `pi-gtd-${label}-`));
}

// ── findProjectRoot ──────────────────────────────────────────────

describe("findProjectRoot", () => {
	it("finds nearest ancestor with .git", () => {
		const dir = tmpDir("git");
		fs.mkdirSync(path.join(dir, ".git"));
		const child = path.join(dir, "a", "b");
		fs.mkdirSync(child, { recursive: true });
		expect(findProjectRoot(child)).toBe(dir);
	});

	it("finds nearest ancestor with .pi", () => {
		const dir = tmpDir("pi");
		fs.mkdirSync(path.join(dir, ".pi"));
		expect(findProjectRoot(path.join(dir, "src"))).toBe(dir);
	});

	it("prefers the nearest marker, not a bare parent", () => {
		const outer = tmpDir("outer");
		fs.mkdirSync(path.join(outer, ".git"));
		const inner = path.join(outer, "sub");
		fs.mkdirSync(inner); // bare — no marker
		expect(findProjectRoot(inner)).toBe(outer); // skips bare inner, stops at outer
	});

	it("returns null with no marker anywhere up to the filesystem root", () => {
		const dir = tmpDir("orphan");
		expect(findProjectRoot(dir)).toBeNull();
	});
});

// ── storePathFor / storeLabel ────────────────────────────────────

describe("storePathFor", () => {
	it("resolves <projectRoot>/.pi/gtd.json when a root exists", () => {
		expect(storePathFor(path.join(projRoot, "src"))).toBe(path.join(projRoot, ".pi", "gtd.json"));
	});

	it("falls back to the global store when no root exists", () => {
		expect(storePathFor(tmpDir("noroot"))).toBe(path.join(fakeHome, ".pi", "agent", "gtd", "global.json"));
	});

	it("forceGlobal overrides the project root", () => {
		expect(storePathFor(projRoot, true)).toBe(path.join(fakeHome, ".pi", "agent", "gtd", "global.json"));
	});
});

describe("storeLabel", () => {
	it("labels global vs project", () => {
		expect(storeLabel(GLOBAL_STORE)).toBe("global");
		expect(storeLabel(path.join(projRoot, ".pi", "gtd.json"))).toBe("project");
	});
});

// ── load / save ──────────────────────────────────────────────────

describe("loadStore + saveStore", () => {
	it("roundtrips a saved store", () => {
		const file = path.join(tmpDir("round"), "deep", "gtd.json");
		const store = freshStore();
		seed(store);
		promoteNext(store);
		saveStore(file, store);
		expect(loadStore(file)).toEqual(store);
	});

	it("self-heals from corrupt JSON instead of throwing", () => {
		const file = path.join(tmpDir("corrupt"), "gtd.json");
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, "{not json");
		expect(loadStore(file)).toEqual({ version: 1, currentId: null, tasks: [] });
	});

	it("rejects wrong version and non-array tasks", () => {
		const file = path.join(tmpDir("version"), "gtd.json");
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, JSON.stringify({ version: 2, currentId: null, tasks: [] }));
		expect(loadStore(file).tasks).toEqual([]);
		fs.writeFileSync(file, JSON.stringify({ version: 1, currentId: null, tasks: "nope" }));
		expect(loadStore(file).tasks).toEqual([]);
	});

	it("defaults missing currentId to null", () => {
		const file = path.join(tmpDir("nocur"), "gtd.json");
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, JSON.stringify({ version: 1, tasks: [] }));
		expect(loadStore(file).currentId).toBeNull();
	});

	it("leaves no .tmp behind and appends the gitignore entry exactly once", () => {
		const root = tmpDir("gitignore");
		const file = path.join(root, ".pi", "gtd.json");
		saveStore(file, freshStore());
		saveStore(file, freshStore()); // idempotent
		expect(fs.existsSync(`${file}.tmp`)).toBe(false);
		expect(fs.readFileSync(path.join(root, ".gitignore"), "utf8")).toBe(".pi/gtd.json\n");
	});

	it("appends to an existing gitignore without a blank-line gap", () => {
		const root = tmpDir("gitignore2");
		fs.writeFileSync(path.join(root, ".gitignore"), "node_modules/");
		saveStore(path.join(root, ".pi", "gtd.json"), freshStore());
		expect(fs.readFileSync(path.join(root, ".gitignore"), "utf8")).toBe("node_modules/\n.pi/gtd.json\n");
	});

	it("never writes a gitignore for the global store", () => {
		const file = path.join(fakeHome, ".pi", "agent", "gtd", "global.json");
		saveStore(file, freshStore());
		expect(fs.existsSync(path.join(fakeHome, ".gitignore"))).toBe(false);
	});
});

// ── state machine ────────────────────────────────────────────────

let pad: (n: number) => string;
describe("state machine", () => {
	it("promotes the first idea in capture order and tracks exactly one current", () => {
		const store = freshStore();
		const a = seed(store, "first");
		const b = seed(store, "second");
		const r = promoteNext(store)!;
		expect(r.promoted.id).toBe(a.id);
		expect(r.demoted).toBeNull();
		expect(store.currentId).toBe(a.id);
		expect(getCurrent(store)?.state).toBe("current");

		const r2 = promoteNext(store)!;
		expect(r2.promoted.id).toBe(b.id);
		expect(r2.demoted?.id).toBe(a.id);
		expect(a.state).toBe("idea");
		expect(getIdeas(store).map((t) => t.id)).toEqual([a.id]);
		expect(store.tasks.filter((t) => t.state === "current")).toHaveLength(1);
	});

	it("promoteNext on an empty inbox returns null and mutates nothing", () => {
		const store = freshStore();
		expect(promoteNext(store)).toBeNull();
		expect(store.currentId).toBeNull();
		expect(store.tasks).toEqual([]);
	});

	it("completeCurrent sets doneAt + clears currentId; repeat is null", () => {
		const store = freshStore();
		expect(completeCurrent(store)).toBeNull(); // nothing current
		const t = seed(store);
		promoteNext(store);
		const done = completeCurrent(store)!;
		expect(done.id).toBe(t.id);
		expect(done.state).toBe("done");
		expect(done.doneAt).toBeTruthy();
		expect(store.currentId).toBeNull();
		expect(completeCurrent(store)).toBeNull();
	});

	it("a dangling currentId (missing or done task) reads as no current", () => {
		const store = freshStore();
		store.currentId = "nope";
		expect(getCurrent(store)).toBeNull();
		const t = seed(store);
		promoteNext(store);
		t.state = "done"; // id still points here, but state is done
		expect(getCurrent(store)).toBeNull();
	});

	it("deleteTask removes the task and clears currentId when it was current", () => {
		const store = freshStore();
		const a = seed(store);
		const b = seed(store);
		promoteNext(store); // a current
		expect(deleteTask(store, b.id)?.id).toBe(b.id); // non-current delete keeps current
		expect(store.currentId).toBe(a.id);
		expect(deleteTask(store, a.id)?.id).toBe(a.id);
		expect(store.currentId).toBeNull();
		expect(deleteTask(store, "zzzz")).toBeNull();
	});

	it("countDoneToday counts only tasks done today (local date)", () => {
		const store = freshStore();
		const mk = (doneAt: string) => {
			const t = seed(store);
			t.state = "done";
			t.doneAt = doneAt;
			return t;
		};
		const day = (offsetDays: number, h: number, min: number) => {
			const d = new Date();
			d.setDate(d.getDate() + offsetDays);
			d.setHours(h, min, 0, 0);
			return d.toISOString();
		};
		mk(day(0, 9, 0)); // today
		mk(day(0, 0, 1)); // today, just after midnight
		mk(day(-1, 23, 59)); // yesterday, just before midnight — must NOT count
		mk(day(-3, 12, 0)); // older
		expect(countDoneToday(store)).toBe(2);
	});

	it("localDateKey matches the wall clock, not the UTC ISO date", () => {
		pad = (n: number) => `${n}`.padStart(2, "0");
		const off = new Date().getTimezoneOffset(); // minutes; positive west of UTC
		const d = new Date();
		// Pick a local time whose UTC calendar date is guaranteed to differ
		// (unless the machine sits exactly on UTC, where both impls agree).
		if (off < 0) d.setHours(0, 1, 0, 0);
		else d.setHours(23, 59, 0, 0);
		const localKey = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
		expect(localDateKey(d)).toBe(localKey);
		if (off !== 0) expect(d.toISOString().slice(0, 10)).not.toBe(localKey); // old impl would fail here
	});

	it("addNoteToCurrent appends to the current task, null otherwise", () => {
		const store = freshStore();
		expect(addNoteToCurrent(store, { type: "note", text: "x", at: "now" })).toBeNull();
		seed(store);
		promoteNext(store);
		const t = addNoteToCurrent(store, { type: "qa", q: "Q?", a: "A", at: "now" })!;
		expect(t.notes).toEqual([{ type: "qa", q: "Q?", a: "A", at: "now" }]);
	});

	it("addNoteToTask appends to the given task, null for unknown id", () => {
		const store = freshStore();
		const a = seed(store);
		expect(addNoteToTask(store, "zzzz", { type: "note", text: "x", at: "now" })).toBeNull();
		const t = addNoteToTask(store, a.id, { type: "note", text: "context", at: "now" })!;
		expect(t.id).toBe(a.id);
		expect(t.notes).toEqual([{ type: "note", text: "context", at: "now" }]);
	});

	it("hasRecentNote dedupes within the window even across interleaved qa notes", () => {
		const store = freshStore();
		const a = seed(store);
		addNoteToTask(store, a.id, { type: "note", text: "same", at: "1" });
		addNoteToTask(store, a.id, { type: "qa", q: "Q?", a: "A", at: "2" });
		expect(hasRecentNote(store.tasks[0], "same")).toBe(true); // last-only dedupe would miss this
		expect(hasRecentNote(store.tasks[0], "different")).toBe(false);
	});

	it("hasRecentNote stops matching outside the window", () => {
		const store = freshStore();
		const a = seed(store);
		addNoteToTask(store, a.id, { type: "note", text: "old", at: "1" });
		for (let i = 2; i <= 4; i++) addNoteToTask(store, a.id, { type: "note", text: `n${i}`, at: `${i}` });
		expect(hasRecentNote(store.tasks[0], "old")).toBe(false); // 4 newer notes push it out of the window
		expect(hasRecentNote(store.tasks[0], "n4")).toBe(true);
	});

	it("setState demotes the old current, sets doneAt on done, and clears currentId when leaving current", () => {
		const store = freshStore();
		const a = seed(store);
		const b = seed(store);
		promoteNext(store);
		const b2 = setState(store, b.id, "current")!; // demotes a
		expect(b2.id).toBe(b.id);
		expect(a.state).toBe("idea");
		expect(store.currentId).toBe(b.id);

		const a2 = setState(store, a.id, "done")!;
		expect(a2.doneAt).toBeTruthy();
		expect(a2.state).toBe("done");

		expect(setState(store, b.id, "idea")).not.toBeNull();
		expect(store.currentId).toBeNull(); // left current
		expect(setState(store, "zzzz", "done")).toBeNull();
	});
});

// ── takeFirstIdea ────────────────────────────────────────────────

describe("takeFirstIdea", () => {
	it("removes and returns the first idea in capture order", () => {
		const store = freshStore();
		const a = addIdea(store, "first", null);
		addIdea(store, "second", null);
		expect(takeFirstIdea(store)).toMatchObject({ id: a.id, text: "first", state: "idea" });
		expect(getIdeas(store)).toHaveLength(1);
		expect(getIdeas(store)[0].text).toBe("second");
	});

	it("returns null for an empty inbox, clearing a dangling currentId", () => {
		const store = freshStore();
		const a = addIdea(store, "only", null);
		store.currentId = a.id; // pretend it was current
		expect(takeFirstIdea(store)).not.toBeNull();
		expect(takeFirstIdea(store)).toBeNull();
		expect(store.currentId).toBeNull();
	});

	it("never returns a current or done task", () => {
		const store = freshStore();
		addIdea(store, "cur", null);
		promoteNext(store);
		expect(takeFirstIdea(store)).toBeNull();
		expect(getCurrent(store)).not.toBeNull();
	});
});
