// Ember-generated notes (wave 16): the `foley notes` command, `--notes` on
// runs, and run-document provenance. All entry points are the CLI
// (`bin/foley.mjs`); recorded replies come from the fake server.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	copyFileSync,
	cpSync,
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
import {
	archive,
	clip,
	entry,
	fixture,
	localEnv,
	modelReply,
	pinFixture,
	product,
	proofCode,
	readJson,
	rightFix,
	runCommand,
	startChild,
	temporary,
	withApps,
	withEmber,
	writeJson,
} from "../support.mjs";

const VALID_APP =
	"Tools: H hand, V selection, R rectangle, K laser pointer. Hints: click to start a line, drag for a single line, Escape finishes the line.";
const VALID_TEST =
	'Render with render(React.createElement(Excalidraw, { handleKeyboardGlobally: true })). Import from "./logic.mjs" and drive via Keyboard and Pointer from test helpers; dialogs render in portals, so query document.';
const notesReply = () =>
	modelReply({ app_notes: VALID_APP, test_notes: VALID_TEST });

const SMOKE_FILENAME = "regression.test.mjs";
// F01: the passing fixture follows the notes procedure from VALID_APP and
// VALID_TEST: render, one Keyboard input (H from app_notes) and one
// observable change (selection to hand, plus the target logic result).
const SMOKE_PASS = [
	'import assert from "node:assert/strict";',
	'import { test } from "node:test";',
	'import { archiveItem } from "./logic.mjs";',
	"function render() {",
	'  return { state: { tool: "selection" }, container: { textContent: "" } };',
	"}",
	"const Keyboard = {",
	"  keyPress(view, key) {",
	'    if (key === "H") view.state.tool = "hand";',
	'    if (key === "V") view.state.tool = "selection";',
	'    if (key === "R") view.state.tool = "rectangle";',
	"  },",
	"};",
	'test("smoke", () => {',
	"  const view = render();",
	'  assert.equal(view.state.tool, "selection");',
	'  Keyboard.keyPress(view, "H");',
	'  assert.equal(view.state.tool, "hand");',
	'  assert.equal(archiveItem(true), "Archived");',
	"});",
].join("\n");
const SMOKE_FAIL = [
	'import assert from "node:assert/strict";',
	'import { test } from "node:test";',
	'import { archiveItem } from "./logic.mjs";',
	"function render() {",
	'  return { state: { tool: "selection" }, container: { textContent: "" } };',
	"}",
	"const Keyboard = {",
	"  keyPress(view, key) {",
	'    if (key === "H") view.state.tool = "hand";',
	'    if (key === "V") view.state.tool = "selection";',
	'    if (key === "R") view.state.tool = "rectangle";',
	"  },",
	"};",
	'test("smoke", () => {',
	"  const view = render();",
	'  assert.equal(view.state.tool, "selection");',
	'  Keyboard.keyPress(view, "H");',
	'  assert.equal(view.state.tool, "hand");',
	'  assert.equal(archiveItem(true), "Not archived");',
	"});",
].join("\n");
// A candidate that would pass if run (the banned text is a comment) so a
// `failed` outcome can only be the refusal before execution (F08).
const SMOKE_REFUSED = `${SMOKE_PASS}\n// example of a banned helper call setState( {}\n`;
// F01: no test at all (exit 0, no `ok` line) and skip-only tests.
const SMOKE_EMPTY = 'console.log("smoke entry");\n';
const SMOKE_SKIPPED = [
	'import { test } from "node:test";',
	'test.skip("smoke", () => {});',
].join("\n");
// F02: fails with a credential shape in the assertion message, built at
// runtime so the candidate itself carries no credential shape.
const SMOKE_FAIL_CREDENTIAL = [
	'import assert from "node:assert/strict";',
	'import { test } from "node:test";',
	'import { archiveItem } from "./logic.mjs";',
	'test("smoke", () => {',
	'  assert.equal(archiveItem(true), "Not archived", "diagnostic " + ["gh", "p_"].join("") + "A".repeat(24));',
	"});",
].join("\n");
// TryImport-style dynamic fallback: would pass if run (hides a missing
// module behind a caught import fallback), so a `passed` outcome can only
// mean the dynamic import was executed.
const SMOKE_DYNAMIC = [
	'import assert from "node:assert/strict";',
	'import { test } from "node:test";',
	"async function tryImport(candidates) {",
	"  for (const candidate of candidates) {",
	"    try { return await import(candidate); } catch {}",
	"  }",
	'  throw new Error("not found");',
	"}",
	'test("smoke", async () => {',
	'  const mod = await tryImport(["./logic.mjs"]);',
	"  function render() {",
	'    return { state: { tool: "selection" }, container: { textContent: "" } };',
	"  }",
	"  const Keyboard = {",
	"    keyPress(view, key) {",
	'      if (key === "H") view.state.tool = "hand";',
	'      if (key === "V") view.state.tool = "selection";',
	'      if (key === "R") view.state.tool = "rectangle";',
	"    },",
	"  };",
	"  const view = render();",
	'  assert.equal(view.state.tool, "selection");',
	'  Keyboard.keyPress(view, "H");',
	'  assert.equal(view.state.tool, "hand");',
	'  assert.equal(mod.archiveItem(true), "Archived");',
	"});",
].join("\n");
// Static imports include a path not named in test_notes. Would fail with
// an import error if run, so `failed` alone is not the refusal proof; the
// feedback must name the missing path.
const SMOKE_MISSING_PATH = [
	'import assert from "node:assert/strict";',
	'import { test } from "node:test";',
	'import { archiveItem } from "./logic.mjs";',
	'import { extra } from "./missing-not-in-notes.mjs";',
	"function render() {",
	'  return { state: { tool: "selection" }, container: { textContent: "" } };',
	"}",
	"const Keyboard = {",
	"  keyPress(view, key) {",
	'    if (key === "H") view.state.tool = "hand";',
	'    if (key === "V") view.state.tool = "selection";',
	'    if (key === "R") view.state.tool = "rectangle";',
	"  },",
	"};",
	'test("smoke", () => {',
	"  const view = render();",
	'  assert.equal(view.state.tool, "selection");',
	'  Keyboard.keyPress(view, "H");',
	'  assert.equal(view.state.tool, "hand");',
	'  assert.equal(archiveItem(true), "Archived");',
	"  void extra;",
	"});",
].join("\n");
const smokeReply = (code) =>
	modelReply({ code, filename: SMOKE_FILENAME, assertion: "smoke" });
const REVISED_APP =
	"Tools: H hand, V selection, Escape finishes the line, Enter confirms. Hints: drag for a single line, click to start.";
const REVISED_TEST =
	'Render with render and import from "./logic.mjs" and drive via Keyboard keyPress. Query document for dialogs; dialogs render in portals. Send H for hand via Keyboard.';
const smokeReplyWithNotes = (code, appNotes, testNotes) =>
	modelReply({
		app_notes: appNotes,
		test_notes: testNotes,
		code,
		filename: SMOKE_FILENAME,
		assertion: "smoke",
	});
// F07: a pinned target whose path contains a comma, which the sandbox
// layering rejects. pinFixture cannot copy to such a path, so pin here.
function pinCommaFixture(root) {
	const target = join(root, "app,with,comma");
	cpSync(fixture("app"), target, { recursive: true });
	const env = localEnv({
		GIT_CONFIG_NOSYSTEM: "1",
		GIT_CONFIG_GLOBAL: "/dev/null",
		GIT_AUTHOR_NAME: "Fixture",
		GIT_AUTHOR_EMAIL: "fixture@example.invalid",
		GIT_COMMITTER_NAME: "Fixture",
		GIT_COMMITTER_EMAIL: "fixture@example.invalid",
	});
	const git = (...args) =>
		runCommand("git", ["-C", target, ...args], { env }).trim();
	git("init", "-q");
	git("add", ".");
	git("commit", "-qm", "Pin synthetic fixture");
	return { target, revision: git("rev-parse", "HEAD") };
}

// Split literals avoid a key-shaped literal in committed source.
const credential = ["ghp_", "A".repeat(24)].join("");
const homePath = ["/", "Users/", "someuser", "/file.txt"].join("");

function notesChild(root, env, extra) {
	const cli = entry("bin/foley.mjs");
	// Self-check runs only when a runner is given; generation-only tests
	// disable the sandbox so they stay on the notes loop alone. The
	// self-check tests in TC-NOTES-19..23 pass --runner and therefore run
	// the prove sandbox. On hosts without unshare the sandbox is
	// unavailable and self_check is unavailable, which is also handled.
	const childEnv = extra.includes("--runner")
		? env
		: { ...env, FOLEY_DISABLE_ISOLATION: "1" };
	return startChild(
		[
			"--import",
			fixture("stages", "loopback-only.mjs"),
			cli,
			"notes",
			...extra,
		],
		{ cwd: root, env: childEnv },
	);
}

test("TC-NOTES-1", { timeout: 120000 }, async () => {
	// Success through the bounded grep/read loop: one grep turn, then notes.
	await temporary((root) =>
		withEmber(
			root,
			[modelReply({ grep: "Archive" }), notesReply()],
			async ({ server, env }) => {
				const { target, revision } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
				]);
				try {
					const result = await child.done;
					assert.equal(result.code, 0, result.stderr);
					assert.ok(existsSync(out), "notes file must be written");
					const doc = readJson(out);
					assert.equal(doc.schema, "foley.notes/1");
					assert.equal(doc.app_notes, VALID_APP);
					assert.equal(doc.test_notes, VALID_TEST);
					assert.equal(doc.model, "muse-ember-1.0");
					assert.equal(doc.target_revision, revision);
					assert.ok(Array.isArray(doc.files_read));
					// The grep hit is a file Ember read; the fixture target
					// contains "Archive" in logic.mjs.
					assert.ok(
						doc.files_read.includes("logic.mjs"),
						"files_read must name the grep hit",
					);
					assert.ok(Number.isSafeInteger(doc.cost_micro_usd));
					assert.ok(doc.cost_micro_usd > 0);
					assert.ok(
						typeof doc.generated_at === "string" &&
							!Number.isNaN(Date.parse(doc.generated_at)),
						"generated_at must be an ISO timestamp",
					);
					assert.equal(server.requests.length, 2);
					// Stage is `notes` on every call, through the ledger.
					const trace = readFileSync(join(root, "out", "trace.jsonl"), "utf8")
						.trim()
						.split("\n")
						.filter(Boolean)
						.map(JSON.parse);
					const calls = trace.filter((e) => e.type === "request");
					assert.equal(calls.length, 2);
					assert.ok(calls.every((e) => e.stage === "notes"));
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-2", { timeout: 120000 }, async () => {
	// A malformed reply (missing test_notes) never produces a file.
	await temporary((root) =>
		withEmber(
			root,
			[
				modelReply({ app_notes: "Only one note." }),
				modelReply({ app_notes: "Only one note." }),
			],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
				]);
				try {
					const result = await child.done;
					assert.notEqual(result.code, 0, "malformed reply must not succeed");
					assert.equal(existsSync(out), false, "no file on malformed reply");
					assert.ok(server.requests.length >= 1, "model must have been called");
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-3", { timeout: 120000 }, async () => {
	// A credential-shaped reply is refused without a file or echo.
	await temporary((root) =>
		withEmber(
			root,
			[
				modelReply({
					app_notes: `Tools and hint ${credential}`,
					test_notes: VALID_TEST,
				}),
				modelReply({
					app_notes: `Tools and hint ${credential}`,
					test_notes: VALID_TEST,
				}),
			],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
				]);
				try {
					const result = await child.done;
					assert.notEqual(result.code, 0, "credential reply must not succeed");
					assert.equal(existsSync(out), false);
					assert.ok(server.requests.length >= 1);
					assert.ok(
						!result.stdout.includes(credential) &&
							!result.stderr.includes(credential),
						"credential must never be echoed",
					);
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-4", { timeout: 120000 }, async () => {
	// A case budget below the priced bound refuses before any request.
	await temporary((root) =>
		withEmber(root, [notesReply()], async ({ server, env }) => {
			const { target } = pinFixture(root);
			const out = join(root, "generated-notes.json");
			const child = notesChild(root, env, [
				"--target",
				target,
				"--out",
				out,
				"--case-budget",
				"1",
			]);
			try {
				const result = await child.done;
				assert.equal(result.code, 2, result.stderr);
				assert.match(
					result.stderr,
					/budget/,
					"budget refusal must name the budget",
				);
				assert.equal(existsSync(out), false);
				assert.equal(server.requests.length, 0, "refusal sends no request");
			} finally {
				await child.stop();
			}
		}),
	);
});

test("TC-NOTES-5", { timeout: 120000 }, async () => {
	// The notes request carries the target checkout only: no issue, title,
	// recording digest or pair data ever reaches the model.
	await temporary((root) =>
		withEmber(
			root,
			[modelReply({ grep: "Archive" }), notesReply()],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
				]);
				try {
					assert.equal((await child.done).code, 0);
					assert.ok(server.requests.length >= 1);
					const sent = server.requests.map((r) => r.raw).join("\n");
					for (const forbidden of [
						"9852",
						"10840",
						"In view mode",
						"Switching to eraser",
						"de0b3bde075388266bcf5bc9818d194f37e928e925b12be65557ddf58da9279c",
						"ce93af94b1e806b8995ac93f8db66d5e3ad4c3944925aedbd2e167ccfea03f27",
						"4ce70b815eccbe684866f83d2dcbcba8fc8a97a6",
						"cce5001aaafe0286855984cf1b4e154b6ce86754",
						"foley.pairs",
						"user-attachments",
					]) {
						assert.ok(
							!sent.includes(forbidden),
							`notes request must not contain pair/issue data: ${forbidden}`,
						);
					}
					// The target revision is the checkout's identity, not issue data.
					assert.ok(sent.includes("target_revision"));
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-6", { timeout: 240000 }, async () => {
	// `run --notes` sends the file's notes to Ember in place of the
	// manifest's, keeps refused calls from the manifest, and records
	// provenance in run.json.
	const issue = 1;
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
			const customApp = "Custom app note for the Archive demo.";
			const customTest = "Custom test note for the Archive demo.";
			return withEmber(
				root,
				[watchReply, reproReply, proveReply, modelReply(rightFix)],
				async ({ server, env }) => {
					const cli = entry("bin/foley.mjs");
					const { target, revision } = pinFixture(root);
					const fixed = pinFixture(root, "app-fixed");
					const probe = join(root, "probe.json");
					writeJson(probe, {
						video: { accepted: false },
						audio: { accepted: false },
					});
					const recording = join(root, "recording.mp4");
					copyFileSync(clip, recording);
					const notesFile = join(root, "notes.json");
					const fileBytes = `${JSON.stringify(
						{
							schema: "foley.notes/1",
							app_notes: customApp,
							test_notes: customTest,
							model: "muse-ember-1.0",
							target_revision: revision,
							files_read: ["logic.mjs"],
							cost_micro_usd: 5,
							generated_at: "2026-12-01T00:00:00.000Z",
						},
						null,
						2,
					)}\n`;
					writeFileSync(notesFile, fileBytes);
					const fileSha = createHash("sha256").update(fileBytes).digest("hex");
					const child = startChild(
						[
							"--import",
							fixture("stages", "loopback-only.mjs"),
							cli,
							"run",
							String(issue),
							"--issue-url",
							"https://example.invalid/issues/1",
							"--fixture",
							"--recording",
							recording,
							"--target",
							target,
							"--revision",
							revision,
							"--fixed-target",
							fixed.target,
							"--app-origin",
							bug.origin,
							"--runner",
							"node-test",
							"--case-budget",
							"100000",
							"--probe",
							probe,
							"--notes",
							notesFile,
						],
						{ cwd: root, env },
					);
					try {
						const result = await child.done;
						assert.equal(result.code, 0, result.stderr);
						const runDir = join(root, "out", "runs", String(issue));
						const run = readJson(join(runDir, "run.json"));
						assert.equal(run.notes.source, "ember");
						assert.equal(run.notes.file_sha256, fileSha);
						assert.equal(run.notes.model, "muse-ember-1.0");
						const sent = server.requests.map((r) => r.raw).join("\n");
						assert.ok(
							sent.includes(customApp),
							"watch request must carry the file's app notes",
						);
						assert.ok(
							sent.includes(customTest),
							"prove request must carry the file's test notes",
						);
						const comment = readFileSync(join(runDir, "comment.md"), "utf8");
						assert.ok(
							comment.includes("Notes: ember"),
							"draft comment must state the notes source in one line",
						);
					} finally {
						await child.stop();
					}
				},
			);
		}),
	);
});

test("TC-NOTES-7", { timeout: 120000 }, async () => {
	// A missing, wrong-schema or malformed notes file is a typed refusal
	// before any model call, for `run` and for `backlog`.
	const badBodies = [
		["missing", null],
		[
			"wrong-schema",
			{ schema: "foley.other/1", app_notes: "x", test_notes: "y" },
		],
		[
			"short-notes",
			{
				schema: "foley.notes/1",
				app_notes: "x",
				test_notes: "y",
				model: "muse-ember-1.0",
				target_revision: "0000000000000000000000000000000000000001",
				files_read: [],
				cost_micro_usd: 0,
				generated_at: "2026-12-01T00:00:00.000Z",
			},
		],
		[
			"credential",
			{
				schema: "foley.notes/1",
				app_notes: `hint ${credential}`,
				test_notes: VALID_TEST,
				model: "muse-ember-1.0",
				target_revision: "0000000000000000000000000000000000000001",
				files_read: [],
				cost_micro_usd: 0,
				generated_at: "2026-12-01T00:00:00.000Z",
			},
		],
		[
			"home-path",
			{
				schema: "foley.notes/1",
				app_notes: `hint ${homePath}`,
				test_notes: VALID_TEST,
				model: "muse-ember-1.0",
				target_revision: "0000000000000000000000000000000000000001",
				files_read: [],
				cost_micro_usd: 0,
				generated_at: "2026-12-01T00:00:00.000Z",
			},
		],
		[
			"oversize",
			{
				schema: "foley.notes/1",
				app_notes: "x".repeat(4001),
				test_notes: VALID_TEST,
				model: "muse-ember-1.0",
				target_revision: "0000000000000000000000000000000000000001",
				files_read: [],
				cost_micro_usd: 0,
				generated_at: "2026-12-01T00:00:00.000Z",
			},
		],
	];
	for (const [label, body] of badBodies) {
		await temporary((root) =>
			withEmber(root, [notesReply()], async ({ server, env }) => {
				const cli = entry("bin/foley.mjs");
				const { target, revision } = pinFixture(root);
				const fixed = pinFixture(root, "app-fixed");
				const recording = join(root, "recording.mp4");
				copyFileSync(clip, recording);
				const probe = join(root, "probe.json");
				writeJson(probe, {
					video: { accepted: false },
					audio: { accepted: false },
				});
				const notesFile = join(root, "notes.json");
				if (body !== null) writeJson(notesFile, body);
				const child = startChild(
					[
						"--import",
						fixture("stages", "loopback-only.mjs"),
						cli,
						"run",
						"1",
						"--issue-url",
						"https://example.invalid/issues/1",
						"--fixture",
						"--recording",
						recording,
						"--target",
						target,
						"--revision",
						revision,
						"--fixed-target",
						fixed.target,
						"--app-origin",
						"http://127.0.0.1:1",
						"--runner",
						"node-test",
						"--case-budget",
						"100000",
						"--probe",
						probe,
						"--notes",
						notesFile,
					],
					{ cwd: root, env },
				);
				try {
					const result = await child.done;
					assert.equal(
						result.code,
						2,
						`${label}: bad notes file must refuse with exit 2`,
					);
					assert.match(
						result.stderr,
						/notes/,
						`${label}: refusal must name the notes file`,
					);
					assert.equal(
						server.requests.length,
						0,
						`${label}: refusal makes no model call`,
					);
				} finally {
					await child.stop();
				}
			}),
		);
	}
});

test("TC-NOTES-8", async () => {
	// Run-document provenance: `notes` is validated in src/run-schema.mjs.
	// A manifest run and an ember run validate; an ember run missing its
	// hash or naming an unknown source does not. Runs without `notes`
	// (pre-wave-16 documents) stay valid.
	const validateRun = await product("src/run-schema.mjs", "validateRun");
	const base = {
		schema: "foley.run/1",
		issue: 1,
		issue_url: "https://example.invalid/issues/1",
		target_revision: "0000000000000000000000000000000000000001",
		fixture: true,
		state: "finished",
		recording: "recording.mp4",
		steps: archive.steps,
		predicate: archive.predicate,
		anchors: [{ file: "logic.mjs", line: 1 }],
		replay: { screenshots: [], events: [] },
		test: { path: "regression.test.mjs", verdict: "verified" },
		verdict: "proof_verified",
		cost_micro_usd: 0,
		error: null,
	};
	assert.equal(
		validateRun({ ...base, notes: { source: "manifest" } }),
		true,
		"manifest provenance must validate",
	);
	assert.equal(
		validateRun({
			...base,
			notes: {
				source: "ember",
				file_sha256: "0".repeat(64),
				model: "muse-ember-1.0",
			},
		}),
		true,
		"ember provenance must validate",
	);
	assert.equal(
		validateRun({
			...base,
			notes: { source: "ember", model: "muse-ember-1.0" },
		}),
		false,
		"ember provenance without the file hash must not validate",
	);
	assert.equal(
		validateRun({ ...base, notes: { source: "person" } }),
		false,
		"an unknown notes source must not validate",
	);
	assert.equal(
		validateRun(base),
		true,
		"pre-wave-16 runs without notes stay valid",
	);
});

test("TC-NOTES-9", { timeout: 120000 }, async () => {
	// F04: the loader bounds the file before reading, and files_read must be
	// confidentiality-safe text. An oversized or credential-shaped notes
	// file is a typed refusal before any model call, through `run --dry-run`.
	const base = {
		schema: "foley.notes/1",
		app_notes: VALID_APP,
		test_notes: VALID_TEST,
		model: "muse-ember-1.0",
		target_revision: "0000000000000000000000000000000000000001",
		files_read: [],
		cost_micro_usd: 0,
		generated_at: "2026-12-01T00:00:00.000Z",
	};
	const badBodies = [
		["oversized", { ...base, padding: "x".repeat(70_000) }],
		["credential-files-read", { ...base, files_read: [credential] }],
	];
	for (const [label, body] of badBodies) {
		await temporary((root) =>
			withEmber(root, [notesReply()], async ({ server, env }) => {
				const cli = entry("bin/foley.mjs");
				const { target, revision } = pinFixture(root);
				const fixed = pinFixture(root, "app-fixed");
				const recording = join(root, "recording.mp4");
				copyFileSync(clip, recording);
				const probe = join(root, "probe.json");
				writeJson(probe, {
					video: { accepted: false },
					audio: { accepted: false },
				});
				const notesFile = join(root, "notes.json");
				writeJson(notesFile, body);
				const child = startChild(
					[
						"--import",
						fixture("stages", "loopback-only.mjs"),
						cli,
						"run",
						"1",
						"--issue-url",
						"https://example.invalid/issues/1",
						"--fixture",
						"--recording",
						recording,
						"--target",
						target,
						"--revision",
						revision,
						"--fixed-target",
						fixed.target,
						"--app-origin",
						"http://127.0.0.1:1",
						"--runner",
						"node-test",
						"--case-budget",
						"100000",
						"--probe",
						probe,
						"--notes",
						notesFile,
						"--dry-run",
					],
					{ cwd: root, env },
				);
				try {
					const result = await child.done;
					assert.equal(
						result.code,
						2,
						`${label}: invalid notes file must refuse with exit 2`,
					);
					assert.match(result.stderr, /notes/, label);
					assert.equal(server.requests.length, 0, label);
				} finally {
					await child.stop();
				}
			}),
		);
	}
});

test("TC-NOTES-10", { timeout: 120000 }, async () => {
	// F05: notes generation refuses a dirty checkout before any model call;
	// the recorded revision must name the inspected (committed) source.
	await temporary((root) =>
		withEmber(root, [notesReply()], async ({ server, env }) => {
			const { target } = pinFixture(root);
			writeFileSync(join(target, "logic.mjs"), "modified fixture content\n");
			const out = join(root, "generated-notes.json");
			const child = notesChild(root, env, [
				"--target",
				target,
				"--out",
				out,
				"--case-budget",
				"100000",
			]);
			try {
				const result = await child.done;
				assert.equal(result.code, 2, result.stderr);
				assert.match(result.stderr, /clean/, result.stderr);
				assert.equal(server.requests.length, 0);
				assert.equal(existsSync(out), false);
			} finally {
				await child.stop();
			}
		}),
	);
});

test("TC-NOTES-11", { timeout: 240000 }, async () => {
	// F05 (consuming): a run over notes generated at a different revision
	// still completes; the notes revision is recorded in the provenance.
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
					const recording = join(root, "recording.mp4");
					copyFileSync(clip, recording);
					const notesRevision = "f".repeat(40);
					const notesFile = join(root, "notes.json");
					writeJson(notesFile, {
						schema: "foley.notes/1",
						app_notes: "Custom app note for the Archive demo.",
						test_notes: "Custom test note for the Archive demo.",
						model: "muse-ember-1.0",
						target_revision: notesRevision,
						files_read: ["logic.mjs"],
						cost_micro_usd: 5,
						generated_at: "2026-12-01T00:00:00.000Z",
					});
					const child = startChild(
						[
							"--import",
							fixture("stages", "loopback-only.mjs"),
							cli,
							"run",
							"1",
							"--issue-url",
							"https://example.invalid/issues/1",
							"--fixture",
							"--recording",
							recording,
							"--target",
							target,
							"--revision",
							revision,
							"--fixed-target",
							fixed.target,
							"--app-origin",
							bug.origin,
							"--runner",
							"node-test",
							"--case-budget",
							"100000",
							"--probe",
							probe,
							"--notes",
							notesFile,
						],
						{ cwd: root, env },
					);
					try {
						const result = await child.done;
						assert.equal(result.code, 0, result.stderr);
						const run = readJson(join(root, "out", "runs", "1", "run.json"));
						assert.equal(run.notes.source, "ember");
						assert.equal(run.notes.target_revision, notesRevision);
					} finally {
						await child.stop();
					}
				},
			);
		}),
	);
});

test("TC-NOTES-12", { timeout: 240000 }, async () => {
	// F06: concurrent generations attribute cost to their own calls: each
	// carries a distinct case id, and each document's cost equals its own
	// generation's trace events.
	await temporary((root) =>
		withEmber(
			root,
			[notesReply(), notesReply(), notesReply(), notesReply()],
			async ({ env }) => {
				const { target } = pinFixture(root);
				const outA = join(root, "a.json");
				const outB = join(root, "b.json");
				const args = (out) => [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
				];
				const childA = notesChild(root, env, args(outA));
				const childB = notesChild(root, env, args(outB));
				const [resA, resB] = await Promise.all([childA.done, childB.done]);
				assert.equal(resA.code, 0, resA.stderr);
				assert.equal(resB.code, 0, resB.stderr);
				const trace = readFileSync(join(root, "out", "trace.jsonl"), "utf8")
					.trim()
					.split("\n")
					.filter(Boolean)
					.map(JSON.parse);
				const notesEvents = trace.filter((e) => e.stage === "notes");
				const caseIds = [...new Set(notesEvents.map((e) => e.caseId))];
				assert.ok(
					caseIds.length >= 2,
					`concurrent generations must use distinct case ids, saw ${caseIds}`,
				);
				const costOf = (id) =>
					notesEvents
						.filter((e) => e.caseId === id)
						.reduce(
							(sum, e) =>
								sum + (e.cost_micro_usd ?? 0) + (e.booked_micro_usd ?? 0),
							0,
						);
				const costs = [
					readJson(outA).cost_micro_usd,
					readJson(outB).cost_micro_usd,
				];
				const sums = caseIds.map(costOf);
				assert.deepEqual(
					[...costs].sort((a, b) => a - b),
					[...sums].sort((a, b) => a - b),
					"each document's cost must equal its own generation's events",
				);
			},
		),
	);
});

test("TC-NOTES-13", { timeout: 240000 }, async () => {
	// F09: a budget refusal after the generation started (one request
	// already sent) is reported as exhaustion with its spend, not as a
	// refusal before any request.
	const script = () => [modelReply({ grep: "Archive" }), notesReply()];
	let budget;
	await temporary((root) =>
		withEmber(root, script(), async ({ env }) => {
			// Trial run: learn the first call's reservation bound from the
			// prompt record it leaves.
			const { target } = pinFixture(root);
			const out = join(root, "trial.json");
			const child = notesChild(root, env, [
				"--target",
				target,
				"--out",
				out,
				"--case-budget",
				"100000",
			]);
			assert.equal((await child.done).code, 0);
			const first = readdirSync(join(root, "out", "prompts"))
				.map((name) => readJson(join(root, "out", "prompts", name)))
				.find((record) => record.messages.length === 2);
			assert.ok(first, "the trial must leave a two-message prompt record");
			const priced = JSON.stringify({
				model: "muse-ember-1.0",
				messages: first.messages,
				max_completion_tokens: first.max_completion_tokens,
				response_format: first.response_format,
				reasoning_effort: first.reasoning_effort,
			});
			assert.equal(first.max_completion_tokens, 8000);
			// The reservation bound: bytes plus the output ceiling, at the
			// published prices (micro-dollars).
			budget = Math.ceil(
				(Buffer.byteLength(priced) * 100 + first.max_completion_tokens * 500) /
					1000,
			);
			assert.ok(budget > 0 && budget <= 400_000);
		}),
	);
	await temporary((root) =>
		withEmber(root, script(), async ({ server, env }) => {
			const { target } = pinFixture(root);
			const out = join(root, "generated-notes.json");
			const child = notesChild(root, env, [
				"--target",
				target,
				"--out",
				out,
				"--case-budget",
				String(budget),
			]);
			const result = await child.done;
			assert.equal(result.code, 2, result.stderr);
			assert.match(result.stderr, /budget/i, result.stderr);
			assert.doesNotMatch(result.stderr, /before any request/i, result.stderr);
			assert.match(result.stderr, /after 1 request/, result.stderr);
			assert.equal(server.requests.length, 1);
			assert.equal(existsSync(out), false);
		}),
	);
});

test("TC-NOTES-14", async () => {
	// F10: the documented 9852 sequence must be completable: a notes
	// generation step (not a dry run) writes target-notes.json before the
	// `--notes target-notes.json` run, at the pair build's checkout path.
	const readme = readFileSync(
		new URL("../../../README.md", import.meta.url),
		"utf8",
	);
	const block = [...readme.matchAll(/```sh\n([\s\S]*?)```/g)]
		.map((match) => match[1])
		.find((body) => body.includes("build-pair.sh 9852"));
	assert.ok(block, "the 9852 example block must exist");
	const lines = block.split("\n").map((line) => line.trim());
	const generate = lines.findIndex(
		(line) =>
			/^node bin\/foley\.mjs notes --target \S+ --out target-notes\.json/.test(
				line,
			) && !line.includes("--dry-run"),
	);
	assert.ok(
		generate >= 0,
		"a notes generation step (no --dry-run) must write target-notes.json",
	);
	const use = lines.findIndex((line) =>
		line.includes("--notes target-notes.json"),
	);
	assert.ok(use > generate, "generation must precede the --notes run");
	assert.ok(
		lines[generate].includes("--target out/pairs/9852/bug"),
		"the generation step must use the pair build checkout path",
	);
});

test("TC-NOTES-15", { timeout: 120000 }, async () => {
	// F02 (notes): the output write never follows a planted temporary
	// symlink; the notes land in a regular file and the victim is untouched.
	await temporary((root) =>
		withEmber(
			root,
			[modelReply({ grep: "Archive" }, { hold: true }), notesReply()],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const victim = join(root, "victim.txt");
				writeFileSync(victim, "victim\n");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
				]);
				await server.waitForRequests(1);
				symlinkSync(victim, `${out}.${child.child.pid}.tmp`);
				server.release(0);
				const result = await child.done;
				assert.equal(result.code, 0, result.stderr);
				assert.equal(readFileSync(victim, "utf8"), "victim\n");
				assert.ok(!lstatSync(out).isSymbolicLink());
				assert.equal(readJson(out).schema, "foley.notes/1");
			},
		),
	);
});

test("TC-NOTES-16", { timeout: 120000 }, async () => {
	// The notes request carries the concrete-content requirements and
	// Foley's test-file contract generically, with no target file, key or
	// issue named in the prompt itself.
	await temporary((root) =>
		withEmber(
			root,
			[modelReply({ grep: "Archive" }), notesReply()],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
				]);
				try {
					assert.equal((await child.done).code, 0);
					const sent = server.requests.map((r) => r.raw).join("\n");
					assert.match(sent, /keyboard key or keys as defined in source/);
					assert.match(sent, /on-screen hints with their exact text/);
					assert.match(sent, /exact import paths/);
					assert.match(sent, /keyboard and pointer input/);
					assert.match(sent, /Labels without keys/);
					assert.match(sent, /not acceptable/);
					assert.match(sent, /key-handling and translation code/);
					assert.match(sent, /plain JavaScript with no JSX and no TypeScript/);
					assert.match(sent, /target checkout root as regression\.test\.mjs/);
					assert.match(
						sent,
						/Foley runs it offline with the target's own runner/,
					);
					assert.match(sent, /state must be driven through input/);
					assert.match(sent, /at most 20 of these in total/);
					assert.doesNotMatch(sent, /at most 8 of these in total/);
					for (const forbidden of [
						"Excalidraw",
						"9852",
						"10840",
						"packages/excalidraw",
						"TOOL_TYPE",
					]) {
						assert.ok(
							!sent.includes(forbidden),
							`notes request must not name target data: ${forbidden}`,
						);
					}
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-17", { timeout: 120000 }, async () => {
	// A keyless app_notes reply (tool names without any key binding) is
	// re-asked once and then refused with no file.
	const keylessApp =
		"Tools: selection, hand, rectangle, line, text. Hints: click to start a line, drag for a single line, release when finished.";
	const keyless = () =>
		modelReply({ app_notes: keylessApp, test_notes: VALID_TEST });
	await temporary((root) =>
		withEmber(root, [keyless(), keyless()], async ({ server, env }) => {
			const { target } = pinFixture(root);
			const out = join(root, "generated-notes.json");
			const child = notesChild(root, env, [
				"--target",
				target,
				"--out",
				out,
				"--case-budget",
				"100000",
			]);
			try {
				const result = await child.done;
				assert.notEqual(result.code, 0, "keyless reply must not succeed");
				assert.equal(existsSync(out), false, "no file on keyless reply");
				assert.equal(
					server.requests.length,
					2,
					"keyless reply must be re-asked once",
				);
				const sent = server.requests.map((r) => r.raw).join("\n");
				assert.match(sent, /keyboard keys?/i);
				assert.match(sent, /key binding/i);
			} finally {
				await child.stop();
			}
		}),
	);
});

test("TC-NOTES-18", { timeout: 180000 }, async () => {
	// A raised turn budget is honoured: twelve grep/read turns plus the
	// final notes reply succeed, all reserved through the ledger under
	// stage `notes`.
	const script = [
		...Array.from({ length: 12 }, () => modelReply({ grep: "Archive" })),
		notesReply(),
	];
	await temporary((root) =>
		withEmber(root, script, async ({ server, env }) => {
			const { target } = pinFixture(root);
			const out = join(root, "generated-notes.json");
			const child = notesChild(root, env, [
				"--target",
				target,
				"--out",
				out,
				"--case-budget",
				"100000",
			]);
			try {
				const result = await child.done;
				assert.equal(result.code, 0, result.stderr);
				assert.ok(existsSync(out), "notes file must be written");
				const doc = readJson(out);
				assert.equal(doc.app_notes, VALID_APP);
				assert.equal(
					server.requests.length,
					13,
					"twelve tool turns plus the final notes reply",
				);
				const trace = readFileSync(join(root, "out", "trace.jsonl"), "utf8")
					.trim()
					.split("\n")
					.filter(Boolean)
					.map(JSON.parse);
				const calls = trace.filter((e) => e.type === "request");
				assert.equal(calls.length, 13);
				assert.ok(calls.every((e) => e.stage === "notes"));
				assert.ok(doc.cost_micro_usd > 0, "generation cost must be recorded");
			} finally {
				await child.stop();
			}
		}),
	);
});

test("TC-NOTES-19", { timeout: 120000 }, async () => {
	// Self-check: a passing first smoke test records passed with 1 round and
	// the smoke test text; the notes request carries refused_test_calls.
	await temporary((root) =>
		withEmber(
			root,
			[notesReply(), smokeReply(SMOKE_PASS)],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
					"--runner",
					"node-test",
				]);
				try {
					const result = await child.done;
					assert.equal(result.code, 0, result.stderr);
					assert.ok(existsSync(out), "notes file must be written");
					const doc = readJson(out);
					assert.equal(doc.self_check?.status, "passed");
					assert.equal(doc.self_check?.rounds, 1);
					assert.equal(doc.smoke_test, SMOKE_PASS);
					assert.equal(server.requests.length, 2);
					const sent = server.requests.map((r) => r.raw).join("\n");
					assert.match(sent, /refused_test_calls/);
					const trace = readFileSync(join(root, "out", "trace.jsonl"), "utf8")
						.trim()
						.split("\n")
						.filter(Boolean)
						.map(JSON.parse);
					const calls = trace.filter((e) => e.type === "request");
					assert.equal(calls.length, 2);
					assert.ok(calls.every((e) => e.stage === "notes"));
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-20", { timeout: 120000 }, async () => {
	// Self-check: a failing smoke test sends its actual bounded runner
	// diagnostic back, the revised notes persist, and the revised smoke
	// test passes on the second round (F08: assert the parsed diagnostic,
	// not the always-present `earlier_round` key).
	await temporary((root) =>
		withEmber(
			root,
			[
				notesReply(),
				smokeReply(SMOKE_FAIL),
				smokeReplyWithNotes(SMOKE_PASS, REVISED_APP, REVISED_TEST),
			],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
					"--runner",
					"node-test",
				]);
				try {
					const result = await child.done;
					assert.equal(result.code, 0, result.stderr);
					const doc = readJson(out);
					assert.equal(doc.self_check?.status, "passed");
					assert.equal(doc.self_check?.rounds, 2);
					assert.equal(doc.smoke_test, SMOKE_PASS);
					assert.equal(doc.app_notes, REVISED_APP);
					assert.equal(doc.test_notes, REVISED_TEST);
					assert.equal(server.requests.length, 3);
					const firstSmoke = server.requests[1].body.messages;
					const firstUser = JSON.parse(firstSmoke[1].content);
					assert.equal(firstUser.earlier_round, null);
					const secondSmoke = server.requests[2].body.messages;
					const diagnostic = JSON.parse(
						secondSmoke[secondSmoke.length - 1].content,
					);
					assert.equal(diagnostic.earlier_round?.reason, "test_error");
					assert.equal(typeof diagnostic.earlier_round?.output, "string");
					assert.ok(
						diagnostic.earlier_round.output.length > 0 &&
							diagnostic.earlier_round.output.length <= 4000,
						"runner diagnostic must be bounded",
					);
					assert.ok(
						diagnostic.earlier_round.output.includes("AssertionError") &&
							diagnostic.earlier_round.output.includes("Not archived"),
						"diagnostic must carry the actual runner failure",
					);
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-21", { timeout: 120000 }, async () => {
	// Self-check: three failing smoke tests end in failed after 3 rounds; the
	// notes file is still written.
	await temporary((root) =>
		withEmber(
			root,
			[
				notesReply(),
				smokeReply(SMOKE_FAIL),
				smokeReply(SMOKE_FAIL),
				smokeReply(SMOKE_FAIL),
			],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
					"--runner",
					"node-test",
				]);
				try {
					const result = await child.done;
					assert.equal(result.code, 0, result.stderr);
					assert.ok(
						existsSync(out),
						"notes file must be written even when self-check fails",
					);
					const doc = readJson(out);
					assert.equal(doc.self_check?.status, "failed");
					assert.equal(doc.self_check?.rounds, 3);
					assert.equal(doc.smoke_test, undefined);
					assert.equal(server.requests.length, 4);
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-22", { timeout: 120000 }, async () => {
	// Self-check: a smoke test using a refused call is refused before it
	// runs, the rule is fed back in the parsed next request, and three
	// refused rounds end in failed. SMOKE_REFUSED would pass if run (the
	// banned text is a comment), so `failed` here can only be the refusal
	// before execution (F08: not a substring of the original request).
	await temporary((root) =>
		withEmber(
			root,
			[
				notesReply(),
				smokeReply(SMOKE_REFUSED),
				smokeReply(SMOKE_REFUSED),
				smokeReply(SMOKE_REFUSED),
			],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
					"--runner",
					"node-test",
				]);
				try {
					const result = await child.done;
					assert.equal(result.code, 0, result.stderr);
					const doc = readJson(out);
					assert.equal(doc.self_check?.status, "failed");
					assert.equal(doc.self_check?.rounds, 3);
					assert.equal(doc.smoke_test, undefined);
					assert.equal(server.requests.length, 4);
					const sent = server.requests.map((r) => r.raw).join("\n");
					assert.match(sent, /refused_test_calls/);
					const firstSmoke = server.requests[1].body.messages;
					assert.ok(
						!firstSmoke[firstSmoke.length - 1].content.includes(
							"do not use any of refused_test_calls",
						),
						"the first smoke request carries no refusal feedback",
					);
					const secondSmoke = server.requests[2].body.messages;
					assert.ok(
						secondSmoke.length > firstSmoke.length,
						"a feedback turn must have been appended",
					);
					const feedback = secondSmoke[secondSmoke.length - 1].content;
					assert.ok(
						feedback.includes("do not use any of refused_test_calls"),
						"refusal rule must be fed back in the parsed diagnostic",
					);
					assert.ok(
						!feedback.includes("AssertionError"),
						"refusal feedback is the rule, not runner output",
					);
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-23", { timeout: 180000 }, async () => {
	// Self-check: a budget refusal mid self-check still writes the notes
	// with self_check failed. The boundary is the trial's observed ledger
	// bound, not the internal pricing (rule 32): the trial holds each
	// request so the reservation is visible before it settles.
	let budget;
	await temporary((root) =>
		withEmber(
			root,
			[
				modelReply(
					{ app_notes: VALID_APP, test_notes: VALID_TEST },
					{ hold: true },
				),
				modelReply(
					{ code: SMOKE_PASS, filename: SMOKE_FILENAME, assertion: "smoke" },
					{ hold: true },
				),
			],
			async ({ env, server }) => {
				const { target } = pinFixture(root);
				const out = join(root, "trial.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
					"--runner",
					"node-test",
				]);
				await server.waitForRequests(1);
				const bound1 = readJson(join(root, "out", "ledger.json")).open[0]
					?.upperBound;
				assert.ok(
					Number.isSafeInteger(bound1) && bound1 > 0,
					"the first reservation must be observed in the ledger",
				);
				server.release(0);
				await server.waitForRequests(2);
				const bound2 = readJson(join(root, "out", "ledger.json")).open[0]
					?.upperBound;
				assert.ok(
					Number.isSafeInteger(bound2) && bound2 > 0,
					"the second reservation must be observed in the ledger",
				);
				server.release(1);
				assert.equal((await child.done).code, 0);
				const trialDoc = readJson(out);
				assert.equal(trialDoc.self_check?.status, "passed");
				budget = bound1;
				assert.ok(budget > 0 && budget <= 400_000);
			},
		),
	);
	await temporary((root) =>
		withEmber(root, [notesReply()], async ({ server, env }) => {
			const { target } = pinFixture(root);
			const out = join(root, "generated-notes.json");
			const child = notesChild(root, env, [
				"--target",
				target,
				"--out",
				out,
				"--case-budget",
				String(budget),
				"--runner",
				"node-test",
			]);
			const result = await child.done;
			try {
				assert.equal(result.code, 0, result.stderr);
				assert.ok(
					existsSync(out),
					"mid self-check budget refusal still writes notes",
				);
				const doc = readJson(out);
				assert.equal(doc.self_check?.status, "failed");
				assert.equal(doc.smoke_test, undefined);
				assert.equal(server.requests.length, 1);
			} finally {
				await child.stop();
			}
		}),
	);
});

test("TC-NOTES-24", { timeout: 240000 }, async () => {
	// F01: exit 0 without an executed, passing test is not `passed`:
	// candidates with no test and with only a skipped test end in `failed`.
	const candidates = [
		["empty", SMOKE_EMPTY],
		["skipped", SMOKE_SKIPPED],
	];
	for (const [label, code] of candidates) {
		await temporary((root) =>
			withEmber(
				root,
				[notesReply(), smokeReply(code), smokeReply(code), smokeReply(code)],
				async ({ server, env }) => {
					const { target } = pinFixture(root);
					const out = join(root, "generated-notes.json");
					const child = notesChild(root, env, [
						"--target",
						target,
						"--out",
						out,
						"--case-budget",
						"100000",
						"--runner",
						"node-test",
					]);
					try {
						const result = await child.done;
						assert.equal(result.code, 0, `${label}: ${result.stderr}`);
						assert.ok(existsSync(out), `${label}: notes must be written`);
						const doc = readJson(out);
						assert.equal(
							doc.self_check?.status,
							"failed",
							`${label}: no passing evidence must not be passed`,
						);
						assert.equal(doc.self_check?.rounds, 3, label);
						assert.equal(doc.smoke_test, undefined, label);
						assert.equal(server.requests.length, 4, label);
					} finally {
						await child.stop();
					}
				},
			),
		);
	}
});

test("TC-NOTES-25", { timeout: 120000 }, async () => {
	// F02: credential-shaped runner output is filtered with
	// hasCredentialShape before truncating and feeding back.
	await temporary((root) =>
		withEmber(
			root,
			[notesReply(), smokeReply(SMOKE_FAIL_CREDENTIAL), smokeReply(SMOKE_PASS)],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
					"--runner",
					"node-test",
				]);
				try {
					const result = await child.done;
					assert.equal(result.code, 0, result.stderr);
					const doc = readJson(out);
					assert.equal(doc.self_check?.status, "passed");
					assert.equal(doc.self_check?.rounds, 2);
					assert.equal(server.requests.length, 3);
					const secondSmoke = server.requests[2].body.messages;
					const diagnostic = JSON.parse(
						secondSmoke[secondSmoke.length - 1].content,
					);
					const output = diagnostic.earlier_round?.output;
					assert.equal(typeof output, "string");
					assert.ok(
						!output.includes(credential),
						"credential shape must be withheld from feedback",
					);
					assert.ok(
						!JSON.stringify(server.requests[2].body).includes(credential),
						"no request may carry the credential shape",
					);
					assert.ok(output.length <= 4000, "feedback stays bounded");
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-26", { timeout: 120000 }, async () => {
	// F03: an invalid manifest refuses before any model call; the smoke
	// test never runs without validated restrictions.
	await temporary((root) =>
		withEmber(
			root,
			[notesReply(), smokeReply(SMOKE_PASS)],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				mkdirSync(join(root, "fixtures", "pairs"), { recursive: true });
				writeFileSync(
					join(root, "fixtures", "pairs", "pairs.json"),
					JSON.stringify({
						schema: "foley.pairs/1",
						pairs: [],
						refused_test_calls: "not-an-array",
					}),
				);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
					"--runner",
					"node-test",
				]);
				try {
					const result = await child.done;
					assert.equal(result.code, 2, result.stderr);
					assert.match(result.stderr, /pair_invalid/, result.stderr);
					assert.equal(existsSync(out), false);
					assert.equal(server.requests.length, 0);
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-27", { timeout: 120000 }, async () => {
	// F04: `notes` exposes --memory-mib so the smoke test can use the same
	// limit prove uses for the checkout (pair 8418: 2048 MiB).
	await temporary((root) =>
		withEmber(root, [notesReply()], async ({ server, env }) => {
			const { target } = pinFixture(root);
			const out = join(root, "generated-notes.json");
			const child = notesChild(root, env, [
				"--target",
				target,
				"--out",
				out,
				"--case-budget",
				"100000",
				"--memory-mib",
				"2048",
			]);
			try {
				const result = await child.done;
				assert.equal(result.code, 0, result.stderr);
				assert.ok(existsSync(out));
				const doc = readJson(out);
				assert.equal(doc.self_check?.status, "unavailable");
				assert.equal(server.requests.length, 1);
			} finally {
				await child.stop();
			}
		}),
	);
	await temporary((root) =>
		withEmber(root, [notesReply()], async ({ server, env }) => {
			const { target } = pinFixture(root);
			const out = join(root, "generated-notes.json");
			const child = notesChild(root, env, [
				"--target",
				target,
				"--out",
				out,
				"--case-budget",
				"100000",
				"--memory-mib",
				"999999",
			]);
			try {
				const result = await child.done;
				assert.equal(result.code, 2, result.stderr);
				assert.match(result.stderr, /memory-mib must be/, result.stderr);
				assert.equal(server.requests.length, 0);
				assert.equal(existsSync(out), false);
			} finally {
				await child.stop();
			}
		}),
	);
});

test("TC-NOTES-28", async () => {
	// F05: generation and loading limits are aligned. A 50 KiB smoke test
	// fits the 64 KiB file but exceeds the generation cap, so it is
	// refused; a small passing doc still round-trips through the loader.
	const validateNotesFile = await product("src/notes.mjs", "validateNotesFile");
	const loadNotesFile = await product("src/notes.mjs", "loadNotesFile");
	const baseNotes = {
		schema: "foley.notes/1",
		app_notes: VALID_APP,
		test_notes: VALID_TEST,
		model: "muse-ember-1.0",
		target_revision: "0".repeat(40),
		files_read: [],
		cost_micro_usd: 0,
		generated_at: "2026-12-01T00:00:00.000Z",
		self_check: { status: "passed", rounds: 1 },
	};
	const largeSmoke = "x".repeat(50 * 1024);
	const largeDoc = { ...baseNotes, smoke_test: largeSmoke };
	assert.notEqual(
		validateNotesFile(largeDoc),
		null,
		"a 50 KiB smoke test must be refused",
	);
	const smallDoc = { ...baseNotes, smoke_test: 'test("smoke", () => {})' };
	assert.equal(validateNotesFile(smallDoc), null);
	await temporary(async (root) => {
		const file = join(root, "notes.json");
		writeJson(file, smallDoc);
		const loaded = await loadNotesFile(file);
		assert.equal(loaded.doc.smoke_test, smallDoc.smoke_test);
		const badFile = join(root, "bad.json");
		writeJson(badFile, largeDoc);
		await assert.rejects(() => loadNotesFile(badFile), /notes_invalid/);
	});
	await temporary((root) =>
		withEmber(root, [notesReply()], async ({ server, env }) => {
			const cli = entry("bin/foley.mjs");
			const { target, revision } = pinFixture(root);
			const fixed = pinFixture(root, "app-fixed");
			const recording = join(root, "recording.mp4");
			copyFileSync(clip, recording);
			const probe = join(root, "probe.json");
			writeJson(probe, {
				video: { accepted: false },
				audio: { accepted: false },
			});
			const notesFile = join(root, "notes.json");
			writeJson(notesFile, largeDoc);
			const child = startChild(
				[
					"--import",
					fixture("stages", "loopback-only.mjs"),
					cli,
					"run",
					"1",
					"--issue-url",
					"https://example.invalid/issues/1",
					"--fixture",
					"--recording",
					recording,
					"--target",
					target,
					"--revision",
					revision,
					"--fixed-target",
					fixed.target,
					"--app-origin",
					"http://127.0.0.1:1",
					"--runner",
					"node-test",
					"--case-budget",
					"100000",
					"--probe",
					probe,
					"--notes",
					notesFile,
					"--dry-run",
				],
				{ cwd: root, env },
			);
			try {
				const result = await child.done;
				assert.equal(result.code, 2, result.stderr);
				assert.match(result.stderr, /notes/, result.stderr);
				assert.equal(server.requests.length, 0);
			} finally {
				await child.stop();
			}
		}),
	);
});

test("TC-NOTES-29", async () => {
	// F06: self_check rounds are status-specific, and legacy notes without
	// self_check load as unavailable: recorded, warned, never refused.
	const validateNotesFile = await product("src/notes.mjs", "validateNotesFile");
	const loadNotesFile = await product("src/notes.mjs", "loadNotesFile");
	const validateRun = await product("src/run-schema.mjs", "validateRun");
	const baseNotes = {
		schema: "foley.notes/1",
		app_notes: VALID_APP,
		test_notes: VALID_TEST,
		model: "muse-ember-1.0",
		target_revision: "0".repeat(40),
		files_read: [],
		cost_micro_usd: 0,
		generated_at: "2026-12-01T00:00:00.000Z",
	};
	assert.notEqual(
		validateNotesFile({
			...baseNotes,
			self_check: { status: "passed", rounds: 0 },
			smoke_test: 'test("smoke", () => {})',
		}),
		null,
		"passed with 0 rounds must be refused",
	);
	assert.equal(
		validateNotesFile({
			...baseNotes,
			self_check: { status: "passed", rounds: 1 },
			smoke_test: 'test("smoke", () => {})',
		}),
		null,
	);
	assert.notEqual(
		validateNotesFile({
			...baseNotes,
			self_check: { status: "unavailable", rounds: 1 },
		}),
		null,
		"unavailable with positive rounds must be refused",
	);
	assert.equal(
		validateNotesFile({
			...baseNotes,
			self_check: { status: "unavailable", rounds: 0 },
		}),
		null,
	);
	assert.equal(
		validateNotesFile({
			...baseNotes,
			self_check: { status: "failed", rounds: 0 },
		}),
		null,
	);
	assert.equal(
		validateNotesFile({
			...baseNotes,
			self_check: { status: "failed", rounds: 3 },
		}),
		null,
	);
	const runBase = {
		schema: "foley.run/1",
		issue: 1,
		issue_url: "https://example.invalid/issues/1",
		target_revision: "0".repeat(40),
		fixture: true,
		state: "finished",
		recording: "recording.mp4",
		steps: archive.steps,
		predicate: archive.predicate,
		anchors: [{ file: "logic.mjs", line: 1 }],
		replay: { screenshots: [], events: [] },
		test: { path: "regression.test.mjs", verdict: "verified" },
		verdict: "proof_verified",
		cost_micro_usd: 0,
		error: null,
	};
	const provenance = (selfCheck) => ({
		source: "ember",
		file_sha256: "0".repeat(64),
		model: "muse-ember-1.0",
		self_check: selfCheck,
	});
	assert.equal(
		validateRun({
			...runBase,
			notes: provenance({ status: "passed", rounds: 0 }),
		}),
		false,
		"run provenance passed with 0 rounds must be invalid",
	);
	assert.equal(
		validateRun({
			...runBase,
			notes: provenance({ status: "passed", rounds: 1 }),
		}),
		true,
	);
	assert.equal(
		validateRun({
			...runBase,
			notes: provenance({ status: "unavailable", rounds: 2 }),
		}),
		false,
		"run provenance unavailable with positive rounds must be invalid",
	);
	assert.equal(
		validateRun({
			...runBase,
			notes: provenance({ status: "unavailable", rounds: 0 }),
		}),
		true,
	);
	await temporary(async (root) => {
		const file = join(root, "legacy.json");
		writeJson(file, baseNotes);
		const loaded = await loadNotesFile(file);
		assert.deepEqual(loaded.doc.self_check, {
			status: "unavailable",
			rounds: 0,
		});
	});
	await temporary((root) =>
		withEmber(root, [notesReply()], async ({ server, env }) => {
			const cli = entry("bin/foley.mjs");
			const { target, revision } = pinFixture(root);
			const fixed = pinFixture(root, "app-fixed");
			const recording = join(root, "recording.mp4");
			copyFileSync(clip, recording);
			const probe = join(root, "probe.json");
			writeJson(probe, {
				video: { accepted: false },
				audio: { accepted: false },
			});
			const notesFile = join(root, "notes.json");
			writeJson(notesFile, baseNotes);
			const child = startChild(
				[
					"--import",
					fixture("stages", "loopback-only.mjs"),
					cli,
					"run",
					"1",
					"--issue-url",
					"https://example.invalid/issues/1",
					"--fixture",
					"--recording",
					recording,
					"--target",
					target,
					"--revision",
					revision,
					"--fixed-target",
					fixed.target,
					"--app-origin",
					"http://127.0.0.1:1",
					"--runner",
					"node-test",
					"--case-budget",
					"100000",
					"--probe",
					probe,
					"--notes",
					notesFile,
					"--dry-run",
				],
				{ cwd: root, env },
			);
			try {
				const result = await child.done;
				// Hosts without unshare refuse later in preflight with
				// tool_absent; the legacy warning still prints before that.
				assert.ok(
					result.code === 0 ||
						(result.code === 2 && result.stderr.includes("tool_absent")),
					result.stderr,
				);
				assert.match(
					result.stderr,
					/warning: notes self-check unavailable in 0 round\(s\)/,
					result.stderr,
				);
				assert.equal(server.requests.length, 0);
			} finally {
				await child.stop();
			}
		}),
	);
});

test("TC-NOTES-30", { timeout: 120000 }, async () => {
	// F07: a sandbox setup failure (comma in the checkout path) is a typed
	// unavailable self-check and the notes are still written.
	await temporary((root) =>
		withEmber(
			root,
			[notesReply(), smokeReply(SMOKE_PASS)],
			async ({ server, env }) => {
				const { target } = pinCommaFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
					"--runner",
					"node-test",
				]);
				try {
					const result = await child.done;
					assert.equal(result.code, 0, result.stderr);
					assert.ok(existsSync(out), "notes must be written");
					const doc = readJson(out);
					assert.equal(doc.self_check?.status, "unavailable");
					assert.equal(doc.self_check?.rounds, 0);
					assert.equal(doc.app_notes, VALID_APP);
					assert.equal(server.requests.length, 2);
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-31", { timeout: 120000 }, async () => {
	// A smoke test with a tryImport-style dynamic import fallback is
	// refused before it runs, the static-only rule is fed back, and Ember
	// is re-asked. The dynamic candidate would pass if run, so `passed`
	// in 2 rounds proves the first round was refused, not executed.
	await temporary((root) =>
		withEmber(
			root,
			[notesReply(), smokeReply(SMOKE_DYNAMIC), smokeReply(SMOKE_PASS)],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
					"--runner",
					"node-test",
				]);
				try {
					const result = await child.done;
					assert.equal(result.code, 0, result.stderr);
					const doc = readJson(out);
					assert.equal(doc.self_check?.status, "passed");
					assert.equal(doc.self_check?.rounds, 2);
					assert.equal(doc.smoke_test, SMOKE_PASS);
					assert.equal(server.requests.length, 3);
					const secondSmoke = server.requests[2].body.messages;
					const feedback = secondSmoke[secondSmoke.length - 1].content;
					assert.ok(
						feedback.includes("static top-level import"),
						"feedback must name the static-only rule",
					);
					assert.ok(
						feedback.includes("dynamic import"),
						"feedback must mention dynamic import",
					);
					assert.ok(
						!feedback.includes("AssertionError"),
						"refusal feedback is the rule, not runner output",
					);
					const firstSmoke = server.requests[1].body.messages;
					const systemContent = firstSmoke[0].content;
					assert.ok(
						systemContent.includes("static top-level import") &&
							systemContent.includes("dynamic import"),
						"self-check request must tell Ember the static-only rule",
					);
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-32", { timeout: 120000 }, async () => {
	// A smoke test importing a path not named in test_notes is refused
	// with feedback naming the missing path; the rule counts as a round.
	await temporary((root) =>
		withEmber(
			root,
			[notesReply(), smokeReply(SMOKE_MISSING_PATH), smokeReply(SMOKE_PASS)],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
					"--runner",
					"node-test",
				]);
				try {
					const result = await child.done;
					assert.equal(result.code, 0, result.stderr);
					const doc = readJson(out);
					assert.equal(doc.self_check?.status, "passed");
					assert.equal(doc.self_check?.rounds, 2);
					assert.equal(doc.smoke_test, SMOKE_PASS);
					assert.equal(server.requests.length, 3);
					const secondSmoke = server.requests[2].body.messages;
					const feedback = secondSmoke[secondSmoke.length - 1].content;
					assert.ok(
						feedback.includes("./missing-not-in-notes.mjs"),
						"feedback must name the missing path",
					);
					assert.ok(
						feedback.includes("must appear in test_notes"),
						"feedback must state the notes rule",
					);
					assert.ok(
						!feedback.includes("ERR_MODULE_NOT_FOUND") &&
							!feedback.includes("Failed to resolve import"),
						"missing-path refusal is the rule, not an import error",
					);
				} finally {
					await child.stop();
				}
			},
		),
	);
});

test("TC-NOTES-33", { timeout: 120000 }, async () => {
	// A static-import smoke test whose paths are all in test_notes passes
	// in one round; builtins (node:) need not be named in the notes.
	await temporary((root) =>
		withEmber(
			root,
			[notesReply(), smokeReply(SMOKE_PASS)],
			async ({ server, env }) => {
				const { target } = pinFixture(root);
				const out = join(root, "generated-notes.json");
				const child = notesChild(root, env, [
					"--target",
					target,
					"--out",
					out,
					"--case-budget",
					"100000",
					"--runner",
					"node-test",
				]);
				try {
					const result = await child.done;
					assert.equal(result.code, 0, result.stderr);
					const doc = readJson(out);
					assert.equal(doc.self_check?.status, "passed");
					assert.equal(doc.self_check?.rounds, 1);
					assert.equal(doc.smoke_test, SMOKE_PASS);
					assert.equal(server.requests.length, 2);
					const smoke = server.requests[1].body.messages;
					assert.ok(
						!smoke[smoke.length - 1].content.includes(
							"must appear in test_notes",
						),
						"a passing first round carries no refusal feedback",
					);
				} finally {
					await child.stop();
				}
			},
		),
	);
});
