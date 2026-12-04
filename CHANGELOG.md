# Changelog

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
