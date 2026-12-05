/**
 * pi-gtd — capture-first task tracking for pi
 *
 * One flat list, three states (current / idea / done), exactly one current task.
 * Commands: /gtd /gtd-i /gtd-now /gtd-next /gtd-orient /gtd-wrap /gtd-done /gtd-q /gtd-list /gtd-menu
 * UI:       /gtd panel (overlay), always-on footer status line,
 *           TUI-only welcome entry on startup: status + fork + daily motto (never in LLM context)
 * Tools:    gtd_idea, gtd_show
 *
 * Storage: <projectRoot>/.pi/gtd.json (gitignored) or ~/.pi/agent/gtd/global.json
 */

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Message } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { convertToLlm, serializeConversation } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { buildInjection, buildWelcome, formatList, shortTime, taskLine, timeAgo } from "./lib/format";
import { pickMotto } from "./lib/mottos";
import { GtdPanel } from "./lib/panel";
import { applyStatus } from "./lib/status";
import {
	GLOBAL_STORE,
	addIdea,
	addNoteToCurrent,
	addNoteToTask,
	completeCurrent,
	countDoneToday,
	getCurrent,
	getIdeas,
	hasRecentNote,
	loadStore,
	promoteNext,
	saveStore,
	setState,
	storeLabel,
	storePathFor,
	takeFirstIdea,
} from "./lib/store";
import type { GtdTask } from "./lib/types";

function cwdOf(ctx: unknown): string {
	const cwd = (ctx as { cwd?: string } | undefined)?.cwd;
	return cwd ?? process.cwd();
}

/** Kick off an agent turn from a command handler; steers instead if a run is already going. */
function kickOff(pi: ExtensionAPI, text: string): void {
	try {
		pi.sendUserMessage(text);
	} catch {
		// "must specify delivery mode while streaming" → steer into the running turn
		pi.sendUserMessage(text, { deliverAs: "steer" });
	}
}

export default function gtdExtension(pi: ExtensionAPI) {
	// ── commands ─────────────────────────────────────────────────

	pi.registerCommand("gtd", {
		description: "Open the GTD panel (current task, inbox, actions)",
		handler: async (_args, ctx) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("/gtd requires interactive mode — use /gtd-list", "error");
				return;
			}
			const path = storePathFor(cwdOf(ctx));
			const label = storeLabel(path);
			const store = loadStore(path);
			const globalStore = path === GLOBAL_STORE ? null : loadStore(GLOBAL_STORE);
			await ctx.ui.custom<string | undefined>(
				(tui, theme, _keybindings, done) =>
					new GtdPanel(theme, store, tui, done, {
						label,
						persist: (mutated) => {
							saveStore(path, mutated);
							applyStatus(ctx, path);
						},
						notify: (message) => ctx.ui.notify(message, "info"),
					}, globalStore),
				{ overlay: true },
			);
		},
	});

	pi.registerCommand("gtd-i", {
		description: "Capture an idea instantly (use `-g` for the global inbox)",
		handler: async (args, ctx) => {
			const cwd = cwdOf(ctx);
			let text = (args ?? "").trim();
			let forceGlobal = false;
			// bare `-g` (no text) must count too, else "-g" gets captured as idea text
			if (text === "-g" || text.startsWith("-g ")) {
				forceGlobal = true;
				text = text.slice(3).trim();
			}
			if (!text) {
				const input = await ctx.ui.input("Capture idea", "What's the idea?");
				if (!input?.trim()) return;
				text = input.trim();
			}
			const path = storePathFor(cwd, forceGlobal);
			const store = loadStore(path);
			const task = addIdea(store, text, forceGlobal ? null : cwd);
			saveStore(path, store);
			applyStatus(ctx, path);
			ctx.ui.notify(`📥 captured (${storeLabel(path)}): ${taskLine(task)}`, "info");
		},
	});

	pi.registerCommand("gtd-now", {
		description: "Show the current task",
		handler: async (_args, ctx) => {
			const path = storePathFor(cwdOf(ctx));
			const store = loadStore(path);
			const current = getCurrent(store);
			if (!current) {
				const ideas = getIdeas(store).length;
				const globalStore = path === GLOBAL_STORE ? null : loadStore(GLOBAL_STORE);
				const globalCount = globalStore ? getIdeas(globalStore).length : 0;
				const globalHint = globalCount > 0 ? ` · 🌐 ${globalCount} in global (/gtd-next -g)` : "";
				ctx.ui.notify(
					`No current task · 📥 ${ideas} idea${ideas === 1 ? "" : "s"} parked${globalHint} — try /gtd-next`,
					"info",
				);
				return;
			}
			const notes = current.notes.length > 0 ? ` · ${current.notes.length} note${current.notes.length === 1 ? "" : "s"}` : "";
			ctx.ui.notify(`▶ ${taskLine(current)}${notes} (started ${shortTime(current.createdAt)})`, "info");
		},
	});

	pi.registerCommand("gtd-next", {
		description: "Promote the next idea to current task (use `-g` for the global inbox), then pick: start work or discuss",
		handler: async (args, ctx) => {
			const cwd = cwdOf(ctx);
			const path = storePathFor(cwd);
			const globalPath = storePathFor(cwd, true);
			const sameStore = path === globalPath;
			const store = loadStore(path);
			const globalStore = sameStore ? null : loadStore(globalPath);
			const useGlobal = !sameStore && (args ?? "").trim().startsWith("-g");

			let promoted: GtdTask;
			let demotedText: string | null = null;

			if (useGlobal) {
				const adopted = takeFirstIdea(globalStore!);
				if (!adopted) {
					ctx.ui.notify("🌐 global inbox empty — capture with /gtd-i -g <text>", "info");
					return;
				}
				demotedText = getCurrent(store)?.text ?? null;
				store.tasks.push(adopted);
				setState(store, adopted.id, "current");
				saveStore(path, store);
				saveStore(globalPath, globalStore!);
				promoted = adopted;
			} else {
				const result = promoteNext(store);
				if (!result) {
					const globalCount = globalStore ? getIdeas(globalStore).length : 0;
					ctx.ui.notify(
						globalCount > 0
							? `📥 inbox empty — ${globalCount} idea${globalCount === 1 ? "" : "s"} in the global inbox (/gtd-next -g)`
							: "📥 inbox empty — capture something with /gtd-i",
							"info",
						);
					return;
				}
				promoted = result.promoted;
				demotedText = result.demoted?.text ?? null;
				saveStore(path, store);
			}
			applyStatus(ctx, path);
			const demoted = demotedText ? ` (parked ${demotedText} back to 📥)` : "";
			ctx.ui.notify(`▶ picked up: ${promoted.text}${demoted}`, "info");

			// Handoff prompt: agent doesn't wake up until the user picks (or esc/timeout).
			if (ctx.mode === "tui") {
				const choice = await ctx.ui.select(`▶ ${promoted.text}`, ["Start work", "Discuss first"], {
					timeout: 15000,
				});
				if (choice === "Start work") {
					kickOff(pi, `▶ Start working on: ${promoted.text}`);
				} else if (choice === "Discuss first") {
					kickOff(
						pi,
						`▶ I just picked up the task "${promoted.text}". Discuss the approach with me before implementing anything.`,
					);
				}
				// esc / timeout → task stays current, no agent turn
			}
		},
	});

	pi.registerCommand("gtd-orient", {
		description: "Orient the agent on the current task (recap, propose next action, wait)",
		handler: async (_args, ctx) => {
			const path = storePathFor(cwdOf(ctx));
			const store = loadStore(path);
			const current = getCurrent(store);
			if (!current) {
				ctx.ui.notify("Nothing current — /gtd-next picks one first, then /gtd-orient re-runs", "info");
				return;
			}
			// staleness cue: the note's age is the pi-gtd equivalent of ow-orient's
			// `git log -1 -- HANDOFF.md` check — the agent judges freshness from it
			const last = current.notes.at(-1);
			const noteAge = last ? ` (last note ${timeAgo(last.at)})` : " (no notes yet — re-derive from the code)";
			kickOff(
				pi,
				[
					`▶ Orient for this session on "${current.text}"${noteAge} — do this before any work:`,
					"1. Recap in one or two lines where the task stands, from the GTD note in your context. If the note is missing or stale for what you find in the code, say so and re-derive from the repo state.",
					"2. Propose the single next action.",
					"3. WAIT for my confirmation — do not start work yet.",
					"",
					"One task per session; park anything off-topic with gtd_idea.",
				].join("\n"),
			);
		},
	});

	pi.registerCommand("gtd-wrap", {
		description: "Close the session: recap, confirm the handoff note, commit boundary, then /gtd-done or leave current",
		handler: async (_args, ctx) => {
			const path = storePathFor(cwdOf(ctx));
			const store = loadStore(path);
			const current = getCurrent(store);
			if (!current) {
				ctx.ui.notify("Nothing current — nothing to wrap (/gtd-next picks one first)", "info");
				return;
			}
			// staleness cue, same doctrine as /gtd-orient — the agent judges freshness
			const last = current.notes.at(-1);
			const noteAge = last ? ` (last note ${timeAgo(last.at)})` : " (no notes yet)";
			// a real user turn: it must reach the model to run. The detailed rules live in
			// the README — this prompt is the cue, not the source of truth.
			kickOff(
				pi,
				[
					`▶ Wrap up this session on "${current.text}"${noteAge}:`,
					"1. Recap in one or two lines what was accomplished this session.",
					"2. Check the last handoff note against the end state: if it's fresh and accurate, say so; if it's missing or stale, state the delta worth pinning — do not invent state. The handoff is rewritten when this run settles; /gtd-q pins a decision I already know matters.",
					"3. State the commit boundary: what's uncommitted, and whether now is a clean commit point (one task per session; commit and stop).",
					"4. Offer the fork and WAIT for my call — /gtd-done if the task is finished, or leave it current for tomorrow's /gtd-orient. Do not commit and do not mark done yourself.",
				].join("\n"),
			);
		},
	});

	pi.registerCommand("gtd-done", {
		description: "Mark the current task done",
		handler: async (_args, ctx) => {
			const path = storePathFor(cwdOf(ctx));
			const store = loadStore(path);
			const done = completeCurrent(store);
			if (!done) {
				ctx.ui.notify("Nothing is current — nothing to done ✓", "info");
				return;
			}
			saveStore(path, store);
			applyStatus(ctx, path);
			const next = getIdeas(store)[0];
			ctx.ui.notify(
				`✓ done: ${done.text}${next ? ` — next up: ${next.text} (/gtd-next)` : " — inbox empty 🎉"}`,
				"info",
			);
		},
	});

	pi.registerCommand("gtd-q", {
		description: "Save a Q&A note on the current task",
		handler: async (_args, ctx) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("/gtd-q requires interactive mode", "error");
				return;
			}
			const path = storePathFor(cwdOf(ctx));
			const store = loadStore(path);
			const current = getCurrent(store);
			if (!current) {
				ctx.ui.notify("Nothing current — /gtd-q attaches to the current task (/gtd-next to pick one)", "info");
				return;
			}
			const q = await ctx.ui.input("Question", `Q for ${current.id}:`);
			if (!q?.trim()) return;
			const a = await ctx.ui.editor("Answer", "");
			if (a === undefined || !a.trim()) return;
			// collapse newlines: notes feed into the ≤4-line injection and the panel
			addNoteToCurrent(store, {
				type: "qa",
				q: q.trim().replace(/\s+/g, " "),
				a: a.trim().replace(/\s+/g, " "),
				at: new Date().toISOString(),
			});
			saveStore(path, store);
			ctx.ui.notify(`💬 saved on ${taskLine(current)}`, "info");
		},
	});

	pi.registerCommand("gtd-list", {
		description: "List tasks for the current project",
		handler: async (_args, ctx) => {
			const path = storePathFor(cwdOf(ctx));
			const store = loadStore(path);
			ctx.ui.notify(formatList(store, storeLabel(path), path === GLOBAL_STORE ? null : loadStore(GLOBAL_STORE)), "info");
		},
	});

	// ── tools (LLM-facing) ───────────────────────────────────────

	pi.registerTool({
		name: "gtd_idea",
		label: "GTD Idea",
		description:
			"Park an idea or off-topic request without losing it. Use when the user mentions something " +
			"unrelated to the current task mid-conversation, or when work surfaces a follow-up thought. " +
			"Parks it and stays on the current task. " +
			"Ideas go to the current project's inbox by default — pass global:true ONLY for ideas not tied " +
			"to this repo (cross-project, tooling, or personal-habit ideas); when unsure, use the project inbox.",
		promptSnippet: "Park an idea/off-topic thought in the GTD inbox",
		promptGuidelines: [
			"Use gtd_idea when the user mentions a task or idea unrelated to the current work — park it and confirm briefly instead of switching context.",
		],
		parameters: Type.Object({
			text: Type.String({ description: "The idea, one sentence" }),
			note: Type.Optional(
				Type.String({
					description:
						"Optional context for the idea (why it matters, constraints, links). Pinned to the idea so it survives promotion — the task won't start from a blank slate.",
				}),
			),
			global: Type.Optional(
				Type.Boolean({
					description:
						"true → global inbox, visible from every project. Only for ideas not tied to the current repo; omit for project work.",
				}),
			),
		}),
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const path = storePathFor(cwdOf(ctx), params.global === true);
			const store = loadStore(path);
			const current = getCurrent(store);
			const task = addIdea(store, params.text.trim(), params.global === true ? null : cwdOf(ctx), current?.id ?? null);
			const noteText = params.note?.trim().replace(/\s+/g, " ");
			if (noteText) {
				// pinned to the idea: /gtd-orient and the injection see it once promoted
				addNoteToTask(store, task.id, { type: "note", text: noteText, at: new Date().toISOString() });
			}
			saveStore(path, store);
			if (ctx?.hasUI) applyStatus(ctx, path);
			return {
				content: [{ type: "text", text: noteText ? `📥 parked (with note): ${task.text}` : `📥 parked: ${task.text}` }],
				details: { id: task.id, store: storeLabel(path) },
			};
		},
	});

	pi.registerTool({
		name: "gtd_show",
		label: "GTD Show",
		description: "Show the current task, parked ideas, and done count for the current project. " +
			"Use when the user asks what they were working on or what's next.",
		promptSnippet: "Show current GTD task and inbox",
		parameters: Type.Object({}),
		async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
			const path = storePathFor(cwdOf(ctx));
			const store = loadStore(path);
			const globalStore = path === GLOBAL_STORE ? null : loadStore(GLOBAL_STORE);
			return {
				content: [{ type: "text", text: formatList(store, storeLabel(path), globalStore) }],
				details: { doneToday: countDoneToday(store) },
			};
		},
	});

	// ── resume handoff (phase 3) ─────────────────────────────

	const HANDOFF_SYSTEM = `You write resume handoffs for coding sessions. Given a task and the tail of a session transcript, write a handoff for the next session working on the same task:
- what was accomplished this run
- key decisions, files touched, and anything non-obvious
- the single next action
The handoff must stand alone: fold in earlier task context visible in the transcript (recaps, prior notes), not just this run — a fresh session resumes from it without re-discovery.
Maximum 3 sentences, plain text, no preamble.`;

	const MAX_TAIL_ENTRIES = 40;
	const MAX_TAIL_CHARS = 20_000;
	const MIN_TAIL_CHARS = 200; // below this the run was a greeting/Q&A, not work
	const NOTE_MAX_CHARS = 500;

	/** Call the model for the handoff note and store it. Fire-and-forget, silent on failure. */
	async function writeHandoffNote(ctx: ExtensionContext, path: string, taskText: string, transcript: string): Promise<void> {
		try {
			if (ctx.hasUI) ctx.ui.setStatus("gtd-note", "📝 writing handoff…");
			const userMessage: Message = {
				role: "user",
				content: [{ type: "text", text: `Task: ${taskText}\n\n## Session transcript (tail)\n\n${transcript}` }],
				timestamp: Date.now(),
			};
			const response = await ctx.modelRegistry.complete(
				ctx.model!,
				{ systemPrompt: HANDOFF_SYSTEM, messages: [userMessage] },
				{ cacheRetention: "none" },
			);
			if (response.stopReason === "aborted") return;
			const text = response.content
				.filter((c): c is { type: "text"; text: string } => c.type === "text")
				.map((c) => c.text)
				.join(" ")
				.replace(/\s+/g, " ")
				.trim()
				.slice(0, NOTE_MAX_CHARS);
			if (!text) return;

			// reload: the store may have changed while the model was thinking
			const fresh = loadStore(path);
			const current = getCurrent(fresh);
			if (!current) return;
			// dedupe against recent notes, not just the last — an interleaved /gtd-q
			// between two identical handoffs must not defeat it
			if (hasRecentNote(current, text)) return;
			addNoteToCurrent(fresh, { type: "note", text, at: new Date().toISOString() });
			saveStore(path, fresh);
			if (ctx.hasUI) ctx.ui.notify(`📝 handoff saved: ${text.slice(0, 72)}`, "info");
		} catch {
			/* silent — never break a session over a note */
		} finally {
			if (ctx.hasUI) ctx.ui.setStatus("gtd-note", undefined);
		}
	}

	pi.on("agent_settled", async (event, ctx) => {
		if (event.aborted || !ctx.model) return;
		const path = storePathFor(cwdOf(ctx));
		const store = loadStore(path);
		const current = getCurrent(store);
		if (!current) return;

		// transcript tail (compaction entries skipped for now — tail-only is fine for a handoff)
		const messages = ctx.sessionManager
			.getBranch()
			.filter((e) => e.type === "message")
			.slice(-MAX_TAIL_ENTRIES)
			.map((e) => (e as { message: AgentMessage }).message);
		if (messages.length === 0) return;
		let transcript = serializeConversation(convertToLlm(messages));
		if (transcript.length > MAX_TAIL_CHARS) transcript = transcript.slice(-MAX_TAIL_CHARS);
		if (transcript.trim().length < MIN_TAIL_CHARS) return;

		// not awaited: a queued next run must not wait on the note
		void writeHandoffNote(ctx, path, current.text, transcript);
	});

	// ── injection ────────────────────────────────────────────────

	pi.on("before_agent_start", async (event, ctx) => {
		const path = storePathFor(cwdOf(ctx));
		const store = loadStore(path);
		const globalStore = path === GLOBAL_STORE ? null : loadStore(GLOBAL_STORE);
		const injection = buildInjection(store, globalStore);
		if (!injection) return;
		const options = event.systemPromptOptions;
		options.sections ??= {};
		options.sections.gtd = injection;
	});

	// ── session continuity ───────────────────────────────────────

	// TUI-only welcome (phase W, box 1): appendEntry + custom renderer — it renders
	// in the transcript but never enters LLM context, so it costs zero tokens.
	pi.registerEntryRenderer("gtd-welcome", (entry, _options, theme) => {
		const data = entry.data as { headline: string; fork?: string; motto?: string };
		// bare Text, dim fork — a signpost, not a task list
		const fork = data.fork ? `\n${theme.fg("dim", data.fork)}` : "";
		// motto: blank line + dim quotes around accent text — set apart from the state of the world
		const motto = data.motto ? `\n\n${theme.fg("dim", "❝ ")}${theme.fg("accent", data.motto)}${theme.fg("dim", " ❞")}` : "";
		return new Text(data.headline + fork + motto, 0, 0);
	});

	// Full menu on demand (phase W, box 2) — the README command table + the
	// agent-facing tools, same TUI-only entry type so the compact welcome stays compact.
	const MENU = [
		"pi-gtd — capture-first GTD for pi: one flat list, three states, exactly one current task.",
		"",
		"Commands:",
		"  /gtd         interactive panel (↑↓ select · ⏎ promote · d done · x drop · esc close)",
		"  /gtd-i <t>   capture an idea instantly (-g → global inbox)",
		"  /gtd-now     show the current task",
		"  /gtd-next    promote the next idea to current, then pick: start work or discuss (-g → global)",
		"  /gtd-orient  session ritual: agent recaps the current task, proposes next action, waits",
		"  /gtd-wrap    close the session: recap, note check, commit boundary, /gtd-done fork",
		"  /gtd-done    mark the current task done",
		"  /gtd-q       save a Q&A note on the current task",
		"  /gtd-list    plain-text list",
		"",
		"Tools (for the agent):",
		"  gtd_idea     park an idea / off-topic request without switching context",
		"  gtd_show     show current task + inboxes",
		"",
		"Notes: you pin decisions with /gtd-q; after each settled run the agent writes a ≤3-sentence",
		"handoff so the next session resumes without re-discovery.",
	].join("\n");

	pi.registerCommand("gtd-menu", {
		description: "Show the full pi-gtd command menu (TUI-only)",
		handler: async () => {
			pi.appendEntry("gtd-welcome", { headline: MENU });
		},
	});

	pi.on("session_start", async (event, ctx) => {
		const path = storePathFor(cwdOf(ctx));
		applyStatus(ctx, path);
		const store = loadStore(path);

		// startup/new only — a resume/fork/reload re-showing it would be noise
		if (event.reason === "startup" || event.reason === "new") {
			const globalStore = path === GLOBAL_STORE ? null : loadStore(GLOBAL_STORE);
			// day-cycled motto — date-derived pseudo-state, nothing stored (phase W, box 4)
			pi.appendEntry("gtd-welcome", { ...buildWelcome(store, globalStore), motto: pickMotto() });
		}

		const current = getCurrent(store);
		if (!current) return;
		const ideas = getIdeas(store).length;
		ctx.ui.notify(`▶ on: ${current.text}${ideas > 0 ? ` · 📥 ${ideas} parked` : ""}`, "info");
	});
}
