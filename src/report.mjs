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
		let shows = 0;
		let inconclusive = 0;
		try {
			const record = JSON.parse(
				await readFile(join(runDir, "fix.json"), "utf8"),
			);
			for (const r of record?.rounds ?? []) {
				if (r?.reason === "retake_shows_failure") shows++;
				else if (r?.reason === "retake_inconclusive") inconclusive++;
			}
		} catch {
			shows = 0;
			inconclusive = 0;
		}
		if (
			shows === 0 &&
			inconclusive === 0 &&
			Array.isArray(f.rejected_retakes)
		) {
			for (const r of f.rejected_retakes) {
				if (
					r?.status === "shows_failure" ||
					r?.reason === "retake_shows_failure"
				)
					shows++;
				else if (
					r?.status === "inconclusive" ||
					r?.reason === "retake_inconclusive"
				)
					inconclusive++;
			}
		}
		let retakeNote = "";
		if (shows)
			retakeNote += ` The retake rejected ${shows} patch${shows === 1 ? "" : "es"} that passed the kept test and nearby tests but still showed the failure.`;
		if (inconclusive)
			retakeNote += ` ${inconclusive} patch${inconclusive === 1 ? "" : "es"} could not confirm the fix: the retake was inconclusive.`;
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

// Which target notes the run used, in one line.
const notesLine = (run) =>
	run.notes?.source === "ember"
		? `Notes: ember (model ${code(run.notes.model)}, file sha256 ${code(run.notes.file_sha256)})`
		: `Notes: manifest`;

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
		notesLine(run),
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
