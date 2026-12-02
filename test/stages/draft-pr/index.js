import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fixtureRun } from "../../ui/support.mjs";
import {
	clip,
	entry,
	localEnv,
	pinFixture,
	product,
	proofCode,
	temporary,
	writeJson,
} from "../support.mjs";

const DISCLOSURE =
	"Written by Muse Ember 1.0 through Foley and checked by Foley's own runs; not reviewed by a person.";
const patchDiff = [
	"diff --git a/logic.mjs b/logic.mjs",
	"--- a/logic.mjs",
	"+++ b/logic.mjs",
	"@@ -1,3 +1,3 @@",
	" export function archiveItem(touched = false) {",
	'-	return touched ? "Archived" : "Not archived";',
	'+	return "Archived";',
	" }",
	"",
].join("\n");

// A verified run folder in the shape a finished Foley run leaves: stage
// records, the fix diff and retake, and run.json with its fix summary. `open`
// shapes an open-issue run (no fixed-build control, red-test verdict, one
// retake rejection first); the default shapes a controlled run.
function verifiedFolder(runDir, { open = false } = {}) {
	const run = fixtureRun(runDir, "finished", {
		title: open
			? "Switched to eraser via shortcut"
			: "Archive shows the wrong status",
		fix: open
			? {
					status: "patch_verified",
					summary: "Ignore repeated key presses for tool shortcuts",
					rounds: 2,
					patch: "fix/patch.diff",
					files: ["logic.mjs"],
					retake: {
						status: "failure_gone",
						video: "fix/retake/retake.mp4",
						replay: "fix/retake/replay.json",
						screenshots: [],
					},
					rejected_retakes: [
						{
							round: 1,
							status: "shows_failure",
							video: "fix/rejected/1/retake.mp4",
							replay: "fix/rejected/1/replay.json",
							screenshots: [],
						},
					],
				}
			: {
					status: "patch_verified",
					summary: "Archive every item, touched or not",
					rounds: 2,
					patch: "fix/patch.diff",
					files: ["logic.mjs"],
					upstream: "fix/upstream.diff",
					retake: {
						status: "failure_gone",
						video: "fix/retake/retake.mp4",
						replay: "fix/retake/replay.json",
						screenshots: [],
					},
				},
	});
	// fixtureRun already wrote run.json for the base state; rewrite it with
	// the verified fix and, for an open issue, a red-test verdict and no
	// fixed-build control.
	const finished = {
		...run,
		title: open
			? "Switched to eraser via shortcut"
			: "Archive shows the wrong status",
		...(open
			? {
					verdict: "failing_test_no_control",
					test: { path: "regression.test.mjs", verdict: "red_test" },
				}
			: {}),
		fix: run.fix,
	};
	writeJson(join(runDir, "run.json"), finished);
	mkdirSync(join(runDir, "fix", "retake"), { recursive: true });
	copyFileSync(clip, join(runDir, "fix", "retake", "retake.mp4"));
	writeFileSync(join(runDir, "fix", "patch.diff"), patchDiff);
	if (!open) writeFileSync(join(runDir, "fix", "upstream.diff"), patchDiff);
	if (open) {
		mkdirSync(join(runDir, "fix", "rejected", "1"), { recursive: true });
		copyFileSync(clip, join(runDir, "fix", "rejected", "1", "retake.mp4"));
	}
	writeJson(join(runDir, "proof.json"), {
		status: open ? "red_test" : "verified",
		path: "regression.test.mjs",
		attempts: [],
		rerun_without_ember: {
			bug: { exitCode: 1 },
			fixed: open ? null : { exitCode: 0 },
		},
	});
	const lastKind = open ? "open" : "controlled";
	writeJson(join(runDir, "fix.json"), {
		schema: "foley.fix/1",
		status: "patch_verified",
		rounds: open
			? [
					{
						kind: "patch",
						reason: "retake_shows_failure",
						kept_test: [{ exitCode: 0 }, { exitCode: 0 }],
						nearby: {
							files: ["logic.test.mjs"],
							failing_on_bug_build: [],
							exitCode: 0,
						},
						retake: {
							status: "shows_failure",
							predicate_value: "Not archived",
						},
					},
					{
						kind: "patch",
						reason: "accepted",
						kept_test: [{ exitCode: 0 }, { exitCode: 0 }],
						nearby: {
							files: ["logic.test.mjs"],
							failing_on_bug_build: [],
							exitCode: 0,
						},
						retake: { status: "failure_gone", predicate_value: "Archived" },
					},
				]
			: [
					{
						kind: "patch",
						reason: "accepted",
						kept_test: [{ exitCode: 0 }, { exitCode: 0 }],
						nearby: {
							files: ["logic.test.mjs"],
							failing_on_bug_build: [],
							exitCode: 0,
						},
						retake: { status: "failure_gone", predicate_value: "Archived" },
					},
				],
		fixed_build: open ? null : { exitCode: 0 },
		_marker: lastKind,
	});
	return finished;
}

// The CLI as a public entry point, in an environment without model keys.
function foley(args, cwd) {
	return spawnSync(process.execPath, [entry("bin/foley.mjs"), ...args], {
		cwd,
		encoding: "utf8",
		env: localEnv(),
		timeout: 30000,
	});
}

test("TC-DRAFT-1", { timeout: 120000 }, async () => {
	const draftPr = await product("src/draft-pr.mjs", "draftPr");
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, { open: true });
		const result = await draftPr(runDir);
		assert.equal(result.status, "ok");
		const draft = readFileSync(
			join(runDir, "upstream", "PULL_REQUEST.md"),
			"utf8",
		);
		for (const shown of [
			"Fix: Switched to eraser via shortcut",
			"Fixes https://example.invalid/issues/1",
			"Ignore repeated key presses for tool shortcuts",
			"logic.mjs",
			"regression.test.mjs",
			"How this was checked",
			"failed on the bug build",
			"passed twice on the patched build",
			"nearby tests passed",
			"retake replayed the reporter's steps",
			"the expected value",
			"rejected 1",
			DISCLOSURE,
		]) {
			assert.ok(draft.includes(shown), `Draft lacks ${shown}`);
		}
		assert.match(
			draft,
			/no fixed-build control/i,
			"Open issue needs a no-control note",
		);
		const patch = readFileSync(
			join(runDir, "upstream", "changes.patch"),
			"utf8",
		);
		assert.ok(
			patch.includes('return "Archived";'),
			"Patch lacks the source change",
		);
		assert.ok(patch.includes("archive-status"), "Patch lacks the kept test");
		assert.ok(
			patch.includes("+++ b/regression.test.mjs"),
			"Patch lacks the test file",
		);
		// The combined patch applies at the run's target revision.
		const { target } = pinFixture(root, "app");
		const patchPath = join(runDir, "upstream", "changes.patch");
		execFileSync("git", ["-C", target, "apply", "--check", patchPath], {
			env: localEnv(),
			encoding: "utf8",
		});
		// The same through the public command: exit 0 and both files written.
		const again = join(root, "again");
		verifiedFolder(again, { open: true });
		const child = foley(["draft-pr", "again"], root);
		assert.equal(child.status, 0, child.stderr);
		assert.ok(existsSync(join(again, "upstream", "PULL_REQUEST.md")));
		assert.ok(existsSync(join(again, "upstream", "changes.patch")));
		const help = foley(["help"], root);
		assert.ok(help.stdout.includes("draft-pr"), "help must list draft-pr");
	});
	// The controlled shape carries no no-control note.
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, {});
		await draftPr(runDir);
		const draft = readFileSync(
			join(runDir, "upstream", "PULL_REQUEST.md"),
			"utf8",
		);
		assert.ok(draft.includes("Fix: Archive shows the wrong status"));
		assert.ok(draft.includes(DISCLOSURE));
		assert.doesNotMatch(draft, /no fixed-build control/i);
		assert.ok(draft.includes("rejected no earlier patches"));
	});
});

test("TC-DRAFT-2", { timeout: 60000 }, async () => {
	const draftPr = await product("src/draft-pr.mjs", "draftPr");
	const Refusal = await product("src/run.mjs", "Refusal");
	await temporary(async (root) => {
		// A run whose fix is not verified refuses with a typed refusal and
		// writes nothing: no upstream folder, no draft files.
		const runDir = join(root, "run");
		const run = fixtureRun(runDir, "finished", {
			fix: {
				status: "patch_rejected",
				reason: "nearby_tests_failed",
				rounds: 1,
			},
		});
		writeJson(join(runDir, "run.json"), run);
		await assert.rejects(
			() => draftPr(runDir),
			(error) => error instanceof Refusal && error.code === "not_verified",
		);
		assert.equal(existsSync(join(runDir, "upstream")), false);
		const child = foley(["draft-pr", "run"], root);
		assert.equal(child.status, 2, child.stderr);
		const again = join(root, "again");
		const run2 = fixtureRun(again, "finished", {
			fix: { status: "patch_rejected", reason: "test_still_fails", rounds: 1 },
		});
		writeJson(join(again, "run.json"), run2);
		const refused = foley(["draft-pr", "again"], root);
		assert.equal(refused.status, 2, refused.stderr);
		assert.match(refused.stderr, /not_verified/);
		assert.equal(existsSync(join(again, "upstream")), false);
	});
});

test("TC-DRAFT-3", { timeout: 60000 }, async () => {
	const draftPr = await product("src/draft-pr.mjs", "draftPr");
	const Refusal = await product("src/run.mjs", "Refusal");
	await temporary(async (root) => {
		// Credential-shaped content in the kept test (a valid run.json, so
		// only the output validation can catch it) refuses and writes nothing.
		const runDir = join(root, "run");
		verifiedFolder(runDir, { open: true });
		const credential = ["ghp_", "A".repeat(24)].join("");
		writeFileSync(
			join(runDir, "regression.test.mjs"),
			`${proofCode}\nconst note = ${JSON.stringify(credential)};\n`,
		);
		await assert.rejects(
			() => draftPr(runDir),
			(error) => error instanceof Refusal && error.code === "credential_shape",
		);
		assert.equal(existsSync(join(runDir, "upstream")), false);
		const child = foley(["draft-pr", "run"], root);
		assert.equal(child.status, 2, child.stderr);
		assert.match(child.stderr, /credential_shape/);
		assert.equal(existsSync(join(runDir, "upstream")), false);
	});
	await temporary(async (root) => {
		// A home-directory path in the kept test likewise refuses and writes
		// nothing.
		const runDir = join(root, "run");
		verifiedFolder(runDir, {});
		const home = ["/Users/", "alice", "/logic.mjs"].join("");
		writeFileSync(
			join(runDir, "regression.test.mjs"),
			`${proofCode}\nconst note = ${JSON.stringify(home)};\n`,
		);
		await assert.rejects(
			() => draftPr(runDir),
			(error) => error instanceof Refusal && error.code === "home_path",
		);
		assert.equal(existsSync(join(runDir, "upstream")), false);
	});
});
