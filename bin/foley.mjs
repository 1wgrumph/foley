#!/usr/bin/env node
// Foley command line (DES-FOL-R13, R14, R15). Exit codes: 0 success or verified
// proof; 1 finished without a verified proof, or backlog interrupted; 2 refused
// (bad argument or missing prerequisite, before any model call); 3 error.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import {
	basename,
	dirname,
	isAbsolute,
	join,
	relative,
	resolve,
	sep,
} from "node:path";
import { parseArgs } from "node:util";
import { backlog } from "../src/backlog.mjs";
import { draftPr } from "../src/draft-pr.mjs";
import { callEmber, recordBaseline } from "../src/ember.mjs";
import {
	budget,
	CEILING,
	envelope,
	evaluate,
	HELD_OUT,
	heldOutIds,
	mergeReport,
	perIssueBudget,
	readOptional,
} from "../src/eval.mjs";
import { startLive } from "../src/live.mjs";
import { generateNotes, loadNotesFile, NOTES_CASE } from "../src/notes.mjs";
import { serveBuild } from "../src/prove.mjs";
import {
	checkRecording,
	identityOf,
	insideCwd,
	issueSpend,
	issueStages,
	lockRun,
	pairOptions,
	preflight,
	Refusal,
	runIssue,
} from "../src/run.mjs";
import { writeSpendSummary } from "../src/run-schema.mjs";
import { targetProfile } from "../src/target-profile.mjs";
import { renderReplay } from "../ui/render.mjs";

const HELP = `usage: foley <command> [options]

  run <issue> --issue-url URL --recording FILE --target DIR --revision SHA
      --app-origin URL --runner node-test|vitest --case-budget MICRO_USD
      [--fixed-target DIR] [--probe FILE] [--fixture] [--live] [--dry-run]
      [--notes FILE]
  run --pair <issue> --recording FILE --case-budget MICRO_USD
      [--probe FILE] [--live] [--dry-run] [--notes FILE]   (bug and fixed builds from
      fixtures/pairs/pairs.json and out/pairs/<issue>/)
  backlog <census.json> --target DIR --app-origin URL --runner NAME
      [--per-issue-usd USD | --case-budget MICRO_USD] [--budget-usd USD]
      [--fixed-target DIR] [--probe FILE] [--media-dir DIR] [--max-issues N]
      [--dry-run] [--notes FILE]
  eval [--labels FILE] [--budget-usd USD] [--max-issues N] [--dry-run]
      [--target DIR --app-origin URL --runner NAME and the backlog options]
      [--notes FILE]
  notes --target DIR --out FILE [--case-budget MICRO_USD] [--runner NAME]
      [--memory-mib MIB] [--live] [--dry-run]
      (Ember writes foley.notes/1 from the target checkout alone)
  spend [--dry-run]
  baseline <micro-usd>
  draft-pr <runDir>
  --version | help

Exit codes: 0 success or verified proof; 1 finished without a verified proof
or backlog interrupted; 2 refused before any model call; 3 error.`;

const OPTIONS = {
	"issue-url": { type: "string" },
	recording: { type: "string" },
	target: { type: "string" },
	revision: { type: "string" },
	"fixed-target": { type: "string" },
	"app-origin": { type: "string" },
	runner: { type: "string" },
	"case-budget": { type: "string" },
	probe: { type: "string" },
	fixture: { type: "boolean" },
	live: { type: "boolean" },
	"dry-run": { type: "boolean" },
	"media-dir": { type: "string" },
	"max-issues": { type: "string" },
	labels: { type: "string" },
	pair: { type: "string" },
	notes: { type: "string" },
	out: { type: "string" },
	"budget-usd": { type: "string" },
	"per-issue-usd": { type: "string" },
	"memory-mib": { type: "string" },
	version: { type: "boolean" },
};
const MEDIA_EXT = {
	"video/mp4": ".mp4",
	"video/quicktime": ".mov",
	"video/webm": ".webm",
};
const OUT = () => join(process.cwd(), "out");
const integer = (text) =>
	/^\d+$/.test(text ?? "") ? Number(text) : Number.NaN;
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

// A `--notes FILE` override, or null for the manifest. A bad file is a typed
// refusal before any model call; the refusal never quotes a rejected value.
async function loadNotesOverride(v) {
	if (v.notes === undefined) return null;
	return loadNotesFile(insideCwd(v.notes, "--notes"));
}

function withNotes(o, notes) {
	if (notes) {
		o.appNotes = notes.appNotes;
		o.testNotes = notes.testNotes;
		// F06: legacy notes without self_check are recorded as unavailable.
		const selfCheck = notes.doc.self_check ?? {
			status: "unavailable",
			rounds: 0,
		};
		o.notes = {
			source: "ember",
			file_sha256: notes.fileSha256,
			model: notes.model,
			// The notes' own revision, which may differ from the run's when
			// the notes were generated at the bug revision of a pair.
			target_revision: notes.doc.target_revision,
			self_check: selfCheck,
		};
	} else o.notes = { source: "manifest" };
	return o;
}

// A notes file whose self-check did not pass is still used, but the run says so.
function maybeWarn(notes) {
	if (!notes) return;
	const selfCheck = notes.doc.self_check ?? {
		status: "unavailable",
		rounds: 0,
	};
	if (selfCheck.status !== "passed") {
		console.warn(
			`warning: notes self-check ${selfCheck.status} in ${selfCheck.rounds} round(s); notes have not passed a smoke test`,
		);
	}
}

// The `--out FILE` of `foley notes`: it need not exist yet, but must stay
// inside the working directory. The parent is canonicalised, so an output
// under a symlinked cwd (for example /var on macOS) still resolves inside.
function outPath(text) {
	if (text === undefined || text === "")
		throw new Refusal("bad_argument", "--out is required");
	const cwd = realpathSync(process.cwd());
	const resolved = resolve(process.cwd(), text);
	let real = resolved;
	try {
		real = join(realpathSync(dirname(resolved)), basename(resolved));
	} catch {
		real = join(cwd, relative(process.cwd(), resolved));
	}
	const rel = relative(cwd, real);
	if (
		rel === ".." ||
		rel.startsWith(`..${"/"}`) ||
		isAbsolute(rel) ||
		rel === "" ||
		real.includes("\0")
	)
		throw new Refusal(
			"outside_working_tree",
			"--out is outside the working directory",
		);
	return real;
}

function common(v) {
	return {
		target: v.target,
		revision: v.revision,
		fixedTarget: v["fixed-target"],
		appOrigin: v["app-origin"],
		runner: v.runner,
		caseBudget: integer(v["case-budget"]),
		probe: v.probe,
	};
}

// A pair fixes the target, revision, runner, origin and issue URL itself.
const PAIR_FIXED = [
	"issue-url",
	"target",
	"revision",
	"fixed-target",
	"app-origin",
	"runner",
];

async function runOptions(issue, v) {
	// A bad notes file refuses before any model call, and before pair
	// resolution, so `run --pair --notes <bad>` names the notes file.
	const notes = await loadNotesOverride(v);
	maybeWarn(notes);
	if (v.pair === undefined) {
		if (!v["issue-url"] || !v.recording)
			throw new Refusal(
				"bad_argument",
				"--issue-url and --recording are required",
			);
		const o = preflight({
			...common(v),
			issue: integer(issue),
			issueUrl: v["issue-url"],
			recording: v.recording,
			fixture: v.fixture,
		});
		withNotes(o, notes);
		o.recordingSha256 = await checkRecording(o.recording);
		return o;
	}
	if (issue !== undefined || PAIR_FIXED.some((name) => v[name] !== undefined))
		throw new Refusal(
			"bad_argument",
			`--pair takes no issue and none of --${PAIR_FIXED.join(", --")}`,
		);
	if (!v.recording)
		throw new Refusal("bad_argument", "--recording is required");
	const pair = pairOptions(integer(v.pair));
	const o = preflight({
		...pair,
		caseBudget: integer(v["case-budget"]),
		probe: v.probe,
		recording: v.recording,
		fixture: v.fixture,
	});
	// The manifest's refused calls and memory stay; only the notes change.
	withNotes(o, notes);
	o.recordingSha256 = await checkRecording(o.recording);
	if (o.recordingSha256 !== pair.recordingSha256)
		throw new Refusal(
			"media_digest",
			`--recording is not pair ${pair.issue}'s recording`,
		);
	return o;
}

async function run([issue, ...extra], v) {
	if (extra.length) throw new Refusal("bad_argument", "run takes one issue");
	const o = await runOptions(issue, v);
	if (v["dry-run"]) {
		console.log(`dry run: issue ${o.issue} ready; no model call made`);
		return 0;
	}
	const unlock = await lockRun();
	let live;
	let page;
	const stop = async () => {
		await live?.close().catch(() => {});
		await page?.close().catch(() => {});
		await unlock();
		process.exit(143);
	};
	process.once("SIGTERM", stop);
	process.once("SIGINT", stop);
	try {
		if (v.live) {
			const runDir = join(OUT(), "runs", String(o.issue));
			await mkdir(runDir, { recursive: true });
			live = await startLive(runDir);
			console.log(`LIVE_URL=${live.origin}`);
		}
		if (o.pair) {
			page = await serveBuild(o.pageDirs[0]); // the bug build, on loopback
			o.appOrigin = page.origin;
		}
		const result = await runIssue(o);
		const patch = result.fix ? `, ${result.fix.status}` : "";
		console.log(
			`issue ${o.issue}: ${result.verdict}${patch} (out/runs/${o.issue}/)`,
		);
		return result.verdict === "proof_verified" ? 0 : 1;
	} finally {
		await live?.close().catch(() => {});
		await page?.close().catch(() => {});
		await unlock();
	}
}

// Media come from the census and are never fetched here: each must already sit
// in the media folder under its census digest, and is checked before use.
async function cachedMedia(candidate, dir) {
	const media = candidate.media?.[0];
	const ext = MEDIA_EXT[media?.media_type];
	if (!ext || !/^[0-9a-f]{64}$/.test(media?.sha256 ?? ""))
		throw new Refusal(
			"media_missing",
			`issue ${candidate.issue} has no usable media`,
		);
	const path = join(dir, `${media.sha256}${ext}`);
	if (!existsSync(path))
		throw new Refusal(
			"media_missing",
			`issue ${candidate.issue}: ${path} not found`,
		);
	// Confinement, then type, size and content, before the bytes are hashed.
	const real = insideCwd(path, `issue ${candidate.issue} media`);
	if ((await checkRecording(real)) !== media.sha256)
		throw new Refusal(
			"media_digest",
			`issue ${candidate.issue}: ${path} digest differs`,
		);
	return real;
}

// Envelopes are checked before anything else, including dry runs.
function envelopes(v, ceiling) {
	return {
		total: budget(v["budget-usd"], ceiling, "--budget-usd"),
		perIssue: perIssueBudget(v),
	};
}

async function runBacklog([censusPath, ...extra], v) {
	if (!censusPath || extra.length)
		throw new Refusal("bad_argument", "backlog takes one census file");
	const limits = envelopes(v, CEILING.backlog);
	const census = await readJson(insideCwd(censusPath, "census"));
	const population = (census.candidates ?? []).map((c) => c.issue);
	const result = await processCensus(census, v, { ...limits, population });
	if (result === null) return 0;
	console.log(
		`backlog ${result.status}: ${result.report.length} issues (out/backlog-report.json)`,
	);
	return result.status === "ok" ? 0 : 1;
}

// Runs the census through the stages under the run lock. Each issue's case budget
// is its per-issue limit capped by what the envelope has left for the population.
// Returns null for a dry run.
// biome-ignore lint/complexity/noExcessiveLinesPerFunction: linear sequence of media checks, lock and backlog call
async function processCensus(census, v, { total, perIssue, population }) {
	const mediaDir = insideCwd(v["media-dir"] ?? "media/cache", "--media-dir");
	const maxIssues =
		v["max-issues"] === undefined ? undefined : integer(v["max-issues"]);
	// A bad notes file refuses before any model call, including dry runs.
	const notes = await loadNotesOverride(v);
	maybeWarn(notes);
	const profile = targetProfile();
	const base = preflight({
		...common(v),
		caseBudget: perIssue,
		revision: census.target_revision,
		issue: 1,
		fixture: v.fixture,
		...profile,
	});
	// The manifest's refused calls and memory stay; only the notes change.
	withNotes(base, notes);
	const eligible = (census.candidates ?? []).filter(
		(c) => c.status === "eligible_not_attempted",
	);
	const profiles = new Map();
	for (const c of eligible.slice(0, maxIssues ?? eligible.length)) {
		const per = targetProfile(c.issue);
		if (notes) {
			per.appNotes = notes.appNotes;
			per.testNotes = notes.testNotes;
		}
		profiles.set(c.issue, per);
	}
	const recordings = new Map();
	for (const c of eligible.slice(0, maxIssues ?? eligible.length))
		recordings.set(c.issue, await cachedMedia(c, mediaDir));
	if (v["dry-run"]) {
		console.log(
			`dry run: ${eligible.length} eligible issues ready; no model call made`,
		);
		return null;
	}
	const caseBudget = envelope({ outDir: OUT(), population, total, perIssue });
	const unlock = await lockRun();
	const perIssueProfile = (issue) => {
		const per = profiles.get(issue) ?? targetProfile(issue);
		if (notes) {
			per.appNotes = notes.appNotes;
			per.testNotes = notes.testNotes;
		}
		return per;
	};
	const options = async (c) => ({
		...base,
		...perIssueProfile(c.issue),
		caseBudget: await caseBudget(c.issue),
		issue: c.issue,
		issueUrl: c.url,
		reportTitle: c.title,
		recording: recordings.get(c.issue) ?? (await cachedMedia(c, mediaDir)),
		recordingSha256: c.media?.[0]?.sha256,
	});
	try {
		const result = await backlog(census, {
			runRoot: join(OUT(), "runs"),
			stages: issueStages(options),
			identity: (c) =>
				identityOf({ ...base, recordingSha256: c.media?.[0]?.sha256 }),
			cost: (c) => issueSpend(c.issue),
			...(maxIssues !== undefined && { maxIssues }),
		});
		if (result.status === "resume_mismatch")
			throw new Refusal(
				"resume_mismatch",
				"a census issue was started with a different recording, revision, runner or fixture mode",
			);
		if (result.status === "refused_input")
			throw new Refusal(
				"bad_census",
				"census or saved backlog state is invalid",
			);
		return result;
	} finally {
		await unlock();
	}
}

// Evaluation subject: exactly the frozen held-out issues. New attempts run only
// with --target and a non-zero --max-issues, on held-out census rows only.
async function runEval(_, v) {
	// A bad notes file refuses even when this eval makes no new attempts.
	await loadNotesOverride(v);
	const limits = envelopes(v, CEILING.eval);
	const { ids, labels } = await heldOutIds(
		insideCwd(v.labels ?? HELD_OUT, "--labels"),
		process.cwd(),
	);
	const attempt = v.target !== undefined && v["max-issues"] !== "0";
	if (attempt) {
		const census = await readJson(insideCwd(labels.census, "census"));
		const held = new Set(ids);
		const selected = {
			...census,
			candidates: (census.candidates ?? []).filter((c) => held.has(c.issue)),
		};
		const before = await readOptional(join(OUT(), "backlog-report.json"), []);
		const result = await processCensus(selected, v, {
			...limits,
			population: ids,
		});
		if (result) await mergeReport(OUT(), before, result.report);
	}
	const report = await evaluate({
		outDir: OUT(),
		ids,
		labels,
		write: !v["dry-run"],
	});
	if (v["dry-run"]) {
		const { results: _rows, ...summary } = report;
		console.log(JSON.stringify(summary));
		return 0;
	}
	console.log("eval written to out/eval-report.json");
	return 0;
}

async function spend(_, v) {
	if (v["dry-run"]) {
		console.log("dry run: spend reads out/ledger.json and out/trace.jsonl");
		return 0;
	}
	try {
		const summary = await writeSpendSummary(OUT());
		console.log(JSON.stringify(summary));
		return 0;
	} catch (error) {
		console.error(`foley spend: ${error.message}`);
		return 3;
	}
}

async function baseline([amount]) {
	const value = integer(amount);
	if (!Number.isSafeInteger(value))
		throw new Refusal("bad_argument", "baseline takes integer micro-dollars");
	await recordBaseline(value);
	console.log(`baseline recorded: ${value} micro-USD`);
	return 0;
}

async function draftPrCommand([runDir, ...extra]) {
	if (!runDir || extra.length)
		throw new Refusal("bad_argument", "draft-pr takes one run folder");
	const dir = insideCwd(runDir, "<runDir>");
	const result = await draftPr(dir);
	// The static page the run left is core-proof inventory; the
	// draft-enabled copy is rendered beside it, never over it.
	await renderReplay(dir, "replay-draft.html");
	console.log(
		`draft pull request written to ${result.path} (with draft-enabled replay at replay-draft.html)`,
	);
	return 0;
}

// `foley notes`: Ember writes `foley.notes/1` from the target checkout alone.
// The flag `--live` is accepted for symmetry with `run`; the model
// configuration (FOLEY_OFFLINE / MODEL_API_KEY) decides test versus live.
async function notesCmd(extra, v) {
	if (extra.length)
		throw new Refusal("bad_argument", "notes takes no positional arguments");
	if (!v.target) throw new Refusal("bad_argument", "--target is required");
	const target = insideCwd(v.target, "--target");
	const out = outPath(v.out);
	const caseBudget =
		v["case-budget"] === undefined
			? CEILING.perIssue
			: integer(v["case-budget"]);
	if (
		!Number.isSafeInteger(caseBudget) ||
		caseBudget <= 0 ||
		caseBudget > CEILING.perIssue
	)
		throw new Refusal(
			"bad_argument",
			"--case-budget must be a positive integer of micro-dollars at most 400000",
		);
	if (v["dry-run"]) {
		console.log("dry run: notes ready; no model call made");
		return 0;
	}
	// No run lock: the ledger's own lock serialises spend, and `--out` is a
	// standalone file that no stage journal owns.
	const runner = v.runner ?? "node-test";
	// F04: an explicit --memory-mib overrides the profile default so the
	// smoke test can use the same limit prove uses for the checkout.
	let memoryMiB = null;
	if (v["memory-mib"] !== undefined) {
		memoryMiB = integer(v["memory-mib"]);
		if (!Number.isSafeInteger(memoryMiB) || memoryMiB < 256 || memoryMiB > 8192)
			throw new Refusal(
				"bad_argument",
				"--memory-mib must be a positive integer of MiB between 256 and 8192",
			);
	}
	let refusedTestCalls = [];
	let profile = null;
	try {
		profile = targetProfile();
	} catch (error) {
		// F03: only an absent manifest is optional. An invalid manifest means
		// the restrictions could not be validated, so never run a smoke test.
		if (error?.code !== "pair_missing") throw error;
		profile = null;
	}
	if (profile) {
		refusedTestCalls = profile.refusedTestCalls ?? [];
		memoryMiB ??= profile.memoryMiB ?? 256;
	} else {
		memoryMiB ??= 256;
	}
	const result = await generateNotes({
		targetDir: target,
		callEmber,
		caseId: NOTES_CASE,
		caseBudget,
		runner,
		refusedTestCalls,
		memoryMiB,
	});
	if (result.status === "ok") {
		await mkdir(dirname(out), { recursive: true });
		// Re-resolve the parent: a symlink component swapped in since
		// --out was checked must not carry the write outside the tree.
		const cwd = realpathSync(process.cwd());
		const parent = realpathSync(dirname(out));
		if (parent !== cwd && !parent.startsWith(cwd + sep))
			throw new Refusal(
				"outside_working_tree",
				"--out is outside the working directory",
			);
		const tmp = join(dirname(out), `.foley-notes-${randomUUID()}.tmp`);
		await writeFile(tmp, `${JSON.stringify(result.doc, null, 2)}\n`, {
			flag: "wx",
		});
		await rename(tmp, out);
		console.log(
			`notes written to ${out} (${result.doc.cost_micro_usd} micro-USD, ${result.doc.files_read.length} files read)`,
		);
		return 0;
	}
	if (result.status === "budget_refused") {
		const requests = result.requests ?? 0;
		if (requests === 0)
			throw new Refusal(
				"budget_refused",
				"notes case budget refused before any request was sent",
			);
		throw new Refusal(
			"budget_refused",
			`notes case budget exhausted after ${requests} request${requests === 1 ? "" : "s"} (${result.costMicroUsd ?? 0} micro-USD spent)`,
		);
	}
	throw new Error(`notes failed: ${result.status}`);
}

const COMMANDS = {
	run,
	backlog: runBacklog,
	eval: runEval,
	notes: notesCmd,
	spend,
	baseline,
	"draft-pr": draftPrCommand,
};

async function main(argv) {
	let parsed;
	try {
		parsed = parseArgs({
			args: argv,
			options: OPTIONS,
			allowPositionals: true,
			strict: true,
		});
	} catch (error) {
		throw new Refusal("bad_argument", error.message);
	}
	const { values, positionals } = parsed;
	if (values.version) {
		const pkg = JSON.parse(
			readFileSync(new URL("../package.json", import.meta.url)),
		);
		console.log(`foley ${pkg.version}`);
		return 0;
	}
	const [command, ...rest] = positionals;
	if (command === "help" || command === undefined) {
		console.log(HELP);
		return command ? 0 : 2;
	}
	if (!Object.hasOwn(COMMANDS, command))
		throw new Refusal("unknown_command", `${command}\n${HELP}`);
	return COMMANDS[command](rest, values);
}

try {
	process.exitCode = await main(process.argv.slice(2));
} catch (error) {
	if (error instanceof Refusal) {
		console.error(`foley: refused: ${error.message}`);
		process.exitCode = 2;
	} else {
		console.error(
			`foley: error: ${String(error?.message ?? error).split("\n")[0]}`,
		);
		process.exitCode = 3;
	}
}
