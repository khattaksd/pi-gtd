# Roadmap

Planned work for pi-gtd. One box per session; commit and stop. Done work
moves to `CHANGELOG.md` via the release script — this file carries plans
and open work only.

**Next up:** Phase W (the welcome flow). Parked/backlog: nothing yet.

## Phase W — the welcome flow (port of optionswheeling-welcome)

**Found 2026-12-05.** The optionswheeling repo's `.pi/extensions/
optionswheeling-welcome/index.ts` (139 lines) defines a session-flow the
operator misses in standalone pi-gtd: a startup welcome that costs zero
LLM context, a full menu on demand, and a deliberate wrap-up ritual.
pi-gtd already has the orient and next halves (`/gtd-orient`, `/gtd-next`);
this phase adds the missing halves and the startup surface. The
source extension is the reference pattern — read it before box 1.

**Design constraints (inherited from the source pattern + this repo's
AGENTS.md):**

- **TUI-only, never context.** The welcome must be `appendEntry` +
  `registerEntryRenderer` — the source extension's founding lesson was
  that a welcome sent as a MESSAGE participates in LLM context and is
  pure token toll the model never reads (AGENTS.md / system-prompt
  injection now carries the offering). pi-gtd already injects a system
  prompt; the welcome must not duplicate it into context.
- **Handlers stay thin** — session state logic lives in `lib/store.ts`;
  welcome/wrap are presentation + prompt glue. No store schema change
  expected anywhere in this phase (`version: 1` holds).
- **The prompt is a cue, not a source of truth** — same doctrine as the
  source: detailed ritual rules live in the repo docs, the command sends
  the cue.
- **Verify:** `npm test && npm run typecheck`; manual pass = restart pi
  (extensions load only at startup — the AGENTS.md trap).

- [ ] **Box 1 — startup welcome entry.** `session_start` (reason
  `startup` / `new` only — skip resume/fork/reload, as the source does)
  appends a TUI-only entry: one compact line naming the current task
  (or "inbox empty — /gtd-i to capture") + note age + the fork
  (`/gtd-orient` resume current · `/gtd-next` pick from inbox ·
  `/gtd-wrap` close the session). Renderer: bare `Text`, dim styling
  for the meta bits, so it reads as a signpost, not a task list.
  Acceptance: fresh pi start shows it; a resume does NOT re-show it;
  zero tokens enter the model context (verify by asking the model what
  the welcome said — it should never know).

- [ ] **Box 2 — `/gtd-menu`.** Full command menu on demand (the README
  command table, rendered as the same TUI-only entry type), so the
  compact welcome stays compact. Include the tools (`gtd_idea`,
  `gtd_show`) — the agent-facing surface belongs in the menu too.

- [ ] **Box 3 — `/gtd-wrap`.** The session-close ritual as a real user
  turn (`sendUserMessage`/kickOff, like `/gtd-orient`): recap what was
  done this session, confirm the handoff note reflects the end state
  (or state the delta worth pinning), suggest the commit boundary
  ("one task per session; commit and stop"), and offer the fork —
  `/gtd-done` if the task finished, or leave current for tomorrow's
  `/gtd-orient`. Complements the auto-handoff writer (which runs after
  settled agent runs) with a deliberate human-paced close. Acceptance:
  a wrap run on a task with fresh notes says so and suggests done; on a
  stale/missing note it triggers the note flow rather than inventing
  state.

- [ ] **Box 4 (optional) — mottos.** The source's honesty-mantra list is
  domain-specific (options trading); a generic port should either ship a
  small default set of GTD-flavored mottos ("one task per session;
  capture before context-switch", "the inbox is a promise to look
  again", …) or read a per-project list from the store/settings. Build
  only if the operator still wants it after boxes 1–3 land — it is a
  nicety, not the flow.

**Out of scope:** no new store schema; no auto-triggered wrap (explicit
command only — the auto-handoff already covers the unattended case); no
per-project prompt templating yet.
