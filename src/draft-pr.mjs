// Draft pull request for one verified run (wave 16). Foley turns a finished
// run folder on which Ember's patch passed the kept test twice, the nearby
// tests and the retake (fix.status patch_verified) into <runDir>/upstream/:
// PULL_REQUEST.md for a person to review and changes.patch, one unified diff
// applicable with `git apply` at the run's target revision, containing
// Ember's source change and the kept test file. No network is used and
// nothing is posted; the draft is only written for a person to review.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { Refusal } from "./run.mjs";
import { checkCoreProof, insideRun, validateRun } from "./run-schema.mjs";
import { hasCredentialShape } from "./text-safety.mjs";

const DISCLOSURE =
	"Written by Muse Ember 1.0 through Foley and checked by Foley's own runs; not reviewed by a person.";
const HOME_PATH = /(?:\/home\/|\/Users\/|[A-Za-z]:\\Users\\)[A-Za-z0-9_.-]+/;

export const hasHomePath = (text) =>
	typeof text === "string" && HOME_PATH.test(text);

// Untrusted text is shown only inside code spans, so it is never rendered as
// Markdown markup. The fence outruns any backtick run in the text.
function code(value) {
	const text = String(value).replace(/[\r\n]+/g, " ");
	const longest = Math.max(
		0,
		...(text.match(/`+/g) ?? []).map((r) => r.length),
	);
	const fence = "`".repeat(longest + 1);
	// Plain inline code: no inner spaces unless the text itself starts or
	// ends with a backtick, where the padding keeps the fence clear.
	if (text.startsWith("`") || text.endsWith("`"))
		return `${fence} ${text} ${fence}`;
	return `${fence}${text}${fence}`;
}

const oneLine = (value) =>
	String(value ?? "")
		.replace(/[\r\n]+/g, " ")
		.trim()
		.slice(0, 300);

async function rootOf(runDir) {
	if (typeof runDir !== "string" || runDir === "")
		throw new Refusal("bad_argument", "draft-pr takes one run folder");
	try {
		return await realpath(runDir);
	} catch {
		throw new Refusal("invalid_run", `run folder not found: ${runDir}`);
	}
}

// A run file by its recorded relative name, confined to the run folder.
async function readConfined(root, name, missing) {
	if (!insideRun(name))
		throw new Refusal(
			"invalid_run",
			`run file outside the run folder: ${name}`,
		);
	let real;
	try {
		real = await realpath(join(root, name));
	} catch {
		throw new Refusal("invalid_run", missing ?? `run file not found: ${name}`);
	}
	if (real !== root && !real.startsWith(root + sep))
		throw new Refusal(
			"invalid_run",
			`run file outside the run folder: ${name}`,
		);
	try {
		return await readFile(real, "utf8");
	} catch {
		throw new Refusal("invalid_run", missing ?? `run file not found: ${name}`);
	}
}

// Stage detail files shape the wording but are never required: a missing or
// unreadable one falls back to the patch_verified record alone.
async function readOptionalJson(root, name) {
	if (!insideRun(name)) return null;
	let real;
	try {
		real = await realpath(join(root, name));
	} catch {
		return null;
	}
	if (real !== root && !real.startsWith(root + sep)) return null;
	try {
		return JSON.parse(await readFile(real, "utf8"));
	} catch {
		return null;
	}
}

async function manifestTitle(relative, issue, issueUrl) {
	try {
		const doc = JSON.parse(
			await readFile(new URL(relative, import.meta.url), "utf8"),
		);
		const rows = doc.candidates ?? doc.pairs ?? [];
		const hit = rows.find(
			(row) =>
				row?.issue === issue &&
				typeof row.title === "string" &&
				row.title.trim() !== "" &&
				// A row whose recorded URL differs is a different repository's
				// issue with a colliding number; only a row bound to the
				// run's own issue URL (or to no URL at all) may lend its title.
				(typeof row?.url !== "string" || row.url === issueUrl),
		);
		return hit ? oneLine(hit.title) : undefined;
	} catch {
		return undefined;
	}
}

// The issue title, from the run itself when it carries one, otherwise from
// the local census or pair manifest bound to the run's issue URL; never
// from the network.
async function issueTitle(run) {
	const direct = [run.title, run.issue_title, run.reportTitle].find(
		(value) => typeof value === "string" && value.trim() !== "",
	);
	if (direct) return oneLine(direct);
	const census = await manifestTitle(
		"../fixtures/census/census.json",
		run.issue,
		run.issue_url,
	);
	if (census) return census;
	const pair = await manifestTitle(
		"../fixtures/pairs/pairs.json",
		run.issue,
		run.issue_url,
	);
	if (pair) return pair;
	return `Issue #${run.issue}`;
}

function assertionLines(testText) {
	return String(testText)
		.split("\n")
		.filter((entry) => /assert\.|expect\(/.test(entry))
		.map((entry) => entry.trim().slice(0, 200));
}

function testParagraph(run, testText) {
	const path = code(run.test.path);
	const lines = assertionLines(testText);
	if (lines.length === 1)
		return `Adds ${path}, which asserts ${code(lines[0])}.`;
	if (lines.length > 1 && lines.length <= 3) {
		const spans = lines.map(code).join(", then ");
		return `Adds ${path}, which asserts ${spans}. The last assertion shows the fix.`;
	}
	if (lines.length > 3)
		return `Adds ${path}, which asserts ${code(lines[lines.length - 1])}.`;
	const expected = run.predicate?.expected;
	if (expected !== undefined)
		return `Adds ${path}, which drives the recorded steps through the page and asserts the page check reads ${code(JSON.stringify(expected))}.`;
	return `Adds ${path}, which drives the recorded steps through the page.`;
}

const lastPatchRound = (fixRecord) =>
	(fixRecord?.rounds ?? []).findLast((round) => round?.kind === "patch");

function rejectedCount(run, fixRecord) {
	if (Array.isArray(run.fix?.rejected_retakes))
		return run.fix.rejected_retakes.length;
	return (fixRecord?.rounds ?? []).filter(
		(round) =>
			round?.reason === "retake_shows_failure" ||
			round?.reason === "retake_inconclusive" ||
			round?.retake?.status === "shows_failure" ||
			round?.retake?.status === "inconclusive",
	).length;
}

function checkItems(run, proof, fixRecord) {
	const items = [];
	const bugExit = proof?.rerun_without_ember?.bug?.exitCode;
	items.push(
		Number.isSafeInteger(bugExit)
			? bugExit !== 0
				? `The test failed on the bug build (bug-build exit ${bugExit}).`
				: "The test passed on the bug build."
			: "The bug-build result was not recorded.",
	);
	const last = lastPatchRound(fixRecord);
	const kept = last?.kept_test;
	if (!Array.isArray(kept) || kept.length === 0) {
		items.push("The kept-test results were not recorded.");
	} else {
		const passed = kept.filter((row) => row?.exitCode === 0).length;
		items.push(
			passed === kept.length
				? `It passed twice on the patched build (${kept.length} patched-build test runs passed).`
				: `It did not pass on the patched build (${passed} of ${kept.length} runs passed).`,
		);
	}
	const nearby = last?.nearby;
	if (nearby === undefined || nearby === null) {
		items.push("The nearby-test results were not recorded.");
	} else {
		const passing = Array.isArray(nearby.files) ? nearby.files : [];
		const excluded = Array.isArray(nearby.failing_on_bug_build)
			? nearby.failing_on_bug_build
			: [];
		const parts = [];
		if (passing.length)
			parts.push(
				nearby.exitCode === 0
					? `The nearby tests passed (${passing.length} ${passing.length === 1 ? "file" : "files"}).`
					: `The nearby tests did not pass (${passing.length} ${passing.length === 1 ? "file" : "files"}, exit ${nearby.exitCode}).`,
			);
		if (excluded.length)
			parts.push(
				`${excluded.length} nearby ${excluded.length === 1 ? "test" : "tests"} ${excluded.length === 1 ? "was" : "were"} excluded because ${excluded.length === 1 ? "it" : "they"} already failed on the bug build.`,
			);
		items.push(parts.length ? parts.join(" ") : "No nearby tests were found.");
	}
	const expected = run.predicate?.expected;
	const value = last?.retake?.predicate_value;
	const retakeGone = last?.retake?.status === "failure_gone";
	if (expected !== undefined) {
		if (!retakeGone) {
			items.push("The retake result was not recorded.");
		} else {
			const shown =
				value !== undefined &&
				(JSON.stringify(value) !== JSON.stringify(expected) ||
					value !== expected)
					? `The retake replayed the reporter's steps on the patched build and the page check read ${code(JSON.stringify(value))}; the expected value was ${code(JSON.stringify(expected))}.`
					: `The retake replayed the reporter's steps on the patched build and the page check read ${code(JSON.stringify(value ?? expected))}, the expected value.`;
			items.push(shown);
		}
	} else if (retakeGone) {
		items.push(
			"The retake replayed the reporter's steps on the patched build and the failure was gone.",
		);
	} else {
		items.push("The retake result was not recorded.");
	}
	const rejected = rejectedCount(run, fixRecord);
	items.push(
		rejected === 0
			? "The retake rejected no earlier patches."
			: `The retake rejected ${rejected} earlier patch${rejected === 1 ? "" : "es"} that passed the kept test and the nearby tests before accepting this one.`,
	);
	return items;
}

function pullRequest(run, { title, summary, testText, proof, fixRecord }) {
	const files = run.fix.files ?? [];
	const changes = (files.length ? files : ["(no files recorded)"])
		.map((file) => `- ${code(file)}`)
		.join("\n");
	const hasControl = run.test?.verdict === "verified";
	const lines = [
		`Fix: ${title}`,
		"",
		`Fixes ${oneLine(run.issue_url)}`,
		"",
		"## Summary",
		summary,
		"",
		"## Changes",
		changes,
		"",
		"## Regression test",
		testParagraph(run, testText),
		"",
		"## How this was checked",
		...checkItems(run, proof, fixRecord).map((item) => `- ${item}`),
		...(hasControl
			? []
			: [
					"",
					"No fixed-build control: this issue is open and Foley had no fixed build to check the test against; the patch was checked by Foley's own runs only.",
				]),
		"",
		DISCLOSURE,
		"",
	];
	return lines.join("\n");
}

// The new-file diff of the kept test, as `git apply` expects it at the
// target revision: the file does not exist there yet.
function testDiff(testPath, testText) {
	const trailing = testText.endsWith("\n");
	const lines =
		testText === ""
			? []
			: trailing
				? testText.slice(0, -1).split("\n")
				: testText.split("\n");
	const header = [
		`diff --git a/${testPath} b/${testPath}`,
		"new file mode 100644",
		"--- /dev/null",
		`+++ b/${testPath}`,
		`@@ -0,0 +1,${lines.length} @@`,
	].join("\n");
	if (lines.length === 0) return `${header}\n`;
	let out = `${header}\n${lines.map((line) => `+${line}`).join("\n")}\n`;
	if (!trailing) out += "\\ No newline at end of file\n";
	return out;
}

function combinedPatch(patchDiff, testPath, testText) {
	const head = patchDiff.endsWith("\n") ? patchDiff : `${patchDiff}\n`;
	return `${head}${testDiff(testPath, testText)}`;
}

// One file, written through a uniquely named temporary that is created
// exclusively, so a planted temporary symlink can never be followed.
async function writeAtomic(dir, name, text) {
	const tmp = join(dir, `.${name}-${randomUUID()}.tmp`);
	await writeFile(tmp, text, { flag: "wx" });
	await rename(tmp, join(dir, name));
}

// The draft for one verified run folder. Refuses with a typed refusal,
// writing nothing, unless run.json is valid, fix.status is
// patch_verified, the run's core-proof check answers ok or not_verified
// (all artifact digests intact with accepted-patch evidence), and the
// outputs carry no credential shape or home-directory path.
export async function draftPr(runDir) {
	const root = await rootOf(runDir);
	let run;
	try {
		run = JSON.parse(
			await readConfined(root, "run.json", "run.json not found"),
		);
	} catch (error) {
		if (error instanceof Refusal) throw error;
		throw new Refusal("invalid_run", "run.json is not JSON");
	}
	if (!validateRun(run))
		throw new Refusal("invalid_run", "run.json is not a valid Foley run");
	if (run.fix?.status !== "patch_verified")
		throw new Refusal("not_verified", "run fix is not patch_verified");
	if (!run.test || !insideRun(run.test.path) || !run.fix.patch)
		throw new Refusal("invalid_run", "verified run lacks a kept test or patch");
	const [patchDiff, testText] = await Promise.all([
		readConfined(root, run.fix.patch, "patch file not found"),
		readConfined(root, run.test.path, "kept test not found"),
	]);
	const [proof, fixRecord] = await Promise.all([
		readOptionalJson(root, "proof.json"),
		readOptionalJson(root, "fix.json"),
	]);
	const title = await issueTitle(run);
	const summary = oneLine(run.fix.summary ?? fixRecord?.summary ?? "");
	const markdown = pullRequest(run, {
		title,
		summary,
		testText,
		proof,
		fixRecord,
	});
	const patch = combinedPatch(patchDiff, run.test.path, testText);
	if (hasCredentialShape(markdown) || hasCredentialShape(patch))
		throw new Refusal("credential_shape", "draft contains a credential shape");
	if (hasHomePath(markdown) || hasHomePath(patch))
		throw new Refusal("home_path", "draft contains a home-directory path");
	// The patch and kept test are drafted as verified; check the proof
	// before that claim stands. `not_verified` still carries intact
	// digests and accepted-patch evidence (open issues have no fixed-build
	// semantics); any other answer refuses, writing nothing.
	const proofCheck = await checkCoreProof(root);
	if (proofCheck.status !== "ok" && proofCheck.status !== "not_verified")
		throw new Refusal(
			"invalid_run",
			`run proof check failed: ${proofCheck.status}`,
		);
	const upstream = join(root, "upstream");
	await mkdir(upstream, { recursive: true });
	const realUpstream = await realpath(upstream);
	if (realUpstream !== root && !realUpstream.startsWith(root + sep))
		throw new Refusal(
			"outside_working_tree",
			"draft output is outside the run folder",
		);
	await writeAtomic(upstream, "PULL_REQUEST.md", markdown);
	await writeAtomic(upstream, "changes.patch", patch);
	return {
		status: "ok",
		path: "upstream/PULL_REQUEST.md",
		patch: "upstream/changes.patch",
	};
}
