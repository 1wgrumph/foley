import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
	open,
	readFile,
	realpath,
	rename,
	stat,
	unlink,
	writeFile,
} from "node:fs/promises";
import { extname, join, sep } from "node:path";
import { insideRun, STATUSES, validateRun } from "../src/run-schema.mjs";
import { hasCredentialShape } from "../src/text-safety.mjs";

const media = new Map(
	Object.entries({
		".png": "image/png",
		".jpg": "image/jpeg",
		".jpeg": "image/jpeg",
		".webp": "image/webp",
		".gif": "image/gif",
		".mp4": "video/mp4",
		".webm": "video/webm",
		".mov": "video/quicktime",
	}),
);

export const mediaType = (path) => media.get(extname(path).toLowerCase());

// Both the exporter and HTTP server read through the same folder boundary.
export async function readArtifact(root, name) {
	if (!insideRun(name) || name.includes(":"))
		throw new Error("Invalid artifact path");
	const path = await realpath(join(root, name));
	if (!path.startsWith(root + sep)) throw new Error("Outside run folder");
	const before = await stat(path);
	if (!before.isFile()) throw new Error("Expected a regular file");
	const handle = await open(
		path,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		const actual = await handle.stat();
		const opened =
			process.platform === "linux" ? `/proc/self/fd/${handle.fd}` : path;
		if (
			before.ino !== actual.ino ||
			before.dev !== actual.dev ||
			!(await realpath(opened)).startsWith(root + sep)
		)
			throw new Error("Artifact changed");
		return await handle.readFile();
	} finally {
		await handle.close();
	}
}

async function optional(root, name) {
	try {
		return (await readArtifact(root, name)).toString("utf8");
	} catch (error) {
		if (error.code === "ENOENT") return null;
		throw error;
	}
}

// Inspect only metadata. A symlink in either path component cannot grant a link.
async function siblingHasReplay(root, issue) {
	const path = join(root, "..", String(issue), "replay.html");
	try {
		return (await realpath(path)) === path && (await stat(path)).isFile();
	} catch (error) {
		if (["ENOENT", "ENOTDIR", "EACCES", "ELOOP"].includes(error.code))
			return false;
		throw error;
	}
}

// Legacy exports wrapped the rows in { candidates }. Live snapshots stay inside root.
async function censusRows(root, document, run, inline) {
	const rows = Array.isArray(document) ? document : document?.candidates;
	const result = [];
	for (const row of rows ?? [
		{ issue: run.issue, status: run.verdict ?? run.state },
	]) {
		const { issue, status } = row ?? {};
		if (!Number.isSafeInteger(issue) || issue < 1) continue;
		const current = issue === run.issue;
		if (
			!STATUSES.has(status) &&
			!(current && !Array.isArray(document) && status === run.state)
		)
			continue;
		let href;
		if (inline && current) href = "replay.html";
		else if (inline && (await siblingHasReplay(root, issue)))
			href = `../${issue}/replay.html`;
		result.push({ issue, status, href });
	}
	return result;
}

// The run's media: the recording, the retake, the frames and the screenshots.
const mediaPaths = (run) =>
	new Set(
		[
			run.recording,
			run.fix?.retake?.video,
			...(run.fix?.retake?.screenshots ?? []),
			...(run.frames ?? []).map((f) => f.path),
			...(run.replay?.screenshots ?? []).map((f) => f.path),
		].filter(Boolean),
	);

// Run folders may also come from disk, so the display boundary checks again.

export async function snapshot(root, inline) {
	const run = JSON.parse(await readArtifact(root, "run.json"));
	if (!validateRun(run)) throw new Error("Invalid run document");
	for (const event of run.replay.events) {
		if (
			event.type === "action" &&
			(hasCredentialShape(event.observation) ||
				hasCredentialShape(event.reason))
		)
			throw new Error("Invalid action explanation");
	}
	const [proof, replay, census, source] = await Promise.all([
		optional(root, "proof.json"),
		optional(root, "replay.json"),
		optional(root, "census.json"),
		run.test?.path ? optional(root, run.test.path) : null,
	]);
	const assets = Object.create(null);
	for (const name of mediaPaths(run)) {
		if (!insideRun(name)) throw new Error("Invalid media path");
		const type = mediaType(name);
		if (!type) throw new Error("Unsupported media type");
		if (inline) {
			const bytes = await readArtifact(root, name);
			assets[name] = `data:${type};base64,${bytes.toString("base64")}`;
		} else {
			// readArtifact checks the decoded path when the browser requests it.
			assets[name] =
				`/media/${name.split("/").map(encodeURIComponent).join("/")}`;
		}
	}
	const reproduction = JSON.parse(replay);
	const report = JSON.parse(proof);
	const exits = (row) => ({
		reason: row.reason,
		bug: row.bug && { exitCode: row.bug.exitCode },
		fixed: row.fixed && { exitCode: row.fixed.exitCode },
	});
	return {
		run,
		assets,
		source,
		proof: report && {
			status: report.status,
			attempts: (report.attempts ?? []).map(exits),
			rerun_without_ember:
				report.rerun_without_ember && exits(report.rerun_without_ember),
		},
		fix: run.fix ? await fixView(root, run) : null,
		observed: reproduction?.observed,
		reproStatus: reproduction?.status,
		candidates: await censusRows(root, JSON.parse(census), run, inline),
	};
}

// Patch text is shown only when no line has a credential shape.
const shownDiff = (text) =>
	text === null || hasCredentialShape(text) ? null : text;

// What the page shows of the fix stage: the outcome, each turn's checks, the
// patch and the upstream change of the same files, and the stage's cost.
async function fixView(root, run) {
	const record = JSON.parse(await optional(root, "fix.json"));
	const round = (r) => ({
		kind: r.kind,
		reason: r.reason ?? r.error,
		...(r.rule && { rule: r.rule }),
		...(r.kept_test && { kept_test: r.kept_test }),
		...(r.nearby && { nearby: r.nearby }),
		...(r.retake && {
			retake: { status: r.retake.status, value: r.retake.predicate_value },
		}),
	});
	return {
		...run.fix,
		turns: (record?.rounds ?? []).map(round),
		fixed_build: record?.fixed_build ?? null,
		patch_text: run.fix.patch
			? shownDiff(await optional(root, run.fix.patch))
			: null,
		upstream_text: run.fix.upstream
			? shownDiff(await optional(root, run.fix.upstream))
			: null,
		cost_micro_usd: (run.model_calls ?? [])
			.filter((c) => c.stage === "fix")
			.reduce(
				(sum, c) => sum + (c.cost_micro_usd ?? 0) + (c.booked_micro_usd ?? 0),
				0,
			),
	};
}

export async function replayPage(data, live = false) {
	const template = await readFile(
		new URL("./dist/replay.html", import.meta.url),
		"utf8",
	);
	const json = JSON.stringify(data).replaceAll("<", "\\u003c");
	return template
		.replace("@@CONNECT@@", live ? "'self'" : "'none'")
		.replace("@@DATA@@", () => json);
}

export async function renderReplay(runDir) {
	const root = await realpath(runDir);
	const page = await replayPage(await snapshot(root, true));
	const temp = join(root, `.replay-${randomUUID()}.tmp`);
	try {
		await writeFile(temp, page, { flag: "wx" });
		await rename(temp, join(root, "replay.html"));
	} finally {
		await unlink(temp).catch((error) => {
			if (error.code !== "ENOENT") throw error;
		});
	}
}
