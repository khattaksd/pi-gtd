# Changelog

## [v0.2.0] - 2026-12-05

### Phase W — the welcome flow

All TUI-only (`appendEntry` + custom renderer): entries render in the transcript but never enter LLM context — zero token toll.

- **Startup welcome** — a compact signpost at session start (`startup`/`new` only; a resume/fork/reload never re-shows it): current task + last-note age (or parked-idea count, or "inbox empty — /gtd-i to capture"), plus the session fork — `/gtd-orient` resume · `/gtd-next` pick from inbox · `/gtd-wrap` close the session
- **`/gtd-menu`** — the full command table + agent tools (`gtd_idea`, `gtd_show`) on demand, same TUI-only entry type so the compact welcome stays compact
- **`/gtd-wrap`** — the session-close ritual as a real user turn (like `/gtd-orient`): recap what was done this session, confirm the handoff note reflects the end state (state the delta if stale — never invent state; the auto-handoff rewrites it when the run settles), give the commit boundary ("one task per session; commit and stop"), then offer the fork — `/gtd-done` if finished, or leave current for tomorrow's `/gtd-orient` — and wait for your call
- **Daily motto** — one GTD-flavored motto under the welcome fork, cycled by local day-of-year (date-derived pseudo-state, nothing stored): set apart on its own line, dim quote marks around accent text

### Fixes

- `/gtd-i`: a bare `-g` is now treated as the global-inbox flag, not captured as idea text

### Tooling & docs

- `npm run release` — one-command release script (guards → test → typecheck → bump → tag → push → publish), with `prep` auto-drafting `[Unreleased]` from commit subjects since the last tag
- `AGENTS.md` — agent guidance: repo layout, release workflow, pi loading traps, the dogfood scheme (`gtd-dogfood` runs live dev code)
- `ROADMAP.md` — planned-work source of truth (phases + boxes; one box per session, commit and stop)

## [0.1.0] - 2026-12-04

- Handoff-note policy settled (per-task notes stay unbounded, dedupe window widened, no committed-handoff convention):
  - `gtd_idea` gains an optional `note` param — pinned context on a parked idea survives promotion instead of starting the task from a blank slate
  - Handoff writer dedupes against the last 3 notes (was last-only) and its prompt now demands a standalone task-state summary, not just this run
  - New store helpers `addNoteToTask` and `hasRecentNote`; injection unchanged (last-note-only, `/gtd-orient` remains the staleness fallback)

- Global-inbox clarity: `/gtd-list` and `gtd_show` show the global inbox (`🌐 global inbox (n)`) next to the project inbox; the status injection counts both (`📥 2 ideas parked (1 project · 1 global)`); the panel and `/gtd-now` mention the global count
- `/gtd-next -g` promotes a global idea into this project's current task (the idea moves stores)
- Empty project inbox now points at the global inbox instead of just saying "empty"
- `gtd_idea` tool guidance tightened: project inbox by default, `global: true` only for ideas not tied to the current repo
- New store helper `takeFirstIdea`; test suite grown to 51 tests

## [0.0.1] - 2026-12-04

First public release.

- `/gtd` interactive panel, `/gtd-i` capture, `/gtd-next`, `/gtd-now`, `/gtd-done`, `/gtd-list`, `/gtd-q`, `/gtd-orient`
- `gtd_idea` + `gtd_show` agent tools; 4-line system-prompt injection; always-on footer status line
- LLM-written resume notes at `agent_settled` — fresh sessions resume where you left off
- Project store `.pi/gtd.json` (auto-gitignored) + global store `~/.pi/agent/gtd/global.json`
- vitest suite (39 tests)
