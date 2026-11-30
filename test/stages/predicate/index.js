import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
	archive,
	localEnv,
	modelReply,
	product,
	temporary,
	withApps,
	withEmber,
} from "../support.mjs";

test("TC-R06-4", { timeout: 120000 }, async () => {
	const checkPredicate = await product("src/predicate.mjs", "checkPredicate");
	const repro = await product("src/repro.mjs", "repro");
	const { chromium } = await import("playwright");
	await temporary((root) =>
		withApps(root, async ({ bug, fixed }) => {
			const browser = await chromium.launch({
				args: ["--disable-background-networking"],
				env: localEnv(),
			});
			try {
				for (const [app, expected] of [
					[fixed, false],
					[bug, true],
				]) {
					const context = await browser.newContext({ serviceWorkers: "block" });
					try {
						await context.route("**/*", (route) =>
							new URL(route.request().url()).origin === app.origin
								? route.continue()
								: route.abort(),
						);
						const page = await context.newPage();
						await page.goto(app.origin);
						await page.getByRole("button", { name: "Archive" }).click();
						assert.equal(
							await checkPredicate(page, archive.predicate),
							expected,
						);
					} finally {
						await context.close();
					}
				}
			} finally {
				await browser.close();
			}
			const reply = modelReply({
				actions: archive.steps,
				done: true,
				verdict: "reproduced",
			});
			await withEmber(
				root,
				[reply, reply, reply, reply],
				async ({ callEmber }) => {
					for (const [app, expected, name] of [
						[fixed, false, "fixed"],
						[bug, true, "bug"],
					]) {
						const runDir = join(root, name);
						mkdirSync(runDir);
						const result = await repro(
							archive.steps,
							archive.predicate,
							app.origin,
							{ runDir, callEmber, caseId: name, caseBudget: 100000 },
						);
						assert.equal(
							result.status,
							expected ? "reproduced" : "not_reproduced",
						);
						assert.equal(result.observed, expected);
					}
				},
			);
		}),
	);
});

test("TC-FIX-8/predicate-availability", { timeout: 120000 }, async () => {
	// Availability is separate from the value: "unavailable" and null are
	// kept exactly, and a missing read is available:false, not a string.
	const { predicateValue } = await import("../../../src/predicate.mjs");
	const page = (read) => ({
		locator: () => ({
			first: () => ({
				isVisible: async () => read !== "missing",
				innerText: async () => read,
			}),
			count: async () => 0,
		}),
		evaluate: async (_fn, _arg) => read,
	});
	const visible = {
		kind: "visible_text",
		selector: "#status",
		expected: "Archived",
		observed: "Not archived",
	};
	const unavailableValue = await predicateValue(page("missing"), visible);
	assert.equal(unavailableValue.available, false);
	assert.equal(unavailableValue.value, undefined);
	const shown = await predicateValue(page("unavailable"), {
		...visible,
		expected: "unavailable",
		observed: "Ready",
	});
	assert.equal(shown.available, true);
	assert.equal(shown.value, "unavailable");
	const canvas = {
		kind: "canvas_state",
		source: "appState",
		path: ["x"],
		expected: null,
		observed: 0,
	};
	const nullRead = await predicateValue(
		page({ available: true, value: null }),
		canvas,
	);
	assert.equal(nullRead.available, true);
	assert.equal(nullRead.value, null);
	const missingRead = await predicateValue(
		page({ available: false }),
		canvas,
	);
	assert.equal(missingRead.available, false);
	assert.equal(missingRead.value, undefined);
});
