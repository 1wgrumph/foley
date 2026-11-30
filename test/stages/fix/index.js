// Resource group: unique scratch directory, sandboxed local runner, ephemeral
// web, browser and model servers.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
	archive,
	archiveSearch,
	fixPatch,
	fixture,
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
			assert.equal(existsSync(join(runDir, "fix")), false);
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
