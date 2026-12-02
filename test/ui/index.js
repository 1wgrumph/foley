import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import {
	clip,
	product,
	repo,
	temporary,
	writeJson,
} from "../stages/support.mjs";
import {
	checkKeyboard,
	checkLocalPage,
	checkSeven,
	fixtureRun,
	openStatic,
	pixel,
	screenshotBytes,
	sealRunFolder,
	withBrowser,
} from "./support.mjs";

const pagePath = (dir) => join(dir, "replay.html");
function localRequest(origin, path, method = "GET") {
	const url = new URL(origin);
	assert.equal(url.hostname, "127.0.0.1");
	return new Promise((resolve, reject) => {
		const req = request(
			{
				hostname: url.hostname,
				port: url.port,
				path,
				method,
				signal: AbortSignal.timeout(15000),
			},
			(res) => {
				const chunks = [];
				res.on("data", (chunk) => chunks.push(chunk));
				res.on("end", () =>
					resolve({
						status: res.statusCode,
						headers: res.headers,
						body: Buffer.concat(chunks),
					}),
				);
				res.on("error", reject);
			},
		);
		req.on("error", reject);
		req.end();
	});
}

test("TC-R14-1", { timeout: 120000 }, async () => {
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	await temporary(async (runDir) => {
		const run = fixtureRun(runDir);
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				await checkSeven(view.page, run, runDir);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
});

test("TC-R14-3", { timeout: 120000 }, async () => {
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	const startLive = await product("src/live.mjs", "startLive");
	await temporary(async (root) => {
		const runDir = join(root, "run");
		const outside = join(root, "outside.txt");
		const sentinel = "synthetic outside sentinel";
		writeFileSync(outside, sentinel);
		const markup = "<script>synthetic fixture text</script>";
		const imageMarkup = '<img onerror="synthetic fixture text">';
		const run = fixtureRun(runDir);
		run.steps[0] = { ...run.steps[0], target: markup };
		run.anchors[0] = { ...run.anchors[0], file: imageMarkup };
		writeJson(join(runDir, "run.json"), run);
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				assert.ok(
					(await view.page.getByTestId("steps").innerText()).includes(markup),
				);
				assert.ok(
					(await view.page.getByTestId("location").innerText()).includes(
						imageMarkup,
					),
				);
				assert.equal(await view.page.locator("img[onerror]").count(), 0);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
		const live = await startLive(runDir);
		try {
			for (const path of [
				"/../outside.txt",
				`/${encodeURIComponent(outside)}`,
			]) {
				const response = await localRequest(live.origin, path);
				assert.ok([403, 404].includes(response.status));
				assert.ok(!response.body.toString().includes(sentinel));
			}
			const response = await localRequest(
				live.origin,
				"/screenshots/step-1.png",
			);
			assert.equal(response.status, 200);
			assert.deepEqual(response.body, screenshotBytes(runDir));
			await withBrowser(async (browser) => {
				const context = await browser.newContext({ serviceWorkers: "block" });
				try {
					const unexpected = [];
					await context.route("**/*", (route) => {
						if (
							new URL(route.request().url()).origin === live.origin ||
							/^(data|blob):/.test(route.request().url())
						)
							return route.continue();
						unexpected.push(route.request().url());
						return route.abort();
					});
					const page = await context.newPage();
					await page.goto(live.origin);
					await page.waitForFunction(
						(text) =>
							document
								.querySelector('[data-testid="steps"]')
								?.textContent.includes(text),
						markup,
						{ timeout: 30000 },
					);
					assert.ok(
						(await page.getByTestId("location").innerText()).includes(
							imageMarkup,
						),
					);
					assert.equal(await page.locator("img[onerror]").count(), 0);
					assert.deepEqual(unexpected, []);
				} finally {
					await context.close();
				}
			});
		} finally {
			await live.close();
		}
	});
});

test("TC-R14-4", { timeout: 240000 }, async () => {
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	const { default: AxeBuilder } = await import("@axe-core/playwright");
	await temporary((root) =>
		withBrowser(async (browser) => {
			const evidenceRoot = join(repo, "out", "ui-evidence");
			mkdirSync(evidenceRoot, { recursive: true });
			const evidenceDir = mkdtempSync(join(evidenceRoot, "run-"));
			for (const state of [
				"empty",
				"running",
				"error",
				"disconnected",
				"finished",
			]) {
				const runDir = join(root, state);
				fixtureRun(runDir, state);
				await renderReplay(runDir);
				for (const viewport of [
					{ width: 1280, height: 800 },
					{ width: 390, height: 844 },
				]) {
					const view = await openStatic(browser, pagePath(runDir), viewport);
					try {
						assert.equal(
							await view.page.getByTestId("run-state").innerText(),
							state,
						);
						assert.equal(
							await view.page.evaluate(
								() => document.documentElement.scrollWidth <= innerWidth,
							),
							true,
						);
						const axe = await new AxeBuilder({ page: view.page }).analyze();
						const prefix = join(
							evidenceDir,
							`${state}-${viewport.width}x${viewport.height}`,
						);
						writeJson(`${prefix}.axe.json`, axe);
						const screenshot = await view.page.screenshot({
							path: `${prefix}.png`,
						});
						assert.equal(screenshot.readUInt32BE(16), viewport.width);
						assert.equal(screenshot.readUInt32BE(20), viewport.height);
						assert.deepEqual(
							axe.violations
								.filter(
									(v) =>
										["serious", "critical"].includes(v.impact) ||
										v.id === "color-contrast",
								)
								.map((v) => v.id),
							[],
						);
						const contrastRule = axe.passes.find(
							(rule) => rule.id === "color-contrast",
						);
						const ratios = (contrastRule?.nodes ?? [])
							.flatMap((node) =>
								[...node.any, ...node.all, ...node.none].map(
									(check) => check.data?.contrastRatio,
								),
							)
							.filter(Number.isFinite);
						assert.ok(
							ratios.length > 0 && ratios.every((ratio) => ratio >= 4.5),
							"Text contrast must be at least 4.5:1",
						);
						assert.ok(
							!axe.incomplete.some((rule) => rule.id === "color-contrast"),
							"Unresolved text contrast",
						);
						await checkKeyboard(view.page);
						checkLocalPage(view);
					} finally {
						await view.context.close();
					}
				}
			}
			assert.equal(
				readdirSync(evidenceDir).filter((name) => name.endsWith(".png")).length,
				10,
			);
			// A real axe negative control, independent of the replay renderer.
			const seedContext = await browser.newContext({ serviceWorkers: "block" });
			const page = await seedContext.newPage();
			try {
				await page.setContent(
					`<!doctype html><html lang="en"><title>Fixture</title><img src="data:image/png;base64,${pixel}"></html>`,
				);
				const axe = await new AxeBuilder({ page }).analyze();
				assert.ok(
					axe.violations.some(
						(v) =>
							v.id === "image-alt" &&
							["serious", "critical"].includes(v.impact),
					),
				);
			} finally {
				await seedContext.close();
			}
		}),
	);
});

test("TC-R14-5", { timeout: 120000 }, async () => {
	const startLive = await product("src/live.mjs", "startLive");
	await temporary(async (runDir) => {
		fixtureRun(runDir);
		const live = await startLive(runDir);
		try {
			assert.equal(live.address.address, "127.0.0.1");
			assert.equal(new URL(live.origin).hostname, "127.0.0.1");
			assert.ok(live.address.port > 0);
			const file = join(runDir, "run.json");
			const before = createHash("sha256")
				.update(readFileSync(file))
				.digest("hex");
			assert.equal((await localRequest(live.origin, "/run.json")).status, 200);
			for (const method of ["PUT", "POST"]) {
				assert.ok(
					[403, 405].includes(
						(await localRequest(live.origin, "/run.json", method)).status,
					),
				);
			}
			assert.equal(
				createHash("sha256").update(readFileSync(file)).digest("hex"),
				before,
			);
		} finally {
			await live.close();
		}
		await assert.rejects(
			() => startLive(runDir, { host: "0.0.0.0" }),
			/loopback|host/i,
		);
	});
});

// A run folder whose fix stage kept a patch: its record, diffs and retake.
function fixedRun(runDir, fix = {}) {
	mkdirSync(join(runDir, "fix", "retake"), { recursive: true });
	copyFileSync(clip, join(runDir, "fix", "retake", "retake.mp4"));
	const diff = (line) =>
		`diff --git a/logic.mjs b/logic.mjs\n--- a/logic.mjs\n+++ b/logic.mjs\n@@ -1,3 +1,3 @@\n export function archiveItem(touched = false) {\n-\treturn touched ? "Archived" : "Not archived";\n+\t${line}\n }\n`;
	writeFileSync(join(runDir, "fix", "patch.diff"), diff('return "Archived";'));
	writeFileSync(
		join(runDir, "fix", "upstream.diff"),
		diff('return "Archived";'),
	);
	const round = {
		kind: "patch",
		reason: "accepted",
		kept_test: [{ exitCode: 0 }, { exitCode: 0 }],
		nearby: {
			files: ["logic.test.mjs"],
			failing_on_bug_build: [],
			exitCode: 0,
		},
		retake: {
			status: "failure_gone",
			video: "fix/retake/retake.mp4",
			replay: "fix/retake/replay.json",
			screenshots: [],
			predicate_value: "Archived",
		},
	};
	writeJson(join(runDir, "fix.json"), {
		schema: "foley.fix/1",
		status: "patch_verified",
		patch: "fix/patch.diff",
		files: [
			{
				path: "logic.mjs",
				sha256_before: "a".repeat(64),
				sha256_after: "b".repeat(64),
			},
		],
		rounds: [{ kind: "patch", reason: "nearby_tests_failed" }, round],
		fixed_build: { exitCode: 0 },
	});
	writeJson(join(runDir, "fix", "retake", "replay.json"), {
		observed: false,
		attempts: [
			{
				predicate_value: "Archived",
				predicate_available: true,
				observed_before: false,
			},
		],
		events: [],
	});
	const document = fixtureRun(runDir, "finished", {
		model_calls: [
			{ stage: "fix", status: "ok", callIds: ["c1"], cost_micro_usd: 30 },
			{ stage: "fix", status: "ok", callIds: ["c2"], cost_micro_usd: 30 },
		],
		fix: {
			status: "patch_verified",
			summary: "Archive every item, touched or not",
			rounds: 2,
			patch: "fix/patch.diff",
			files: ["logic.mjs"],
			upstream: "fix/upstream.diff",
			retake: {
				status: "failure_gone",
				video: "fix/retake/retake.mp4",
				replay: "fix/retake/replay.json",
				screenshots: [],
			},
			...fix,
		},
	});
	sealRunFolder(runDir);
	return document;
}

test("TC-FIX-6", { timeout: 240000 }, async () => {
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	const { default: AxeBuilder } = await import("@axe-core/playwright");
	await temporary(async (runDir) => {
		fixedRun(runDir);
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			for (const viewport of [
				{ width: 1280, height: 800 },
				{ width: 390, height: 844 },
			]) {
				const view = await openStatic(browser, pagePath(runDir), viewport);
				try {
					const fix = view.page.getByTestId("fix");
					await fix.waitFor({ state: "visible" });
					// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
					const text = await fix.innerText();
					// Headings are set in capitals by the style sheet.
					for (const shown of [
						"Patch verified",
						"Archive every item, touched or not",
						"Patched build · PASS · test run 2×",
						"Nearby tests · PASS · 1 file",
						"Fixed build · PASS",
						"Retake · failure gone",
						'+\treturn "Archived";',
						"Fixed build’s change",
						"2 patch rounds · 2 model turns · $0.000060",
						"patch · nearby tests failed",
					])
						assert.ok(
							text.toLowerCase().includes(shown.toLowerCase()),
							`Fix section lacks ${shown}`,
						);
					const retake = view.page.getByTestId("retake");
					await retake.waitFor({ state: "visible" });
					await view.page.waitForFunction(() =>
						[...document.querySelectorAll(".retake video")].every(
							(v) => v.readyState >= 1 && /^data:/.test(v.currentSrc),
						),
					);
					assert.deepEqual(
						await retake
							.locator("video")
							.evaluateAll((all) =>
								all.map((v) => v.getAttribute("aria-label")),
							),
						[
							"Reporter recording on the bug build",
							"Foley's retake of the same steps on the patched build",
						],
					);
					await view.page.getByRole("button", { name: "Play both" }).click();
					await view.page.waitForFunction(() =>
						[...document.querySelectorAll(".retake video")].every(
							(v) => !v.paused,
						),
					);
					assert.equal(
						await view.page.evaluate(
							() => document.documentElement.scrollWidth <= innerWidth,
						),
						true,
					);
					const axe = await new AxeBuilder({ page: view.page }).analyze();
					assert.deepEqual(
						axe.violations
							.filter(
								(v) =>
									["serious", "critical"].includes(v.impact) ||
									v.id === "color-contrast",
							)
							.map((v) => v.id),
						[],
					);
					checkLocalPage(view);
				} finally {
					await view.context.close();
				}
			}
		});
	});
	// A rejected patch shows its reason and no retake.
	await temporary(async (runDir) => {
		fixedRun(runDir, {
			status: "patch_rejected",
			reason: "nearby_tests_failed",
			summary: undefined,
			patch: undefined,
			files: undefined,
			upstream: undefined,
			retake: undefined,
		});
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				assert.match(
					// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
					await view.page.getByTestId("fix").innerText(),
					/Patch rejected · nearby tests failed/,
				);
				assert.equal(await view.page.getByTestId("retake").isVisible(), false);
				assert.equal(await view.page.getByTestId("patch").isVisible(), false);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
});

test("TC-FIX-7/retake-poster", { timeout: 240000 }, async () => {
	// The retake video stands on a frame after the first step, and a run with
	// no model calls and a reason-less rejection still renders.
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	await temporary(async (runDir) => {
		fixedRun(runDir, {
			retake: {
				status: "failure_gone",
				video: "fix/retake/retake.mp4",
				replay: "fix/retake/replay.json",
				screenshots: ["fix/retake/screenshots/001.png"],
			},
		});
		const shot = join(runDir, "fix", "retake", "screenshots", "001.png");
		mkdirSync(join(runDir, "fix", "retake", "screenshots"), {
			recursive: true,
		});
		writeFileSync(
			shot,
			readFileSync(join(runDir, "screenshots", "step-1.png")),
		);
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				await view.page.waitForFunction(() =>
					[...document.querySelectorAll(".retake video")].every(
						(video) => video.readyState >= 1,
					),
				);
				const poster = await view.page
					.locator(".retake video")
					.nth(1)
					.getAttribute("poster");
				assert.ok(
					typeof poster === "string" && poster.startsWith("data:"),
					"Retake video has no poster frame",
				);
			} finally {
				await view.context.close();
			}
		});
	});
	await temporary(async (runDir) => {
		fixedRun(runDir, {
			status: "refused_isolation",
			reason: undefined,
			summary: undefined,
			patch: undefined,
			files: undefined,
			upstream: undefined,
			retake: undefined,
		});
		const run = JSON.parse(readFileSync(join(runDir, "run.json"), "utf8"));
		delete run.model_calls;
		delete run.fix.reason;
		writeJson(join(runDir, "run.json"), run);
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				assert.match(
					// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
					await view.page.getByTestId("fix").innerText(),
					/refused isolation/i,
				);
			} finally {
				await view.context.close();
			}
		});
	});
});

test("TC-FIX-11/rejected-ui", { timeout: 240000 }, async () => {
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	// A rejected run renders the rejected-retake section with predicate
	// values, even without a verified patch.
	await temporary(async (runDir) => {
		fixtureRun(runDir, "finished", {
			model_calls: [
				{ stage: "fix", status: "ok", callIds: ["c1"], cost_micro_usd: 30 },
			],
			fix: {
				status: "patch_rejected",
				reason: "retake_shows_failure",
				rounds: 1,
				rejected_retakes: [
					{
						round: 1,
						status: "shows_failure",
						video: "fix/rejected/1/retake.webm",
						replay: "fix/rejected/1/replay.json",
						screenshots: ["fix/rejected/1/screenshots/001.png"],
						predicate_value: "Not archived",
						nearby_files: 1,
						files: ["logic.mjs"],
					},
				],
			},
		});
		mkdirSync(join(runDir, "fix", "rejected", "1", "screenshots"), {
			recursive: true,
		});
		copyFileSync(clip, join(runDir, "fix", "rejected", "1", "retake.webm"));
		copyFileSync(
			join(runDir, "screenshots", "step-1.png"),
			join(runDir, "fix", "rejected", "1", "screenshots", "001.png"),
		);
		writeJson(join(runDir, "fix", "rejected", "1", "replay.json"), {
			attempts: [{ predicate_value: "Not archived" }],
			screenshots: [{ path: "screenshots/001.png", t_s: 1, action: "click" }],
			events: [],
			observed: true,
		});
		writeJson(join(runDir, "fix.json"), {
			schema: "foley.fix/1",
			status: "patch_rejected",
			rounds: [
				{
					kind: "patch",
					reason: "retake_shows_failure",
					files: ["logic.mjs"],
					kept_test: [{ exitCode: 0 }, { exitCode: 0 }],
					nearby: {
						files: ["logic.test.mjs"],
						failing_on_bug_build: [],
						exitCode: 0,
					},
					retake: {
						status: "shows_failure",
						predicate_value: "Not archived",
						video: "fix/rejected/1/retake.webm",
						replay: "fix/rejected/1/replay.json",
						screenshots: ["fix/rejected/1/screenshots/001.png"],
					},
				},
			],
		});
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			for (const viewport of [
				{ width: 1280, height: 800 },
				{ width: 390, height: 844 },
			]) {
				const view = await openStatic(browser, pagePath(runDir), viewport);
				try {
					const section = view.page.getByTestId("retake-rejected");
					await section.waitFor({ state: "visible" });
					// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
					const text = await section.innerText();
					for (const shown of [
						"The retake rejected this patch",
						"Archived",
						"Not archived",
						"The kept test passed twice and 1 nearby test files passed; the retake still showed the failure, so Foley rejected the patch",
						"logic.mjs",
					])
						assert.ok(text.includes(shown), `Rejected section lacks ${shown}`);
					assert.ok(
						text.includes(
							'The page check still read "Not archived", the failure value; the fix needed "Archived"',
						),
						"Rejected note must name both the failure value and the expected value",
					);
					assert.equal(
						await section.locator("video").count(),
						2,
						"Rejected section must show reporter and rejected video",
					);
					assert.equal(
						await view.page.getByTestId("retake").isVisible(),
						false,
					);
					assert.equal(
						await view.page.evaluate(
							() => document.documentElement.scrollWidth <= innerWidth,
						),
						true,
						"Rejected section must not overflow at phone width",
					);
					checkLocalPage(view);
				} finally {
					await view.context.close();
				}
			}
		});
	});
	// A run without a retake_shows_failure round does not render the section.
	await temporary(async (runDir) => {
		fixtureRun(runDir, "finished", {
			model_calls: [
				{ stage: "fix", status: "ok", callIds: ["c1"], cost_micro_usd: 30 },
			],
			fix: {
				status: "patch_rejected",
				reason: "nearby_tests_failed",
				rounds: 1,
			},
		});
		writeJson(join(runDir, "fix.json"), {
			schema: "foley.fix/1",
			status: "patch_rejected",
			rounds: [{ kind: "patch", reason: "nearby_tests_failed" }],
		});
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				assert.equal(
					await view.page.getByTestId("retake-rejected").isVisible(),
					false,
				);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
});

test("TC-FIX-11/historical-missing", { timeout: 240000 }, async () => {
	// Historical: a run made before fix/rejected/ existed has a rejected
	// round whose media were deleted. Export must not fail; the evidence is
	// unavailable and the page still renders.
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	await temporary(async (runDir) => {
		fixtureRun(runDir, "finished", {
			model_calls: [
				{ stage: "fix", status: "ok", callIds: ["c1"], cost_micro_usd: 30 },
			],
			fix: {
				status: "patch_rejected",
				reason: "retake_shows_failure",
				rounds: 1,
				rejected_retakes: [
					{
						round: 1,
						status: "shows_failure",
						video: "fix/rejected/1/retake.webm",
						replay: "fix/rejected/1/replay.json",
						screenshots: ["fix/rejected/1/screenshots/001.png"],
						predicate_value: "Not archived",
						nearby_files: 1,
						files: ["logic.mjs"],
					},
				],
			},
		});
		writeJson(join(runDir, "fix.json"), {
			schema: "foley.fix/1",
			status: "patch_rejected",
			rounds: [
				{
					kind: "patch",
					reason: "retake_shows_failure",
					files: ["logic.mjs"],
					kept_test: [{ exitCode: 0 }, { exitCode: 0 }],
					nearby: {
						files: ["logic.test.mjs"],
						failing_on_bug_build: [],
						exitCode: 0,
					},
					retake: {
						status: "shows_failure",
						predicate_value: "Not archived",
						video: "fix/retake/retake.webm",
						replay: "fix/retake/replay.json",
						screenshots: ["fix/retake/screenshots/001.png"],
					},
				},
			],
		});
		// No fix/rejected/ or fix/retake/ files: both recorded paths are deleted.
		await assert.doesNotReject(
			() => renderReplay(runDir),
			"export must not fail for deleted rejected media",
		);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				assert.deepEqual(view.errors, []);
				const section = view.page.getByTestId("retake-rejected");
				// The rejected media is not at its own fix/rejected/ folder, so it
				// must not be shown as the accepted recording. The section is
				// hidden or shows a missing video, never the wrong file.
				const visible = await section.isVisible();
				if (visible) {
					// biome-ignore lint/performance/useDomNodeTextContent: Assert text.
					const text = await section.innerText();
					assert.ok(
						!text.includes("Foley’s rejected retake") ||
							text.includes("No video") ||
							text.includes("unavailable"),
						"Missing evidence must be marked unavailable",
					);
				} else {
					assert.equal(
						visible,
						false,
						"Evidence unavailable by hidden section is allowed",
					);
				}
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
});

test("TC-FIX-11/historical-conflict", { timeout: 240000 }, async () => {
	// Historical rejected-then-accepted: both rounds point at fix/retake/...
	// The rejected section must never show the accepted recording.
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	await temporary(async (runDir) => {
		fixtureRun(runDir, "finished", {
			model_calls: [
				{ stage: "fix", status: "ok", callIds: ["c1"], cost_micro_usd: 30 },
				{ stage: "fix", status: "ok", callIds: ["c2"], cost_micro_usd: 30 },
			],
			fix: {
				status: "patch_verified",
				summary: "Archive every item",
				rounds: 2,
				patch: "fix/patch.diff",
				files: ["logic.mjs"],
				upstream: "fix/upstream.diff",
				retake: {
					status: "failure_gone",
					video: "fix/retake/retake.webm",
					replay: "fix/retake/replay.json",
					screenshots: ["fix/retake/screenshots/001.png"],
				},
				rejected_retakes: [
					{
						round: 1,
						status: "shows_failure",
						video: "fix/retake/retake.webm",
						replay: "fix/retake/replay.json",
						screenshots: ["fix/retake/screenshots/001.png"],
						predicate_value: "Not archived",
						nearby_files: 1,
						files: ["logic.mjs"],
					},
				],
			},
		});
		mkdirSync(join(runDir, "fix", "retake", "screenshots"), {
			recursive: true,
		});
		copyFileSync(clip, join(runDir, "fix", "retake", "retake.webm"));
		copyFileSync(
			join(runDir, "screenshots", "step-1.png"),
			join(runDir, "fix", "retake", "screenshots", "001.png"),
		);
		writeJson(join(runDir, "fix", "retake", "replay.json"), {
			attempts: [{ predicate_value: "Archived" }],
			screenshots: [{ path: "screenshots/001.png", t_s: 1, action: "click" }],
			events: [],
			observed: false,
		});
		writeFileSync(
			join(runDir, "fix", "patch.diff"),
			"diff --git a/logic.mjs\n",
		);
		writeFileSync(
			join(runDir, "fix", "upstream.diff"),
			"diff --git a/logic.mjs\n",
		);
		writeJson(join(runDir, "fix.json"), {
			schema: "foley.fix/1",
			status: "patch_verified",
			rounds: [
				{
					kind: "patch",
					reason: "retake_shows_failure",
					files: ["logic.mjs"],
					kept_test: [{ exitCode: 0 }, { exitCode: 0 }],
					nearby: {
						files: ["logic.test.mjs"],
						failing_on_bug_build: [],
						exitCode: 0,
					},
					retake: {
						status: "shows_failure",
						predicate_value: "Not archived",
						video: "fix/retake/retake.webm",
						replay: "fix/retake/replay.json",
						screenshots: ["fix/retake/screenshots/001.png"],
					},
				},
				{
					kind: "patch",
					reason: "accepted",
					files: ["logic.mjs"],
					kept_test: [{ exitCode: 0 }, { exitCode: 0 }],
					nearby: {
						files: ["logic.test.mjs"],
						failing_on_bug_build: [],
						exitCode: 0,
					},
					retake: {
						status: "failure_gone",
						predicate_value: "Archived",
						video: "fix/retake/retake.webm",
						replay: "fix/retake/replay.json",
						screenshots: ["fix/retake/screenshots/001.png"],
					},
				},
			],
		});
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				// Accepted retake shows its video
				const accepted = view.page.getByTestId("retake");
				await accepted.waitFor({ state: "visible" });
				assert.equal(
					await view.page.getByTestId("retake-rejected").isVisible(),
					false,
					"Rejected section must not show the accepted recording from fix/retake/",
				);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
});

test("TC-FIX-11/observed-before", { timeout: 240000 }, async () => {
	// When the predicate already holds on the freshly loaded patched page, no
	// predicate_value is recorded and the steps were never replayed.
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	await temporary(async (runDir) => {
		mkdirSync(join(runDir, "fix", "rejected", "1"), { recursive: true });
		copyFileSync(clip, join(runDir, "fix", "rejected", "1", "retake.webm"));
		writeJson(join(runDir, "fix", "rejected", "1", "replay.json"), {
			attempts: [{ observed_before: true }],
			screenshots: [],
			events: [],
			observed: false,
		});
		fixtureRun(runDir, "finished", {
			model_calls: [
				{ stage: "fix", status: "ok", callIds: ["c1"], cost_micro_usd: 30 },
			],
			fix: {
				status: "patch_rejected",
				reason: "retake_shows_failure",
				rounds: 1,
				rejected_retakes: [
					{
						round: 1,
						status: "shows_failure",
						video: "fix/rejected/1/retake.webm",
						replay: "fix/rejected/1/replay.json",
						screenshots: [],
						predicate_value: undefined,
						nearby_files: 1,
						files: ["logic.mjs"],
					},
				],
			},
		});
		writeJson(join(runDir, "fix.json"), {
			schema: "foley.fix/1",
			status: "patch_rejected",
			rounds: [
				{
					kind: "patch",
					reason: "retake_shows_failure",
					files: ["logic.mjs"],
					kept_test: [{ exitCode: 0 }, { exitCode: 0 }],
					nearby: {
						files: ["logic.test.mjs"],
						failing_on_bug_build: [],
						exitCode: 0,
					},
					retake: {
						status: "shows_failure",
						predicate_available: false,
						observed_before: true,
						video: "fix/rejected/1/retake.webm",
						replay: "fix/rejected/1/replay.json",
						screenshots: [],
					},
				},
			],
		});
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			for (const viewport of [
				{ width: 1280, height: 800 },
				{ width: 390, height: 844 },
			]) {
				const view = await openStatic(browser, pagePath(runDir), viewport);
				try {
					const section = view.page.getByTestId("retake-rejected");
					await section.waitFor({ state: "visible" });
					// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
					const text = await section.innerText();
					assert.ok(
						text.includes(
							"failure state was present as soon as the patched page loaded",
						) || text.includes("value not recorded"),
						"Must say what was observed when predicate held before",
					);
					assert.ok(
						!text.includes('The page check read "Not archived"') &&
							!text.includes('still read "Not archived"'),
						"Must not substitute the original failure value",
					);
					assert.ok(
						!text.includes("Foley replayed the reproducing steps"),
						"Must not claim steps were replayed when predicate held before",
					);
				} finally {
					await view.context.close();
				}
			}
		});
	});
});

test("TC-FIX-11/retake-wording", { timeout: 240000 }, async () => {
	// The accepted note names the expected value and the bug-build value; the
	// rejected note with no recorded value names the fix-needed value.
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	await temporary(async (runDir) => {
		fixedRun(runDir);
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				const retake = view.page.getByTestId("retake");
				await retake.waitFor({ state: "visible" });
				// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
				const text = await retake.innerText();
				assert.ok(
					text.includes(
						'The page check read "Archived", the expected value; on the bug build it read "Not archived"',
					),
					"Accepted note must name the expected and bug-build values",
				);
				assert.ok(
					!text.includes("where the failure value is"),
					"Accepted note must not use the old wording",
				);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
	await temporary(async (runDir) => {
		mkdirSync(join(runDir, "fix", "rejected", "1"), { recursive: true });
		copyFileSync(clip, join(runDir, "fix", "rejected", "1", "retake.webm"));
		fixtureRun(runDir, "finished", {
			model_calls: [
				{ stage: "fix", status: "ok", callIds: ["c1"], cost_micro_usd: 30 },
			],
			fix: {
				status: "patch_rejected",
				reason: "retake_shows_failure",
				rounds: 1,
				rejected_retakes: [
					{
						round: 1,
						status: "shows_failure",
						video: "fix/rejected/1/retake.webm",
						replay: "fix/rejected/1/replay.json",
						screenshots: [],
						nearby_files: 1,
						files: ["logic.mjs"],
					},
				],
			},
		});
		writeJson(join(runDir, "fix.json"), {
			schema: "foley.fix/1",
			status: "patch_rejected",
			rounds: [
				{
					kind: "patch",
					reason: "retake_shows_failure",
					files: ["logic.mjs"],
					kept_test: [{ exitCode: 0 }, { exitCode: 0 }],
					nearby: {
						files: ["logic.test.mjs"],
						failing_on_bug_build: [],
						exitCode: 0,
					},
					retake: {
						status: "shows_failure",
						video: "fix/rejected/1/retake.webm",
						replay: "fix/rejected/1/replay.json",
						screenshots: [],
					},
				},
			],
		});
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				const section = view.page.getByTestId("retake-rejected");
				await section.waitFor({ state: "visible" });
				// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
				const text = await section.innerText();
				assert.ok(
					text.includes(
						'but the page check value was not recorded; the fix needed "Archived"',
					),
					"Unrecorded note must name the fix-needed value",
				);
				assert.ok(
					!text.includes("where the failure value is"),
					"Unrecorded note must not use the old wording",
				);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
});

test("TC-R14-7/mov-type", { timeout: 120000 }, async () => {
	// A .mov recording (H.264 QuickTime) must embed as video/mp4 so Chrome plays it.
	const snapshot = await product("ui/render.mjs", "snapshot");
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	const { realpath } = await import("node:fs/promises");
	await temporary(async (runDir) => {
		const run = fixtureRun(runDir);
		copyFileSync(clip, join(runDir, "recording.mov"));
		run.recording = "recording.mov";
		writeJson(join(runDir, "run.json"), run);
		const data = await snapshot(await realpath(runDir), true);
		assert.match(
			data.assets["recording.mov"],
			/^data:video\/mp4;base64,/,
			".mov must embed as video/mp4",
		);
		await renderReplay(runDir);
		const html = readFileSync(join(runDir, "replay.html"), "utf8");
		assert.ok(
			html.includes("data:video/mp4;base64,"),
			"Replay page must embed recording.mov as video/mp4",
		);
		assert.ok(
			!html.includes("data:video/quicktime;base64,"),
			"Replay page must not embed recording.mov as video/quicktime",
		);
	});
});

test("TC-FIX-11/accepted-wording-repair", { timeout: 240000 }, async () => {
	// P2-1: a recorded null stays null, a missing value says not recorded,
	// and only a value equal to the expected value is called the expected value.
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	await temporary(async (runDir) => {
		fixedRun(runDir);
		const runPath = join(runDir, "run.json");
		const run = JSON.parse(readFileSync(runPath, "utf8"));
		run.predicate = {
			kind: "canvas_state",
			source: "appState",
			path: ["x"],
			expected: null,
			observed: 0,
		};
		writeJson(runPath, run);
		const fixPath = join(runDir, "fix.json");
		const fixRecord = JSON.parse(readFileSync(fixPath, "utf8"));
		fixRecord.rounds.at(-1).retake.predicate_value = null;
		fixRecord.rounds.at(-1).retake.predicate_available = true;
		writeJson(fixPath, fixRecord);
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				const retake = view.page.getByTestId("retake");
				await retake.waitFor({ state: "visible" });
				// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
				const text = await retake.innerText();
				assert.ok(
					text.includes(
						"The page check read null, the expected value; on the bug build it read 0",
					),
					"Recorded null must stay null and be named the expected value",
				);
				assert.ok(
					!text.includes('"unavailable", the expected value'),
					"Recorded null must not render as unavailable",
				);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
	await temporary(async (runDir) => {
		fixedRun(runDir);
		const fixPath = join(runDir, "fix.json");
		const fixRecord = JSON.parse(readFileSync(fixPath, "utf8"));
		delete fixRecord.rounds.at(-1).retake.predicate_value;
		fixRecord.rounds.at(-1).retake.predicate_available = false;
		writeJson(fixPath, fixRecord);
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				const retake = view.page.getByTestId("retake");
				await retake.waitFor({ state: "visible" });
				// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
				const text = await retake.innerText();
				assert.ok(
					text.includes(
						'but the page check value was not recorded; on the bug build it read "Not archived"',
					),
					"Missing value must say it was not recorded",
				);
				assert.ok(
					!text.includes(", the expected value"),
					"Missing value must not be called the expected value",
				);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
	await temporary(async (runDir) => {
		fixedRun(runDir);
		const fixPath = join(runDir, "fix.json");
		const fixRecord = JSON.parse(readFileSync(fixPath, "utf8"));
		fixRecord.rounds.at(-1).retake.predicate_value = "Still loading";
		writeJson(fixPath, fixRecord);
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				const retake = view.page.getByTestId("retake");
				await retake.waitFor({ state: "visible" });
				// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
				const text = await retake.innerText();
				assert.ok(
					text.includes(
						'The page check read "Still loading"; on the bug build it read "Not archived"',
					),
					"Differing value must be read without the expected-value claim",
				);
				assert.ok(
					!text.includes(", the expected value"),
					"Differing value must not be called the expected value",
				);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
});

test("TC-FIX-11/rejected-changed-value", { timeout: 240000 }, async () => {
	// P2-2: the failure check and the later value read happen at different
	// moments. When the recorded value differs from the failure value, the
	// note must not label the later value as the failure value.
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	await temporary(async (runDir) => {
		fixtureRun(runDir, "finished", {
			model_calls: [
				{ stage: "fix", status: "ok", callIds: ["c1"], cost_micro_usd: 30 },
			],
			fix: {
				status: "patch_rejected",
				reason: "retake_shows_failure",
				rounds: 1,
				rejected_retakes: [
					{
						round: 1,
						status: "shows_failure",
						video: "fix/rejected/1/retake.webm",
						replay: "fix/rejected/1/replay.json",
						screenshots: ["fix/rejected/1/screenshots/001.png"],
						predicate_value: "Archived",
						nearby_files: 1,
						files: ["logic.mjs"],
					},
				],
			},
		});
		mkdirSync(join(runDir, "fix", "rejected", "1", "screenshots"), {
			recursive: true,
		});
		copyFileSync(clip, join(runDir, "fix", "rejected", "1", "retake.webm"));
		copyFileSync(
			join(runDir, "screenshots", "step-1.png"),
			join(runDir, "fix", "rejected", "1", "screenshots", "001.png"),
		);
		writeJson(join(runDir, "fix", "rejected", "1", "replay.json"), {
			attempts: [{ predicate_value: "Archived" }],
			screenshots: [{ path: "screenshots/001.png", t_s: 1, action: "click" }],
			events: [],
			observed: true,
		});
		writeJson(join(runDir, "fix.json"), {
			schema: "foley.fix/1",
			status: "patch_rejected",
			rounds: [
				{
					kind: "patch",
					reason: "retake_shows_failure",
					files: ["logic.mjs"],
					kept_test: [{ exitCode: 0 }, { exitCode: 0 }],
					nearby: {
						files: ["logic.test.mjs"],
						failing_on_bug_build: [],
						exitCode: 0,
					},
					retake: {
						status: "shows_failure",
						predicate_value: "Archived",
						video: "fix/rejected/1/retake.webm",
						replay: "fix/rejected/1/replay.json",
						screenshots: ["fix/rejected/1/screenshots/001.png"],
					},
				},
			],
		});
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				const section = view.page.getByTestId("retake-rejected");
				await section.waitFor({ state: "visible" });
				// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
				const text = await section.innerText();
				assert.ok(
					text.includes(
						'The retake detected the failure and the page later read "Archived"; the fix needed "Archived"',
					),
					"Changed value must distinguish the failure from the later read",
				);
				assert.ok(
					!text.includes('still read "Archived", the failure value'),
					"Changed value must not be labeled the failure value",
				);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
});

test("TC-R14-7/mov-boundaries", { timeout: 120000 }, async () => {
	// P3: the video/mp4 workaround is for embedded data URLs only. The live
	// server still serves QuickTime bytes as video/quicktime.
	const snapshot = await product("ui/render.mjs", "snapshot");
	const startLive = await product("src/live.mjs", "startLive");
	const { realpath } = await import("node:fs/promises");
	await temporary(async (runDir) => {
		const run = fixtureRun(runDir);
		copyFileSync(clip, join(runDir, "recording.mov"));
		run.recording = "recording.mov";
		writeJson(join(runDir, "run.json"), run);
		const data = await snapshot(await realpath(runDir), true);
		assert.match(
			data.assets["recording.mov"],
			/^data:video\/mp4;base64,/,
			".mov must embed as video/mp4",
		);
		const live = await startLive(runDir);
		try {
			const response = await localRequest(live.origin, "/recording.mov");
			assert.equal(response.status, 200);
			assert.equal(
				response.headers["content-type"],
				"video/quicktime",
				".mov must serve as video/quicktime over HTTP",
			);
			assert.deepEqual(response.body, readFileSync(clip));
		} finally {
			await live.close();
		}
	});
});

test("TC-DRAFT-UI", { timeout: 240000 }, async () => {
	const renderReplay = await product("ui/render.mjs", "renderReplay");
	const draftPr = await product("src/draft-pr.mjs", "draftPr");
	const { default: AxeBuilder } = await import("@axe-core/playwright");
	// Without a draft the section does not render.
	await temporary(async (runDir) => {
		fixedRun(runDir);
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			const view = await openStatic(browser, pagePath(runDir));
			try {
				assert.equal(
					await view.page.getByTestId("draft-pr").isVisible(),
					false,
					"No draft section without upstream files",
				);
				checkLocalPage(view);
			} finally {
				await view.context.close();
			}
		});
	});
	// With a draft the section shows the rendered text, escaped, and a
	// download link whose bytes are the patch.
	await temporary(async (runDir) => {
		fixedRun(runDir);
		const run = JSON.parse(readFileSync(join(runDir, "run.json"), "utf8"));
		run.title = "Archive shows the wrong status";
		writeJson(join(runDir, "run.json"), run);
		sealRunFolder(runDir);
		await draftPr(runDir);
		const draftPath = join(runDir, "upstream", "PULL_REQUEST.md");
		const patchPath = join(runDir, "upstream", "changes.patch");
		// Append markup-shaped text: the page must show it as text, not run it.
		writeFileSync(
			draftPath,
			`${readFileSync(draftPath, "utf8")}\n<script>synthetic draft script</script>\n`,
		);
		const patchBytes = readFileSync(patchPath);
		await renderReplay(runDir);
		await withBrowser(async (browser) => {
			for (const viewport of [
				{ width: 1280, height: 800 },
				{ width: 390, height: 844 },
			]) {
				const view = await openStatic(browser, pagePath(runDir), viewport);
				try {
					const section = view.page.getByTestId("draft-pr");
					await section.waitFor({ state: "visible" });
					// biome-ignore lint/performance/useDomNodeTextContent: Assert rendered text.
					const text = await section.innerText();
					for (const shown of [
						"Draft pull request",
						"Fix: Archive shows the wrong status",
						"Written by Muse Ember 1.0 through Foley",
					]) {
						assert.ok(text.includes(shown), `Draft section lacks ${shown}`);
					}
					assert.ok(
						text.includes("<script>synthetic draft script</script>"),
						"Draft markup must be shown as text",
					);
					assert.equal(
						await view.page
							.locator("script")
							.filter({ hasText: "synthetic draft script" })
							.count(),
						0,
						"Draft markup must not create a script element",
					);
					const href = await view.page
						.getByTestId("draft-pr-download")
						.getAttribute("href");
					assert.ok(
						typeof href === "string" &&
							href.startsWith("data:text/plain;base64,"),
						"Patch must embed as a data URL",
					);
					assert.deepEqual(
						Buffer.from(href.split(",", 2)[1], "base64"),
						patchBytes,
						"Downloaded patch differs from upstream/changes.patch",
					);
					assert.equal(
						await view.page.evaluate(
							() => document.documentElement.scrollWidth <= innerWidth,
						),
						true,
						"Draft section must not overflow at phone width",
					);
					const axe = await new AxeBuilder({ page: view.page }).analyze();
					assert.deepEqual(
						axe.violations
							.filter(
								(v) =>
									["serious", "critical"].includes(v.impact) ||
									v.id === "color-contrast",
							)
							.map((v) => v.id),
						[],
					);
					checkLocalPage(view);
				} finally {
					await view.context.close();
				}
			}
		});
	});
});
