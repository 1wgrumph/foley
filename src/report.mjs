// Draft maintainer comment for one run (DES-FOL-R08). Foley has no GitHub write
// client: the draft is only written to the run folder for a person to review.
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Untrusted text (issue reports, model output) is shown only inside code spans,
// so it is never rendered as markup or HTML. The fence outruns any backtick run.
function code(value) {
	const text = String(value).replace(/[\r\n]+/g, " ");
	const longest = Math.max(
		0,
		...(text.match(/`+/g) ?? []).map((r) => r.length),
	);
	const fence = "`".repeat(longest + 1);
	return `${fence} ${text} ${fence}`;
}

const usd = (micro) => `$${(micro / 1_000_000).toFixed(6)}`;

// A fenced block that outruns any backtick run in the text: code, not markup.
function fenced(text, info) {
	const longest = Math.max(
		2,
		...(text.match(/`+/g) ?? []).map((r) => r.length),
	);
	const fence = "`".repeat(longest + 1);
	return `${fence}${info}\n${text.replace(/\n$/, "")}\n${fence}`;
}

const stageCost = (run, stage) =>
	(run.model_calls ?? [])
		.filter((c) => c.stage === stage)
		.reduce(
			(sum, c) => sum + (c.cost_micro_usd ?? 0) + (c.booked_micro_usd ?? 0),
			0,
		);

// The fix stage's patch, as Foley checked it, with its diff.
async function patch(run, runDir) {
	const f = run.fix;
	if (!f) return [];
	if (f.status !== "patch_verified") {
		let rejected = 0;
		try {
			const record = JSON.parse(
				await readFile(join(runDir, "fix.json"), "utf8"),
			);
			rejected = (record?.rounds ?? []).filter(
				(r) =>
					r?.reason === "retake_shows_failure" ||
					r?.reason === "retake_inconclusive",
			).length;
		} catch {
			rejected = 0;
		}
		if (rejected === 0 && Array.isArray(f.rejected_retakes))
			rejected = f.rejected_retakes.length;
		const retakeNote = rejected
			? ` The retake rejected ${rejected} patch${rejected === 1 ? "" : "es"} that passed the kept test and nearby tests but still showed the failure.`
			: "";
		return [
			"",
			"## Patch",
			`none kept (${code(f.reason ?? f.status)})${retakeNote}`,
		];
	}
	const record = JSON.parse(await readFile(join(runDir, "fix.json"), "utf8"));
	const nearby = record.rounds.at(-1).nearby.files.length;
	const retake = f.retake
		? "replaying the steps on a page built from the patched source no longer shows the failure"
		: "no page could be built for a replay";
	return [
		"",
		"## Patch",
		`Checked by Foley, not reviewed by a person: ${code(f.summary)}`,
		...f.files.map((file) => `- ${code(file)}`),
		"",
		`The test passed twice on the bug build with the patch; ${nearby} nearby test ${nearby === 1 ? "file passes" : "files pass"}; ${retake}. ${f.rounds} fix-stage ${f.rounds === 1 ? "turn" : "turns"}, ${code(usd(stageCost(run, "fix")))}.`,
		"",
		fenced(await readFile(join(runDir, f.patch), "utf8"), "diff"),
	];
}

function step(s) {
	const parts = [`${s.order}.`, code(s.action), code(s.target)];
	if (s.value !== undefined) parts.push("value", code(s.value));
	if (s.selector !== undefined) parts.push("at", code(s.selector));
	return parts.join(" ");
}

// Watch's timestamped notes, each as plain text in a code span.
const notes = (title, list) =>
	Array.isArray(list) && list.length
		? [
				"",
				`## ${title}`,
				...list.map((n) => `- ${code(`${n.t_s}s`)} ${code(n.text)}`),
			]
		: [];

export async function report(run, { runDir }) {
	const p = run.predicate;
	const lines = [
		`# Foley draft for issue ${code(run.issue)}`,
		"",
		"## Steps",
		...(run.steps ?? []).map(step),
		...(p
			? ["", `Expected ${code(p.expected)}; observed ${code(p.observed)}.`]
			: []),
		...notes("Uncertainty", run.uncertainty),
		...notes("Narration evidence", run.narration_evidence),
		"",
		"## Code anchors",
		...(run.anchors?.length
			? run.anchors.map((a) => `- ${code(`${a.file}:${a.line}`)}`)
			: ["none"]),
		"",
		"## Test",
		run.test
			? `${code(run.test.path)} (verdict ${code(run.test.verdict)})`
			: "none",
		...(await patch(run, runDir)),
		"",
		"## Verdict",
		code(run.verdict ?? "none"),
		"",
		"## Cost",
		code(usd(run.cost_micro_usd ?? 0)),
		"",
	];
	const path = join(runDir, "comment.md");
	await writeFile(`${path}.tmp`, lines.join("\n"));
	await rename(`${path}.tmp`, path);
	return { status: "ok", path: "comment.md" };
}
