const byId = (id) => document.getElementById(id);
const human = (value) => String(value ?? "").replaceAll("_", " ");
const stamp = (seconds = 0) => {
	const sec = Math.floor(Math.max(0, Number(seconds) || 0));
	return [Math.floor(sec / 60), sec % 60]
		.map((n) => String(n).padStart(2, "0"))
		.join(":");
};
const money = (micros) => `$${(micros / 1e6).toFixed(6)}`;
function element(tag, value, cls) {
	const node = document.createElement(tag);
	if (value != null) node.textContent = value;
	if (cls) node.className = cls;
	return node;
}
function pair(label, value) {
	const row = element("div", null, "pair");
	row.append(element("span", label), element("code", value));
	return row;
}
const empty = (text) => element("p", text, "muted");
const list = (value) => (Array.isArray(value) ? value : []);
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const live = byId("data").textContent === "null";
let snapshot;
let moments = [];
let selected = 0;
let video;

const CLAIMS_FAILURE = [
	"reproduced",
	"proof_verified",
	"failure_observed",
	"failing_test_no_control",
];
const FIXED_BUILD_CONFLICT =
	"The fixed build shows the same failure, so this is not counted as a reproduction";

function status(state, notice = "") {
	const run = snapshot?.run;
	byId("state").textContent = state;
	byId("notice").hidden = !notice;
	byId("notice").textContent = notice;
	const connected = live && state !== "disconnected";
	document.body.dataset.live = String(connected);
	byId("mode").textContent = connected
		? "Live replay"
		: state === "disconnected"
			? "Saved snapshot"
			: "Recorded replay";
	const verdict = run?.verdict;
	const observed = snapshot?.observed ?? run?.replay?.observed;
	const reproduction = snapshot?.reproStatus ?? run?.replay?.status;
	const stopped = list(run?.replay?.events).findLast(
		(event) => event.type === "stopped",
	);
	const refused = [
		snapshot?.proof?.status,
		stopped?.reason,
		run?.error,
		reproduction,
	].find((value) => /refus/i.test(value ?? ""));
	let badge = human(verdict || state);
	let detail = "";
	if (observed === true) detail = "Failure observed in the browser";
	if (observed === false || reproduction === "not_reproduced")
		detail = "Not reproduced";
	if (refused) detail = human(refused);
	// A verdict that claims the failure without the browser having seen it, or a
	// failure the fixed build shows too: the steps do not isolate the bug.
	const conflict = reproduction === "fixed_build_conflict";
	if (conflict || (observed === false && CLAIMS_FAILURE.includes(verdict)))
		badge = "Conflicting evidence";
	if (conflict) detail = FIXED_BUILD_CONFLICT;
	if (state === "error" || state === "loading") badge = state;
	byId("badge").textContent = badge;
	byId("badge").dataset.tone =
		badge === "proof verified"
			? "good"
			: /error|refus|miss|not reproduced|conflicting/i.test(badge)
				? "bad"
				: "";
	byId("summary").textContent = detail;
}

function actionText(entry) {
	return [
		human(entry.action),
		entry.target ??
			entry.detail ??
			(entry.type !== "action" ? entry.reason : null),
	]
		.filter(Boolean)
		.join(" · ");
}

function usage(entry) {
	const parts = [];
	const tokens = [
		entry.input_tokens,
		entry.cached_input_tokens,
		entry.output_tokens,
	];
	if (tokens.some(count))
		parts.push(`${tokens.filter(count).reduce((a, b) => a + b, 0)} tokens`);
	if (count(entry.cost_micro_usd)) parts.push(`${entry.cost_micro_usd} µUSD`);
	return parts.join(" · ");
}

// The selected frame and its timeline row describe the same recorded action.
function explanations(event, timelineRow = false) {
	const fields = element("dl", null, "explanations");
	for (const [key, label] of [
		["observation", "Observation"],
		["reason", "Reason"],
	]) {
		const value = element("dd", event?.[key] ?? "Not recorded");
		if (timelineRow) value.dataset.testid = `step-${key}`;
		fields.append(element("dt", label), value);
	}
	return fields;
}

function buildMoments(run) {
	const steps = list(run.steps);
	const actions = list(run.replay?.events).filter(
		(event) => event.type === "action",
	);
	const result = [];
	let nextStep = 0;
	// Capture and recording use different clocks. Match an executed target, then seek the source timestamp.
	for (const shot of list(run.replay?.screenshots)) {
		const actionIndex = actions.findIndex(
			(event) => event.action === shot.action,
		);
		const event = actionIndex >= 0 ? actions.splice(actionIndex, 1)[0] : null;
		const match = steps.findIndex(
			(step, i) =>
				i >= nextStep &&
				step.action === shot.action &&
				(step.t_s === shot.t_s ||
					(event?.detail &&
						[step.selector, step.target, `text=${step.target}`].includes(
							event.detail,
						))),
		);
		while (nextStep < match) {
			result.push({
				step: steps[nextStep],
				index: nextStep,
				time: steps[nextStep].t_s,
			});
			nextStep++;
		}
		if (match >= 0) {
			result.push({
				step: steps[match],
				index: match,
				time: steps[match].t_s,
				shot,
				event,
			});
			nextStep++;
		} else result.push({ shot, event, time: result.at(-1)?.time ?? 0 });
	}
	for (let i = nextStep; i < steps.length; i++)
		result.push({ step: steps[i], index: i, time: steps[i].t_s });
	return result;
}

function asset(name) {
	return Object.hasOwn(snapshot.assets, name) ? snapshot.assets[name] : null;
}

function showFrame(moment) {
	const frame = byId("frame");
	const shot = moment?.shot;
	if (!shot || !asset(shot.path)) {
		frame.replaceChildren(element("span", "No frame for this moment"));
		return;
	}
	const caption =
		actionText(moment.event ?? moment.step ?? shot) || "Screenshot";
	const image = element("img");
	image.src = asset(shot.path);
	image.alt = `Ember's browser at ${stamp(shot.t_s)}, ${caption}`;
	const marked = element("div", null, "marked-frame");
	marked.append(image, element("span", caption, "action-mark"));
	frame.replaceChildren(marked);
}

function selectMoment(index, seek = true) {
	selected = index;
	const moment = moments[index];
	const step = moment?.event ?? moment?.step ?? moment?.shot;
	const decision = byId("decision");
	if (moment) {
		const reported = { ...moment.event, ...moment.step };
		decision.replaceChildren(
			explanations(moment.event),
			element(
				"p",
				usage(reported) || "Step usage unreported",
				"decision-usage",
			),
		);
	} else
		decision.replaceChildren(
			element("p", "Waiting for an action.", "decision-empty"),
		);
	byId("active").textContent = step
		? actionText(step) || "Captured frame"
		: "Waiting for actions";
	byId("clock").textContent = stamp(moment?.time);
	byId("position").textContent = moment
		? `Moment ${index + 1} of ${moments.length}`
		: "";
	byId("prev").disabled = index <= 0;
	byId("next").disabled = index >= moments.length - 1;
	for (const button of byId("steps").querySelectorAll("button"))
		button.setAttribute("aria-current", String(Number(button.value) === index));
	if (seek && video && moment) {
		video.pause();
		video.currentTime = moment.time;
	}
	if (!video && snapshot) {
		const frames = list(snapshot.run.frames);
		const source =
			frames.findLast((f) => f.t_s <= (moment?.time ?? 0)) ?? frames[0];
		if (source && asset(source.path)) {
			const img = element("img");
			img.alt = `Reporter frame at ${stamp(source.t_s)}`;
			img.src = asset(source.path);
			byId("recording").replaceChildren(img);
		}
	}
	showFrame(moment);
}

function recording(run) {
	const url = asset(run.recording);
	if (video && video.getAttribute("src") === url) return;
	video = null;
	if (!url) {
		byId("recording").replaceChildren(element("span", "No recording yet"));
		return;
	}
	video = element("video");
	video.controls = true;
	video.playsInline = true;
	video.preload = "auto";
	video.setAttribute("aria-label", "Reporter recording");
	video.src = url;
	video.addEventListener("timeupdate", () => {
		if (!video || video.paused) return;
		const index = Math.max(
			0,
			moments.findLastIndex((m) => m.time <= video.currentTime),
		);
		if (index !== selected) selectMoment(index, false);
	});
	video.addEventListener(
		"loadedmetadata",
		() => {
			if (video && moments[selected])
				video.currentTime = moments[selected].time;
		},
		{ once: true },
	);
	byId("recording").replaceChildren(video);
}

function timeline(run) {
	const steps = list(run.steps);
	let subtotal = 0;
	const buttons = steps.map((step, i) => {
		const index = moments.findIndex((item) => item.index === i);
		const button = element("button", null, "step");
		button.value = index;
		button.addEventListener("click", () => selectMoment(index));
		const what = element("span");
		const reported = { ...moments[index].event, ...step };
		const charge = reported.cost_micro_usd;
		subtotal = count(subtotal) && count(charge) ? subtotal + charge : null;
		const labels = [usage(reported) || "Step usage unreported"];
		if (count(subtotal)) labels.push(`${subtotal} µUSD through step ${i + 1}`);
		what.append(
			element("strong", actionText(step)),
			element("small", labels.join(" · ")),
		);
		button.append(
			element("span", String(i + 1).padStart(2, "0"), "step-num"),
			what,
			element("span", stamp(step.t_s), "step-time"),
		);
		const row = element("li");
		row.dataset.testid = "replay-step";
		row.append(button, explanations(moments[index].event, true));
		return row;
	});
	byId("steps").replaceChildren(...buttons);
	byId("no-steps").hidden = Boolean(steps.length);
	byId("count").textContent =
		`${steps.length} ${steps.length === 1 ? "step" : "steps"}`;
	const events = list(run.replay?.events);
	const rows = events.map((event) => {
		const row = element("p", null, "feed-line");
		row.append(
			element("span", event.t_s == null ? "—" : stamp(event.t_s), "meta"),
			element("strong", human(event.type)),
			document.createTextNode(
				` · ${[actionText(event), count(event.round) ? `round ${event.round}` : "", usage(event)].filter(Boolean).join(" · ")}`,
			),
		);
		return row;
	});
	byId("feed").dataset.eventCount = events.length;
	byId("feed").replaceChildren(
		...(rows.length ? rows : [empty("No browser events recorded.")]),
	);
}

function runnerLine(attempt) {
	const row = element("div");
	for (const [name, result] of [
		["Bug build", attempt?.bug],
		["Fixed build", attempt?.fixed],
	]) {
		if (!result) continue;
		const exit = result.exitCode;
		const outcome = exit == null ? "STOPPED" : exit === 0 ? "PASS" : "FAIL";
		const chip = element(
			"span",
			`${name} · ${outcome} · exit ${exit ?? "unknown"}`,
			"result",
		);
		chip.dataset.tone = exit === 0 ? "good" : "bad";
		row.append(chip);
	}
	if (!row.childElementCount) row.append(empty("No runner exits recorded"));
	return row;
}

function proofPanel({ run, proof, source }) {
	const section = byId("test");
	section.replaceChildren(
		element(
			"p",
			run.test?.path || "No regression test recorded.",
			"evidence-line",
		),
	);
	const attempts = list(proof?.attempts);
	byId("runners").replaceChildren(
		runnerLine(attempts.at(-1) ?? proof?.rerun_without_ember),
	);
	if (attempts.length > 1) {
		for (const attempt of attempts) {
			section.append(runnerLine(attempt), empty(human(attempt.reason)));
		}
	}
	if (source) section.append(element("pre", source));
}

// Watch's timestamped notes, shown as plain text.
function watchNotes(run) {
	for (const id of ["uncertainty", "narration-evidence"]) {
		const notes = list(run[id.replace("-", "_")]).map((note) => {
			const item = element("li", null, "evidence-line");
			item.append(
				element("code", `${note.t_s}s`),
				element("span", ` ${note.text}`),
			);
			return item;
		});
		byId(id).replaceChildren(
			...(notes.length ? notes : [element("li", "None recorded.", "muted")]),
		);
	}
}

// Two scopes, each labelled: this run's own calls, and everything the issue's
// case has spent over all its runs, which is what the cap limits.
function costMeter(run) {
	const cost = run.cost_micro_usd;
	const spent = count(run.case_cost_micro_usd) ? run.case_cost_micro_usd : cost;
	const runCap = run.case_budget_micro_usd ?? run.cap_micro_usd;
	const cap = count(runCap) ? runCap : 9_000_000;
	const label = count(runCap) ? "Issue cap" : "Project ceiling";
	const meter = byId("cost");
	const amount = (name, micros) => {
		const line = element("p", null, "cost-line");
		line.append(
			element("span", name, "muted"),
			element("span", count(micros) ? money(micros) : "Unreported", "amount"),
		);
		if (count(micros))
			line.append(element("span", ` · ${micros} µUSD`, "muted"));
		return line;
	};
	meter.replaceChildren(
		amount("This run", cost),
		amount("All runs of this issue", spent),
	);
	if (count(spent) && cap > 0) {
		const gauge = element("meter");
		gauge.max = cap;
		gauge.value = Math.min(spent, cap);
		gauge.setAttribute(
			"aria-label",
			`Spend of all runs of this issue as a share of the ${label.toLowerCase()}`,
		);
		meter.append(gauge);
	}
	meter.append(empty(`${label} ${money(cap)}`));
}

// Which target notes the run used, in one line (wave 16 provenance).
function notesLine(run) {
	const text =
		run.notes?.source === "ember"
			? `Notes: ember (model ${run.notes.model}, file sha256 ${run.notes.file_sha256})`
			: "Notes: manifest";
	const section = byId("predicate").closest("section");
	section.querySelector('[data-testid="notes-provenance"]')?.remove();
	const line = element("p", text, "muted");
	line.dataset.testid = "notes-provenance";
	section.prepend(line);
}

function evidence(data) {
	const { run } = data;
	notesLine(run);
	const pred = run.predicate;
	const shown = (v) => (typeof v === "string" ? v : JSON.stringify(v));
	byId("predicate").replaceChildren(
		...(pred
			? [
					pair("Expected", shown(pred.expected)),
					pair("Failure value", shown(pred.observed)),
					pair(
						human(pred.kind),
						pred.selector ??
							pred.message ??
							[pred.source, ...list(pred.path)].join("."),
					),
				]
			: [empty("No failure predicate recorded.")]),
	);
	watchNotes(run);
	const anchors = list(run.anchors).map((a) => {
		const anchor = element("p", null, "evidence-line");
		anchor.append(element("code", `${a.file}:${a.line}`));
		if (a.term) anchor.append(element("span", ` · ${a.term}`, "muted"));
		return anchor;
	});
	byId("anchors").replaceChildren(
		...(anchors.length ? anchors : [empty("No code anchor located.")]),
	);
	costMeter(run);
	const candidates = list(data.candidates);
	byId("no-census").hidden = candidates.length > 0;
	byId("census").replaceChildren(
		...candidates.map(({ issue, status, href }) => {
			const row = element("li");
			row.dataset.testid = "census-row";
			const number = element(href ? "a" : "span", `#${issue}`);
			if (href) number.href = href;
			if (issue === run.issue) number.setAttribute("aria-current", "page");
			row.append(number, element("span", human(status)));
			return row;
		}),
	);
	proofPanel(data);
}

// A diff as text lines, each marked as added, removed or a hunk header.
function diffLines(id, text) {
	const lines = String(text ?? "")
		.replace(/\n$/, "")
		.split("\n");
	const kind = (line) =>
		line.startsWith("@@")
			? "hunk"
			: /^\+(?!\+\+ )/.test(line)
				? "add"
				: /^-(?!-- )/.test(line)
					? "del"
					: null;
	byId(id).replaceChildren(
		...lines.map((line) => element("span", `${line}\n`, kind(line))),
	);
}

function chip(text, good) {
	const node = element("span", text, "result");
	node.dataset.tone = good ? "good" : "bad";
	return node;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The checks of the last patch turn, each as a result chip.
function fixChecks(fix) {
	const turn = list(fix.turns).findLast((t) => t.kind === "patch");
	const chips = [];
	const kept = list(turn?.kept_test);
	if (kept.length) {
		const pass = kept.every((r) => r?.exitCode === 0);
		chips.push(
			chip(
				`Patched build · ${pass ? "PASS" : "FAIL"} · test run ${kept.length}×`,
				pass,
			),
		);
	}
	const nearby = turn?.nearby;
	if (nearby) {
		const n = list(nearby.files).length;
		const pass = n === 0 || nearby.exitCode === 0;
		chips.push(
			chip(
				n
					? `Nearby tests · ${pass ? "PASS" : "FAIL"} · ${plural(n, "file")}`
					: "Nearby tests · none found",
				pass,
			),
		);
	}
	if (fix.fixed_build)
		chips.push(
			chip(
				`Fixed build · ${fix.fixed_build.exitCode === 0 ? "PASS" : "FAIL"}`,
				fix.fixed_build.exitCode === 0,
			),
		);
	const retake = turn?.retake?.status;
	if (retake && retake !== "unavailable")
		chips.push(chip(`Retake · ${human(retake)}`, retake === "failure_gone"));
	return chips;
}

function fixPanel({ run, fix }) {
	byId("fix-checks").closest("section").hidden = !fix;
	if (!fix) return;
	const verified = fix.status === "patch_verified";
	const patches = list(fix.turns).filter((t) => t.kind === "patch").length;
	byId("fix-meta").textContent = [
		plural(patches, "patch round"),
		plural(list(fix.turns).length, "model turn"),
		count(fix.cost_micro_usd) ? money(fix.cost_micro_usd) : "",
	]
		.filter(Boolean)
		.join(" · ");
	byId("fix-summary").replaceChildren(
		chip(
			verified
				? "Patch verified"
				: `Patch rejected · ${human(fix.reason ?? fix.status)}`,
			verified,
		),
		document.createTextNode(` ${fix.summary ?? ""}`),
	);
	byId("fix-checks").replaceChildren(...fixChecks(fix));
	const diffs = byId("patch").closest(".diffs");
	diffs.hidden = fix.patch_text == null;
	diffLines("patch", fix.patch_text);
	byId("upstream-box").hidden = fix.upstream_text == null;
	byId("upstream-heading").textContent = run.pair
		? `Upstream fix · ${run.pair.fix_commit.slice(0, 7)}`
		: "Fixed build’s change";
	if (fix.upstream_text === "")
		byId("upstream").replaceChildren(
			element("span", "The fixed build does not change these files."),
		);
	else diffLines("upstream", fix.upstream_text);
	byId("fix-turns").replaceChildren(
		...list(fix.turns).map((t) =>
			element(
				"li",
				[human(t.kind), human(t.reason), t.rule ? human(t.rule) : ""]
					.filter(Boolean)
					.join(" · "),
			),
		),
	);
}

// One labelled video for the retake view, kept across redraws.
function retakeVideo(id, url, label, poster) {
	const box = byId(id);
	const current = box.querySelector("video");
	if (current?.getAttribute("src") === url) return;
	if (!url) {
		box.replaceChildren(element("span", "No video"));
		return;
	}
	const media = element("video");
	media.controls = true;
	media.playsInline = true;
	media.muted = true;
	media.preload = "auto";
	media.setAttribute("aria-label", label);
	media.src = url;
	if (poster) media.poster = poster;
	box.replaceChildren(media);
}

function retakePanel({ run, fix }) {
	const retake = fix?.retake;
	byId("retake-before").closest("section").hidden = !retake;
	if (!retake) return;
	retakeVideo(
		"retake-before",
		asset(run.recording),
		"Reporter recording on the bug build",
	);
	// The video starts while the page loads: its first frame is blank white.
	// A frame after the first step stands in until playback begins.
	const poster = asset((retake.screenshots ?? [])[0]);
	retakeVideo(
		"retake-after",
		asset(retake.video),
		"Foley's retake of the same steps on the patched build",
		poster,
	);
	const value = list(fix.turns).findLast((t) => t.retake)?.retake?.value;
	byId("retake-tag").textContent =
		retake.status === "failure_gone"
			? "Patched build · failure gone"
			: human(retake.status);
	const bugRead = `on the bug build it read ${JSON.stringify(run.predicate?.observed)}`;
	byId("retake-note").textContent =
		value === undefined
			? `Foley replayed the reproducing steps on a page built from Ember’s patch, but the page check value was not recorded; ${bugRead}.`
			: value === run.predicate?.expected
				? `Foley replayed the reproducing steps on a page built from Ember’s patch. The page check read ${JSON.stringify(value)}, the expected value; ${bugRead}.`
				: `Foley replayed the reproducing steps on a page built from Ember’s patch. The page check read ${JSON.stringify(value)}; ${bugRead}.`;
}

function rejectedPanel({ run, fix }) {
	const section = byId("retake-rejected");
	if (!section) return;
	let rejected = list(fix?.rejected);
	if (!rejected.length)
		rejected = list(fix?.rejected_retakes).filter(
			(r) =>
				(r?.status === "shows_failure" ||
					r?.reason === "retake_shows_failure") &&
				typeof r.video === "string" &&
				Number.isSafeInteger(r.round) &&
				r.video.startsWith(`fix/rejected/${r.round}/`),
		);
	if (!rejected.length) {
		let patchIndex = 0;
		rejected = [];
		for (const t of list(fix?.turns)) {
			if (t?.kind === "patch") patchIndex++;
			if (
				t?.reason === "retake_shows_failure" ||
				t?.retake?.status === "shows_failure"
			) {
				if (!t.retake?.video) continue;
				if (!t.retake.video.startsWith(`fix/rejected/${patchIndex}/`)) continue;
				rejected.push({
					video: t.retake.video,
					replay: t.retake.replay,
					screenshots: t.retake.screenshots ?? [],
					status: t.retake.status,
					predicate_value: t.retake.value,
					predicate_available: t.retake.predicate_available,
					observed_before: t.retake.observed_before,
					nearby_files: list(t.nearby?.files).length,
					files: list(t.files),
				});
			}
		}
	}
	section.hidden = !rejected.length;
	if (!rejected.length) return;
	const last = rejected.at(-1);
	byId("retake-rejected-count").textContent =
		rejected.length > 1
			? `${rejected.length} patches rejected by the retake`
			: "";
	retakeVideo(
		"retake-rejected-before",
		asset(run.recording),
		"Reporter recording on the bug build",
	);
	const poster = asset((last.screenshots ?? [])[0]);
	retakeVideo(
		"retake-rejected-after",
		asset(last.video),
		"Foley's rejected retake of the same steps on the patched build",
		poster,
	);
	byId("retake-rejected-tag").textContent = "Patched build · failure shown";
	const shown = (v) => (typeof v === "string" ? v : JSON.stringify(v));
	const expected = run.predicate
		? shown(run.predicate.expected)
		: "unavailable";
	const observed = run.predicate
		? shown(run.predicate.observed)
		: "unavailable";
	let note;
	if (last.observed_before) {
		note =
			"The failure state was present as soon as the patched page loaded, so the reproducing steps were not replayed.";
	} else if (last.predicate_value === undefined) {
		note = `Foley replayed the reproducing steps on a page built from Ember’s patch, but the page check value was not recorded; the fix needed ${JSON.stringify(run.predicate?.expected)}.`;
	} else if (last.predicate_value === run.predicate?.observed) {
		note = `Foley replayed the reproducing steps on a page built from Ember’s patch. The page check still read ${JSON.stringify(last.predicate_value)}, the failure value; the fix needed ${JSON.stringify(run.predicate?.expected)}.`;
	} else {
		note = `Foley replayed the reproducing steps on a page built from Ember’s patch. The retake detected the failure and the page later read ${JSON.stringify(last.predicate_value)}; the fix needed ${JSON.stringify(run.predicate?.expected)}.`;
	}
	byId("retake-rejected-note").textContent = note;
	const n = Number.isSafeInteger(last.nearby_files) ? last.nearby_files : 0;
	const files = list(last.files);
	byId("retake-rejected-details").replaceChildren(
		pair("Expected", expected),
		pair("Failure value", observed),
		element(
			"p",
			`The kept test passed twice and ${n} nearby test files passed; the retake still showed the failure, so Foley rejected the patch`,
			"muted",
		),
		...files.map((file) => element("p", file, "evidence-line")),
	);
}

// The draft pull request, when one was written: its text as escaped text,
// and a download link for the combined patch, embedded like other media.
function draftPanel(data) {
	const section = byId("draft-pr");
	if (!section) return;
	const draft = data.upstream ?? null;
	section.hidden = !draft;
	if (!draft) return;
	byId("draft-pr-body").replaceChildren(element("span", draft.text));
	const href = asset("upstream/changes.patch");
	const linkBox = byId("draft-pr-link");
	if (!href) {
		linkBox.replaceChildren();
		return;
	}
	const link = element("a", "Download changes.patch");
	link.href = href;
	link.download = "changes.patch";
	link.dataset.testid = "draft-pr-download";
	linkBox.replaceChildren(link);
}

byId("play-both").addEventListener("click", () => {
	for (const media of document.querySelectorAll(".retake video")) {
		media.currentTime = 0;
		void media.play().catch(() => {});
	}
});

// Recorded steps can arrive before their browser frames. Follow the newest capture.
function latestCapture() {
	return Math.max(
		0,
		moments.findLastIndex((moment) => moment.shot),
	);
}

function draw(data) {
	const prior = moments[selected];
	const follow =
		(!snapshot && data.run.state === "finished") ||
		(live && (!snapshot || selected === latestCapture()));
	const focus = document.activeElement.closest("#steps button")?.value;
	snapshot = data;
	const { run } = data;
	moments = buildMoments(run);
	const title = run.title || run.steps?.[0]?.target || "Issue replay";
	byId("title").textContent = title;
	document.title = `${title} · Foley`;
	byId("issue").textContent = [
		`Issue #${run.issue}`,
		run.fixture ? "Synthetic fixture" : "",
		`rev ${run.target_revision.slice(0, 8)}`,
	]
		.filter(Boolean)
		.join("  /  ");
	status(
		run.state,
		run.state === "disconnected"
			? "Connection lost. Showing the last received run."
			: run.error,
	);
	byId("source-kind").textContent =
		run.recording?.split(".").at(-1) ?? (run.frames?.length ? "Frames" : "");
	const n = list(run.replay?.screenshots).length;
	byId("frame-count").textContent = `${n} ${n === 1 ? "frame" : "frames"}`;
	recording(run);
	timeline(run);
	evidence(data);
	fixPanel(data);
	retakePanel(data);
	rejectedPanel(data);
	draftPanel(data);
	const index = follow
		? latestCapture()
		: moments.findIndex(
				(m) => m.time === prior?.time && m.index === prior?.index,
			);
	selectMoment(Math.max(0, index), !prior || follow);
	if (focus != null)
		byId("steps")
			.querySelector(`button[value="${Number(focus)}"]`)
			?.focus({ preventScroll: true });
}
byId("prev").addEventListener("click", () => selectMoment(selected - 1));
byId("next").addEventListener("click", () => selectMoment(selected + 1));

// Cache received media as local blobs so scrubbing still works after disconnect.
async function receiveMedia(data, cache) {
	let complete = true;
	for (const [name, path] of Object.entries(data.assets)) {
		if (!cache.has(path)) {
			const response = await fetch(path);
			if (!response.ok) {
				delete data.assets[name];
				complete = false;
				continue;
			}
			cache.set(path, URL.createObjectURL(await response.blob()));
		}
		data.assets[name] = cache.get(path);
	}
	return complete;
}

async function refresh(previous, cache) {
	const response = await fetch("/run.json?view=replay", { cache: "no-store" });
	if (!response.ok) {
		const waiting = response.status === 404 && !snapshot;
		status(
			waiting ? "loading" : "error",
			waiting ? "Waiting for the first run record." : "Run data unavailable.",
		);
		return previous;
	}
	const text = await response.text();
	if (text === previous) {
		if (byId("state").textContent !== snapshot.run.state)
			status(snapshot.run.state, snapshot.run.error);
		return previous;
	}
	const data = JSON.parse(text);
	const complete = await receiveMedia(data, cache);
	draw(data);
	return complete ? text : null;
}

async function poll() {
	const cache = new Map();
	let previous;
	for (;;) {
		try {
			previous = await refresh(previous, cache);
		} catch {
			status(
				"disconnected",
				snapshot
					? "Connection lost. Showing the last received run."
					: "Connection lost before the first run record.",
			);
			return;
		}
		await new Promise((resolve) => setTimeout(resolve, 750));
	}
}

if (live) {
	status("loading", "Waiting for the first run record.");
	void poll();
} else {
	draw(JSON.parse(byId("data").textContent));
}
