# pi-gtd

Capture-first task tracking for [pi](https://github.com/earendil-works/pi-coding-agent).
One flat list, three states (`current` / `idea` / `done`), exactly one current task.
GTD capture muscle, no kanban ceremony.

## Install

```bash
pi install npm:@serendevity/pi-gtd        # from npm
pi install ./pi-gtd          # or a local checkout
```

Ships as TypeScript source — no build step. `pi-gtd` is a [pi package](https://pi.dev/packages) (keyword `pi-package`); the host (`pi-coding-agent`, `pi-tui`, `typebox`) is provided by pi itself via peerDependencies.

## Commands

| Command | What it does |
|---|---|
| `/gtd` | Interactive panel: current task + inbox. `↑↓` select · `⏎` promote · `d` done · `x` drop · `esc` close |
| `/gtd-i <text>` | 📥 Capture an idea instantly (`-g` → global inbox) |
| `/gtd-now` | Show the current task |
| `/gtd-next` | Promote the next idea to current (old current parks back to inbox), then pick: **Start work** (kicks off the agent on it) or **Discuss first** (agent talks approach, no code). `esc`/timeout = just promote. `-g` → promote from the global inbox (the idea moves into this project) |
| `/gtd-orient` | Start-of-session ritual on the current task: agent recaps from the last note (with staleness check), proposes the next action, **waits for your confirmation** |
| `/gtd-wrap` | End-of-session ritual: agent recaps the session, confirms the handoff note reflects the end state (states the delta if not), gives the commit boundary ("one task per session; commit and stop"), then offers the fork — `/gtd-done` or leave current for tomorrow's `/gtd-orient`. Waits for your call |
| `/gtd-done` | Mark the current task done |
| `/gtd-q` | Save a Q&A note on the current task (question → input box, answer → editor) |
| `/gtd-list` | Plain-text list |
| `/gtd-menu` | Full command menu in the transcript (TUI-only, never enters LLM context) |

## Tools (for the agent)

- `gtd_idea` — park an idea / off-topic request mid-task (project inbox by default; `global: true` only for ideas not tied to this repo). Optional `note` param pins extra context to the idea so it survives promotion
- `gtd_show` — show current task + project inbox + global inbox

## Notes & handoff

Two writers, one reader:

- **You** — `/gtd-q` pins a question + answer to the current task (decisions you know matter).
- **The agent** — after every settled, non-aborted run on a task, pi-gtd calls the session model
  to write a ≤3-sentence handoff (what was done, decisions/files, next action) and pins it to the
  task. Fire-and-forget, silent on failure, never delays a queued run. The writer prompt demands a
  **standalone summary** of task state — not just this run — and new notes are deduped against the
  last 3 notes, so an interleaved `/gtd-q` can't defeat the check.

Notes are an append-only audit trail (unbounded by design); the injection reads only the last note,
so a fresh session resumes without re-discovery. One task, one session — the handoff closes the
loop. When a note goes stale, `/gtd-orient`'s recap-and-re-derive ritual is the fallback, not
more prompt history. There is deliberately no committed-handoff convention: the store stays
gitignored, and phase-boundary handoff docs are written ad hoc when a change warrants one.

`/gtd-orient` is the session-start ritual (borrowed from the optionswheeling extension's
`/ow-orient`): it sends the orientation as a real user turn — recap the task from the last note,
flag staleness via the note's age, propose the next action, and stop. The detailed state lives in
the store; the prompt is the cue, not the source of truth.

## Status line

The footer always shows `▶ <current> · 📥 <n>` for the active store when there's anything to show; it updates on capture, promote, and done, and flashes `📝 writing handoff…` while the resume note is being generated.

## Storage

- `<projectRoot>/.pi/gtd.json` — project tasks (auto-gitignored)
- `~/.pi/agent/gtd/global.json` — project-less ideas, visible from every project

Project root = nearest ancestor of cwd containing `.git` or `.pi`.

Both inboxes are always shown together in `/gtd-list`, `gtd_show`, the panel, and the status
injection — global ideas appear under `🌐 global inbox (n)` so nothing parked from another
session or project can look "lost".

## Status

Phase 1 — store, commands, tools, 4-line system-prompt injection.
Phase 2 — `/gtd` interactive overlay panel + always-on footer status line.
Phase 3 — `/gtd-q` saved Q&A + LLM-written resume notes at `agent_settled`.
Phase 4 — vitest suite (39 tests over store/format/status), package manifest, published to npm.

Dev: `npm install && npm test` (vitest) · `npm run typecheck` (strict tsc, no emit).

Future work: tests for `index.ts` + `lib/panel.ts` (needs a fake ExtensionAPI / TUI harness).
