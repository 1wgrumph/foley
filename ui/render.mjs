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

// Rejected retakes that show the failure, from the run summary and fix.json.
// Both sources are read so a run renders even when only one was updated.
// Only media that lives under that round's own fix/rejected/<n>/ folder is
// evidence; a historical run that pre-dates the move has no such folder.
function rejectedPaths(run, fixRecord) {
	const paths = [];
	const seen = new Set();
	const add = (video, screenshots, prefix) => {
		if (video && video.startsWith(prefix) && !seen.has(video)) {
			seen.add(video);
			paths.push(video);
		}
		for (const s of screenshots ?? [])
			if (s && s.startsWith(prefix) && !seen.has(s)) {
				seen.add(s);
				paths.push(s);
			}
	};
	for (const r of run.fix?.rejected_retakes ?? []) {
		if (
			!(r?.status === "shows_failure" || r?.reason === "retake_shows_failure")
		)
			continue;
		if (!Number.isSafeInteger(r.round) || r.round < 1) continue;
		const prefix = `fix/rejected/${r.round}/`;
		add(r.video, r.screenshots, prefix);
	}
	let patchIndex = 0;
	for (const r of fixRecord?.rounds ?? []) {
		if (r?.kind === "patch") patchIndex++;
		if (
			r?.reason === "retake_shows_failure" ||
			r?.retake?.status === "shows_failure"
		) {
			const prefix = `fix/rejected/${patchIndex}/`;
			add(r.retake?.video, r.retake?.screenshots, prefix);
		}
	}
	return paths.filter(Boolean);
}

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
	const [proof, replay, census, source, fixText, draftText, draftPatch] =
		await Promise.all([
			optional(root, "proof.json"),
			optional(root, "replay.json"),
			optional(root, "census.json"),
			run.test?.path ? optional(root, run.test.path) : null,
			optional(root, "fix.json"),
			optional(root, "upstream/PULL_REQUEST.md"),
			optional(root, "upstream/changes.patch"),
		]);
	const fixRecord = fixText === null ? null : JSON.parse(fixText);
	// The draft pull request, when one was written: its text only when no
	// line has a credential shape, beside the patch embedded like other
	// media. A credential-shaped draft shows no section.
	const upstream =
		draftText === null || hasCredentialShape(draftText)
			? null
			: { text: draftText };
	const assets = Object.create(null);
	if (upstream && draftPatch !== null && !hasCredentialShape(draftPatch)) {
		const name = "upstream/changes.patch";
		if (inline) {
			assets[name] =
				`data:text/plain;base64,${Buffer.from(draftPatch, "utf8").toString("base64")}`;
		} else {
			assets[name] =
				`/media/${name.split("/").map(encodeURIComponent).join("/")}`;
		}
	}
	for (const name of new Set([
		...mediaPaths(run),
		...rejectedPaths(run, fixRecord),
	])) {
		if (!insideRun(name)) throw new Error("Invalid media path");
		const httpType = mediaType(name);
		if (!httpType) throw new Error("Unsupported media type");
		// QuickTime H.264 plays in browsers as video/mp4; HTTP keeps the
		// recorded type. Only embedded data URLs take the workaround.
		const type =
			inline && extname(name).toLowerCase() === ".mov" ? "video/mp4" : httpType;
		if (inline) {
			let bytes;
			try {
				bytes = await readArtifact(root, name);
			} catch (error) {
				if (error.code === "ENOENT" || /ENOENT/.test(error.message)) continue; // Deleted historical evidence stays unavailable.
				throw error;
			}
			assets[name] = `data:${type};base64,${bytes.toString("base64")}`;
		} else {
			try {
				await readArtifact(root, name);
			} catch (error) {
				if (error.code === "ENOENT" || /ENOENT/.test(error.message)) continue;
				throw error;
			}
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
		upstream,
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
		...(r.files && { files: r.files }),
		...(r.retake && {
			retake: {
				status: r.retake.status,
				value: r.retake.predicate_value,
				video: r.retake.video,
				replay: r.retake.replay,
				screenshots: r.retake.screenshots,
				predicate_available: r.retake.predicate_available,
				observed_before: r.retake.observed_before,
			},
		}),
	});
	let patchIndex = 0;
	const fromFix = [];
	for (const r of record?.rounds ?? []) {
		if (r?.kind === "patch") patchIndex++;
		if (
			(r?.reason === "retake_shows_failure" ||
				r?.retake?.status === "shows_failure") &&
			r?.retake?.video
		) {
			if (!r.retake.video.startsWith(`fix/rejected/${patchIndex}/`)) continue;
			fromFix.push({
				video: r.retake.video,
				replay: r.retake.replay,
				screenshots: r.retake.screenshots ?? [],
				status: r.retake.status,
				predicate_value: r.retake.predicate_value,
				predicate_available: r.retake.predicate_available,
				observed_before: r.retake.observed_before,
				nearby_files: r.nearby?.files?.length ?? 0,
				files: r.files ?? [],
			});
		}
	}
	const fromRun = (run.fix.rejected_retakes ?? []).filter(
		(r) =>
			(r?.status === "shows_failure" || r?.reason === "retake_shows_failure") &&
			Number.isSafeInteger(r.round) &&
			r.round >= 1 &&
			typeof r.video === "string" &&
			r.video.startsWith(`fix/rejected/${r.round}/`),
	);
	const rejected = fromFix.length ? fromFix : fromRun;
	return {
		...run.fix,
		turns: (record?.rounds ?? []).map(round),
		rejected,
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

// Renders the snapshot to a run-folder page. `replay.html` is core-proof
// inventory, so a draft-enabled copy is rendered under another name beside
// it; the original page is never overwritten.
export async function renderReplay(runDir, name = "replay.html") {
	if (!insideRun(name)) throw new Error("Invalid replay page name");
	const root = await realpath(runDir);
	const page = await replayPage(await snapshot(root, true));
	const temp = join(root, `.replay-${randomUUID()}.tmp`);
	try {
		await writeFile(temp, page, { flag: "wx" });
		await rename(temp, join(root, name));
	} finally {
		await unlink(temp).catch((error) => {
			if (error.code !== "ENOENT") throw error;
		});
	}
	return name;
}
