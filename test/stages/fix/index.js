// Resource group: unique scratch directory, sandboxed local runner, ephemeral
// web, browser and model servers.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
	archive,
	archiveSearch,
	fixPatch,
	fixture,
	localEnv,
	modelReply,
	pinFixture,
	product,
	proofCode,
	readJson,
	rightFix,
	swappedFix,
	syntheticKey,
	temporary,
	withEmber,
} from "../support.mjs";

const bugOutput =
	"not ok 1 - archive status\n  error: 'archive-status'\n  expected: 'Archived'\n  actual: 'Not archived'\n";

// One fix stage over pinned copies of the bug and fixed fixture apps, with the
// kept test, against scripted model replies.
async function fixScenario(replies, check, extra = {}) {
	const fix = await product("src/fix.mjs", "fix");
	await temporary((root) =>
		withEmber(root, replies, async ({ server, callEmber }) => {
			const runDir = join(root, "run");
			mkdirSync(runDir);
			const { target, revision } = pinFixture(root);
			const fixed = pinFixture(root, "app-fixed");
			const result = await fix(
				{
					steps: archive.steps,
					predicate: archive.predicate,
					anchors: [],
					test: proofCode,
					bugOutput,
				},
				{
					runDir,
					targetDir: target,
					targetRevision: revision,
					fixedTargetDir: fixed.target,
					fixedBuild: { exitCode: 0 },
					runner: "node-test",
					callEmber,
					caseId: "fix-test",
					caseBudget: 100000,
					timeoutMs: 15000,
					memoryMiB: 64,
					pageBuild: { pageDir: target },
					...extra,
				},
			);
			assert.deepEqual(
				readJson(join(runDir, "fix.json")).status,
				result.status,
			);
			// The target checkout is never written.
			assert.equal(
				readFileSync(join(target, "logic.mjs"), "utf8"),
				readFileSync(fixture("app", "logic.mjs"), "utf8"),
			);
			assert.equal(
				execFileSync("git", ["-C", target, "status", "--porcelain"], {
					encoding: "utf8",
				}),
				"",
			);
			assert.ok(!JSON.stringify(result).includes(syntheticKey));
			await check(result, { runDir, server, target });
		}),
	);
}

const sent = (server, index) =>
	server.requests[index].body.messages.map((m) => m.content).join("\n");

test("TC-FIX-1", { timeout: 240000 }, async () => {
	await fixScenario([modelReply(rightFix)], (result, { runDir, server }) => {
		assert.equal(result.status, "patch_verified");
		assert.equal(server.requests.length, 1);
		// The brief carries the kept test, its failure and code from source files.
		const brief = JSON.parse(server.requests[0].body.messages[1].content);
		assert.equal(brief.kept_test, proofCode);
		assert.match(brief.bug_build_output, /Not archived/);
		assert.ok(brief.code.some((c) => c.file === "logic.mjs"));
		assert.ok(brief.code.every((c) => !c.file.endsWith(".test.mjs")));
		const round = result.rounds.at(-1);
		assert.deepEqual(round.kept_test, [{ exitCode: 0 }, { exitCode: 0 }]);
		assert.deepEqual(round.nearby.files, ["logic.test.mjs"]);
		assert.equal(round.nearby.exitCode, 0);
		assert.equal(result.retake.status, "failure_gone");
		assert.equal(result.retake.predicate_value, "Archived");
		assert.ok(statSync(join(runDir, result.retake.video)).size > 0);
		assert.ok(result.retake.screenshots.length > 0);
		const diff = readFileSync(join(runDir, "fix", "patch.diff"), "utf8");
		assert.match(diff, /^-\treturn touched \? "Archived" : "Not archived";$/m);
		assert.match(diff, /^\+\treturn "Archived";$/m);
		const upstream = readFileSync(join(runDir, "fix", "upstream.diff"), "utf8");
		assert.match(upstream, /^\+\treturn "Archived";$/m);
		assert.deepEqual(result.fixed_build, { exitCode: 0 });
	});
});

test("TC-FIX-2", { timeout: 240000 }, async () => {
	// The kept test still fails with the patch; each rejection is fed back.
	const still = modelReply(
		fixPatch('return touched ? "Archived" : "Not archived!";'),
	);
	await fixScenario([still, still, still], (result, { runDir, server }) => {
		assert.equal(result.status, "patch_rejected");
		assert.equal(result.reason, "test_still_fails");
		assert.equal(result.rounds.length, 3);
		assert.equal(result.rounds[0].kept_test[0].exitCode, 1);
		assert.match(sent(server, 1), /test_still_fails/);
		assert.equal(existsSync(join(runDir, "fix")), false);
	});
});

test("TC-FIX-3", { timeout: 240000 }, async () => {
	// Refused before anything runs: a test file, a path out of the target, and
	// a search that occurs more than once. No rejected value is quoted back.
	const replies = [
		{ file: "logic.test.mjs", search: "archives", replace: "x" },
		{ file: "../outside.mjs", search: "a", replace: "b" },
		{ file: "logic.mjs", search: '"', replace: "'" },
	].map((edit) => modelReply({ summary: "Edit", edits: [edit] }));
	await fixScenario(replies, (result, { server }) => {
		assert.equal(result.status, "patch_rejected");
		assert.equal(result.reason, "invalid_patch");
		assert.deepEqual(
			result.rounds.map((r) => r.rule),
			["not_source_file", "path_outside_target", "search_not_unique"],
		);
		assert.ok(result.rounds.every((r) => r.kept_test === undefined));
		const feedback = server.requests[1].body.messages.at(-1).content;
		assert.match(feedback, /source file/);
	});
});

test("TC-FIX-3/check-patch", { timeout: 60000 }, async () => {
	const checkPatch = await product("src/fix.mjs", "checkPatch");
	await temporary((root) => {
		const { target } = pinFixture(root);
		const rule = (edits, summary = "Edit") =>
			checkPatch({ summary, edits }, target).rule;
		const edit = (file, search = archiveSearch) => ({
			file,
			search,
			replace: 'return "Archived";',
		});
		assert.equal(
			rule([edit("__snapshots__/logic.mjs.snap")]),
			"not_source_file",
		);
		assert.equal(rule([edit("package.json")]), "not_source_file");
		assert.equal(rule([edit("logic.test.mjs")]), "not_source_file");
		assert.equal(rule([edit("/etc/passwd")]), "path_outside_target");
		assert.equal(rule([edit("absent.mjs")]), "file_missing");
		assert.equal(rule([edit("logic.mjs", "nowhere")]), "search_not_unique");
		assert.equal(rule([edit("logic.mjs", "x".repeat(4001))]), "too_large");
		assert.equal(rule([edit("logic.mjs")], "two\nlines"), "too_large");
		assert.equal(rule(Array(4).fill(edit("logic.mjs"))), "malformed_patch");
		assert.equal(
			rule([{ ...edit("logic.mjs"), replace: `token: ${"a".repeat(30)}` }]),
			"credential_shape",
		);
		const ok = checkPatch(
			{ summary: "Edit", edits: [edit("logic.mjs")] },
			target,
		);
		assert.equal(ok.rule, undefined);
		assert.match(ok.files.get("logic.mjs"), /return "Archived";/);
	});
});

test("TC-FIX-4", { timeout: 240000 }, async () => {
	// Passes the kept test and the nearby test, but the page still passes
	// false and shows the failure: the retake rejects it.
	const pageStillFails = modelReply({
		summary: "Archive when no flag is given",
		edits: [
			{ file: "logic.mjs", search: "touched = false", replace: "touched" },
			{
				file: "logic.mjs",
				search: "return touched ?",
				replace: "return touched === undefined || touched ?",
			},
		],
	});
	await fixScenario(
		[pageStillFails, modelReply(swappedFix), pageStillFails],
		(result, { runDir, server }) => {
			assert.equal(result.status, "patch_rejected");
			assert.equal(result.reason, "retake_shows_failure");
			assert.deepEqual(
				result.rounds.map((r) => r.reason),
				["retake_shows_failure", "nearby_tests_failed", "retake_shows_failure"],
			);
			assert.equal(result.rounds[0].retake.predicate_value, "Not archived");
			assert.match(sent(server, 1), /retake_shows_failure/);
			// Rejected retakes are evidence: kept under fix/rejected/<patchRound>/.
			assert.equal(result.rounds[0].retake.video, "fix/rejected/1/retake.webm");
			assert.equal(
				result.rounds[0].retake.replay,
				"fix/rejected/1/replay.json",
			);
			assert.ok(result.rounds[0].retake.screenshots.length > 0);
			assert.ok(
				result.rounds[0].retake.screenshots.every((s) =>
					s.startsWith("fix/rejected/1/"),
				),
			);
			assert.equal(result.rounds[2].retake.video, "fix/rejected/3/retake.webm");
			assert.equal(
				result.rounds[2].retake.replay,
				"fix/rejected/3/replay.json",
			);
			assert.ok(result.rounds[2].retake.screenshots.length > 0);
			assert.ok(
				result.rounds[2].retake.screenshots.every((s) =>
					s.startsWith("fix/rejected/3/"),
				),
			);
			assert.equal(existsSync(join(runDir, "fix/retake")), false);
			const record = readJson(join(runDir, "fix.json"));
			for (const round of record.rounds) {
				if (!round.retake?.video) continue;
				for (const path of [
					round.retake.video,
					round.retake.replay,
					...round.retake.screenshots,
				])
					assert.ok(
						existsSync(join(runDir, path)),
						`recorded path ${path} is missing after the stage`,
					);
			}
		},
	);
});

test("TC-FIX-5", { timeout: 120000 }, async () => {
	// A case budget below the request's bound refuses before anything is sent.
	await fixScenario(
		[modelReply(rightFix)],
		(result, { server }) => {
			assert.equal(result.status, "patch_rejected");
			assert.equal(result.reason, "budget_refused");
			assert.equal(server.requests.length, 0);
		},
		{ caseBudget: 1 },
	);
});

test("TC-FIX-7/grep-read-tools", { timeout: 240000 }, async () => {
	// One grep and one read turn are answered from the target, then the patch.
	await fixScenario(
		[
			modelReply({ grep: "Archive" }),
			modelReply({ read: { file: "logic.mjs", line: 2 } }),
			modelReply(rightFix),
		],
		(result, { server }) => {
			assert.equal(result.status, "patch_verified");
			assert.equal(server.requests.length, 3);
			assert.deepEqual(
				result.rounds.map((r) => r.kind),
				["grep", "read", "patch"],
			);
			assert.equal(result.rounds[0].error, undefined);
			assert.equal(result.rounds[1].error, undefined);
			assert.match(sent(server, 1), /Archive/);
		},
	);
});

test("TC-FIX-7/tools-used", { timeout: 240000 }, async () => {
	// With a budget of 8, a fifth grep is still answered; tools_used only
	// after the 8 tool turns plus up to 2 reminders.
	await fixScenario(
		[
			modelReply({ grep: "Archive" }),
			modelReply({ grep: "archiveItem" }),
			modelReply({ grep: "touched" }),
			modelReply({ grep: "return" }),
			modelReply({ grep: "Archived" }),
			modelReply(rightFix),
		],
		(result) => {
			assert.equal(result.status, "patch_verified");
			assert.deepEqual(
				result.rounds.map((r) => r.kind),
				["grep", "grep", "grep", "grep", "grep", "patch"],
			);
			assert.ok(result.rounds.slice(0, 5).every((r) => r.error === undefined));
			assert.ok(!result.rounds.some((r) => r.rule === "tools_used"));
		},
	);
});

test("TC-FIX-10/tool-budget-answered", { timeout: 240000 }, async () => {
	// (a) a scripted model that asks for a 5th to 8th grep is answered,
	// not rejected.
	await fixScenario(
		[
			modelReply({ grep: "Archive" }),
			modelReply({ grep: "archiveItem" }),
			modelReply({ grep: "touched" }),
			modelReply({ grep: "return" }),
			modelReply({ grep: "Archived" }),
			modelReply({ grep: "logic" }),
			modelReply({ grep: "function" }),
			modelReply({ grep: "export" }),
			modelReply(rightFix),
		],
		(result, { server }) => {
			assert.equal(result.status, "patch_verified");
			assert.equal(server.requests.length, 9);
			assert.deepEqual(
				result.rounds.map((r) => r.kind),
				[
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"patch",
				],
			);
			assert.ok(
				!result.rounds.some(
					(r) => r.kind === "reminder" || r.rule === "tools_used",
				),
				"5th to 8th grep must be answered, not a reminder or patch rejection",
			);
			assert.match(sent(server, 5), /Archived/);
		},
	);
});

test("TC-FIX-10/tool-reminder", { timeout: 240000 }, async () => {
	// (b) a tool request after 8 turns gets a reminder (tools_used) and
	// the next valid patch is verified within 3 patch rounds.
	await fixScenario(
		[
			modelReply({ grep: "Archive" }),
			modelReply({ grep: "archiveItem" }),
			modelReply({ grep: "touched" }),
			modelReply({ grep: "return" }),
			modelReply({ grep: "Archived" }),
			modelReply({ grep: "logic" }),
			modelReply({ grep: "function" }),
			modelReply({ grep: "export" }),
			modelReply({ grep: "status" }),
			modelReply(rightFix),
		],
		(result, { server }) => {
			assert.equal(result.status, "patch_verified");
			assert.equal(server.requests.length, 10);
			assert.deepEqual(
				result.rounds.map((r) => r.kind),
				[
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"reminder",
					"patch",
				],
			);
			assert.equal(result.rounds[8].rule, "tools_used");
			assert.match(sent(server, 9), /no grep or read turns are left/);
			// Only one patch round was needed after the reminder.
			assert.equal(result.rounds.filter((r) => r.kind === "patch").length, 1);
		},
	);
});

test("TC-FIX-10/reminder-exhausted", { timeout: 240000 }, async () => {
	// (c) after 2 reminders, a further tool request counts as a patch
	// round, and the stage ends after 3 patch rounds (13 model turns max).
	await fixScenario(
		[
			modelReply({ grep: "Archive" }),
			modelReply({ grep: "archiveItem" }),
			modelReply({ grep: "touched" }),
			modelReply({ grep: "return" }),
			modelReply({ grep: "Archived" }),
			modelReply({ grep: "logic" }),
			modelReply({ grep: "function" }),
			modelReply({ grep: "export" }),
			modelReply({ grep: "status" }),
			modelReply({ grep: "role" }),
			modelReply({ grep: "button" }),
			modelReply({ grep: "id" }),
			modelReply({ grep: "Ready" }),
		],
		(result, { server }) => {
			assert.equal(result.status, "patch_rejected");
			assert.equal(result.reason, "invalid_patch");
			assert.equal(server.requests.length, 13);
			assert.deepEqual(
				result.rounds.map((r) => r.kind),
				[
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"grep",
					"reminder",
					"reminder",
					"patch",
					"patch",
					"patch",
				],
			);
			assert.equal(result.rounds[8].rule, "tools_used");
			assert.equal(result.rounds[9].rule, "tools_used");
			assert.equal(result.rounds[10].rule, "tools_used");
			assert.equal(result.rounds[10].reason, "invalid_patch");
			assert.equal(result.rounds[11].rule, "tools_used");
			assert.equal(result.rounds[12].rule, "tools_used");
		},
	);
});

test("TC-FIX-7/credential-grep", { timeout: 240000 }, async () => {
	// A credential-shaped grep pattern is refused without ever being echoed.
	const credential = ["ghp_", "A".repeat(24)].join("");
	await fixScenario(
		[modelReply({ grep: credential }), modelReply(rightFix)],
		(result, { runDir, server }) => {
			assert.equal(result.status, "patch_verified");
			assert.equal(result.rounds[0].kind, "grep");
			assert.match(String(result.rounds[0].error), /credential/);
			assert.doesNotMatch(sent(server, 1), new RegExp(credential));
			assert.ok(
				!readFileSync(join(runDir, "fix.json"), "utf8").includes(credential),
			);
		},
	);
});

test("TC-FIX-7/symlink-nearby", { timeout: 60000 }, async () => {
	// A symlinked test and a dash-prefixed test are skipped by nearbyTests and
	// would be refused by isolate.sh; a linked source file is never read as a
	// regular file.
	const nearbyTests = await product("src/fix.mjs", "nearbyTests");
	await temporary((root) => {
		const { target } = pinFixture(root);
		const secret = join(root, "secret.txt");
		writeFileSync(secret, "SECRET_HOST_CONTENT\n");
		const linkTest = join(target, "link.test.mjs");
		symlinkSync(secret, linkTest);
		const dashTest = join(target, "--dash.test.mjs");
		writeFileSync(dashTest, 'export const x = "Archive";\n');
		const hiddenTest = join(target, ".storybook", "a.test.mjs");
		mkdirSync(join(target, ".storybook"), { recursive: true });
		writeFileSync(hiddenTest, 'export const x = "Archive";\n');
		const git = (...args) =>
			execFileSync("git", ["-C", target, ...args], {
				encoding: "utf8",
				env: localEnv({
					GIT_CONFIG_NOSYSTEM: "1",
					GIT_CONFIG_GLOBAL: "/dev/null",
					GIT_AUTHOR_NAME: "Fixture",
					GIT_AUTHOR_EMAIL: "fixture@example.invalid",
					GIT_COMMITTER_NAME: "Fixture",
					GIT_COMMITTER_EMAIL: "fixture@example.invalid",
				}),
			}).trim();
		git(
			"add",
			"--",
			"link.test.mjs",
			"--dash.test.mjs",
			".storybook/a.test.mjs",
		);
		git("commit", "-qm", "Add symlinked and refused tests");
		assert.deepEqual(
			nearbyTests(target, ["logic.mjs"]).filter((f) => f !== "logic.test.mjs"),
			[],
			"nearbyTests must skip symlinked, dash-prefixed and hidden tests",
		);
	});
});

test("TC-FIX-7/symlink-grep", { timeout: 240000 }, async () => {
	// A tracked source symlink to a host file is never returned by grep.
	const fix = await product("src/fix.mjs", "fix");
	await temporary((root) =>
		withEmber(
			root,
			[modelReply({ grep: "SECRET_HOST_CONTENT" }), modelReply(rightFix)],
			async ({ server, callEmber }) => {
				const runDir = join(root, "run");
				mkdirSync(runDir);
				const { target } = pinFixture(root);
				const fixed = pinFixture(root, "app-fixed");
				const secret = join(root, "secret.txt");
				writeFileSync(secret, "const x = 'SECRET_HOST_CONTENT';\n");
				symlinkSync(secret, join(target, "link.mjs"));
				const git = (...args) =>
					execFileSync("git", ["-C", target, ...args], {
						encoding: "utf8",
						env: localEnv({
							GIT_CONFIG_NOSYSTEM: "1",
							GIT_CONFIG_GLOBAL: "/dev/null",
							GIT_AUTHOR_NAME: "Fixture",
							GIT_AUTHOR_EMAIL: "fixture@example.invalid",
							GIT_COMMITTER_NAME: "Fixture",
							GIT_COMMITTER_EMAIL: "fixture@example.invalid",
						}),
					}).trim();
				git("add", "link.mjs");
				git("commit", "-qm", "Add source symlink");
				const revision = git("rev-parse", "HEAD");
				const result = await fix(
					{
						steps: archive.steps,
						predicate: archive.predicate,
						anchors: [],
						test: proofCode,
						bugOutput,
					},
					{
						runDir,
						targetDir: target,
						targetRevision: revision,
						fixedTargetDir: fixed.target,
						fixedBuild: { exitCode: 0 },
						runner: "node-test",
						callEmber,
						caseId: "fix-test",
						caseBudget: 100000,
						timeoutMs: 15000,
						memoryMiB: 64,
						pageBuild: { pageDir: target },
					},
				);
				assert.equal(result.rounds[0].kind, "grep");
				const toolMessage = server.requests[1].body.messages.find(
					(message) =>
						typeof message.content === "string" &&
						message.content.includes("tool_result"),
				);
				const tool = JSON.parse(toolMessage.content);
				assert.ok(
					!tool.tool_result.hits.some((hit) => hit.file === "link.mjs"),
					"grep must not return the symlinked host file",
				);
			},
		),
	);
});

test("TC-FIX-7/no-retake", { timeout: 240000 }, async () => {
	// With no page, a passing patch is not patch_verified: it is rejected for
	// want of a retake.
	await fixScenario(
		[modelReply(rightFix), modelReply(rightFix), modelReply(rightFix)],
		(result) => {
			assert.equal(result.status, "patch_rejected");
			assert.equal(result.reason, "retake_unavailable");
			assert.equal(result.rounds.length, 3);
			assert.ok(result.rounds.every((r) => r.retake.status === "unavailable"));
		},
		{ pageBuild: null },
	);
});

test("TC-FIX-7/step-failed", { timeout: 240000 }, async () => {
	// The patch fixes the logic and pre-sets the page status but removes the
	// button, so the scripted step errors: the retake proves nothing.
	const preSet = modelReply({
		summary: "Fix logic but break the page",
		edits: [
			{
				file: "logic.mjs",
				search: archiveSearch,
				replace: 'return "Archived";',
			},
			{
				file: "index.html",
				search: '<p id="status" role="status">Ready</p>',
				replace: '<p id="status" role="status">Archived</p>',
			},
			{
				file: "index.html",
				search: '<button id="archive">Archive</button>',
				replace: '<span id="archive-none"></span>',
			},
		],
	});
	await fixScenario([preSet, modelReply(rightFix)], (result, { server }) => {
		assert.equal(result.status, "patch_verified");
		assert.equal(result.rounds[0].retake.status, "inconclusive");
		assert.equal(result.rounds[0].reason, "retake_inconclusive");
		assert.match(sent(server, 1), /retake_inconclusive/);
	});
});

test("TC-FIX-7/symlinked-root", { timeout: 60000 }, async () => {
	// checkPatch and nearbyTests accept a root reached through a symlink.
	const checkPatch = await product("src/fix.mjs", "checkPatch");
	const nearbyTests = await product("src/fix.mjs", "nearbyTests");
	await temporary((root) => {
		const { target } = pinFixture(root);
		const link = join(root, "target-link");
		symlinkSync(target, link);
		const patch = checkPatch(
			{
				summary: "Edit",
				edits: [
					{
						file: "logic.mjs",
						search: archiveSearch,
						replace: 'return "Archived";',
					},
				],
			},
			link,
		);
		assert.equal(patch.rule, undefined);
		assert.deepEqual(nearbyTests(link, ["logic.mjs"]), ["logic.test.mjs"]);
	});
});

test("TC-FIX-7/valid-fix", { timeout: 60000 }, async () => {
	// patch_verified without files and summary is not a valid run.
	const { validateRun } = await import("../../../src/run-schema.mjs");
	const base = {
		schema: "foley.run/1",
		issue: 1,
		issue_url: "https://example.invalid/issues/1",
		target_revision: "0000000000000000000000000000000000000001",
		fixture: true,
		state: "finished",
		recording: null,
		steps: structuredClone(archive.steps),
		predicate: structuredClone(archive.predicate),
		anchors: [],
		replay: { screenshots: [], events: [] },
		test: { path: "regression.test.mjs", verdict: "verified" },
		verdict: "proof_verified",
		cost_micro_usd: 0,
		error: null,
		model_calls: [],
		fix: {
			status: "patch_verified",
			rounds: 1,
			patch: "fix/patch.diff",
			retake: {
				status: "failure_gone",
				video: "fix/retake/retake.webm",
				replay: "fix/retake/replay.json",
				screenshots: [],
			},
		},
	};
	assert.equal(validateRun(base), false);
	const repaired = {
		...base,
		fix: { ...base.fix, summary: "Archive every item", files: ["logic.mjs"] },
	};
	assert.equal(validateRun(repaired), true);
});

test("TC-FIX-8/credential-brief", { timeout: 240000 }, async () => {
	// Credential-shaped text in the initial excerpts or diff context never
	// reaches the model, the fix record or the exported trace.
	const credential = ["ghp_", "A".repeat(24)].join("");
	const fix = await product("src/fix.mjs", "fix");
	await temporary((root) =>
		withEmber(
			root,
			[modelReply(rightFix), modelReply(rightFix), modelReply(rightFix)],
			async ({ server, callEmber }) => {
				const runDir = join(root, "run");
				mkdirSync(runDir);
				const { target } = pinFixture(root);
				// Credential line next to the edit, so it lands in the excerpt
				// and in the unified diff's context.
				const logic = readFileSync(join(target, "logic.mjs"), "utf8");
				writeFileSync(
					join(target, "logic.mjs"),
					logic.replace(archiveSearch, `${archiveSearch}\n\t// ${credential}`),
				);
				const git = (...args) =>
					execFileSync("git", ["-C", target, ...args], {
						encoding: "utf8",
						env: localEnv({
							GIT_CONFIG_NOSYSTEM: "1",
							GIT_CONFIG_GLOBAL: "/dev/null",
							GIT_AUTHOR_NAME: "Fixture",
							GIT_AUTHOR_EMAIL: "fixture@example.invalid",
							GIT_COMMITTER_NAME: "Fixture",
							GIT_COMMITTER_EMAIL: "fixture@example.invalid",
						}),
					}).trim();
				git("add", "logic.mjs");
				git("commit", "-qm", "Add credential-shaped debug line");
				const current = git("rev-parse", "HEAD");
				const fixed = pinFixture(root, "app-fixed");
				await fix(
					{
						steps: archive.steps,
						predicate: archive.predicate,
						anchors: [],
						test: proofCode,
						bugOutput,
					},
					{
						runDir,
						targetDir: target,
						targetRevision: current,
						fixedTargetDir: fixed.target,
						fixedBuild: { exitCode: 0 },
						runner: "node-test",
						callEmber,
						caseId: "fix-test",
						caseBudget: 100000,
						timeoutMs: 15000,
						memoryMiB: 64,
						pageBuild: { pageDir: target },
					},
				);
				const sent = server.requests.map((r) =>
					r.body.messages.map((m) => m.content).join("\n"),
				);
				assert.ok(
					sent.every((text) => !text.includes(credential)),
					"Credential-shaped excerpt reached a model request",
				);
				assert.ok(
					!readFileSync(join(runDir, "fix.json"), "utf8").includes(credential),
					"Credential-shaped text reached fix.json",
				);
				for (const name of ["fix/patch.diff", "fix/upstream.diff"])
					if (existsSync(join(runDir, name)))
						assert.ok(
							!readFileSync(join(runDir, name), "utf8").includes(credential),
							`Credential-shaped text reached ${name}`,
						);
			},
		),
	);
});

test("TC-FIX-8/retake-sandbox", { timeout: 240000 }, async () => {
	// With the Chromium sandbox unavailable, the retake is refused as
	// retake_unconfined instead of running patched code unsandboxed.
	process.env.FOLEY_DISABLE_CHROMIUM_SANDBOX = "1";
	try {
		await fixScenario(
			[modelReply(rightFix), modelReply(rightFix), modelReply(rightFix)],
			(result) => {
				assert.equal(result.status, "patch_rejected");
				assert.equal(result.reason, "retake_unconfined");
				assert.equal(result.rounds.at(-1).retake.status, "unconfined");
			},
		);
	} finally {
		delete process.env.FOLEY_DISABLE_CHROMIUM_SANDBOX;
	}
});

test("TC-FIX-8/root-vite", { timeout: 60000 }, async () => {
	// A root-level Vite app gets a retake build, not retake_unavailable.
	const { pageBuildOf } = await import("../../../src/run.mjs");
	await temporary((root) => {
		const target = join(root, "root-vite");
		mkdirSync(join(target, "node_modules", "vite"), { recursive: true });
		mkdirSync(join(target, "src"), { recursive: true });
		writeFileSync(join(target, "index.html"), "<!doctype html><html></html>\n");
		writeFileSync(join(target, "src", "app.js"), "export const x = 1;\n");
		const build = pageBuildOf({ target });
		assert.equal(build?.appDir, ".");
		assert.equal(build?.pageDir, target);
		// A nested Vite app still names its folder; a static app stays static.
		const nested = join(root, "nested-vite");
		mkdirSync(join(nested, "node_modules", "vite"), { recursive: true });
		mkdirSync(join(nested, "excalidraw-app"), { recursive: true });
		writeFileSync(
			join(nested, "excalidraw-app", "index.html"),
			"<!doctype html><html></html>\n",
		);
		assert.equal(pageBuildOf({ target: nested })?.appDir, "excalidraw-app");
		const staticApp = join(root, "static-app");
		mkdirSync(staticApp, { recursive: true });
		writeFileSync(
			join(staticApp, "index.html"),
			"<!doctype html><html></html>\n",
		);
		const staticBuild = pageBuildOf({ target: staticApp });
		assert.equal(staticBuild?.pageDir, staticApp);
		assert.equal(staticBuild?.appDir, undefined);
	});
});

test("TC-FIX-8/unavailable-value", { timeout: 240000 }, async () => {
	// An expected string of "unavailable" is not confused with a missing
	// observation: a missing observation is inconclusive, not failure_gone.
	const fix = await product("src/fix.mjs", "fix");
	const predicate = {
		kind: "visible_text",
		selector: "#missing",
		expected: "unavailable",
		observed: "Ready",
	};
	await temporary((root) =>
		withEmber(root, [modelReply(rightFix)], async ({ callEmber }) => {
			const runDir = join(root, "run");
			mkdirSync(runDir);
			const { target, revision } = pinFixture(root);
			const fixed = pinFixture(root, "app-fixed");
			const result = await fix(
				{
					steps: archive.steps,
					predicate,
					anchors: [],
					test: proofCode,
					bugOutput,
				},
				{
					runDir,
					targetDir: target,
					targetRevision: revision,
					fixedTargetDir: fixed.target,
					fixedBuild: { exitCode: 0 },
					runner: "node-test",
					callEmber,
					caseId: "fix-test",
					caseBudget: 100000,
					timeoutMs: 15000,
					memoryMiB: 64,
					pageBuild: { pageDir: target },
				},
			);
			assert.equal(result.status, "patch_rejected");
			assert.equal(result.rounds.at(-1).retake.status, "inconclusive");
			assert.equal(result.rounds.at(-1).retake.predicate_available, false);
		}),
	);
});

test("TC-FIX-8/null-preserved", { timeout: 240000 }, async () => {
	// A legitimate null canvas value is stored exactly, not as "unavailable".
	const fix = await product("src/fix.mjs", "fix");
	const predicate = {
		kind: "canvas_state",
		source: "appState",
		path: ["x"],
		expected: null,
		observed: 0,
	};
	await temporary((root) =>
		withEmber(root, [modelReply(rightFix)], async ({ callEmber }) => {
			const runDir = join(root, "run");
			mkdirSync(runDir);
			const { target } = pinFixture(root);
			const page = readFileSync(join(target, "index.html"), "utf8");
			writeFileSync(
				join(target, "index.html"),
				page.replace(
					"</body>",
					"<script>window.h = { state: { x: null } };</script></body>",
				),
			);
			const git = (...args) =>
				execFileSync("git", ["-C", target, ...args], {
					encoding: "utf8",
					env: localEnv({
						GIT_CONFIG_NOSYSTEM: "1",
						GIT_CONFIG_GLOBAL: "/dev/null",
						GIT_AUTHOR_NAME: "Fixture",
						GIT_AUTHOR_EMAIL: "fixture@example.invalid",
						GIT_COMMITTER_NAME: "Fixture",
						GIT_COMMITTER_EMAIL: "fixture@example.invalid",
					}),
				}).trim();
			git("add", "index.html");
			git("commit", "-qm", "Add canvas hook");
			const current = git("rev-parse", "HEAD");
			const fixed = pinFixture(root, "app-fixed");
			const result = await fix(
				{
					steps: archive.steps,
					predicate,
					anchors: [],
					test: proofCode,
					bugOutput,
				},
				{
					runDir,
					targetDir: target,
					targetRevision: current,
					fixedTargetDir: fixed.target,
					fixedBuild: { exitCode: 0 },
					runner: "node-test",
					callEmber,
					caseId: "fix-test",
					caseBudget: 100000,
					timeoutMs: 15000,
					memoryMiB: 64,
					pageBuild: { pageDir: target },
				},
			);
			assert.equal(result.status, "patch_verified");
			assert.equal(result.retake.status, "failure_gone");
			assert.equal(result.retake.predicate_available, true);
			assert.equal(result.retake.predicate_value, null);
			const record = readJson(join(runDir, "fix.json"));
			assert.equal(record.rounds.at(-1).retake.predicate_value, null);
			assert.equal(record.rounds.at(-1).retake.predicate_available, true);
		}),
	);
});

test("TC-FIX-8/web-asset-boundary", { timeout: 60000 }, async () => {
	// The static retake page is built from tracked public assets only.
	const { patchedPage } = await import("../../../src/fix.mjs");
	await temporary(async (root) => {
		const { target } = pinFixture(root);
		writeFileSync(join(target, "private.txt"), "SECRET_LOCAL_CONTENT\n");
		writeFileSync(join(target, "notes.md"), "# private notes\n");
		const git = (...args) =>
			execFileSync("git", ["-C", target, ...args], {
				encoding: "utf8",
				env: localEnv({
					GIT_CONFIG_NOSYSTEM: "1",
					GIT_CONFIG_GLOBAL: "/dev/null",
					GIT_AUTHOR_NAME: "Fixture",
					GIT_AUTHOR_EMAIL: "fixture@example.invalid",
					GIT_COMMITTER_NAME: "Fixture",
					GIT_COMMITTER_EMAIL: "fixture@example.invalid",
				}),
			}).trim();
		git("add", "notes.md");
		git("commit", "-qm", "Add tracked notes");
		const tracked = new Set(git("ls-files").split("\n").filter(Boolean));
		const files = new Map([
			[
				"logic.mjs",
				readFileSync(join(target, "logic.mjs"), "utf8").replace(
					archiveSearch,
					'return "Archived";',
				),
			],
		]);
		const dir = join(root, "built");
		mkdirSync(dir);
		const { page } = await patchedPage(
			{
				targetDir: target,
				pageBuild: { pageDir: target },
				tracked,
			},
			files,
			dir,
		);
		assert.ok(page, "static page was not built");
		assert.ok(existsSync(join(page, "index.html")));
		assert.ok(existsSync(join(page, "logic.mjs")));
		assert.ok(
			!existsSync(join(page, "private.txt")),
			"untracked private file was copied into the retake page",
		);
		assert.ok(
			!existsSync(join(page, "notes.md")),
			"tracked non-asset file was copied into the retake page",
		);
		assert.ok(
			!existsSync(join(page, "logic.test.mjs")),
			"test file was copied into the retake page",
		);
	});
});

test("TC-FIX-8/retake-failure-typed", { timeout: 240000 }, async () => {
	// A browser failure in the retake is a typed patch rejection, not a
	// thrown stage error: the proof is kept and the report can be written.
	process.env.FOLEY_FORCE_BROWSER_FAIL = "1";
	try {
		await fixScenario([modelReply(rightFix)], (result, { runDir }) => {
			assert.equal(result.status, "patch_rejected");
			assert.match(String(result.rounds.at(-1).retake.status), /failed/);
			assert.ok(existsSync(join(runDir, "fix.json")));
			assert.equal(readJson(join(runDir, "fix.json")).status, "patch_rejected");
		});
	} finally {
		delete process.env.FOLEY_FORCE_BROWSER_FAIL;
	}
});

test("TC-FIX-8/origin-blocked", { timeout: 240000 }, async () => {
	// A patched page that loads a cross-origin asset is still verified when
	// every scripted step succeeds and the expected value shows. The origin
	// lock records the refused request as a blocked event without an action;
	// only a blocked step action counts as a failed step. The refusal is
	// incidental only when the original reproduction recorded the same
	// refusal (reason and detail).
	const crossOrigin = modelReply({
		summary: "Fix archive and load a CDN font",
		edits: [
			{
				file: "logic.mjs",
				search: archiveSearch,
				replace: 'return "Archived";',
			},
			{
				file: "index.html",
				search: "<title>Archive demo</title>",
				replace:
					'<title>Archive demo</title><link rel="stylesheet" href="https://fonts.example.com/roboto.css">',
			},
		],
	});
	await fixScenario(
		[crossOrigin],
		(result, { runDir }) => {
			assert.equal(result.status, "patch_verified");
			assert.equal(result.retake.status, "failure_gone");
			assert.equal(result.retake.predicate_value, "Archived");
			assert.equal(result.retake.predicate_available, true);
			const replay = readJson(join(runDir, "fix/retake/replay.json"));
			assert.ok(
				replay.events.some(
					(event) =>
						event.type === "blocked" &&
						event.reason === "origin" &&
						event.detail === "https://fonts.example.com" &&
						event.action === undefined,
				),
				"expected an origin-lock blocked event for the CDN origin",
			);
			assert.ok(
				!replay.events.some(
					(event) =>
						event.type === "action_error" || event.type === "dropped_action",
				),
				"no step error or dropped action should be recorded",
			);
			assert.ok(
				!replay.events.some(
					(event) => event.type === "blocked" && event.action !== undefined,
				),
				"no blocked step action should be recorded",
			);
		},
		{
			baselineEvents: [
				{
					type: "blocked",
					reason: "origin",
					detail: "https://fonts.example.com",
					t_s: 0,
				},
			],
		},
	);
});

test("TC-FIX-9/origin-unseen-blocked", { timeout: 240000 }, async () => {
	// A patched page that requests an origin the original reproduction did
	// not request is not incidental, even when every step succeeds and the
	// predicate reads the expected value: the refusal could be what makes
	// the page show it (for example an element_count expecting zero). The
	// retake is inconclusive, not failure_gone.
	const crossOrigin = modelReply({
		summary: "Fix archive and load a CDN font",
		edits: [
			{
				file: "logic.mjs",
				search: archiveSearch,
				replace: 'return "Archived";',
			},
			{
				file: "index.html",
				search: "<title>Archive demo</title>",
				replace:
					'<title>Archive demo</title><link rel="stylesheet" href="https://fonts.example.com/roboto.css">',
			},
		],
	});
	await fixScenario(
		[crossOrigin, crossOrigin, crossOrigin],
		(result) => {
			assert.equal(result.status, "patch_rejected");
			assert.equal(result.reason, "retake_inconclusive");
			assert.ok(
				result.rounds.every((r) => r.retake.status === "inconclusive"),
				"every round with the unseen refusal must be inconclusive",
			);
			assert.equal(result.rounds.at(-1).retake.predicate_available, true);
			assert.equal(
				result.rounds.at(-1).retake.predicate_value,
				"Archived",
				"the expected value still shows; only the new refusal is inconclusive",
			);
		},
		{
			baselineEvents: [
				{
					type: "blocked",
					reason: "origin",
					detail: "https://cdn.example.net",
					t_s: 0,
				},
			],
		},
	);
});

test("TC-FIX-11/rejected-alone", { timeout: 240000 }, async () => {
	// The first patch passes the kept test and nearby tests but the retake
	// still shows the failure; later replies give no valid patch. The stage
	// ends patch_rejected with the rejected retake kept under fix/rejected/1/.
	const pageStillFails = modelReply({
		summary: "Archive when no flag is given",
		edits: [
			{ file: "logic.mjs", search: "touched = false", replace: "touched" },
			{
				file: "logic.mjs",
				search: "return touched ?",
				replace: "return touched === undefined || touched ?",
			},
		],
	});
	const invalid = modelReply({
		summary: "Edit a test file",
		edits: [{ file: "logic.test.mjs", search: "archives", replace: "x" }],
	});
	await fixScenario(
		[pageStillFails, invalid, invalid],
		(result, { runDir }) => {
			assert.equal(result.status, "patch_rejected");
			assert.equal(result.rounds[0].reason, "retake_shows_failure");
			assert.equal(result.rounds[0].retake.status, "shows_failure");
			assert.equal(result.rounds[0].retake.predicate_value, "Not archived");
			assert.equal(result.rounds[0].retake.video, "fix/rejected/1/retake.webm");
			assert.equal(
				result.rounds[0].retake.replay,
				"fix/rejected/1/replay.json",
			);
			assert.ok(result.rounds[0].retake.screenshots.length > 0);
			assert.ok(
				result.rounds[0].retake.screenshots.every((s) =>
					s.startsWith("fix/rejected/1/"),
				),
			);
			for (const path of [
				result.rounds[0].retake.video,
				result.rounds[0].retake.replay,
				...result.rounds[0].retake.screenshots,
			]) {
				assert.ok(
					existsSync(join(runDir, path)),
					`rejected path ${path} is missing`,
				);
				assert.ok(statSync(join(runDir, path)).size > 0);
			}
			const record = readJson(join(runDir, "fix.json"));
			for (const round of record.rounds) {
				if (!round.retake?.video) continue;
				for (const path of [
					round.retake.video,
					round.retake.replay,
					...round.retake.screenshots,
				])
					assert.ok(
						existsSync(join(runDir, path)),
						`every recorded path must exist: ${path}`,
					);
			}
		},
	);
});

test("TC-FIX-11/rejected-then-accepted", { timeout: 240000 }, async () => {
	// The first patch is rejected by the retake and the second is accepted:
	// both retakes survive, each at its own path.
	const pageStillFails = modelReply({
		summary: "Archive when no flag is given",
		edits: [
			{ file: "logic.mjs", search: "touched = false", replace: "touched" },
			{
				file: "logic.mjs",
				search: "return touched ?",
				replace: "return touched === undefined || touched ?",
			},
		],
	});
	await fixScenario(
		[pageStillFails, modelReply(rightFix)],
		(result, { runDir }) => {
			assert.equal(result.status, "patch_verified");
			assert.equal(result.rounds.length, 2);
			assert.equal(result.rounds[0].reason, "retake_shows_failure");
			assert.equal(result.rounds[0].retake.video, "fix/rejected/1/retake.webm");
			assert.equal(
				result.rounds[0].retake.replay,
				"fix/rejected/1/replay.json",
			);
			assert.equal(result.rounds[1].reason, "accepted");
			assert.equal(result.rounds[1].retake.video, "fix/retake/retake.webm");
			assert.equal(result.rounds[1].retake.replay, "fix/retake/replay.json");
			assert.notEqual(
				result.rounds[0].retake.video,
				result.rounds[1].retake.video,
			);
			for (const round of result.rounds)
				for (const path of [
					round.retake.video,
					round.retake.replay,
					...round.retake.screenshots,
				])
					assert.ok(
						existsSync(join(runDir, path)),
						`round path ${path} is missing`,
					);
		},
	);
});

test("TC-FIX-11/credential-after-accepted", { timeout: 240000 }, async () => {
	// An accepted retake whose patch diff carries a credential shape is not
	// kept. The accepted retake must not leave dangling paths in fix.json.
	const fix = await product("src/fix.mjs", "fix");
	await temporary((root) =>
		withEmber(root, [modelReply(rightFix)], async ({ callEmber }) => {
			const runDir = join(root, "run");
			mkdirSync(runDir);
			const { target, revision } = pinFixture(root);
			const credential = ["ghp_", "A".repeat(24)].join("");
			const logic = readFileSync(join(target, "logic.mjs"), "utf8");
			writeFileSync(
				join(target, "logic.mjs"),
				logic.replace(archiveSearch, `${archiveSearch}\n\t// ${credential}`),
			);
			const git = (...args) =>
				execFileSync("git", ["-C", target, ...args], {
					encoding: "utf8",
					env: localEnv({
						GIT_CONFIG_NOSYSTEM: "1",
						GIT_CONFIG_GLOBAL: "/dev/null",
						GIT_AUTHOR_NAME: "Fixture",
						GIT_AUTHOR_EMAIL: "fixture@example.invalid",
						GIT_COMMITTER_NAME: "Fixture",
						GIT_COMMITTER_EMAIL: "fixture@example.invalid",
					}),
				}).trim();
			git("add", "logic.mjs");
			git("commit", "-qm", "Add credential-shaped debug line");
			const current = git("rev-parse", "HEAD");
			const fixed = pinFixture(root, "app-fixed");
			const result = await fix(
				{
					steps: archive.steps,
					predicate: archive.predicate,
					anchors: [],
					test: proofCode,
					bugOutput,
				},
				{
					runDir,
					targetDir: target,
					targetRevision: current,
					fixedTargetDir: fixed.target,
					fixedBuild: { exitCode: 0 },
					runner: "node-test",
					callEmber,
					caseId: "fix-test",
					caseBudget: 100000,
					timeoutMs: 15000,
					memoryMiB: 64,
					pageBuild: { pageDir: target },
				},
			);
			assert.equal(result.status, "patch_rejected");
			assert.equal(result.reason, "credential_shape");
			const record = readJson(join(runDir, "fix.json"));
			for (const round of record.rounds) {
				if (!round.retake?.video) continue;
				for (const path of [
					round.retake.video,
					round.retake.replay,
					...round.retake.screenshots,
				])
					assert.ok(
						existsSync(join(runDir, path)),
						`every recorded path must exist after credential_shape: ${path}`,
					);
			}
		}),
	);
});

test("TC-FIX-11/report-split", { timeout: 60000 }, async () => {
	// Inconclusive retakes must not be counted as still showing the failure.
	const report = await product("src/report.mjs", "report");
	await temporary(async (runDir) => {
		const { writeJson, anchor } = await import("../support.mjs");
		const run = {
			schema: "foley.run/1",
			issue: 1,
			steps: archive.steps,
			predicate: archive.predicate,
			anchors: [anchor],
			test: { path: "regression.test.mjs", verdict: "verified" },
			verdict: "proof_verified",
			cost_micro_usd: 152,
			fix: {
				status: "patch_rejected",
				reason: "retake_inconclusive",
				rounds: 2,
			},
		};
		writeJson(join(runDir, "fix.json"), {
			schema: "foley.fix/1",
			status: "patch_rejected",
			rounds: [
				{
					kind: "patch",
					reason: "retake_shows_failure",
					retake: {
						status: "shows_failure",
						predicate_value: "Not archived",
					},
				},
				{
					kind: "patch",
					reason: "retake_inconclusive",
					retake: {
						status: "inconclusive",
						predicate_value: "Archived",
					},
				},
			],
		});
		await report(run, { runDir });
		const draft = readFileSync(join(runDir, "comment.md"), "utf8");
		assert.ok(
			draft.includes("still showed the failure"),
			"shows_failure must be reported as still showed the failure",
		);
		assert.ok(
			draft.includes("could not confirm the fix"),
			"inconclusive must be reported as could not confirm the fix",
		);
		assert.match(draft, /1 patch.*still showed/, "shows count must be 1");
		assert.match(
			draft,
			/1 patch.*could not confirm/,
			"inconclusive count must be 1",
		);
		assert.ok(
			!draft.match(/2 patches.*still showed/),
			"inconclusive must not be counted as still showed",
		);
	});
});
