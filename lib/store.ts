/**
 * pi-gtd — storage
 *
 * Two stores:
 *   <projectRoot>/.pi/gtd.json   — tasks belonging to a project (gitignored by default)
 *   ~/.pi/agent/gtd/global.json  — project-less ideas
 *
 * Project root = nearest ancestor of cwd containing `.git` or `.pi`.
 */

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { GtdNote, GtdState, GtdStore, GtdTask } from "./types";

export const GLOBAL_STORE = path.join(os.homedir(), ".pi", "agent", "gtd", "global.json");
const GITIGNORE_ENTRY = ".pi/gtd.json";

// ── path resolution ──────────────────────────────────────────────

export function findProjectRoot(cwd: string): string | null {
	let dir = path.resolve(cwd);
	for (;;) {
		if (fs.existsSync(path.join(dir, ".git")) || fs.existsSync(path.join(dir, ".pi"))) {
			return dir;
		}
		const parent = path.dirname(dir);
		if (parent === dir) return null;
		dir = parent;
	}
}

export function storePathFor(cwd: string, forceGlobal = false): string {
	if (forceGlobal) return GLOBAL_STORE;
	const root = findProjectRoot(cwd);
	return root ? path.join(root, ".pi", "gtd.json") : GLOBAL_STORE;
}

export function storeLabel(filePath: string): string {
	return filePath === GLOBAL_STORE ? "global" : "project";
}

// ── load / save ──────────────────────────────────────────────────

export function loadStore(filePath: string): GtdStore {
	try {
		const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
		if (data && data.version === 1 && Array.isArray(data.tasks)) {
			return { version: 1, currentId: data.currentId ?? null, tasks: data.tasks };
		}
	} catch {
		/* missing or corrupt → fresh store (self-heal) */
	}
	return { version: 1, currentId: null, tasks: [] };
}

export function saveStore(filePath: string, store: GtdStore): void {
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	if (filePath !== GLOBAL_STORE) ensureGitignored(filePath);
	const tmp = `${filePath}.tmp`;
	fs.writeFileSync(tmp, `${JSON.stringify(store, null, "\t")}\n`);
	fs.renameSync(tmp, filePath);
}

function ensureGitignored(storePath: string): void {
	// storePath = <root>/.pi/gtd.json → root
	const root = path.dirname(path.dirname(storePath));
	const gitignore = path.join(root, ".gitignore");
	try {
		const existing = fs.existsSync(gitignore) ? fs.readFileSync(gitignore, "utf8") : "";
		if (existing.split("\n").some((line) => line.trim() === GITIGNORE_ENTRY)) return;
		const sep = existing === "" || existing.endsWith("\n") ? "" : "\n";
		fs.writeFileSync(gitignore, `${existing}${sep}${GITIGNORE_ENTRY}\n`);
	} catch {
		/* best effort — never fail a task operation over gitignore */
	}
}

// ── operations (pure-ish: mutate the store object, caller saves) ──

export function newId(): string {
	return crypto.randomBytes(2).toString("hex");
}

export function addIdea(
	store: GtdStore,
	text: string,
	project: string | null,
	capturedDuring: string | null = null,
): GtdTask {
	const task: GtdTask = {
		id: newId(),
		text,
		state: "idea",
		project,
		createdAt: new Date().toISOString(),
		doneAt: null,
		capturedDuring,
		notes: [],
	};
	store.tasks.push(task);
	return task;
}

export function getCurrent(store: GtdStore): GtdTask | null {
	if (!store.currentId) return null;
	const task = store.tasks.find((t) => t.id === store.currentId);
	if (!task || task.state !== "current") return null; // dangling id → treat as none
	return task;
}

export function getIdeas(store: GtdStore): GtdTask[] {
	return store.tasks.filter((t) => t.state === "idea");
}

export function getDone(store: GtdStore): GtdTask[] {
	return store.tasks.filter((t) => t.state === "done");
}

/** Promote the first idea (capture order) to current; demote the old current back to idea. */
export function promoteNext(store: GtdStore): { promoted: GtdTask; demoted: GtdTask | null } | null {
	const promoted = getIdeas(store)[0];
	if (!promoted) return null;
	const demoted = getCurrent(store);
	if (demoted) demoted.state = "idea";
	promoted.state = "current";
	store.currentId = promoted.id;
	return { promoted, demoted };
}

/** Mark the current task done. Does not auto-promote — explicit /gtd-next keeps you in control. */
export function completeCurrent(store: GtdStore): GtdTask | null {
	const current = getCurrent(store);
	if (!current) return null;
	current.state = "done";
	current.doneAt = new Date().toISOString();
	store.currentId = null;
	return current;
}

/** Remove a task entirely (panel "drop"). Returns the removed task or null. */
export function deleteTask(store: GtdStore, id: string): GtdTask | null {
	const idx = store.tasks.findIndex((t) => t.id === id);
	if (idx === -1) return null;
	const [task] = store.tasks.splice(idx, 1);
	if (store.currentId === id) store.currentId = null;
	return task;
}

/** Take the first idea out of a store (used by /gtd-next -g to adopt a global idea). */
export function takeFirstIdea(store: GtdStore): GtdTask | null {
	const idx = store.tasks.findIndex((t) => t.state === "idea");
	if (idx === -1) return null;
	const [task] = store.tasks.splice(idx, 1);
	if (store.currentId === task.id) store.currentId = null;
	return task;
}

/** Local (not UTC) calendar date as YYYY-MM-DD — "today" follows the user's wall clock. */
export function localDateKey(d: Date): string {
	const m = `${d.getMonth() + 1}`.padStart(2, "0");
	const day = `${d.getDate()}`.padStart(2, "0");
	return `${d.getFullYear()}-${m}-${day}`;
}

export function countDoneToday(store: GtdStore): number {
	const today = localDateKey(new Date());
	return getDone(store).filter((t) => t.doneAt && localDateKey(new Date(t.doneAt)) === today).length;
}

/** Append a note to the current task. Returns the task, or null when nothing is current. */
export function addNoteToCurrent(store: GtdStore, note: GtdNote): GtdTask | null {
	const current = getCurrent(store);
	if (!current) return null;
	current.notes.push(note);
	return current;
}

/** Append a note to a specific task (e.g. context on a captured idea). Returns the task or null. */
export function addNoteToTask(store: GtdStore, id: string, note: GtdNote): GtdTask | null {
	const task = store.tasks.find((t) => t.id === id);
	if (!task) return null;
	task.notes.push(note);
	return task;
}

/**
 * True when an identical note already exists among the task's most recent notes.
 * Window (default 3) instead of last-only so an interleaved /gtd-q note between
 * two identical handoffs can't defeat the dedupe.
 */
export function hasRecentNote(task: GtdTask, text: string, depth = 3): boolean {
	return task.notes.slice(-depth).some((n) => n.type === "note" && n.text === text);
}

export function setState(store: GtdStore, id: string, state: GtdState): GtdTask | null {
	const task = store.tasks.find((t) => t.id === id);
	if (!task) return null;
	if (task.state === "current" && state !== "current") store.currentId = null;
	if (state === "done") task.doneAt = new Date().toISOString();
	if (state === "current") {
		const old = getCurrent(store);
		if (old && old.id !== task.id) old.state = "idea";
		store.currentId = task.id;
	}
	task.state = state;
	return task;
}
