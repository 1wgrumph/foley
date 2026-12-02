# Result evidence

Small copies of result files that the README cites. The full run folders are
under the Git-ignored `out/` and are not committed, because they hold
reporters' recordings. Each file was copied unchanged on 2026-11-25, except
`9852-repeats.txt`, which is an extract, and `w4-rescore.json`, which was
written by hand from the stored run folders. On 2026-11-30,
`9852-core-proof.json` and `spend-summary.json` were refreshed for wave 5,
and runs 30 to 36 were appended to `9852-repeats.txt` for wave 5 and runs
37 to 42 for the merged code. On 2026-12-01, `census-rerun-2026-12-01.json`
was copied unchanged from the stored run folders on the i7, and
`spend-summary.json` was refreshed for the census rerun. Later on
2026-12-01, `live-2026-12-01.json` was added unchanged from the run folders
on the i7 for the final-code runs (9852 runs 43 to 45 and census tries 1 to 4
for 10855 and 9049), `spend-summary.json` was refreshed for their ledger
total, and runs 43 to 45 were appended to `9852-repeats.txt`. On 2026-12-02,
`live-2026-12-02.json` was added unchanged from the run folders on the i7 for
the wave-16 live work (9 open-issue runs plus 6 repeats, 9852 runs with
Ember-written notes, the 10855 draft pull request and the ledger total),
`10855-draft/` was copied unchanged from the draft pull-request run folder on
the i7, and `spend-summary.json` was refreshed for their ledger total.

| File | Copied from | Holds |
| --- | --- | --- |
| `9852-core-proof.json` | `out/demo/9852-fix-retake/core-proof.json` | Core-proof record of the 9852 demo run (run 31, wave 5): stages including `fix: patch_verified`, rerun without the model, artefact digests (the patch, the upstream diff and the retake files among them) |
| `9852-repeats.txt` | `out/s6/rep-9852-run10.txt` to `rep-9852-run19.txt`; for runs 20 to 29, each run's `run.json` and `foley spend`; for runs 30 to 42, each run's `run.json` and `foley spend`, as listed in the file's own header | Exit, time, verdict and ledger total after each repeat run, with each run's cost |
| `w4-rescore.json` | Written by hand on 2026-11-25 | Stored results re-read under the two acceptance rules the review repair changed: two 8418 rows rescored, the nine earlier 9852 tests read (7 drive the interaction through input), and the ten runs after the repair |
| `pairs-runs-summary.json` | `out/core/summary.json` | Verdict of every pair run before repeatability, as recorded. Two 8418 rows recorded as `failure_observed` are `attempted_miss` under the repaired rule; see `w4-rescore.json` |
| `heldout-run1-report.json` | `out/eval/eval-report.json` | Held-out blind run, commit `00e38f7`. Its `top1` and `top5` of 0 mean that no entry has a file label, not a measured miss |
| `heldout-run2-report.json` | `out/eval/run2/eval-report.json` | Held-out diagnostic rerun, commit `17791cf`, not blind. Its costs add the blind run's spend for each issue; `top1` and `top5` as above |
| `census-summary.json` | `out/backlog/summary.json` | Census status counts, rerun and first run |
| `census-rows.json` | `out/backlog/rows.json` | One row per census issue: status, first-run status, set, cost and reason |
| `census-rerun-2026-12-01.json` | Stored run folders on the i7 (2026-12-01 census rerun with the target profile) | Batch-1 results for the 11 first-census `failure_observed` issues and repeats of 10855 and 9049, with predicates, fix rounds and ledger totals. The `batch1[].cost_micro_usd` values are cumulative per-issue case costs taken from the backlog state, not the cost of the rerun; they sum to more than the rerun's spend (see below) |
| `live-2026-12-01.json` | Stored live run folders on the i7 (2026-12-01 final-code runs) | 9852 runs 43 to 45 on `main` `e092c4d` and census tries 1 to 4 for 10855 and 9049 on the PR #12 head `3fc514d`, with verdicts, fix statuses, retake outcomes, rejected retakes, predicates, fix rounds, costs and ledger totals |
| `live-2026-12-02.json` | Stored live run folders on the i7 (2026-12-01/02 wave-16 runs) | 15 open-issue runs (the 9 census issues that reproduced in the first census and had not run on the fix stage, plus 3 repeats of each of 9815, 12720 and 9782), 3 Ember-written note files and 9 runs of 9852 with those notes, the 10855 draft pull-request record and ledger totals, with verdicts, stages, fix reasons, self-check results, notes hashes and costs |
| `live-2026-12-02-notes-v4.json` | Stored live run folders on the i7 (2026-12-02), written by the orchestrator | Ember notes version 4 at `main` `0f6d45f` (self-check failed after 3 rounds) and three 9852 pair runs with them: verdicts, stages, proof-attempt reasons, notes hash and costs; 3 of 3 reproduced, 0 verified; $0.063203 |
| `10855-draft/PULL_REQUEST.md` | Draft pull-request run folder on the i7 (`foley draft-pr` on the verified 10855 run) | Draft pull-request text for Excalidraw issue 10855: summary, changed files, regression-test assertion and the checks Foley ran. The patch is Ember's change plus the kept test; Excalidraw is MIT licensed |
| `10855-draft/changes.patch` | Same draft pull-request run folder | The draft patch itself (the change in `packages/excalidraw/components/App.tsx` plus `regression.test.mjs`), which applies with `git apply --check` at `eaa7fa3`. Excalidraw is MIT licensed |
| `spend-summary.json` | `out/spend-summary.json`, written by `node bin/foley.mjs spend` | Ledger total and spend per stage |

The `batch1[].cost_micro_usd` values in `census-rerun-2026-12-01.json` are
cumulative per-issue case costs from the backlog state, so they add to
$0.797981 for batch 1 alone, which is more than the rerun's spend of
$0.484691 (ledger 2,949,593 to 3,434,284 µUSD). The ledger totals and the
README spend table carry the rerun's spend, not the `batch1` costs.
