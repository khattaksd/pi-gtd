/** pi-gtd — interactive /gtd overlay panel (custom TUI component) */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { matchesKey, truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import {
	completeCurrent,
	countDoneToday,
	deleteTask,
	getCurrent,
	setState,
} from "./store";
import type { GtdStore } from "./types";

export interface GtdPanelHooks {
	/** Save the (mutated) store and refresh the status line. */
	persist(store: GtdStore): void;
	/** Non-blocking feedback. */
	notify(message: string): void;
	/** e.g. "project" | "global" — shown in the panel title. */
	label: string;
}

type TuiHandle = { requestRender(): void };

export class GtdPanel {
	private theme: Theme;
	private store: GtdStore;
	private done: (result?: string) => void;
	private hooks: GtdPanelHooks;
	private tui: TuiHandle;
	private globalStore: GtdStore | null;
	private selected = 0;
	private cachedWidth: number | undefined;
	private cachedLines: string[] | undefined;

	constructor(
		theme: Theme,
		store: GtdStore,
		tui: TuiHandle,
		done: (result?: string) => void,
		hooks: GtdPanelHooks,
		globalStore: GtdStore | null = null,
	) {
		this.theme = theme;
		this.store = store;
		this.tui = tui;
		this.done = done;
		this.hooks = hooks;
		this.globalStore = globalStore;
	}

	private ideas() {
		return this.store.tasks.filter((t) => t.state === "idea");
	}

	/** Invalidate cache + request a fresh frame. */
	private refresh(): void {
		this.cachedWidth = undefined;
		this.cachedLines = undefined;
		this.tui.requestRender();
	}

	/** Clamp selection after list mutations. */
	private clamp(): void {
		const count = this.ideas().length;
		this.selected = count === 0 ? 0 : Math.min(this.selected, count - 1);
	}

	handleInput(data: string): void {
		const ideas = this.ideas();

		if (matchesKey(data, "escape") || matchesKey(data, "ctrl+c") || data === "q") {
			this.done();
			return;
		}
		if (matchesKey(data, "up") || data === "k") {
			if (ideas.length > 0) {
				this.selected = (this.selected - 1 + ideas.length) % ideas.length;
				this.refresh();
			}
			return;
		}
		if (matchesKey(data, "down") || data === "j") {
			if (ideas.length > 0) {
				this.selected = (this.selected + 1) % ideas.length;
				this.refresh();
			}
			return;
		}
		if (matchesKey(data, "return")) {
			const idea = ideas[this.selected];
			if (!idea) {
				this.hooks.notify("📥 inbox empty — capture something with /gtd-i");
				return;
			}
			setState(this.store, idea.id, "current");
			this.clamp();
			this.hooks.persist(this.store);
			this.refresh();
			return;
		}
		if (data === "d") {
			const wasDone = completeCurrent(this.store);
			if (!wasDone) {
				this.hooks.notify("Nothing is current — nothing to done ✓");
				return;
			}
			this.hooks.persist(this.store);
			this.refresh();
			return;
		}
		if (data === "x") {
			const idea = ideas[this.selected];
			if (!idea) return;
			deleteTask(this.store, idea.id);
			this.clamp();
			this.hooks.persist(this.store);
			this.refresh();
			return;
		}
	}

	invalidate(): void {
		this.cachedWidth = undefined;
		this.cachedLines = undefined;
	}

	render(width: number): string[] {
		if (this.cachedLines && this.cachedWidth === width) return this.cachedLines;

		const t = this.theme;
		const current = getCurrent(this.store);
		const ideas = this.ideas();
		const doneToday = countDoneToday(this.store);
		const lines: string[] = [];

		lines.push(t.fg("accent", `📋 gtd — ${this.hooks.label}`));
		if (current) {
			for (const [i, text] of wrapTextWithAnsi(`${current.id} ${current.text}`, width).entries()) {
				lines.push(t.fg("success", `${i === 0 ? "▶ " : "  "}${text}`));
			}
			const lastNote = current.notes.at(-1);
			if (lastNote) {
				const raw = lastNote.type === "qa" ? `Q: ${lastNote.q} → ${lastNote.a}` : lastNote.text ?? "";
				lines.push(t.fg("dim", `  last note: ${raw.replace(/\s+/g, " ").trim()}`));
			}
		} else {
			lines.push(t.fg("dim", "▶ nothing current — select an idea, press ⏎"));
		}

		lines.push("");
		if (ideas.length === 0) {
			lines.push(t.fg("dim", "  📥 inbox empty — /gtd-i <text> to capture"));
		} else {
			for (const [i, idea] of ideas.entries()) {
				const marker = i === this.selected ? t.fg("accent", "❯ ") : "  ";
				lines.push(`${marker}${idea.id} ${idea.text}`);
			}
		}
		if (this.globalStore) {
			const globalCount = this.globalStore.tasks.filter((t) => t.state === "idea").length;
			if (globalCount > 0) {
				lines.push(t.fg("dim", `  🌐 ${globalCount} in the global inbox (/gtd-next -g)`));
			}
		}

		lines.push("");
		lines.push(t.fg("dim", `✓ ${doneToday} done today`));
		lines.push(t.fg("dim", "↑↓ select · ⏎ promote · d done · x drop · esc close"));

		this.cachedWidth = width;
		this.cachedLines = lines.map((line) => truncateToWidth(line, width));
		return this.cachedLines;
	}
}
