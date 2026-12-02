# Foley

Foley closes the loop on a bug report with a screen recording:
bug video in, then a reproduced failure, a regression test that fails on the
bug and passes on the fix, a source patch written by Muse Ember and verified
by Foley, and a retake — the reporter's steps replayed on the patched build
with the bug gone. The only model is Muse Ember (`muse-ember-1.0`) through
the Meta Model API. Foley gives Ember the video and the issue title, not the
issue body; see [Limits and disclosure](#limits-and-disclosure).

## Two verified results: Excalidraw issues 9852 and 10855

### 9852: a known pair with a fixed-build control

Bug: pressing E while drawing a multi-point line switches Excalidraw to the
eraser. Foley ran on the reporter's recording, and the issue's bug and fix
commits, with no human edit of its output.

| | Value | Source |
| --- | --- | --- |
| In | The reporter's 23.4 s screen recording | `ffprobe` on `out/demo/9852-fix-retake/recording.mp4` |
| Test out | A Vitest test written by Ember that reaches the failing state through pointer and keyboard input only. It fails on bug commit `4ce70b8` with `expected 'eraser' to be 'line'` and passes on fix commit `cce5001`. Rerun with no model: bug exit 1, fixed exit 0 | [`docs/evidence/9852-core-proof.json`](docs/evidence/9852-core-proof.json), [`trace/9852/replies.json`](trace/9852/replies.json) (the test, both runner outputs, the patch and the retake record) |
| Patch out | Ember's patch adds an early return to `actionToggleEraserTool`'s `perform` in `packages/excalidraw/actions/actionCanvas.tsx` while `appState.multiElement` is set. Foley kept it (`patch_verified`): the kept test passed twice with it, the nearby action tests still passed, and the retake on the patched build showed `line`, not `eraser` (`failure_gone`). The upstream fix (`cce5001`) changes the same action's `keyTest` instead: same action and file, different guard | [`trace/9852/replies.json`](trace/9852/replies.json) `fix`; `out/demo/9852-fix-retake/fix/patch.diff` beside `fix/upstream.diff` |
| Pipeline time | 241 s | [`docs/evidence/9852-repeats.txt`](docs/evidence/9852-repeats.txt) run 31 |
| Cost | $0.017368 for 15 model calls: Watch $0.005953 (2 calls), reproduction $0.002990 (5), proof $0.003275 (1), fix $0.005150 (7) | [`trace/9852/calls.json`](trace/9852/calls.json), [`trace/9852/summary.json`](trace/9852/summary.json) |
| Repeat rate, two revisions | Across two revisions, 9852 verified 2 of 5 runs (`49de02d`: 1 of 2, runs 41–42, run 42 verified; `e092c4d`: 1 of 3, runs 43–45, run 44 verified, both retake `failure_gone`); runs 37 and 38 reached a proof but both patches were rejected by a retake defect fixed in PR #6. Wave 5 (fix stage): 2 of the 6 runs that made calls reached a proof, and both gave a verified patch with retake `failure_gone`; a 7th run was refused at the issue's $0.50 case cap before any call. After the wave-4 review repair: 6 of 10 verified. Before it: 5 of 5 at commit `17791cf` and 3 of 5 at `00e38f7`, under looser rules (see [Repeatability](#repeatability-of-9852)) | [`docs/evidence/9852-repeats.txt`](docs/evidence/9852-repeats.txt), [`docs/evidence/w4-rescore.json`](docs/evidence/w4-rescore.json) |

This is run 31 of issue 9852, made on 2026-11-30 on code head `f904792`. It
replaces run 24 (2026-11-25, proof only) as the demo run. The pair runs are
target-assisted: a person wrote notes about Excalidraw that Foley sends with
each request, and revised them after earlier misses. See
[Limits and disclosure](#limits-and-disclosure).

How Foley uses Muse Ember:

- Watch: Ember reads frames sampled from the recording, 1 per second, and
  returns the steps and a failure condition that Foley can check on the page.
  Ember also accepts the video itself. Video costs about one fifth as many
  tokens, but Watch found 6 of 8 actions from video against 8 of 8 from
  frames, so Foley sends frames.
- Reproduce: Ember sees a 1280 by 720 screenshot each turn and answers with
  key presses and pointer clicks, moves and drags at pixel coordinates.
  Foley's own check of the page decides whether the failure showed.
- Prove: Ember writes the test in the target's own Vitest. Foley runs it in a
  sandbox with no network and no key, on both builds.
- Fix: Ember searches and reads the target's source through bounded grep and
  read turns, then proposes a search-and-replace patch. Foley keeps it only
  on its own evidence (kept test twice, nearby tests, and the retake), never
  on the model's word.
- Ember's native computer-use call was measured on the same flow. It
  reproduced the failure for $0.000373 in 9.0 s, against $0.000631 in 4.6 s for
  Foley's screenshot-and-JSON loop. Foley keeps the loop; see
  [Results](#native-computer-use-against-the-loop).

The replay page for this run is `out/demo/9852-fix-retake/replay.html`. It is
written by the run and is not committed, because it embeds the reporter's
recording. Its Retake view plays that recording beside Foley's retake on
Ember's patched build, and its Fix section shows Ember's patch beside the
upstream fix. It lists this run's 15 model calls and shows two amounts, each
labelled: this run ($0.017368) and all runs of issue 9852 so far ($0.435677).
The prompt and token trace in [`trace/9852/`](trace/9852/) is the same run.

### 10855: an open issue with no fixed-build control

Bug: holding H flickers Excalidraw's hand tool to the previous tool. Issue
10855 is still open and has no upstream fix, so the kept test has no
fixed-build control and the patch is checked by Foley, not reviewed by a
person. On 2026-12-01, on the PR #12 head `3fc514d` (try 4, with the
per-issue cap raised to $0.40; the $9.00 total stop unchanged), Foley
verified a patch after its retake rejected Ember's first attempt
(`patch_verified`, retake `failure_gone`, $0.015356; see
[Final-code runs, 2026-12-01](#final-code-runs-2026-12-01)). Ember's first
patch passed the kept test twice and the nearby tests, and the retake still
showed the failure (`activeTool.type` observed `diamond`, expected `hand`),
so Foley rejected it; that retake is kept at `fix/rejected/1/`. Its second
patch — in `packages/excalidraw/components/App.tsx`, ignore key-repeat for
tool shortcuts, and do not toggle the hand tool off when H is pressed
again — passed the kept test twice, the nearby tests, and the retake. The
patch also changes behaviour (pressing H twice no longer returns to the
previous tool), which a maintainer might not accept. Observer: orchestrator,
Claude Code / Claude Opus 5.5; i7; target revision `eaa7fa3`. Source:
[`docs/evidence/live-2026-12-01.json`](docs/evidence/live-2026-12-01.json).
The draft pull request for this verified run is in
[`docs/evidence/10855-draft/PULL_REQUEST.md`](docs/evidence/10855-draft/PULL_REQUEST.md),
with the patch in
[`docs/evidence/10855-draft/changes.patch`](docs/evidence/10855-draft/changes.patch),
which applies with `git apply --check` at `eaa7fa3`. Produce the same draft
for a verified run with `foley draft-pr <runDir>`, which writes
`upstream/PULL_REQUEST.md` and `upstream/changes.patch` and also
`replay-draft.html`, the draft-enabled replay page, beside the run's
`replay.html`. It makes no model call. The patch is Ember's change plus the
kept test; Excalidraw is MIT licensed.

## Results

Every live figure below comes from runs on 2026-11-25, except the wave-5 fix
runs (9852 runs 30 to 42), which ran on 2026-11-30, the census rerun and
the final-code runs (9852 runs 43 to 45; census tries 1 to 4 for 10855 and
9049), which ran on 2026-12-01, and the wave-16 runs (15 open-issue runs,
9 runs of 9852 with Ember-written notes, the 10855 draft pull request),
which ran on 2026-12-01 to 2026-12-02. Amounts are from the Foley ledger,
which records the usage the API reports at the published prices.

### Three real bug-and-fix pairs

Each pair is an Excalidraw issue with a recording, a bug commit and the commit
that fixed it (`fixtures/pairs/pairs.json`).

| Issue | Runs | Result | Spend (S5) | Cause |
| --- | --- | --- | --- | --- |
| 9852 | 45; first verified on run 9 | `proof_verified`, `patch_verified` | $0.125794 (S5) | Verified. Runs 1 to 8 missed while the product was being fixed; see Limits. Runs 10 to 29 are the repeat runs below; runs 30 to 36 are the wave-5 fix runs, runs 37 to 42 the merged-code runs and runs 43 to 45 the final-code runs, in [Fix and Retake](#fix-and-retake-9852-wave-5) and [Final-code runs, 2026-12-01](#final-code-runs-2026-12-01) |
| 10840 | 11 | not verified | $0.192960 | The failure needs Alt+R, K, Escape, Alt+R. Ember reached view mode and the laser but never pressed Escape, in 24 attempts over 8 runs. Key presses do not show in the recording |
| 8418 | 5 | not verified | $0.039742 | The reporter asks for a label change. The fix instead turns the button green, adds an icon and disables it, and the label stays. No text condition from the report separates the two builds. Runs 4 and 5 were recorded as `failure_observed` for steps that the fixed build also showed; under the repaired rule they are `attempted_miss` |

Sources: [`docs/evidence/pairs-runs-summary.json`](docs/evidence/pairs-runs-summary.json)
(run verdicts as recorded), [`docs/evidence/w4-rescore.json`](docs/evidence/w4-rescore.json)
(the two rescored 8418 rows), `logs/S5-RETURN.md` (spend per pair and causes).

### Fix and Retake: 9852, wave 5

Wave 5 added the fix stage. Seven unchanged runs of `foley run --pair 9852`
on head `f904792` followed on 2026-11-30. The ledger stood at $2.711697
before them.

| Run | Outcome | Run cost | Pipeline time |
| --- | --- | --- | --- |
| 30 | `attempted_miss` (`fixed_build_conflict`) | $0.020454 | n/a |
| 31 | `proof_verified` + `patch_verified`, retake `failure_gone` (the demo run) | $0.017368 | 241 s |
| 32 | `attempted_miss` (`not_reproduced`) | $0.018697 | 94.5 s |
| 33 | `attempted_miss` (`not_reproduced`) | $0.025234 | 172 s |
| 34 | `proof_verified` + `patch_verified`, retake `failure_gone` | $0.006788 | 105 s |
| 35 | `attempted_miss` (`not_reproduced`) | $0.008984 | 75.6 s |
| 36 | Refused before any call: `budget_refused`, the issue's $0.50 case cap reached | $0 | 1.4 s |

- Of the 6 runs that made calls, 2 reached a proof. Both proved runs gave a
  verified patch whose retake no longer showed the failure. No run reached a
  proof and then failed the fix stage, so these runs say nothing about how
  often Ember's patches are rejected after a proof.
- In the demo run (run 31), the fix stage made 7 Ember calls for $0.005150:
  grep, read, grep and grep turns, then three patch rounds. The first round
  failed when the patched page could not be built (`page_build_failed`), the
  second was refused as `invalid_patch`, and the third was accepted. Ember's
  summary of the accepted patch reads: "Block eraser toggle while a linear
  element is being drawn (multiElement), matching other tool-switch
  restrictions."
- Ember's patch and the upstream fix (`cce5001`, Excalidraw PR #11571) change
  the same action in the same file, `actionToggleEraserTool` in
  `packages/excalidraw/actions/actionCanvas.tsx`, with a different guard:
  Ember returns early from `perform` while `appState.multiElement` is set;
  upstream changes `keyTest` so E is ignored while a new element, or an
  editing or dragging linear element, is active. Ember's guard covers the
  reported interaction; it is not the upstream fix, and no person has
  reviewed it. Foley checked it; that is all `patch_verified` claims.
- In all three `not_reproduced` misses, Watch's failure condition was
  correct (`activeTool.type` expected `line`, observed `eraser`), but
  reproduction did not show it. The reproduction code did not change in
  wave 5.
- After run 36 the ledger stood at $2.809222, of which the fix stage had
  spent $0.006937 in total.
- **On the merged code** (runs 37 to 42, 2026-11-30): the review repairs in
  PR #5 broke the retake on Excalidraw. Runs 37 and 38 reached a proof, and
  their retakes read `line`, but page requests that the origin lock blocked
  were counted as failed steps, so both patches were rejected
  (`retake_inconclusive`). PR #6 fixed that rule (test
  `TC-FIX-8/origin-blocked`). On `main` `49de02d`, run 42 gave
  `proof_verified` and `patch_verified`, retake `failure_gone`, for
  $0.018453 in 250 s; run 41 was a `fixed_build_conflict` miss. Runs 39 and
  40 were `not_reproduced`. For these six runs the issue's case cap was
  raised to $1.00 and then $1.50; the $9.00 stop did not change. On the
  final retake code (`e092c4d`, after PRs #9 to #11), runs 43 to 45 gave one
  more verified patch and are detailed in
  [Final-code runs, 2026-12-01](#final-code-runs-2026-12-01).

Sources: [`docs/evidence/9852-repeats.txt`](docs/evidence/9852-repeats.txt)
(runs 30 to 42), [`trace/9852/`](trace/9852/) (run 31),
[`docs/evidence/9852-core-proof.json`](docs/evidence/9852-core-proof.json),
[`docs/evidence/spend-summary.json`](docs/evidence/spend-summary.json).

### Repeatability of 9852

Each row is repeat runs of `foley run --pair 9852` on unchanged product code, except the last row, which spans two revisions (`49de02d` and `e092c4d`).

| Code | Runs verified | Cost per run | Pipeline time per run |
| --- | --- | --- | --- |
| Wave 5, with the fix stage (`f904792`) | 2 of 6 runs that made calls, both also `patch_verified`; 1 run refused at the case cap | $0.006788 to $0.017368 verified; $0.008984 to $0.025234 missed | 105 to 241 s verified; 75.6 to 172 s missed (one miss not timed) |
| After the review repair (`2e1fece`, `1e1a018`) | 6 of 10 | $0.004165 to $0.011802 verified; $0.013028 to $0.035714 missed | 65 to 107 s verified; 71 to 231 s missed |
| Commit `17791cf`, before the repair | 5 of 5 as recorded | $0.005059 to $0.007482 | 59 to 76 s |
| Commit `00e38f7`, before the repair | 3 of 5 as recorded | $0.013285 to $0.031716 | 111 to 182 s |
| Across two revisions (runs 41 to 45: `49de02d` 1 of 2, `e092c4d` 1 of 3) | 2 of 5 verified a patch (run 42 on `49de02d`, run 44 on `e092c4d`) | $0.014918 to $0.018453 verified; $0.017223 to $0.025347 missed or rejected | 143 to 250 s verified; 110 to 196 s missed or rejected |

- The wave-5 row is runs 30 to 36, the merged-code runs 37 to 40 are detailed
  in [Fix and Retake](#fix-and-retake-9852-wave-5) above, and the
  two-revision row (runs 41 to 45) is the current number: on `main` `49de02d`
  run 41 missed (`fixed_build_conflict`) and run 42 verified
  (`failure_gone`); on `e092c4d` (after PRs #9 to #11) run 43 was
  `failure_observed`, run 44 verified a patch (retake `failure_gone`) and
  run 45 reached a proof and was rejected (`invalid_patch`). Runs 37 and 38
  reached a proof but both patches were rejected (`retake_inconclusive`)
  by a retake defect that PR #6 fixed. In the second row, all
  six kept tests were read: each uses only keyboard, pointer and toolbar
  input.
- The four misses after the repair: in two, Watch chose a wrong failure
  condition (one that the page cannot read, and one with expected and
  observed reversed). In the other two, the reproducing steps showed the same
  value on the fixed build, so Foley recorded `fixed_build_conflict` and asked
  for no test. The code before the repair would have passed those two on to
  proof.
- The two earlier rows counted product verdicts under looser rules. Of the
  nine tests verified before the repair (runs 9 and 12 to 19), seven drive
  the interaction through input. Two (runs 12 and 18) set the line-in-progress
  state through Excalidraw's test API; the repaired proof stage refuses such
  a test before it runs.
- These rates are not an untouched benchmark. The target notes were revised
  after misses on this issue.
- At `00e38f7` both misses came from Watch choosing a wrong failure condition
  and Foley keeping it across Watch rounds. Commit `17791cf` drops a
  condition that the bug build contradicts.

Sources: [`docs/evidence/9852-repeats.txt`](docs/evidence/9852-repeats.txt),
[`docs/evidence/w4-rescore.json`](docs/evidence/w4-rescore.json).

### Held-out evaluation, 8 issues

The 8 held-out issues (`fixtures/eval/held-out.json`) were chosen in the first
slice and kept apart from the tuning set (`changelog.d/wave-1.md`). They
have no fixed build, so the best result is `failure_observed`.

| Run | Code | `failure_observed` | Proofs | Top-1 and top-5 code location | Cost per issue, this run | Time |
| --- | --- | --- | --- | --- | --- | --- |
| Blind run | `00e38f7`, frozen | 1 of 8 (9812) | 0 | unavailable (0 of 8 labelled) | $0.017187 | 715 s |
| Diagnostic rerun, not blind | `17791cf` | 2 of 8 (9812, 9710) | 0 | unavailable (0 of 8 labelled) | $0.034280 | 1,677 s |

- The held-out result is the blind run: 1 of 8.
- The blind run was made on frozen code. Its output showed one defect that
  stopped 6 of the 7 misses: Ember often writes a sentence before its JSON
  object, and the client refused the whole reply. Commit `969faa0` fixed this
  after the freeze. The client now reads the JSON object that follows the
  text.
- The rerun came after that fix and after five fixes found on census issues.
  It is a diagnostic, not a held-out estimate. No one opened the held-out
  issues or recordings, but the code changed in response to this set's
  results.
- The held-out set is now spent. A blind estimate for the current code needs
  a new frozen set.
- Code location accuracy is not measured. No held-out entry carries an
  expected file, so top-1 and top-5 are unavailable. The two stored reports
  print 0 for both; that 0 is a missing label, not a measured miss, and
  `foley eval` now reports `null` with the label count.

Sources: [`docs/evidence/heldout-run1-report.json`](docs/evidence/heldout-run1-report.json),
[`docs/evidence/heldout-run2-report.json`](docs/evidence/heldout-run2-report.json),
`logs/S6-RETURN.md` and `logs/S6b-RETURN.md`. The rerun's cost per issue is
its own ledger spend ($0.274241) divided by 8. The stored rerun report prints
$0.051467, which adds the blind run's spend for each issue; `foley eval` now
scores each issue's latest run and reports the issue's total beside it.

### Census of 50 Excalidraw bug reports with video

`fixtures/census/census.json` lists 50 issues with a recording, dated
2026-11-24, at Excalidraw commit `eaa7fa3`. Every issue has one status.

| Status | Rerun, commit `17791cf` | First run (S6) |
| --- | --- | --- |
| `failure_observed` | 11 | 5 |
| `attempted_miss` | 25 | 31 |
| `unsupported_device` (touch, pen, mobile, Firefox or macOS only) | 12 | 12 |
| `excluded_sensitive_or_security` | 2 | 2 |
| Total | 50 | 50 |

- `failure_observed` means that Ember's actions brought the pinned build into
  the state that Watch's failure condition names, and Foley's page check read
  the observed value. It does not mean that the bug is confirmed against a
  fix, because census issues have no fixed build. It does not mean that the
  condition is the reporter's bug, because Ember chooses the condition.
- In the first census, no issue kept a failing test. All 11 proofs were
  rejected: 10 because Ember's test passed on the bug build or failed on
  values unrelated to the condition, and 1 because the test errored. The
  2026-12-01 rerun below kept failing tests with no fixed-build control for 2
  of the 11 issues in 10 of 10 runs and verified no patch; the final-code
  runs later on 2026-12-01 verified a patch on 10855 (see
  [Final-code runs, 2026-12-01](#final-code-runs-2026-12-01)); the
  wave-16 open-issue runs on 2026-12-01/02 kept a failing test once in 15
  runs and verified no patch (see
  [Wave 16, 2026-12-01/02](#wave-16-2026-12-0102)).
- All 25 misses are "failure not shown": reproduction ran, but the page never
  showed the condition's value.
- The 8 held-out issues are among the 36 attempted, with their second-run
  status.

Sources: [`docs/evidence/census-summary.json`](docs/evidence/census-summary.json),
[`docs/evidence/census-rows.json`](docs/evidence/census-rows.json).

### Census rerun with the target profile (2026-12-01)

The retake rejected 4 patches that had passed Ember's own test and the
nearby tests, because its replay on a page built from the patch still showed
the failure. These are failing tests with no fixed-build control. This
rerun verified no patch; the final-code runs later on 2026-12-01 verified
one, on open issue 10855 (see
[Final-code runs, 2026-12-01](#final-code-runs-2026-12-01)), and the
wave-16 open-issue runs on 2026-12-01/02 verified none in 15 runs (see
[Wave 16, 2026-12-01/02](#wave-16-2026-12-0102)).

Observer: orchestrator, Claude Code / Claude Opus 5.5; i7; 2026-12-01;
target revision `eaa7fa3`. The 11 census issues that reached
`failure_observed` in the first census were rerun with `foley backlog` on
`main` `74a3405`, with the pair target profile (notes, `refused_test_calls`,
1024 MiB) now applied to census runs.

- Batch 1 results: 2 issues kept a failing test (`failing_test_no_control`):
  **10855** (the hand tool flickers to the previous tool while H is held;
  the predicate `appState.activeTool.type` expected `hand`, observed
  `diamond`) and **9049** (the eraser does not delete strokes;
  `elements[0].isDeleted` expected true, observed false). 2 reproduced,
  but Ember's test did not show the failure (`failure_observed`): 12720 and
  9240. 7 were not reproduced this time (`attempted_miss`): 10480, 10863,
  9509, 9710, 9782, 9812, 9815.
- Repeats: 10855 and 9049 ran 5 times each in total: batch 1, 2 retries on
  `74a3405`, and 2 runs on `0684244` after PR #10 widened the fix stage's
  tool budget. A failing test was kept in 10 of 10 runs, every one written
  through pointer and keyboard input with the `refused_test_calls` input
  rule applied. No patch was verified (0 of 10).
- The 28 patch rounds were: 10 `invalid_patch`/`tools_used` (mostly before
  PR #10), 7 `test_still_fails`, 4 `retake_shows_failure`, 4
  `invalid_patch`/`search_not_unique` and 3 `malformed_output`. One run
  (10855, after PR #10) ended `budget_refused` at its $0.20 case cap.
- The 4 `retake_shows_failure` rounds are patches that had passed the kept
  test twice and the nearby tests; Foley rejected them because its retake on
  a page built from the patch still showed the failure.
- Open issues have no fixed build, so these tests have no fixed-build
  control: they show the reported state on the bug build, not that it is the
  reported bug. The rerun spent $0.484691 (ledger 2,949,593 to 3,434,284
  µUSD).

Source: [`docs/evidence/census-rerun-2026-12-01.json`](docs/evidence/census-rerun-2026-12-01.json).

### Final-code runs, 2026-12-01

Observer: orchestrator, Claude Code / Claude Opus 5.5; i7; 2026-12-01;
target revision `eaa7fa3`. On the final retake code, issue 9852 ran three
more times on `main` `e092c4d` (after PRs #9 to #11): run 43 was
`failure_observed` (Ember's test did not show the failure, $0.024104,
178 s); run 44 verified a patch (retake `failure_gone`, $0.014918, 143 s);
run 45 reached a proof and was rejected (`invalid_patch`, $0.017223,
110 s). Across two revisions, 9852 now has 2 verified of 5 runs
(`49de02d`: 1 of 2, runs 41 to 42; `e092c4d`: 1 of 3, runs 43 to 45).

Census issues 10855 and 9049 ran 4 tries each on the PR #12 head `3fc514d`
(rejected retakes kept under `fix/rejected/<n>/` and shown on the replay
page). Tries 1 to 3 used a $0.20 per-issue cap: 10855 was refused at Watch
every time (`budget_refused`, $0) because its issue had already spent
$0.190489 of the cap in the earlier rerun; 9049 kept a failing test twice
(patch rejected `test_still_fails`, $0.024103; then `budget_refused` in the
fix stage, $0.020249) and was refused at its cap on try 3. On try 4, with
the per-issue cap raised to $0.40 (the $9.00 total stop unchanged), 10855
verified a patch (`patch_verified`, retake `failure_gone`, $0.015356): the
first patch was rejected by the retake (`retake_shows_failure`, the
predicate expected `hand` and observed `diamond`) and kept at
`fix/rejected/1/`; the second passed the kept test twice, the nearby tests
and the retake. 9049 on try 4 kept a failing test and was rejected
(`test_still_fails`, $0.025402).

The 10855 patch has no fixed-build control and was checked by Foley, not
reviewed by a person; it also changes behaviour (pressing H twice no longer
returns to the previous tool), which a maintainer might not accept. This
work spent $0.141355 (ledger 3,434,284 to 3,575,639 µUSD), equal to the sum
of the run costs.

Source: [`docs/evidence/live-2026-12-01.json`](docs/evidence/live-2026-12-01.json).

### Wave 16, 2026-12-01/02

Observer: orchestrator, Claude Code / Claude Opus 5.5; i7; 2026-12-01 to
2026-12-02; target revision `eaa7fa3`. Wave 16 added two features
(`foley notes`, `foley draft-pr`) and ran them live. This work verified
nothing new: 15 open-issue runs and 9 runs of 9852 with Ember-written notes
gave 0 verified, and the draft pull request below made no model call.

Open-issue runs: the 9 census issues that reproduced in the first census and
had not run on the fix stage (census-11 minus 10855 and 9049: 10480, 10863,
12720, 9240, 9509, 9710, 9782, 9812, 9815), then 3 more tries of the 3 that
got furthest (9815, 12720, 9782), with manifest notes and a $0.40 per-issue
cap. 15 runs, 0 verified. 9815 kept a failing test once (pass 1, the patch
rejected with `test_still_fails`); 12720 and 9782 reproduced in every run
that reached the proof stage but no failing test was kept
(`failure_observed`). The other 6 issues were not reproduced on pass 1, and
9815 was not reproduced on passes 2 and 3. Source:
[`docs/evidence/live-2026-12-02.json`](docs/evidence/live-2026-12-02.json),
`open_issue_runs`.

Ember-written notes on 9852 (`foley notes` on the 9852 bug build, then
`foley run --pair 9852 --notes`): 3 note files and 3 runs each, 0 verified.
Version 1 (the first prompt, $0.001985) reproduced 0 of 3. Version 2 (asks
for concrete key bindings and carries Foley's test-file contract,
$0.005254) reproduced 2 of 3, but every proof attempt crashed on wrong
imports the notes claimed. Version 3 (adds the self-check: Foley runs a
smoke test built from the notes and Ember revises from the real error,
$0.010338) passed its self-check after 3 rounds and reproduced 1 of 3; its
proof reached an assertion but the test drove the input wrongly. The passing
smoke test pressed H and saw the hand tool, but it tried several import paths
and fell back when one failed, so the notes still named a test helper module
that does not exist; two of that run's proof attempts failed on that import.
That is
0 verified with Ember-written notes, against 2 verified of the last 5 runs
with the person-written notes. Source: `live-2026-12-02.json`,
`ember_notes`.

Version 4 (`main` `0f6d45f`: the smoke test may use only static imports, and
every target path it imports must be named in the notes; $0.009374) failed its
self-check after 3 rounds, so Foley wrote the notes with
`self_check: failed` and warned. With them, 9852 reproduced 3 of 3, the best
result with Ember-written notes, and verified 0 of 3: in every run the proof
attempts failed on a render helper module the notes name, which does not exist
in the target. The self-check flagged exactly that. Source:
[`docs/evidence/live-2026-12-02-notes-v4.json`](docs/evidence/live-2026-12-02-notes-v4.json).

Draft pull request: `foley draft-pr` on the verified 10855 run (above) wrote
`PULL_REQUEST.md` and `changes.patch`; the patch applies with
`git apply --check` at `eaa7fa3`, and the command made no model call. The
text and patch are committed at
[`docs/evidence/10855-draft/PULL_REQUEST.md`](docs/evidence/10855-draft/PULL_REQUEST.md)
and
[`docs/evidence/10855-draft/changes.patch`](docs/evidence/10855-draft/changes.patch);
the patch is
Ember's change plus the kept test, and Excalidraw is MIT licensed. Source:
`live-2026-12-02.json`, `draft_pr`.

This work spent $0.663163 (ledger 3,575,639 to 4,238,802 µUSD), equal to the
sum of the run costs ($0.453053 open-issue runs, $0.192533 Ember-notes runs)
and the notes costs ($0.017577). Notes version 4 and its three runs spent
$0.063203 more (ledger 4,238,802 to 4,302,005 µUSD). Total live spend is now
$4.302005.

### Spend

Total live spend: $4.302005 of the $10 event limit. Foley stops itself at
$9.00. The ledger baseline is 0. Source: `node bin/foley.mjs spend` on this
repository's ledger, copied to
[`docs/evidence/spend-summary.json`](docs/evidence/spend-summary.json).

| Item | Spend |
| --- | --- |
| Protocol probe (video, frames, audio, text, Watch) | $0.013761 |
| Native computer-use pilot | $0.002184 |
| Three pairs, all runs before repeatability | $0.362455 |
| 9852 repeatability, 10 runs | $0.137020 |
| Held-out evaluation, two runs | $0.411735 |
| Census, first run and rerun of 28 issues | $1.649501 |
| 9852 repeat runs after the review repair, 10 runs | $0.135041 |
| 9852 wave-5 fix runs, 7 runs (one refused at no cost) | $0.097525 |
| 9852 runs on the merged code (PR #5 and PR #6), 6 runs | $0.140371 |
| Census rerun of 11 issues with the target profile, and repeats of 10855 and 9049 (2026-12-01) | $0.484691 |
| Final-code runs of 9852 and census issues 10855 and 9049 (2026-12-01) | $0.141355 |
| Wave 16: open-issue runs and Ember-notes runs (2026-12-01/02) | $0.663163 |
| Wave 16: Ember notes version 4 and three 9852 runs (2026-12-02) | $0.063203 |
| Total | $4.302005 |

Item amounts are ledger differences recorded in `logs/S3-RETURN.md`,
`logs/S3b-RETURN.md`, `logs/S5-RETURN.md`, `logs/S6-RETURN.md`,
`logs/S6b-RETURN.md`, [`docs/evidence/9852-repeats.txt`](docs/evidence/9852-repeats.txt)
for the two merged-code items,
[`docs/evidence/census-rerun-2026-12-01.json`](docs/evidence/census-rerun-2026-12-01.json)
for the census-rerun item,
[`docs/evidence/live-2026-12-01.json`](docs/evidence/live-2026-12-01.json)
for the final-code item and
[`docs/evidence/live-2026-12-02.json`](docs/evidence/live-2026-12-02.json)
for the wave-16 item and
[`docs/evidence/live-2026-12-02-notes-v4.json`](docs/evidence/live-2026-12-02-notes-v4.json)
for the notes-version-4 item. They add
up to the ledger total (4,302,005 µUSD). The ledger is Foley's own record of the usage the API
reported; it was not checked against the provider's billing page.

### Measured Ember facts

The protocol probe ran on the project's own 16.56 s clip,
`fixtures/recordings/owned-basic-flow.mp4`. Sources:
[`fixtures/ember/bounds.json`](fixtures/ember/bounds.json), `out/probe/` and
`logs/S3-RETURN.md`.

- Video against frames: the MP4 as one video part used 4,206 prompt tokens,
  about 251 per second, for $0.000809. 17 frames at 1280 by 720 used 20,520,
  about 1,200 per frame, for $0.00219.
- Output limit: the field is `max_completion_tokens`, and it counts reasoning.
  The default reasoning effort is `max`. At the default, a Watch call spent
  3,998 of 4,000 output tokens on reasoning and returned no content. Foley
  now sets `reasoning_effort`: `medium` for Watch and proof, `low` for
  reproduction.
- Audio: an `input_audio` WAV part returned HTTP 200 for 196 prompt tokens,
  but Ember reported a 10 s 440 Hz tone as silence. Foley refuses audio.
- Repeated identical requests: a request sent a second time with the same
  bytes reported 23 prompt tokens and 0 cached tokens, against 4,619 the first
  time. Foley records the figure the API reports. Whether Meta bills by that
  figure is not visible to Foley.
- Prompt caching: some 9852 Watch calls report 86 uncached and 28,660 cached
  input tokens instead of 28,746 uncached (`run.json` of runs 16, 18, 19, 26,
  27 and 29). That is a cache hit, and those runs cost less. The wave-5 demo
  run (run 31) reported 94,884 input tokens in total: 49,808 uncached and
  45,076 cached, so 47.5% of its input tokens were cached
  ([`trace/9852/summary.json`](trace/9852/summary.json) records
  `uncached_input_tokens`, `cached_input_tokens` and `total_input_tokens`;
  the per-call records in `calls.json` keep the name `input_tokens` for the
  uncached count, see [`trace/README.md`](trace/README.md)).
- Prices: on every probe call the ledger cost equals the reported usage at
  $0.10 per million input tokens and $0.50 per million output tokens. The
  ledger prices cached input tokens at $0.004 per million, the published
  rate, which was not measured.

### Native computer use against the loop

Both drivers ran the same 9852 flow on the bug build and reproduced the
failure on the first attempt.

| Driver | Model calls | Cost | Wall time |
| --- | --- | --- | --- |
| Foley's loop: screenshot in, JSON actions out | 1 | $0.000631 | 4.6 s |
| Native computer use, Responses API | 2 | $0.000373 | 9.0 s |

The first native run stopped on a `pending_safety_checks` confirmation before
any action ($0.000455). Foley keeps the loop, which is faster here and
already has the replay page, tests and turn validation. The governor keeps
the metered computer-use call (`callEmberComputer`). Sources: `out/pilot/`
and `logs/S3b-RETURN.md`.

## Limits and disclosure

- Linux only. The sandbox needs unprivileged user namespaces.
- Chromium only. One issue in the census is reported on Firefox only.
- One target application: Excalidraw.
- Pair runs are target-assisted and tuned. `app_notes` and `test_notes` in
  `fixtures/pairs/pairs.json` are written by a person and sent with every
  pair request. They describe the target from Excalidraw's help dialog,
  shortcuts, on-screen hints and test helpers, not any issue's answer, and no
  pair's known steps or condition is passed to a run. They were revised after
  pair misses, including misses on 9852. One general hint, "click to start
  multiple points, drag for a single line", bears on 9852. The repeat rates
  are therefore not an untouched benchmark. Since wave 5, census (`backlog`)
  and evaluation (`eval`) runs receive the same notes and the same test
  input rule (`refused_test_calls`) as pair runs, through
  `src/target-profile.mjs`. The first census and held-out results above
  predate that change and ran without the notes and the rule; the
  2026-12-01 census rerun used them.
- A verified patch is so far shown on two issues, 9852 and 10855. On 9852,
  its title says the eraser is switched to "via shortcut", so the report
  itself points at a keyboard interaction. On both issues the body was not
  sent: Foley sends the recording and the title, not the body. The function's name
  (`actionToggleEraserTool`), which the body names, first reaches Ember in
  a fix call inside a source excerpt from the model-free locate step
  (found with the search term `eraser`), never in a Watch, reproduction or
  proof request ([`trace/9852/calls.json`](trace/9852/calls.json) shows
  each request as sent). The Watch request also carries the target notes
  above, which list the E shortcut for the eraser. `patch_verified` means
  Foley's checks passed (kept
  test twice, the nearby tests, the retake); no person has reviewed the
  patch, its nearby tests are a bounded sample of at most three files, and
  its guard differs from the upstream fix.
- Reproduction varies between runs of unchanged code. In wave 5, three runs
  held the correct failure condition and still did not reproduce the
  failure; Foley records those as misses and makes no test for them.
- Eight runs of 9852 came before the first verified run, the ninth. Product
  fixes were made between those runs, using what each run showed.
- The held-out rerun is not blind, and the held-out set is spent.
- Two of the nine 9852 tests verified before the review repair set state
  through Excalidraw's test API (runs 12 and 18; run 18 was the earlier demo
  run). The proof stage now refuses such a test. The refusal is a text match
  on the calls listed in `refused_test_calls`: it stops the plain case and
  does not prove that a test it lets through exercises the reported
  interaction. Read the kept test.
- Code location accuracy is not measured: the held-out set has no file
  labels.
- The spend bound for video and image parts rests on one probe measurement
  with a chosen margin, not on a provider guarantee. See
  [docs/SAFETY.md](docs/SAFETY.md).
- The published trace carries each request's prompt as text, with frames as
  digests.
- No comment was posted on any upstream issue. Foley writes drafts
  (`comment.md`) only and has no GitHub write code.
- Census issues have no fixed build, so no census result is a proof.
- Ember-written notes (`foley notes`) now reproduce 9852 (2 of 3 on version
  2, 1 of 3 on version 3, 0 of 3 on version 1) but have not produced a
  verified patch (0 verified in 9 runs, 2026-12-01 to 2026-12-02). The
  verified results above still use the person-written notes. The notes
  prompt was changed twice after live runs on 9852, each time in response to
  what the live run showed; each change names no target file, key or issue.
- The repeated-request usage figure from the probe is unexplained. Separately,
  a cache hit on the Watch request lowers a run's cost.
- The sandbox was not tested with attempts to break out of it.
- Live updates of the replay page arrive per model call and per stage, not
  per browser action.

## Reproduce

Every command below was run from a fresh clone on 2026-11-25, except the
live pair run, which needs a key. No key value appears here: a live run reads
`MODEL_API_KEY` from the shell environment.

Setup and the offline demo, with no key and no network after setup:

```sh
git clone https://github.com/1wgrumph/foley.git
cd foley
npm ci
npx playwright install chromium
npm run build:ui
npm run demo:offline
```

The demo starts a seeded-bug app (`fixtures/app/`, an Archive button that
does not archive) and a local fake model server, records a clip of the bug and
runs the whole pipeline on it. Its output ends with:

```text
issue 1: proof_verified, patch_verified (out/runs/1/)
{"baseline":0,"settled":55,"booked":0,"total":55,"per_stage":{"watch":11,"repro":11,"prove":11,"fix":22}}
fix: patch_verified after 2 turns; retake failure_gone at out/demo-offline/out/runs/1/fix/retake/retake.webm
-	return touched ? "Archived" : "Not archived";
+	return "Archived";
replay.html: 0 requests besides the page file; 0 console errors
run exit 0; spend exit 0
```

The demo's two fix turns are a rejected patch (it swapped the archive
results, so a nearby test failed) and then the verified one shown above.

The amounts are fake-server micro-dollars. Open
`out/demo-offline/out/runs/1/replay.html` in a browser to see the replay page.
To read the demo's spend again:

```sh
(cd out/demo-offline && node ../../bin/foley.mjs spend)
```

A pair run of 9852. `tools/build-pair.sh` needs network access to clone and
build both Excalidraw commits; it took 87 s here. Then fetch the reporter's
recording into the Git-ignored `media/cache/`, check its SHA-256, record the
spend baseline once in micro-dollars (0 when nothing was spent before) and
dry-run the pair:

```sh
tools/build-pair.sh 9852
mkdir -p media/cache
curl -fsSL https://github.com/user-attachments/assets/c0901eb0-3b82-46a8-a883-64778e3b18e0 \
  -o media/cache/de0b3bde075388266bcf5bc9818d194f37e928e925b12be65557ddf58da9279c.mp4
echo "de0b3bde075388266bcf5bc9818d194f37e928e925b12be65557ddf58da9279c  media/cache/de0b3bde075388266bcf5bc9818d194f37e928e925b12be65557ddf58da9279c.mp4" | sha256sum -c -
node bin/foley.mjs baseline 0
node bin/foley.mjs notes --target out/pairs/9852/bug --out target-notes.json --case-budget 100000 --dry-run
node bin/foley.mjs notes --target out/pairs/9852/bug --out target-notes.json --case-budget 100000
node bin/foley.mjs run --pair 9852 \
  --recording media/cache/de0b3bde075388266bcf5bc9818d194f37e928e925b12be65557ddf58da9279c.mp4 \
  --case-budget 400000 --dry-run
node bin/foley.mjs run --pair 9852 \
  --recording media/cache/de0b3bde075388266bcf5bc9818d194f37e928e925b12be65557ddf58da9279c.mp4 \
  --case-budget 400000 --notes target-notes.json --dry-run
```

The notes dry run makes no model call and writes nothing; the next line is
the generation step that writes `target-notes.json` from the pair build's
bug checkout (`out/pairs/9852/bug`). The run dry run prints
`dry run: issue 9852 ready; no model call made` and makes
no model call. A run refuses with `baseline_unset` until the baseline is
recorded. The live run is the same command without `--dry-run`. It needs
`MODEL_API_KEY` in the environment and `FOLEY_OFFLINE` unset; it was not run
in this check. Read the spend with:

```sh
node bin/foley.mjs spend
```

In the fresh clone it printed a zero total. On the project's own ledger, after
every live run, it printed:

```text
{"baseline":0,"settled":4302005,"booked":0,"total":4302005,"per_stage":{"probe":5606,"watch":1508331,"repro":2042527,"prove":510966,"fix":193326,"notes":26951}}
```

The `per_stage` values do not sum to the total by 14,298 µUSD, a difference present in every earlier output.

`node bin/foley.mjs help` lists every command, including `backlog` for the
census, `eval` for the held-out set, `notes` for `foley.notes/1` from the
target checkout alone (`run`, `backlog` and `eval` take `--notes FILE` to use
Ember-written notes instead of the manifest's), and `draft-pr` for a verified
run's pull-request draft. Exit codes: 0 success or verified
proof, 1 finished without a verified proof, 2 refused before any model call,
3 error.

## Pipeline

```mermaid
flowchart LR
  R[Screen recording] --> W["watch: Ember reads frames"]
  W --> S[Steps and failure condition]
  S --> L["locate: BRAN adapter, no model"]
  S --> P["repro: Ember acts on screenshots"]
  P --> O["condition checked on the page"]
  P --> F["same actions replayed on the fixed build"]
  L --> T["prove: Ember writes a test"]
  O --> T
  F --> T
  T --> I["test runs in a sandbox, bug and fixed builds"]
  I --> X["fix: Ember proposes a patch"]
  X --> K["Foley checks it in the sandbox and retakes the steps on the patched page"]
  K --> D[Replay page, draft comment, core proof]
  G["spend governor, $9.00 stop"] -.guards.-> W
  G -.guards.-> P
  G -.guards.-> T
  G -.guards.-> X
```

Text version: watch turns the recording into ordered steps and one failure
condition. locate maps the steps to code lines. repro drives the local app in
Chromium until Foley's page check sees the failure, and for a pair replays
the same actions on the fixed build, where the failure must not show. If it
still shows there after the Watch rounds are used up, the run ends as a
`fixed_build_conflict` miss with no test. prove
asks for a regression test and runs it in a sandbox on both builds. fix asks
for a source patch and keeps it only when Foley's own checks pass, then
records a retake: the reproducing steps replayed on a page built from the
patched source, with the bug gone. report
writes a draft comment, the replay page and a core-proof record. Every model
call passes through the spend governor in `src/ember.mjs`.

## What Ember does and what Foley decides

| Stage | What Muse Ember does | What Foley decides without the model |
| --- | --- | --- |
| watch (`src/watch.mjs`) | Reads up to 40 sampled frames and returns steps and a typed failure condition. One re-ask if the reply breaks the steps schema; up to 2 more Watch rounds if reproduction does not show the failure | Recording type, size (50 MB) and duration (120 s) are checked before any request. The reply must pass `validateSteps` |
| locate (`src/locate.mjs`) | Nothing | Code lines come from the BRAN media-evidence adapter, a deterministic search of the target. No model call and no network socket |
| repro (`src/repro.mjs`) | Looks at a screenshot and picks the next actions, including pointer actions at pixel coordinates. At most 25 steps per attempt and 3 attempts | Only declared actions run, and a turn with any invalid action runs none. The browser is locked to one local origin. `src/predicate.mjs` decides from the page. The model's own verdict is kept for display only. For a pair, a reproduction that the fixed build also shows does not count |
| prove (`src/prove.mjs`) | Writes a test in the target's own runner, at most 4 rounds with runner output fed back | A test that uses a state-setting call the target's configuration refuses is not run. The test runs inside `tools/isolate.sh`. It is accepted only if it fails on the bug build with the condition's observed and expected values, passes on the fixed build, and repeats both results with no model call |
| fix (`src/fix.mjs`) | Proposes at most 3 search-and-replace edits to source files, after at most 8 grep or read turns over the target's source (plus up to 2 `tools_used` reminders after the tool budget, worst case 13 model turns). At most 3 patch rounds, with each rejection fed back | Each edit must name a tracked source file inside the target (never a test, snapshot, fixture, locale, lockfile or configuration file), its search text must occur exactly once, and the size is bounded. Edits go only into the sandbox's overlay layer. The patch is kept (`patch_verified`) only if the kept test passes twice on the bug build with it, the nearby target tests that pass on the bug build still pass, and a scripted replay of the reproducing steps on a page built from the patched source, recorded as video, shows the expected value and not the failure. Otherwise `patch_rejected` with the reason; the proof stands either way |
| report (`src/report.mjs`) | Nothing | Writes a local draft. Foley has no code that posts to GitHub |

`src/ember.mjs` is the only module that opens a network connection. It accepts
only `https://api.meta.ai/v1` and model `muse-ember-1.0`. Before each request
it reserves the request's priced upper bound under a lock and refuses the
request if the total would pass $9.00. See [docs/SAFETY.md](docs/SAFETY.md).

## Prior work and event work

- Prior work. `vendor/bran/` is BRAN v0.4.0 (MIT OR Apache-2.0), imported
  unchanged at the tag `baseline-bran-v0.4.0`. BRAN is a deterministic code
  search tool. Its licence and notice files are kept under `vendor/bran/`; see
  [NOTICE](NOTICE).
- Event work. Everything committed after `baseline-bran-v0.4.0` was built
  during the event. That includes `bin/`, `src/`, `ui/`, `tools/`, `test/`,
  `fixtures/` and the new Rust crate
  [`foley-crates/bran-media-evidence`](foley-crates/bran-media-evidence/README.md),
  which calls BRAN as a library.
- To check that BRAN is unchanged, run the command below. It prints nothing
  and exits 0:

  ```sh
  git diff --exit-code baseline-bran-v0.4.0 -- vendor/bran
  ```

## Requirements

- Linux with unprivileged user namespaces. The sandbox in `tools/isolate.sh`
  uses `unshare`.
- Node.js 22.13.0 or later.
- `git`, `ffmpeg`, `ffprobe`, `cargo` (Rust), `unshare` and `flock` on `PATH`.
  Foley refuses to start a run with `tool_absent` when one is missing.
- About 700 MB of disk for the Playwright Chromium builds.
- For a live run only: a Meta Model API key, and `yarn` 1.22 with network
  access to build Excalidraw.

## Tests

```sh
FOLEY_OFFLINE=1 node --test test/ember/
FOLEY_OFFLINE=1 node --test test/e2e/
node --test test/stages/watch test/stages/report test/stages/backlog test/stages/score test/stages/schema test/stages/locate
node --test --test-concurrency=1 test/stages/repro test/stages/predicate test/stages/prove test/stages/fix
node --test test/ui/
cargo test --offline --manifest-path foley-crates/bran-media-evidence/Cargo.toml
node tools/check-public.mjs --tree .
```

The tests that run generated code or the whole pipeline need Linux (see
Requirements).

## More

- [docs/SUBMISSION.md](docs/SUBMISSION.md): submission text, demo script,
  and the official judging criteria, prizes and event rules mapped to
  evidence.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): modules, data flow, run
  folder files, trust boundaries.
- [docs/SAFETY.md](docs/SAFETY.md): spend governor, sandbox, browser lock,
  recordings, refusals.
- [docs/evidence/](docs/evidence/README.md): the result files cited above.
- [CHANGELOG.md](CHANGELOG.md) and [changelog.d/](changelog.d/): what was
  built, by pull request.

## Licence and credits

Foley's own source is MIT licensed; see [LICENSE](LICENSE). Credits:

- [BRAN](vendor/bran/) v0.4.0, MIT OR Apache-2.0, prior work vendored
  unchanged.
- [Excalidraw](https://github.com/excalidraw/excalidraw), MIT, the analysis
  target. It is not vendored.
- [Playwright](https://playwright.dev/) 1.65.1, Apache-2.0, drives Chromium.
- [axe-core](https://github.com/dequelabs/axe-core) through
  `@axe-core/playwright`, MPL-2.0, for the replay page's accessibility tests.
- [FFmpeg](https://ffmpeg.org/) samples frames and probes recordings. It is a
  system tool and is not distributed with Foley.
