#!/usr/bin/env node
// Writes the publishable prompt and token trace of one finished run.
//   node tools/export-trace.mjs <issue> <out-dir> [label] [run-dir]
// Reads out/runs/<issue>/ (or run-dir) and the call records of that run only (run.json
// lists them), so the trace and the run folder are the same run. Requests come
// from out/prompts/, where media are already digests. Check the result with
// tools/check-public.mjs before committing it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hasCredentialShape } from "../src/text-safety.mjs";

const [issue, outDir, label = "", runDirArg] = process.argv.slice(2);
if (!/^\d+$/.test(issue ?? "") || !outDir) {
	console.error("usage: export-trace.mjs <issue> <out-dir> [label] [run-dir]");
	process.exit(2);
}
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const runDir = runDirArg ?? join("out", "runs", issue);
const run = readJson(join(runDir, "run.json"));
const events = new Map(
	readFileSync(join("out", "trace.jsonl"), "utf8")
		.split("\n")
		.filter(Boolean)
		.map((line) => JSON.parse(line))
		.filter((e) => e.type === "request" && e.callId)
		.map((e) => [e.callId, e]),
);
const TOKENS = [
	"input_tokens",
	"cached_input_tokens",
	"output_tokens",
	"reasoning_tokens",
	"cost_micro_usd",
];
const exportableRequest = (path) => {
	const request = readJson(path);
	return hasCredentialShape(JSON.stringify(request))
		? { withheld: true }
		: request;
};
const calls = run.model_calls.map((call, i) => {
	const event = events.get(call.callIds[0]);
	return {
		n: i + 1,
		stage: call.stage,
		...(call.round !== undefined && { round: call.round }),
		outcome: call.status,
		request_digest: event.request_digest,
		...Object.fromEntries(TOKENS.map((f) => [f, event[f] ?? 0])),
		request: exportableRequest(
			join("out", "prompts", `${event.request_digest}.json`),
		),
	};
});
const total = (field) => calls.reduce((sum, call) => sum + call[field], 0);
const replay = readJson(join(runDir, "replay.json"));
const proof = readJson(join(runDir, "proof.json"));
const write = (name, value) =>
	writeFileSync(join(outDir, name), `${JSON.stringify(value, null, "\t")}\n`);
mkdirSync(outDir, { recursive: true });
// In the summary the uncached count is named `uncached_input_tokens`; the
// per-call records in calls.json keep `input_tokens` for the same count.
const uncached = total("input_tokens");
const cached = total("cached_input_tokens");
write("summary.json", {
	schema: "foley.trace/1",
	issue: run.issue,
	run: label,
	verdict: run.verdict,
	...(run.fix?.status && { fix_status: run.fix.status }),
	model: "muse-ember-1.0",
	calls: calls.length,
	uncached_input_tokens: uncached,
	cached_input_tokens: cached,
	total_input_tokens: uncached + cached,
	output_tokens: total("output_tokens"),
	reasoning_tokens: total("reasoning_tokens"),
	cost_micro_usd: total("cost_micro_usd"),
	case_cost_micro_usd: run.case_cost_micro_usd,
	redaction:
		"No key; images and media appear only as SHA-256 digests; no local paths.",
});
write("calls.json", calls);
// A credential-shaped diff is withheld, never exported.
const withheldDiff = "diff withheld (credential shape)";
const exportableDiff = (path) => {
	const text = readFileSync(join(runDir, path), "utf8");
	return hasCredentialShape(text) ? withheldDiff : text;
};
const exportableFix = (record) =>
	hasCredentialShape(JSON.stringify(record))
		? { status: record.status, withheld: true }
		: record;
write("replies.json", {
	note: "Foley keeps each reply only as its validated record: Watch as steps.json, reproduction as the actions, observations and reasons it executed, proof as the accepted test and the runner results. Raw reply text is not stored.",
	watch_steps: readJson(join(runDir, "steps.json")),
	reproduction: {
		status: replay.status,
		attempts: replay.attempts,
		fixed_build_shows_failure: replay.fixed_build_shows_failure,
		reproduced_steps: replay.reproduced_steps,
		events: replay.events,
	},
	proof: {
		...proof,
		// The scratch folder of each attempt is a local path and is left out.
		attempts: (proof.attempts ?? []).map(
			({ sandboxPath: _local, ...attempt }) => attempt,
		),
		...(run.test && {
			test: readFileSync(join(runDir, run.test.path), "utf8"),
		}),
	},
	// The fix stage as fix.json records it: each turn's checks and, for a kept
	// patch, its edits, its diff and the upstream change of the same files.
	// A credential-shaped record or diff is withheld, never exported.
	...(run.fix && {
		fix: {
			...exportableFix(readJson(join(runDir, "fix.json"))),
			...(run.fix.patch && {
				patch_diff: exportableDiff(run.fix.patch),
			}),
			...(run.fix.upstream && {
				upstream_diff: exportableDiff(run.fix.upstream),
			}),
		},
	}),
});
console.log(
	`trace written: ${outDir} (${calls.length} calls, ${total("cost_micro_usd")} micro-USD)`,
);
