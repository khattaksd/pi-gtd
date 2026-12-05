#!/usr/bin/env node
/**
 * release.mjs — one-command release: prep → test → changelog → version → tag → push → publish.
 *
 * Usage:
 *   npm run release -- prep      # draft [Unreleased] in CHANGELOG from commits since the last tag
 *   npm run release              # patch bump (default)
 *   npm run release -- minor     # minor bump
 *   npm run release -- major     # major bump
 *
 * Preconditions:
 *   - clean git tree, on master
 *   - CHANGELOG.md has an [Unreleased] section (skip with --no-changelog for a fix-only release)
 *
 * Does:
 *   1. npm test + npm run typecheck (aborts on failure)
 *   2. renames CHANGELOG [Unreleased] → [x.y.z] - today
 *   3. bumps package.json / package-lock.json
 *   4. one commit "chore: release x.y.z" + annotated tag vx.y.z
 *   5. git push origin master --follow-tags
 *   6. npm publish --access public
 */

import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..");
const run = (cmd) => execSync(cmd, { cwd: repoRoot, stdio: "inherit" });
const out = (cmd) => execSync(cmd, { cwd: repoRoot, encoding: "utf8" }).trim();
const die = (msg) => {
	console.error(`✗ ${msg}`);
	process.exit(1);
};

const args = process.argv.slice(2).filter((a) => a !== "--");
const bump = args.find((a) => ["prep", "patch", "minor", "major"].includes(a)) ?? "patch";
const changelogRequired = bump !== "prep" && !args.includes("--no-changelog");
const changelogPath = path.join(repoRoot, "CHANGELOG.md");
const changelog = readFileSync(changelogPath, "utf8");

// ── prep: draft [Unreleased] from commits since the last tag ────
if (bump === "prep") {
	if (out("git branch --show-current") !== "master")
		die("not on master — switch first");
	if (out("git status --porcelain"))
		die("dirty tree — commit or stash your changes first");
	if (/^## \[Unreleased\]$/m.test(changelog))
		die("[Unreleased] already exists — edit it instead (prep is non-destructive)");
	let tag = "";
	try {
		tag = out("git describe --tags --abbrev=0");
	} catch {
		/* no tags yet → draft from the whole history */
	}
	const range = tag ? `${tag}..HEAD` : "HEAD";
	const commits = out(`git log --format=%s ${range}`)
		.split("\n")
		.filter((s) => s && !/^chore: release/.test(s) && !/^Merge /i.test(s))
		.map((s) => `- ${s}`);
	if (!commits.length) die(`no commits since ${tag || "start"} — nothing to draft`);
	const draft = `## [Unreleased]\n\n${commits.join("\n")}\n\n`;
	writeFileSync(changelogPath, changelog.replace(/^(# Changelog\n\n)/, `$1${draft}`));
	console.log(
		`✓ drafted ${commits.length} bullet(s) into CHANGELOG.md [Unreleased] — review & edit, then:\n  npm run release -- minor`,
	);
	process.exit(0);
}

// ── preconditions ────────────────────────────────────────────────
if (out("git branch --show-current") !== "master")
	die("not on master — switch first");
if (out("git status --porcelain"))
	die("dirty tree — commit or stash your changes first");
if (changelogRequired && !/^## \[Unreleased\]$/m.test(changelog))
	die("no [Unreleased] section in CHANGELOG.md — run `npm run release -- prep` first (or pass --no-changelog)");

// ── 1. test + typecheck ─────────────────────────────────────────
run("npm test");
run("npm run typecheck");

// ── 2–3. changelog + version bump ───────────────────────────────
// npm version prints "v0.2.0" — strip the v so `v${nextVersion}` below doesn't become vv0.2.0
const nextVersion = out(`npm version ${bump} --no-git-tag-version`).replace(/^v/, "");
const today = new Date().toISOString().slice(0, 10);
if (changelogRequired) {
	writeFileSync(
		changelogPath,
		changelog.replace(/^## \[Unreleased\]$/m, `## [${nextVersion}] - ${today}`),
	);
}
run("git add CHANGELOG.md package.json package-lock.json");
run(`git commit -m "chore: release ${nextVersion}"`);
run(`git tag -a v${nextVersion} -m "${nextVersion}"`);

// ── 4–5. push + publish ─────────────────────────────────────────
run("git push origin master --follow-tags");
run("npm publish --access public");
console.log(`\n✓ released @serendevity/pi-gtd@${nextVersion}`);
