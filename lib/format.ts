/** pi-gtd — formatting */

import type { GtdStore, GtdTask } from "./types";
import { countDoneToday, getCurrent, getIdeas } from "./store";

/** Relative age for humans — exported for /gtd-orient staleness framing */
export function timeAgo(iso: string): string {
	const ms = Date.now() - new Date(iso).getTime();
	const mins = Math.floor(ms / 60000);
	if (mins < 1) return "just now";
	if (mins < 60) return `${mins}m ago`;
	const hours = Math.floor(mins / 60);
	if (hours < 24) return `${hours}h ago`;
	return `${Math.floor(hours / 24)}d ago`;
}

export function shortTime(iso: string): string {
	return new Date(iso).toTimeString().slice(0, 5);
}

/** One-line summary for toasts */
export function taskLine(task: GtdTask): string {
	return `${task.id} ${task.text}`;
}

/** ≤4-line injection for before_agent_start (as a system prompt section) */
export function buildInjection(store: GtdStore, globalStore: GtdStore | null = null): string | null {
	const current = getCurrent(store);
	const ideas = getIdeas(store);
	const globalCount = globalStore ? getIdeas(globalStore).length : 0;
	if (!current && ideas.length === 0 && globalCount === 0) return null;

	const lines: string[] = [];
	if (current) {
		lines.push(`▶ current: ${current.text} (started ${timeAgo(current.createdAt)})`);
		const lastNote = current.notes.at(-1);
		if (lastNote) {
			const raw = lastNote.type === "qa" ? `Q: ${lastNote.q} → ${lastNote.a}` : lastNote.text ?? "";
			lines.push(`  last note: ${raw.replace(/\s+/g, " ").trim()}`);
		}
	} else {
		lines.push("▶ no current task");
	}
	const total = ideas.length + globalCount;
	const noun = total === 1 ? "idea" : "ideas";
	if (globalCount === 0) {
		lines.push(`📥 ${total} ${noun} parked — gtd_idea to park, /gtd-next to start one`);
	} else if (ideas.length === 0) {
		lines.push(`📥 ${globalCount} ${noun} parked in the global inbox — /gtd-next -g to start one`);
	} else {
		lines.push(`📥 ${total} ${noun} parked (${ideas.length} project · ${globalCount} global) — gtd_idea to park, /gtd-next to start one`);
	}
	return lines.join("\n");
}

/** Compact TUI-only welcome body (session_start, startup/new only). Never reaches LLM context. */
export function buildWelcome(store: GtdStore, globalStore: GtdStore | null = null): { headline: string; fork: string } {
	const current = getCurrent(store);
	const ideas = getIdeas(store);
	const globalCount = globalStore ? getIdeas(globalStore).length : 0;

	let headline: string;
	if (current) {
		// the note's age is the staleness cue — /gtd-orient judges freshness from it
		const last = current.notes.at(-1);
		const noteAge = last ? ` · last note ${timeAgo(last.at)}` : " · no notes yet";
		headline = `▶ ${current.text}${noteAge}`;
	} else if (ideas.length > 0 || globalCount > 0) {
		const total = ideas.length + globalCount;
		headline = `nothing current · 📥 ${total} idea${total === 1 ? "" : "s"} parked`;
	} else {
		headline = "inbox empty — /gtd-i to capture";
	}

	const fork = "/gtd-orient resume current · /gtd-next pick from inbox · /gtd-wrap close the session";
	return { headline, fork };
}

/** Multi-line plain-text list for /gtd-list and gtd_show */
export function formatList(store: GtdStore, title: string, globalStore: GtdStore | null = null): string {
	const current = getCurrent(store);
	const ideas = getIdeas(store);
	const globalIdeas = globalStore ? getIdeas(globalStore) : [];
	const lines: string[] = [`📋 ${title}`];
	if (current) {
		lines.push(`▶ ${taskLine(current)}  (${current.notes.length} notes)`);
	} else if (ideas.length > 0) {
		lines.push("▶ (nothing current — /gtd-next to promote an idea)");
	} else if (globalIdeas.length > 0) {
		lines.push("▶ (nothing current — /gtd-next -g to promote a global idea)");
	} else {
		lines.push("(empty — /gtd-i <text> to capture your first idea)");
	}
	for (const idea of ideas) {
		lines.push(`📥 ${taskLine(idea)}`);
	}
	if (globalIdeas.length > 0) {
		lines.push(`🌐 global inbox (${globalIdeas.length}) — available from any project`);
		for (const idea of globalIdeas) {
			lines.push(`  📥 ${taskLine(idea)}`);
		}
	}
	const doneToday = countDoneToday(store);
	if (doneToday > 0) lines.push(`✓ ${doneToday} done today`);
	if (lines.length === 1) lines.push("(empty — /gtd-i <text> to capture your first idea)");
	return lines.join("\n");
}
