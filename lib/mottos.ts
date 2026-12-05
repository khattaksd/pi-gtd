/** pi-gtd — session mottos (phase W, box 4): one per day, cycled by local date — no stored state */

/** The mapped-five: each motto is a pointer at a real command/ritual, not decoration */
export const MOTTOS = [
	"One task per session; capture before context-switch.",
	"The inbox is a promise to look again — not a place to think.",
	"Write the note for the version of you that won't remember today.",
	"A stale note is a lead, not a lie — re-derive, then rewrite.",
	"Commit and stop — the boundary is the reward.",
] as const;

/** DST-safe local day-of-year, 1-based (Jan 1 = 1) */
export function dayOfYear(date: Date): number {
	const start = Date.UTC(date.getFullYear(), 0, 1);
	const current = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
	return Math.round((current - start) / 86_400_000) + 1;
}

/** The day's motto: same all day across restarts and projects, advances one per day */
export function pickMotto(date: Date = new Date()): string {
	return MOTTOS[(dayOfYear(date) - 1) % MOTTOS.length];
}
