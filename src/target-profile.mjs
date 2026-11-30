// The Excalidraw target profile that census, evaluation and pair runs share:
// the manifest's app and test notes, the test calls that set state directly,
// and the Vitest memory limit. It duplicates pairOptions' profile reading so
// bin/foley.mjs can use it without editing src/run.mjs.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Refusal } from "./run.mjs";

const PAIRS_CWD = "fixtures/pairs/pairs.json";
const PAIRS_REPO = fileURLToPath(
	new URL("../fixtures/pairs/pairs.json", import.meta.url),
);
export const TARGET_MEMORY_MIB = 1024;

const validRefusedCalls = (calls) =>
	Array.isArray(calls) &&
	calls.length <= 32 &&
	calls.every((c) => typeof c === "string" && c !== "" && c.length <= 64);

function readManifest() {
	const path = existsSync(PAIRS_CWD) ? PAIRS_CWD : PAIRS_REPO;
	let text;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		throw new Refusal("pair_missing", `${path} is missing`);
	}
	try {
		return JSON.parse(text);
	} catch {
		throw new Refusal("pair_invalid", `${path} is not JSON`);
	}
}

/**
 * The target profile for a census or evaluation run: the manifest's
 * app_notes, test_notes and refused_test_calls (validated as pairOptions
 * validates them), plus the memory limit, defaulting to 1024 MiB and using
 * the issue's pair memory_mib when that issue is a pair.
 */
export function targetProfile(issue) {
	const manifest = readManifest();
	if (manifest?.schema !== "foley.pairs/1" || !Array.isArray(manifest.pairs))
		throw new Refusal("pair_invalid", `${PAIRS_CWD} is not foley.pairs/1`);
	const refused = manifest.refused_test_calls ?? [];
	if (!validRefusedCalls(refused))
		throw new Refusal("pair_invalid", "refused_test_calls is malformed");
	let memory;
	if (Number.isSafeInteger(issue) && issue > 0) {
		const pair = manifest.pairs.find((p) => p?.issue === issue);
		memory = pair?.memory_mib;
	}
	if (
		memory !== undefined &&
		!(Number.isSafeInteger(memory) && memory >= 256 && memory <= 8192)
	)
		throw new Refusal("pair_invalid", `pair ${issue} memory_mib is malformed`);
	return {
		appNotes:
			typeof manifest.app_notes === "string" ? manifest.app_notes : undefined,
		testNotes:
			typeof manifest.test_notes === "string" ? manifest.test_notes : undefined,
		refusedTestCalls: refused,
		memoryMiB: memory ?? TARGET_MEMORY_MIB,
	};
}
