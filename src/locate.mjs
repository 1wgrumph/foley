// Locate: steps to file and line anchors through the BRAN media-evidence
// adapter. No model call and no network socket.
import { execFileSync } from "node:child_process";
import { realpathSync, renameSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const crate = fileURLToPath(
	new URL("../foley-crates/bran-media-evidence/", import.meta.url),
);
const targetDirOut = join(crate, "target");
const binary = join(targetDirOut, "debug", "bran-media-evidence");

// Child tools inherit no keys and no GIT_* overrides from the caller.
function childEnv() {
	const env = { PATH: process.env.PATH, HOME: process.env.HOME };
	for (const name of ["CARGO_HOME", "RUSTUP_HOME", "RUSTUP_TOOLCHAIN"]) {
		if (process.env[name]) env[name] = process.env[name];
	}
	return env;
}

function run(command, args, options = {}) {
	return execFileSync(command, args, {
		encoding: "utf8",
		timeout: 120000,
		maxBuffer: 16 * 1024 * 1024,
		stdio: ["ignore", "pipe", "pipe"],
		env: childEnv(),
		...options,
	});
}

// Read-only git plumbing: rev-parse and cat-file run no hooks or filters.
function git(targetDir, ...args) {
	return run("git", ["-C", targetDir, ...args]);
}

function pinnedCommit(targetDir, targetRevision) {
	if (
		typeof targetRevision !== "string" ||
		!/^[0-9a-f]{7,64}$/.test(targetRevision)
	) {
		throw new Error("locate: targetRevision must be a commit id");
	}
	const commit = git(
		targetDir,
		"rev-parse",
		"--verify",
		"--end-of-options",
		`${targetRevision}^{commit}`,
	).trim();
	const head = git(targetDir, "rev-parse", "--verify", "HEAD").trim();
	if (head !== commit) {
		throw new Error(
			`locate: target HEAD ${head} is not the pinned revision ${commit}`,
		);
	}
	return commit;
}

// Anchor files come from scanned target content: refuse anything that could
// leave the target tree before it is used as a path.
function insideTarget(root, file) {
	if (
		typeof file !== "string" ||
		file === "" ||
		isAbsolute(file) ||
		/[\\\0]/.test(file) ||
		file.split("/").some((part) => part === ".." || part === "." || part === "")
	) {
		throw new Error(`locate: anchor path refused: ${JSON.stringify(file)}`);
	}
	const full = resolve(root, file);
	if (!full.startsWith(root + sep)) {
		throw new Error(
			`locate: anchor path leaves the target: ${JSON.stringify(file)}`,
		);
	}
	return file;
}

function checkAnchors(document, targetDir, commit) {
	if (
		document?.schema !== "foley.anchors/1" ||
		!["ok", "miss"].includes(document.status) ||
		!Array.isArray(document.anchors) ||
		(document.status === "miss") !== (document.anchors.length === 0)
	) {
		throw new Error("locate: adapter returned an invalid anchors document");
	}
	const root = realpathSync(targetDir);
	// Untracked files (such as a built page beside the source) are not part of
	// the pinned revision, so they are never reported as anchors.
	const tracked = new Set(
		git(targetDir, "ls-tree", "-r", "--name-only", "-z", commit)
			.split("\0")
			.filter(Boolean),
	);
	const anchors = document.anchors.filter(({ file }) =>
		tracked.has(insideTarget(root, file)),
	);
	const sources = new Map();
	for (const { file, line, term } of anchors) {
		if (!sources.has(file)) {
			sources.set(
				file,
				git(targetDir, "cat-file", "blob", `${commit}:${file}`).split("\n"),
			);
		}
		const text = sources.get(file)[line - 1];
		if (
			!Number.isInteger(line) ||
			typeof term !== "string" ||
			!text?.includes(term)
		) {
			throw new Error(
				`locate: ${file}:${line} does not match the pinned revision`,
			);
		}
	}
	return {
		schema: document.schema,
		status: anchors.length ? "ok" : "miss",
		anchors: anchors.map(({ file, line, term }) => ({
			file,
			line,
			term,
		})),
	};
}

export async function locate(stepsPath, { targetDir, targetRevision, runDir }) {
	const commit = pinnedCommit(targetDir, targetRevision);
	// No-op when the adapter is current; --offline keeps the build off the network.
	run("cargo", [
		"build",
		"--offline",
		"--quiet",
		"--manifest-path",
		join(crate, "Cargo.toml"),
		"--target-dir",
		targetDirOut,
	]);
	const output = run(binary, ["--repo", targetDir, "--steps", stepsPath], {
		env: {},
	});
	const result = checkAnchors(JSON.parse(output), targetDir, commit);
	const file = join(runDir, "anchors.json");
	const partial = `${file}.${process.pid}.tmp`;
	writeFileSync(partial, `${JSON.stringify(result, null, 2)}\n`);
	renameSync(partial, file); // readers never see a half-written file
	return result;
}

// Files a fix may read and change: code and markup, never documentation,
// snapshots, locale tables, tests, fixtures, lockfiles or configuration. The
// extension allow-list leaves out Markdown, JSON, snapshots and lockfiles.
const SOURCE = /\.(?:[cm]?[jt]sx?|css|scss|html|vue|svelte)$/;
const NOT_SOURCE = [
	/(?:^|\/)\./, // dotfiles and dot folders
	/(?:^|\/)(?:__tests__|__mocks__|__snapshots__|tests?|e2e|fixtures?|locales?|node_modules)\//,
	/\.(?:test|spec)\.[^/]+$/,
	/(?:^|\/)[^/]*\.config\.[^/]+$/,
];
export const isSourceFile = (path) =>
	SOURCE.test(path) && !NOT_SOURCE.some((pattern) => pattern.test(path));

const MAX_CODE_ANCHORS = 4;
const WINDOW_LINES = 12; // terms within this many lines count together
const COMMON_HITS = 400; // a term on more lines than this names nothing
const STOP = new Set(["type", "value", "name", "data", "state", "length"]);
const IDENTIFIER = /^[A-Za-z_$][\w$]{2,63}$/;

// Search terms for code: identifiers of the predicate's subject (its path keys
// or selector names) and the lines of its expected and observed text.
function codeTerms(p) {
	const terms = new Set();
	for (const key of p?.path ?? [])
		if (typeof key === "string" && IDENTIFIER.test(key) && !STOP.has(key))
			terms.add(key);
	for (const [, name] of String(p?.selector ?? "").matchAll(
		/[#.]([A-Za-z_][\w-]{2,63})/g,
	))
		terms.add(name);
	for (const value of [p?.expected, p?.observed, p?.message])
		if (typeof value === "string")
			for (const line of value.split(/[\r\n]+/)) {
				const term = line.trim().slice(0, 80);
				if (term.length >= 3 && !STOP.has(term)) terms.add(term);
			}
	return [...terms];
}

// Source extensions a search may return; the search is restricted to them
// at the source so non-source matches never fill the output budget.
const SOURCE_PATHSPECS = [
	"*.js",
	"*.mjs",
	"*.cjs",
	"*.jsx",
	"*.ts",
	"*.tsx",
	"*.mts",
	"*.cts",
	"*.css",
	"*.scss",
	"*.html",
	"*.vue",
	"*.svelte",
];

// Lines of tracked source files at the pinned commit that contain a term.
// An exhausted budget is an anchor miss, never a fatal stage error.
function grepSource(targetDir, commit, terms) {
	let output = "";
	try {
		output = git(
			targetDir,
			"grep",
			"-n",
			"-I",
			"-w",
			"-F",
			"--no-color",
			...terms.flatMap((t) => ["-e", t]),
			commit,
			"--",
			...SOURCE_PATHSPECS,
		);
	} catch (error) {
		if (error.status === 1) return []; // 1: no line matched
		if (error.code === "ENOBUFS" || error.code === "ETIMEDOUT") return [];
		throw error;
	}
	const prefix = `${commit}:`;
	return output.split("\n").flatMap((row) => {
		const match = row.startsWith(prefix)
			? /^(.+?):(\d+):(.*)$/.exec(row.slice(prefix.length))
			: null;
		return match && isSourceFile(match[1])
			? [{ file: match[1], line: Number(match[2]), text: match[3] }]
			: [];
	});
}

/**
 * Anchors for the fix stage, from source files only: the windows of the pinned
 * revision where the predicate's identifiers and values occur together, rarer
 * terms counting more, one per file; then locate's own anchors in source files.
 * No model call.
 */
export function codeAnchors({ targetDir, targetRevision, predicate, anchors }) {
	const commit = pinnedCommit(targetDir, targetRevision);
	const terms = codeTerms(predicate);
	const hits = terms.length ? grepSource(targetDir, commit, terms) : [];
	const lines = new Map(terms.map((t) => [t, []]));
	for (const hit of hits)
		for (const t of terms) if (hit.text.includes(t)) lines.get(t).push(hit);
	const useful = terms.filter((t) => {
		const n = lines.get(t).length;
		return n > 0 && n <= COMMON_HITS;
	});
	const weight = new Map(
		useful.map((t) => {
			const files = new Set(lines.get(t).map((h) => h.file)).size;
			return [t, 1 / Math.log2(2 + files)];
		}),
	);
	const byFile = new Map();
	for (const t of useful)
		for (const h of lines.get(t)) {
			if (!byFile.has(h.file)) byFile.set(h.file, []);
			byFile.get(h.file).push({ line: h.line, term: t });
		}
	const best = [...byFile].map(([file, found]) => {
		let top = { score: -1 };
		for (const { line, term } of found) {
			const near = new Set(
				found
					.filter((f) => Math.abs(f.line - line) <= WINDOW_LINES)
					.map((f) => f.term),
			);
			const score = [...near].reduce((s, t) => s + weight.get(t), 0);
			if (score > top.score || (score === top.score && line < top.line))
				top = { file, line, term, score };
		}
		return top;
	});
	best.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
	const located = (anchors ?? []).filter((a) => isSourceFile(a.file));
	const result = [];
	for (const a of [...best, ...located])
		if (
			result.length < MAX_CODE_ANCHORS &&
			!result.some((r) => r.file === a.file)
		)
			result.push({ file: a.file, line: a.line, term: a.term });
	return result;
}
