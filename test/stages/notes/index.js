// Ember-generated notes (wave 16): the `foley notes` command, `--notes` on
// runs, and run-document provenance. All entry points are the CLI
// (`bin/foley.mjs`); recorded replies come from the fake server.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
	archive,
	clip,
	entry,
	fixture,
	modelReply,
	pinFixture,
	product,
	proofCode,
	readJson,
	rightFix,
	startChild,
	temporary,
	withApps,
	withEmber,
	writeJson,
} from "../support.mjs";

const VALID_APP =
	"Tools: H hand, V selection, R rectangle, K laser pointer. Hints: click to start a line, drag for a single line, Escape finishes the line.";
const VALID_TEST =
	"Render with render(React.createElement(Excalidraw, { handleKeyboardGlobally: true })). Drive via Keyboard and Pointer from test helpers; dialogs render in portals, so query document.";
const notesReply = () =>
	modelReply({ app_notes: VALID_APP, test_notes: VALID_TEST });

// Split literals avoid a key-shaped literal in committed source.
const credential = ["ghp_", "A".repeat(24)].join("");
const homePath = ["/", "Users/", "someuser", "/file.txt"].join("");

function notesChild(root, env, extra) {
	const cli = entry("bin/foley.mjs");
	return startChild(
		[
			"--import",
			fixture("stages", "loopback-only.mjs"),
			cli,
			"notes",
			...extra,
		],
		{ cwd: root, env },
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
