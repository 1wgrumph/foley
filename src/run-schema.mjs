// Shared run documents (DES-FOL-R14, R15), the spend summary (DES-FOL-R13) and the
// core-proof check. Validators return booleans; untrusted documents never throw.
import { createHash } from "node:crypto";
import { readFile, realpath, rename, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { hasCredentialShape, refusedCall } from "./text-safety.mjs";

export const ACTIONS = new Set([
	"click",
	"double_click",
	"drag",
	"move",
	"scroll",
	"type",
	"key_press",
	"wait",
	"screenshot",
	"pointer_click",
	"pointer_double_click",
	"pointer_move",
	"pointer_drag",
]);
// The reproduction browser's fixed viewport (CSS pixels, device scale factor 1).
// Pointer actions name integer pixels of it: 0 <= x < width, 0 <= y < height.
export const VIEWPORT = { width: 1280, height: 720 };
const POINTS = {
	pointer_click: ["x", "y"],
	pointer_double_click: ["x", "y"],
	pointer_move: ["x", "y"],
	pointer_drag: ["x", "y", "to_x", "to_y"],
};
const inside = (n, limit) => Number.isSafeInteger(n) && n >= 0 && n < limit;
// Whether a pointer action's coordinates are integers inside the viewport;
// true for an action that is not a pointer action.
export function validPointer(a) {
	return (POINTS[a.action] ?? []).every((field) =>
		inside(a[field], field.endsWith("y") ? VIEWPORT.height : VIEWPORT.width),
	);
}
export const STATUSES = new Set([
	"no_usable_media",
	"unsupported_device",
	"excluded_sensitive_or_security",
	"eligible_not_attempted",
	"attempted_miss",
	"failure_observed",
	"failing_test_no_control",
	"proof_verified",
]);
// The verdict after proof. A failing test kept without a fixed build is its own
// verdict: reproduced, with a failing test, and no fixed-build control.
export const verdictAfterProve = (prove) =>
	prove === "verified"
		? "proof_verified"
		: prove === "red_test"
			? "failing_test_no_control"
			: "failure_observed";
const STATES = new Set([
	"empty",
	"running",
	"error",
	"disconnected",
	"finished",
]);

const isObject = (v) =>
	v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v) => typeof v === "string" && v !== "";
const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
const isTime = (t) => typeof t === "number" && Number.isFinite(t) && t >= 0;
const optional = (v, check) => v === undefined || check(v);
const nullable = (v, check) => v === null || check(v);

// A relative path that stays inside the run folder (lexically; files are also
// resolved through symlinks where they are read).
export function insideRun(path) {
	if (!isText(path) || isAbsolute(path) || path.includes("\\")) return false;
	return path
		.split("/")
		.every((part) => part !== "" && part !== "." && part !== "..");
}

export function validStep(s, index) {
	return (
		isObject(s) &&
		s.order === index + 1 &&
		isTime(s.t_s) &&
		ACTIONS.has(s.action) &&
		typeof s.target === "string" &&
		validPointer(s) &&
		optional(s.selector, (v) => typeof v === "string") &&
		optional(s.value, (v) => typeof v === "string")
	);
}

const TEXT_LIMIT = 1024;
const isBounded = (v) => typeof v === "string" && v.length <= TEXT_LIMIT;
const isSelector = (v) => isText(v) && isBounded(v);
const isJsonScalar = (v) =>
	v === null ||
	isBounded(v) ||
	typeof v === "boolean" ||
	(typeof v === "number" && Number.isFinite(v));

// Predicate kinds with an independent page check (DES-FOL-R06, src/predicate.mjs).
// Each kind names its own fields; expected and observed must differ.
const PREDICATES = {
	visible_text: (p) =>
		isSelector(p.selector) &&
		isBounded(p.expected) &&
		isBounded(p.observed) &&
		p.expected.trim() !== p.observed.trim(),
	element_count: (p) =>
		isSelector(p.selector) && isCount(p.expected) && isCount(p.observed),
	console_error: (p) =>
		isSelector(p.message) &&
		typeof p.expected === "boolean" &&
		typeof p.observed === "boolean",
	canvas_state: (p) =>
		(p.source === "elements" || p.source === "appState") &&
		Array.isArray(p.path) &&
		p.path.length <= 32 &&
		p.path.every((key) => isSelector(key) || isCount(key)) &&
		isJsonScalar(p.expected) &&
		isJsonScalar(p.observed),
};

export function validPredicate(p) {
	return (
		isObject(p) &&
		Object.hasOwn(PREDICATES, p.kind) &&
		PREDICATES[p.kind](p) &&
		p.expected !== p.observed
	);
}

// Watch's uncertainty and narration-only facts (DES-FOL-R04): timestamped plain
// text, kept as data through steps, run, comment and replay.
const validEvidence = (list) =>
	Array.isArray(list) &&
	list.length <= 40 &&
	list.every(
		(e) =>
			isObject(e) &&
			typeof e.t_s === "number" &&
			Number.isFinite(e.t_s) &&
			e.t_s >= 0 &&
			e.t_s <= 120 &&
			isText(e.text) &&
			isBounded(e.text) &&
			!hasCredentialShape(e.text),
	);
const evidenceFields = (d) =>
	optional(d.uncertainty, validEvidence) &&
	optional(d.narration_evidence, validEvidence);

export function validateSteps(document) {
	if (!isObject(document) || document.schema !== "foley.steps/1") return false;
	const steps = document.steps;
	if (!Array.isArray(steps) || !steps.every(validStep)) return false;
	const ordered = steps.every((s, i) => i === 0 || steps[i - 1].t_s <= s.t_s);
	return (
		ordered &&
		nullable(document.predicate, validPredicate) &&
		evidenceFields(document) &&
		optional(document.mediaPath, (v) => v === "frames" || v === "video") &&
		// One credential filter over every string that is kept or sent on.
		!hasCredentialShape(JSON.stringify(document))
	);
}

function validReplay(r) {
	const shot = (s) =>
		isObject(s) &&
		insideRun(s.path) &&
		isTime(s.t_s) &&
		typeof s.action === "string";
	const bounded = (limit) => (v) => typeof v === "string" && v.length <= limit;
	// Model explanation text on an executed action (S4x): bounded plain strings.
	const explained = (e) =>
		e.type !== "action" ||
		(optional(e.observation, bounded(1024)) &&
			optional(e.reason, bounded(512)));
	const event = (e) =>
		isObject(e) && isText(e.type) && optional(e.t_s, isTime) && explained(e);
	return (
		isObject(r) &&
		Array.isArray(r.screenshots) &&
		r.screenshots.every(shot) &&
		Array.isArray(r.events) &&
		r.events.every(event)
	);
}

// The fix stage's record on the run document (src/fix.mjs): outcome, patch and
// retake files. A verified patch names its diff.
const FIX_STATUSES = new Set([
	"patch_verified",
	"patch_rejected",
	"refused_isolation",
]);
const RETAKE_STATUSES = new Set([
	"failure_gone",
	"shows_failure",
	"inconclusive",
	"page_build_failed",
	"unavailable",
	"unconfined",
	"browser_failed",
	"navigation_failed",
	"video_failed",
]);
const paths = (v) => Array.isArray(v) && v.length <= 200 && v.every(insideRun);
const validRetake = (r) =>
	isObject(r) &&
	RETAKE_STATUSES.has(r.status) &&
	insideRun(r.video) &&
	insideRun(r.replay) &&
	paths(r.screenshots);
const RETAKE_REJECTED_STATUSES = new Set(["shows_failure", "inconclusive"]);
const validRejectedRetake = (r) =>
	isObject(r) &&
	RETAKE_REJECTED_STATUSES.has(r.status) &&
	insideRun(r.video) &&
	insideRun(r.replay) &&
	paths(r.screenshots);
function validFix(f) {
	return (
		isObject(f) &&
		FIX_STATUSES.has(f.status) &&
		optional(f.reason, isText) &&
		optional(f.summary, (v) => isBounded(v) && !hasCredentialShape(v)) &&
		isCount(f.rounds) &&
		optional(f.patch, insideRun) &&
		optional(f.upstream, insideRun) &&
		optional(f.files, paths) &&
		optional(f.retake, validRetake) &&
		optional(
			f.rejected_retakes,
			(v) => Array.isArray(v) && v.length <= 3 && v.every(validRejectedRetake),
		) &&
		(f.status !== "patch_verified" ||
			(insideRun(f.patch) &&
				Array.isArray(f.files) &&
				f.files.length > 0 &&
				isText(f.summary) &&
				!hasCredentialShape(f.summary) &&
				isObject(f.retake) &&
				f.retake.status === "failure_gone"))
	);
}

/** The fix stage's files in a run folder, from its record on the run document. */
export const fixArtifacts = (fix) =>
	isObject(fix)
		? [
				"fix.json",
				fix.patch,
				fix.upstream,
				fix.retake?.video,
				fix.retake?.replay,
				...(fix.retake?.screenshots ?? []),
				...(Array.isArray(fix.rejected_retakes)
					? fix.rejected_retakes
					: []
				).flatMap((r) => [r?.video, r?.replay, ...(r?.screenshots ?? [])]),
			].filter(Boolean)
		: [];

// Which target notes the run used (wave 16): manifest notes, or a
// `foley.notes/1` file written by Ember. Ember runs name the file digest
// and the model; manifest runs carry neither.
const SHA256_HEX = /^[0-9a-f]{64}$/;
const SELF_CHECK_STATUSES = new Set(["passed", "failed", "unavailable"]);
// F06: status-specific rounds, matching src/notes.mjs validSelfCheck.
const isValidSelfCheck = (v) =>
	isObject(v) &&
	SELF_CHECK_STATUSES.has(v.status) &&
	Number.isSafeInteger(v.rounds) &&
	v.rounds >= 0 &&
	v.rounds <= 3 &&
	(v.status !== "passed" || v.rounds >= 1) &&
	(v.status !== "unavailable" || v.rounds === 0);
export function validNotes(notes) {
	if (!isObject(notes)) return false;
	if (notes.source === "manifest") {
		if (notes.file_sha256 !== undefined || notes.model !== undefined)
			return false;
		if (notes.self_check !== undefined) return false;
		return true;
	}
	if (notes.source !== "ember") return false;
	return (
		typeof notes.file_sha256 === "string" &&
		SHA256_HEX.test(notes.file_sha256) &&
		typeof notes.model === "string" &&
		notes.model !== "" &&
		(notes.self_check === undefined || isValidSelfCheck(notes.self_check)) &&
		!hasCredentialShape(JSON.stringify(notes))
	);
}

export function validateRun(run) {
	if (!isObject(run) || run.schema !== "foley.run/1") return false;
	const anchor = (a) =>
		isObject(a) &&
		insideRun(a.file) &&
		Number.isSafeInteger(a.line) &&
		a.line >= 1;
	const test = (t) => isObject(t) && insideRun(t.path) && isText(t.verdict);
	return (
		Number.isSafeInteger(run.issue) &&
		run.issue > 0 &&
		isText(run.issue_url) &&
		isText(run.target_revision) &&
		typeof run.fixture === "boolean" &&
		STATES.has(run.state) &&
		nullable(run.recording, insideRun) &&
		Array.isArray(run.steps) &&
		run.steps.every(validStep) &&
		nullable(run.predicate, validPredicate) &&
		evidenceFields(run) &&
		Array.isArray(run.anchors) &&
		run.anchors.every(anchor) &&
		validReplay(run.replay) &&
		nullable(run.test, test) &&
		nullable(run.verdict, (v) => STATUSES.has(v)) &&
		isCount(run.cost_micro_usd) &&
		nullable(run.error, (v) => typeof v === "string") &&
		optional(run.fix, validFix) &&
		optional(run.notes, validNotes)
	);
}

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

async function readLines(path) {
	let text;
	try {
		text = await readFile(path, "utf8");
	} catch (error) {
		if (error.code === "ENOENT") return [];
		throw error;
	}
	return text
		.split("\n")
		.filter(Boolean)
		.map((line) => JSON.parse(line));
}

// Sums event deltas (never running totals) and refuses to write when the trace does
// not reconcile with the ledger. Stage comes from the event, then stage-spend.jsonl;
// unattributed amounts count in the totals only.
export async function writeSpendSummary(outDir) {
	const ledger = JSON.parse(
		await readFile(join(outDir, "ledger.json"), "utf8"),
	);
	const events = await readLines(join(outDir, "trace.jsonl"));
	const attribution = new Map(
		(await readLines(join(outDir, "stage-spend.jsonl"))).map((e) => [
			e.callId,
			e.stage,
		]),
	);
	const sum = (field) => events.reduce((s, e) => s + (e[field] ?? 0), 0);
	const settled = sum("cost_micro_usd");
	const booked = sum("booked_micro_usd");
	const baselines = events.filter((e) => e.type === "baseline");
	const ledgerBooked = ledger.open.reduce((s, o) => s + o.upperBound, 0);
	const reconciles =
		settled === ledger.settled &&
		booked === ledgerBooked &&
		baselines.length === (ledger.baseline === null ? 0 : 1) &&
		(ledger.baseline === null ||
			baselines[0].baseline_micro_usd === ledger.baseline);
	if (!reconciles)
		throw new Error("ledger and trace do not reconcile; summary not written");
	const per_stage = {};
	for (const e of events) {
		const amount = (e.cost_micro_usd ?? 0) + (e.booked_micro_usd ?? 0);
		const stage = e.stage ?? attribution.get(e.callId);
		if (amount && stage) per_stage[stage] = (per_stage[stage] ?? 0) + amount;
	}
	const baseline = ledger.baseline ?? 0;
	const summary = {
		baseline,
		settled,
		booked,
		total: baseline + settled + booked,
		per_stage,
	};
	const path = join(outDir, "spend-summary.json");
	await writeFile(`${path}.tmp`, `${JSON.stringify(summary, null, 2)}\n`);
	await rename(`${path}.tmp`, path);
	return summary;
}

const MANIFEST_FILES = new Set(["core-proof.json", "artifact-trace.jsonl"]);
const readJsonFile = async (path) => JSON.parse(await readFile(path, "utf8"));

/**
 * The complete artifact inventory of a run folder: what each recorded stage
 * must have left, plus the report, run document and static page. Shared by the
 * pipeline's finalization and checkCoreProof.
 */
export function requiredArtifacts(run, stages, replay) {
	const has = (name) => Object.hasOwn(stages ?? {}, name);
	return [
		...new Set(
			[
				run?.recording,
				stages?.watch === "ok" && "steps.json",
				has("locate") && "anchors.json",
				has("repro") && "replay.json",
				...(has("repro")
					? (replay?.screenshots ?? []).map((s) => s?.path)
					: []),
				has("prove") && "proof.json",
				run?.test?.path,
				...fixArtifacts(run?.fix),
				"comment.md",
				"run.json",
				"replay.html",
			].filter(Boolean),
		),
	].sort();
}

const exitOf = (result) => result?.exitCode;

// A verified proof: every stage passed, the browser observed the failure on the
// bug build and the fixed build did not show it too, and the accepted test,
// run again without the model, failed on the bug build and passed on the fixed
// build. Both exits must be recorded. A kept test must not use a call that the
// input rule recorded with it refuses. A locate miss is allowed: anchors are a
// hint for the reader and no part of the proof.
function verifiedSemantics(manifest, run, replay, proof, test) {
	const st = manifest.stages ?? {};
	const rerun = proof?.rerun_without_ember;
	const bug = exitOf(rerun?.bug);
	const fixed = exitOf(rerun?.fixed);
	const refused = proof?.input_rule?.refused_calls;
	return (
		replay?.fixed_build_shows_failure !== true &&
		(proof?.input_rule === undefined ||
			(Array.isArray(refused) &&
				refused.every((call) => typeof call === "string") &&
				typeof test === "string" &&
				!refusedCall(test, refused))) &&
		st.watch === "ok" &&
		["ok", "miss"].includes(st.locate) &&
		st.repro === "reproduced" &&
		st.prove === "verified" &&
		st.report === "ok" &&
		validateRun(run) &&
		isObject(run.predicate) &&
		// A run document that records its own stages must agree with the manifest.
		(run.stages === undefined ||
			JSON.stringify(run.stages) === JSON.stringify(st)) &&
		run.state === "finished" &&
		run.verdict === "proof_verified" &&
		run.test?.verdict === "verified" &&
		replay?.observed === true &&
		proof?.status === "verified" &&
		proof.path === run.test.path &&
		Number.isSafeInteger(bug) &&
		bug !== 0 &&
		fixed === 0
	);
}

const samePredicate = (a, b) =>
	typeof a === "string" && typeof b === "string"
		? a.trim() === b.trim()
		: a === b;

// A step failed in the retake when its scripted action errored, was dropped,
// or was blocked as a step (it carries the action). A page request the
// origin lock refused is recorded without an action and is incidental
// only when the original reproduction recorded the same refusal (reason
// and detail); any refusal only in the retake could be what makes the
// predicate read as expected, so it makes the retake inconclusive.
const isRetakeStepFailure = (event) =>
	event?.type === "action_error" ||
	event?.type === "dropped_action" ||
	(event?.type === "blocked" && event.action !== undefined);
const isActionlessBlocked = (event) =>
	event?.type === "blocked" && event.action === undefined;
// Reason and detail of an origin-lock refusal (origin, websocket or
// download); downloads record no detail.
const blockedKey = (event) =>
	`${event?.reason ?? ""}\x00${event?.detail ?? ""}`;
// The original reproduction's actionless refusals as keys; empty when it
// recorded none. Accepts the events array or the replay document itself.
const baselineBlockedKeys = (baseline) => {
	const events = Array.isArray(baseline)
		? baseline
		: isObject(baseline) && Array.isArray(baseline.events)
			? baseline.events
			: [];
	return new Set(events.filter(isActionlessBlocked).map(blockedKey));
};

const retakeAvailable = (attempt) =>
	attempt?.predicate_available !== undefined
		? attempt.predicate_available === true
		: attempt?.predicate_value !== undefined &&
			attempt.predicate_value !== "unavailable";

/**
 * The retake evidence both live acceptance and the core-proof check share:
 * the failure is gone, the observation was available, the stored value is
 * the expected JSON scalar exactly (null included), and no scripted step
 * failed. An actionless blocked event is incidental only when baseline
 * (the original reproduction's events or replay document) recorded the
 * same reason and detail. When a fix record is given, it must agree
 * with the replay.
 */
export function retakeEvidenceOk(replay, predicate, fixRetake, baseline) {
	if (!isObject(replay) || !isObject(predicate)) return false;
	const last = replay?.attempts?.at(-1);
	if (!last) return false;
	if (replay.observed !== false || last.observed_before) return false;
	if (!Array.isArray(replay.events) || replay.events.some(isRetakeStepFailure))
		return false;
	const retakeBlocked = replay.events.filter(isActionlessBlocked);
	if (retakeBlocked.length) {
		const known = baselineBlockedKeys(baseline);
		if (retakeBlocked.some((event) => !known.has(blockedKey(event))))
			return false;
	}
	if (!retakeAvailable(last)) return false;
	if (!samePredicate(last.predicate_value, predicate.expected)) return false;
	if (fixRetake !== undefined) {
		if (!retakeAvailable(fixRetake)) return false;
		if (!samePredicate(fixRetake.predicate_value, last.predicate_value))
			return false;
	}
	return true;
}

// True unless the run claims a verified patch that its records do not show:
// a kept test, and an accepted round with the kept test passing twice on the
// bug build with the patch, the nearby tests passing, and a retake where the
// failure is gone, backed by the stage manifest and the retake replay.
async function supportedPatch(run, fix, proof, runDir, baseline) {
	// Manifest, summary and fix record agree in both directions.
	if (run.fix?.status !== "patch_verified")
		return proof?.stages?.fix !== "patch_verified";
	if (proof?.stages?.fix !== "patch_verified") return false;
	const round = fix?.rounds?.at(-1);
	const retake = round?.retake?.status;
	const files = fix?.files;
	const changed =
		Array.isArray(files) &&
		files.length > 0 &&
		files.every(
			(file) =>
				typeof file?.path === "string" &&
				typeof file?.sha256_before === "string" &&
				typeof file?.sha256_after === "string" &&
				file.sha256_before !== file.sha256_after,
		) &&
		Array.isArray(run.fix.files) &&
		JSON.stringify([...run.fix.files].sort()) ===
			JSON.stringify(files.map((file) => file.path).sort());
	const agreed =
		retake === "failure_gone" &&
		run.fix.retake?.status === "failure_gone" &&
		round?.retake?.video === run.fix.retake.video &&
		round?.retake?.replay === run.fix.retake.replay &&
		JSON.stringify(round?.retake?.screenshots) ===
			JSON.stringify(run.fix.retake.screenshots);
	let replayOk = false;
	if (agreed && insideRun(run.fix.retake.replay)) {
		try {
			const retakeReplay = JSON.parse(
				await readFile(join(runDir, run.fix.retake.replay), "utf8"),
			);
			replayOk = retakeEvidenceOk(
				retakeReplay,
				run.predicate,
				round.retake,
				baseline,
			);
		} catch {
			replayOk = false;
		}
	}
	return (
		isObject(run.test) &&
		fix?.status === "patch_verified" &&
		fix.patch === run.fix.patch &&
		round?.kind === "patch" &&
		round.reason === "accepted" &&
		Array.isArray(round.kept_test) &&
		round.kept_test.length === 2 &&
		round.kept_test.every((r) => r?.exitCode === 0) &&
		Array.isArray(round.nearby?.files) &&
		(round.nearby.files.length === 0 || round.nearby.exitCode === 0) &&
		changed &&
		replayOk
	);
}

async function sameDigest(root, runDir, path, digest) {
	try {
		const real = await realpath(join(runDir, path));
		const rel = relative(root, real);
		if (rel.startsWith(`..${sep}`) || rel === ".." || isAbsolute(rel))
			return false;
		return sha256(await readFile(real)) === digest;
	} catch {
		return false;
	}
}

// The reproduction, proof and fix records of a run folder; null when absent.
const stageRecords = (runDir) =>
	Promise.all(
		["replay.json", "proof.json", "fix.json"].map((name) =>
			readJsonFile(join(runDir, name)).catch(() => null),
		),
	);

/**
 * ok only for a complete verified proof: the manifest lists exactly the required
 * inventory, the trace covers exactly that inventory once, every file inside the
 * run folder (after symlinks) matches its digest, the run document's identity
 * matches the manifest, and the stage, predicate and runner results verify.
 * digest_mismatch: a listed file is missing or changed. incomplete: the inventory
 * or trace is not exact. not_verified: consistent record of a non-proof outcome.
 * patch_unsupported: the run claims a verified patch that fix.json does not
 * support.
 */
export async function checkCoreProof(runDir) {
	let proof;
	let events;
	try {
		proof = await readJsonFile(join(runDir, "core-proof.json"));
		events = (await readLines(join(runDir, "artifact-trace.jsonl"))).filter(
			(e) => e?.type === "artifact",
		);
	} catch {
		return { status: "invalid" };
	}
	const entries = isObject(proof?.artifacts)
		? Object.entries(proof.artifacts)
		: [];
	if (proof?.schema !== "foley.core-proof/1" || entries.length === 0)
		return { status: "invalid" };
	// A pair run binds its bug and fix commits in both the run and the manifest.
	const run = await readJsonFile(join(runDir, "run.json")).catch(() => null);
	if (
		run === null ||
		JSON.stringify(proof.pair ?? null) !== JSON.stringify(run?.pair ?? null)
	)
		return { status: "invalid" };
	// Validate the run document before inventory construction: a malformed
	// rejected_retakes must be a typed invalid, not a thrown error.
	if (!validateRun(run)) return { status: "invalid" };
	const root = await realpath(runDir);
	const traced = new Map(events.map((e) => [e.path, e.sha256]));
	for (const [path, digest] of entries) {
		if (!insideRun(path) || MANIFEST_FILES.has(path))
			return { status: "digest_mismatch" };
		if (!(await sameDigest(root, runDir, path, digest)))
			return { status: "digest_mismatch" };
	}
	const [replay, report, fixRecord] = await stageRecords(runDir);
	const listed = entries.map(([path]) => path).sort();
	const required = requiredArtifacts(run, proof.stages, replay);
	const exact =
		events.length === traced.size &&
		traced.size === listed.length &&
		entries.every(([path, digest]) => traced.get(path) === digest) &&
		JSON.stringify(listed) === JSON.stringify(required);
	if (!exact) return { status: "incomplete" };
	if (!(await supportedPatch(run, fixRecord, proof, runDir, replay)))
		return { status: "patch_unsupported" };
	const identity =
		run?.issue_url === proof.issue_url &&
		run?.target_revision === proof.target_revision &&
		run?.fixture === proof.fixture;
	const test = insideRun(run?.test?.path)
		? await readFile(join(runDir, run.test.path), "utf8").catch(() => null)
		: null;
	if (!identity || !verifiedSemantics(proof, run, replay, report, test))
		return { status: "not_verified" };
	return { status: "ok", fixture: proof.fixture === true };
}
