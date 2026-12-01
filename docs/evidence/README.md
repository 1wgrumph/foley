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
`spend-summary.json` was refreshed for the census rerun.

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
| `census-rerun-2026-12-01.json` | Stored run folders on the i7 (2026-12-01 census rerun with the target profile) | Batch-1 results for the 11 first-census `failure_observed` issues and repeats of 10855 and 9049, with predicates, fix rounds and ledger totals |
| `spend-summary.json` | `out/spend-summary.json`, written by `node bin/foley.mjs spend` | Ledger total and spend per stage |
