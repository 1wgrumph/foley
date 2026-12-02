import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
	appendFileSync,
	copyFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fixtureRun, sealRunFolder } from "../../ui/support.mjs";
import {
	archive,
	clip,
	entry,
	localEnv,
	modelReply,
	pinFixture,
	product,
	proofCode,
	readJson,
	rightFix,
	sha256,
	startChild,
	temporary,
	withApps,
	withEmber,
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
	const agreedRetake = {
		status: "failure_gone",
		video: "fix/retake/retake.mp4",
		replay: "fix/retake/replay.json",
		screenshots: [],
		predicate_value: "Archived",
	};
	writeJson(join(runDir, "fix.json"), {
		schema: "foley.fix/1",
		status: "patch_verified",
		patch: "fix/patch.diff",
		files: [
			{
				path: "logic.mjs",
				sha256_before: "a".repeat(64),
				sha256_after: "b".repeat(64),
			},
		],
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
						retake: agreedRetake,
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
						retake: agreedRetake,
					},
				],
		fixed_build: open ? null : { exitCode: 0 },
		_marker: lastKind,
	});
	// The accepted retake's own replay: the failure is gone and the page
	// check read the expected value.
	writeJson(join(runDir, "fix", "retake", "replay.json"), {
		observed: false,
		attempts: [
			{
				predicate_value: "Archived",
				predicate_available: true,
				observed_before: false,
			},
		],
		events: [],
	});
	if (open)
		writeJson(join(runDir, "fix", "rejected", "1", "replay.json"), {
			observed: true,
		});
	sealRunFolder(runDir);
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

test("TC-DRAFT-4", { timeout: 60000 }, async () => {
	// F01: a patch or kept test changed after the proof was sealed must
	// refuse (naming the proof check, writing nothing), not draft the
	// changed bytes as verified.
	const draftPr = await product("src/draft-pr.mjs", "draftPr");
	const Refusal = await product("src/run.mjs", "Refusal");
	const refuses = (error) =>
		error instanceof Refusal && /digest_mismatch/.test(error.message);
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, { open: true });
		const patchPath = join(runDir, "fix", "patch.diff");
		const patch = readFileSync(patchPath, "utf8");
		writeFileSync(
			patchPath,
			patch.replace('return "Archived";', 'return "Archived!";'),
		);
		await assert.rejects(() => draftPr(runDir), refuses);
		assert.equal(existsSync(join(runDir, "upstream")), false);
		const child = foley(["draft-pr", "run"], root);
		assert.equal(child.status, 2, child.stderr);
		assert.match(child.stderr, /digest_mismatch/);
		assert.equal(existsSync(join(runDir, "upstream")), false);
	});
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, {});
		const testPath = join(runDir, "regression.test.mjs");
		appendFileSync(testPath, "\n// benign change after the proof\n");
		await assert.rejects(() => draftPr(runDir), refuses);
		assert.equal(existsSync(join(runDir, "upstream")), false);
	});
	await temporary(async (root) => {
		// Sealed over, but the accepted-patch evidence itself is broken.
		const runDir = join(root, "run");
		verifiedFolder(runDir, {});
		const fix = readJson(join(runDir, "fix.json"));
		fix.rounds.at(-1).kept_test[0] = { exitCode: 1 };
		writeJson(join(runDir, "fix.json"), fix);
		sealRunFolder(runDir);
		await assert.rejects(
			() => draftPr(runDir),
			(error) =>
				error instanceof Refusal && /patch_unsupported/.test(error.message),
		);
		assert.equal(existsSync(join(runDir, "upstream")), false);
	});
});

test("TC-DRAFT-5", { timeout: 60000 }, async () => {
	// F02: output writes stay inside the run folder even when the output
	// directory or its temporary file is a planted symlink.
	const draftPr = await product("src/draft-pr.mjs", "draftPr");
	const Refusal = await product("src/run.mjs", "Refusal");
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, { open: true });
		const victim = join(root, "victim");
		mkdirSync(victim);
		symlinkSync(victim, join(runDir, "upstream"));
		await assert.rejects(
			() => draftPr(runDir),
			(error) => error instanceof Refusal,
		);
		assert.deepEqual(readdirSync(victim), [], "nothing may be written outside");
	});
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, { open: true });
		const victimFile = join(root, "victim.txt");
		writeFileSync(victimFile, "victim\n");
		mkdirSync(join(runDir, "upstream"));
		for (const name of ["PULL_REQUEST.md.tmp", "changes.patch.tmp"])
			symlinkSync(victimFile, join(runDir, "upstream", name));
		const result = await draftPr(runDir);
		assert.equal(result.status, "ok");
		for (const name of ["PULL_REQUEST.md", "changes.patch"]) {
			assert.ok(
				!lstatSync(join(runDir, "upstream", name)).isSymbolicLink(),
				`${name} must be a regular file`,
			);
		}
		assert.equal(readFileSync(victimFile, "utf8"), "victim\n");
	});
});

test("TC-DRAFT-6", { timeout: 120000 }, async () => {
	// F03: `foley draft-pr` produces a draft-enabled replay beside the
	// digested original, which stays byte-identical.
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, {});
		await renderReplay(runDir);
		sealRunFolder(runDir);
		const original = readFileSync(join(runDir, "replay.html"));
		const child = foley(["draft-pr", "run"], root);
		assert.equal(child.status, 0, child.stderr);
		assert.ok(
			child.stdout.includes("replay-draft.html"),
			"CLI output must name the draft-enabled replay",
		);
		const page = readFileSync(join(runDir, "replay-draft.html"), "utf8");
		assert.ok(
			page.includes("Fix: Archive shows the wrong status"),
			"the draft-enabled replay must show the draft",
		);
		assert.deepEqual(
			readFileSync(join(runDir, "replay.html")),
			original,
			"the digested original replay must be unchanged",
		);
	});
});

test("TC-DRAFT-7", { timeout: 60000 }, async () => {
	// F07: "How this was checked" states derive from the recorded results:
	// excluded nearby tests are named as excluded, and missing bug-build
	// evidence never becomes "the test failed".
	const draftPr = await product("src/draft-pr.mjs", "draftPr");
	const draftOf = async (runDir) => {
		await draftPr(runDir);
		return readFileSync(join(runDir, "upstream", "PULL_REQUEST.md"), "utf8");
	};
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, { open: true });
		const fix = readJson(join(runDir, "fix.json"));
		fix.rounds.at(-1).nearby = {
			files: [],
			failing_on_bug_build: ["logic.test.mjs"],
		};
		writeJson(join(runDir, "fix.json"), fix);
		sealRunFolder(runDir);
		const draft = await draftOf(runDir);
		assert.ok(
			/already failed on the bug build/.test(draft),
			"excluded nearby tests must be named as excluded",
		);
		assert.doesNotMatch(draft, /no nearby tests were found/i);
	});
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, { open: true });
		const proof = readJson(join(runDir, "proof.json"));
		delete proof.rerun_without_ember;
		writeJson(join(runDir, "proof.json"), proof);
		sealRunFolder(runDir);
		const draft = await draftOf(runDir);
		assert.doesNotMatch(draft, /failed on the bug build/i);
		assert.ok(draft.includes("was not recorded"), draft);
	});
});

test("TC-DRAFT-8", { timeout: 60000 }, async () => {
	// F08: the manifest title lookup is bound to the recorded issue URL:
	// the same issue number in another repository must not borrow the
	// Excalidraw title.
	const draftPr = await product("src/draft-pr.mjs", "draftPr");
	const draftOf = async (runDir) => {
		await draftPr(runDir);
		return readFileSync(join(runDir, "upstream", "PULL_REQUEST.md"), "utf8");
	};
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, { open: true });
		const run = readJson(join(runDir, "run.json"));
		run.issue = 10840;
		run.issue_url = "https://example.invalid/issues/10840";
		delete run.title;
		writeJson(join(runDir, "run.json"), run);
		sealRunFolder(runDir);
		const draft = await draftOf(runDir);
		assert.ok(draft.includes("Fix: Issue #10840"), draft.split("\n")[0]);
		assert.doesNotMatch(draft, /laser pointer/i);
	});
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, { open: true });
		const run = readJson(join(runDir, "run.json"));
		run.issue = 10840;
		run.issue_url = "https://github.com/excalidraw/excalidraw/issues/10840";
		delete run.title;
		writeJson(join(runDir, "run.json"), run);
		sealRunFolder(runDir);
		const draft = await draftOf(runDir);
		assert.ok(draft.includes("Fix: In view mode"), draft.split("\n")[0]);
	});
});

test("TC-DRAFT-9", { timeout: 240000 }, async () => {
	// F08 (kept title): a new run document keeps the issue title the census
	// gave it, and the draft takes the title from the run.
	await temporary((root) =>
		withApps(root, ({ bug }) => {
			const watchReply = modelReply(archive);
			const reproReply = modelReply({
				actions: archive.steps,
				done: true,
				verdict: "reproduced",
			});
			const proveReply = modelReply({
				code: proofCode,
				filename: "regression.test.mjs",
				assertion: "archive-status",
			});
			return withEmber(
				root,
				[watchReply, reproReply, proveReply, modelReply(rightFix)],
				async ({ env }) => {
					const cli = entry("bin/foley.mjs");
					const { target, revision } = pinFixture(root);
					const fixed = pinFixture(root, "app-fixed");
					const probe = join(root, "probe.json");
					writeJson(probe, {
						video: { accepted: false },
						audio: { accepted: false },
					});
					const mediaDir = join(root, "media-cache");
					mkdirSync(mediaDir, { recursive: true });
					const media = sha256(readFileSync(clip));
					copyFileSync(clip, join(mediaDir, `${media}.mp4`));
					const title = "Census keeps this title";
					const censusPath = join(root, "census.json");
					writeJson(censusPath, {
						schema: "foley.census/1",
						generated_on: "2026-11-24",
						repository: "synthetic/archive-demo",
						target_revision: revision,
						candidates: [
							{
								issue: 1,
								url: "https://example.invalid/issues/1",
								title,
								media: [{ media_type: "video/mp4", sha256: media }],
								status: "eligible_not_attempted",
							},
						],
					});
					const child = startChild(
						[
							"--import",
							entry("fixtures/stages/loopback-only.mjs"),
							cli,
							"backlog",
							censusPath,
							"--target",
							target,
							"--app-origin",
							bug.origin,
							"--runner",
							"node-test",
							"--fixture",
							"--fixed-target",
							fixed.target,
							"--media-dir",
							mediaDir,
							"--case-budget",
							"100000",
							"--probe",
							probe,
						],
						{ cwd: root, env },
					);
					try {
						const result = await child.done;
						assert.equal(result.code, 0, result.stderr);
						const runDir = join(root, "out", "runs", "1");
						const run = readJson(join(runDir, "run.json"));
						assert.equal(run.title, title);
						const draft = foley(["draft-pr", "out/runs/1"], root);
						assert.equal(draft.status, 0, draft.stderr);
						const page = readFileSync(
							join(runDir, "upstream", "PULL_REQUEST.md"),
							"utf8",
						);
						assert.ok(page.includes(`Fix: ${title}`), page.split("\n")[0]);
					} finally {
						await child.stop();
					}
				},
			);
		}),
	);
});

test("TC-DRAFT-10", { timeout: 60000 }, async () => {
	// The Regression test paragraph must describe the final assertion
	// that proves the fix, never a setup check alone. With two
	// assertions the draft lists both in order, marking the last as the
	// fix. Inline code is plain, without inner spaces.
	const draftPr = await product("src/draft-pr.mjs", "draftPr");
	const draftOf = async (runDir) => {
		await draftPr(runDir);
		return readFileSync(join(runDir, "upstream", "PULL_REQUEST.md"), "utf8");
	};
	await temporary(async (root) => {
		const runDir = join(root, "run");
		verifiedFolder(runDir, { open: true });
		const setup = 'expect(window.h.state.activeTool.type).toBe("diamond")';
		const final = 'expect(window.h.state.activeTool.type).toBe("hand")';
		writeFileSync(
			join(runDir, "regression.test.mjs"),
			`import { test } from "node:test";\ntest("repeated shortcut", () => {\n\t${setup};\n\t// repeated H keydown\n\t${final};\n});\n`,
		);
		sealRunFolder(runDir);
		const draft = await draftOf(runDir);
		assert.ok(draft.includes(final), "Draft must name the final assertion");
		assert.ok(
			draft.includes(setup),
			"Draft must list the setup assertion when there are at most three",
		);
		assert.ok(
			draft.indexOf(setup) < draft.indexOf(final),
			"Assertions must be in order",
		);
		assert.ok(
			draft.includes("shows the fix"),
			"Draft must mark the last assertion as the fix",
		);
		assert.ok(draft.includes("`regression.test.mjs`"), "Plain inline code");
		assert.ok(draft.includes("`logic.mjs`"), "Plain inline code");
		assert.ok(
			!draft.includes("` regression.test.mjs `"),
			"No inner spaces in inline code",
		);
		assert.ok(
			!draft.includes("` logic.mjs `"),
			"No inner spaces in inline code",
		);
		assert.ok(
			!draft.includes(`\` ${final} \``),
			"No inner spaces in inline code",
		);
	});
});
