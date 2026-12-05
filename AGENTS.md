# AGENTS.md

Guidance for AI coding agents working in this repo (`@serendevity/pi-gtd`).

## What this is

A pi coding-agent extension: capture-first GTD (one current task, an idea inbox per project + a global one, LLM-written resume notes). Plain TypeScript — pi loads `index.ts` directly (jiti), there is **no build step**.

## Scope / planned work

`ROADMAP.md` is the source of truth for planned work (phases + boxes;
one box per session, commit and stop) — check it before inventing scope.

## Layout

- `index.ts` — command registrations, agent tools, system-prompt injection, agent event hooks
- `lib/store.ts` — **all state logic lives here** (pure functions over the store object); command handlers should stay thin and delegate
- `lib/format.ts` — rendering (list, panel, injection text)
- `lib/panel.ts`, `lib/status.ts` — TUI panel + footer status line
- `lib/types.ts` — store/task types; store schema is `version: 1`
- Tests are colocated (`lib/*.test.ts`), run with vitest

## Verify before saying done

```bash
npm test && npm run typecheck
```

Both green, or the change isn't done.

## Stores (runtime data — never commit)

- Project: `<repo-root>/.pi/gtd.json` (auto-gitignored)
- Global: `~/.pi/agent/gtd/global.json` — ideas not tied to any repo

Store data is user state, not fixtures: don't "clean up" or rewrite live stores as a side effect of code changes.

## Release workflow — use the script, don't freehand it

```bash
npm run release -- prep    # drafts [Unreleased] in CHANGELOG.md from commits since the last tag
# …then polish the draft by hand (group, add context) — prep is non-destructive and won't clobber
npm run release -- minor   # patch|minor|major: guards → test → typecheck → bump → tag → push → publish
```

- Guards refuse: dirty tree, not on `master`, missing `[Unreleased]` section
- The publish step may fail waiting for npm browser auth — the git side (commit/tag/push) has already happened; finish with `npm publish --access public` manually
- Keep the npm package in sync with the repo: run a release after every feature batch; don't leave `[Unreleased]` rotting while the published version drifts behind
- `npm run release -- --no-changelog` exists for fix-only releases with no changelog entry

## Commit subjects double as changelog bullets

`release prep` turns commit subjects into changelog lines, so write them like changelog entries: imperative, scoped, self-explanatory (`gtd-next: adopt global ideas with -g`), never vague (`fix stuff`). Never write `chore: release …` commits by hand — the script creates them.

## Loading / testing this extension in pi (common trap)

- Extensions load **only at pi startup** — restart pi to see code changes
- `~/.pi/agent/settings.json` `packages` controls what runs:
  - local-path entry (`/Users/sdk/code/pi-gtd`) → runs this repo, edits live on restart — this is the dev setup
  - npm entry (`npm:@serendevity/pi-gtd`) → runs a **copied snapshot** under `~/.pi/agent/npm/` — edits here never propagate, and the copy is usually stale
- Beware: `pi install` (with any package name) rewrites the settings `packages` list and can silently revert the local-path entry back to the npm snapshot. If commands behave like old code, check settings first.
- `pi install`/`pi remove` don't take effect until restart either
